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
  registerRaunaechtePreview({get(url,handler){ handlers.set(url,handler); }},'/app',{});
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

test('January accepts only a separate participant key and allows deactivation', async () => {
  const key = randomBytes(32).toString('base64url');
  const digest = createHash('sha256').update(key).digest('hex');
  function routes(value) {
    const handlers = new Map();
    registerRaunaechtePreview({get(route, handler) { handlers.set(route, handler); }}, '/app',
      { RAUNAECHTE_JANUARY_ACCESS_SHA256: value });
    return handlers;
  }
  const url = '/api/rauhnaechte/januar-2027/:key/:action';
  for (const value of [undefined, '', key, 'x'.repeat(64)]) assert.equal(routes(value).has(url), false);
  const handlers = routes(digest);
  assert.equal(handlers.size, 3);
  async function invoke(handler, k, action) {
    let result, headers;
    await handler({params:{key:k,action}},{
      set(h) { headers = h; },
      status(s) { result = s; return this; },
      end() {}
    });
    assert.match(headers['Cache-Control'], /no-store/);
    assert.match(headers['X-Robots-Tag'], /noindex/);
    assert.equal(headers['Referrer-Policy'], 'no-referrer');
    return result;
  }
  for (const [route, handler] of handlers) {
    for (const action of ['hoeren','speichern']) {
      assert.equal(await invoke(handler, randomBytes(32).toString('base64url'), action), 404);
      if (route !== url) assert.equal(await invoke(handler, key, action), 404);
    }
  }
  assert.equal(await invoke(handlers.get(url), key, 'preview'), 404);
});

test('production January access is isolated from both existing links', async () => {
  const routes = new Map();
  registerRaunaechtePreview({get(route, fn) { routes.set(route, fn); }}, '/app');
  assert.equal(routes.size, 14);
  assert.equal(typeof routes.get('/api/rauhnaechte/november-2027/:key/:action'), 'function');
  assert.equal(typeof routes.get('/api/rauhnaechte/dezember-2027/:key/:action'), 'function');
  assert.equal(typeof routes.get('/api/rauhnaechte/oktober-2027/:key/:action'), 'function');
  assert.equal(typeof routes.get('/api/rauhnaechte/september-2027/:key/:action'), 'function');
  assert.equal(typeof routes.get('/api/rauhnaechte/august-2027/:key/:action'), 'function');
  assert.equal(typeof routes.get('/api/rauhnaechte/juli-2027/:key/:action'), 'function');
  assert.equal(typeof routes.get('/api/rauhnaechte/juni-2027/:key/:action'), 'function');
  assert.equal(typeof routes.get('/api/rauhnaechte/mai-2027/:key/:action'), 'function');
  assert.equal(typeof routes.get('/api/rauhnaechte/april-2027/:key/:action'), 'function');
  assert.equal(typeof routes.get('/api/rauhnaechte/maerz-2027/:key/:action'), 'function');
  assert.equal(typeof routes.get('/api/rauhnaechte/februar-2027/:key/:action'), 'function');
  const january = routes.get('/api/rauhnaechte/januar-2027/:key/:action');
  assert.equal(typeof january, 'function');
  for (const action of ['hoeren', 'speichern']) {
    let result;
    await january({params: {action, key: randomBytes(32).toString('base64url')}}, {
      set(headers) { assert.match(headers['X-Robots-Tag'], /noindex/); },
      status(code) { result = code; return this; },
      end() {},
    });
    assert.equal(result, 404);
  }
});

test('February is separately revocable and the two monthly keys are not interchangeable', async () => {
  const hash = k => createHash('sha256').update(k).digest('hex');
  const jan = randomBytes(32).toString('base64url');
  const feb = randomBytes(32).toString('base64url');
  const route = '/api/rauhnaechte/februar-2027/:key/:action';
  function routes(value) {
    const handlers = new Map();
    registerRaunaechtePreview({get(path, fn) { handlers.set(path, fn); }}, '/app', {
      RAUNAECHTE_JANUARY_ACCESS_SHA256: hash(jan),
      RAUNAECHTE_FEBRUARY_ACCESS_SHA256: value,
    });
    return handlers;
  }
  for (const value of [undefined, '', feb, hash(jan), 'x'.repeat(64)]) {
    const r = routes(value);
    assert.equal(r.has(route), false);
    assert.equal(r.size, 3);
  }
  const active = routes(hash(feb));
  assert.equal(active.size, 4);
  for (const [path, handler] of active) {
    for (const action of ['hoeren', 'speichern', 'other']) {
      let status;
      const key = path === route && action !== 'other' ? jan : feb;
      await handler({params: {key, action}}, {
        set(headers) { assert.match(headers['Cache-Control'], /private, no-store/); },
        status(code) { status = code; return this; },
        end() {},
      });
      assert.equal(status, 404);
    }
  }
});

