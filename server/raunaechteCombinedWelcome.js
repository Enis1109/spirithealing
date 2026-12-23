import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { privateAudioPaths } from './raunaechteAudio.js';

const base = fileURLToPath(new URL('../', import.meta.url));
const pdfName = 'Rauhnaechte-Workbook-Final-2026-27.pdf';
const coverName = 'Rauhnaechte-Workbook-Cover-Final-2026-27.jpg';
const pdfDigest = '0b69cd49966c481f16102d95392205f03969c59c3ee23d57f2f05e2119987c1f';
const coverDigest = '71a40a9cc58297bd1327e9da4d6e4a1e704023426f529afee50c584e9a01e5c5';
const opening = Date.parse('2026-12-23T19:00:00+01:00');
const eveEnd = Date.parse('2026-12-24T00:00:00+01:00');
const dailyStart = Date.parse('2026-12-25T00:00:00+01:00');
const dailyEnd = Date.parse('2027-01-06T00:00:00+01:00');
const middle = Date.parse('2026-12-30T19:00:00+01:00');
const finish = Date.parse('2027-01-06T19:00:00+01:00');

export const combinedWelcomeAssets = Object.freeze({ pdfName, coverName, pdfDigest, coverDigest });
const sha256 = data => createHash('sha256').update(data).digest('hex');
export const socialLinks = Object.freeze([
  ['Website','https://spirit-healing.tr/'],
  ['Instagram','https://www.instagram.com/spirit4healing/'],
  ['Facebook','https://www.facebook.com/profile.php?id=61588723230682'],
  ['YouTube','https://www.youtube.com/@spirit4healing'],
  ['TikTok','https://www.tiktok.com/@spirit4healing'],
]);

// New activation is opt-in, with an explicit UTC second for the roster cutoff.
export function combinedWelcomeStartAt(env) {
  const value = env.RAUNAECHTE_COMBINED_WELCOME_START_AT;
  if (value === undefined || value === '') return null;
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(value)) throw new Error('raunaechte_combined_start_invalid');
  const start = Date.parse(value);
  if (!Number.isFinite(start) || new Date(start).toISOString().replace('.000Z','Z') !== value)
    throw new Error('raunaechte_combined_start_invalid');
  return start;
}

// Never read from the public or dist trees. Verify exact approved bytes before
// claiming a delivery. No attachment path or URL is supplied to SMTP.
export async function loadCombinedWelcomeAssets(root = base, paths = privateAudioPaths(root)) {
  for (const file of paths) {
    const directory = path.dirname(file);
    let pdf, cover;
    try {
      [pdf, cover] = await Promise.all([readFile(path.join(directory,pdfName)),readFile(path.join(directory,coverName))]);
    } catch (error) {
      if (error?.code === 'ENOENT') continue;
      throw error;
    }
    if (sha256(pdf) !== pdfDigest || sha256(cover) !== coverDigest
        || pdf.byteLength !== 7614469 || cover.byteLength !== 130355)
      throw new Error('raunaechte_combined_assets_unverified');
    return [
      {filename:'Rauhnaechte.jpg', content:cover, contentType:'image/jpeg', cid:'rn-welcome-cover-2026-27'},
      {filename:'Spirit Healing - Rauhnächte 2026-27 - Workbook.pdf', content:pdf, contentType:'application/pdf', contentDisposition:'attachment'},
    ];
  }
  throw new Error('raunaechte_combined_assets_missing');
}

