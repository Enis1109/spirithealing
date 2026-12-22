import test from 'node:test';
import assert from 'node:assert/strict';
import nodemailer from 'nodemailer';
import { randomUUID } from 'node:crypto';
import { recordRaunaechteFreeSignup } from '../server/raunaechteWelcome.js';
import { createRaunaechteSender, raunaechteMailbox } from '../server/raunaechteFollowup.js';
import { liveReminderCopy, parseLiveCopy } from '../server/raunaechteLiveCopy.js';
import { createRaunaechteReminders } from '../server/raunaechteReminders.js';

const testAddress = 'qa@example.test';
const zoomUrl = 'https://example.zoom.us/j/123456789?pwd=dummy&x=2';
const fixtures = ['2026-12-23', '2026-12-30', '2027-01-06'].map((date, i) => ({
  date, subject: 'Termin ' + (i + 1), welcome: 'Willkommen zum Test.', focus: 'Frage ' + (i + 1),
  preparation: 'Material ' + (i + 1), note: 'Hinweis ' + (i + 1),
}));
const env = { RAUNAECHTE_LIVE_COPY: JSON.stringify(fixtures), RAUNAECHTE_ZOOM_URL: zoomUrl, RAUNAECHTE_TEST_TO: testAddress,
  RAUNAECHTE_INFO_SMTP_PASSWORD: randomUUID(), SMTP_FROM: 'other@example.test' };
const dates = ['2026-12-23', '2026-12-30', '2027-01-06'];
const due = day => Date.parse(day + 'T17:30:00Z');

function harness() {
  const ledger = new Map();
  const rows = [];
  const mails = [];
  const state = { time: due(dates[0]), reads: 0, options: [], ledger, rows, mails };
  const db = { async execute(sql, args = []) {
    if (sql.startsWith('CREATE TABLE IF NOT EXISTS raunaechte_followup_deliveries')) return [{}];
    if (sql.startsWith('INSERT INTO raunaechte_deliveries ')) {
      // Registration is invoked only by the explicit fixture setup.
      rows.push({ email: args[1], first_name: args[2] }); return [{ affectedRows: 1 }];
    }
    if (sql.startsWith('SELECT 1 FROM raunaechte_followup_deliveries')) {
      return [ledger.get(args.join('|')) === 'accepted' ? [{}] : []];
    }
    if (sql.includes('FROM raunaechte_deliveries r')) {
      state.reads++;
      assert.match(sql, /r.invoice_url IS NULL/);
      assert.match(sql, /GROUP BY LOWER\(TRIM\(r.email\)\)/);
      assert.equal(args[1], testAddress);
      return [rows]; // also exercise defensive deduplication outside SQL
    }
    if (sql.startsWith('INSERT INTO raunaechte_followup_deliveries')) {
      const key = args.join('|');
      if (ledger.has(key)) throw Object.assign(new Error(), { code: 'ER_DUP_ENTRY' });
      ledger.set(key, 'claimed'); return [{ affectedRows: 1 }];
    }
    if (sql.startsWith('UPDATE raunaechte_followup_deliveries SET status')) {
      ledger.set(args.slice(1).join('|'), args[0]); return [{ affectedRows: 1 }];
    }
    assert.fail('Unexpected database operation');
  }};
  function createTransport(options) {
    state.options.push(options);
    return { async sendMail(mail) {
      mails.push(mail);
      if (state.onSend) return state.onSend(mail);
      return { accepted: [mail.to.address], rejected: [] };
    }};
  }
  state.db = db;
  state.worker = (mode, overrides = {}) => createRaunaechteReminders({
    db, createTransport, now: () => state.time, env: { ...env, RAUNAECHTE_REMINDER_MODE: mode, ...overrides },
  });
  state.signup = data => recordRaunaechteFreeSignup(db, data);
  return state;
}

