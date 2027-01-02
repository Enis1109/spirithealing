import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import express from 'express';
import nodemailer from 'nodemailer';
import { withdrawalConfig,createWithdrawalFormToken,validateWithdrawalFormToken,createWithdrawalService,createWithdrawalStore,initializeWithdrawals,registerCalendarWithdrawal } from '../server/rauhnachtskalenderWithdrawal.js';
import { registerRauhnachtskalenderInfo } from '../server/rauhnachtskalenderInfo.js';
const env={RAUHNACHTSKALENDER_ENABLED:'false',RAUHNACHTSKALENDER_WITHDRAWAL_ENABLED:'true',RAUHNACHTSKALENDER_STRIPE_MODE:'test',RAUHNACHTSKALENDER_BASE_URL:'http://127.0.0.1:9000',RAUHNACHTSKALENDER_TOKEN_KEY:Buffer.alloc(32,3).toString('base64'),RAUHNACHTSKALENDER_DATA_KEY:Buffer.alloc(32,4).toString('base64')};
const config=withdrawalConfig(env), now=()=>Date.parse('2027-01-02T12:30:02.123Z');
function fixture({fail=false}={}){
 const rows=new Map(),mails=[];
 const store={
  async put(id,identity,cipher,received){if(!rows.has(id))rows.set(id,{id,request_identity:identity,payload_cipher:cipher,received_at_iso:received,mail_status:'pending'});},
  async find(id){return rows.get(id)||null;},
  async claim(id){const r=rows.get(id);if(r?.mail_status!=='pending')return false;r.mail_status='sending';return true;},
  async finish(id,status){const r=rows.get(id);r.mail_status=status;if(status==='sent')r.mail_sent_at=new Date(now());return true;},
  async pending(){return [...rows.values()].filter(r=>r.mail_status==='pending');},
  async list(){return [...rows.values()].map(({id,received_at_iso,mail_status,reviewed_at})=>({id,received_at_iso,mail_status,reviewed_at}));},
  async reviewed(id){const r=rows.get(id);if(!r||r.reviewed_at)return false;r.reviewed_at=new Date(now());return true;},
  async requeue(id){const r=rows.get(id);if(r?.mail_status!=='needs_review')return false;r.mail_status='pending';return true;}
 };
 let shouldFail=fail;
 const service=createWithdrawalService({config,store,now,sendReceipt:async m=>{mails.push(m);if(shouldFail)throw new Error('synthetic SMTP failure');}});
 return {service,rows,mails,recover:()=>{shouldFail=false}};
}
const body=(formToken=createWithdrawalFormToken(config,now()))=>({name:'Fiktive Person',contract:'Fiktive Bestellreferenz Teil A',email:'buyer@example.test',formToken});
test('withdrawal independent of checkout, signed form token, no global settings',()=>{
 assert.equal(config.enabled,true);
 assert.equal(withdrawalConfig({...env,RAUHNACHTSKALENDER_WITHDRAWAL_ENABLED:'false'}).enabled,false);
 const token=createWithdrawalFormToken(config,now());assert(validateWithdrawalFormToken(config,token,now()));
 assert.equal(validateWithdrawalFormToken(config,token.slice(0,-2)+'zz',now()),null);
 assert.equal(validateWithdrawalFormToken(config,token,now()+7*60*60*1000),null);
});
test('immediate durable receipt contains name, contract/part, confirmation address, exact entry time; duplicate idempotent',async()=>{
 const f=fixture(), p=body();
 const a=await f.service.submit(p),b=await f.service.submit(p);
 assert.equal(a.id,b.id);assert.equal(a.receivedAt,'2027-01-02T12:30:02.123Z');assert.equal(a.mailStatus,'sent');
 assert.equal(f.mails.length,1);assert.equal(f.mails[0].receiptText,a.receiptText);
 for(const val of [p.name,p.contract,p.email,a.receivedAt,'Hiermit widerrufe ich'])assert(a.receiptText.includes(val),val);
 const row=f.rows.get(a.id);assert(!JSON.stringify(row).includes(p.name));assert(!JSON.stringify(row).includes(p.contract));assert(!JSON.stringify(row).includes(p.email));
 await assert.rejects(f.service.submit({...p,contract:'Different'}));
 assert.equal((await f.service.detail(a.id)).receiptText,a.receiptText);
 assert.equal(await f.service.reviewed(a.id),true);assert.equal(await f.service.reviewed(a.id),false);
});
test('unclear SMTP result retains withdrawal timestamp and durable receipt; manual retry only; no refunds',async()=>{
 const f=fixture({fail:true}),p=body();const a=await f.service.submit(p);
 assert.equal(a.mailStatus,'needs_review');assert(f.rows.has(a.id));
 await f.service.deliverPending();assert.equal(f.mails.length,1);
 f.recover();assert.equal(await f.service.requeue(a.id),true);
 assert.equal(f.mails.length,2);assert.equal(f.mails[0].messageId,f.mails[1].messageId);assert.equal(f.mails[0].receiptText,f.mails[1].receiptText);
 assert.equal((await f.service.detail(a.id)).mailStatus,'sent');
 assert(!Object.keys(f.service).includes('refund'));
});
test('public HTTP withdrawal form with exactly three necessary data fields, no login, online confirmation and protected admin; V8 link stays visible after sales pause',async t=>{
 const f=fixture(),app=express(),ready=async()=>true;
 registerCalendarWithdrawal(app,{config,service:f.service,ready,limiter:(_req,_res,next)=>next(),getAdminMember:(req,res)=>req.get('x-admin')==='yes'?{id:1}:(res.sendStatus(401),null)});
 registerRauhnachtskalenderInfo(app,fileURLToPath(new URL('../public/',import.meta.url)),{withdrawalEnabled:true});
 app.use((_req,res)=>res.sendStatus(404));
 const s=await new Promise(resolve=>{const l=app.listen(0,'127.0.0.1',()=>resolve(l));});t.after(()=>new Promise(resolve=>s.close(resolve)));
 const base='http://127.0.0.1:'+s.address().port,path='/rauhnachtskalender/widerruf';
 const landing=await (await fetch(base+'/rauhnachtskalender')).text();
 assert(landing.includes('Vertrag widerrufen'));assert(!landing.includes('id="checkout"'));
 const form=await (await fetch(base+path)).text();
 for(const v of ['Vertrag widerrufen','Dein Name','Identifizierung des Vertrags','E-Mail-Adresse für die Eingangsbestätigung','Widerruf bestätigen'])assert(form.includes(v),v);
 assert(!form.includes('name="reason"'));assert(!form.includes('name="phone"'));assert(!form.includes('name="password"'));
 // Live GET token uses real current time; test service uses frozen time, so use the synthetic signed token for controlled HTTP submission.
 const p=body(),post=await fetch(base+path,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(p)});
 assert.equal(post.status,200);const receipt=await post.text();assert(receipt.includes('Dein Widerruf ist eingegangen.'));assert(receipt.includes('Eingangsbestätigung speichern'));assert(receipt.includes(p.contract));assert.equal(f.mails.length,1);
 const [id]=f.rows.keys();const admin='/admin/rauhnachtskalender/widerrufe';
 assert.equal((await fetch(base+admin)).status,401);
 const detail=await fetch(base+admin+'/'+id,{headers:{'x-admin':'yes'}});assert.equal(detail.status,200);assert((await detail.text()).includes(p.name));
 assert.equal((await fetch(base+admin+'/'+id+'/reviewed',{method:'POST',headers:{'x-admin':'yes'}})).status,403);
 const checkout=await fetch(base+'/api/rauhnachtskalender/checkout',{method:'POST'});assert.equal(checkout.status,404);
});
test('SQL persists incoming statement independently, claims mail atomically, actual MIME receipt via stream only',async()=>{
 const calls=[];const db={execute:async(sql,params)=>{calls.push({sql,params});return [{affectedRows:1}]}};
 await initializeWithdrawals(db);assert.match(calls[0].sql,/CREATE TABLE IF NOT EXISTS rauhnachtskalender_withdrawals/);
 const store=createWithdrawalStore(db);await store.put('id','hash','cipher','date');assert.match(calls.at(-1).sql,/ON DUPLICATE KEY UPDATE id=id/);await store.claim('id');assert.match(calls.at(-1).sql,/mail_status='pending'/);
 process.env.SMTP_USER='fixture@example.test';process.env.SMTP_PASSWORD='synthetic-not-real';process.env.SMTP_FROM='fixture@example.test';
 const {buildCalendarWithdrawalReceipt}=await import('../server/mailer.js');
 const f=fixture();await f.service.submit(body());
 const detail=f.mails[0];const msg=buildCalendarWithdrawalReceipt(detail);assert.equal(msg.text,detail.receiptText);
 const raw=await nodemailer.createTransport({streamTransport:true,buffer:true}).sendMail(msg);assert(raw.message.toString('utf8').includes('Eingangsbest'));
});
