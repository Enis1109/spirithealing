import crypto from 'node:crypto';
import Stripe from 'stripe';
import express from 'express';

export const CALENDAR_PRICE_CENTS = 2990;
export const CALENDAR_KIND = 'rauhnachtskalender_2027';
export const CALENDAR_VERSION = 'rauhnachtskalender-2027-v1';
export const CALENDAR_KUR_NOTICE = 'Steuerbefreiung für Kleinunternehmer gemäß § 19 UStG.';
export const CALENDAR_DIGITAL_CONSENT='Ich stimme der Erstellung und Bereitstellung vor Ablauf der Widerrufsfrist zu und bestätige, dass mein Widerrufsrecht mit Bereitstellung des PDFs erlischt.';
const CHECKOUT_PRICE_TEXT='29,90 € Gesamtpreis, einmalig. Personalisierter PDF-Kalender; kein Versand in Papierform.';
export const CALENDAR_DELIVERY='Innerhalb von 5 Werktagen nach Eingang des ausgefüllten Fragebogens als PDF per E-Mail.';
const idPattern = /^[a-f0-9]{32}$/;
const sessionPattern = /^cs_(?:test|live)_[A-Za-z0-9_]+$/;
const piPattern = /^pi_[A-Za-z0-9_]+$/;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;

export class CalendarInputError extends Error {}
const normalizeEmail = input => typeof input === 'string' && input.length <= 254 &&
  emailPattern.test(input.trim()) ? input.trim().toLowerCase() : null;
const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const secretBuffer = value => {
  if (typeof value !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(value)) return null;
  const buffer = Buffer.from(value, 'base64');
  return buffer.length === 32 && buffer.toString('base64') === value ? buffer : null;
};

