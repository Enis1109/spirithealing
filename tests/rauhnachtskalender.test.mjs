import test from 'node:test';
import crypto from 'node:crypto';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import express from 'express';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import nodemailer from 'nodemailer';
import {
  CALENDAR_KIND,CALENDAR_PRICE_CENTS,calendarConfig,stripeForCalendar,validPrice,normalizeIntake,
  paidDetails,seal,unseal,createCalendarService,createCalendarStore,initializeCalendarOrders,
  registerCalendarWebhook,registerCalendarApi,makeCalendarContractSnapshot,CALENDAR_DELIVERY,CALENDAR_DIGITAL_CONSENT,calendarContractText,tokenFor
} from '../server/rauhnachtskalender.js';
import { registerCalendarPages, calendarLandingReady } from '../server/rauhnachtskalenderPages.js';
import { registerRauhnachtskalenderInfo } from '../server/rauhnachtskalenderInfo.js';

const env = {
  RAUHNACHTSKALENDER_ENABLED:'true',RAUHNACHTSKALENDER_END_PRICE_CONFIRMED:'true',
  RAUHNACHTSKALENDER_STRIPE_MODE:'test',RAUHNACHTSKALENDER_TAX_MODE:'manual',
  RAUHNACHTSKALENDER_STRIPE_KEY:'rk_test_fixture_only',RAUHNACHTSKALENDER_WEBHOOK_SECRET:'whsec_fixture_only',
  RAUHNACHTSKALENDER_PRICE_ID:'price_calendarFixture',RAUHNACHTSKALENDER_BASE_URL:'https://staging.example.test',
  RAUHNACHTSKALENDER_TOKEN_KEY:Buffer.alloc(32,1).toString('base64'),
  RAUHNACHTSKALENDER_DATA_KEY:Buffer.alloc(32,2).toString('base64')
};
const config=calendarConfig(env);
const consent=()=>({contractVersion:makeCalendarContractSnapshot(config).version,digitalConsent:true});
const price={id:config.priceId,active:true,type:'one_time',currency:'eur',unit_amount:2990,tax_behavior:'inclusive',livemode:false};
const payer='buyer@example.test';
const payload=(token,email=payer)=>({token,email,format:'digital',confirmation:true,calendarName:'Name auf Kalender',
  months:Array.from({length:12},(_,index)=>({month:index+1,wish:'Wunsch '+(index+1),image:'Fiktives Testbild',feeling:'Fiktives Testgefühl'})),
  extraWish:'optional',design:'türkis'});
function paidObject(id,sid,overrides={}) {
  return {
    object:'checkout.session',id:sid,livemode:false,mode:'payment',status:'complete',payment_status:'paid',
    client_reference_id:id,metadata:{kind:CALENDAR_KIND,order_id:id},amount_total:2990,currency:'eur',automatic_tax:{enabled:false},total_details:{amount_tax:0},
    customer_details:{email:payer},line_items:{has_more:false,data:[{quantity:1,price}]},
    payment_intent:{id:'pi_'+id,livemode:false,status:'succeeded',currency:'eur',amount_received:2990,
      latest_charge:{paid:true,amount_refunded:0,refunded:false,disputed:false}},...overrides
  };
}
const clone=value=>structuredClone(value);
function fixture({sendFailure=false}={}) {
  const rows=new Map(), sessions=new Map(), mails=[], creates=[], lookups=[];
  const store={
    async create(id,priceId,snapshotCipher,contractVersion){rows.set(id,{id,price_id:priceId,state:'pending',contract_snapshot_cipher:snapshotCipher,contract_version:contractVersion});},
    async bind(id,sid){const row=rows.get(id);if(!row||row.stripe_session_id)return false;row.stripe_session_id=sid;return true;},
    async find(id){return rows.has(id)?clone(rows.get(id)):null;},
    async byToken(hash){return clone([...rows.values()].find(r=>r.intake_token_hash===hash&&r.state==='paid'&&r.mail_status==='sent'&&r.contract_sent_at&&!r.submitted_at)||null);},
    async paid(id,p){const row=rows.get(id);if(row.state!=='pending'||row.stripe_session_id!==p.sessionId)return false;
      Object.assign(row,{state:'paid',stripe_payment_intent:p.paymentIntent,payer_email_cipher:p.emailCipher,payer_identity:p.emailIdentity,
        intake_nonce:p.nonce,intake_token_hash:p.hash,mail_status:'pending',payment_verified_at:p.paymentVerifiedAt});return true;},
    async hold(id,sid){const r=rows.get(id);if(r?.stripe_session_id===sid){r.state='review';r.intake_token_hash=null;r.intake_nonce=null;}},
    async revoke(pi){for(const r of rows.values())if(r.stripe_payment_intent===pi){r.state='review';r.intake_token_hash=null;r.intake_nonce=null;}},
    async pendingMail(){return [...rows.values()].filter(r=>r.mail_status==='pending'&&r.state==='paid');},
    async claimMail(id){const r=rows.get(id);if(r.mail_status!=='pending'||r.state!=='paid')return false;r.mail_status='sending';return true;},
    async finishMail(id,status){const r=rows.get(id);r.mail_status=status;if(status==='sent')r.contract_sent_at??=new Date();},
    async submit(id,p){const r=rows.get(id);if(r.state!=='paid'||r.mail_status!=='sent'||!r.contract_sent_at||r.intake_token_hash!==p.tokenHash||r.payer_identity!==p.emailIdentity||r.submitted_at)return false;
      r.answers_cipher=p.answersCipher;r.submitted_at=new Date();r.intake_token_hash=null;r.intake_nonce=null;return true;},
    async list(){return [...rows.values()].map(({id,state,mail_status})=>({id,state,mail_status}));},
    async delivered(id){const r=rows.get(id);if(!r?.submitted_at||r.state!=='paid'||r.delivered_at)return false;r.delivered_at=new Date();return true;},
    async reissue(id,nonce,hash){const r=rows.get(id);if(r.state!=='paid'||r.submitted_at||!['sent','needs_review'].includes(r.mail_status))return false;Object.assign(r,{intake_nonce:nonce,intake_token_hash:hash,mail_status:'pending'});return true;}
  };
  let returnedPrice=price;
  const realSDK=stripeForCalendar(config); // local signature helpers only; zero real Stripe API calls.
  const stripe={webhooks:realSDK.webhooks,prices:{retrieve:async id=>{lookups.push(id);return clone(returnedPrice)}},checkout:{sessions:{
    create:async(params,options)=>{creates.push({params,options});const sid='cs_test_'+params.client_reference_id;
      sessions.set(sid,paidObject(params.client_reference_id,sid,{metadata:params.metadata}));return {id:sid,livemode:false,url:'https://checkout.stripe.com/c/pay/'+sid};},
    retrieve:async id=>{assert(sessions.has(id));return clone(sessions.get(id));}
  }}};
  const service=createCalendarService({store,stripe,config,sendIntake:async mail=>{mails.push(mail);if(sendFailure)throw new Error('simulated');}});
  const event=(session,type='checkout.session.completed',livemode=false)=>({id:'evt_fixture',livemode,type,data:{object:clone(session)}});
  return {service,stripe,rows,sessions,mails,creates,lookups,event,priceChange:p=>{returnedPrice=p}};
}

