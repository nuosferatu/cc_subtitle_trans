// Local fixture only. No YouTube navigation, extension registration or model calls.
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {readFileSync,mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
const source=name=>readFileSync(new URL('extension/'+name,import.meta.url),'utf8');
const directory=mkdtempSync(join(tmpdir(),'cc-fixture-'));
let finish,finishPi;
const piResult=new Promise(resolve=>finishPi=resolve);
const result=new Promise(resolve=>finish=resolve);
const server=createServer((request,response)=>{
  if(request.url.startsWith('/pi-result?')){
    response.end('ok');
    finishPi(decodeURIComponent(request.url.split('?')[1]));
    return;
  }
  if(['/pi-test.js','/vendor/pi.js','/semantic.js','/skills.js','/model.js'].includes(request.url)){
    response.setHeader('Content-Security-Policy',"script-src 'self'; connect-src 'self'");
    response.setHeader('Content-Type','application/javascript');
    response.end(request.url==='/pi-test.js'?readFileSync(new URL('pi-test.js',import.meta.url)):source(request.url.slice(1)));
    return;
  }
  if(request.url.startsWith('/result?')){
    response.end('ok');
    finish(decodeURIComponent(request.url.slice(8)));
    return;
  }
  if(request.url.startsWith('/api/timedtext')) {
    response.setHeader('Content-Type','application/json');
    response.end(JSON.stringify({events:Array.from({length:36},(_,i)=>({
      tStartMs:i*2000,dDurationMs:1900,segs:[{utf8:'Caption '+i+'.'}]
    }))}));
    return;
  }
  response.setHeader('Content-Security-Policy',"img-src 'none'");
  response.setHeader('Content-Type','text/html;charset=utf-8');
  response.end(`<!doctype html><meta charset="utf-8"><title>Sample</title>
<style>${source('captions.css')}</style>
<div id="movie_player" style="position:relative;width:800px;height:500px">
<video></video><button aria-pressed="true" class="ytp-subtitles-button"></button>
<div class="ytp-caption-segment">Caption 0.</div></div>
<script>
const check=(ok,why)=>{if(!ok)throw Error(why)};
const report=msg=>fetch('/result?'+encodeURIComponent(msg));
navigator.serviceWorker.register('/pi-test.js').catch(e=>report('FAIL Pi '+e.message));
window.onerror=msg=>report('FAIL '+msg);
window.onunhandledrejection=e=>report('FAIL '+e.reason);
</script><script>
const unhookedFetch=window.fetch.bind(window);
${source('sizing.js')}
${source('semantic.js')}
${source('timeline.js')}
${source('capture.js')}
${source('cache.js')}
const requests=[];
let modelTest='',wire=[];
const wireTranslate=(function(CCPi){
${source('skills.js')}
${source('model.js')}
return translateRows;
})({translate:async body=>{
  const reference=JSON.parse(body.messages[1].content).reference;
  const prompt=JSON.parse(body.messages[2].content);
  check(reference.length===4 && reference.every(r=>typeof r==='string'),'default global source only');
  check(!('terms' in prompt) && !JSON.stringify(body.messages).includes('LEGACY_TERM'),'no legacy terms sent');
  wire.push(prompt);
  const ids=prompt.cues.map(c=>c.id);
  const content=modelTest==='broken' || wire.length===1 ? '{"0":"truncated' :
    JSON.stringify({translations:ids.map(id=>({id,text:'恢复'+id}))});
  return {usage:modelTest==='unreported'?undefined:{prompt_tokens:120,completion_tokens:30,prompt_cache_hit_tokens:90},reason:'stop',content};
}});
let hold,manualHold,manualSignal,partialOnce;
const batches=[];
let contextOptions={},receivedContext,latencies=[];
async function translateRows(key,language,rows,indices,count,source,signal,onUsage) {
 receivedContext=[count,onUsage];
 check(key==='fake','key');
 check(source==='English' && language==='简体中文','only English to Simplified Chinese');
 requests.push(indices.length);
 if (modelTest) return wireTranslate(key,language,rows,indices,count,source,signal,onUsage);
 if (latencies.length) onUsage(latencies.shift(),null,{cues:indices.length});
 if(partialOnce) {
   partialOnce=false;
   throw Object.assign(Error('译文缺失'),{format:true,partial:new Map([[indices[0],'保留译文']])});
 }
 if (manualHold && indices.length>1) {
   manualSignal=signal;
   await new Promise((resolve,reject)=>{
     manualHold=resolve;
     batches.push({resolve,signal,ids:[...indices],previous:rows[indices[0]-1]?.translation});
     signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true});
   });
 }
 if(hold) await new Promise(resolve=>hold=resolve);
 return new Map(indices.map(id=>[id,'译'+rows[id].text]));
}
let run;
let language='简体中文',sourceLanguage='auto',handle;
let sessionStore={},alarm;
const api={alarms:{onAlarm:{addListener(){}},get:async()=>alarm,create:()=>alarm=true,clear:async()=>alarm=false},windows:{onFocusChanged:{addListener(){}}},tabs:{query:async()=>[],onActivated:{addListener(){}}},runtime:{onConnect:{addListener(){}},onStartup:{addListener(){}},id:'test',onInstalled:{addListener(){}},getURL:s=>s,
 onMessage:{addListener(fn){handle=fn;}},
 sendMessage:msg=>new Promise(resolve=>handle(msg,{origin:'https://www.youtube.com',tab:{}},resolve))},
 storage:{session:{get:async d=>({...d,...sessionStore}),set:async d=>Object.assign(sessionStore,d)},local:{get:async d=>({...d,...sessionStore,language,sourceLanguage,enabled:true,...contextOptions}),set:async d=>Object.assign(sessionStore,d)},onChanged:{addListener(){}}}};
(function(chrome,importScripts){
${source('worker.js')}
${source('manual.js')}
})(api,()=>{});
api.runtime.onMessage.addListener=()=>{};
(async function(chrome,setInterval){
await new Promise((resolve,reject)=>{
 const req=indexedDB.open('youtube-cc',1);
 req.onupgradeneeded=()=>req.result.createObjectStore('translations').put({translation:'旧译',created:1},
   ['','testVIDEO02','en','简体中文',0,1000,'old']);
 req.onsuccess=()=>{req.result.close();resolve();};
 req.onerror=reject;
});
check((await summaries())[0].done===1,'migration');
check((await summaries())[0].sourceLanguage==='English','v1 track language');
await new Promise((resolve,reject)=>{
 const req=indexedDB.open('fixture-v2',2);
 req.onupgradeneeded=()=>{
   const sessions=req.result.createObjectStore('sessions');
   const index=req.result.createObjectStore('summaries');
   req.result.createObjectStore('settings').put('preserved','key');
   const record={videoId:'testVIDEO03',track:'en||||',language:'简体中文',complete:true,title:'legacy'};
   for (const [updated,sourceLanguage,values] of [[1,'auto',['甲','','旧']],[2,'English',['','乙','新']],[3,'英文',['','','']]]) {
     const key=[record.videoId,record.track,record.language];
     if(sourceLanguage!=='auto') key.push(sourceLanguage);
     const meta={...record,updated,sourceLanguage};
     sessions.put({...meta,rows:values.map((translation,start)=>({start,text:'cue '+start,translation}))},key);
     index.put(meta,key);
   }
 };
 req.onsuccess=()=>{req.result.close();resolve();};
 req.onerror=reject;
});
await new Promise((resolve,reject)=>{
 const req=indexedDB.open('fixture-v2',4);
 req.onupgradeneeded=()=>migrateLanguages(req.transaction);
 req.onerror=reject;
 req.onsuccess=()=>{
   const tx=req.result.transaction(['sessions','summaries','settings']);
   const sessions=tx.objectStore('sessions').getAll();
   const index=tx.objectStore('summaries').getAll();
   const key=tx.objectStore('settings').get('key');
   tx.oncomplete=()=>{
     check(key.result==='preserved','key preserved');
     check(sessions.result.length===1 && index.result.length===1 && index.result[0].done===3,'merged summaries');
     check(sessions.result[0].rows.map(r=>r.translation).join('')==='甲乙新','merged translations');
     req.result.close();resolve();
   };
 };
});
// The v3 database stored screen samples and timed rows in different sessions.
await new Promise((resolve,reject)=>{
 const req=indexedDB.open('fixture-v3',3);
 req.onupgradeneeded=()=>{
   const data=req.result.createObjectStore('sessions');
   const index=req.result.createObjectStore('summaries');
   req.result.createObjectStore('settings');
   const meta={videoId:'testVIDEO03',language:'简体中文',sourceLanguage:'English',title:'v3'};
   for (const record of [
     {...meta,track:'en||||',updated:1,complete:true,rows:[{start:0,end:3100,text:'Hi'},{start:4200,end:6000,text:'Hi',translation:'第二句'}]},
     {...meta,track:'live',updated:2,complete:false,rows:[{start:2400,text:'Hi',translation:'第一句'},{start:4900,text:'Hi',translation:'旧译'},{start:7100,text:'Extra',translation:'补充'}]}
   ]) {
     const key=[record.videoId,record.track,record.language,record.sourceLanguage];
     data.put(record,key);index.put(record,key);
   }
 };
 req.onsuccess=()=>{req.result.close();resolve();};
 req.onerror=reject;
});
await new Promise((resolve,reject)=>{
 const req=indexedDB.open('fixture-v3',4);
 req.onupgradeneeded=()=>migrateLanguages(req.transaction);
 req.onerror=reject;
 req.onsuccess=()=>{
   const tx=req.result.transaction(['sessions','summaries']);
   const data=tx.objectStore('sessions').getAll(),index=tx.objectStore('summaries').getAll();
   tx.oncomplete=()=>{
     check(data.result.length===1 && index.result.length===1 && index.result[0].done===2 && !index.result[0].timelineBackup,'v3 only matching rows');
     check(data.result[0].rows.map(r=>r.translation).join(',')==='第一句,第二句' && data.result[0].timelineBackup.rows.length===3,'v3 timestamps and backup');
     req.result.close();resolve();
   };
 };
});
await saveKey('fake');
${source('captions.js').split('\n').slice(1,-2).join('\n')}
await Promise.resolve();
const trackUrl='/api/timedtext?v=testVIDEO01&lang=en';
const response=await fetch(trackUrl);
check((await response.json()).events.length===36,'fetch changed');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(condition,reason){
 for(let i=0;i<200;i++){if(condition())return;await wait(10);}
 throw Error(reason);
}
const media=document.querySelector('video');
const segment=document.querySelector('.ytp-caption-segment');
await until(()=>ccTimeline.available('testVIDEO01',media).length===1,'capture fetch');
const missed=await unhookedFetch('/api/timedtext?v=testVIDEO03&lang=en');
await missed.text();
await until(()=>performance.getEntriesByType('resource').some(e=>e.name.includes('testVIDEO03')),'missed timing');
check(!ccTimeline.available('testVIDEO03',media).length,'unhooked fetch');
ccTimeline.recover('testVIDEO03');
await until(()=>ccTimeline.available('testVIDEO03',media)[0]?.rows.length===36,'recover missed track');
const xml=ccTimeline.parse('<timedtext><body><p t="22" d="33"><s>One</s><s> two</s></p></body></timedtext>');
check(xml[0].end===55 && xml[0].text==='One two','xml');
tick();
await until(()=>playback.done.size===20,'first batch');
check(requests.join(',')==='1,1,1,3,5,9','batch sizes '+requests);
media.currentTime=4;segment.textContent='Caption 2.';tick();
check(translated.textContent==='译Caption 2.','cue lookup');
check(getComputedStyle(translated).fontSize==='19px' && getComputedStyle(original).fontSize==='12px','integer sizes');
const size=()=>overlay.getBoundingClientRect();
const bar=document.createElement('div');
bar.className='ytp-chrome-bottom';
bar.style.cssText='position:absolute;bottom:0;height:50px;width:100%';
player.append(bar);
current='Hi';
show('翻译中...');
const waiting=size().width;
show('这是一句比原文宽得多的译文。');
check(size().width>waiting && translated.offsetHeight<36,'translation controls width');
check(player.getBoundingClientRect().bottom-size().bottom===70,'automatic bottom offset');
bar.className='ytp-chrome-top';
bar.style.top='0';
appearance.positionEdge='top';
applyAppearance();
check(size().top-player.getBoundingClientRect().top===20,'fixed top offset');
appearance.avoidControls=false;
appearance.widthMode='manual';
appearance.widthPercent=55;
applyAppearance();
check(size().width===440 && size().top-player.getBoundingClientRect().top===20,'fixed width and position');
appearance.widthMode='auto';
applyAppearance();
show('换行'.repeat(35));
check(size().width===720 && translated.offsetHeight>36,'wrap at max width');
current='Original '.repeat(20);
show('短');
check(size().width===720 && original.offsetHeight>24,'source wraps independently');
bar.remove();
Object.assign(appearance,styleDefaults);
applyAppearance();
tick();
const xhr=new XMLHttpRequest();
xhr.open('GET',trackUrl+'&kind=asr');
xhr.responseType='arraybuffer';
xhr.send();
await until(()=>ccTimeline.available('testVIDEO01',media).length===2,'capture xhr');
const row={start:0,end:1900,text:'Caption 0.'};
const input={type:'batch',videoId:'testVIDEO01',items:[row],track:'en||||',title:'Sample'};
const summary=(await summaries()).find(s=>s.videoId===input.videoId);
check(summary.total===36 && summary.done===20 && summary.complete,'counts');
observer.disconnect();rowObserver.disconnect();
(await openTranslations()).close();
database=null;
const cached=await api.runtime.sendMessage(input);
check(cached.translations[0]==='译Caption 0.' && requests.length===6,'reopened IndexedDB');
const savedTrack=await api.runtime.sendMessage({type:'cachedTrack',videoId:input.videoId});
check(savedTrack.rows.length===36 && savedTrack.rows[0].translation==='译Caption 0.','stored timeline');
const fromLive=await api.runtime.sendMessage({type:'translate',videoId:input.videoId,title:'Sample',text:'Caption 0.',start:1500});
check(fromLive.translation==='译Caption 0.' && requests.length===6,'timed to live reuse');
const asrRow={...row,text:'caption zero'};
check(preferredTrack(ccTimeline.available(input.videoId,media)).track===input.track,'prefer manual over newer ASR');
const asrAttempt=await api.runtime.sendMessage({...input,track:'en|asr|||',rows:[asrRow],items:[asrRow]});
check(asrAttempt.timeline.rows.length===36 && requests.length===6,'retained manual redirects ASR');
const unmatched=await api.runtime.sendMessage({type:'translate',videoId:input.videoId,title:'Sample',text:'wrong',start:100});
check(unmatched.timeline.rows.length===36 && requests.length===6,'DOM sample does not pollute complete timeline');
const hydrated=await api.runtime.sendMessage({...input,hydrate:true,rows:[row]});
check(hydrated.cached.length===1 && hydrated.cached[0][0]===0 && requests.length===6,'hydrate without request');
language='한국어';
sourceLanguage='日本語';
check((await api.runtime.sendMessage(input)).translations[0]==='译Caption 0.' && requests.length===6,'ignore old language settings');
for (const track of ['ja||||','native:ko:Korean','en|||zh-Hans|']) {
  check((await api.runtime.sendMessage({...input,track})).stop,'reject non-English track');
}
await deleteVideos(new Set([input.videoId]));
contextOptions={contextEnabled:false,contextCount:17,translationMode:"minimal",translationEngine:"native"};
await api.runtime.sendMessage({type:'translate',videoId:input.videoId,title:'Sample',text:'Fresh',start:90000});
check(requests.length===7,'new request');
check(receivedContext[0]===0 && receivedContext.length===2,'playback context');
contextOptions={contextEnabled:true,contextCount:17,includeTranslations:false};
const live={type:'translate',videoId:input.videoId,title:'Sample',text:'live',start:100};
check((await api.runtime.sendMessage(live)).translation==='译live','live');
check(receivedContext[0]===50 && typeof receivedContext[1]==='function','source only');
const same=await api.runtime.sendMessage({...input,rows:[{start:0,end:1800,text:'live'}],items:[{start:0,end:1800,text:'live'}]});
check(same.translations[0]==='译live' && requests.length===8,'live to timed reuse');
check((await summaries()).length===2,'legacy preferences do not create directions');
const twenty=Array.from({length:20},(_,i)=>({start:10000+i*2000,end:11900+i*2000,text:'Batch '+i}));
const batch20=await api.runtime.sendMessage({...input,rows:twenty,items:twenty});
check(batch20.translations.length===20 && requests.at(-1)===20,'20 cues in one request');
const after20=requests.length;
await api.runtime.sendMessage({...input,items:twenty});
check(requests.length===after20,'cached batch does not call model');
sourceLanguage='auto';
hold=true;
const job=api.runtime.sendMessage({...input,rows:[row]});
await until(()=>typeof hold==='function','in flight');
await new Promise(resolve=>handle({type:'delete',videoId:input.videoId},{url:'history.html'},resolve));
hold();hold=false;
await job;
const left=await summaries();
check(left.length===1 && left[0].videoId==='testVIDEO02','deletion race or isolation');
check(await readKey()==='fake','preserve settings');
const bulk={videoId:'testVIDEO04',track:'en||||',title:'Bulk',complete:true,language:'简体中文',sourceLanguage:'English',
 rows:Array.from({length:93},(_,i)=>({start:i*2000,end:i*2000+1900,text:'Line '+i}))};
const bulkKey=sessionKey(bulk);
const legacyMixed={...bulk,track:'en|asr|||',rows:[
 {...bulk.rows[0],translation:'保留'}, {...bulk.rows[0],text:'line zero',translation:'另一轨'},
 {...bulk.rows[1],text:'line one',translation:'不能复用'},bulk.rows[1]]};
contextOptions={contextMode:'global'};
const meterRows=bulk.rows.slice(0,4);
const metered={...input,videoId:bulk.videoId,items:[meterRows[0]],rows:meterRows};
modelTest='recover';
await api.runtime.sendMessage(metered);
await api.runtime.sendMessage(metered);
const paid=(await readSession(bulkKey)).usage;
check(paid.requests===2 && paid.reported===2 && paid.input===240 && paid.output===60 && !paid.incompleteHistory && wire.length===2,'playback retry and cache usage');
modelTest='unreported';
await api.runtime.sendMessage({...metered,items:[meterRows[1]]});
const unreported=(await readSession(bulkKey)).usage;
check(unreported.requests===3 && unreported.reported===2 && unreported.input===240,'missing usage still increments requests');
wire=[];
modelTest='';
contextOptions={};
await deleteVideos(new Set([bulk.videoId]));
const deltaTest={requests:1,reported:1,ms:100,input:120,output:30,hits:90};
await saveSession(legacyMixed);
await Promise.all([saveSession(structuredClone(legacyMixed),deltaTest),saveSession(structuredClone(legacyMixed),deltaTest)]);
await saveSession(structuredClone(legacyMixed));
check((await readSession(bulkKey)).usage.input===240,'stale snapshot preserves concurrent usage');
const repair=()=>new Promise(resolve=>handle({type:'repair-timeline',videoId:bulk.videoId},{url:'history.html'},resolve));
check(!(await repair()).ok && (await readSession(bulkKey)).rows.length===4,'offline repair leaves original intact');
api.tabs.query=async()=>[{id:2,url:'https://www.youtube.com/watch?v='+bulk.videoId}];
api.tabs.sendMessage=async(_,msg)=>msg.type==='cc-probe'?true:{videoId:bulk.videoId,track:bulk.track,rows:bulk.rows.slice(0,2)};
const beforeRepair=requests.length;
check((await repair()).ok,'repair mixed track');
const repairedTimeline=await readSession(bulkKey);
check(repairedTimeline.usage.requests===2 && repairedTimeline.usage.hits===180,'repair preserves usage');
check(repairedTimeline.rows.length===2 && repairedTimeline.rows[0].translation==='保留' && !repairedTimeline.rows[1].translation &&
 repairedTimeline.timelineBackup.rows.length===4 && repairedTimeline.track===bulk.track && requests.length===beforeRepair,'repair without model');
await clearTranslations(new Set([bulk.videoId]));
check(!(await readSession(bulkKey)).timelineBackup,'erase removes recovery copy');
(await openTranslations()).close();
database=null;
check((await readSession(bulkKey)).usage.output===60,'usage persists after clear and reopen');
api.tabs.query=async()=>[];
await deleteVideos(new Set([bulk.videoId]));
const historyMessage=(type,key=bulkKey)=>new Promise(resolve=>handle({type,id:JSON.stringify(key)},{url:'history.html'},resolve));
await saveSession(bulk);
language='简体中文';
manualHold=true;
const first=requests.length;
check((await historyMessage('manual-start')).ok,'start');
await until(()=>batches.length===1,'first manual batch');
check(alarm && requests.slice(first).join(',')==='40','one initial batch');
const itemAt=i=>api.runtime.sendMessage({...input,videoId:bulk.videoId,items:[bulk.rows[i]],urgent:true});
const duplicate=itemAt(13);
check((await itemAt(91)).translations[0]==='译Line 91','urgent playback during download');
check(requests.length===first+2,'shared playback not duplicated');
batches[0].resolve();
check((await duplicate).translations[0]==='译Line 13','shared playback result');
await until(()=>batches.length===2,'second manual batch');
check(batches[1].previous==='译Line 39','manual batch sees saved neighbor');
check((await historyMessage('manual-stop')).ok && batches[1].signal.aborted,'stop next batch');
manualHold=false;
const stoppedRecord=await readSession(bulkKey);
check(stoppedRecord.rows.filter(r=>r.translation).length===41 && stoppedRecord.rows[91].translation,'no lost writes');
check(!sessionStore.manualJobs.length && !alarm,'stop cleanup');
const resumeFrom=requests.length;
contextOptions={enabled:false,translationMode:"minimal"};
await historyMessage('manual-start');
await until(()=>!sessionStore.manualJobs.length,'finish manual while playback disabled');
check(receivedContext[0]==='global','manual default context');
check(requests.slice(resumeFrom).join(',')==='40,12','resume missing rows only');
check((await readSession(bulkKey)).rows.every(r=>r.translation),'all manual rows saved');
const adaptive={...bulk,videoId:'testVIDEO08',rows:Array.from({length:910},(_,i)=>({start:i*2000,end:i*2000+1900,text:'Line '+i}))};
await saveSession(adaptive);
const adaptiveStart=requests.length;
latencies=[19500,4100,1200,1300,1200,1300,1200,1300,1200,1300];
await historyMessage('manual-start',sessionKey(adaptive));
await until(()=>!sessionStore.manualJobs.length,'adaptive manual batch');
check(requests.slice(adaptiveStart).join(',')==='40,20,40,80,160,200,200,170','slow batch shrinks and recovers '+requests.slice(adaptiveStart));
check((await readSession(sessionKey(adaptive))).rows.every(r=>r.translation),'serial writes kept every cue');
await deleteVideos(new Set([adaptive.videoId]));
// Playback and manual work share one serial queue.
contextOptions={enabled:true,preloadMode:'full'};
const stress={...adaptive,videoId:'testVIDEO11'};
await saveSession(stress);
const stressKey=sessionKey(stress);
const offset=batches.length;
manualHold=true;
const prefetchAt=start=>api.runtime.sendMessage({...input,videoId:stress.videoId,items:stress.rows.slice(start,start+200)});
const firstPair=[prefetchAt(0),prefetchAt(200)];
await until(()=>batches.length===offset+1,'first playback batch');
await wait(30);
check(batches.length===offset+1,'second prefetch waits');
const currentCue=await api.runtime.sendMessage({...input,videoId:stress.videoId,items:[stress.rows[899]],urgent:true});
check(currentCue.translations[0]==='译Line 899','urgent bypasses queued background work');
batches[offset].resolve();
await until(()=>batches.length===offset+2,'next playback batch');
check(batches[offset+1].previous==='译Line 199','prefetch reads committed neighbor');
await historyMessage('manual-start',stressKey);
await wait(30);
check(batches.length===offset+2,'manual waits for prefetch');
batches[offset+1].resolve();
const both=await Promise.all(firstPair);
check(both.every(r=>r.translations.length===200),'200 cue results');
await until(()=>batches.length===offset+3,'manual follows playback');
check(batches[offset+2].previous==='译Line 399','manual sees playback result');
await historyMessage('manual-stop',stressKey);
manualHold=false;
check(batches[offset+2].signal.aborted,'manual batch cancelled');
check((await readSession(stressKey)).rows.filter(r=>r.translation).length===401,'cancel keeps completed translations');
await deleteVideos(new Set([stress.videoId]));
const partial={...bulk,videoId:'testVIDEO05',complete:false,track:'live',rows:[{start:50,text:'Line 0',translation:'保留'}]};
await saveSession(partial);
await historyMessage('manual-start',sessionKey(partial));
await until(()=>sessionStore.manualJobs[0]?.error,'missing track error');
check(sessionStore.manualJobs[0].error.includes('CC'),'open video hint');
api.tabs.query=async()=>[{id:1,url:'https://www.youtube.com/watch?v='+partial.videoId}];
api.tabs.sendMessage=async()=>({videoId:partial.videoId,track:bulk.track,rows:bulk.rows.slice(0,4)});
await historyMessage('manual-start',sessionKey(partial));
await until(()=>!sessionStore.manualJobs.length,'track recovered');
const recoveredRecord=await readSession(sessionKey(partial));
check(recoveredRecord.complete && recoveredRecord.rows.length===4 && recoveredRecord.rows[0].translation==='保留' && requests.at(-1)===3,'recovery cache');
contextOptions={enabled:true};
const abortCase={...bulk,videoId:'testVIDEO06',rows:bulk.rows.slice(0,10)};
await saveSession(abortCase);
manualHold=true;
await historyMessage('manual-start',sessionKey(abortCase));
await until(()=>typeof manualHold==='function','stoppable shared work');
const waitingPlayback=api.runtime.sendMessage({...input,videoId:abortCase.videoId,items:[abortCase.rows[0]],urgent:true});
await wait(30);
await historyMessage('manual-stop',sessionKey(abortCase));
manualHold=false;
check((await waitingPlayback).translations[0]==='译Line 0','manual stop preserves playback');
check((await readSession(sessionKey(abortCase))).rows.filter(r=>r.translation).length===1,'only playback saved');

const partialCase={...bulk,videoId:'testVIDEO07',rows:bulk.rows.slice(0,4)};
const partialKey=sessionKey(partialCase);
await saveSession(partialCase);
partialOnce=true;
const partialStart=requests.length;
await historyMessage('manual-start',partialKey);
await until(()=>sessionStore.manualJobs[0]?.error,'partial error');
check(sessionStore.manualJobs[0].error.includes('点击闪电继续'),'manual error advice');
check((await readSession(partialKey)).rows[0].translation==='保留译文','partial saved');
await historyMessage('manual-start',partialKey);
await until(()=>!sessionStore.manualJobs.length,'partial resumed');
check(requests.slice(partialStart).join(',')==='4,3','manual resume only missing');
const subset=bulk.rows.slice(0,3);
const partialMsg={...input,videoId:'testVIDEO08',rows:subset,items:subset};
partialOnce=true;
const incomplete=await api.runtime.sendMessage(partialMsg);
check(incomplete.format && incomplete.translations[0]==='保留译文' && !incomplete.translations[1],'partial playback');
const repaired=await api.runtime.sendMessage(partialMsg);
check(repaired.translations.every(Boolean) && requests.at(-1)===2,'playback resume only missing');
const groupA={...bulk,title:'Group A',videoId:'testVIDEO09',rows:bulk.rows.slice(0,4)};
const groupB={...groupA,title:'Group B',videoId:'testVIDEO10'};
const groupC={...groupA,language:'日本語',rows:groupA.rows.map((r,i)=>({...r,translation:i?'':'旧记录'}))};
for (const s of [groupA,groupB,groupC]) await saveSession(s);
check((await historyMessage('manual-start',sessionKey(groupC))).error,'legacy manual blocked');
check(handle({type:'retry-line',id:JSON.stringify(sessionKey(groupA)),start:0,text:groupA.rows[0].text},
  {url:'history.html'},()=>{throw Error('obsolete command handled')})!==true,'single-line command removed');
document.body.innerHTML=${JSON.stringify(source('history.html').split('<header>')[1].split('<script')[0]).replaceAll('</script','<\\/script')};
const listStyle=document.createElement('style');
listStyle.textContent=${JSON.stringify(source('ui.css')+source('history.css'))};
document.head.append(listStyle);
const uiApi={...api,runtime:{sendMessage:msg=>new Promise(resolve=>handle(msg,{url:'history.html'},resolve))}};
await (async function(chrome,confirm){
${source('task.js')}
${source('history.js')}
await until(()=>data && visibleIds.length>2,'history loaded');
const usageLabel=()=>$('#usage summary').textContent;
renderUsage({rows:[]});
check(usageLabel().includes('尚未发起翻译请求'),'fresh usage');
renderUsage({rows:[{translation:'历史翻译'}]});
check(usageLabel().includes('历史记录缺少用量数据'),'legacy usage');
renderUsage({rows:[],usage:{requests:3,ms:900}});
check(usageLabel().includes('已请求 3 次，未收到 Token 用量'),'missing provider usage');
renderUsage({rows:[],usage:{...deltaTest,requests:2}});
check(usageLabel().includes('150 Tokens') && $('#usageDetails').textContent.includes('1 / 2'),'partial totals');
renderUsage(data);
const query=$('#videoQuery');
query.value='Group';
query.oninput();
check(visibleIds.length===2,'video grouping');
const side=id=>document.querySelector('[data-video="'+id+'"] .taskButton');
const openRow=id=>document.querySelector('[data-video="'+id+'"] .videoLink').click();
const a=groupA.videoId,b=groupB.videoId;
const same={...groupA,language:'English'};
const probeButton=side(a);
paintTask(probeButton,[same],new Map(),true);
check(probeButton.disabled && !unfinished(same),'invalid legacy direction blocked');
paintJobLabels();
openRow(b);
await until(()=>data?.videoId===b,'selected B');
manualHold=true;
await $('#manual').onclick();
await until(()=>typeof manualHold==='function','detail task started');
openRow(a);
await until(()=>data?.videoId===a,'browsing another video');
const heading=$('#meta h2 a'),meta=$('#meta');
check(heading.href===watchURL(a) && heading.target==='_blank' && heading.textContent===groupA.title,'title opens selected video');
const adjacent=(left,right)=>Math.abs(right.getBoundingClientRect().left-left.getBoundingClientRect().right-6)<1;
check(heading.title===groupA.title && adjacent(heading,$('#remove')),'delete beside short title');
check(adjacent($('#variant'),$('#manual')) && adjacent($('#manual'),$('#eraseDirection')),'direction actions grouped');
meta.style.width='270px';
heading.textContent='Very long title '.repeat(40);
check(heading.scrollWidth>heading.clientWidth && getComputedStyle(heading).textOverflow==='ellipsis' &&
  adjacent(heading,$('#remove')) && meta.scrollWidth===meta.clientWidth,'narrow detail keeps actions visible');
heading.textContent=heading.title;
meta.style.width='';
check(side(b).dataset.state==='running' && $('#manual').dataset.state==='idle','sidebar stays active');
await side(b).onclick();
check(!sessionStore.manualJobs.length && selected===a && side(b).dataset.state==='idle','cancel from sidebar');
manualHold=true;
await side(b).onclick();
await until(()=>typeof manualHold==='function','sidebar started');
check(selected===a && side(b).dataset.state==='running','no navigation');
jobs[0].done=2;
paintManual();
check(side(b).querySelector('.arc').style.strokeDashoffset==='50' && !side(b).parentNode.querySelector('small').textContent,'sidebar progress');
await side(b).onclick();
manualHold=false;
manualHold=true;
await $('#manual').onclick();
await until(()=>typeof manualHold==='function','single direction');
check(sessionStore.manualJobs.length===1 && sessionStore.manualJobs[0].id===choice,'detail current only');
jobs[0].done=2;
paintManual();
check($('#manual .arc').style.strokeDashoffset==='50' && side(a).querySelector('.arc').style.strokeDashoffset==='50','only supported direction counted');
check(side(a).dataset.state==='running','sidebar excludes legacy records');
confirm=()=>true;
await $('#eraseDirection').onclick();
check(!sessionStore.manualJobs.length,'erase stops translation');
await side(a).onclick();
check(sessionStore.manualJobs.length===1 && side(a).dataset.state==='running','sidebar starts only supported direction');
await side(a).onclick();
manualHold=false;
const coverOf=id=>side(id).parentNode.querySelector('.thumb');
coverOf(a).click();
check(selected===a && !checked.size,'normal thumbnail opens details');
const coverBounds=el=>[el.offsetWidth,el.offsetHeight,el.getBoundingClientRect().left,el.getBoundingClientRect().top].join();
const bounds=coverBounds(coverOf(b));
check(bounds.startsWith('80,45,'),'fixed thumbnail size');
const toolCount=()=>document.querySelectorAll('#batch button:not([hidden])').length;
check(toolCount()===1 && $('#videos input').hidden,'default toolbar');
const toolbar=$('#batch');
check(toolbar.offsetWidth===toolbar.offsetHeight && parseFloat(getComputedStyle(toolbar).borderRadius)>=toolbar.offsetHeight/2,'round toolbar');
const toggleBounds=coverBounds($('#toggleSelect'));
const toolbarLeft=$('#batch').getBoundingClientRect().left;
$('#toggleSelect').click();
check(toolbar.offsetWidth>toolbar.offsetHeight && parseFloat(getComputedStyle(toolbar).borderRadius)>=toolbar.offsetHeight/2,'pill toolbar');
check(toolCount()===6 && !$('#videos input').hidden && $('#deleteSelected').disabled && $('#downloadSelected').disabled,'select mode');
check(getComputedStyle(toolbar).animationName==='none' && coverBounds($('#toggleSelect'))===toggleBounds && $('#batch').getBoundingClientRect().left<toolbarLeft,'toolbar expands left without moving toggle');
const initialOrder=visibleIds.join();
const coverB=coverOf(b);
coverB.querySelector('img')?.dispatchEvent(new Event('error'));
check(coverBounds(coverB)===bounds,'fixed thumbnail slot in selection mode');
coverB.click();
check(checked.has(b) && selected===a && $('#sort').disabled,'select thumbnail without navigating');
records.reverse();
await render();
check(initialOrder===visibleIds.join() && coverOf(b)===coverB && coverB.textContent==='CC','stable rows with failed cover');
records.unshift({...records[0],title:'Group new',videoId:'testVIDEO11'});
await render();
check(visibleIds.join()===initialOrder+',testVIDEO11' && coverBounds(coverB)===bounds,'new videos appended');
records.shift();
await render();
side(b).parentNode.querySelector('b').click();
check(selected===b && checked.has(b),'title opens details');
coverB.click();
check(!checked.size && selected===b,'thumbnail deselect');
records.reverse();
$('#videos input').click();
check(checked.size===1 && !$('#deleteSelected').disabled,'partial selection');
$('#toggleSelect').click();
check(!checked.size && $('#videos input').hidden && toolCount()===1,'cancel selection');
check(coverBounds($('#toggleSelect'))===toggleBounds,'same position after closing');
$('#toggleSelect').click();
$('#videos input').click();
$('#selectAll').click();
check(checked.size===2 && !$('#downloadSelected').disabled && $('#selectAll').disabled,'filtered select all');
$('#clearAll').click();
check(!checked.size && selecting && $('#clearAll').disabled && !$('#selectAll').disabled && $('#downloadSelected').disabled && $('#deleteSelected').disabled,'clear without exiting');
$('#selectAll').click();
confirm=()=>false;
await $('#deleteSelected').onclick();
check(checked.size===2 && !!await readSession(sessionKey(groupA)),'cancel delete');
confirm=()=>true;
manualHold=true;
await $('#downloadSelected').onclick();
await until(()=>typeof manualHold==='function','batch active');
check(sessionStore.manualJobs.length===2 && $('#downloadSelected').dataset.action==='stop' && toolCount()===6,'only supported directions');
check(side(a).dataset.state==='running','both videos active');
await side(a).onclick();
check(sessionStore.manualJobs.length===1 && side(a).dataset.state==='idle' && side(b).dataset.state==='running','stop one video');
check($('#downloadSelected').dataset.action==='start','mixed selection resumes missing jobs');
await $('#downloadSelected').onclick();
check(sessionStore.manualJobs.length===2 && $('#downloadSelected').dataset.action==='stop','resume one stopped direction');
await $('#downloadSelected').onclick();
manualHold=false;
check(!sessionStore.manualJobs.length,'stop selected');
await $('#downloadSelected').onclick();
await until(()=>!sessionStore.manualJobs.length,'batch finish');
await loadJobs();
await refresh();
check(checked.size===2 && $('#downloadSelected').disabled,'completed selection');
check(side(a).disabled && side(b).dataset.state==='done','completed sidebar');
for(const s of [groupA,groupB]) check((await readSession(sessionKey(s))).rows.every(r=>r.translation),'group translated');
openRow(a);
await until(()=>data?.videoId===a,'erase detail loaded');
const firstKey=sessionKey(data);
const secondKey=variant(data)===variant(groupA)?sessionKey(groupC):sessionKey(groupA);
const originalRows=JSON.stringify(data.rows.map(({translation,...row})=>row));
const sendHistory=chrome.runtime.sendMessage;
chrome.runtime.sendMessage=async msg=>msg.type==='history-status'?undefined:sendHistory(msg);
confirm=()=>true;
await $('#eraseDirection').onclick();
check($('#batchNotice').textContent.includes('重新加载') && (await readSession(firstKey)).rows.every(r=>r.translation),'stale backend detected');
chrome.runtime.sendMessage=sendHistory;
confirm=()=>false;
await $('#eraseDirection').onclick();
check((await readSession(firstKey)).rows.every(r=>r.translation),'cancel erase');
confirm=()=>true;
await $('#eraseDirection').onclick();
const cleared=await readSession(firstKey);
check(cleared.complete && JSON.stringify(cleared.rows)===originalRows && side(a),'keep source and timing');
check(JSON.stringify((await readSession(secondKey)).rows)===JSON.stringify(groupC.rows),'legacy record untouched');
check($('#eraseDirection').disabled && !$('#manual').disabled && side(a).querySelector('.arc').style.strokeDashoffset==='100','summary reset');
manualHold=true;
await $('#manual').onclick();
await until(()=>typeof manualHold==='function','retranslate retained sources');
await $('#eraseDirection').onclick();
manualHold=false;
check(!sessionStore.manualJobs.length && !(await readSession(firstKey)).rows.some(r=>r.translation),'clear cancels active translation');
await $('#eraseSelected').onclick();
check(checked.size===2 && side(a) && side(b) && $('#eraseSelected').disabled,'batch retains records');
for (const s of [groupA,groupB,groupC]) {
  const saved=await readSession(sessionKey(s));
  check(saved.rows.length===4 && saved.rows.every((r,i)=>!r.translation && r.text===s.rows[i].text && r.start===s.rows[i].start),'originals unchanged');
}
check((await readSession(bulkKey)).rows.every(r=>r.translation),'unselected translations preserved');
const legacyRecord=await readSession(firstKey);
legacyRecord.terms=[{source:'LEGACY_TERM',kind:'term'}];
await transaction(['sessions'],'readwrite',store=>store.put(legacyRecord,firstKey));
modelTest='broken';
await $('#manual').onclick();
await until(()=>sessionStore.manualJobs[0]?.error,'bounded invalid JSON retries');
check(wire.map(p=>p.cues.length).join(',')==='4,4','only one retry');
check(wire.every(p=>!p.reference && !p.neighbors),'separate source and no neighbors after clearing');
check((await readSession(firstKey)).rows.every(r=>!r.translation),'never store invalid JSON');
check(!('terms' in await readSession(firstKey)),'legacy terms removed on save');
const usageTest=(await readSession(firstKey)).usage;
check(usageTest.requests===2 && usageTest.input===240 && usageTest.output===60 && usageTest.hits===180,'usage across retries');
await refresh();
check($('#usage summary').textContent.includes('300 Tokens'),'usage display');
check($('#usageDetails').textContent.includes('75.0%'),'cache hit rate');
check($('#usageDetails').textContent.includes('未命中输入 60') && $('#usageDetails').textContent.includes('平均每次 4.0 条'),'measured input and batch size');
const otherDirection=JSON.stringify(firstKey)===JSON.stringify(sessionKey(groupA))?groupC:groupA;
check(!(await readSession(sessionKey(otherDirection))).usage?.requests,'direction isolation');
await loadJobs();
modelTest='recover';
wire=[];
await side(b).onclick();
await until(()=>sessionStore.manualJobs.length===1,'automatic JSON recovery');
check(wire.map(p=>p.cues.length).join(',')==='4,4','recover on sole retry');
check((await readSession(sessionKey(groupB))).rows.every(r=>r.translation),'recovered after bad response');
modelTest='';
await loadJobs();
await refresh();
await $('#downloadSelected').onclick();
await until(()=>!sessionStore.manualJobs.length,'translate after clearing');
await loadJobs();
await refresh();
check(side(a).disabled && side(b).disabled,'translated again');
openRow(a);
await until(()=>data?.videoId===a,'completed video details');
check(!$('#lines button') && !$('#retryLine') && $('#lines section a') && $('#manual').disabled,'timestamps retained without single-line actions');
await $('#deleteSelected').onclick();
check(!(await summaries()).some(s=>s.title.startsWith('Group')) && !!await readSession(bulkKey),'delete scoped');
check(checked.size===0 && toolCount()===1,'selection cleanup');
for (const s of [groupA,groupB,groupC]) check(!await readSession(sessionKey(s)),'all language data removed');
check(!side(a) && !side(b),'deleted video cards removed');
await saveSession(groupA);
await saveSession(groupC);
await refresh();
await $('#remove').onclick();
check(!side(a) && !await readSession(sessionKey(groupA)) && !await readSession(sessionKey(groupC)),'detail deletion removes entire video');
check(!!await readSession(bulkKey) && await readKey()==='fake','unrelated data intact');
// Exercise Chrome's real offscreen sizing and scroll anchoring on a long list.
const longList=await readSession(bulkKey);
longList.rows[60].translation='旧译文'.repeat(35);
await saveSession(longList);
query.value=bulk.videoId;
query.oninput();
await refresh();
await until(()=>data?.videoId===bulk.videoId && data.rows[60].translation===longList.rows[60].translation,'long history loaded');
const lines=$('#lines');
const settle=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
const topOf=el=>el.getBoundingClientRect().top;
const stable=(el,y,label)=>check(el.isConnected && Math.abs(topOf(el)-y)<2,label+' '+y+' -> '+topOf(el));
const focusCue=async el=>{
  el.scrollIntoView({block:'start'});
  await settle();
  lines.scrollTop+=topOf(el)-topOf(lines)-28;
  await settle();
  check(topOf(el)>=topOf(lines) && topOf(el)<lines.getBoundingClientRect().bottom,'cue visible');
};
const target=lines.children[60],neighbor=lines.children[61];
await focusCue(target);
const originalY=topOf(target);
longList.rows[60].translation='译Line 60';
await saveSession(longList);
await refresh();
await settle();
stable(target,originalY,'background update retained position');
check(lines.children[61]===neighbor,'reuse DOM nodes');
check(target.querySelector('strong').textContent==='译Line 60','replace only translation');
const reading=lines.children[24];
await focusCue(reading);
const readingY=topOf(reading);
const background=await readSession(bulkKey);
background.rows[23].translation='背景译文'.repeat(30);
await saveSession(background);
await refresh();
await settle();
stable(reading,readingY,'background resize above viewport');
$('#query').value='no-such-line';
$('#query').oninput();
check(lines.querySelector('.empty') && !lines.querySelector('section'),'empty result');
$('#query').value='';
$('#query').oninput();
check(lines.children.length===93 && lines.scrollTop===0,'restore full results');
const missingRows=await readSession(bulkKey);
for(const row of missingRows.rows) delete row.translation;
await saveSession(missingRows);
await refresh();
$('#filter button[value=missing]').click();
const leaving=lines.children[30],remaining=leaving.nextElementSibling;
await focusCue(leaving);
const remainingY=topOf(remaining);
missingRows.rows[30].translation='已翻译';
await saveSession(missingRows);
await refresh();
await settle();
check(!leaving.isConnected && lines.children.length===92,'translated cue leaves missing filter');
stable(remaining,remainingY,'next remaining cue holds position');
})(uiApi,()=>false);
const popupFrame=document.createElement('iframe');
popupFrame.width=476;
popupFrame.height=600;
document.body.append(popupFrame);
const panel=popupFrame.contentDocument;
panel.open();
panel.write('<!doctype html><style>'+${JSON.stringify(source('ui.css')+source('popup.css'))}+'</style>'+${JSON.stringify(source('popup.html').split('<header>')[1].split('<script')[0].replace(/^/,'<header>'))});
panel.close();
panel.querySelector('form').inert=false;
check(!panel.querySelector('.languages select') && panel.querySelector('.languages').textContent.includes('简体中文'),'fixed language pair');
const popupId='popupTEST01',popupKey=sessionKey({videoId:popupId,...fixedDirection});
const popupTab={id:87,active:true,title:'Popup test - YouTube',url:'https://www.youtube.com/watch?v='+popupId};
let poll,ccReady=false;
api.tabs.get=async id=>id===87?popupTab:null;
let attached=false;
api.scripting={executeScript:async opts=>{if(opts.files.includes('captions.js')) attached=true;},insertCSS:async()=>{}};
api.tabs.sendMessage=async(id,msg)=>{
  if (!attached) throw Error('old tab');
  if (msg.type==='cc-probe') return true;
  return ccReady?{videoId:popupId,track:bulk.track,rows:bulk.rows.slice(0,4)}:null;
};
const popupApi={...api,tabs:{query:async()=>[popupTab]},runtime:{sendMessage:msg=>new Promise(resolve=>handle(msg,{url:'popup.html'},resolve))}};
(function(document,chrome,setInterval){
${source('task.js')}
${source('download.js')}
})(panel,popupApi,fn=>{poll=fn;});
const download=panel.getElementById('download');
await until(()=>!download.disabled,'popup available before playback');
check(download.offsetLeft>panel.querySelectorAll('.languages strong')[1].offsetLeft && download.offsetLeft<panel.querySelector('.languages label').offsetLeft,'popup language action');
await download.onclick();
check(attached && panel.getElementById('downloadNotice').textContent.includes('CC') && !await readSession(popupKey),'missing CC avoids empty history');
ccReady=true;
manualHold=true;
await download.onclick();
await until(()=>typeof manualHold==='function','popup created download');
check(download.dataset.state==='running' && (await readSession(popupKey)).title==='Popup test','new video popup stop state');
await download.onclick();
check(!sessionStore.manualJobs.length && manualSignal.aborted,'popup stop cancels shared task');
manualHold=false;
const savedPopup=await readSession(popupKey);
savedPopup.rows[0].translation='已缓存';
await saveSession(savedPopup);
await poll();
check(!download.disabled && download.querySelector('.arc').style.strokeDashoffset==='75','popup shows quarter progress');
await historyMessage('manual-start',popupKey);
await until(()=>!sessionStore.manualJobs.length,'resume via history');
await poll();
check((await readSession(popupKey)).rows[0].translation==='已缓存' && download.disabled && download.dataset.state==='done' && download.querySelector('.arc').style.strokeDashoffset==='0','popup sees completion');
const tabs=[...panel.querySelectorAll('.tabs button')];
const scene=panel.querySelector('.scene');
const positions=()=>[scene,...tabs].map(t=>[t.offsetLeft,t.offsetTop,t.offsetWidth,t.offsetHeight].join(',')).join('|');
const initialTabs=positions();
check(tabs.length===3 && scene.getBoundingClientRect().bottom<=tabs[0].getBoundingClientRect().top,'tabs below preview');
for (const theme of ['light','dark']) {
  panel.documentElement.dataset.theme=theme;
  for (const active of tabs) {
    for (const t of tabs) {
      t.setAttribute('aria-pressed',String(t===active));
      panel.getElementById(t.getAttribute('aria-controls')).hidden=t!==active;
    }
    const other=tabs.find(t=>t!==active);
    const css=t=>panel.defaultView.getComputedStyle(t);
    check(positions()===initialTabs,'tab position changed '+active.id);
    check(css(active).backgroundColor!==css(other).backgroundColor && css(active).color!==css(other).color,'active tab contrast '+theme);
    check(scene.offsetHeight>=168 && css(scene).visibility==='visible','preview visibility '+active.id);
  }
}
panel.getElementById('preferences').inert=false;
check(!panel.querySelector('[name=translationEngine],[name=translationMode]'),'removed old choices');
for (const name of ['contextMode','preloadMode']) {
  const labels=[...panel.getElementsByName(name)].map(input=>input.parentNode.textContent.trim());
  check(labels.join(',')==='关闭,局部,全部','three presets '+name);
}
panel.getElementById('contextGlobal').click();
panel.getElementById('preloadFull').click();
check(panel.querySelectorAll('.preset input:checked').length===2,'independent context and preload');
check(panel.body.scrollWidth<=476 && panel.body.scrollHeight<=600,'AI popup overflow '+panel.body.scrollWidth+'x'+panel.body.scrollHeight);
report('BROWSER_TEST_PASS');
})(api,fn=>{run=fn});
</script>`);
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
const executable=process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser=spawn(executable,['--headless','--disable-extensions','--disable-background-networking',
 '--no-first-run','--user-data-dir='+directory,
 'http://127.0.0.1:'+server.address().port+'/watch?v=testVIDEO01'],{stdio:['ignore','pipe','ignore'],timeout:25000});
try {
 const status=await Promise.race([result,once(browser,'exit').then(()=> 'Chrome closed')]);
 if(status!=='BROWSER_TEST_PASS')throw Error(status);
 const piStatus=await Promise.race([piResult,once(browser,'exit').then(()=> 'Pi worker timed out')]);
 if(piStatus!=='ok')throw Error(piStatus);
 console.log('Pi Durable IndexedDB reopen, receipt replay and ack, parallel usage, isolation, delete, both subtitle skills, streaming, retry limit, cancellation and API errors PASS');
 console.log('History without line actions, row reuse, scrolling, background updates and filtering PASS');
 console.log('Chrome capture, serial background batches, urgent playback, saved neighbors, cancellation, resume and multi-select PASS');
} finally {
 browser.kill();
 server.close();
}
