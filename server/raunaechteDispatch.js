import { createHash } from 'node:crypto';
import { programmeAddress } from './raunaechteFollowup.js';
import { raunaechteFreeWelcomeCopy } from './raunaechteWelcome.js';

export const previewKey = 'test:live:2026-27:info:v1';
export const digest = email => createHash('sha256').update(email).digest('hex');

export async function initialize(db) {
  await db.execute('CREATE TABLE IF NOT EXISTS raunaechte_followup_deliveries ('
    + 'mail_key VARCHAR(80) NOT NULL, recipient_hash CHAR(64) NOT NULL, '
    + "status VARCHAR(16) NOT NULL DEFAULT 'claimed', "
    + 'updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, '
    + 'PRIMARY KEY (mail_key, recipient_hash)) ENGINE=InnoDB DEFAULT CHARSET=ascii');
}

// Claim before contacting SMTP, including when multiple Node processes run.
// A connection loss after DATA does not prove non-delivery. Never auto-retry an uncertain attempt.
export async function deliverOnce({ db, send, key, email, copy, inTime }) {
  const params = [key, digest(email)];
  try {
    await db.execute('INSERT INTO raunaechte_followup_deliveries (mail_key, recipient_hash) VALUES (?, ?)', params);
  } catch (error) {
    if (error?.code === 'ER_DUP_ENTRY') return 'duplicate';
    throw error;
  }
  let status = 'expired';
  if (inTime()) {
    try {
      await send(email, copy, digest(params.join(':')));
      status = 'accepted';
    } catch (error) {
      const code = ['EAUTH', 'ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'EENVELOPE', 'EDNS'].includes(error?.code)
        ? error.code : 'unknown';
      console.error('Rauhnächte: SMTP delivery needs review', code);
      status = 'review';
    }
  }
  await db.execute('UPDATE raunaechte_followup_deliveries SET status = ? WHERE mail_key = ? AND recipient_hash = ?',
    [status, ...params]);
  return status;
}


export function controlRecipients(env) {
  if (!env.RAUNAECHTE_CONTROL_TO) return [];
  const first = programmeAddress(env.RAUNAECHTE_TEST_TO);
  const second = programmeAddress(env.RAUNAECHTE_CONTROL_TO);
  if (!first || !second || first === second || second === programmeAddress(env.RAUNAECHTE_EXCLUDE_TEST_TO)) {
    throw new Error('raunaechte_controls_invalid');
  }
  return [{ email: first, first_name: 'Sabine' }, { email: second, first_name: 'Selcan' }];
}

export async function requirePreview(db, testTo) {
    const [test] = await db.execute("SELECT 1 FROM raunaechte_followup_deliveries WHERE mail_key = ? AND recipient_hash = ? AND status = 'accepted'",
      [previewKey, digest(testTo)]);
    if (!test.length) throw new Error('raunaechte_test_missing');
}

export async function pendingRecipients(db, key, testTo, exclude, controls) {
    const [rows] = await db.execute(
      "SELECT LOWER(TRIM(r.email)) AS email, MAX(NULLIF(TRIM(r.first_name), '')) AS first_name "
      + 'FROM raunaechte_deliveries r LEFT JOIN raunaechte_followup_deliveries d '
      + 'ON d.mail_key = ? AND d.recipient_hash = SHA2(LOWER(TRIM(r.email)), 256) '
      + 'WHERE d.mail_key IS NULL AND r.invoice_url IS NULL AND LOWER(TRIM(r.email)) <> ? '
      + 'GROUP BY LOWER(TRIM(r.email)) ORDER BY MIN(r.created_at), LOWER(TRIM(r.email))', [key, testTo]);
  const seen = new Set([testTo, exclude, ...controls.map(person => person.email)]);
  const recipients = [];
  for (const row of rows) {
    const email = programmeAddress(row.email);
    if (!email || seen.has(email)) continue;
    seen.add(email);
    recipients.push({email, first_name: row.first_name});
  }
  return recipients;
}

// A new registration may keep the original worker busy. Never put a control
// address on a participant envelope or pass an invoice or user data to a copy.
export async function welcomeControls({db, env, now, zoomUrl, originalSend}) {
  if (env.RAUNAECHTE_REMINDER_MODE !== 'live' || !zoomUrl) return;
  const controls = controlRecipients(env);
  if (!controls.length) return;
  await initialize(db);
  await requirePreview(db, controls[0].email);
  const stamp = now();
  const first = raunaechteFreeWelcomeCopy({zoomUrl, firstName: ''}, stamp);
  const key = 'control:welcome:' + digest(first.text).slice(0,24);
  const send = (email, copy, id) => originalSend({...copy,email,messageId:'<rn-' + id + '@spirit-healing.tr>'});
  for(const person of controls) {
    const copy = raunaechteFreeWelcomeCopy({ zoomUrl, firstName: person.first_name },stamp);
    await deliverOnce({db,send,key,copy,email:person.email,inTime:()=>true});
  }
}