test('default off, no shared SMTP fallback, no roster when the test is missing', async () => {
  const x = harness();
  for (const mode of [undefined, '', 'on', 'true', 'draft']) assert.equal(x.worker(mode), null);
  for (const patch of [{ RAUNAECHTE_INFO_SMTP_PASSWORD: '', SMTP_PASSWORD: randomUUID() },
    { RAUNAECHTE_TEST_TO: 'a@example.test,b@example.test' },
    { RAUNAECHTE_ZOOM_URL: 'https://zoom.us.example.test/j/123' }]) {
    assert.throws(() => x.worker('test', patch));
  }
  assert.equal(x.options.length, 0);
  await assert.rejects(x.worker('live')(), /test_missing/);
  assert.equal(x.reads, 0);
  assert.deepEqual(x.mails, []);
});

test('single preview across processes, dedicated envelope, no programme registrations read', async () => {
  const x = harness();
  x.rows.push({ email: 'never@example.test' });
  await Promise.all([x.worker('test')(), x.worker('test')()]);
  await x.worker('test')();
  assert.equal(x.reads, 0);
  assert.equal(x.mails.length, 1);
  const [m] = x.mails;
  assert.deepEqual(m.envelope, { from: raunaechteMailbox, to: [testAddress] });
  assert.equal(m.replyTo, 'info@spirit-healing.tr');
  assert.equal(m.from.address, raunaechteMailbox);
  assert.equal(m.bcc, undefined);
  assert.equal(m.cc, undefined);
  assert.match(m.subject, /^\[TEST\]/);
  for (const cfg of x.options) {
    assert.equal(cfg.host, 'smtp.hostinger.com');
    assert.equal(cfg.port, 465);
    assert.ok(cfg.secure && cfg.tls.rejectUnauthorized && !cfg.debug);
    assert.equal(cfg.auth.user, raunaechteMailbox);
  }
});

test('actual registration function to reminders at the three Berlin boundaries, once per person and evening', async () => {
  const x = harness();
  await x.worker('test')();
  assert.ok(await x.signup({ email: '  LENA@EXAMPLE.TEST ', firstName: 'Lena' }));
  assert.ok(await x.signup({ email: 'ignore@example.test', website: 'robot' }));
  x.rows.push({ email: ' Lena@example.test ' }, { email: testAddress.toUpperCase() },
    { email: 'bad@example.test,victim@example.test' }, { email: 'no-name@example.test' });
  const run = x.worker('live');
  for (const [i, date] of dates.entries()) {
    const before = x.mails.length;
    x.time = due(date) - 1;
    await run();
    assert.equal(x.mails.length, before);
    x.time++;
    await Promise.all([run(), x.worker('live')()]);
    x.time += 60_000;
    await x.worker('live')();
    const batch = x.mails.slice(before);
    assert.equal(batch.length, 2);
    const [m, plain] = batch;
    assert.equal(m.to.address, 'lena@example.test');
    assert.match(m.text, /^Hallo Lena,/);
    assert.match(plain.text, /^Hallo,\n/);
    assert.ok(m.text.includes(fixtures[i].preparation));
    assert.ok(m.text.includes(zoomUrl));
    assert.ok(m.html.includes('href="' + zoomUrl.replace('&', '&amp;') + '"'));
    assert.match(m.html, /Zum Zoom-Raum/);
    assert.match(m.html, /bgcolor="#ffffff" class="fo paper"/);
    assert.doesNotMatch(m.html, /background:#(?!fff)/);
    for (const network of ['Instagram','Facebook','YouTube','TikTok']) {
      assert.ok(m.text.includes(network));
      assert.ok(m.html.includes('>' + network + '</a>'));
    }
    assert.match(m.text, /19 Uhr deutscher Zeit/);
    assert.doesNotMatch(m.text + m.subject, /Antalya|türkisch|\[TEST\]|newsletter/i);
    assert.deepEqual(x.mails[0].text.replace('Hallo Sabine,', 'Hallo Lena,'), x.mails[1].text);
    x.time = due(date) + 30 * 60_000;
    x.rows.push({ email: 'too-late@example.test' });
    await run();
    assert.equal(x.mails.length, before + 2);
    x.rows.pop();
  }
  assert.equal(x.ledger.size, 7);
  assert.equal(new Set(x.mails.map(m => m.messageId)).size, 7);
});

test('late signup within window gets only that evening, next SMTP job cannot start after 19:00', async () => {
  const x = harness();
  await x.worker('test')();
  const run = x.worker('live');
  x.rows.push({ email: 'a@example.test' });
  await run();
  x.time += 29 * 60_000;
  x.rows.push({ email: 'b@example.test' }, { email: 'c@example.test' });
  x.onSend = m => { x.time += 60_000; return { accepted: [m.to.address] }; };
  await run();
  assert.deepEqual(x.mails.map(m => m.to.address), [testAddress, 'a@example.test', 'b@example.test']);
});

test('SMTP failures and ambiguous results remain under review, with no automatic resend', async () => {
  for (const result of [() => { throw new Error('connection lost'); }, () => ({ accepted: [] }),
    () => ({ accepted: ['wrong@example.test'] })]) {
    const x = harness();
    x.onSend = result;
    assert.equal(await x.worker('test')(), 'review');
    assert.equal(await x.worker('test')(), 'duplicate');
    await assert.rejects(x.worker('live')(), /test_missing/);
    assert.equal(x.mails.length, 1);
    assert.equal(x.reads, 0);
  }
});

test('real Nodemailer stream transport builds a single private multipart message without network access', async () => {
  const stream = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'windows' });
  let raw;
  const send = createRaunaechteSender(env, () => ({ async sendMail(mail) {
    const info = await stream.sendMail(mail);
    raw = info.message.toString();
    return { accepted: info.envelope.to };
  }}));
  const copy = liveReminderCopy({ liveEvenings: fixtures, date: dates[0], firstName: '<img onerror=a>', zoomUrl });
  assert.doesNotMatch(copy.html, /<img/);
  await send(testAddress, { ...copy, bcc: 'other@example.test' });
  assert.match(raw, /^From: Spirit Healing <info@spirit-healing\.tr>/m);
  assert.match(raw, /^Reply-To: info@spirit-healing\.tr/m);
  assert.match(raw, /^To: qa@example\.test/m);
  assert.match(raw, /multipart\/alternative/);
  assert.match(raw, /text\/html/);
  assert.match(raw, /text\/plain/);
  assert.doesNotMatch(raw, /other@example|^Bcc:|^Cc:/m);
});

