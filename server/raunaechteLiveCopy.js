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

function escape(value) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

// Use the welcome's Zoom validator, even if registration has closed by the last evening.
export function liveRoom(value) {
  return raunaechteFreeWelcomeConfig({ RAUNAECHTE_FREE_SIGNUP_ENABLED: 'true', RAUNAECHTE_ZOOM_URL: value })?.zoomUrl;
}

export function liveReminderCopy({ date, firstName, zoomUrl, preview = false, liveEvenings }) {
  const evening = liveEvenings.find(item => item.date === date);
  const room = liveRoom(zoomUrl);
  if (!evening || !room) throw new Error('raunaechte_live_missing');
  const name = typeof firstName === 'string' ? firstName.trim() : '';
  const greeting = /^[\p{L}\p{M}][\p{L}\p{M} .’'\-]{0,59}$/u.test(name) ? 'Hallo ' + name + ',' : 'Hallo,';
  const { subject, welcome, focus, preparation, note } = evening;
  const time = 'Wir beginnen um 19 Uhr deutscher Zeit.';
  const replay = 'Falls du heute nicht live dabei sein kannst, bekommst du im Anschluss die Aufzeichnung.';
  const sign = 'Von Herzen\nSabine und Selcan';
  const label = 'Zum Zoom-Raum';
  const p = s => '<p style="margin:0 0 16px">' + escape(s).replaceAll('\n', '<br>') + '</p>';
  return {
    subject: (preview ? '[TEST] ' : '') + subject,
    text: [greeting, welcome, focus, time, label + '\n' + room, preparation, note, replay, sign].join('\n\n'),
    html: '<!DOCTYPE html><html lang="de"><head><meta name="viewport" content="width=device-width, initial-scale=1"></head>'
      + '<body style="margin:0"><div style="max-width:560px;margin:auto;padding:24px 18px;color:#233f42;font:17px/1.55 Arial,sans-serif">'
      + p(greeting) + p(welcome)
      + '<p style="color:#12686b;font-size:20px;line-height:1.4">' + escape(focus) + '</p>'
      + '<strong>' + escape(time) + '</strong>'
      + '<p style="margin:16px 0 24px"><a href="' + escape(room)
      + '" style="display:inline-block;background:#12686b;color:white;text-decoration:none;padding:13px 26px;border-radius:6px;font-weight:bold">'
      + label + '</a></p>'
      + p(preparation) + p(note) + p(replay) + p(sign) + '</div></body></html>',
  };
}
