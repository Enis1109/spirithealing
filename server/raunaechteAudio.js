import { createHash, timingSafeEqual } from 'node:crypto';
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

export function registerRaunaechtePreview(app, base) {
  registerProtectedAudio(app, base, '/api/rauhnaechte/probe/:key/:action', preview);
  registerProtectedAudio(app, base, '/api/rauhnaechte/meditation-13-wuensche/:key/:action', replay);
}

function registerProtectedAudio(app, base, route, item) {
  const files = privateAudioPaths(base, homedir(), item);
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
