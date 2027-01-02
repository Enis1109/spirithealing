import { createHash, timingSafeEqual } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

// Private review copy only. No public asset or folder is mounted.
// Store a digest of a high-entropy random capability, never the link itself.
const preview = Object.freeze({
  digest: '28aea61441f3da00b52c9ecfde0166b2acc8dfcbb189b9dfbf14038514f230b7',
  expires: Date.parse('2027-02-01T00:00:00+01:00'),
  name: 'Rauhnacht-1-Im-Koerper-Wurzeln-schlagen.mp3',
  bytes: 35425695,
});

// Participant replay: separate capability and file; no access to the January probe.
const replay = Object.freeze({
  digest: 'd5451b712b8359dbb49af89c2cc666d6161deed4a0746c2fca4f4c807540a5fe',
  expires: Date.parse('2028-01-01T00:00:00+01:00'),
  name: 'Spirit-Healing-Meditation-Die-13-Wuensche.mp3',
  bytes: 57272598,
});

export function permitsReview(value, item, now = Date.now()) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(value) || now >= item.expires) return false;
  const expected = Buffer.from(item.digest, 'hex');
  const actual = createHash('sha256').update(value).digest();
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function privateAudioPaths(base, home = homedir(), item = preview) {
  const suffix = '/domains/spirit-healing.tr/';
  const roots = [path.join(home, 'domains', 'spirit-healing.tr')];
  const i = base.indexOf(suffix);
  if (i >= 0) roots.unshift(base.slice(0, i + suffix.length));
  return [...new Set(roots.map(root =>
    path.join(root, 'nodejs', 'rauhnaechte-intern-2026-27', item.name)))];
}

// Same private capability model as the replay. Only its one-way digest is
// stored here. An explicit empty override disables this route at startup.
const participantAccess = {
  RAUNAECHTE_JANUARY_ACCESS_SHA256: process.env.RAUNAECHTE_JANUARY_ACCESS_SHA256 ?? '6d31c20c5618383e0bfebb9bbaf100d514a34584d4fafa7a46fb14d98ef5124d',
  RAUNAECHTE_FEBRUARY_ACCESS_SHA256: process.env.RAUNAECHTE_FEBRUARY_ACCESS_SHA256 ?? '772b5558d84e9e642451ef023fc2732d94787be756b2fc848732923c2b78189b',
  RAUNAECHTE_MARCH_ACCESS_SHA256: process.env.RAUNAECHTE_MARCH_ACCESS_SHA256 ?? '7d869a4f225f2358dc26638516ac8fe481c83c331d8b2112d79ae4ea0b960d98',
  RAUNAECHTE_APRIL_ACCESS_SHA256: process.env.RAUNAECHTE_APRIL_ACCESS_SHA256 ?? 'a44eebeef3e306d447a6d72de394311e633016e6390f700cc482dc0714a2c0dd',
  RAUNAECHTE_MAY_ACCESS_SHA256: process.env.RAUNAECHTE_MAY_ACCESS_SHA256 ?? 'b6ab603b5b4c53f72cecec3bff5a256f416b054cadc5ae7c3b2de62a8bd9ee18',
  RAUNAECHTE_JUNE_ACCESS_SHA256: process.env.RAUNAECHTE_JUNE_ACCESS_SHA256 ?? '7f3d5e0645b470e12a75530cc5d156363ad6f9fa8c44bbde1ea8a2cbd787aeff',
  RAUNAECHTE_JULY_ACCESS_SHA256: process.env.RAUNAECHTE_JULY_ACCESS_SHA256 ?? '2bfa8b08fb214b65afaa76d0015c99255997414c50aff1c0a78950c63c732835',
  RAUNAECHTE_AUGUST_ACCESS_SHA256: process.env.RAUNAECHTE_AUGUST_ACCESS_SHA256 ?? 'f765a2d98e2b098820cbdc27517793bd338e21a12642142528dbc4c381fd164a',
  RAUNAECHTE_SEPTEMBER_ACCESS_SHA256: process.env.RAUNAECHTE_SEPTEMBER_ACCESS_SHA256 ?? 'a164871a77522c667e6a361f6b3545da475ac38702d1b412299a52743f47a028',
  RAUNAECHTE_OCTOBER_ACCESS_SHA256: process.env.RAUNAECHTE_OCTOBER_ACCESS_SHA256 ?? 'c622f11893021d941dc93d4f6e67bbea82beb3e54192a867ab0199e61514b56a',
  RAUNAECHTE_DECEMBER_ACCESS_SHA256: process.env.RAUNAECHTE_DECEMBER_ACCESS_SHA256 ?? '20a1272897b45bc2654027601643256a75c420f8c86d6aba142278aa402f841b',
  RAUNAECHTE_NOVEMBER_ACCESS_SHA256: process.env.RAUNAECHTE_NOVEMBER_ACCESS_SHA256 ?? '9f29bfb78296ffc00bdca298b65b84480d7ca405bea506c3e7899615d83c168b',
};