test('March uses a separate revocable participant key and rejects cross-month access', async () => {
  const hash = value => createHash('sha256').update(value).digest('hex');
  const keys = Array.from({ length: 3 }, () => randomBytes(32).toString('base64url'));
  const route = '/api/rauhnaechte/maerz-2027/:key/:action';
  function routes(march) {
    const map = new Map();
    registerRaunaechtePreview({get(path, fn) { map.set(path, fn); }}, '/app', {
      RAUNAECHTE_JANUARY_ACCESS_SHA256: hash(keys[0]),
      RAUNAECHTE_FEBRUARY_ACCESS_SHA256: hash(keys[1]),
      RAUNAECHTE_MARCH_ACCESS_SHA256: march,
    });
    return map;
  }
  for (const value of [undefined, '', keys[2], 'z'.repeat(64), hash(keys[0]), hash(keys[1])]) {
    const map = routes(value);
    assert.equal(map.has(route), false);
    assert.equal(map.size, 4);
  }
  const active = routes(hash(keys[2]));
  assert.equal(active.size, 5);
  for (const [path, handler] of active) {
    for (const action of ['hoeren', 'speichern', 'other']) {
      const testKeys = path === route && action !== 'other' ? keys.slice(0, 2) : [keys[2]];
      for (const key of testKeys) {
        let status;
        await handler({params: {key, action}}, {
          set(headers) { assert.match(headers['Cache-Control'], /private, no-store/); },
          status(code) { status = code; return this; },
          end() {},
        });
        assert.equal(status, 404);
      }
    }
  }
});

test('April uses a separate revocable participant key and rejects cross-month access', async () => {
  const hash = value => createHash('sha256').update(value).digest('hex');
  const keys = Array.from({ length: 4 }, () => randomBytes(32).toString('base64url'));
  const route = '/api/rauhnaechte/april-2027/:key/:action';
  function routes(april) {
    const map = new Map();
    registerRaunaechtePreview({get(path, fn) { map.set(path, fn); }}, '/app', {
      RAUNAECHTE_JANUARY_ACCESS_SHA256: hash(keys[0]),
      RAUNAECHTE_FEBRUARY_ACCESS_SHA256: hash(keys[1]),
      RAUNAECHTE_MARCH_ACCESS_SHA256: hash(keys[2]),
      RAUNAECHTE_APRIL_ACCESS_SHA256: april,
    });
    return map;
  }
  for (const value of [undefined, '', keys[3], 'z'.repeat(64), hash(keys[0]), hash(keys[1]), hash(keys[2])]) {
    const map = routes(value);
    assert.equal(map.has(route), false);
    assert.equal(map.size, 5);
  }
  const active = routes(hash(keys[3]));
  assert.equal(active.size, 6);
  for (const [path, handler] of active) {
    for (const action of ['hoeren', 'speichern', 'other']) {
      const testKeys = path === route && action !== 'other' ? keys.slice(0, 3) : [keys[3]];
      for (const key of testKeys) {
        let status;
        await handler({params: {key, action}}, {
          set(headers) { assert.match(headers['Cache-Control'], /private, no-store/); },
          status(code) { status = code; return this; },
          end() {},
        });
        assert.equal(status, 404);
      }
    }
  }
});