test('malformed configuration cannot send mail, including truncated or duplicate dates', () => {
  const x = harness();
  for (const bad of ['', '{}', '[]', '{', JSON.stringify([fixtures[0], fixtures[0], fixtures[2]]),
    JSON.stringify([{...fixtures[0], subject:'Test\r\nBcc: fail'}, ...fixtures.slice(1)])]) {
    assert.throws(() => x.worker('test', { RAUNAECHTE_LIVE_COPY: bad }), /copy_invalid/);
  }
  assert.deepEqual(parseLiveCopy(env.RAUNAECHTE_LIVE_COPY), fixtures);
  assert.equal(x.reads, 0);
  assert.deepEqual(x.mails, []);
});

test('exclude both test addresses even after a fresh registration', async () => {
  const x = harness();
  await x.worker('test')();
  x.rows.push({ email: 'qa@example.test' }, {email:' Q.A@EXAMPLE.TEST '}, {email:'guest@example.test'});
  await x.worker('live', { RAUNAECHTE_EXCLUDE_TEST_TO: 'q.a@example.test' })();
  assert.deepEqual(x.mails.map(m=>m.to.address), [testAddress, 'guest@example.test']);
  assert.throws(() => x.worker('live', { RAUNAECHTE_EXCLUDE_TEST_TO: 'incomplete' }));
});

import { workbookWorker, due as workbookDue, opening, finish } from '../server/raunaechteWorkbook.js';
import { welcomeControls } from '../server/raunaechteDispatch.js';

const managed = { ...env, RAUNAECHTE_CONTROL_TO:'cohost@example.test',
  RAUNAECHTE_EXCLUDE_TEST_TO:'test.two@example.test', RAUNAECHTE_REMINDER_MODE:'live',
  RAUNAECHTE_WORKBOOK_ENABLED:'true' };
