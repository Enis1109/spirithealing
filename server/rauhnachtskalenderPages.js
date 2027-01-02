import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';

const escapeHtml=text=>String(text).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const landingTemplate=()=>readFileSync(new URL('./rauhnachtskalender-assets/landing.html',import.meta.url),'utf8');
export function calendarLandingReady(){
  try{const template=landingTemplate();return ['{{NONCE}}','{{CONTRACT_VERSION}}','{{ORDER_TERMS}}','{{CHECKOUT_SUMMARY}}','{{DIGITAL_CONSENT}}','/api/rauhnachtskalender/checkout'].every(s=>template.includes(s));}
  catch{return false;}
}

function landingPage(res,config) {
  const nonce=crypto.randomBytes(18).toString('base64');
  calendarHeaders(res);
  res.set('Content-Security-Policy', `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}' 'self'; style-src-attr 'unsafe-inline'; img-src 'self'; font-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`);
  const snapshot=makeCalendarContractSnapshot(config);
  const values={NONCE:nonce,DELIVERY:escapeHtml(snapshot.delivery),ORDER_TERMS:escapeHtml(snapshot.terms),
    TAX_NOTICE:escapeHtml(snapshot.taxNotice),CHECKOUT_SUMMARY:escapeHtml(snapshot.summary),CONTRACT_VERSION:escapeHtml(snapshot.version),DIGITAL_CONSENT:escapeHtml(snapshot.digitalConsentText)};
  const html=landingTemplate().replace(/\{\{(NONCE|DELIVERY|ORDER_TERMS|TAX_NOTICE|CHECKOUT_SUMMARY|CONTRACT_VERSION|DIGITAL_CONSENT)\}\}/g,(_match,key)=>values[key]);
  res.type('html').send(html);
}
import { calendarHeaders, makeCalendarContractSnapshot } from './rauhnachtskalender.js';

const months=['Januar','Februar','März','April','Mai','Juni','Juli','August','September','Oktober','November','Dezember'];
const styles=`
:root{font-family:Inter,Arial,sans-serif;color:#164942;background:#fbf8f0;line-height:1.6}*{box-sizing:border-box}body{margin:0}main{max-width:790px;margin:2rem auto;padding:clamp(18px,5vw,42px);background:#fffdf7;border:1px solid #d3c3a2;border-radius:28px}h1{font-family:"Playfair Display",Georgia,serif;line-height:1.15;font-size:clamp(1.9rem,6vw,3.4rem);margin:.4em 0}h2,legend{font-family:"Playfair Display",Georgia,serif;color:#225f5b;font-size:1.55rem}.brand{display:flex;align-items:center;gap:.7rem;font-size:.74rem;letter-spacing:.18em;color:#715520;text-transform:uppercase}.brand img{width:46px;height:46px;border-radius:50%;object-fit:cover}button{font:inherit;font-weight:bold;border:0;border-radius:24px;padding:13px 23px;background:#164942;color:white;cursor:pointer}button:disabled{opacity:.5;cursor:wait}label{display:block;margin:12px 0 6px;font-weight:600}input:not([type=checkbox]):not([type=radio]),textarea,select{font:inherit;width:100%;padding:11px;border:1px solid #779994;border-radius:9px;color:#174d4b;background:white}textarea{resize:vertical;min-height:60px}fieldset{border:1px solid #b7ccbf;padding:16px;margin:18px 0;border-radius:14px;min-width:0}.price{font-size:2rem;color:#7d6321;font-weight:bold}.hint{font-size:.9rem;color:#476661}a{color:#185d59}a:focus,button:focus,input:focus,textarea:focus,select:focus{outline:3px solid #be9233;outline-offset:3px}#status{padding:9px;font-weight:600;white-space:pre-wrap}pre{white-space:pre-wrap;overflow-wrap:anywhere}li{margin-bottom:9px}footer{font-size:.85rem;margin-top:2rem}
`;
function page(res,title,body,script='') {
  const nonce=crypto.randomBytes(18).toString('base64');
  calendarHeaders(res);
  res.set('Content-Security-Policy',`default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}' 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`);
  res.type('html').send(`<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer"><title>${title}</title><link rel="stylesheet" href="/rauhnachtskalender/assets/fonts/fonts.css"><style nonce="${nonce}">${styles}</style></head><body><main><div class="brand"><img src="/rauhnachtskalender/assets/Logo-tuerkis.jpeg" alt="" width="46" height="46">Spirit Healing</div>${body}<footer>Von Herzen · Selcan &amp; Sabine<br><a href="/datenschutz">Datenschutz</a> · <a href="/impressum">Impressum</a> · <a href="/rauhnachtskalender/widerruf">Vertrag widerrufen</a></footer></main>${script?`<script nonce="${nonce}">${script}</script>`:''}</body></html>`);
}