test('May uses a separate revocable participant key and rejects cross-month access', async () => {
  const hash = value => createHash('sha256').update(value).digest('hex');
  const keys = Array.from({ length: 5 }, () => randomBytes(32).toString('base64url'));
  const route = '/api/rauhnaechte/mai-2027/:key/:action';
  function routes(may) {
    const map = new Map();
    registerRaunaechtePreview({get(path, fn) { map.set(path, fn); }}, '/app', {
      RAUNAECHTE_JANUARY_ACCESS_SHA256: hash(keys[0]),
      RAUNAECHTE_FEBRUARY_ACCESS_SHA256: hash(keys[1]),
      RAUNAECHTE_MARCH_ACCESS_SHA256: hash(keys[2]),
      RAUNAECHTE_APRIL_ACCESS_SHA256: hash(keys[3]),
      RAUNAECHTE_MAY_ACCESS_SHA256: may,
    });
    return map;
  }
  for (const value of [undefined, '', keys[4], 'z'.repeat(64), hash(keys[0]), hash(keys[1]), hash(keys[2]), hash(keys[3])]) {
    const map = routes(value);
    assert.equal(map.has(route), false);
    assert.equal(map.size, 6);
  }
  const active = routes(hash(keys[4]));
  assert.equal(active.size, 7);
  for (const [path, handler] of active) {
    for (const action of ['hoeren', 'speichern', 'other']) {
      const testKeys = path === route && action !== 'other' ? keys.slice(0, 4) : [keys[4]];
      for (const key of testKeys) {
        let status;
        await handler({params: {key, action}}, {
          set(headers) { assert.match(headers['Cache-Control'], /private, no-store/); },
          status(code) { status = code; return this; },
          end() {},
        });
        assert.equal(status, 404);
      }
    }
  }
});

test('June uses a separate revocable participant key and rejects cross-month access', async () => {
  const hash = value => createHash('sha256').update(value).digest('hex');
  const keys = Array.from({ length: 6 }, () => randomBytes(32).toString('base64url'));
  const route = '/api/rauhnaechte/juni-2027/:key/:action';
  function routes(june) {
    const map = new Map();
    registerRaunaechtePreview({get(path, fn) { map.set(path, fn); }}, '/app', {
      RAUNAECHTE_JANUARY_ACCESS_SHA256: hash(keys[0]),
      RAUNAECHTE_FEBRUARY_ACCESS_SHA256: hash(keys[1]),
      RAUNAECHTE_MARCH_ACCESS_SHA256: hash(keys[2]),
      RAUNAECHTE_APRIL_ACCESS_SHA256: hash(keys[3]),
      RAUNAECHTE_MAY_ACCESS_SHA256: hash(keys[4]),
      RAUNAECHTE_JUNE_ACCESS_SHA256: june,
    });
    return map;
  }
  for (const value of [undefined, '', keys[5], 'z'.repeat(64), hash(keys[0]), hash(keys[1]), hash(keys[2]), hash(keys[3]), hash(keys[4])]) {
    const map = routes(value);
    assert.equal(map.has(route), false);
    assert.equal(map.size, 7);
  }
  const active = routes(hash(keys[5]));
  assert.equal(active.size, 8);
  for (const [path, handler] of active) {
    for (const action of ['hoeren', 'speichern', 'other']) {
      const testKeys = path === route && action !== 'other' ? keys.slice(0, 5) : [keys[5]];
      for (const key of testKeys) {
        let status;
        await handler({params: {key, action}}, {
          set(headers) { assert.match(headers['Cache-Control'], /private, no-store/); },
          status(code) { status = code; return this; },
          end() {},
        });
        assert.equal(status, 404);
      }
    }
  }
});

test('July uses a separate revocable participant key and rejects cross-month access', async () => {
  const hash = value => createHash('sha256').update(value).digest('hex');
  const keys = Array.from({ length: 7 }, () => randomBytes(32).toString('base64url'));
  const route = '/api/rauhnaechte/juli-2027/:key/:action';
  function routes(july) {
    const map = new Map();
    registerRaunaechtePreview({get(path, fn) { map.set(path, fn); }}, '/app', {
      RAUNAECHTE_JANUARY_ACCESS_SHA256: hash(keys[0]),
      RAUNAECHTE_FEBRUARY_ACCESS_SHA256: hash(keys[1]),
      RAUNAECHTE_MARCH_ACCESS_SHA256: hash(keys[2]),
      RAUNAECHTE_APRIL_ACCESS_SHA256: hash(keys[3]),
      RAUNAECHTE_MAY_ACCESS_SHA256: hash(keys[4]),
      RAUNAECHTE_JUNE_ACCESS_SHA256: hash(keys[5]),
      RAUNAECHTE_JULY_ACCESS_SHA256: july,
    });
    return map;
  }
  for (const value of [undefined, '', keys[6], 'z'.repeat(64), hash(keys[0]), hash(keys[1]), hash(keys[2]), hash(keys[3]), hash(keys[4]), hash(keys[5])]) {
    const map = routes(value);
    assert.equal(map.has(route), false);
    assert.equal(map.size, 8);
  }
  const active = routes(hash(keys[6]));
  assert.equal(active.size, 9);
  for (const [path, handler] of active) {
    for (const action of ['hoeren', 'speichern', 'other']) {
      const testKeys = path === route && action !== 'other' ? keys.slice(0, 6) : [keys[6]];
      for (const key of testKeys) {
        let status;
        await handler({params: {key, action}}, {
          set(headers) { assert.match(headers['Cache-Control'], /private, no-store/); },
          status(code) { status = code; return this; },
          end() {},
        });
        assert.equal(status, 404);
      }
    }
  }
});

