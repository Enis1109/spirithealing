import { raunaechteFreeWelcomeConfig } from './raunaechteWelcome.js';

export const liveDates = Object.freeze(['2026-12-23', '2026-12-30', '2027-01-06']);

// Participant copy stays in the server's private configuration. Require a complete
// set of plain-text templates and a one-to-one correspondence with the three dates.
export function parseLiveCopy(raw) {
  let entries;
  try { entries = JSON.parse(raw); } catch { throw new Error('raunaechte_copy_invalid'); }
  const fields = ['subject', 'welcome', 'focus', 'preparation', 'note'];
  if (!Array.isArray(entries) || entries.length !== liveDates.length
      || !liveDates.every(date => {
        const entry = entries.find(item => item?.date === date);
        return entry && fields.every(key => typeof entry[key] === 'string'
          && entry[key].trim() && entry[key].length <= (key === 'subject' ? 150 : 1500)
          && !/[\p{C}<>]/u.test(entry[key]));
      })) throw new Error('raunaechte_copy_invalid');
  return entries;
}

// Use the welcome's Zoom validator, even if registration has closed by the last evening.
export function liveRoom(value) {
  return raunaechteFreeWelcomeConfig({ RAUNAECHTE_FREE_SIGNUP_ENABLED: 'true', RAUNAECHTE_ZOOM_URL: value })?.zoomUrl;
}

export function liveReminderCopy({ date, firstName, zoomUrl, preview = false, liveEvenings }) {
  const evening = liveEvenings.find(item => item.date === date);
  const room = liveRoom(zoomUrl);
  if (!evening || !room) throw new Error('raunaechte_live_missing');
  const o = { ...evening, n: liveDates.indexOf(date) + 1,
    lead: 'Wir freuen uns auf dich. Hier ist dein Zoom-Link für heute Abend.',
    subject: (preview ? '[TEST] ' : '') + evening.subject };
  return renderReminder(o,firstName,room);
}

function renderReminder(o, firstName, room){
 const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
 const sn=typeof firstName==='string'?firstName.trim():'',personal=/^[\p{L}\p{M}][\p{L}\p{M} .’'\-]{0,59}$/u.test(sn)?`Hallo ${sn},`:'Hallo,';
 const social=[['Instagram','https://www.instagram.com/spirit4healing/'],['Facebook','https://www.facebook.com/profile.php?id=61588723230682'],['YouTube','https://www.youtube.com/@spirit4healing'],['TikTok','https://www.tiktok.com/@spirit4healing']];
 const text=[],out=[],n=o.n;
 const block=(s,type='p')=>{if(!s)return;text.push(s);let style=type==='q'?'font:italic 22px/1.38 Georgia,serif;color:#075d5e;border-left:2px solid #d6ad64;padding:0 0 0 16px':type==='h'?'font:bold 18px/1.4 Arial,sans-serif;color:#085e60':type==='bye'?'font:italic 20px/1.38 Georgia,serif;color:#085e60':'font:16px/1.56 Arial,sans-serif;color:#182e30';out.push(`<p style="margin:${type==='h'?'24':'0'}px 0 ${type==='h'?7:16}px;${style}">${esc(s).replaceAll('\n','<br>')}</p>`)};
 const link=(title,url,alt=false)=>{if(!/^https:\/\/[^ \r\n]+$/i.test(url))throw Error('private link missing');text.push(title+(url?'\n'+url:''));out.push(`<div style="margin:0 0 ${alt?19:14}px"><a ${url?'href="'+esc(url)+'"':''} style="display:inline-block;font:bold 16px/1.35 Arial,sans-serif;${alt?'text-decoration:underline;color:#076260;padding:3px 0':'color:#055556;background:#ffffff;border:1.5px solid #08716e;border-radius:6px;text-decoration:none;padding:14px 22px'}">${esc(title)}</a></div>`)};
 const label='Rauhnächte 2026/27  ·  Live '+n;
 const heading=['','Wir beginnen um 19 Uhr','Bis gleich zum Zwischenabend','Dein dreizehnter Wunsch'][n];
 block(personal);block(o.welcome);block(o.focus,'q');block('Wir beginnen um 19 Uhr deutscher Zeit.');link('Zum Zoom-Raum',room);block(o.preparation);block(o.note);block('Falls du heute nicht live dabei sein kannst, bekommst du im Anschluss die Aufzeichnung.');
 block('Von Herzen\nSabine und Selcan','bye');text.push('Spirit Healing · https://spirit-healing.tr',social.map(([name,url])=>name+' · '+url).join('\n'));
 const html=`<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(o.subject)}</title><style>:root{color-scheme:light only;supported-color-schemes:light}body,table,td,.paper{background-color:#ffffff!important}body{margin:0!important}p{color:#172f31}h1{color:#064e50}@media(prefers-color-scheme:dark){body,table,td,.paper{background:#ffffff!important;color:#172f31!important}p,div,h1,a{color:#113f41!important;-webkit-text-fill-color:#113f41!important}}[data-ogsb] .paper,[data-ogsb] td,[data-ogsb] table{background-color:#ffffff!important}[data-ogsc] p,[data-ogsc] a,[data-ogsc] h1,[data-ogsc] div{color:#113f41!important}@media only screen and (max-width:520px){.inset{padding:23px 19px 10px!important}.head{font-size:25px!important}.fo{padding:17px 10px!important}}</style></head><body class="paper" bgcolor="#ffffff" style="margin:0;padding:0;background:#ffffff"><div style="display:none;font-size:1px;color:transparent;max-height:0;overflow:hidden;mso-hide:all">${esc(o.lead)}</div><table bgcolor="#ffffff" role="presentation" cellpadding="0" cellspacing="0" width="100%" style="width:100%;background:#ffffff"><tr><td bgcolor="#ffffff" align="center"><table bgcolor="#ffffff" role="presentation" cellspacing="0" cellpadding="0" width="620" style="width:100%;max-width:620px;background:#ffffff;text-align:left;border-collapse:collapse"><tr><td bgcolor="#ffffff" class="inset paper" style="background:#ffffff;padding:30px 39px 12px;border-top:2px solid #c5a265"><div style="font:bold 12px/1.5 Arial,sans-serif;letter-spacing:1.3px;text-transform:uppercase;color:#735325">${esc(label)}</div><h1 class="head" style="margin:8px 0 22px;font:normal 30px/1.18 Georgia,serif;color:#075b59">${esc(heading)}</h1>${out.join('')}</td></tr><tr><td bgcolor="#ffffff" class="fo paper" align="center" style="text-align:center;background:#ffffff;border-top:1px solid #d2b77a;padding:20px 12px"><a href="https://spirit-healing.tr" style="font:20px/1.4 Georgia,serif;color:#075b59;text-decoration:none">Spirit Healing</a><br>${social.map(([name,url])=>`<a href="${url}" style="display:inline-block;font:14px/1.45 Arial,sans-serif;color:#065452;padding:7px 7px;text-decoration:underline">${name}</a>`).join('')}</td></tr></table></td></tr></table></body></html>`;
 return {subject:o.subject,html,text:text.join('\n\n')};
}
