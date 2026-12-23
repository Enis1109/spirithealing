import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash,randomBytes } from 'node:crypto';
import { permitsReview, privateAudioPaths,registerRaunaechtePreview } from '../server/raunaechteAudio.js';

test('audio preview requires its exact unexpired random capability', () => {
  const value=randomBytes(32).toString('base64url');
  const item={ digest:createHash('sha256').update(value).digest('hex'),expires:200 };
  assert.equal(permitsReview(value,item,199),true);
  for(const invalid of [null,undefined,{},'','../','X'.repeat(43),value+'a']) {
    assert.equal(permitsReview(invalid,item,199),false);
  }
  assert.equal(permitsReview(value,item,200),false);
});

test('serve one file outside the web root and never use a caller-supplied filename', async () => {
  const paths=privateAudioPaths('/home/demo/domains/spirit-healing.tr/hbuilds/a/b','/home/demo');
  assert.equal(paths.length,1);
  assert.ok(paths[0].startsWith('/home/demo/domains/spirit-healing.tr/nodejs/rauhnaechte-intern-2026-27/'));
  const handlers = new Map();
  registerRaunaechtePreview({get(url,handler){ handlers.set(url,handler); }},'/app');
  assert.deepEqual([...handlers.keys()], [
    '/api/rauhnaechte/probe/:key/:action',
    '/api/rauhnaechte/meditation-13-wuensche/:key/:action',
  ]);
  for (const fn of handlers.values()) {
    for (const action of ['hoeren','speichern','../']) {
      for (const key of ['dummy','X'.repeat(43)]) {
        let code, headers;
        await fn({params:{key,action}}, {set(h){headers=h},status(s){code=s;return this},end(){}});
        assert.equal(code,404);
        assert.match(headers['Cache-Control'],/no-store/);
        assert.match(headers['X-Robots-Tag'],/noindex/);
      }
    }
  }
});
