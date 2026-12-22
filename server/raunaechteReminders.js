import { initialize, deliverOnce, controlRecipients, requirePreview, pendingRecipients, previewKey } from './raunaechteDispatch.js';
import { createRaunaechteSender, programmeAddress } from './raunaechteFollowup.js';
import { liveDates, parseLiveCopy, liveReminderCopy, liveRoom } from './raunaechteLiveCopy.js';

const events = liveDates.map(date => ({
  date,
  // All three Berlin dates are in winter (CET).
  due: Date.parse(date + 'T18:30:00+01:00'),
  start: Date.parse(date + 'T19:00:00+01:00'),
}));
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
    await requirePreview(db, testTo);
    const key = 'live:' + event.date;
    const controls = controlRecipients(env);
    const recipients = await pendingRecipients(db, key, testTo, config.otherTest, controls);
    const rows = [...controls, ...recipients];
    const inTime = () => { const t = now(); return t >= event.due && t < event.start; };
    const seen = new Set();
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