const fakePack = {
  mails: ['before','after'].map(subject => ({subject,html:'Hallo Vorname,',text:'Hallo Vorname,'})),
  attachments: [{filename:'image.jpg'}, {filename:'workbook.pdf'}],
};
function makeWorkbook(x, cfg=managed, enable=true) {
  return workbookWorker({db:x.db,env:cfg,now:()=>x.time,load:async()=>fakePack,
    createTransport:()=>({verify:async()=>{if (!enable) throw Error('offline')},sendMail:async mail=>{
      x.mails.push(mail);
      return {accepted:mail.envelope.to};
    }})});
}

test('scheduled workbook respects 05:00 CET, two private controls, both exclusions, restart and late signup',async()=>{
  const x=harness();
  await x.worker('test')();
  x.mails.length=0;
  x.rows.push({email:testAddress},{email:'TEST.TWO@example.test'}, {email:'COHOST@example.test'},
    {email:'reader@example.test',first_name:'Inès'}, {email:'reader@example.test'});
  const run=makeWorkbook(x);
  x.time=Date.parse('2026-12-23T03:59:59.999Z');
  await run();
  assert.equal(x.mails.length,0);
  x.time++;
  assert.equal(x.time,workbookDue);
  await Promise.all([run(),makeWorkbook(x)()]);
  assert.deepEqual(x.mails.map(m=>m.to.address).sort(),['cohost@example.test',testAddress,'reader@example.test'].sort());
  for (const m of x.mails) {
    assert.equal(m.from.address,'info@spirit-healing.tr');
    assert.equal(m.envelope.to.length,1);
    assert.equal(m.bcc,undefined);assert.equal(m.cc,undefined);
    assert.equal(m.attachments.length,2);assert.equal(m.subject,'before');
  }
  assert.equal(x.mails.find(m=>m.to.address==='reader@example.test').text,'Hallo Inès,');
  x.rows.push({email:'new@example.test'});
  await run();
  assert.equal(x.mails.length,4);
  assert.equal(x.mails.at(-1).text,'Hallo,');
  x.time=opening;
  x.rows.push({email:'later@example.test', first_name:'<invalid>'});
  await run();await makeWorkbook(x)();
  assert.equal(x.mails.length,7);
  assert.equal(x.mails.at(-1).text,'Hallo,');
  assert.equal(x.mails.at(-1).subject,'after');
  x.time=finish;
  x.rows.push({email:'expired@example.test'});
  await run();
  assert.equal(x.mails.length,7);
});

test('no workbook release in test mode, without SMTP verification or without prior test',async()=>{
  const x=harness();
  assert.equal(makeWorkbook(x,{...managed,RAUNAECHTE_REMINDER_MODE:'test'}),null);
  assert.equal(makeWorkbook(x,{...managed,RAUNAECHTE_WORKBOOK_ENABLED:'false'}),null);
  x.time=workbookDue;
  await assert.rejects(makeWorkbook(x)(),/test_missing/);
  await x.worker('test')();x.rows.push({email:'recipient@example.test'});
  await assert.rejects(makeWorkbook(x,managed,false)(),/offline/);
  assert.equal(x.mails.length,1);
});

test('one private control per host, event and welcome version without participant fields',async()=>{
  const x=harness();await x.worker('test')();x.mails.length=0;
  x.rows.push({email:testAddress},{email:'cohost@example.test'},{email:'one@example.test'});
  const live=x.worker('live',managed);
  for(const date of dates){x.time=due(date);await live();await live();}
  assert.equal(x.mails.length,9);
  const copies=[];
  const callback=()=>welcomeControls({db:x.db,env:managed,now:()=>due(dates[0]),zoomUrl,originalSend:async m=>copies.push(m)});
  await callback();await callback();
  assert.equal(copies.length,2);assert.ok(!JSON.stringify(copies).includes('one@example.test'));
  assert.equal(new Set(copies.map(m=>m.messageId)).size,2);
});