import test from 'node:test';
import assert from 'node:assert/strict';
import { combinedWelcomeStartAt, combinedWelcomeCopy, loadCombinedWelcomeAssets } from '../server/raunaechteCombinedWelcome.js';
import { deliverRaunaechteWelcomes, raunaechteFreeWelcomeConfig } from '../server/raunaechteWelcome.js';
const cutoff=Date.parse('2026-12-23T09:40:00Z');
const pre=Date.parse('2026-12-23T18:00:00Z')-1;
const env={RAUNAECHTE_FREE_SIGNUP_ENABLED:'true',RAUNAECHTE_ZOOM_URL:'https://zoom.us/j/1234?pwd=fictional',RAUNAECHTE_COMBINED_WELCOME_START_AT:'2026-12-23T09:40:00Z'};
const config=raunaechteFreeWelcomeConfig(env);
const assets=[{filename:'Rauhnaechte.jpg',content:Buffer.from('cover'),cid:'rn-welcome-cover-2026-27'},{filename:'Spirit Healing - Rauhnächte 2026-27 - Workbook.pdf',content:Buffer.from('%PDF-fake')}];
test('cutoff accepts only canonical UTC timestamp',()=>{
  assert.equal(combinedWelcomeStartAt({}),null);
  assert.equal(config.combinedStartAt,cutoff);
  for(const value of ['2026-12-23T10:40:00+01:00','2026-02-31T10:40:00Z','now','2026-12-23']){
    assert.throws(()=>combinedWelcomeStartAt({RAUNAECHTE_COMBINED_WELCOME_START_AT:value}),/invalid/);
  }
});
test('exact approved welcome layout before opening, late and end dated safely',()=>{
  let m=combinedWelcomeCopy({zoomUrl:config.zoomUrl,firstName:'Şule',attachments:assets},pre);
  assert.match(m.text,/Hallo Şule,\n\nwie schön/);
  assert.match(m.text,/Heute Abend um 19 Uhr deutscher Zeit/);
  assert.match(m.text,/Seite 8/);
  assert.match(m.text,/Zieh vor der Meditation einen Zettel, öffne ihn und lies deinen Wunsch/);
  assert.match(m.text,/Zum Abschluss verbrennst du den Zettel/);
  assert.equal(m.zoomUrl,config.zoomUrl); assert.equal(m.attachments,assets);
  assert.equal(m.socialLinks.length,5);
  for (const [date,expected] of [['2026-12-23T18:00:00Z','Am 30. Dezember'],['2026-12-30T18:00:00Z','Am 6. Januar'],['2027-01-06T18:00:00Z','Zum Abschluss der Reise']]){
    m=combinedWelcomeCopy({zoomUrl:config.zoomUrl,firstName:'bad<name>',attachments:assets},Date.parse(date));
    assert.match(m.text,/^Hallo,/);
    assert.doesNotMatch(m.text,/Heute Abend|Heute um 19|Aufzeichnung ist verfügbar|Aufzeichnung erhalten haben|Antalya|Türkei/);
    assert.ok(m.text.includes(expected));
    assert.equal(Boolean(m.zoomUrl), date<'2027-01-06T18:00:00Z');
  }
});
test('current worker sends only new free rows a combined message; paid, old, repeated claims unchanged',async()=>{
  const rows=[
    {stripe_id:'free_old',email:'old@example.invalid',first_name:'Old',invoice_url:null,welcome_attempts:0,created_at_unix:cutoff/1000-1},
    {stripe_id:'free_new',email:'new@example.invalid',first_name:'Neue',invoice_url:null,welcome_attempts:0,created_at_unix:cutoff/1000},
    {stripe_id:'cs_live_paid',email:'paid@example.invalid',first_name:'Paid',invoice_url:null,welcome_attempts:0,created_at_unix:cutoff/1000},
    {stripe_id:'in_paid',email:'invoice@example.invalid',invoice_url:'https://pay.stripe.com/invoice/test/pdf',welcome_attempts:0,created_at_unix:cutoff/1000},
  ];
  const status=new Map(rows.map(r=>[r.stripe_id,'pending']));const variants=new Map();const sent=[];
  const db={async execute(sql,params){
    if (sql.startsWith('SELECT')) return [rows.filter(r=>status.get(r.stripe_id)==='pending')];
    if(sql.includes("SET welcome_status = 'sending'")){
      if(status.get(params[0])!=='pending')return [{affectedRows:0}];
      status.set(params[0],'sending');
      if(sql.includes("welcome_variant = 'combined_workbook_2026'"))variants.set(params[0],'combined_workbook_2026');
      return [{affectedRows:1}];
    }
    status.set(params[1],params[0]);return [{affectedRows:1}];
  }};
  const send=async m=>sent.push(m);
  const run=()=>deliverRaunaechteWelcomes(db,send,()=>config,{now:()=>pre,loadAssets:async()=>assets});
  await Promise.all([run(),run()]);await run();
  assert.equal(sent.length,4);
  assert.deepEqual([...variants], [['free_new','combined_workbook_2026']]);
  assert.equal(sent.find(x=>x.email==='new@example.invalid').attachments,assets);
  assert.equal(sent.find(x=>x.email==='old@example.invalid').attachments,undefined);
  assert.equal(sent.find(x=>x.email==='paid@example.invalid').attachments,undefined);
  assert.equal(sent.find(x=>x.email==='invoice@example.invalid').attachments,undefined);
  assert.equal(status.get('free_new'),'sent');
});
test('missing final assets fail safely before claim and transfer',async()=>{
  const row={stripe_id:'free_new',email:'new@example.invalid',first_name:'Neue',invoice_url:null,welcome_attempts:0,created_at_unix:cutoff/1000};
  const db={execute:async sql=>{assert.match(sql,/^SELECT/);return [[row]]}};
  await deliverRaunaechteWelcomes(db,async()=>assert.fail('sent'),()=>config,{now:()=>pre,loadAssets:async()=>{throw new Error('missing')}});
  await assert.rejects(loadCombinedWelcomeAssets('/non-existent',['/non-existent/fake.mp3']),/missing/);
});
test('already claimed combined row never falls back to legacy after switch off',async()=>{
  const row={stripe_id:'free_new',email:'new@example.invalid',first_name:'Neue',invoice_url:null,welcome_attempts:1,created_at_unix:cutoff/1000,welcome_variant:'combined_workbook_2026'};
  const db={execute:async sql=>{assert.match(sql,/^SELECT/);return [[row]]}};
  await deliverRaunaechteWelcomes(db,async()=>assert.fail('sent'),()=>({zoomUrl:config.zoomUrl}),{now:()=>pre,loadAssets:async()=>assert.fail('loadAssets')});
});
