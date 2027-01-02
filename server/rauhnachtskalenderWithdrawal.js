import crypto from 'node:crypto';
import express from 'express';
import { seal, unseal, calendarHeaders } from './rauhnachtskalender.js';

const route='/rauhnachtskalender/widerruf', admin='/admin/rauhnachtskalender/widerrufe';
const idPattern=/^[a-f0-9]{32}$/;
const mailPattern=/^[^\s@]+@[^\s@]+\.[^\s@]+$/u;
const escape=text=>String(text).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const key=value=>typeof value==='string' && /^[A-Za-z0-9+/]{43}=$/.test(value) && Buffer.from(value,'base64').length===32 ? Buffer.from(value,'base64'):null;
export function withdrawalConfig(env) {
  // Independent of checkout activation, so existing consumers can withdraw during any sales pause.
  if(env.RAUHNACHTSKALENDER_WITHDRAWAL_ENABLED!=='true') return {enabled:false};
  const tokenKey=key(env.RAUHNACHTSKALENDER_TOKEN_KEY),dataKey=key(env.RAUHNACHTSKALENDER_DATA_KEY);
  let origin;
  try {
    const url=new URL(env.RAUHNACHTSKALENDER_BASE_URL||env.PUBLIC_BASE_URL||'https://spirit-healing.tr');
    const isTest=env.RAUHNACHTSKALENDER_STRIPE_MODE==='test';
    const production=['spirit-healing.tr','www.spirit-healing.tr'].includes(url.hostname);
    if(url.pathname!=='/'||url.search||url.hash||url.username||url.password||
       (url.protocol!=='https:'&&!(isTest&&['localhost','127.0.0.1'].includes(url.hostname)))||
       (isTest&&production)||(!isTest&&!production)) return {enabled:false,invalid:true};
    origin=url.origin;
  }catch{return {enabled:false,invalid:true};}
  if(!tokenKey||!dataKey||tokenKey.equals(dataKey))return {enabled:false,invalid:true};
  return {enabled:true,tokenKey,dataKey,origin};
}
const hmac=(config,value)=>crypto.createHmac('sha256',config.tokenKey).update(value).digest('hex');
export function createWithdrawalFormToken(config,now=Date.now()) {
  const id=crypto.randomBytes(16).toString('hex'), timestamp=String(Math.floor(now/1000));
  return id+'.'+timestamp+'.'+hmac(config,'calendar-withdrawal-form-v1:'+id+':'+timestamp);
}
export function validateWithdrawalFormToken(config,token,now=Date.now()) {
  if(typeof token!=='string')return null;
  const [id,ts,signature,...extra]=token.split('.');
  if(extra.length||!idPattern.test(id||'')||!/^\d{10,11}$/.test(ts||'')||!/^\p{ASCII_Hex_Digit}{64}$/u.test(signature||''))return null;
  const age=now-Number(ts)*1000;
  if(age < -60000 || age>6*60*60*1000)return null;
  const expected=hmac(config,'calendar-withdrawal-form-v1:'+id+':'+ts);
  return crypto.timingSafeEqual(Buffer.from(expected,'hex'),Buffer.from(signature,'hex'))?id:null;
}
export function normalizeWithdrawal(body) {
  if(!body||typeof body.name!=='string'||typeof body.contract!=='string'||typeof body.email!=='string')throw new Error('invalid');
  const name=body.name.trim(), contract=body.contract.trim(), email=body.email.trim().toLowerCase();
  if(!name||name.length>150 || !contract||contract.length>500 || email.length>254 || !mailPattern.test(email) || /[\u0000-\u001f\u007f]/.test(name+email) || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(contract))throw new Error('invalid');
  return {name,contract,email};
}
export function withdrawalReceipt(id,payload,receivedAt) {
  return [
    'Eingangsbestätigung des Widerrufs – Spirit Healing',
    'Eingangsreferenz: '+id, 'Eingang (UTC): '+receivedAt, '',
    'Widerrufserklärung: Hiermit widerrufe ich den von mir angegebenen Vertrag bzw. Vertragsteil.',
    'Name: '+payload.name,'Identifizierung des Vertrags/Vertragsteils: '+payload.contract,
    'Elektronischer Bestätigungskanal: '+payload.email,'',
    'Dein Widerruf ist eingegangen. Diese Bestätigung dokumentiert Inhalt und Zeitpunkt des Eingangs. Die weitere Bearbeitung erfolgt gesondert.'
  ].join('\n');
}
const schema=`CREATE TABLE IF NOT EXISTS rauhnachtskalender_withdrawals (
 id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 request_identity CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 payload_cipher MEDIUMTEXT NOT NULL,
 received_at_iso VARCHAR(32) CHARACTER SET ascii NOT NULL,
 mail_status VARCHAR(24) NOT NULL DEFAULT 'pending',
 mail_attempted_at DATETIME(3) NULL,
 mail_sent_at DATETIME(3) NULL,
 reviewed_at DATETIME(3) NULL,
 INDEX withdrawal_queue (mail_status,received_at_iso)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;
export async function initializeWithdrawals(db){await db.execute(schema);}
export function createWithdrawalStore(db){
 const one=async(sql,p)=>(await db.execute(sql,p))[0][0]||null;
 const change=async(sql,p)=>Number((await db.execute(sql,p))[0].affectedRows)===1;
 return {
  async put(id,identity,cipher,receivedAt){await db.execute("INSERT INTO rauhnachtskalender_withdrawals (id,request_identity,payload_cipher,received_at_iso) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE id=id",[id,identity,cipher,receivedAt]);},
  find:id=>one('SELECT * FROM rauhnachtskalender_withdrawals WHERE id=?',[id]),
  claim:id=>change("UPDATE rauhnachtskalender_withdrawals SET mail_status='sending',mail_attempted_at=UTC_TIMESTAMP(3) WHERE id=? AND mail_status='pending'",[id]),
  finish:(id,status)=>change("UPDATE rauhnachtskalender_withdrawals SET mail_status=?,mail_sent_at=IF(?='sent',UTC_TIMESTAMP(3),mail_sent_at) WHERE id=? AND mail_status='sending'",[status,status,id]),
  pending:async()=> (await db.execute("SELECT id FROM rauhnachtskalender_withdrawals WHERE mail_status='pending' ORDER BY received_at_iso LIMIT 20"))[0],
  list:async()=> (await db.execute('SELECT id,received_at_iso,mail_status,mail_sent_at,reviewed_at FROM rauhnachtskalender_withdrawals ORDER BY received_at_iso DESC LIMIT 250'))[0],
  reviewed:id=>change("UPDATE rauhnachtskalender_withdrawals SET reviewed_at=UTC_TIMESTAMP(3) WHERE id=? AND reviewed_at IS NULL",[id]),
  requeue:id=>change("UPDATE rauhnachtskalender_withdrawals SET mail_status='pending' WHERE id=? AND (mail_status='needs_review' OR (mail_status='sending' AND mail_attempted_at<DATE_SUB(UTC_TIMESTAMP(3),INTERVAL 15 MINUTE)))",[id])
 };
}
export function createWithdrawalService({config,store,sendReceipt,now=Date.now}){
 const open=row=>unseal(config,row.id,'withdrawal',row.payload_cipher);
 const service={
  async deliver(id){
   if(!await store.claim(id))return false;
   try{
    const row=await store.find(id);const payload=open(row);
    await sendReceipt({email:payload.email,receiptText:withdrawalReceipt(id,payload,row.received_at_iso),messageId:'<withdrawal-'+id+'@spirit-healing.tr>'});
    await store.finish(id,'sent');return true;
   }catch{await store.finish(id,'needs_review');return false;}
  },
  async submit(body){
   const id=validateWithdrawalFormToken(config,body?.formToken,now());
   if(!id)throw new Error('invalid');
   const payload=normalizeWithdrawal(body),identity=hmac(config,'calendar-withdrawal-data:'+JSON.stringify(payload));
   await store.put(id,identity,seal(config,id,'withdrawal',payload),new Date(now()).toISOString());
   let row=await store.find(id);
   if(!row||row.request_identity!==identity)throw new Error('conflict');
   if(row.mail_status==='pending')await service.deliver(id);
   row=await store.find(id);
   return {id,receivedAt:row.received_at_iso,receiptText:withdrawalReceipt(id,payload,row.received_at_iso),mailStatus:row.mail_status};
  },
  async deliverPending(){for(const row of await store.pending())await service.deliver(row.id);},
  list:()=>store.list(),
  async detail(id){if(!idPattern.test(id))return null;const row=await store.find(id);if(!row)return null;return {id,receivedAt:row.received_at_iso,mailStatus:row.mail_status,reviewedAt:row.reviewed_at,receiptText:withdrawalReceipt(id,open(row),row.received_at_iso)};},
  reviewed:id=>idPattern.test(id)&&store.reviewed(id),
  async requeue(id){if(!idPattern.test(id)||!await store.requeue(id))return false;return service.deliver(id);}
 };
 return service;
}
export function withdrawalWorker(service,{schedule=setInterval,cancel=clearInterval,onError=()=>{}}={}){
 let running=false;const run=async()=>{if(running)return;running=true;try{await service.deliverPending();}catch{onError();}finally{running=false;}};
 const timer=schedule(run,30000);timer?.unref?.();void run();return ()=>cancel(timer);
}
function render(res,title,body,status=200){
 calendarHeaders(res);const nonce=crypto.randomBytes(18).toString('base64');
 res.set('Content-Security-Policy',`default-src 'none'; style-src 'nonce-${nonce}' 'self'; img-src 'self'; font-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`);
 return res.status(status).type('html').send(`<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><link rel="stylesheet" href="/rauhnachtskalender/assets/fonts/fonts.css"><style nonce="${nonce}">*{box-sizing:border-box}body{margin:0;background:#fbf8f0;color:#164942;font:1rem/1.6 Inter,Arial,sans-serif}main{max-width:760px;margin:2rem auto;padding:2rem;background:#fffdf7;border:1px solid #d3c3a2;border-radius:22px}h1{font:2.4rem "Playfair Display",Georgia,serif}label{display:block;margin:1rem 0 .3rem;font-weight:600}input,textarea{width:100%;padding:.65rem;border:1px solid #799a89;border-radius:8px;font:inherit}button{margin-top:1rem;background:#164942;color:white;padding:.7rem 1.2rem;border-radius:30px;border:none;font:inherit;font-weight:700;cursor:pointer}pre{white-space:pre-wrap;overflow-wrap:anywhere}a{color:#164942;font-weight:700}footer{margin-top:2rem;font-size:.9rem}</style></head><body><main><img src="/rauhnachtskalender/assets/Logo-tuerkis.jpeg" alt="Spirit Healing" width="46" height="46">${body}<footer><a href="/rauhnachtskalender">Rauhnachtskalender</a> · <a href="/datenschutz">Datenschutz</a> · <a href="/impressum">Impressum</a></footer></main></body></html>`);
}
const noticeForm=(token,message='')=>`<h1>Vertrag widerrufen</h1><p>Hier kannst du deinen Vertrag oder einen bestimmten Vertragsteil widerrufen. Du musst keinen Grund angeben. Du erhältst unverzüglich eine Eingangsbestätigung per E-Mail.</p>${message?'<p role="alert">'+escape(message)+'</p>':''}<form method="post" action="${route}"><input type="hidden" name="formToken" value="${escape(token)}"><label for="name">Dein Name</label><input id="name" name="name" maxlength="150" required><label for="contract">Vertragsreferenz oder andere Angaben zur Identifizierung des Vertrags bzw. Vertragsteils</label><textarea id="contract" name="contract" maxlength="500" rows="3" required></textarea><label for="email">E-Mail-Adresse für die Eingangsbestätigung</label><input id="email" name="email" type="email" maxlength="254" required><p>Weitere Informationen zur Verarbeitung findest du in unserer <a href="/datenschutz">Datenschutzerklärung</a>.</p><button type="submit">Widerruf bestätigen</button></form>`;
export function registerCalendarWithdrawal(app,{config,service,ready,limiter,getAdminMember}){
 const active=async(_req,res,next)=>{
  if(!config.enabled)return res.sendStatus(404);
  if(!await ready())return render(res,'Widerruf – vorübergehend nicht verfügbar','<h1>Vertrag widerrufen</h1><p>Die Funktion ist vorübergehend nicht verfügbar. Bitte versuche es erneut oder sende deinen Widerruf per E-Mail an <a href="mailto:info@spirit-healing.tr">info@spirit-healing.tr</a>. Hier wurde noch kein Widerruf übermittelt.</p>',503);
  next();
 };
 app.get(route,active,(_req,res)=>render(res,'Vertrag widerrufen',noticeForm(createWithdrawalFormToken(config))));
 app.post(route,active,limiter,express.urlencoded({extended:false,limit:'8kb',inflate:false}),async(req,res)=>{
  try{
   const result=await service.submit(req.body);
   const delivered=result.mailStatus==='sent';
   return render(res,'Widerruf eingegangen',`<h1>Dein Widerruf ist eingegangen.</h1><p>${delivered?'Die Eingangsbestätigung wurde per E-Mail an die angegebene Adresse übermittelt.':'Dein Widerruf ist dokumentiert. Die Eingangsbestätigung wird bearbeitet; der E-Mail-Versand konnte noch nicht bestätigt werden.'}</p><pre>${escape(result.receiptText)}</pre><p><a download="Widerruf-Eingangsbestätigung.txt" href="data:text/plain;charset=utf-8,${encodeURIComponent(result.receiptText)}">Eingangsbestätigung speichern</a></p>`);
  }catch(error){
   if(['invalid','conflict'].includes(error.message)) return render(res,'Vertrag widerrufen',noticeForm(createWithdrawalFormToken(config),'Bitte überprüfe die Angaben und bestätige deinen Widerruf erneut.'),400);
   return render(res,'Widerruf – Status unklar','<h1>Der Eingang konnte nicht bestätigt werden.</h1><p>Bitte versuche es erneut oder kontaktiere uns über <a href="mailto:info@spirit-healing.tr">info@spirit-healing.tr</a>.</p>',503);
  }
 });
 const requireAdmin=async(req,res,next)=>{if(await getAdminMember(req,res))next();};
 app.get(admin,active,requireAdmin,async(_req,res)=>{
  const rows=await service.list();return render(res,'Widerrufe · Admin','<h1>Widerrufe</h1><p>Keine automatische Rückzahlung. Prüfe jeden Eingang und den zugehörigen Auftrag manuell.</p><ul>'+rows.map(r=>'<li><a href="'+admin+'/'+escape(r.id)+'">'+escape(r.received_at_iso)+'</a> · '+escape(r.mail_status)+(r.reviewed_at?' · bearbeitet':' · offen')+'</li>').join('')+'</ul>');
 });
 app.get(admin+'/:id',active,requireAdmin,async(req,res)=>{
  const r=await service.detail(req.params.id);if(!r)return res.sendStatus(404);
  return render(res,'Widerruf · Admin','<h1>Widerruf</h1><pre>'+escape(r.receiptText)+'</pre><p>Eingangsbestätigung: '+escape(r.mailStatus)+'</p><form method="post" action="'+admin+'/'+escape(r.id)+'/reviewed"><input type="hidden" name="formToken" value="'+createWithdrawalFormToken(config)+'"><button type="submit">Manuell bearbeitet markieren</button></form><form method="post" action="'+admin+'/'+escape(r.id)+'/retry"><input type="hidden" name="formToken" value="'+createWithdrawalFormToken(config)+'"><p>Erneut versenden nur nach Prüfung des ursprünglichen SMTP-Versands.</p><button type="submit">Eingangsbestätigung erneut versuchen</button></form>');
 });
 for(const action of ['reviewed','retry']) app.post(admin+'/:id/'+action,active,limiter,requireAdmin,express.urlencoded({extended:false,limit:'8kb',inflate:false}),(req,res,next)=>validateWithdrawalFormToken(config,req.body?.formToken)&&(!req.get('origin')||req.get('origin')==='null'||req.get('origin')===config.origin)?next():res.sendStatus(403),async(req,res)=>{
  if(action==='reviewed')await service.reviewed(req.params.id);else await service.requeue(req.params.id);
  return res.redirect(303,admin+'/'+encodeURIComponent(req.params.id));
 });
}
