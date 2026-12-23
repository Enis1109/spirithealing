import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { raunaechteSignupBody } from '../shared/raunaechteAttribution.js';
import { deliverRaunaechteWelcomes, recordRaunaechteFreeSignup, raunaechteFreeWelcomeConfig, raunaechteFreeWelcomeCopy, listRaunaechteFunnelRecipients, initializeRaunaechteWelcome } from '../server/raunaechteWelcome.js';

test('normalizes emails and uses one free key across repeated submissions', async () => {
  const rows = new Map();
  const db = { execute: async (sql, [id, email, firstName, source, lookup]) => {
    assert.match(sql, /ON DUPLICATE KEY/u);
    assert.equal(lookup, email);
    if (!rows.has(id)) rows.set(id, { email, firstName, source });
    return [{ affectedRows: 1 }];
  } };
  assert.equal(await recordRaunaechteFreeSignup(db, {email:'invalid'}), false);
  assert.equal(await recordRaunaechteFreeSignup(db, {email:'name,<other@example.org>'}), false);
  assert.equal(await recordRaunaechteFreeSignup(db, { email:'robot@example.org', website:'filled' }), true);
  assert.equal(rows.size, 0);
  await recordRaunaechteFreeSignup(db, {email:' Person@Example.org ', firstName:' Şule ', source:' Instagram '});
  await recordRaunaechteFreeSignup(db, {email:'person@example.org', firstName:'Ignored duplicate', source:'facebook'});
  assert.deepEqual([...rows.values()], [{ email:'person@example.org', firstName:'Şule', source:'instagram' }]);
  assert.match([...rows.keys()][0], /^free_[a-f0-9]{64}$/u);
});

test('the existing welcome worker sends a free confirmation without an invoice', async () => {
  const messages = [];
  const row = {stripe_id:'free_sample', email:'person@example.org', first_name:'Şule', invoice_url:null, welcome_attempts:0};
  const db = { execute: async (sql) => sql.startsWith('SELECT') ? [[row]] : [{affectedRows:1}] };
  const config = {zoomUrl:'https://zoom.us/j/1234'};
  await deliverRaunaechteWelcomes(db, async (message) => messages.push(message), async () => config);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].subject, 'Willkommen zu unseren Raunächten');
  assert.doesNotMatch(messages[0].text, /Rechnung/u);
  assert.equal(messages[0].workbookPath, undefined);
  assert.equal(messages[0].attachments, undefined);
  assert.equal(messages[0].zoomUrl, config.zoomUrl);
  assert.match(messages[0].text, /^Hallo Şule,\n\nschön, dass du dabei bist/u);
  assert.match(messages[0].text, /13 kleine Zettel und einen Stift/u);
});

test('the landing page and old site checkout route no longer offer paid access', () => {
  const page = readFileSync(new URL('../src/sections/Rauhnaechte.jsx', import.meta.url), 'utf8');
  const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
  assert.match(page, /Kostenlos zu den Raunächten anmelden/u);
  assert.match(page, /\/api\/raunaechte\/register/u);
  assert.doesNotMatch(page, /checkout|Einmalzahlung|launchPrice|standardPrice/u);
  assert.match(server, /redirect\(303, "\/rauhnaechte#rauhnaechte-buchen"\)/u);
});

test('signup is enabled only with the private shared Zoom guest link', () => {
  const env = {RAUNAECHTE_FREE_SIGNUP_ENABLED:'true', RAUNAECHTE_ZOOM_URL:'https://zoom.us/j/1234?pwd=sample'};
  assert.equal(raunaechteFreeWelcomeConfig({}), null);
  assert.equal(raunaechteFreeWelcomeConfig({...env, RAUNAECHTE_ZOOM_URL:'https://zoom.us/s/1234'}), null);
  assert.equal(raunaechteFreeWelcomeConfig({...env, RAUNAECHTE_ZOOM_URL:'https://zoom.us.example.org/j/1234'}), null);
  assert.equal(raunaechteFreeWelcomeConfig(env).zoomUrl, env.RAUNAECHTE_ZOOM_URL);
});

test('early welcome lists the three dates and separate workbook on December 23', () => {
  const now = Date.parse('2026-12-20T12:00:00Z');
  const copy = raunaechteFreeWelcomeCopy({zoomUrl:'https://zoom.us/j/1234'}, now);
  assert.match(copy.text, /das gemeinsame Jahr/);
  assert.match(copy.text, /Workbook bekommst du am 23. Dezember in einer eigenen E-Mail/);
  assert.match(copy.text, /23. und 30. Dezember und am 6. Januar/);
  assert.equal(copy.workbookPath, undefined);
});