export function registerRaunaechtePreview(app, base, env = participantAccess) {
  registerProtectedAudio(app, base, '/api/rauhnaechte/probe/:key/:action', preview);
  registerProtectedAudio(app, base, '/api/rauhnaechte/meditation-13-wuensche/:key/:action', replay);
  const digest = env.RAUNAECHTE_JANUARY_ACCESS_SHA256;
  if (/^[0-9a-f]{64}$/.test(digest ?? '') && digest !== preview.digest && digest !== replay.digest) {
    registerProtectedAudio(app, base, '/api/rauhnaechte/januar-2027/:key/:action', {
      digest,
      expires: replay.expires,
      name: 'Rauhnacht-1-Im-Koerper-Wurzeln-schlagen.mp3',
      bytes: 35425695,
      sha256: 'fb04aef375f24a8af01472287f6faa110273527fc2bf20dd26ce98680b267da6',
    });
  }
  const february = env.RAUNAECHTE_FEBRUARY_ACCESS_SHA256;
  if (typeof february === 'string' && /^[0-9a-f]{64}$/.test(february)
      && ![preview.digest, replay.digest, digest, participantAccess.RAUNAECHTE_JANUARY_ACCESS_SHA256].includes(february)) {
    registerProtectedAudio(app, base, '/api/rauhnaechte/februar-2027/:key/:action', {
      digest: february,
      expires: replay.expires,
      name: 'Rauhnacht-2-Der-leisen-Fuehrung-lauschen.mp3',
      bytes: 46411651,
      sha256: '6c2af4932f75dca236051d492a4180f88804fd463072c7c98e48ff650608f480',
    });
  }
  const march = env.RAUNAECHTE_MARCH_ACCESS_SHA256;
  if (typeof march === 'string' && /^[0-9a-f]{64}$/.test(march)
      && ![preview.digest, replay.digest, digest, february,
        participantAccess.RAUNAECHTE_JANUARY_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_FEBRUARY_ACCESS_SHA256].includes(march)) {
    registerProtectedAudio(app, base, '/api/rauhnaechte/maerz-2027/:key/:action', {
      digest: march,
      expires: replay.expires,
      name: 'Rauhnacht-3-Dem-inneren-Ja-folgen.mp3',
      bytes: 47525891,
      sha256: '447e07427cd815d98256e30b1344620b9cdb400251685653ea63cf66aff52efe',
    });
  }
  const april = env.RAUNAECHTE_APRIL_ACCESS_SHA256;
  if (typeof april === 'string' && /^[0-9a-f]{64}$/.test(april)
      && ![preview.digest, replay.digest, digest, february, march,
        participantAccess.RAUNAECHTE_JANUARY_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_FEBRUARY_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_MARCH_ACCESS_SHA256].includes(april)) {
    registerProtectedAudio(app, base, '/api/rauhnaechte/april-2027/:key/:action', {
      digest: april,
      expires: replay.expires,
      name: 'Rauhnacht-4-April-Den-ersten-Schritt-verkoerpern-Neu.mp3',
      bytes: 38842989,
      sha256: '374d271a23c5cc0d9244926cd0d7de2d793d88abbf31d88ed3a20929d7fc7bf2',
    });
  }
  const may = env.RAUNAECHTE_MAY_ACCESS_SHA256;
  if (typeof may === 'string' && /^[0-9a-f]{64}$/.test(may)
      && ![preview.digest, replay.digest, digest, february, march, april,
        participantAccess.RAUNAECHTE_JANUARY_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_FEBRUARY_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_MARCH_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_APRIL_ACCESS_SHA256].includes(may)) {
    registerProtectedAudio(app, base, '/api/rauhnaechte/mai-2027/:key/:action', {
      digest: may,
      expires: replay.expires,
      name: 'Rauhnacht-5-Freude-in-die-Umsetzung-holen.mp3',
      bytes: 48983910,
      sha256: 'f262222f4aafc8284f156c8fb0161be0c09929eaddeb76514f8f25b0ec8b8948',
    });
  }
  const june = env.RAUNAECHTE_JUNE_ACCESS_SHA256;
  if (typeof june === 'string' && /^[0-9a-f]{64}$/.test(june)
      && ![preview.digest, replay.digest, digest, february, march, april, may,
        participantAccess.RAUNAECHTE_JANUARY_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_FEBRUARY_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_MARCH_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_APRIL_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_MAY_ACCESS_SHA256].includes(june)) {
    registerProtectedAudio(app, base, '/api/rauhnaechte/juni-2027/:key/:action', {
      digest: june,
      expires: replay.expires,
      name: 'Rauhnacht-6-Unterstuetzung-wirklich-annehmen.mp3',
      bytes: 49179463,
      sha256: '596147febd6424c8468aba2ccd94287552e8e27528dc854b389f18cacc62812e',
    });
  }
  const july = env.RAUNAECHTE_JULY_ACCESS_SHA256;
  if (typeof july === 'string' && /^[0-9a-f]{64}$/.test(july)
      && ![preview.digest, replay.digest, digest, february, march, april, may, june,
        participantAccess.RAUNAECHTE_JANUARY_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_FEBRUARY_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_MARCH_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_APRIL_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_MAY_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_JUNE_ACCESS_SHA256].includes(july)) {
    registerProtectedAudio(app, base, '/api/rauhnaechte/juli-2027/:key/:action', {
      digest: july,
      expires: replay.expires,
      name: 'Rauhnacht-7-Die-eigene-Gabe-naehren.mp3',
      bytes: 48281811,
      sha256: '993eb011f1452669e84badd9759eba2f4921445218f267d6de3a73bfe39482af',
    });
  }
  const august = env.RAUNAECHTE_AUGUST_ACCESS_SHA256;
  if (typeof august === 'string' && /^[0-9a-f]{64}$/.test(august)
      && ![preview.digest, replay.digest, digest, february, march, april, may, june, july,
        participantAccess.RAUNAECHTE_JANUARY_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_FEBRUARY_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_MARCH_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_APRIL_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_MAY_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_JUNE_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_JULY_ACCESS_SHA256].includes(august)) {
    registerProtectedAudio(app, base, '/api/rauhnaechte/august-2027/:key/:action', {
      digest: august,
      expires: replay.expires,
      name: 'Rauhnacht-8-Das-Herz-sichtbar-machen.mp3',
      bytes: 41060085,
      sha256: '0f0e52435796e0ef260f42001dc90a275c3838b45dbd9a7887942b699532a2ec',
    });
  }
  const september = env.RAUNAECHTE_SEPTEMBER_ACCESS_SHA256;
  if (typeof september === 'string' && /^[0-9a-f]{64}$/.test(september)
      && ![preview.digest, replay.digest, digest, february, march, april, may, june, july, august,
        participantAccess.RAUNAECHTE_JANUARY_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_FEBRUARY_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_MARCH_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_APRIL_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_MAY_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_JUNE_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_JULY_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_AUGUST_ACCESS_SHA256].includes(september)) {
    registerProtectedAudio(app, base, '/api/rauhnaechte/september-2027/:key/:action', {
      digest: september,
      expires: replay.expires,
      name: 'Rauhnacht-9-Erkennen-was-mich-beim-Dranbleiben-traegt.mp3',
      bytes: 38864424,
      sha256: '4966bc1d31aef89fda67166904f4b130590f8363cb27ac13229195fe58d614e6',
    });
  }
  const october = env.RAUNAECHTE_OCTOBER_ACCESS_SHA256;
  if (typeof october === 'string' && /^[0-9a-f]{64}$/.test(october)
      && ![preview.digest, replay.digest, digest, february, march, april, may, june, july, august, september,
        participantAccess.RAUNAECHTE_JANUARY_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_FEBRUARY_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_MARCH_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_APRIL_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_MAY_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_JUNE_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_JULY_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_AUGUST_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_SEPTEMBER_ACCESS_SHA256].includes(october)) {
    registerProtectedAudio(app, base, '/api/rauhnaechte/oktober-2027/:key/:action', {
      digest: october,
      expires: replay.expires,
      name: 'Rauhnacht-10-Meine-Wahrheit-in-Verbindung-aussprechen.mp3',
      bytes: 41804525,
      sha256: '4105a9f17142253504acc62282ac075b5dd10df339157ff59a9f5522e479aed5',
    });
  }
  const december = env.RAUNAECHTE_DECEMBER_ACCESS_SHA256;
  if (typeof december === 'string' && /^[0-9a-f]{64}$/.test(december)
      && ![preview.digest, replay.digest, digest, february, march, april, may, june, july, august, september, october,
        participantAccess.RAUNAECHTE_JANUARY_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_FEBRUARY_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_MARCH_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_APRIL_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_MAY_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_JUNE_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_JULY_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_AUGUST_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_SEPTEMBER_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_OCTOBER_ACCESS_SHA256].includes(december)) {
    registerProtectedAudio(app, base, '/api/rauhnaechte/dezember-2027/:key/:action', {
      digest: december,
      expires: replay.expires,
      name: 'Rauhnacht-12-Die-Essenz-im-Alltag-leben.mp3',
      bytes: 42476273,
      sha256: 'c31e7cc21d7ce6c0032aca8b7f126dde0d535d91b2f664cfed2dca071f021c2b',
    });
  }
  const november = env.RAUNAECHTE_NOVEMBER_ACCESS_SHA256;
  if (typeof november === 'string' && /^[0-9a-f]{64}$/.test(november)
      && ![preview.digest, replay.digest, digest, february, march, april, may, june, july, august, september, october, december,
        participantAccess.RAUNAECHTE_JANUARY_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_FEBRUARY_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_MARCH_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_APRIL_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_MAY_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_JUNE_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_JULY_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_AUGUST_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_SEPTEMBER_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_OCTOBER_ACCESS_SHA256,
        participantAccess.RAUNAECHTE_DECEMBER_ACCESS_SHA256].includes(november)) {
    registerProtectedAudio(app, base, '/api/rauhnaechte/november-2027/:key/:action', {
      digest: november,
      expires: replay.expires,
      name: 'Rauhnacht-11-Einen-alten-Auftrag-verabschieden.mp3',
      bytes: 42059015,
      sha256: 'a65bffaa90b41f7660cd0ca423777e47856566746c4840a96e4861b62af15939',
    });
  }
}

