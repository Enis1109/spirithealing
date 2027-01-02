import test from 'node:test';
import assert from 'node:assert/strict';
import {calendarConfig,createCalendarService,CALENDAR_KUR_NOTICE,verifyCalendarSellerAccount,makeCalendarContractSnapshot,CALENDAR_DELIVERY} from '../server/rauhnachtskalender.js';
const base = { RAUHNACHTSKALENDER_ENABLED:'true',RAUHNACHTSKALENDER_END_PRICE_CONFIRMED:'true',
 RAUHNACHTSKALENDER_STRIPE_MODE:'test',RAUHNACHTSKALENDER_TAX_MODE:'manual',
 RAUHNACHTSKALENDER_STRIPE_KEY:'rk_test_fake',RAUHNACHTSKALENDER_WEBHOOK_SECRET:'whsec_fake',
 RAUHNACHTSKALENDER_TOKEN_KEY:Buffer.alloc(32,1).toString('base64'),
 RAUHNACHTSKALENDER_DATA_KEY:Buffer.alloc(32,2).toString('base64'),
 RAUHNACHTSKALENDER_PRICE_ID:'price_fake',RAUHNACHTSKALENDER_BASE_URL:'http://127.0.0.1:9000' };
function fixture(config) {
 let calls=[];
 const service=createCalendarService({config,store:{create:async()=>true,bind:async()=>true},
   stripe:{prices:{retrieve:async()=>({id:config.priceId,active:true,type:'one_time',currency:'eur',unit_amount:2990,tax_behavior:'inclusive',livemode:false})},
     checkout:{sessions:{create:async params=>{calls.push(params);return {url:'https://checkout.stripe.com/c/pay/synthetic',id:'cs_test_synthetic',livemode:false};}}}},sendIntake:async()=>{}});
 return {service,calls};
}
test('Kleinunternehmer configuration and no automatic tax, no tax-rate additions, no paid invoice by default',async()=>{
 const config=calendarConfig(base);assert.equal(config.enabled,true);
 const {service,calls}=fixture(config);await service.checkout({contractVersion:makeCalendarContractSnapshot(config).version,digitalConsent:true});
 const params=calls[0];
 assert.deepEqual(params.automatic_tax,{enabled:false});
 assert.deepEqual(params.invoice_creation,{enabled:false});
 assert.deepEqual(params.line_items,[{price:'price_fake',quantity:1}]);
 assert(!params.tax_id_collection&&!params.shipping_address_collection&&!params.billing_address_collection&&!params.customer_creation);
 assert.match(params.custom_text.submit.message,/Steuerbefreiung für Kleinunternehmer gemäß § 19 UStG/);
 assert.equal(calendarConfig({...base,RAUHNACHTSKALENDER_TAX_MODE:'automatic'}).enabled,false);
});
test('separately approved Stripe invoice has exact per-invoice exemption footer',async()=>{
 const config=calendarConfig({...base,RAUHNACHTSKALENDER_STRIPE_INVOICES_CONFIRMED:'true'});
 const {service,calls}=fixture(config);await service.checkout({contractVersion:makeCalendarContractSnapshot(config).version,digitalConsent:true});
 assert.deepEqual(calls[0].invoice_creation,{enabled:true,invoice_data:{footer:CALENDAR_KUR_NOTICE}});
 assert.deepEqual(calls[0].automatic_tax,{enabled:false});
});
test('live never enables without eligibility, contract process, approved summary and release',()=>{
 const live={...base,RAUHNACHTSKALENDER_STRIPE_MODE:'live',RAUHNACHTSKALENDER_STRIPE_KEY:'rk_live_fake',RAUHNACHTSKALENDER_BASE_URL:'https://spirit-healing.tr',
 RAUHNACHTSKALENDER_PUBLIC_RELEASE_CONFIRMED:'true',RAUHNACHTSKALENDER_DELIVERY_TEXT:'Test delivery six days',RAUHNACHTSKALENDER_ORDER_TERMS:'Test only contract delivery, no real agreement, no consumer data, no real price beyond the simulated fixture. Artificial contract text.',RAUHNACHTSKALENDER_CHECKOUT_SUMMARY:'Test only summary text',RAUHNACHTSKALENDER_KUR_ELIGIBILITY_CONFIRMED:'true',RAUHNACHTSKALENDER_SELLER_ACCOUNT_MATCH_CONFIRMED:'true',RAUHNACHTSKALENDER_EXPECTED_STRIPE_ACCOUNT_ID:'acct_fixtureSeller',RAUHNACHTSKALENDER_CONTRACT_PROCESS_CONFIRMED:'true',RAUHNACHTSKALENDER_WITHDRAWAL_ENABLED:'true'};
 assert.equal(calendarConfig(live).enabled,true);
 for(const k of ['RAUHNACHTSKALENDER_KUR_ELIGIBILITY_CONFIRMED','RAUHNACHTSKALENDER_CONTRACT_PROCESS_CONFIRMED','RAUHNACHTSKALENDER_PUBLIC_RELEASE_CONFIRMED','RAUHNACHTSKALENDER_CHECKOUT_SUMMARY'])assert.equal(calendarConfig({...live,[k]:''}).enabled,false,k);
 assert.equal(calendarConfig({...live,RAUHNACHTSKALENDER_TAX_MODE:'automatic'}).enabled,false);
 assert.equal(calendarConfig({...base,RAUHNACHTSKALENDER_BASE_URL:'https://spirit-healing.tr'}).enabled,false);
});

test('live checkout fails closed on seller-account mismatch/disabled charges and never changes account settings',async()=>{
 const cfg={expectedLive:true,expectedAccountId:'acct_fixtureSeller',deliveryText:CALENDAR_DELIVERY,origin:'https://staging.example.test',orderTerms:'Synthetic terms',checkoutSummary:'Synthetic summary'};
 const calls=[];
 const fake={accounts:{retrieve:async id=>{calls.push(id);return {id:'acct_otherFixture',charges_enabled:true};}}};
 assert.equal(await verifyCalendarSellerAccount(cfg,fake),false);assert.deepEqual(calls,[null]);
 const disabled={accounts:{retrieve:async()=>({id:cfg.expectedAccountId,charges_enabled:false})}};
 assert.equal(await verifyCalendarSellerAccount(cfg,disabled),false);
 const verified={accounts:{retrieve:async()=>({id:cfg.expectedAccountId,charges_enabled:true})}};
 assert.equal(await verifyCalendarSellerAccount(cfg,verified),true);
 assert.equal(await verifyCalendarSellerAccount({expectedLive:true,expectedAccountId:''},verified),false);
 assert.equal(await verifyCalendarSellerAccount({expectedLive:false},{}),true);
 let purchaseAttempted=false;
 const service=createCalendarService({config:cfg,store:{},stripe:{...fake,prices:{retrieve:async()=>{purchaseAttempted=true;}}},sendIntake:async()=>{}});
 await assert.rejects(service.checkout({contractVersion:makeCalendarContractSnapshot(cfg).version,digitalConsent:true}),/seller_account_mismatch/);assert.equal(purchaseAttempted,false);
});
