import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const route = '/rauhnachtskalender';
const assets = new Set([
  'Logo-tuerkis.jpeg','kalender-2.jpg','kalender-3.jpg','kalender-4.jpg','zepter-original.jpg',
  'februar-12.jpg','februar-13.jpg','februar-14.jpg','februar-15.jpg','februar-16.jpg',
  'fonts/fonts.css','fonts/inter-latin-ext.woff2','fonts/inter-latin.woff2',
  'fonts/playfair-display-latin-ext.woff2','fonts/playfair-display-latin.woff2',
  'fonts/Inter-OFL.txt','fonts/Playfair-Display-OFL.txt',
]);

// Public information only: no checkout handler, no mail, no database.
export function registerRauhnachtskalenderInfo(app, distDirectory, {withdrawalEnabled=false}={}) {
  const pageDirectory = path.join(distDirectory, 'rauhnachtskalender');
  app.get([route, route+'/', route+'/index.html'], async (_req, res) => {
    try {
      let source = await readFile(path.join(pageDirectory, 'index.html'), 'utf8');
      // Keep the legal withdrawal link accessible during a later pause of paid bookings.
      if(withdrawalEnabled) source=source.replace('</header>','</header><div class="wrap" style="padding-top:1rem"><a class="button ghost" href="/rauhnachtskalender/widerruf">Vertrag widerrufen</a></div>');
      const inlineScripts = [...source.matchAll(/<script>([\s\S]*?)<\/script>/g)];
      if (inlineScripts.length !== 1) return res.sendStatus(503);
      // Exact gallery script only. No remote scripts, form actions, or browser network APIs.
      const scriptHash = createHash('sha256').update(inlineScripts[0][1]).digest('base64');
      res.set({
        'Content-Security-Policy': "default-src 'none'; script-src 'sha256-" + scriptHash + "'; style-src 'self' 'unsafe-inline'; img-src 'self'; font-src 'self'; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'",
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
      });
      return res.type('html').send(source);
    } catch {
      return res.status(503).type('text').send('Seite vorübergehend nicht verfügbar.');
    }
  });
  app.get(route+'/assets/*asset', (req, res) => {
    const name = Array.isArray(req.params.asset) ? req.params.asset.join('/') : String(req.params.asset || '');
    if (!assets.has(name)) return res.sendStatus(404);
    res.set('X-Content-Type-Options','nosniff');
    return res.sendFile(name, {root:path.join(pageDirectory,'assets'),dotfiles:'deny',maxAge:'1h'});
  });
  // No catch-all SPA fallback, direct unpublished files, POST or data entry.
  app.use(route, (_req,res) => res.sendStatus(404));
}