test('configuration fails closed; exactly EUR 29.90 inclusive and explicit tax decision required',()=>{
  assert.equal(calendarConfig({}).enabled,false);
  for(const tweak of [{RAUHNACHTSKALENDER_END_PRICE_CONFIRMED:''},{RAUHNACHTSKALENDER_TAX_MODE:''},{RAUHNACHTSKALENDER_STRIPE_MODE:'wrong'},
    {RAUHNACHTSKALENDER_DATA_KEY:env.RAUHNACHTSKALENDER_TOKEN_KEY},{RAUHNACHTSKALENDER_BASE_URL:'https://test.example/unsafe'},
    {RAUHNACHTSKALENDER_STRIPE_KEY:'rk_live_wrong'}])assert.equal(calendarConfig({...env,...tweak}).enabled,false);
  assert.equal(config.enabled,true);assert.equal(CALENDAR_PRICE_CENTS,2990);assert(validPrice(price,config));
  for(const mutate of [{currency:'usd'},{unit_amount:1990},{tax_behavior:'exclusive'},{active:false},{type:'recurring'},{livemode:true}])
    assert.equal(validPrice({...price,...mutate},config),false);
});
test('encryption binds field and unique order, tokens and payer identities do not disclose source text',()=>{
  const value={feeling:'personal-calendar-synthetic-data'};
  const encrypted=seal(config,'a','answers',value);
  assert(!encrypted.includes(value.feeling));assert.deepEqual(unseal(config,'a','answers',encrypted),value);
  assert.throws(()=>unseal(config,'b','answers',encrypted));assert.throws(()=>unseal(config,'a','email',encrypted));
  assert.notEqual(seal(config,'a','answers',value),encrypted);
});