// Off by default; incomplete or ambiguous configuration never enables selling.
export function calendarConfig(env) {
  if (env.RAUHNACHTSKALENDER_ENABLED !== 'true') return { enabled:false };
  const mode = env.RAUHNACHTSKALENDER_STRIPE_MODE;
  const taxMode = env.RAUHNACHTSKALENDER_TAX_MODE;
  const stripeKey = env.RAUHNACHTSKALENDER_STRIPE_KEY || '';
  const webhookSecret = env.RAUHNACHTSKALENDER_WEBHOOK_SECRET || '';
  const tokenKey = secretBuffer(env.RAUHNACHTSKALENDER_TOKEN_KEY);
  const dataKey = secretBuffer(env.RAUHNACHTSKALENDER_DATA_KEY);
  const priceId = env.RAUHNACHTSKALENDER_PRICE_ID || '';
  const expectedAccountId = env.RAUHNACHTSKALENDER_EXPECTED_STRIPE_ACCOUNT_ID || '';
  const deliveryText = CALENDAR_DELIVERY;
  const orderTerms = String(env.RAUHNACHTSKALENDER_ORDER_TERMS || '').trim();
  const checkoutSummary = String(env.RAUHNACHTSKALENDER_CHECKOUT_SUMMARY || '').trim();
  const invoiceMode = env.RAUHNACHTSKALENDER_STRIPE_INVOICES_CONFIRMED === 'true';
  // Explicitly require German small-business eligibility, plus verified contract-confirmation process.
  // No automatic tax or account-wide changes: the user chose Kleinunternehmer.
  if (mode==='live' && (env.RAUHNACHTSKALENDER_PUBLIC_RELEASE_CONFIRMED!=='true' ||
      env.RAUHNACHTSKALENDER_KUR_ELIGIBILITY_CONFIRMED!=='true' ||
      env.RAUHNACHTSKALENDER_SELLER_ACCOUNT_MATCH_CONFIRMED!=='true' || !/^acct_[A-Za-z0-9]+$/.test(expectedAccountId) ||
      env.RAUHNACHTSKALENDER_WITHDRAWAL_ENABLED!=='true' ||
      env.RAUHNACHTSKALENDER_CONTRACT_PROCESS_CONFIRMED!=='true' ||
      taxMode!=='manual' || deliveryText.length<10 || deliveryText.length>500 ||
      orderTerms.length<80 || orderTerms.length>12000 ||
      checkoutSummary.length<20 || [CHECKOUT_PRICE_TEXT,CALENDAR_KUR_NOTICE,deliveryText,checkoutSummary].join(' ').length>1200)) return {enabled:false,invalid:true};
  let origin;
  try {
    const url = new URL(env.RAUHNACHTSKALENDER_BASE_URL || env.PUBLIC_BASE_URL || 'https://spirit-healing.tr');
    const local = mode === 'test' && ['localhost','127.0.0.1'].includes(url.hostname);
    if ((!local && url.protocol !== 'https:') || url.username || url.password || url.pathname !== '/' || url.search || url.hash ||
        (mode === 'live' && !['spirit-healing.tr','www.spirit-healing.tr'].includes(url.hostname)) ||
        (mode === 'test' && ['spirit-healing.tr','www.spirit-healing.tr'].includes(url.hostname))) return {enabled:false,invalid:true};
    origin = url.origin;
  } catch { return {enabled:false,invalid:true}; }
  if (!['test','live'].includes(mode) || taxMode!=='manual' ||
      env.RAUHNACHTSKALENDER_END_PRICE_CONFIRMED !== 'true' ||
      !new RegExp('^(?:rk|sk)_' + mode + '_[A-Za-z0-9_]+$').test(stripeKey) ||
      !/^whsec_[A-Za-z0-9_]+$/.test(webhookSecret) || !/^price_[A-Za-z0-9]+$/.test(priceId) ||
      !tokenKey || !dataKey || tokenKey.equals(dataKey)) return {enabled:false,invalid:true};
  // Set the live approvals only after actual eligibility, delivery, and contract review.
  return { enabled:true, expectedLive:mode === 'live', taxMode, stripeKey, webhookSecret, tokenKey, dataKey, origin, priceId, expectedAccountId, deliveryText, orderTerms, checkoutSummary, invoiceMode };
}
export const stripeForCalendar = config => new Stripe(config.stripeKey, {
  apiVersion:'2026-12-16.endive', maxNetworkRetries:1, timeout:12000
});
// Only read the account owned by the configured restricted API key; no account mutation.
export async function verifyCalendarSellerAccount(config,stripe) {
  if(!config.expectedLive)return true;
  if(!/^acct_[A-Za-z0-9]+$/.test(config.expectedAccountId||''))return false;
  try {
    const own=await stripe.accounts.retrieve(null);
    return own?.id===config.expectedAccountId && own.charges_enabled===true;
  }catch{return false;}
}
export const tokenFor = (config,id,nonce) => crypto.createHmac('sha256',config.tokenKey)
  .update('calendar-intake-v1\0'+id+'\0'+nonce).digest('base64url');
export const emailIdentity = (config,email) => crypto.createHmac('sha256',config.tokenKey)
  .update('calendar-payer-v1\0'+email).digest('hex');

const aad = (id, field) => Buffer.from('calendar-v1\0' + id + '\0' + field);
export function seal(config,id,field,value) {
  const iv=crypto.randomBytes(12);
  const cipher=crypto.createCipheriv('aes-256-gcm',config.dataKey,iv);
  cipher.setAAD(aad(id,field));
  const encrypted=Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()]);
  return Buffer.concat([iv,cipher.getAuthTag(),encrypted]).toString('base64');
}
export function unseal(config,id,field,value) {
  const buffer=Buffer.from(value,'base64');
  if(buffer.length<29) throw new Error('calendar_data_invalid');
  const decipher=crypto.createDecipheriv('aes-256-gcm',config.dataKey,buffer.subarray(0,12));
  decipher.setAAD(aad(id,field));
  decipher.setAuthTag(buffer.subarray(12,28));
  return JSON.parse(Buffer.concat([decipher.update(buffer.subarray(28)),decipher.final()]).toString('utf8'));
}

