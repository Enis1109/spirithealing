import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { privateAudioPaths } from './raunaechteAudio.js';
import { createRaunaechteSender, programmeAddress } from './raunaechteFollowup.js';
import { initialize, digest, deliverOnce, pendingRecipients, requirePreview, controlRecipients } from './raunaechteDispatch.js';

export const due = Date.parse('2026-12-23T05:00:00+01:00');
export const opening = Date.parse('2026-12-23T19:00:00+01:00');
export const finish = Date.parse('2027-01-06T19:00:00+01:00');
const workbookKey = 'workbook:2026-27';
const checksum = '10f3a5daa9ee11028c6e52a90e020f3a009249c59d12141449cd281736c9fe3f';

// The approved copy, image and PDF stay outside both the repository and web root.
export async function workbookPackage(base) {
  for (const file of privateAudioPaths(base)) {
    const location = path.join(path.dirname(file), 'Rauhnaechte-Workbook-Paket.json');
    let data;
    try { data = await readFile(location); } catch { continue; }
    if (digest(data) !== checksum) throw new Error('workbook_unverified');
    const { mails, pdf, image } = JSON.parse(data.toString('utf8'));
    const attachments = [
      {filename:'Rauhnaechte.jpg', content:Buffer.from(image,'base64'), contentType:'image/jpeg', cid:'wb-2026'},
      {filename:'Spirit-Healing-Rauhnaechte-2026-27-Workbook.pdf', content:Buffer.from(pdf,'base64'),
        contentType:'application/pdf', contentDisposition:'attachment'}
    ];
    return {mails,attachments};
  }
  throw new Error('workbook_missing');
}

export function workbookCopy(pack, name, late) {
  const first = typeof name === 'string' ? name.trim() : '';
  const greeting = /^[\p{L}\p{M}][\p{L}\p{M} .’'\-]{0,59}$/u.test(first) ? 'Hallo ' + first + ',' : 'Hallo,';
  const {subject,html,text} = pack.mails[late ? 1 : 0];
  return {subject, text:text.replace('Hallo Vorname,', greeting),
    html:html.replace('Hallo Vorname,', greeting), attachments:pack.attachments};
}

export function workbookWorker({db, base, env=process.env, now=Date.now, createTransport,
  load=workbookPackage}) {
  if (env.RAUNAECHTE_WORKBOOK_ENABLED !== 'true' || env.RAUNAECHTE_REMINDER_MODE !== 'live') return null;
  // The historical separate workbook worker and combined welcome must not run
  // together. Its ledger cannot know whether a manually sent BCC was accepted.
  if (env.RAUNAECHTE_COMBINED_WELCOME_START_AT) throw new Error('workbook_combined_welcome_active');
  const controls = controlRecipients(env);
  const other = programmeAddress(env.RAUNAECHTE_EXCLUDE_TEST_TO);
  if (controls.length !== 2 || !other) throw new Error('workbook_config_missing');
  const send = createRaunaechteSender(env, createTransport);
  const inTime = () => now() >= due && now() < finish;
  let ready = false;
  let pack;
  return async () => {
    if (now() >= finish) return;
    if (!pack) pack = await load(base);
    if (!inTime()) return;
    if (!ready) {
      await initialize(db);
      await requirePreview(db, controls[0].email);
      ready = true;
    }
    const pending = await pendingRecipients(db, workbookKey, controls[0].email, other, controls);
    if (!pending.length) return;
    // Verify the dedicated login before claiming any addresses.
    await send.verify();
    let count = 0;
    const late = now() >= opening;
    const controlKey = late ? 'control:workbook:catchup' : 'control:workbook:opening';
    for (const row of [...controls,...pending]) {
      if (!inTime()) break;
      const key = controls.includes(row) ? controlKey : workbookKey;
      const copy = workbookCopy(pack, row.first_name, late);
      const outcome = await deliverOnce({db, send, email:row.email, key, copy, inTime});
      if (outcome === 'review') throw new Error('workbook_review');
      if (outcome === 'accepted') count++;
    }
    return count;
  };
}

export async function startWorkbook(db, base, env=process.env) {
  if (Date.now() >= finish) return;
  if (env.RAUNAECHTE_REMINDER_MODE === 'test') {
    await workbookPackage(base);
    console.info('Rauhnächte: approved workbook package verified');
    return;
  }
  const run = workbookWorker({db,base,env});
  if (!run) return;
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      const count = await run();
      if (count) console.info('Rauhnächte: workbook SMTP acceptances including controls',count);
    } catch { console.error('Rauhnächte: check workbook delivery. Never resend uncertain attempts.'); }
    finally { busy = false; }
  };
  // Start at the fixed Berlin time. A restart catches up unsent recipients via the ledger.
  const start = () => {
    void tick();
    const timer = setInterval(() => {
      if (Date.now() >= finish) clearInterval(timer);
      else void tick();
    }, 30000);
    timer.unref();
  };
  if (Date.now() < due) {
    void tick();
    const arm = () => {
      const wait = due - Date.now();
      if (wait <= 0) return start();
      setTimeout(arm, Math.min(wait, 86400000)).unref();
    };
    arm();
  } else start();
}
