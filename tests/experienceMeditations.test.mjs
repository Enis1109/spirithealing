import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { createExperienceMeditationService, experienceMeditation as meditation, experienceAudioRange,
    initializeExperienceMeditations, registerExperienceMeditationRoutes, validateExperienceMeditationAsset } from '../server/experienceMeditations.js';

const now = new Date('2026-11-29T20:00:00Z');
const admin = { id: 2, role: 'admin' };
const member = { id: 1, role: 'member' };
const access = { plan: 'existing', status: 'active', starts_at: '2026-09-01 00:00:00', ends_at: null,
    content_from: '2026-09-01 00:00:00', full_archive: 0 };
const audio = Buffer.from('ID3\x04\x00\x00\x00\x00\x00\x00fake-audio-for-tests');
const cover = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);

function fixture(membership = access, at = now) {
    const assets = new Map();
    const calls = [];
    const db = { async execute(query, params) {
        const sql = typeof query === 'string' ? query : query.sql;
        calls.push(sql);
        if (sql.includes('experience_memberships')) return [[membership].filter(Boolean)];
        if (sql.includes('INSERT IGNORE')) {
            if (!assets.has(params[1])) assets.set(params[1], { content_type: params[2], file_bytes: params[3], file_hash: params[4] });
            return [{ affectedRows: 1 }];
        }
        if (sql.startsWith('SELECT kind')) return [[...assets.keys()].map(kind => ({ kind }))];
        if (sql.startsWith('SELECT content_type') || sql.startsWith('SELECT file_hash')) return [[assets.get(params[1])].filter(Boolean)];
        throw Error('unexpected_query');
    } };
    const service = createExperienceMeditationService({ db, clock: () => at });
    const seed = () => Promise.all([service.save(admin, meditation.key, 'audio', 'audio/mpeg', audio, true),
        service.save(admin, meditation.key, 'cover', 'image/png', cover, true)]);
    return { service, assets, calls, seed };
}

test('new schema is additive and stores media privately, never in public uploads', async () => {
    let sql;
    await initializeExperienceMeditations({ query: async value => { sql = value; } });
    assert.match(sql, /^CREATE TABLE IF NOT EXISTS experience_meditation_assets/);
    assert.match(sql, /LONGBLOB/);
    assert.doesNotMatch(sql, /DROP|TRUNCATE|ALTER TABLE/);
});

test('only actual MP3 and PNG/JPEG signatures with matching MIME types are accepted', () => {
    assert.equal(validateExperienceMeditationAsset('audio', 'audio/mpeg', audio).length, 64);
    assert.equal(validateExperienceMeditationAsset('cover', 'image/png', cover).length, 64);
    for (const args of [['audio', 'text/html', audio], ['cover', 'image/png', Buffer.from('<script>bad</script>')],
        ['audio', 'audio/mpeg', cover], ['cover', 'image/jpeg', cover], ['other', 'audio/mpeg', audio],
        ['audio', 'audio/mpeg', Buffer.alloc(0)]]) assert.throws(() => validateExperienceMeditationAsset(...args));
});

test('meditation stays absent until both reviewed assets exist', async () => {
    const { service } = fixture();
    assert.deepEqual(await service.list(member), []);
    await service.save(admin, meditation.key, 'audio', 'audio/mpeg', audio, true);
    assert.deepEqual(await service.list(member), []);
    assert.equal(await service.asset(member, meditation.key, 'audio'), null);
    await service.save(admin, meditation.key, 'cover', 'image/png', cover, true);
    assert.equal((await service.list(member))[0].title, meditation.title);
    assert.deepEqual((await service.asset(member, meditation.key, 'audio')).bytes, audio);
});

test('access is limited to current eligible group members, including dated archive boundaries', async () => {
    for (const membership of [null, { ...access, status: 'revoked' }, { ...access, ends_at: '2026-11-29 19:00:00' },
        { ...access, starts_at: '2026-12-01 00:00:00' }, { ...access, content_from: '2026-11-30 00:00:00' }]) {
        const f = fixture(membership); await f.seed();
        assert.deepEqual(await f.service.list(member), []);
        assert.equal(await f.service.asset(member, meditation.key, 'audio'), null);
        assert.equal(await f.service.asset(member, meditation.key, 'cover'), null);
    }
    const archive = fixture({ ...access, content_from: '2026-12-01 00:00:00', full_archive: 1 }); await archive.seed();
    assert.equal((await archive.service.list(member)).length, 1);
    const future = fixture(access, new Date('2026-11-29T17:00:00Z')); await future.seed();
    assert.deepEqual(await future.service.list(member), []);
});