const limited = (input,max) => {
  if (typeof input !== 'string' || input.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(input))
    throw new CalendarInputError();
  return input.trim();
};
export function normalizeIntake(body) {
  if (!body || !tokenPattern.test(body.token || '') || !normalizeEmail(body.email) ||
      !['print','digital'].includes(body.format) || body.confirmation !== true ||
      !Array.isArray(body.months) || body.months.length!==12) throw new CalendarInputError();
  const months = body.months.map((m,index)=>{
    if(!m || m.month !== index+1) throw new CalendarInputError();
    return {month:index+1,wish:limited(m.wish,150),image:limited(m.image,700),feeling:limited(m.feeling,300)};
  });
  const answers = {format:body.format,months,extraWish:limited(body.extraWish ?? '',300),design:limited(body.design ?? '',500),
    calendarName:limited(body.calendarName ?? '',80)};
  return {tokenHash:digest(body.token),email:normalizeEmail(body.email),answers};
}

// Snapshot exactly the terms/summary shown at checkout. A version is derived, not user-entered.
export function makeCalendarContractSnapshot(config) {
  const orderTerms=config.orderTerms || (config.expectedLive?'':'Synthetischer Testvertrag. Kein echter Verkauf, keine echten Daten.');
  const checkoutSummary=config.checkoutSummary || (config.expectedLive?'':'Synthetischer Checkout-Test.');
  if (!orderTerms || !checkoutSummary || config.deliveryText!==CALENDAR_DELIVERY) throw new Error('calendar_contract_not_configured');
  const body={product:'Spirit Healing Rauhnachtskalender 2027',price:CHECKOUT_PRICE_TEXT,
    taxNotice:CALENDAR_KUR_NOTICE,delivery:CALENDAR_DELIVERY,summary:checkoutSummary,terms:orderTerms,digitalConsentText:CALENDAR_DIGITAL_CONSENT,withdrawalUrl:new URL('/rauhnachtskalender/widerruf',config.origin).href};
  return {...body,version:digest(JSON.stringify(body))};
}
export function calendarContractText(snapshot,id,paymentVerifiedAt) {
  if (!idPattern.test(id) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(paymentVerifiedAt||'')) throw new Error('calendar_contract_invalid');
  const {version,digitalConsent,...body}=snapshot||{};
  if (version!==digest(JSON.stringify(body)) || typeof body.terms!=='string' || !body.terms ||
      body.product!=='Spirit Healing Rauhnachtskalender 2027' || body.price!==CHECKOUT_PRICE_TEXT ||
      body.taxNotice!==CALENDAR_KUR_NOTICE || body.delivery!==CALENDAR_DELIVERY || typeof body.summary!=='string' || typeof body.withdrawalUrl!=='string') throw new Error('calendar_contract_invalid');
  // Existing pre-change orders must not acquire fabricated consent.
  // New versions hash the exact displayed wording and require explicit proof.
  const requiresConsent=Object.hasOwn(body,'digitalConsentText');
  if (requiresConsent ? (typeof body.digitalConsentText!=='string' || !body.digitalConsentText ||
      digitalConsent?.accepted!==true || digitalConsent?.contractVersion!==version ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(digitalConsent?.acceptedAt||'') ||
      !Number.isFinite(Date.parse(digitalConsent.acceptedAt)) || digitalConsent.acceptedAt>paymentVerifiedAt)
      : digitalConsent!==undefined) throw new Error('calendar_digital_consent_invalid');
  return [
    'Vertragsbestätigung – '+body.product,
    'Bestellreferenz: '+id,
    'Zahlungseingang bestätigt: '+paymentVerifiedAt,
    'Gesamtpreis und Leistung: '+body.price,
    body.taxNotice,
    'Lieferung: '+body.delivery,
    'Zahlung: bereits über Stripe bestätigt.',
    'Information unmittelbar vor Zahlung: '+body.summary,
    ...(requiresConsent?['','Deine ausdrückliche Zustimmung und Kenntnisbestätigung:',
      body.digitalConsentText,'Bestätigt: '+digitalConsent.acceptedAt,'Vertragsversion: '+digitalConsent.contractVersion]:[]),
    '',
    'Vertragsbedingungen und Pflichtinformationen:',
    body.terms,
    'Vertrag online widerrufen: '+body.withdrawalUrl,
    '',
    'Vertragsversion: '+version,
    'Diese Vertragsbestätigung ist keine zusätzliche Zahlungsaufforderung.'
  ].join('\n');
}

