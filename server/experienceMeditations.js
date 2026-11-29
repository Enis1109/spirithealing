import { createHash } from 'node:crypto';
import express from 'express';
import { canReadRecording } from './experiencePolicy.js';

export const experienceMeditation = Object.freeze({
    key: 'reine-maennliche-energie-2026-11-29',
    title: 'Deiner reinen männlichen Energie begegnen',
    occurredAt: '2026-11-29T18:00:26.000Z',
    description: 'Eine geführte Meditation mit Lichtregen und der Begegnung mit deiner reinen männlichen Energie. Mit der vertrauten Meditationsmusik für deine eigene Weiterarbeit.',
    filename: 'Spirit-Healing-Deiner-reinen-maennlichen-Energie-begegnen.mp3',
});
const root = '/api/members/experience/meditations';
const audioLimit = 60 * 1024 * 1024;
const coverLimit = 8 * 1024 * 1024;
const kinds = new Set(['audio', 'cover']);

export class ExperienceMeditationError extends Error {
    constructor(code, status = 400) { super(code); this.code = code; this.status = status; }
}

export const initializeExperienceMeditations = db => db.query(`CREATE TABLE IF NOT EXISTS experience_meditation_assets (
    meditation_key VARCHAR(100) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    kind VARCHAR(10) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    content_type VARCHAR(40) NOT NULL, file_bytes LONGBLOB NOT NULL,
    file_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    reviewed_by BIGINT UNSIGNED NOT NULL,
    reviewed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (meditation_key, kind)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

export const validateExperienceMeditationAsset = (kind, contentType, bytes) => {
    if (!kinds.has(kind) || !Buffer.isBuffer(bytes) || !bytes.length)
        throw new ExperienceMeditationError('invalid_meditation_asset');
    if (bytes.length > (kind === 'audio' ? audioLimit : coverLimit))
        throw new ExperienceMeditationError('asset_too_large', 413);
    const mp3 = bytes.length >= 10 && (bytes.subarray(0, 3).toString('ascii') === 'ID3'
        || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0));
    const png = bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    const jpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    if (!(kind === 'audio' ? contentType === 'audio/mpeg' && mp3
        : (contentType === 'image/png' && png) || (contentType === 'image/jpeg' && jpeg)))
        throw new ExperienceMeditationError('invalid_meditation_asset');
    return createHash('sha256').update(bytes).digest('hex');
};

export const createExperienceMeditationService = ({ db, clock = () => new Date() }) => {
    const read = (sql, values = []) => db.execute({ sql, dateStrings: true }, values);
    const mayRead = async member => {
        if (!member) return false;
        if (member.role === 'admin') return true;
        const [rows] = await read('SELECT * FROM experience_memberships WHERE member_id = ?', [member.id]);
        return canReadRecording(rows[0], { status: 'published', summary: '',
            occurred_at: experienceMeditation.occurredAt, published_at: experienceMeditation.occurredAt }, clock());
    };
    const ready = async () => {
        const [rows] = await read('SELECT kind FROM experience_meditation_assets WHERE meditation_key = ?', [experienceMeditation.key]);
        return kinds.size === new Set(rows.map(row => row.kind).filter(kind => kinds.has(kind))).size;
    };
    return {
        async list(member) {
            if (!await mayRead(member) || !await ready()) return [];
            return [{ ...experienceMeditation,
                audioUrl: `${root}/${experienceMeditation.key}/audio`,
                downloadUrl: `${root}/${experienceMeditation.key}/audio?download=1`,
                coverUrl: `${root}/${experienceMeditation.key}/cover` }];
        },
        async asset(member, key, kind) {
            if (key !== experienceMeditation.key || !kinds.has(kind) || !await mayRead(member) || !await ready()) return null;
            const [rows] = await read('SELECT content_type, file_bytes FROM experience_meditation_assets WHERE meditation_key = ? AND kind = ?', [key, kind]);
            return rows[0] ? { contentType: rows[0].content_type, bytes: rows[0].file_bytes } : null;
        },
        async save(member, key, kind, contentType, bytes, reviewed) {
            if (member?.role !== 'admin') throw new ExperienceMeditationError('forbidden', 403);
            if (key !== experienceMeditation.key) throw new ExperienceMeditationError('not_available', 404);
            if (reviewed !== true) throw new ExperienceMeditationError('reviewed_required');
            const hash = validateExperienceMeditationAsset(kind, contentType, bytes);
            // Repeated uploads are idempotent. Existing, different content is never overwritten.
            await db.execute(`INSERT IGNORE INTO experience_meditation_assets
                (meditation_key, kind, content_type, file_bytes, file_hash, reviewed_by)
                VALUES (?, ?, ?, ?, ?, ?)`, [key, kind, contentType, bytes, hash, member.id]);
            const [rows] = await read('SELECT file_hash FROM experience_meditation_assets WHERE meditation_key = ? AND kind = ?', [key, kind]);
            if (rows[0]?.file_hash !== hash) throw new ExperienceMeditationError('asset_already_exists', 409);
            return { kind, bytes: bytes.length };
        },
    };
};

export const experienceAudioRange = (header, size) => {
    if (!header) return null;
    const match = /^bytes=(\d*)-(\d*)$/.exec(header);
    if (!match || (!match[1] && !match[2])) throw new ExperienceMeditationError('invalid_range', 416);
    const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
    const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= size || end < start)
        throw new ExperienceMeditationError('invalid_range', 416);
    return { start, end };
};

export const registerExperienceMeditationRoutes = (app, { service, getMember, sameOrigin, enabled }) => {
    const wrap = handler => async (req, res, next) => {
        try { await handler(req, res, next); }
        catch (error) {
            if (error instanceof ExperienceMeditationError) return res.status(error.status).json({ ok: false, error: error.code });
            console.error('Experience meditation operation failed', error?.code || error?.name);
            return res.status(500).json({ ok: false, error: 'server' });
        }
    };
    const identify = async (req, res, admin = false) => {
        res.set({ 'Cache-Control': 'private, no-store', 'Vary': 'Cookie', 'X-Content-Type-Options': 'nosniff' });
        if (!enabled) { res.status(404).json({ ok: false, error: 'not_available' }); return null; }
        const member = await getMember(req);
        if (!member) { res.status(401).json({ ok: false, error: 'unauthorized' }); return null; }
        if (admin && member.role !== 'admin') { res.status(403).json({ ok: false, error: 'forbidden' }); return null; }
        return member;
    };
    app.get(`${root}/:key/:kind`, wrap(async (req, res) => {
        const member = await identify(req, res); if (!member) return;
        const asset = await service.asset(member, req.params.key, req.params.kind);
        if (!asset) return res.status(404).json({ ok: false, error: 'not_available' });
        const size = asset.bytes.length;
        res.set('Content-Type', asset.contentType);
        if (req.params.kind === 'cover') return res.set('Content-Length', String(size)).end(asset.bytes);
        res.set({ 'Accept-Ranges': 'bytes', 'Content-Disposition': req.query.download === '1'
            ? `attachment; filename="${experienceMeditation.filename}"` : 'inline' });
        let range;
        try { range = experienceAudioRange(req.get('range'), size); }
        catch (error) { res.set('Content-Range', `bytes */${size}`); throw error; }
        if (!range) return res.set('Content-Length', String(size)).end(asset.bytes);
        res.status(206).set({ 'Content-Range': `bytes ${range.start}-${range.end}/${size}`,
            'Content-Length': String(range.end - range.start + 1) }).end(asset.bytes.subarray(range.start, range.end + 1));
    }));
    app.put('/api/admin/experience/meditations/:key/:kind', sameOrigin,
        wrap(async (req, res, next) => {
            const member = await identify(req, res, true); if (!member) return;
            req.experienceMeditationAdmin = member;
            next();
        }), express.raw({ type: ['audio/mpeg', 'image/png', 'image/jpeg'], limit: '60mb', inflate: false }),
        wrap(async (req, res) => {
            const asset = await service.save(req.experienceMeditationAdmin, req.params.key, req.params.kind,
                String(req.get('content-type') || '').split(';')[0].toLowerCase(), req.body, req.query.reviewed === '1');
            res.status(201).json({ ok: true, asset });
        }));
};