test('ordinary members cannot upload; explicit review and the fixed known meditation are required', async () => {
    const { service } = fixture();
    await assert.rejects(service.save(member, meditation.key, 'audio', 'audio/mpeg', audio, true), { code: 'forbidden' });
    await assert.rejects(service.save(admin, meditation.key, 'audio', 'audio/mpeg', audio, false), { code: 'reviewed_required' });
    await assert.rejects(service.save(admin, 'another-meditation', 'audio', 'audio/mpeg', audio, true), { code: 'not_available' });
});

test('retries are idempotent and different existing media cannot be overwritten', async () => {
    const { service, assets } = fixture();
    await service.save(admin, meditation.key, 'audio', 'audio/mpeg', audio, true);
    await service.save(admin, meditation.key, 'audio', 'audio/mpeg', audio, true);
    await assert.rejects(service.save(admin, meditation.key, 'audio', 'audio/mpeg', Buffer.concat([audio, Buffer.from('changed')]), true), { code: 'asset_already_exists' });
    assert.deepEqual(assets.get('audio').file_bytes, audio);
});

test('byte ranges support seeking and suffixes, reject malformed or out-of-bounds requests', () => {
    assert.equal(experienceAudioRange(null, 100), null);
    assert.deepEqual(experienceAudioRange('bytes=10-19', 100), { start: 10, end: 19 });
    assert.deepEqual(experienceAudioRange('bytes=90-', 100), { start: 90, end: 99 });
    assert.deepEqual(experienceAudioRange('bytes=-10', 100), { start: 90, end: 99 });
    assert.deepEqual(experienceAudioRange('bytes=90-900', 100), { start: 90, end: 99 });
    for (const value of ['bytes=100-', 'bytes=10-3', 'bytes=-', 'bytes=-0', 'bytes=0-1,2-3', 'bytes=9007199254740993-'])
        assert.throws(() => experienceAudioRange(value, 100), { code: 'invalid_range' });
});

test('live HTTP routes enforce login, group access, safe headers, downloads and seeking', async t => {
    const f = fixture(); await f.seed();
    const app = express();
    registerExperienceMeditationRoutes(app, { service: f.service, enabled: true,
        getMember: async req => req.get('x-test-member') === 'member' ? member : null,
        sameOrigin: (_req, _res, next) => next() });
    const server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
    const url = `http://127.0.0.1:${server.address().port}/api/members/experience/meditations/${meditation.key}/audio`;
    assert.equal((await fetch(url)).status, 401);
    const response = await fetch(`${url}?download=1`, { headers: { 'x-test-member': 'member' } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'audio/mpeg');
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.match(response.headers.get('content-disposition'), /^attachment; filename="Spirit-Healing-/);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), audio);
    const partial = await fetch(url, { headers: { 'x-test-member': 'member', range: 'bytes=0-9' } });
    assert.equal(partial.status, 206);
    assert.equal((await partial.arrayBuffer()).byteLength, 10);
    const bad = await fetch(url, { headers: { 'x-test-member': 'member', range: 'bytes=999999-' } });
    assert.equal(bad.status, 416);
    assert.equal(bad.headers.get('content-range'), `bytes */${audio.length}`);
    const denied = await fetch(url.replace('/audio', '/cover'));
    assert.equal(denied.status, 401);
    const uploadUrl = url.replace('/api/members/', '/api/admin/');
    assert.equal((await fetch(uploadUrl, { method: 'PUT', body: audio, headers: { 'Content-Type': 'audio/mpeg' } })).status, 401);
    assert.equal((await fetch(uploadUrl, { method: 'PUT', body: audio,
        headers: { 'Content-Type': 'audio/mpeg', 'x-test-member': 'member' } })).status, 403);
});