test('full service: server price, delayed payment, outbox once, one submission including payer match and encrypted content',async()=>{
  const f=fixture();
  f.priceChange({...price,unit_amount:2490});
  await assert.rejects(f.service.checkout(consent()));assert.equal(f.rows.size,0);
  f.priceChange(price);
  const {url}=await f.service.checkout({...consent(),price:1,currency:'usd',email:'attacker@example.test'});
  assert(url.startsWith('https://checkout.stripe.com/'));
  const created=f.creates[0]; assert.deepEqual(created.params.line_items,[{price:config.priceId,quantity:1}]);
  assert.deepEqual(created.params.automatic_tax,{enabled:false});assert.deepEqual(created.params.invoice_creation,{enabled:false});assert.match(created.params.custom_text.submit.message,/§ 19 UStG/);
  assert.equal(created.params.adaptive_pricing.enabled,false);
  assert.equal(created.params.mode,'payment');assert(!('payment_method_types' in created.params));assert(!('customer_email' in created.params));
  assert.equal(created.params.allow_promotion_codes,false);
  const [id,row]=[...f.rows.entries()][0], session=f.sessions.get(row.stripe_session_id);
  assert.equal(await f.service.event(f.event(session,'checkout.session.completed',true)),'ignored');
  assert.equal(await f.service.event(f.event({...session,metadata:{kind:'foreign'}})),'ignored');
  assert.equal(await f.service.event(f.event({...session,payment_status:'unpaid'})),'pending_payment');
  assert.equal(f.mails.length,0);
  assert.equal(await f.service.event(f.event(session,'checkout.session.async_payment_succeeded')),'paid');
  assert.equal(await f.service.event(f.event(session)),'already_processed');
  await Promise.all([f.service.deliverPending(),f.service.deliverPending()]);
  assert.equal(f.mails.length,1); assert.equal(f.mails[0].email,payer);
  assert.equal(row.mail_status,'sent');assert(row.contract_sent_at);assert.equal(row.submitted_at,undefined);assert.equal(await f.service.delivered(id),false);assert.match(f.mails[0].contractText,/Vertragsbestätigung/);assert(f.mails[0].contractText.includes(CALENDAR_DELIVERY));assert.match(CALENDAR_DELIVERY,/5 Werktagen nach Eingang des ausgefüllten Fragebogens/);
  const link=new URL(f.mails[0].url);assert.equal(link.pathname,'/rauhnachtskalender/fragebogen');assert.equal(link.search,'');
  const token=new URLSearchParams(link.hash.slice(1)).get('token');
  assert.equal(token.length,43);
  assert(!JSON.stringify(row).includes(token));assert(!JSON.stringify(row).includes(payer));
  assert.equal(await f.service.submit(payload(token,'wrong@example.test')),false);
  assert.equal(await f.service.submit(payload('z'.repeat(43))),false);
  await assert.rejects(f.service.submit({...payload(token),months:payload(token).months.slice(1)}));
  await assert.rejects(f.service.submit({...payload(token),confirmation:false}));
  const results=await Promise.all([f.service.submit(payload(token)),f.service.submit(payload(token))]);
  assert.equal(results.filter(Boolean).length,1);
  assert(!row.intake_token_hash);assert(!row.intake_nonce);
  assert(!JSON.stringify(row).includes('Fiktives Testbild'));
  const detail=await f.service.detail(id);
  assert.equal(detail.answers.months.length,12);assert.equal(detail.answers.months[0].image,'Fiktives Testbild');
  assert.equal(await f.service.submit(payload(token)),false);
  assert.equal(await f.service.reissue(id),false);
  assert.equal(await f.service.delivered(id),true);assert.equal(await f.service.delivered(id),false);
  assert(!JSON.stringify(await f.service.list()).includes(payer));
});