export function validPrice(price,config) {
  return price?.id===config.priceId && price.active===true && price.type==='one_time' &&
    !price.recurring && price.currency==='eur' && price.unit_amount===CALENDAR_PRICE_CENTS &&
    price.tax_behavior==='inclusive' && price.livemode===config.expectedLive;
}
export function paidDetails(session,config,id) {
  const intent=session?.payment_intent;
  const charge=intent?.latest_charge;
  const line=session?.line_items?.data;
  const email=normalizeEmail(session?.customer_details?.email);
  if (session?.object!=='checkout.session' || !sessionPattern.test(session?.id || '') || session.livemode!==config.expectedLive ||
      session.mode!=='payment' || session.status!=='complete' || session.payment_status!=='paid' ||
      session.metadata?.kind!==CALENDAR_KIND || session.metadata?.order_id!==id ||
      session.client_reference_id!==id || session.amount_total!==CALENDAR_PRICE_CENTS || session.currency!=='eur' ||
      session.automatic_tax?.enabled!==false || session.total_details?.amount_tax!==0 ||
      session.line_items?.has_more!==false || line?.length!==1 || line[0].quantity!==1 ||
      line[0].price?.id!==config.priceId || line[0].price?.unit_amount!==CALENDAR_PRICE_CENTS ||
      !piPattern.test(intent?.id || '') || intent.livemode!==config.expectedLive ||
      intent.status!=='succeeded' || intent.currency!=='eur' || intent.amount_received!==CALENDAR_PRICE_CENTS ||
      !charge || typeof charge!=='object' || charge.paid!==true || charge.amount_refunded!==0 ||
      charge.refunded!==false || charge.disputed!==false || !email) return null;
  return {id,sessionId:session.id,paymentIntent:intent.id,email};
}

