import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import express from 'express';
import { build } from 'vite';
import { registerRauhnachtskalenderInfo } from '../server/rauhnachtskalenderInfo.js';

const project = fileURLToPath(new URL('../', import.meta.url));
test('production Vite public output and Express route, approved information only',async t=>{
    const fixture = await mkdtemp(path.join(tmpdir(),'rauhnachtskalender-info-'));
    t.after(()=>rm(fixture,{recursive:true,force:true}));
    // Real project Vite config, isolated public-copy fixture. No database or live server.
    await writeFile(path.join(fixture,'index.html'),'<!doctype html><html><head><title>Fixture</title></head><body></body></html>');
    const dist=path.join(fixture,'dist');
    await build({
        configFile:path.join(project,'vite.config.js'),root:fixture,publicDir:path.join(project,'public'),
        logLevel:'silent',build:{outDir:dist,emptyOutDir:true}
    });
    const source=await readFile(path.join(project,'server.js'),'utf8');
    assert(source.indexOf('registerRauhnachtskalenderInfo(app, distDirectory)')<source.indexOf('app.use(express.static(distDirectory'));
    const app=express();
    registerRauhnachtskalenderInfo(app,dist);
    app.use(express.static(dist,{index:false,maxAge:'1h'}));
    app.get('/existing',(_req,res)=>res.send('existing untouched'));
    app.use((_req,res)=>res.sendStatus(404));
    const listener=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
    t.after(()=>new Promise(resolve=>listener.close(resolve)));
    const base='http://127.0.0.1:'+listener.address().port;
    const endpoint=base+'/rauhnachtskalender';
    const result=await fetch(endpoint);
    assert.equal(result.status,200);
    assert.match(result.headers.get('content-type'),/text\/html/);
    assert.equal(result.headers.get('cache-control'),'no-cache');
    const html=await result.text();
    for(const text of ['Was du gesät hast,','darf wachsen.','Zum Kalenderangebot','29,90 €','Beispielseiten ansehen','Hand in Hand','Cesaret','https://spirit-healing.tr/impressum','https://spirit-healing.tr/datenschutz','https://spirit-healing.tr/kontakt']) assert(html.includes(text),text);
    for(const text of ['Buchung in Kürze','Buchung öffnet in Kürze','PRIVATE VORSCHAU','Interne Vorschau','Testbuchung','Buchung testen','id="mailPreview"','id="questionnaire"','<form','checkout.stripe','/api/rauhnachtskalender','type="submit"','kalender-1.jpg']) assert(!html.includes(text),text);
    assert.equal((html.match(/class="sample"/g)||[]).length,8);
    assert.equal((html.match(/<script>/g)||[]).length,1);
    assert.equal((html.match(/<script>[\s\S]*?<\/script>/g)||[]).length,1);
    const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
    const scriptHash=createHash('sha256').update(script).digest('base64');
    const csp=result.headers.get('content-security-policy');
    assert(csp.includes("'sha256-"+scriptHash+"'"));
    assert(csp.includes("connect-src 'none'"));assert(csp.includes("form-action 'none'"));
    assert(!script.includes('fetch('));assert(!script.includes('localStorage'));
    assert.equal((await fetch(endpoint,{method:'HEAD'})).status,200);
    assert.equal((await fetch(endpoint+'/')).status,200);
    assert.equal((await fetch(endpoint+'/index.html')).status,200);
    assert.equal((await fetch(endpoint+'?utm_source=instagram')).status,200);
    const allowedFiles=['Logo-tuerkis.jpeg','kalender-2.jpg','kalender-3.jpg','kalender-4.jpg','zepter-original.jpg','februar-12.jpg','februar-13.jpg','februar-14.jpg','februar-15.jpg','februar-16.jpg','fonts/fonts.css','fonts/inter-latin-ext.woff2','fonts/inter-latin.woff2','fonts/playfair-display-latin-ext.woff2','fonts/playfair-display-latin.woff2','fonts/Inter-OFL.txt','fonts/Playfair-Display-OFL.txt'];
    for(const f of allowedFiles){
        const req=await fetch(endpoint+'/assets/'+f);
        assert.equal(req.status,200,f);
        assert.deepEqual(Buffer.from(await req.arrayBuffer()),await readFile(path.join(project,'public','rauhnachtskalender','assets',f)),f);
    }
    const assetEntries=await readdir(path.join(dist,'rauhnachtskalender','assets'),{recursive:true});
    assert.deepEqual(assetEntries.filter(x=>x!=='fonts').sort(),allowedFiles.sort());
    for(const denied of ['/assets/kalender-1.jpg','/assets/Hand_in_Hand_2027_Januar_bis_August.pdf','/assets/../index.html/secret','/fragebogen','/danke','/checkout','/private'])assert.equal((await fetch(endpoint+denied)).status,404,denied);
    assert.equal((await fetch(endpoint,{method:'POST',body:'test'})).status,404);
    assert.equal((await fetch(base+'/api/rauhnachtskalender/checkout',{method:'POST',body:'test'})).status,404);
    assert.equal(await (await fetch(base+'/existing')).text(),'existing untouched');
});