test('August uses a separate revocable participant key and rejects cross-month access', async () => {
  const hash = value => createHash('sha256').update(value).digest('hex');
  const keys = Array.from({ length: 8 }, () => randomBytes(32).toString('base64url'));
  const route = '/api/rauhnaechte/august-2027/:key/:action';
  function routes(august) {
    const map = new Map();
    registerRaunaechtePreview({get(path, fn) { map.set(path, fn); }}, '/app', {
      RAUNAECHTE_JANUARY_ACCESS_SHA256: hash(keys[0]),
      RAUNAECHTE_FEBRUARY_ACCESS_SHA256: hash(keys[1]),
      RAUNAECHTE_MARCH_ACCESS_SHA256: hash(keys[2]),
      RAUNAECHTE_APRIL_ACCESS_SHA256: hash(keys[3]),
      RAUNAECHTE_MAY_ACCESS_SHA256: hash(keys[4]),
      RAUNAECHTE_JUNE_ACCESS_SHA256: hash(keys[5]),
      RAUNAECHTE_JULY_ACCESS_SHA256: hash(keys[6]),
      RAUNAECHTE_AUGUST_ACCESS_SHA256: august,
    });
    return map;
  }
  for (const value of [undefined, '', keys[7], 'z'.repeat(64), hash(keys[0]), hash(keys[1]), hash(keys[2]), hash(keys[3]), hash(keys[4]), hash(keys[5]), hash(keys[6])]) {
    const map = routes(value);
    assert.equal(map.has(route), false);
    assert.equal(map.size, 9);
  }
  const active = routes(hash(keys[7]));
  assert.equal(active.size, 10);
  for (const [path, handler] of active) {
    for (const action of ['hoeren', 'speichern', 'other']) {
      const testKeys = path === route && action !== 'other' ? keys.slice(0, 7) : [keys[7]];
      for (const key of testKeys) {
        let status;
        await handler({params: {key, action}}, {
          set(headers) { assert.match(headers['Cache-Control'], /private, no-store/); },
          status(code) { status = code; return this; },
          end() {},
        });
        assert.equal(status, 404);
      }
    }
  }
});

test('September uses a separate revocable participant key and rejects cross-month access', async () => {
  const hash = value => createHash('sha256').update(value).digest('hex');
  const keys = Array.from({ length: 9 }, () => randomBytes(32).toString('base64url'));
  const route = '/api/rauhnaechte/september-2027/:key/:action';
  function routes(september) {
    const map = new Map();
    registerRaunaechtePreview({get(path, fn) { map.set(path, fn); }}, '/app', {
      RAUNAECHTE_JANUARY_ACCESS_SHA256: hash(keys[0]),
      RAUNAECHTE_FEBRUARY_ACCESS_SHA256: hash(keys[1]),
      RAUNAECHTE_MARCH_ACCESS_SHA256: hash(keys[2]),
      RAUNAECHTE_APRIL_ACCESS_SHA256: hash(keys[3]),
      RAUNAECHTE_MAY_ACCESS_SHA256: hash(keys[4]),
      RAUNAECHTE_JUNE_ACCESS_SHA256: hash(keys[5]),
      RAUNAECHTE_JULY_ACCESS_SHA256: hash(keys[6]),
      RAUNAECHTE_AUGUST_ACCESS_SHA256: hash(keys[7]),
      RAUNAECHTE_SEPTEMBER_ACCESS_SHA256: september,
    });
    return map;
  }
  for (const value of [undefined, '', keys[8], 'z'.repeat(64), hash(keys[0]), hash(keys[1]), hash(keys[2]), hash(keys[3]), hash(keys[4]), hash(keys[5]), hash(keys[6]), hash(keys[7])]) {
    const map = routes(value);
    assert.equal(map.has(route), false);
    assert.equal(map.size, 10);
  }
  const active = routes(hash(keys[8]));
  assert.equal(active.size, 11);
  for (const [path, handler] of active) {
    for (const action of ['hoeren', 'speichern', 'other']) {
      const testKeys = path === route && action !== 'other' ? keys.slice(0, 8) : [keys[8]];
      for (const key of testKeys) {
        let status;
        await handler({params: {key, action}}, {
          set(headers) { assert.match(headers['Cache-Control'], /private, no-store/); },
          status(code) { status = code; return this; },
          end() {},
        });
        assert.equal(status, 404);
      }
    }
  }
});