test('retrieved Stripe state, price, currency, quantity, charge/refund and exact checkout purchase all required',async()=>{
  const f=fixture();
  await f.service.checkout(consent());
  const [id,row]=[...f.rows.entries()][0], s=f.sessions.get(row.stripe_session_id);
  assert(paidDetails(s,config,id));
  for(const bad of [{amount_total:1},{currency:'usd'},{automatic_tax:{enabled:true}},{total_details:{amount_tax:300}},{total_details:null},{line_items:null},{line_items:{has_more:true,data:[{quantity:1,price}]}},
    {line_items:{has_more:false,data:[{quantity:2,price}]}},{line_items:{has_more:false,data:[{quantity:1,price:{...price,id:'price_foreign'}}]}},
    {payment_intent:{...s.payment_intent,latest_charge:{...s.payment_intent.latest_charge,amount_refunded:2990,refunded:true}}},
    {payment_intent:{...s.payment_intent,latest_charge:{...s.payment_intent.latest_charge,disputed:true}}},{status:'open'},{customer_details:null}])
    assert.equal(paidDetails({...s,...bad},config,id),null);
  f.sessions.set(s.id,{...s,amount_total:2490}); // trusted retrieve, not event body, controls fulfillment
  assert.equal(await f.service.event(f.event(s)),'review');
  await f.service.deliverPending();assert.equal(f.mails.length,0);
});
test('refund revokes link and replay never revives order; unknown SMTP result is not blindly retried',async()=>{
  const f=fixture({sendFailure:true});
  await f.service.checkout(consent());
  const [id,row]=[...f.rows.entries()][0], s=f.sessions.get(row.stripe_session_id);
  assert.equal(await f.service.event(f.event(s)),'paid');
  await f.service.deliverPending();await f.service.deliverPending();
  assert.equal(f.mails.length,1);assert.equal(row.mail_status,'needs_review');
  const token=new URLSearchParams(new URL(f.mails[0].url).hash.slice(1)).get('token');
  assert.equal(await f.service.reissue(id),true);
  assert.equal(await f.service.submit(payload(token)),false); // old link no longer works
  await f.service.deliverPending();assert.equal(f.mails.length,2);
  const replacement=new URLSearchParams(new URL(f.mails[1].url).hash.slice(1)).get('token');
  assert.notEqual(token,replacement);
  await f.service.event({livemode:false,type:'charge.refunded',data:{object:{payment_intent:s.payment_intent.id}}});
  assert.equal(row.state,'review');
  assert.equal(await f.service.event(f.event(s)),'already_processed');
  assert.equal(await f.service.submit(payload(replacement)),false);
  assert.equal(await f.service.reissue(id),false);
});
test('actual Express routes: signed webhook raw-byte verification; paid link only after payment; browser pages and admin guarded',async t=>{
  const f=fixture(),app=express();let ready=true;
  const getAdminMember=(req,res)=>req.get('x-fixture-admin')==='yes'?{id:1,role:'admin'}:(res.status(401).json({ok:false}),null);
  registerCalendarWebhook(app,{config,service:f.service,stripe:f.stripe,ready:async()=>ready});
  app.use(express.json({limit:'64kb',inflate:false}));
  registerCalendarApi(app,{config,service:f.service,ready:async()=>ready,limiter:(_req,_res,next)=>next(),getAdminMember});
  registerCalendarPages(app,{config,ready:async()=>ready,getAdminMember});
  registerRauhnachtskalenderInfo(app,fileURLToPath(new URL('../public/',import.meta.url)));
  app.use((error,_req,res,_next)=>res.status(error.status||500).json({ok:false}));
  const server=await new Promise(resolve=>{const listener=app.listen(0,'127.0.0.1',()=>resolve(listener));});
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base='http://127.0.0.1:'+server.address().port;
  const post=(path,body,head={})=>fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json','Origin':config.origin,...head},body:JSON.stringify(body)});
  const checkout='/api/rauhnachtskalender/checkout',form='/api/rauhnachtskalender/fragebogen';
  assert.equal((await post(checkout,{amount:5},{Origin:'https://evil.test'})).status,403);
  assert.equal((await post(checkout,{})).status,409);
  const contractVersion=makeCalendarContractSnapshot(config).version;
  for(const digitalConsent of [undefined,false,'true',1,null,{},[]]){
    assert.equal((await post(checkout,{contractVersion,digitalConsent})).status,400);
  }
  assert.equal(f.creates.length,0);assert.equal(f.rows.size,0);
  assert.equal((await post(checkout,{contractVersion:'stale',digitalConsent:true})).status,409);
  let res=await post(checkout,{amount:5,priceId:'price_fake',contractVersion,digitalConsent:true});assert.equal(res.status,200);
  assert.equal((await res.json()).ok,true);
  assert.equal(f.creates[0].params.line_items[0].price,config.priceId);
  const landingPath='/rauhnachtskalender';
  const landingRes=await fetch(base+landingPath);
  assert.equal(landingRes.status,200);
  assert.match(landingRes.headers.get('content-security-policy'),/img-src 'self'; font-src 'self'/);
  const landing=await landingRes.text();
  for(const phrase of ['Was du gesät hast,','darf wachsen.','Hand in Hand','Cesaret','29,90 €','Jetzt buchen','/rauhnachtskalender/bestellen','/datenschutz','/impressum']) assert(landing.includes(phrase),phrase);
  for(const phrase of ['PRIVATE VORSCHAU','Interne Vorschau','Buchung testen','Testbuchung','mailPreview','id="questionnaire"','id="intake"','id="simulate"','Test-Angaben','kalender-1.jpg']) assert(!landing.includes(phrase),phrase);
  const directBookingCtas=[...landing.matchAll(/<a class="button" href="\/rauhnachtskalender\/bestellen">Jetzt buchen<\/a>/g)];
  assert.equal(directBookingCtas.length,3);assert(!landing.includes('href="#bestellen">Zum Kalenderangebot'));
  assert(directBookingCtas[0].index<landing.indexOf('<section class="hero">'));
  assert(directBookingCtas[1].index>landing.indexOf('<section class="hero">')&&directBookingCtas[1].index<landing.indexOf('id="bestellen"'));
  assert(directBookingCtas[2].index>landing.indexOf('id="bestellen"'));
  assert(landing.includes('href="#einblick">Beispielseiten ansehen'));
  assert(!landing.includes(CALENDAR_DIGITAL_CONSENT));assert(!landing.includes('id="digitalConsent"'));assert(!landing.includes('id="checkout"'));assert(!landing.includes('/api/rauhnachtskalender/checkout'));assert(!landing.includes('/rauhnachtskalender/vertragsbedingungen'));
  const booking=await fetch(base+landingPath+'/bestellen');assert.equal(booking.status,200);
  assert.equal(booking.headers.get('cache-control'),'no-store');
  const payment=await booking.text();
  for(const phrase of [CALENDAR_DIGITAL_CONSENT,CALENDAR_DELIVERY,'29,90 €','Zu Stripe','Bestellinformationen &amp; Widerruf','/api/rauhnachtskalender/checkout','/rauhnachtskalender#bestellen'])assert(payment.includes(phrase),phrase);
  assert.match(payment,/<input id="digitalConsent" type="checkbox" required autocomplete="off"[^>]*>/);
  assert.doesNotMatch(payment,/<input id="digitalConsent"[^>]*\bchecked\b/);assert.match(payment,/<button id="checkout"[^>]* disabled>/);
  assert(!payment.includes('accent-color:'));assert(!payment.includes('class="notice"'));assert(!payment.includes('<form'));
  assert(!landing.includes('{{DIGITAL_CONSENT}}'));
  assert(!landing.includes('§ 19 UStG'));assert(!landing.includes('class="notice"'));assert(!landing.includes('.orderPanel .notice'));assert(!landing.includes('accent-color:'));
  assert(!landing.includes('Vertragsbedingungen und Pflichtinformationen'));assert(!landing.includes('Informationen zur Datenverarbeitung findest du in unserer'));
  assert.equal(landing.split('Nach bestätigter Zahlung erhältst du per E-Mail deinen persönlichen Fragebogen.').length,2);
  assert(landing.includes(CALENDAR_DELIVERY));assert(landing.includes('Dein persönlicher Kalender entsteht aus deinen eigenen Rauhnachtserfahrungen.'));
  assert(landing.includes('/rauhnachtskalender/widerruf'));assert(payment.includes('/rauhnachtskalender/vertragsbedingungen?v='+contractVersion));
  const terms=await fetch(base+landingPath+'/vertragsbedingungen?v='+contractVersion);
  assert.equal(terms.status,200);assert.equal(terms.headers.get('cache-control'),'no-store');assert.match(terms.headers.get('content-security-policy'),/default-src 'none'/);
  const termsHtml=await terms.text(),snapshot=makeCalendarContractSnapshot(config);
  for(const text of [snapshot.product,snapshot.price,snapshot.taxNotice,snapshot.delivery,snapshot.summary,snapshot.terms,snapshot.version,CALENDAR_DIGITAL_CONSENT])assert(termsHtml.includes(text),text);
  assert(termsHtml.includes('/rauhnachtskalender/widerruf'));assert(!termsHtml.includes('id="checkout"'));
  assert.equal((await fetch(base+landingPath+'/vertragsbedingungen')).status,200);
  assert.equal((await fetch(base+landingPath+'/vertragsbedingungen?v=old')).status,409);
  assert.equal((await fetch(base+landingPath+'/vertragsbedingungen?v=%3Cscript%3E')).status,409);
  assert.equal(f.creates.length,1);
  assert(!landing.includes('{{NONCE}}'));assert(!landing.includes('{{DELIVERY}}'));assert(!landing.includes('{{ORDER_TERMS}}'));
  assert.equal((await fetch(base+landingPath+'/assets/landing.html')).status,404);
  assert.equal((await fetch(base+landingPath+'/assets/../../server.js')).status,404);
  assert.equal((await fetch(base+landingPath+'/assets/unpublished-source-fixture.pdf')).status,404);
  for(const name of ['Logo-tuerkis.jpeg','kalender-2.jpg','kalender-3.jpg','kalender-4.jpg','zepter-original.jpg','februar-12.jpg','februar-13.jpg','februar-14.jpg','februar-15.jpg','februar-16.jpg','fonts/fonts.css','fonts/inter-latin.woff2','fonts/playfair-display-latin.woff2']) {
    const asset=await fetch(base+landingPath+'/assets/'+name);
    assert.equal(asset.status,200,name);assert.match(asset.headers.get('cache-control'),/public, max-age=3600/);
    assert.equal(asset.headers.get('x-content-type-options'),'nosniff');
    assert((await asset.arrayBuffer()).byteLength>100);
  }
  const [id,row]=[...f.rows.entries()][0],s=f.sessions.get(row.stripe_session_id);
  const raw=JSON.stringify(f.event(s),null,2);
  const signature=f.stripe.webhooks.generateTestHeaderString({payload:raw,secret:config.webhookSecret});
  const webhook=(body,sign)=>fetch(base+'/api/rauhnachtskalender/stripe-webhook',{method:'POST',headers:{'Content-Type':'application/json','Stripe-Signature':sign},body});
  assert.equal((await webhook(raw+' ',signature)).status,400);
  assert.equal((await webhook(raw, 'bad')).status,400);assert.equal(row.state,'pending');
  res=await webhook(raw,signature);assert.equal(res.status,200);assert.equal((await res.json()).result,'paid');
  res=await webhook(raw,signature);assert.equal((await res.json()).result,'already_processed');
  await f.service.deliverPending();assert.equal(f.mails.length,1);
  const token=new URLSearchParams(new URL(f.mails[0].url).hash.slice(1)).get('token');
  const p=await fetch(base+'/rauhnachtskalender/fragebogen');
  assert.equal(p.headers.get('cache-control'),'no-store');assert.equal(p.headers.get('referrer-policy'),'no-referrer');
  assert.match(p.headers.get('content-security-policy'),/frame-ancestors 'none'/);
  const html=await p.text();assert.match(html,/Dezember/);assert(!html.includes(token));assert(!html.includes(payer));
  assert.match(html,/Zum Selbstausdrucken/);assert.match(html,/Zum digitalen Ausfüllen/);
  for(let i=1;i<=12;i++) for(const field of ['wish','image','feeling']) assert(html.includes('id="'+field+'-'+i+'"'));
  assert.match(html,/Beschreibe deine Bilder mit Worten/);
  assert.match(html,/dreizehnter Wunsch als Jahresimpuls/);assert.match(html,/dreizehn Rauhnachtszettel/);
  assert(!html.includes('google-analytics'));assert.equal(row.submitted_at,undefined);
  assert.equal((await fetch(base+'/api/admin/rauhnachtskalender')).status,401);
  assert.equal((await fetch(base+'/admin/rauhnachtskalender')).status,401);
  assert.equal((await fetch(base+'/api/admin/rauhnachtskalender/'+id,{headers:{'x-fixture-admin':'yes'}})).status,200);
  assert.equal((await post(form,payload(token,'wrong@example.test'))).status,400);
  assert.equal((await post(form,payload(token))).status,200);assert.equal((await post(form,payload(token))).status,400);
  res=await fetch(base+'/api/admin/rauhnachtskalender/'+id,{headers:{'x-fixture-admin':'yes'}});
  assert.equal((await res.json()).order.answers.months[0].feeling,'Fiktives Testgefühl');
  ready=false;assert.equal((await post(checkout,{})).status,404);const fallback=await fetch(base+'/rauhnachtskalender');assert.equal(fallback.status,200);const info=await fallback.text();assert(info.includes('Zum Kalenderangebot'));assert(!info.includes('id="checkout"'));assert.equal((await fetch(base+'/rauhnachtskalender/assets/februar-12.jpg')).status,200);assert.equal((await fetch(base+'/rauhnachtskalender/fragebogen')).status,404);
  assert.equal((await webhook(raw,signature)).status,503);
});