const formMarkup=`<h1>Dein persönlicher Rauhnachtskalender 2027</h1><p>Halte deine dreizehn Rauhnachtszettel und deine Notizen zu den Meditationen bereit. Schreibe uns nur das auf, was in deinem Kalender Ausdruck finden darf. Beschreibe deine Bilder mit Worten; du musst keine Bilder hochladen. Wenn sich zu einem Monat kein Bild oder Gefühl gezeigt hat, darf das Feld frei bleiben. Bitte keine Angaben zu anderen identifizierbaren Personen oder zu Krankheiten, Diagnosen oder belastenden Ereignissen.</p>
<p id="status" role="status">Öffne diesen Fragebogen über den persönlichen Link aus deiner E-Mail.</p>
<form id="intake" hidden autocomplete="off">
<label for="email">E-Mail-Adresse, mit der du gebucht hast</label><input id="email" type="email" maxlength="254" required autocomplete="off">
<label for="format">Wie möchtest du deinen PDF-Kalender verwenden?</label><select id="format" required><option value="">Bitte auswählen</option><option value="print">Zum Selbstausdrucken</option><option value="digital">Zum digitalen Ausfüllen</option></select>
<label for="calendarName">Name oder gewünschte Aufschrift (freiwillig)</label><input id="calendarName" maxlength="80">
${months.map((month,i)=>`<fieldset><legend>${month}</legend><label for="wish-${i+1}">Wort oder Wunsch der Rauhnacht</label><input id="wish-${i+1}" maxlength="150"><label for="image-${i+1}">Bild, Symbol oder Szene, die du erlebt hast</label><textarea id="image-${i+1}" maxlength="700" rows="3"></textarea><label for="feeling-${i+1}">Das Gefühl oder die Qualität dazu</label><textarea id="feeling-${i+1}" maxlength="300" rows="2"></textarea></fieldset>`).join('')}
<label for="extraWish">Dein dreizehnter Wunsch als Jahresimpuls (freiwillig)</label><textarea id="extraWish" maxlength="300"></textarea>
<label for="design">Farben, Motive oder andere Gestaltungswünsche (freiwillig)</label><textarea id="design" maxlength="500"></textarea>
<p class="hint">Deine Angaben werden zur Erstellung deines Kalenders verarbeitet, nicht für Newsletter oder andere Werbung. Weitere Angaben zur Verarbeitung findest du in der Datenschutzerklärung.</p><label><input id="confirmation" type="checkbox" required> Ich habe die Hinweise gelesen und möchte, dass Spirit Healing die von mir bereitgestellten Angaben zur persönlichen Kalendergestaltung verwendet.</label>
<button id="submit" type="submit">Fragebogen einmalig absenden</button></form>`;
const formScript=String.raw`
const token=new URLSearchParams(location.hash.substring(1)).get('token');
history.replaceState(null,'',location.pathname);
const form=document.getElementById('intake'),status=document.getElementById('status'),button=document.getElementById('submit');
if(/^[A-Za-z0-9_-]{43}$/.test(token||'')){form.hidden=false;status.textContent='Dein Fragebogen. Du kannst dir für deine Antworten Zeit nehmen; der Link kann bis zur erfolgreichen Abgabe erneut geöffnet werden.';}
const value=id=>document.getElementById(id).value;
form.addEventListener('submit',async event=>{
 event.preventDefault();button.disabled=true;status.textContent='Deine Angaben werden gespeichert …';
 const payload={token,email:value('email'),format:value('format'),calendarName:value('calendarName'),extraWish:value('extraWish'),design:value('design'),confirmation:document.getElementById('confirmation').checked,months:Array.from({length:12},(_,i)=>({month:i+1,wish:value('wish-'+(i+1)),image:value('image-'+(i+1)),feeling:value('feeling-'+(i+1))}))};
 try{
   const res=await fetch('/api/rauhnachtskalender/fragebogen',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer'});
   const result=await res.json();
   if(res.ok&&result.ok){form.reset();form.hidden=true;status.textContent='Danke. Dein Fragebogen ist bei uns angekommen; wir können jetzt deinen Kalender gestalten.';return;}
   if(res.status===400){status.textContent='Bitte prüfe deine Angaben. Der Link muss gültig, noch unbenutzt und mit deiner Buchungs-E-Mail verbunden sein. Wenn du bereits abgeschickt hast oder Hilfe brauchst, antworte auf deine Buchungsmail.';button.disabled=false;return;}
   throw new Error();
 }catch{status.textContent='Das Ergebnis konnte nicht bestätigt werden. Bitte antworte bei Unklarheit auf deine Buchungsmail; wir prüfen zuerst, ob sie uns bereits erreicht hat.';button.disabled=false;}
});
window.addEventListener('pagehide',()=>{form.reset();});
`;