test('October uses a separate revocable participant key and rejects cross-month access', async () => {
  const hash = value => createHash('sha256').update(value).digest('hex');
  const keys = Array.from({ length: 10 }, () => randomBytes(32).toString('base64url'));
  const route = '/api/rauhnaechte/oktober-2027/:key/:action';
  function routes(october) {
    const map = new Map();
    registerRaunaechtePreview({get(path, fn) { map.set(path, fn); }}, '/app', {
      RAUNAECHTE_JANUARY_ACCESS_SHA256: hash(keys[0]),
      RAUNAECHTE_FEBRUARY_ACCESS_SHA256: hash(keys[1]),
      RAUNAECHTE_MARCH_ACCESS_SHA256: hash(keys[2]),
      RAUNAECHTE_APRIL_ACCESS_SHA256: hash(keys[3]),
      RAUNAECHTE_MAY_ACCESS_SHA256: hash(keys[4]),
      RAUNAECHTE_JUNE_ACCESS_SHA256: hash(keys[5]),
      RAUNAECHTE_JULY_ACCESS_SHA256: hash(keys[6]),
      RAUNAECHTE_AUGUST_ACCESS_SHA256: hash(keys[7]),
      RAUNAECHTE_SEPTEMBER_ACCESS_SHA256: hash(keys[8]),
      RAUNAECHTE_OCTOBER_ACCESS_SHA256: october,
    });
    return map;
  }
  for (const value of [undefined, '', keys[9], 'z'.repeat(64), hash(keys[0]), hash(keys[1]), hash(keys[2]), hash(keys[3]), hash(keys[4]), hash(keys[5]), hash(keys[6]), hash(keys[7]), hash(keys[8])]) {
    const map = routes(value);
    assert.equal(map.has(route), false);
    assert.equal(map.size, 11);
  }
  const active = routes(hash(keys[9]));
  assert.equal(active.size, 12);
  for (const [path, handler] of active) {
    for (const action of ['hoeren', 'speichern', 'other']) {
      const testKeys = path === route && action !== 'other' ? keys.slice(0, 9) : [keys[9]];
      for (const key of testKeys) {
        let status;
        await handler({params: {key, action}}, {
          set(headers) { assert.match(headers['Cache-Control'], /private, no-store/); },
          status(code) { status = code; return this; },
          end() {},
        });
        assert.equal(status, 404);
      }
    }
  }
});