// Validate the complete private master before serving even a short byte range.
// Concurrent playback requests share the same in-flight check until the file changes.
async function checkAudio(file, expected) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex') === expected;
}

function registerProtectedAudio(app, base, route, item) {
  const files = privateAudioPaths(base, homedir(), item);
  const verified = new Map();
  app.get(route, async (req, res) => {
    res.set({
      'Cache-Control': 'private, no-store, no-transform',
      'Referrer-Policy': 'no-referrer',
      'X-Robots-Tag': 'noindex, nofollow, noarchive',
      'X-Content-Type-Options': 'nosniff',
    });
    const { key, action } = req.params;
    if (!['hoeren', 'speichern'].includes(action) || !permitsReview(key, item)) {
      return res.status(404).end();
    }
    for (const file of files) {
      let entry;
      try { entry = await stat(file); } catch { continue; }
      if (!entry.isFile() || entry.size !== item.bytes) continue;
      if (item.sha256) {
        const stamp = [entry.dev, entry.ino, entry.size, entry.mtimeMs, entry.ctimeMs].join(':');
        if (verified.get(file)?.stamp !== stamp) {
          const valid = checkAudio(file, item.sha256).catch(() => {
            if (verified.get(file)?.stamp === stamp) verified.delete(file);
            return false;
          });
          verified.set(file, { stamp, valid });
        }
        if (!(await verified.get(file).valid)) continue;
        res.set('Repr-Digest', 'sha-256=:' + Buffer.from(item.sha256, 'hex').toString('base64') + ':');
      }
      const disposition = action === 'speichern' ? 'attachment' : 'inline';
      res.set('Content-Disposition', disposition + '; filename="' + item.name + '"');
      res.type('audio/mpeg');
      return res.sendFile(file, { acceptRanges: true, cacheControl: false, dotfiles: 'deny' }, err => {
        if (!err || res.writableEnded || res.destroyed) return;
        if (res.headersSent) return res.end();
        return res.status(err.status === 416 ? 416 : 404).end();
      });
    }
    return res.status(503).end();
  });
}