const adminMarkup=`<h1>Rauhnachtskalender · Aufträge</h1><p><a href="/admin/rauhnachtskalender/widerrufe">Widerrufe prüfen</a></p><p>Geschützte Auftragsansicht. Öffne die Angaben erst zur Gestaltung eines bezahlten Kalenders. Keine Antworten per E-Mail weitergeben.</p><button id="refresh">Aktualisieren</button><p id="status" role="status"></p><ul id="orders"></ul><section id="detail" hidden><h2>Auftrag</h2><pre id="order"></pre><button id="delivered">Bereits ausgeliefert markieren</button> <button id="reissue">Neuen Formularlink einreihen</button></section>`;
const adminScript=String.raw`
const q=id=>document.getElementById(id),status=q('status');let current=null;
const api=async(path,body)=>{const res=await fetch(path,{...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{}),credentials:'same-origin',cache:'no-store',referrerPolicy:'no-referrer'});const result=await res.json();if(!res.ok||!result.ok)throw new Error();return result;};
const path='/api/admin/rauhnachtskalender';
async function load(){q('detail').hidden=true;q('order').textContent='';current=null;q('orders').replaceChildren();status.textContent='Wird geladen …';try{const {orders}=await api(path);for(const order of orders){const li=document.createElement('li'),button=document.createElement('button');button.textContent='Ansehen';button.addEventListener('click',()=>detail(order.id));li.append(document.createTextNode(order.id+' · '+order.state+' · '+(order.submitted_at?'Fragebogen eingegangen':'Fragebogen offen')+' · Mail: '+order.mail_status+' · Vertragsbestätigung: '+(order.contract_sent_at?'versendet':'offen')+' '+(order.delivered_at?' · ausgeliefert ':' ')),button);q('orders').append(li)}status.textContent=orders.length+' Aufträge';}catch{status.textContent='Auftragsliste derzeit nicht verfügbar. Bitte im Admin-Bereich anmelden.';}}
async function detail(id){try{const {order}=await api(path+'/'+encodeURIComponent(id));current=id;q('detail').hidden=false;q('order').textContent=JSON.stringify(order,null,2);q('delivered').disabled=order.state!=='paid'||!order.submitted_at||Boolean(order.delivered_at);q('reissue').disabled=order.state!=='paid'||Boolean(order.submitted_at);}catch{status.textContent='Auftrag konnte nicht geöffnet werden.';}}
q('refresh').addEventListener('click',load);
q('delivered').addEventListener('click',async()=>{if(!current||!confirm('Den Auftrag nur dann markieren, wenn der Kalender bereits persönlich verifiziert an die Käuferin oder den Käufer ausgeliefert wurde. Fortfahren?'))return;try{await api(path+'/'+current+'/delivered',{confirm:true});await load();}catch{status.textContent='Der Auftrag kann momentan nicht geändert werden.';}});
q('reissue').addEventListener('click',async()=>{if(!current||!confirm('Wurde der ursprüngliche Versand geprüft und die Käuferadresse verifiziert? Ein neuer Link macht den alten ungültig. Fortfahren?'))return;try{await api(path+'/'+current+'/reissue',{confirm:true});await load();}catch{status.textContent='Link kann nicht erneut ausgestellt werden.';}});
void load();
`;

export function registerCalendarPages(app,{config,ready,getAdminMember}) {
  const active=async(_req,res,next)=>{
    calendarHeaders(res);
    if(!config.enabled||!await ready())return res.status(404).type('text').send('Seite nicht verfügbar');
    next();
  };
  // Preserve the already-live information page and shared public assets when checkout is unavailable.
  app.get('/rauhnachtskalender',async(_req,res,next)=>{
    if(!config.enabled || !await ready()) return next('route');
    try{return landingPage(res,config);}catch{return next('route');}
  });
  app.get('/rauhnachtskalender/danke',active,(_req,res)=>page(res,'Dein Kalender · Spirit Healing',`<h1>Danke.</h1><p>Sobald Stripe uns deinen Zahlungseingang bestätigt hat, senden wir dir die Vertragsbestätigung und den persönlichen Link zu deinem Fragebogen per E-Mail. Falls die Zahlung noch verarbeitet wird, kann das etwas dauern.</p><p>Diese Seite selbst bestätigt noch keine erfolgreiche Zahlung.</p>`));
  app.get('/rauhnachtskalender/fragebogen',active,(_req,res)=>page(res,'Dein Kalender-Fragebogen · Spirit Healing',formMarkup,formScript));
  app.get('/admin/rauhnachtskalender',active,async(req,res)=>{
    if(await getAdminMember(req,res)) return page(res,'Rauhnachtskalender · Aufträge',adminMarkup,adminScript);
  });
}