test('late welcome does not promise an earlier workbook delivery', () => {
  const copy = raunaechteFreeWelcomeCopy({zoomUrl:'https://zoom.us/j/1234'}, Date.parse('2026-12-24T00:00:00Z'));
  assert.doesNotMatch(copy.text, /Workbook bekommst du am 23./);
  assert.match(copy.text, /weiteren Live-Abende sind am 30. Dezember und am 6. Januar/);
});

test('funnel roster queries the dedicated programme table and deduplicates normalized paid and free addresses', async () => {
  const db = { execute: async sql => {
    assert.match(sql, /FROM raunaechte_deliveries GROUP BY LOWER\(TRIM\(email\)\)/i);
    assert.doesNotMatch(sql, /newsletter|welcome_status/);
    return [[{email: 'paid@example.org'}, {email: 'free@example.org'}]];
  }};
  assert.deepEqual(await listRaunaechteFunnelRecipients(db), ['paid@example.org', 'free@example.org']);
});


test('first name is optional, private, and safe to use in the greeting', async () => {
  const received = [];
  const db = {execute:async (_sql, params) => {received.push(params[2]);return [{affectedRows:1}];}};
  await recordRaunaechteFreeSignup(db,{email:'guest@example.org'});
  await recordRaunaechteFreeSignup(db,{email:'guest@example.org',firstName:'<em>Kim</em>'});
  await recordRaunaechteFreeSignup(db,{email:'guest@example.org',firstName:'Kim\nCc: hidden'});
  await recordRaunaechteFreeSignup(db,{email:'guest@example.org',firstName:'Anne-Marie'});
  assert.deepEqual(received,[null,null,null,'Anne-Marie']);
  const mail=raunaechteFreeWelcomeCopy({zoomUrl:'https://zoom.us/j/1234',firstName:null},Date.parse('2026-12-20T12:00:00Z'));
  assert.match(mail.text,/^Hallo,\n\nschön, dass du dabei bist/);
  assert.doesNotMatch(mail.text,/\b(ihr|euch|könnt euch)\b/i);
});

test('first-name migration is additive and idempotent, including a startup race', async () => {
  const calls=[];
  const db={execute:async sql=>{
    calls.push(sql);
    if(sql.startsWith('SELECT')) throw Object.assign(new Error('old schema'),{code:'ER_BAD_FIELD_ERROR'});
    if(sql.startsWith('ALTER')) throw Object.assign(new Error('other process added it'),{code:'ER_DUP_FIELDNAME'});
  }};
  await initializeRaunaechteWelcome(db);
  assert.equal(calls.length,7);
  assert.match(calls[2], /ADD COLUMN first_name VARCHAR\(60\) NULL/);
  assert.match(calls[4], /ADD COLUMN signup_source VARCHAR\(16\) NULL/);
  assert.match(calls[6], /ADD COLUMN welcome_variant VARCHAR\(24\) NULL/);
  assert.doesNotMatch(calls.join(' '), /UPDATE\s+raunaechte_deliveries|DROP|DELETE/i);
});


test('channel attribution captures only one allowlisted utm_source; direct visit stays unknown', async () => {
  const fields = new Map([['email','person@example.org'],['firstName','Ana']]);
  const seen = [];
  const db = {execute:async (_sql, params) => {seen.push(params[3]);return [{affectedRows:1}];}};
  for(const channel of ['instagram','facebook','whatsapp','telegram','tiktok','youtube','newsletter']){
    const body = raunaechteSignupBody(fields, '?utm_source='+channel+'&utm_campaign=ignored');
    assert.equal(body.source,channel);
    await recordRaunaechteFreeSignup(db,body);
  }
  for(const q of ['', '?utm_source=unlisted', '?utm_source=instagram&utm_source=whatsapp', '?source=youtube']){
    const body = raunaechteSignupBody(fields,q);
    assert.equal(body.source,undefined);
    await recordRaunaechteFreeSignup(db,body);
  }
  await recordRaunaechteFreeSignup(db,{email:'person@example.org',source:'https://example.invalid'});
  assert.deepEqual(seen, ['instagram','facebook','whatsapp','telegram','tiktok','youtube','newsletter',null,null,null,null,null]);
});