test('SQL migration additive only; atomic paid claim, one-time encrypted form submission, no raw client data fields',async()=>{
  const calls=[];const db={execute:async(sql,params)=>{calls.push({sql,params});return [{affectedRows:1}]}};
  await initializeCalendarOrders(db);
  assert.match(calls[0].sql,/CREATE TABLE IF NOT EXISTS rauhnachtskalender_orders/);
  assert.match(calls[0].sql,/intake_token_hash CHAR\(64\).* UNIQUE/);
  assert.doesNotMatch(calls[0].sql,/DROP|ALTER|newsletter/i);
  const store=createCalendarStore(db);
  await store.claimMail('test');assert.match(calls.at(-1).sql,/mail_status='pending'.*intake_expires_at>UTC_TIMESTAMP/);
  await store.submit('test',{answersCipher:'encrypted',tokenHash:'hash',emailIdentity:'identity'});
  assert.match(calls.at(-1).sql,/intake_token_hash=NULL.*WHERE id=\? AND intake_token_hash=\? AND payer_identity=\? AND state='paid' AND mail_status='sent' AND contract_sent_at IS NOT NULL AND submitted_at IS NULL/s);
  assert.deepEqual(calls.at(-1).params,['encrypted','rauhnachtskalender-2027-v1','test','hash','identity']);
  const source=await readFile(new URL('../server.js',import.meta.url),'utf8');
  assert(source.indexOf('registerCalendarWebhook(app')<source.indexOf('app.use(express.json('));
  assert.match(source,/if \(calendarSettings.enabled\) \{\s*try \{\s*await initializeCalendarOrders/);
  const pages=await readFile(new URL('../server/rauhnachtskalenderPages.js',import.meta.url),'utf8');assert(pages.includes('Fragebogen offen'));
});

test('German transactional mail copy includes confirmed booking, form requirements and no marketing',async()=>{
  const source=await readFile(new URL('../server/mailer.js',import.meta.url),'utf8');
  const mail=source.split('export const buildCalendarIntakeMail')[1].split('export const sendClosingNotification')[0];
  for(const phrase of ['Spirit Healing Rauhnachtskalender 2027','Buchung des Spirit Healing Rauhnachtskalenders 2027 ist bestätigt','Halte dafür deine dreizehn Rauhnachtszettel und deine Notizen zu den Meditationen bereit.','selbst ausdrucken','digital ausfüllen','Begriff oder Wunsch','Bild oder die Szene','dazugehörige Gefühl','dreizehnten Wunsch','30 Tage','einmalig erfolgreich absenden','Selcan & Sabine']) assert(mail.includes(phrase),phrase);
  assert(!mail.includes('newsletter'));assert(mail.includes('attachments'));assert(!mail.includes('Wir benötigen keine persönlichen Daten anderer Menschen oder Gesundheitsinformationen.'));
});

test('explicit release and legally approved delivery/conditions are mandatory only in live; test origin never production',()=>{
 const live={...env,RAUHNACHTSKALENDER_STRIPE_MODE:'live',RAUHNACHTSKALENDER_STRIPE_KEY:'rk_live_fixture_only',RAUHNACHTSKALENDER_BASE_URL:'https://spirit-healing.tr'};
 assert.equal(calendarConfig(live).enabled,false);
 const release={...live,RAUHNACHTSKALENDER_PUBLIC_RELEASE_CONFIRMED:'true'};
 assert.equal(calendarConfig(release).enabled,false);
 const full={...release,RAUHNACHTSKALENDER_KUR_ELIGIBILITY_CONFIRMED:'true',RAUHNACHTSKALENDER_SELLER_ACCOUNT_MATCH_CONFIRMED:'true',RAUHNACHTSKALENDER_EXPECTED_STRIPE_ACCOUNT_ID:'acct_fixtureSeller',RAUHNACHTSKALENDER_CONTRACT_PROCESS_CONFIRMED:'true',RAUHNACHTSKALENDER_WITHDRAWAL_ENABLED:'true',RAUHNACHTSKALENDER_CHECKOUT_SUMMARY:'Synthetic essential information before the test button',RAUHNACHTSKALENDER_DELIVERY_TEXT:'Synthetic delivery only',RAUHNACHTSKALENDER_ORDER_TERMS:'Synthetic contractual text for test only, no real parties, purposes, purchases, or consumer commitments. This is artificial fixture text.'};
 assert.equal(calendarConfig(full).expectedLive,true);
 assert.equal(calendarConfig({...full,RAUHNACHTSKALENDER_KUR_ELIGIBILITY_CONFIRMED:''}).enabled,false);
 assert.equal(calendarConfig({...full,RAUHNACHTSKALENDER_CONTRACT_PROCESS_CONFIRMED:''}).enabled,false);
 assert.equal(calendarConfig({...full,RAUHNACHTSKALENDER_TAX_MODE:'automatic'}).enabled,false);
 assert.equal(calendarConfig({...env,RAUHNACHTSKALENDER_BASE_URL:'https://spirit-healing.tr'}).enabled,false);
});

test('contract snapshot is immutable, version matches payment, questionnaire blocked until SMTP accepted',async()=>{
 const f=fixture();
 const initial=makeCalendarContractSnapshot(config);
 await f.service.checkout(consent());
 const [id,row]=[...f.rows.entries()][0], session=f.sessions.get(row.stripe_session_id);
 assert.equal(row.contract_version,initial.version);const {digitalConsent,...displayed}=unseal(config,id,'contract',row.contract_snapshot_cipher);
 assert.deepEqual(displayed,initial);assert.equal(digitalConsent.accepted,true);assert.equal(digitalConsent.contractVersion,initial.version);
 assert(Number.isFinite(Date.parse(digitalConsent.acceptedAt)));assert(!row.contract_snapshot_cipher.includes(digitalConsent.acceptedAt));
 assert(!row.contract_snapshot_cipher.includes(initial.terms));
 assert.equal(session.metadata.contract_version,initial.version);
 config.orderTerms='Synthetic updated terms after payment. Must not replace the already agreed terms snapshot.';
 try{
   assert.equal(await f.service.event(f.event(session)),'paid');
   const token=tokenFor(config,id,row.intake_nonce);
   assert.equal(await f.service.submit(payload(token)),false);
   await f.service.deliverPending();
   assert.equal(f.mails.length,1);assert(row.contract_sent_at);
   assert(f.mails[0].contractText.includes(initial.terms));assert(!f.mails[0].contractText.includes(config.orderTerms));
   assert(f.mails[0].contractText.includes(id));assert(f.mails[0].contractText.includes(initial.version));
   assert(f.mails[0].contractText.includes(CALENDAR_DIGITAL_CONSENT));assert(f.mails[0].contractText.includes(digitalConsent.acceptedAt));
   assert(!f.mails[0].contractText.includes(token));assert.equal(await f.service.submit(payload(token)),true);
 }finally{config.orderTerms='';}
});
test('tampered/missing contract snapshot never sends a link or accepts questionnaire',async()=>{
 const f=fixture();await f.service.checkout(consent());
 const [id,row]=[...f.rows.entries()][0], session=f.sessions.get(row.stripe_session_id);
 row.contract_snapshot_cipher='corrupt';
 assert.equal(await f.service.event(f.event(session)),'review');
 await f.service.deliverPending();assert.equal(f.mails.length,0);assert.equal(row.state,'review');
});
test('durable contract attachment is actual MIME text, exact approved mail body unchanged, no SMTP network',async()=>{
 process.env.SMTP_USER='fixture@example.test';process.env.SMTP_PASSWORD='fixture-not-real';process.env.SMTP_FROM='fixture@example.test';
 const {buildCalendarIntakeMail}=await import('../server/mailer.js');
 const f=fixture();await f.service.checkout(consent());
 const [id,row]=[...f.rows.entries()][0];await f.service.event(f.event(f.sessions.get(row.stripe_session_id)));await f.service.deliverPending();
 const details=f.mails[0];const mail=buildCalendarIntakeMail(details);
 assert.equal(mail.attachments.length,1);
 assert.equal(mail.attachments[0].contentType,'text/plain; charset=utf-8');
 assert.equal(mail.attachments[0].content.toString('utf8'),details.contractText);
 assert(mail.attachments[0].content.toString('utf8').includes(CALENDAR_DIGITAL_CONSENT));
 assert(!mail.text.includes('Wir benötigen keine persönlichen Daten anderer Menschen oder Gesundheitsinformationen.'));
 assert(mail.text.includes('Halte dafür deine dreizehn Rauhnachtszettel'));
 assert(mail.text.includes(details.url));assert(!details.contractText.includes(details.url));
 const raw=await nodemailer.createTransport({streamTransport:true,buffer:true}).sendMail(mail);
 const mime=raw.message.toString('utf8');
 assert.match(mime,/Content-Disposition: attachment/);assert.match(mime,/Vertragsbest/);
 assert.throws(()=>buildCalendarIntakeMail({...details,contractText:''}));
});

test('default OFF serves byte-identical reviewed V8 info, no checkout endpoint or protected questionnaire',async t=>{
 assert.equal(calendarConfig({}).enabled,false);assert.equal(calendarLandingReady(),true);
 const app=express();const off=calendarConfig({});
 registerCalendarApi(app,{config:off,service:null,ready:async()=>false,limiter:(_r,_s,n)=>n(),getAdminMember:async()=>null});
 registerCalendarPages(app,{config:off,ready:async()=>false,getAdminMember:async()=>null});
 registerRauhnachtskalenderInfo(app,fileURLToPath(new URL('../public/',import.meta.url)));
 const l=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
 t.after(()=>new Promise(resolve=>l.close(resolve)));
 const base='http://127.0.0.1:'+l.address().port;
 const info=await fetch(base+'/rauhnachtskalender');
 assert.equal(info.status,200);
 const expected=await readFile(new URL('../public/rauhnachtskalender/index.html',import.meta.url));
 assert.deepEqual(Buffer.from(await info.arrayBuffer()),expected);
 assert.equal((await fetch(base+'/api/rauhnachtskalender/checkout',{method:'POST'})).status,404);
 assert.equal((await fetch(base+'/rauhnachtskalender/fragebogen')).status,404);
 assert.equal((await fetch(base+'/rauhnachtskalender/danke')).status,404);
 assert.equal((await fetch(base+'/rauhnachtskalender/vertragsbedingungen')).status,404);
 assert.equal((await fetch(base+'/rauhnachtskalender/bestellen')).status,404);
});

test('digital consent service gate rejects non-booleans and stale version before any payment lookup; server records consent evidence',async()=>{
 const f=fixture();
 for(const digitalConsent of [undefined,false,'true',1,null,{},[]]){
   await assert.rejects(f.service.checkout({...consent(),digitalConsent}),/digital_consent_required/);
 }
 await assert.rejects(f.service.checkout({contractVersion:'stale',digitalConsent:true}),/contract_changed/);
 assert.equal(f.lookups.length,0);assert.equal(f.rows.size,0);assert.equal(f.creates.length,0);
 await f.service.checkout({...consent(),acceptedAt:'1900-01-01T00:00:00.000Z',digitalConsentText:'fake'});
 const [id,row]=[...f.rows.entries()][0];
 const stored=unseal(config,id,'contract',row.contract_snapshot_cipher);
 assert.equal(stored.digitalConsentText,CALENDAR_DIGITAL_CONSENT);
 assert.equal(stored.digitalConsent.accepted,true);assert.equal(stored.digitalConsent.contractVersion,row.contract_version);
 assert.notEqual(stored.digitalConsent.acceptedAt,'1900-01-01T00:00:00.000Z');
 const paidAt=new Date().toISOString();
 for(const bad of [{...stored,digitalConsent:undefined},{...stored,digitalConsent:{...stored.digitalConsent,accepted:false}},
   {...stored,digitalConsent:{...stored.digitalConsent,contractVersion:'stale'}},
   {...stored,digitalConsent:{...stored.digitalConsent,acceptedAt:'9999-01-01T00:00:00.000Z'}},
   {...stored,digitalConsentText:'altered'}]){
   assert.throws(()=>calendarContractText(bad,id,paidAt));
 }
 const {version,digitalConsentText,digitalConsent,...priorBody}=stored;
 const prior={...priorBody,version:crypto.createHash('sha256').update(JSON.stringify(priorBody)).digest('hex')};
 assert(!calendarContractText(prior,id,paidAt).includes(CALENDAR_DIGITAL_CONSENT));
 assert(!calendarContractText(prior,id,paidAt).includes('Deine ausdrückliche Zustimmung'));
 assert.throws(()=>calendarContractText({...prior,digitalConsent},id,paidAt));
});

test('actual booking page script: unchecked, disabled, toggled, strict true POST, failed request, bfcache reset',async t=>{
 const app=express();
 registerCalendarPages(app,{config,ready:async()=>true,getAdminMember:async()=>null});
 const listener=await new Promise(resolve=>{const server=app.listen(0,'127.0.0.1',()=>resolve(server));});
 t.after(()=>new Promise(resolve=>listener.close(resolve)));
 const res=await fetch('http://127.0.0.1:'+listener.address().port+'/rauhnachtskalender/bestellen');
 assert.equal(res.status,200);
 const html=await res.text();
 const script=html.match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)[1];
 const nodes=new Map(), calls=[], windowEvents={};
 const mk=(id)=>({id,disabled:false,checked:true,dataset:{contractVersion:'version-test'},events:{},addEventListener(k,f){this.events[k]=f;}});
 const document={getElementById(id){if(!nodes.has(id))nodes.set(id,mk(id));return nodes.get(id);},querySelectorAll(){return []}};
 let failed=true,assigned='';
 vm.runInNewContext(script,{document,window:{addEventListener:(k,f)=>{windowEvents[k]=f;}},URL,
   fetch:async(path,opts)=>{calls.push({path,body:JSON.parse(opts.body)});return {ok:!failed,status:failed?503:200,json:async()=>({ok:!failed,url:'https://checkout.stripe.com/c/pay/test'})};},
   location:{assign:url=>{assigned=url;}}});
 const checkbox=nodes.get('digitalConsent'),button=nodes.get('checkout');
 assert.equal(checkbox.checked,false);assert.equal(button.disabled,true);
 await button.events.click();assert.equal(calls.length,0);
 checkbox.checked=true;checkbox.events.change();assert.equal(button.disabled,false);
 checkbox.checked=false;checkbox.events.change();assert.equal(button.disabled,true);
 checkbox.checked=true;checkbox.events.change();await button.events.click();
 assert.deepEqual(calls[0],{path:'/api/rauhnachtskalender/checkout',body:{contractVersion:'version-test',digitalConsent:true}});
 assert.equal(button.disabled,false);assert.equal(checkbox.disabled,false);assert.equal(assigned,'');
 failed=false;await button.events.click();assert.equal(assigned,'https://checkout.stripe.com/c/pay/test');assert.equal(button.disabled,true);
 windowEvents.pageshow({persisted:true});assert.equal(checkbox.checked,false);assert.equal(button.disabled,true);
});