export function combinedWelcomeCopy({zoomUrl, firstName, attachments}, now=Date.now()) {
  const name = typeof firstName === 'string' && /^[\p{L}\p{M}][\p{L}\p{M} .’'\-]{0,59}$/u.test(firstName) ? firstName : '';
  const greeting = name ? 'Hallo ' + name + ',' : 'Hallo,';
  const beforeOpening = now < opening;
  const evening = now < eveEnd && beforeOpening;
  const intro = beforeOpening
    ? 'wie schön, dass du mit uns durch die Rauhnächte gehst! Heute Abend um 19 Uhr deutscher Zeit treffen wir uns zum ersten Mal. Wir freuen uns schon sehr auf dich.'
    : 'wie schön, dass du mit uns durch die Rauhnächte gehst! Wir freuen uns sehr, dass du zu uns gefunden hast. Du kannst auch nach dem Auftakt noch in deinem eigenen Tempo in die Reise einsteigen.';
  const introQuestions = 'Was möchtest du 2027 ins Leben bringen? Was möchte durch dich in die Welt kommen?\n\nVielleicht trägst du schon lange eine Idee in dir. Oder du spürst erst, dass sich etwas verändern möchte. ' +
    (evening ? 'Mit genau dem, was heute da ist, kannst du in diesen Abend gehen.' : 'Mit genau dem, was heute da ist, kannst du in diese Reise gehen.');
  const preparation = beforeOpening
    ? 'Für heute Abend\n\nSuch dir einen ruhigen Platz und leg dir 13 gleich große, leere Zettel, einen Stift und eine Schale oder einen Beutel bereit. Wenn du magst, zünde eine Kerze an.\n\nWir schreiben die Wünsche während der gemeinsamen Meditation auf. Danach bleiben alle 13 Zettel gefaltet bei dir.\n\nHeute um 19 Uhr deutscher Zeit: Zum Zoom-Raum\n\nDer Raum bleibt für alle drei Live-Abende derselbe. Wenn du heute keine Zeit hast, bekommst du im Anschluss die Aufzeichnung. Der 24. Dezember bleibt frei. Du kannst dann in Ruhe noch Wünsche ergänzen.'
    : 'Für dein Wunschritual\n\nSuch dir einen ruhigen Platz und leg dir 13 gleich große, leere Zettel, einen Stift und eine Schale oder einen Beutel bereit. Wenn du magst, zünde eine Kerze an. Die Hinweise zum Ritual findest du im Workbook.\n\nDie Teilnahme an den Live-Abenden ist freiwillig. Die Aufzeichnungen stellen wir im Anschluss an die jeweiligen Abende bereit.' +
      (now < dailyStart ? ' Der 24. Dezember bleibt frei. Du kannst dann in Ruhe noch Wünsche ergänzen.' : '');
  const daily = now < dailyStart
    ? 'Jeden Morgen erhältst du einen Impuls und eine Meditation für den jeweiligen Monat.'
    : now < dailyEnd
      ? 'Die morgendlichen Impulse und Meditationen begleiten dich jeweils durch den entsprechenden Monat.'
      : 'Die Impulse und Meditationen gehören zu den zwölf Rauhnächten; die Reflexionsfragen im Workbook kannst du auch danach in Ruhe nutzen.';
  const futureLives = now < middle
    ? 'Am 30. Dezember treffen wir uns zur Mitte der Rauhnächte. Den letzten Zettel lässt du bis zu unserem Abschluss am 6. Januar gefaltet. Beide Abende beginnen um 19 Uhr deutscher Zeit.'
    : now < finish
      ? 'Am 6. Januar treffen wir uns zum Abschluss um 19 Uhr deutscher Zeit. Den letzten Zettel lässt du bis dahin gefaltet.'
      : 'Zum Abschluss der Reise widmest du dich dem letzten verbliebenen Wunsch.';
  return {
    subject: 'Willkommen zu unseren Rauhnächten · Dein Workbook',
    zoomUrl: now < finish ? zoomUrl : undefined,
    combinedWorkbook: true,
    socialLinks,
    attachments,
    text: [greeting, intro, introQuestions,
      'Dein Workbook\n\nIm Anhang findest du dein Workbook mit den Impulsen und Reflexionsfragen für alle zwölf Rauhnächte. Du kannst es ausdrucken oder die PDF direkt in einem PDF-Programm ausfüllen und speichern. Auf Seite 8 findest du eine Vorlage für die 13 Wunschzettel. Natürlich kannst du auch eigene Zettel und ein Notizbuch verwenden.',
      preparation,
      'Vom 25. Dezember bis zum 5. Januar\n\n'+daily+' Jede Rauhnacht gilt für den ganzen Tag. Nimm dir die 20 bis 30 Minuten für dich, wann immer es für dich passt.',
      'Zieh vor der Meditation einen Zettel, öffne ihn und lies deinen Wunsch. Leg ihn offen neben dich und nimm den Wunsch mit in die Meditation. Trag anschließend deinen Wunsch und deine Eindrücke beim passenden Monat ins Workbook ein. Zum Abschluss verbrennst du den Zettel.',
      futureLives, 'Von Herzen\nSabine und Selcan ❤️',
      'Spirit Healing | ' + socialLinks.map(([name,url])=>name+' '+url).join(' | ')
    ].join('\n\n'),
  };
}
