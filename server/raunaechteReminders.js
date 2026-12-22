import { createHash } from 'node:crypto';
import { createRaunaechteSender, programmeAddress } from './raunaechteFollowup.js';
import { liveDates, parseLiveCopy, liveReminderCopy, liveRoom } from './raunaechteLiveCopy.js';

const events = liveDates.map(date => ({
  date,
  // All three Berlin dates are in winter (CET).
  due: Date.parse(date + 'T18:30:00+01:00'),
  start: Date.parse(date + 'T19:00:00+01:00'),
}));
const previewKey = 'test:live:2026-27:info:v1';
const digest = email => createHash('sha256').update(email).digest('hex');

function settings(env) {
  const mode = env.RAUNAECHTE_REMINDER_MODE;
  if (mode !== 'test' && mode !== 'live') return null;
  const testTo = programmeAddress(env.RAUNAECHTE_TEST_TO);
  const otherTest = programmeAddress(env.RAUNAECHTE_EXCLUDE_TEST_TO);
  if (env.RAUNAECHTE_EXCLUDE_TEST_TO && !otherTest) throw new Error('raunaechte_exclusion_invalid');
  const zoomUrl = liveRoom(env.RAUNAECHTE_ZOOM_URL);
  if (!testTo || !zoomUrl || !env.RAUNAECHTE_INFO_SMTP_PASSWORD) throw new Error('raunaechte_incomplete');
  return { mode, testTo, otherTest, zoomUrl, liveEvenings: parseLiveCopy(env.RAUNAECHTE_LIVE_COPY) };
}

async function initialize(db) {
  await db.execute('CREATE TABLE IF NOT EXISTS raunaechte_followup_deliveries ('
    + 'mail_key VARCHAR(80) NOT NULL, recipient_hash CHAR(64) NOT NULL, '
    + "status VARCHAR(16) NOT NULL DEFAULT 'claimed', "
    + 'updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, '
    + 'PRIMARY KEY (mail_key, recipient_hash)) ENGINE=InnoDB DEFAULT CHARSET=ascii');
}

// Claim before contacting SMTP, including when multiple Node processes run.
// A connection loss after DATA does not prove non-delivery. Never auto-retry an uncertain attempt.
async function deliverOnce({ db, send, key, email, copy, inTime }) {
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

export function createRaunaechteReminders({ db, env = process.env, now = Date.now, createTransport }) {
  const config = settings(env);
  if (!config) return null;
  const { testTo, mode, zoomUrl, liveEvenings } = config;
  const send = createRaunaechteSender(env, createTransport);
  let ready = false;
  return async () => {
    const preview = mode === 'test';
    const time = now();
    const event = preview ? events[0] : events.find(item => time >= item.due && time < item.start);
    if (!event) return;
    if (!ready) { await initialize(db); ready = true; }
    if (preview) {
      // Same renderer, SMTP envelope and claim logic, but no access to the participant roster.
      return deliverOnce({
        db, send, key: previewKey, email: testTo, inTime: () => true,
        copy: liveReminderCopy({ liveEvenings, date: event.date, firstName: 'Sabine', zoomUrl, preview: true }),
      });
    }
    // An operator changes the mode only AFTER inbox confirmation and editorial approval.
    const [test] = await db.execute("SELECT 1 FROM raunaechte_followup_deliveries WHERE mail_key = ? AND recipient_hash = ? AND status = 'accepted'",
      [previewKey, digest(testTo)]);
    if (!test.length) throw new Error('raunaechte_test_missing');
    const key = 'live:' + event.date;
    const [rows] = await db.execute(
      "SELECT LOWER(TRIM(r.email)) AS email, MAX(NULLIF(TRIM(r.first_name), '')) AS first_name "
      + 'FROM raunaechte_deliveries r LEFT JOIN raunaechte_followup_deliveries d '
      + 'ON d.mail_key = ? AND d.recipient_hash = SHA2(LOWER(TRIM(r.email)), 256) '
      + 'WHERE d.mail_key IS NULL AND r.invoice_url IS NULL AND LOWER(TRIM(r.email)) <> ? '
      + 'GROUP BY LOWER(TRIM(r.email)) ORDER BY MIN(r.created_at), LOWER(TRIM(r.email))', [key, testTo]);
    const inTime = () => { const t = now(); return t >= event.due && t < event.start; };
    const seen = new Set([testTo, config.otherTest]);
    let review = 0;
    for (const row of rows) {
      if (!inTime()) break;
      const email = programmeAddress(row.email);
      if (!email || seen.has(email)) continue;
      seen.add(email);
      const copy = liveReminderCopy({ liveEvenings, date: event.date, firstName: row.first_name, zoomUrl });
      const result = await deliverOnce({ db, send, key, email, copy, inTime });
      if (result === 'review') review++;
    }
    return review ? 'review' : 'complete';
  };
}

// Optional feature. Missing config or an SMTP outage cannot break registration or the other workers.
export function startRaunaechteReminders(db, env = process.env) {
  let run;
  try { run = createRaunaechteReminders({ db, env }); }
  catch { console.error('Rauhnächte: reminder configuration incomplete'); return; }
  if (!run) return;
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      const result = await run();
      if (result === 'review') console.error('Rauhnächte: check delivery status before any retry');
      if (result === 'accepted') console.info('Rauhnächte: test accepted by SMTP, verify inbox');
    } catch { console.error('Rauhnächte: reminder check failed'); }
    finally { busy = false; }
  };
  void tick();
  if (env.RAUNAECHTE_REMINDER_MODE === 'live') {
    const timer = setInterval(() => {
      if (Date.now() >= events.at(-1).start) clearInterval(timer);
      else void tick();
    }, 15000);
    timer.unref();
    return timer;
  }
}
