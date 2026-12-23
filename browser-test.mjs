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
  wire.push(prompt);
  const ids=prompt.groups.flatMap(g=>g.cues.map(c=>c.id));
  const content=modelTest==='broken' || wire.length===1 ? '{"0":"truncated' :
    JSON.stringify({translations:ids.map(id=>({id,text:'恢复'+id}))});
  return {usage:{prompt_tokens:120,completion_tokens:30,prompt_cache_hit_tokens:90},reason:'stop',content};
}});
let hold,manualHold,manualSignal,partialOnce;
let contextOptions={},receivedContext;
async function translateRows(key,language,rows,indices,count,source,signal,metadata) {
 receivedContext=[count,metadata];
 check(key==='fake','key');
 check(source==='English' && language==='简体中文','only English to Simplified Chinese');
 requests.push(indices.length);
 if (modelTest) return wireTranslate(key,language,rows,indices,count,source,signal,metadata);
 if(partialOnce) {
   partialOnce=false;
   throw Object.assign(Error('译文缺失'),{format:true,partial:new Map([[indices[0],'保留译文']])});
 }
 if (manualHold && indices.length>1) {
   manualSignal=signal;
   await new Promise((resolve,reject)=>{
     manualHold=resolve;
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
 storage:{session:{get:async d=>({...d,...sessionStore}),set:async d=>Object.assign(sessionStore,d)},local:{get:async d=>({...d,language,sourceLanguage,enabled:true,...contextOptions})},onChanged:{addListener(){}}}};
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
     check(data.result.length===1 && index.result.length===1 && index.result[0].done===3,'v3 combined');
     check(data.result[0].rows.map(r=>r.translation).join(',')==='第一句,第二句,补充','v3 timestamps');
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
const hydrated=await api.runtime.sendMessage({...input,hydrate:true,rows:[row]});
check(hydrated.cached.length===1 && hydrated.cached[0][0]===0 && requests.length===6,'hydrate without request');
language='한국어';
sourceLanguage='日本語';
check((await api.runtime.sendMessage(input)).translations[0]==='译Caption 0.' && requests.length===6,'ignore old language settings');
for (const track of ['ja||||','native:ko:Korean','en|||zh-Hans|']) {
  check((await api.runtime.sendMessage({...input,track})).stop,'reject non-English track');
}
contextOptions={contextEnabled:false,contextCount:17,translationMode:"minimal",translationEngine:"native"};
await api.runtime.sendMessage({type:'translate',videoId:input.videoId,title:'Sample',text:'Fresh',start:90000});
check(requests.length===7,'new request');
check(receivedContext[0]===0 && receivedContext.length===2,'playback context');
contextOptions={contextEnabled:true,contextCount:17,includeTranslations:false};
const live={type:'translate',videoId:input.videoId,title:'Sample',text:'live',start:100};
check((await api.runtime.sendMessage(live)).translation==='译live','live');
check(receivedContext[0]===50 && typeof receivedContext[1].onUsage==='function','source only');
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
const job=api.runtime.sendMessage({...live,start:5000});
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
const historyMessage=(type,key=bulkKey)=>new Promise(resolve=>handle({type,id:JSON.stringify(key)},{url:'history.html'},resolve));
await saveSession(bulk);
language='简体中文';
manualHold=true;
const first=requests.length;
check((await historyMessage('manual-start')).ok,'start');
await until(()=>typeof manualHold==='function','first manual batch');
check(alarm && requests[first]===40,'alarm + batch size');
const itemAt=i=>api.runtime.sendMessage({...input,videoId:bulk.videoId,items:[bulk.rows[i]],urgent:true});
const duplicate=itemAt(3);
check((await itemAt(91)).translations[0]==='译Line 91','other playback lane');
check(requests.length===first+2,'shared playback not duplicated');
const releaseFirst=manualHold;
manualHold=true;
releaseFirst();
check((await duplicate).translations[0]==='译Line 3','shared playback result');
await until(()=>typeof manualHold==='function','second manual batch');
check((await historyMessage('manual-stop')).ok && manualSignal.aborted,'stop abort');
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
const legacyRetry=await new Promise(resolve=>handle({type:'retry-line',id:JSON.stringify(sessionKey(groupC)),start:0,text:groupC.rows[0].text},{url:'history.html'},resolve));
check(legacyRetry.error && !sessionStore.manualJobs.length,'legacy retry blocked');
document.body.innerHTML=${JSON.stringify(source('history.html').split('<header>')[1].split('<script')[0]).replaceAll('</script','<\\/script')};
const listStyle=document.createElement('style');
listStyle.textContent=${JSON.stringify(source('ui.css')+source('history.css'))};
document.head.append(listStyle);
const uiApi={...api,runtime:{sendMessage:msg=>new Promise(resolve=>handle(msg,{url:'history.html'},resolve))}};
await (async function(chrome,confirm){
${source('history.js')}
await until(()=>data && visibleIds.length>2,'history loaded');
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
modelTest='broken';
await $('#manual').onclick();
await until(()=>sessionStore.manualJobs[0]?.error,'bounded invalid JSON retries');
check(wire.map(p=>p.groups.length).join(',')==='4,4','only one retry');
check(wire.every(p=>!p.reference),'reference separate from tasks');
check((await readSession(firstKey)).rows.every(r=>!r.translation),'never store invalid JSON');
const usageTest=(await readSession(firstKey)).usage;
check(usageTest.requests===2 && usageTest.input===240 && usageTest.output===60 && usageTest.hits===180,'usage across retries');
await refresh();
check($('#usage summary').textContent.includes('300 Tokens'),'usage display');
check($('#usageDetails').textContent.includes('75.0%'),'cache hit rate');
const otherDirection=JSON.stringify(firstKey)===JSON.stringify(sessionKey(groupA))?groupC:groupA;
check(!(await readSession(sessionKey(otherDirection))).usage,'direction isolation');
await loadJobs();
modelTest='recover';
wire=[];
await side(b).onclick();
await until(()=>sessionStore.manualJobs.length===1,'automatic JSON recovery');
check(wire.map(p=>p.groups.length).join(',')==='4,4','recover on sole retry');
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
await until(()=>data?.videoId===a,'retry target video');
const retryKey=sessionKey(data);
const untouchedKey=variant(data)===variant(groupA)?sessionKey(groupC):sessionKey(groupA);
const untouched=JSON.stringify(await readSession(untouchedKey));
const seeded=await readSession(retryKey);
seeded.rows[1].text=seeded.rows[0].text;
seeded.rows[1].translation='原有译文';
await saveSession(seeded);
await refresh();
const oneButton=()=>document.querySelectorAll('#lines .retryLine')[1];
check(getComputedStyle(oneButton()).opacity==='0','retry hidden until hover');
const startRequests=requests.length;
modelTest='broken';
await oneButton().onclick();
check((await readSession(retryKey)).rows[1].translation==='原有译文' && oneButton().parentNode.querySelector('output').textContent,'failure retains old value');
modelTest='';
hold=true;
contextOptions={translationMode:"minimal",translationEngine:"native"};
const pendingRetry=oneButton().onclick();
await until(()=>typeof hold==='function','retry request');
check(receivedContext[0]==='global','single-line default context');
check(oneButton().disabled,'disable duplicate retry');
check(!oneButton().closest('section').matches(':hover') && getComputedStyle(oneButton()).opacity==='1','busy retry stays visible without hover');
if (matchMedia('(prefers-reduced-motion:no-preference)').matches)
  check(getComputedStyle(oneButton().querySelector('svg')).animationName==='lineSpin','busy retry spins');
await oneButton().onclick();
hold();hold=false;
await pendingRetry;
check(getComputedStyle(oneButton()).opacity==='0','hide retry once finished');
const updated=await readSession(retryKey);
check(requests.slice(startRequests).join(',')==='1,1','only one request for each click');
check(updated.rows[1].translation==='译'+seeded.rows[1].text && !oneButton().disabled,'overwrite saved translation');
check(oneButton().parentNode.querySelector('strong').textContent===updated.rows[1].translation,'updated row rendered');
check(JSON.stringify(updated.rows.filter((_,i)=>i!==1))===JSON.stringify(seeded.rows.filter((_,i)=>i!==1)),'other rows intact');
check(JSON.stringify(await readSession(untouchedKey))===untouched,'other direction intact');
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
 console.log('Pi worker, both subtitle skills, streaming, retry limit, cancellation and API errors PASS');
 console.log('Chrome capture, cache, playback/manual sharing, stop, resume, recovery and history multi-select PASS');
} finally {
 browser.kill();
 server.close();
}