const schema = `CREATE TABLE IF NOT EXISTS rauhnachtskalender_orders (
  id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  price_id VARCHAR(255) CHARACTER SET ascii NOT NULL,
  contract_snapshot_cipher MEDIUMTEXT NOT NULL,
  contract_version CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  payment_verified_at VARCHAR(32) CHARACTER SET ascii NULL,
  contract_sent_at DATETIME(3) NULL,
  stripe_session_id VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NULL UNIQUE,
  stripe_payment_intent VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NULL UNIQUE,
  state VARCHAR(24) NOT NULL DEFAULT 'pending',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  paid_at DATETIME(3) NULL,
  payer_email_cipher TEXT NULL,
  payer_identity CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  intake_nonce CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  intake_token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL UNIQUE,
  intake_expires_at DATETIME(3) NULL,
  mail_status VARCHAR(24) NOT NULL DEFAULT 'not_ready',
  mail_attempted_at DATETIME(3) NULL,
  mail_sent_at DATETIME(3) NULL,
  answers_cipher MEDIUMTEXT NULL,
  questionnaire_version VARCHAR(64) NULL,
  submitted_at DATETIME(3) NULL,
  delivered_at DATETIME(3) NULL,
  INDEX calendar_mail_idx (mail_status,state,created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;
export async function initializeCalendarOrders(db) {
  await db.execute(schema);
  // Never silently start using an older experimental schema lacking required immutable contract fields.
  await db.execute('SELECT contract_snapshot_cipher,contract_version,payment_verified_at,contract_sent_at FROM rauhnachtskalender_orders LIMIT 0');
}

export function createCalendarStore(db) {
  const one = async(sql,params) => (await db.execute(sql,params))[0][0] || null;
  const changed = async(sql,params) => Number((await db.execute(sql,params))[0].affectedRows)===1;
  return {
    async create(id,priceId,snapshotCipher,contractVersion) { await db.execute('INSERT INTO rauhnachtskalender_orders (id,price_id,contract_snapshot_cipher,contract_version) VALUES (?,?,?,?)',[id,priceId,snapshotCipher,contractVersion]); },
    async bind(id,sessionId) { return changed('UPDATE rauhnachtskalender_orders SET stripe_session_id=? WHERE id=? AND state=\'pending\' AND stripe_session_id IS NULL',[sessionId,id]); },
    find: id=>one('SELECT * FROM rauhnachtskalender_orders WHERE id=?',[id]),
    byToken: hash=>one("SELECT * FROM rauhnachtskalender_orders WHERE intake_token_hash=? AND state='paid' AND mail_status='sent' AND contract_sent_at IS NOT NULL AND submitted_at IS NULL AND intake_expires_at>UTC_TIMESTAMP(3)",[hash]),
    async paid(id,p) {
      return changed(`UPDATE rauhnachtskalender_orders SET stripe_session_id=?,stripe_payment_intent=?,state='paid',paid_at=UTC_TIMESTAMP(3),payment_verified_at=?,
        payer_email_cipher=?,payer_identity=?,intake_nonce=?,intake_token_hash=?,intake_expires_at=DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 30 DAY),mail_status='pending'
        WHERE id=? AND state='pending' AND price_id=? AND stripe_session_id=?`,
        [p.sessionId,p.paymentIntent,p.paymentVerifiedAt,p.emailCipher,p.emailIdentity,p.nonce,p.hash,id,p.priceId,p.sessionId]);
    },
    async hold(id,sessionId) {
      await db.execute("UPDATE rauhnachtskalender_orders SET state='review',intake_token_hash=NULL,intake_nonce=NULL,mail_status=IF(mail_status='pending','needs_review',mail_status) WHERE id=? AND stripe_session_id=? AND state IN ('pending','paid')",[id,sessionId]);
    },
    async revoke(pi) {
      await db.execute("UPDATE rauhnachtskalender_orders SET state='review',intake_token_hash=NULL,intake_nonce=NULL,mail_status=IF(mail_status='pending','needs_review',mail_status) WHERE stripe_payment_intent=? AND state='paid'",[pi]);
    },
    async pendingMail() {
      const [rows]=await db.execute("SELECT id FROM rauhnachtskalender_orders WHERE state='paid' AND mail_status='pending' ORDER BY paid_at LIMIT 20");
      return rows;
    },
    claimMail:id=>changed("UPDATE rauhnachtskalender_orders SET mail_status='sending',mail_attempted_at=UTC_TIMESTAMP(3) WHERE id=? AND state='paid' AND mail_status='pending' AND intake_expires_at>UTC_TIMESTAMP(3)",[id]),
    async finishMail(id,status) {
      await db.execute("UPDATE rauhnachtskalender_orders SET mail_status=?,mail_sent_at=IF(?='sent',UTC_TIMESTAMP(3),mail_sent_at),contract_sent_at=IF(?='sent',COALESCE(contract_sent_at,UTC_TIMESTAMP(3)),contract_sent_at) WHERE id=? AND mail_status='sending'",[status,status,status,id]);
    },
    submit:(id,p)=>changed(`UPDATE rauhnachtskalender_orders SET answers_cipher=?,questionnaire_version=?,submitted_at=UTC_TIMESTAMP(3),intake_token_hash=NULL,intake_nonce=NULL
      WHERE id=? AND intake_token_hash=? AND payer_identity=? AND state='paid' AND mail_status='sent' AND contract_sent_at IS NOT NULL AND submitted_at IS NULL AND intake_expires_at>UTC_TIMESTAMP(3)`,
      [p.answersCipher,CALENDAR_VERSION,id,p.tokenHash,p.emailIdentity]),
    async list() {
      const [rows]=await db.execute('SELECT id,state,created_at,paid_at,submitted_at,delivered_at,mail_status,contract_sent_at,contract_version,intake_expires_at FROM rauhnachtskalender_orders ORDER BY created_at DESC LIMIT 250');
      return rows;
    },
    async delivered(id) {return changed("UPDATE rauhnachtskalender_orders SET delivered_at=UTC_TIMESTAMP(3) WHERE id=? AND state='paid' AND submitted_at IS NOT NULL AND delivered_at IS NULL",[id]);},
    async reissue(id,nonce,hash) {
      return changed("UPDATE rauhnachtskalender_orders SET intake_nonce=?,intake_token_hash=?,intake_expires_at=DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 30 DAY),mail_status='pending',mail_sent_at=NULL WHERE id=? AND state='paid' AND submitted_at IS NULL AND (mail_status IN ('sent','needs_review') OR (mail_status='sending' AND mail_attempted_at<DATE_SUB(UTC_TIMESTAMP(3),INTERVAL 15 MINUTE)) OR (mail_status='pending' AND intake_expires_at<=UTC_TIMESTAMP(3)))",[nonce,hash,id]);
    },
  };
}
const random = bytes => crypto.randomBytes(bytes).toString('hex');
const makeLink = (config,id,nonce)=>new URL('/rauhnachtskalender/fragebogen#token='+tokenFor(config,id,nonce),config.origin).href;
const stripeId = obj=>typeof obj==='string'?obj:obj?.id;
export function createCalendarService({store, stripe, config, sendIntake}) {
  const fetchSession=id=>stripe.checkout.sessions.retrieve(id,{expand:['line_items.data.price','payment_intent.latest_charge']});
  const verify=async row=>{
    const session=await fetchSession(row.stripe_session_id);
    const detail = paidDetails(session,config,row.id);
    return detail && session.metadata?.contract_version===row.contract_version && row.stripe_session_id===detail.sessionId &&
      (!row.stripe_payment_intent || row.stripe_payment_intent===detail.paymentIntent) &&
      (!row.payer_identity || row.payer_identity===emailIdentity(config,detail.email)) ? detail : null;
  };
  return {
    async checkout(input) {
      const snapshot=makeCalendarContractSnapshot(config);
      if(input?.contractVersion!==snapshot.version) throw new Error('calendar_contract_changed');
      if(input?.digitalConsent!==true) throw new Error('calendar_digital_consent_required');
      // Wording and timestamp are exclusively determined by the server.
      const confirmed={...snapshot,digitalConsent:{accepted:true,contractVersion:snapshot.version,acceptedAt:new Date().toISOString()}};
      if(!await verifyCalendarSellerAccount(config,stripe))throw new Error('calendar_seller_account_mismatch');
      if(!validPrice(await stripe.prices.retrieve(config.priceId),config)) throw new Error('calendar_price_invalid');
      const id = random(16);
      await store.create(id,config.priceId,seal(config,id,'contract',confirmed),snapshot.version);
      const session=await stripe.checkout.sessions.create({
        mode:'payment',line_items:[{price:config.priceId,quantity:1}],
        client_reference_id:id,metadata:{kind:CALENDAR_KIND,order_id:id,contract_version:snapshot.version},
        payment_intent_data:{metadata:{kind:CALENDAR_KIND,order_id:id,contract_version:snapshot.version}},
        allow_promotion_codes:false,adaptive_pricing:{enabled:false},
        automatic_tax:{enabled:false},
        // Optional paid Stripe post-payment invoice feature: off until explicitly approved.
        // Do not add tax_rates/default_tax_rates or alter account-level tax/receipt settings.
        invoice_creation:config.invoiceMode?{enabled:true,invoice_data:{footer:CALENDAR_KUR_NOTICE}}:{enabled:false},
        custom_text:{submit:{message:[
          snapshot.price, snapshot.taxNotice, snapshot.delivery, snapshot.summary
        ].filter(Boolean).join(' ')}},
        locale:'de',
        integration_identifier:'rauhnachtskalender_2027_nzghkmbq',
        success_url:new URL('/rauhnachtskalender/danke',config.origin).href,
        cancel_url:new URL('/rauhnachtskalender',config.origin).href,
      },{idempotencyKey:'calendar-'+id});
      const url=new URL(session.url);
      if(url.protocol!=='https:' || url.hostname!=='checkout.stripe.com' ||
        !sessionPattern.test(session.id || '') || session.livemode!==config.expectedLive ||
        !await store.bind(id,session.id)) throw new Error('calendar_checkout_invalid');
      return {url:url.href};
    },
    async event(event) {
      if(event?.livemode!==config.expectedLive) return 'ignored';
      const object=event.data?.object;
      if(['charge.refunded','charge.dispute.created'].includes(event.type)) {
        const pi=stripeId(object?.payment_intent);
        if(piPattern.test(pi || '')) await store.revoke(pi);
        return 'adjustment_checked';
      }
      if(!['checkout.session.completed','checkout.session.async_payment_succeeded','checkout.session.async_payment_failed'].includes(event.type) ||
        object?.object!=='checkout.session' || object.mode!=='payment' || object.metadata?.kind!==CALENDAR_KIND ||
        !idPattern.test(object.metadata?.order_id || '') || !sessionPattern.test(object.id || '')) return 'ignored';
      const id=object.metadata.order_id;
      const row=await store.find(id);
      if(!row || row.price_id!==config.priceId || row.stripe_session_id!==object.id) return 'ignored';
      if(row.state!=='pending') return 'already_processed';
      if(event.type==='checkout.session.async_payment_failed') {
        await store.hold(id,object.id);return 'review';
      }
      if(object.payment_status!=='paid') return 'pending_payment';
      const p=await verify(row);
      if(!p) {await store.hold(id,object.id);return 'review';}
      const paymentVerifiedAt=new Date().toISOString();
      try {
        const snapshot=unseal(config,id,'contract',row.contract_snapshot_cipher);
        if(snapshot.version!==row.contract_version) throw new Error('calendar_contract_version_mismatch');
        calendarContractText(snapshot,id,paymentVerifiedAt);
      } catch {await store.hold(id,object.id);return 'review';}
      const nonce=random(32);
      const inserted=await store.paid(id,{...p,paymentVerifiedAt,priceId:config.priceId,emailCipher:seal(config,id,'email',p.email),
        emailIdentity:emailIdentity(config,p.email),nonce,hash:digest(tokenFor(config,id,nonce))});
      return inserted?'paid':'already_processed';
    },
    async deliverOne(id) {
      if(!await store.claimMail(id)) return false;
      try {
        const row=await store.find(id);
        if(!row || row.state!=='paid' || !row.intake_nonce || !await verify(row)) {
          if(row?.stripe_session_id) await store.hold(id,row.stripe_session_id);
          await store.finishMail(id,'needs_review');return false;
        }
        const email=unseal(config,id,'email',row.payer_email_cipher);
        const messageId='<calendar-2027-'+id+'-'+row.intake_nonce.slice(0,12)+'@spirit-healing.tr>';
        const snapshot=unseal(config,id,'contract',row.contract_snapshot_cipher);
        if(snapshot.version!==row.contract_version) throw new Error('calendar_contract_version_mismatch');
        const contractText=calendarContractText(snapshot,id,row.payment_verified_at);
        await sendIntake({email,url:makeLink(config,id,row.intake_nonce),messageId,contractText});
        await store.finishMail(id,'sent');return true;
      } catch {
        // SMTP failure can be ambiguous. Don't auto-resend; admin checks Sent and verifies payer first.
        await store.finishMail(id,'needs_review');return false;
      }
    },
    async deliverPending() {
      for(const row of await store.pendingMail()) await this.deliverOne(row.id);
    },
    async submit(body) {
      const p=normalizeIntake(body);
      const row=await store.byToken(p.tokenHash);
      const identity=emailIdentity(config,p.email);
      if(!row || row.payer_identity!==identity || row.mail_status!=='sent' || !row.contract_sent_at) return false;
      if(!await verify(row)) {await store.hold(row.id,row.stripe_session_id);return false;}
      return store.submit(row.id,{tokenHash:p.tokenHash,emailIdentity:identity,answersCipher:seal(config,row.id,'answers',p.answers)});
    },
    list:()=>store.list(),
    async detail(id) {
      if(!idPattern.test(id)) return null;
      const row=await store.find(id);
      if(!row) return null;
      const {state,mail_status,created_at,paid_at,submitted_at,delivered_at,stripe_session_id,stripe_payment_intent,contract_sent_at,contract_version}=row;
      return {id,state,mail_status,created_at,paid_at,submitted_at,delivered_at,stripe_session_id,stripe_payment_intent,contract_sent_at,contract_version,
        email:row.payer_email_cipher?unseal(config,id,'email',row.payer_email_cipher):null,
        answers:row.answers_cipher?unseal(config,id,'answers',row.answers_cipher):null};
    },
    async reissue(id) {
      const row=idPattern.test(id)?await store.find(id):null;
      if(!row || row.state!=='paid' || row.submitted_at || !await verify(row)) return false;
      const nonce=random(32); return store.reissue(id,nonce,digest(tokenFor(config,id,nonce)));
    },
    async delivered(id) { return idPattern.test(id) && store.delivered(id); },
  };
}

export function calendarWorker(service,{schedule=setInterval,cancel=clearInterval,onError=()=>{}}={}) {
  let busy=false;
  const run=async()=>{if(busy)return;busy=true;try{await service.deliverPending();}catch{onError();}finally{busy=false;}};
  const timer=schedule(run,30000);timer?.unref?.();void run();return ()=>cancel(timer);
}

// Dedicated route with raw bytes prior to express.json. The Berlin/event webhook is untouched.
export function registerCalendarWebhook(app,{config,service,stripe,ready}) {
  app.post('/api/rauhnachtskalender/stripe-webhook',express.raw({type:'application/json',limit:'256kb',inflate:false}),async(req,res)=>{
    res.set('Cache-Control','no-store');
    if(!config.enabled || !await ready()) return res.status(503).json({ok:false});
    let event;
    try { if(!Buffer.isBuffer(req.body)) throw new Error(); event=stripe.webhooks.constructEvent(req.body,req.get('stripe-signature'),config.webhookSecret); }
    catch {return res.status(400).json({ok:false});}
    try {const result=await service.event(event);return res.json({ok:true,result});}
    catch{return res.status(503).json({ok:false});}
  });
}
export const calendarOrigin = config => (req,res,next) => {
  if(req.get('origin')!==config.origin) return res.status(403).json({ok:false,error:'origin'});
  return next();
};
export function calendarHeaders(res) {
  res.set({'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow','X-Frame-Options':'DENY'});
}
export function registerCalendarApi(app,{config,service,ready,limiter,getAdminMember}) {
  const available=async(_req,res,next)=>{
    calendarHeaders(res);
    if(!config.enabled || !await ready()) return res.status(404).json({ok:false,error:'not_available'});
    next();
  };
  const origin=calendarOrigin(config);
  app.post('/api/rauhnachtskalender/checkout',available,limiter,origin,async(req,res)=>{
    try{
      if(req.body?.contractVersion!==makeCalendarContractSnapshot(config).version) return res.status(409).json({ok:false,error:'contract_changed'});
      if(req.body?.digitalConsent!==true) return res.status(400).json({ok:false,error:'digital_consent_required'});
      return res.json({ok:true,...await service.checkout({contractVersion:req.body.contractVersion,digitalConsent:req.body.digitalConsent})});
    }catch{return res.status(503).json({ok:false,error:'checkout_unavailable'});}
  });
  app.post('/api/rauhnachtskalender/fragebogen',available,limiter,origin,async(req,res)=>{
    try {
      if(!await service.submit(req.body)) return res.status(400).json({ok:false,error:'intake_invalid'});
      return res.json({ok:true});
    } catch(e) {return res.status(e instanceof CalendarInputError?400:503).json({ok:false,error:e instanceof CalendarInputError?'validation':'try_again'});}
  });
  const admin=async(req,res,next)=>{try{if(await getAdminMember(req,res))next();}catch{res.status(503).json({ok:false,error:'server'});}};
  app.get('/api/admin/rauhnachtskalender',available,admin,async(_req,res)=>{
    try{return res.json({ok:true,orders:await service.list()});}catch{return res.status(503).json({ok:false,error:'server'});}
  });
  app.get('/api/admin/rauhnachtskalender/:id',available,admin,async(req,res)=>{
    try {const order=await service.detail(req.params.id);return order?res.json({ok:true,order}):res.status(404).json({ok:false});}
    catch{return res.status(503).json({ok:false,error:'server'});}
  });
  for(const action of ['reissue','delivered']) app.post('/api/admin/rauhnachtskalender/:id/'+action,available,limiter,origin,admin,async(req,res)=>{
    if(req.body?.confirm!==true) return res.status(400).json({ok:false,error:'confirmation_required'});
    try{return await service[action](req.params.id)?res.json({ok:true}):res.status(409).json({ok:false,error:'invalid_state'});}
    catch{return res.status(503).json({ok:false,error:'server'});}
  });
}