test('December uses a separate revocable participant key and rejects cross-month access', async () => {
  const hash = value => createHash('sha256').update(value).digest('hex');
  const keys = Array.from({ length: 11 }, () => randomBytes(32).toString('base64url'));
  const route = '/api/rauhnaechte/dezember-2027/:key/:action';
  function routes(december) {
    const map = new Map();
    registerRaunaechtePreview({get(path, fn) { map.set(path, fn); }}, '/app', {
      RAUNAECHTE_JANUARY_ACCESS_SHA256: hash(keys[0]),
      RAUNAECHTE_FEBRUARY_ACCESS_SHA256: hash(keys[1]),
      RAUNAECHTE_MARCH_ACCESS_SHA256: hash(keys[2]),
      RAUNAECHTE_APRIL_ACCESS_SHA256: hash(keys[3]),
      RAUNAECHTE_MAY_ACCESS_SHA256: hash(keys[4]),
      RAUNAECHTE_JUNE_ACCESS_SHA256: hash(keys[5]),
      RAUNAECHTE_JULY_ACCESS_SHA256: hash(keys[6]),
      RAUNAECHTE_AUGUST_ACCESS_SHA256: hash(keys[7]),
      RAUNAECHTE_SEPTEMBER_ACCESS_SHA256: hash(keys[8]),
      RAUNAECHTE_OCTOBER_ACCESS_SHA256: hash(keys[9]),
      RAUNAECHTE_DECEMBER_ACCESS_SHA256: december,
    });
    return map;
  }
  for (const value of [undefined, '', keys[10], 'z'.repeat(64), hash(keys[0]), hash(keys[1]), hash(keys[2]), hash(keys[3]), hash(keys[4]), hash(keys[5]), hash(keys[6]), hash(keys[7]), hash(keys[8]), hash(keys[9])]) {
    const map = routes(value);
    assert.equal(map.has(route), false);
    assert.equal(map.size, 12);
  }
  const active = routes(hash(keys[10]));
  assert.equal(active.size, 13);
  for (const [path, handler] of active) {
    for (const action of ['hoeren', 'speichern', 'other']) {
      const testKeys = path === route && action !== 'other' ? keys.slice(0, 10) : [keys[10]];
      for (const key of testKeys) {
        let status;
        await handler({params: {key, action}}, {
          set(headers) { assert.match(headers['Cache-Control'], /private, no-store/); },
          status(code) { status = code; return this; },
          end() {},
        });
        assert.equal(status, 404);
      }
    }
  }
});

test('November uses a separate revocable participant key and rejects cross-month access', async () => {
  const hash = value => createHash('sha256').update(value).digest('hex');
  const keys = Array.from({ length: 12 }, () => randomBytes(32).toString('base64url'));
  const route = '/api/rauhnaechte/november-2027/:key/:action';
  function routes(november) {
    const map = new Map();
    registerRaunaechtePreview({get(path, fn) { map.set(path, fn); }}, '/app', {
      RAUNAECHTE_JANUARY_ACCESS_SHA256: hash(keys[0]),
      RAUNAECHTE_FEBRUARY_ACCESS_SHA256: hash(keys[1]),
      RAUNAECHTE_MARCH_ACCESS_SHA256: hash(keys[2]),
      RAUNAECHTE_APRIL_ACCESS_SHA256: hash(keys[3]),
      RAUNAECHTE_MAY_ACCESS_SHA256: hash(keys[4]),
      RAUNAECHTE_JUNE_ACCESS_SHA256: hash(keys[5]),
      RAUNAECHTE_JULY_ACCESS_SHA256: hash(keys[6]),
      RAUNAECHTE_AUGUST_ACCESS_SHA256: hash(keys[7]),
      RAUNAECHTE_SEPTEMBER_ACCESS_SHA256: hash(keys[8]),
      RAUNAECHTE_OCTOBER_ACCESS_SHA256: hash(keys[9]),
      RAUNAECHTE_DECEMBER_ACCESS_SHA256: hash(keys[10]),
      RAUNAECHTE_NOVEMBER_ACCESS_SHA256: november,
    });
    return map;
  }
  for (const value of [undefined, '', keys[11], 'z'.repeat(64), hash(keys[0]), hash(keys[1]), hash(keys[2]), hash(keys[3]), hash(keys[4]), hash(keys[5]), hash(keys[6]), hash(keys[7]), hash(keys[8]), hash(keys[9]), hash(keys[10])]) {
    const map = routes(value);
    assert.equal(map.has(route), false);
    assert.equal(map.size, 13);
  }
  const active = routes(hash(keys[11]));
  assert.equal(active.size, 14);
  for (const [path, handler] of active) {
    for (const action of ['hoeren', 'speichern', 'other']) {
      const testKeys = path === route && action !== 'other' ? keys.slice(0, 11) : [keys[11]];
      for (const key of testKeys) {
        let status;
        await handler({params: {key, action}}, {
          set(headers) { assert.match(headers['Cache-Control'], /private, no-store/); },
          status(code) { status = code; return this; },
          end() {},
        });
        assert.equal(status, 404);
      }
    }
  }
});
