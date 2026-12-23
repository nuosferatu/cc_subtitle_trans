import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const read = name => readFileSync('extension/'+name,'utf8');
const manifest = JSON.parse(read('manifest.json'));
// Chrome derives the unpacked extension ID from the bundled public key.
const fixedId=createHash('sha256').update(Buffer.from(manifest.key,'base64')).digest('hex')
  .slice(0,32).replace(/./g,c=>String.fromCharCode(97+parseInt(c,16)));
assert.equal(fixedId,'lkmelohkdeddenohelggiloombdiplpk');
read(manifest.action.default_popup);
const sizes=vm.runInNewContext(read('sizing.js')+'\nccSizes');
assert.equal(sizes(1187.5).translation,29);
assert.equal(sizes(800).source,12);
assert.equal(sizes(1284).source,20);
assert.equal(sizes(1284).translation,31);
for(let w=1;w<=2000;w++) {
  const raw=Math.min(36,Math.max(16,w*.024));
  assert.equal(sizes(w).translation,Math.round(raw));
  assert.equal(sizes(w).source,Math.max(12,Math.round(raw*.65)));
}
let connect;
let time=100, tick, listener, configure, calls=0, offline=false, enabled=true;
assert.deepEqual(manifest.permissions,['storage','scripting','alarms']);
assert.deepEqual(manifest.host_permissions,['https://api.deepseek.com/*','https://www.youtube.com/*']);
const chrome={
  storage:{local:{get:async d=>({...d,enabled})},onChanged:{addListener(fn){configure=fn}}},
  runtime:{id:'test',getURL:s=>s,onConnect:{addListener(fn){connect=fn;}},onMessage:{addListener(fn){listener=fn;}},async sendMessage(msg){
    calls++;
    return offline?{error:'网络连接失败',stop:false}:{translation:'译'+msg.text};
  }}
};
const nodes=[];
const makeNode=()=>{ const node={style:{},getBoundingClientRect:()=>({height:32}),append(...children){this.children=children;},contains(el){return this.children?.includes(el);},remove(){this.isConnected=false; this.parentNode=null}};
  nodes.push(node);
  return node;
};
let observeChange;
const events={};
class MutationObserver {
  constructor(fn){observeChange=fn;}
  observe(){}
  disconnect(){}
}
const classes=new Set();
const line={textContent:'A',getBoundingClientRect:()=>({width:200,height:20,top:400})};
const video={};
const bar={getBoundingClientRect:()=>({width:800,height:60,top:440})};
const topBar={getBoundingClientRect:()=>({width:800,height:40,top:0,bottom:40})};
const player={querySelector:selector=>selector==='video'?video:selector==='.ytp-chrome-top'?topBar:selector==='.ytp-chrome-bottom'?bar:null,querySelectorAll:()=>[line],classList:{contains:c=>classes.has(c),add:c=>classes.add(c),remove:c=>classes.delete(c)},
  getBoundingClientRect:()=>({width:800,height:500,bottom:500,top:0}),
  append(el){el.isConnected=true;el.parentNode=this}};
const location={pathname:'/watch',search:'?v=testVIDEO01'};
vm.runInNewContext(read('timeline.js')+'\n'+read('semantic.js')+'\n'+read('sizing.js')+'\n'+read('captions.js'),{
  chrome,devicePixelRatio:2,location,URLSearchParams,MutationObserver,ResizeObserver:class {observe(){} disconnect(){}},Date:{now:()=>time},setInterval(fn){tick=fn},
  document:{addEventListener(event,fn){events[event]=fn;},title:"Video test - YouTube",querySelector:()=>null,createElement:makeNode,getElementById:()=>player},getComputedStyle:()=>({lineHeight:'32px'})
});
const flush=()=>new Promise(resolve=>setImmediate(resolve));
async function play(value){
  line.textContent=value; tick(); time+=300;tick();await flush();
}
await flush();
const [overlay,translated,original]=nodes;
tick();
assert.deepEqual(overlay.children,[translated,original]);
assert.equal(original.textContent,'A');
assert.equal(translated.textContent,'翻译中...');
assert.ok(classes.has('oc-cc-active'));
assert.equal(calls,0);
await play('A'); assert.equal(translated.textContent,'译A');
assert.equal(original.textContent,'A');
assert.equal(translated.style.color,'#fab319');
configure({translationColor:{newValue:'#ffbb00'},sourceColor:{newValue:'#aaaaaa'},revision:{}},'local');
tick();
assert.equal(translated.style.color,'#ffbb00');
assert.equal(original.style.color,'#aaaaaa');
assert.equal(translated.textContent,'译A');
configure({uiTheme:{newValue:'light'}},'local');
tick();
assert.equal(translated.textContent,'译A');
assert.equal(calls,1);
assert.equal(overlay.style.flexDirection,'column');
assert.equal(original.style.fontFamily,'');
configure({translationFont:{newValue:'Songti SC'},sourceFont:{newValue:'Georgia'}},'local');
assert.equal(translated.style.fontFamily,'"Songti SC", system-ui, sans-serif');
assert.equal(original.style.fontFamily,'"Georgia", system-ui, sans-serif');
configure({sourceFont:{newValue:''}},'local');
assert.equal(original.style.fontFamily,'');
assert.match(translated.style.fontFamily,/Songti SC/);
assert.equal(calls,1);
assert.equal(overlay.style.bottom,'80px');
configure({backgroundAlpha:{newValue:0}},'local');
assert.equal(overlay.style.backgroundColor,'rgba(0, 0, 0, 0)');
assert.equal(overlay.style.bottom,'80px');
classes.add('ytp-autohide');tick();
assert.equal(overlay.style.bottom,'20px');
classes.delete('ytp-autohide');tick();
assert.equal(overlay.style.bottom,'80px');
configure({backgroundAlpha:{newValue:1}},'local');
assert.equal(overlay.style.backgroundColor,'rgba(0, 0, 0, 1)');
assert.equal(overlay.style.bottom,'80px');
classes.add('ytp-autohide');tick();
assert.equal(overlay.style.bottom,'20px');
classes.delete('ytp-autohide');
assert.equal(calls,1);
configure({positionEdge:{newValue:'top'},widthMode:{newValue:'manual'},widthPercent:{newValue:68}},'local');
assert.equal(overlay.style.top,'20px');
assert.equal(overlay.style.bottom,'');
assert.equal(overlay.style.width,'68%');
configure({avoidControls:{newValue:false},offsetPx:{newValue:41}},'local');
assert.equal(overlay.style.top,'41px');
configure({positionEdge:{newValue:'bottom'},widthMode:{newValue:'auto'}},'local');
assert.equal(overlay.style.top,'');
assert.equal(overlay.style.bottom,'41px');
assert.equal(overlay.style.width,'max-content');
configure({order:{newValue:'sourceFirst'},sourceSize:{newValue:'17'},translationSize:{newValue:'27'}},'local');
assert.equal(overlay.style.flexDirection,'column-reverse');
assert.equal(original.style.fontSize,'17px');
assert.equal(translated.style.fontSize,'27px');
configure({sourceSize:{newValue:'auto'}},'local');
assert.equal(original.style.fontSize,'12px');
assert.equal(translated.style.fontSize,'27px');
assert.equal(calls,1);
await play('B'); await play('A'); assert.equal(calls,2);
assert.equal(translated.textContent,'译A');
await play(''); assert.equal(overlay.isConnected,false);
assert.ok(!classes.has('oc-cc-active'));
line.textContent='C';tick();time+=300;tick();
line.textContent='C continued';observeChange([{target:line}]);await flush();
assert.equal(original.textContent,'C continued');
assert.equal(translated.textContent,'翻译中...');
location.search='?v=testVIDEO02';line.textContent='D';tick();await flush();
assert.equal(translated.textContent,'翻译中...');
offline=true;await play('D');assert.match(translated.textContent,/网络/);
time+=6000;await play('E');assert.equal(original.textContent,'E');assert.equal(calls,5);
enabled=false;configure({},'local');await flush();await play('F');assert.equal(calls,5);assert.ok(!classes.has('oc-cc-active'));
offline=false;
const send=chrome.runtime.sendMessage;
let fail=true;
chrome.runtime.sendMessage=msg=>{
  if (fail) {fail=false;throw Error('disconnected');}
  return send(msg);
};
enabled=true;
configure({enabled:{newValue:true}},'local');
await flush();
await play('F');
assert.match(translated.textContent,/正在重试/);
events.visibilitychange();
await flush();
assert.equal(translated.textContent,'译F');
let late;
chrome.runtime.sendMessage=()=>new Promise(resolve=>{late=resolve;});
await play('G');
chrome.runtime.sendMessage=send;
time+=36000;
events.resume();
await flush();
assert.equal(translated.textContent,'译G');
late({translation:'stale'});
await flush();
assert.equal(translated.textContent,'译G');
chrome.runtime.sendMessage=async()=>({stop:true,error:'Key'});
await play('H');
assert.equal(translated.textContent,'Key');
enabled=false;
configure({enabled:{newValue:false}},'local');
chrome.runtime.sendMessage=send;
enabled=true;
configure({enabled:{newValue:true}},'local');
await flush();
await play('H');
assert.equal(translated.textContent,'译H');
let disconnect,metrics;
const countBefore=calls;
connect({name:'cc-metrics',sender:{url:'popup.html'},postMessage:value=>metrics=value,
  onDisconnect:{addListener(fn){disconnect=fn;}}});
assert.equal(metrics.width,800);
assert.equal(metrics.ratio,2);
assert.equal(overlay.style.fontSize,'19px');
configure({offsetPx:{newValue:23}},'local');
assert.equal(original.textContent,'H');
assert.equal(translated.textContent,'译H');
assert.equal(calls,countBefore);
await play('I');
assert.equal(translated.textContent,'译I');
disconnect();
assert.equal(translated.textContent,'译I');
let brokenCalls=0;
chrome.runtime.sendMessage=async msg=>msg.text==='Broken' && ++brokenCalls<=2 ?
  {format:true,error:'译文缺失'} : send(msg);
await play('Broken');
time+=300;tick();await flush();
time+=5000;tick();await flush();
assert.equal(brokenCalls,2);
assert.equal(translated.textContent,'译文缺失');
await play('Next');
assert.equal(translated.textContent,'译Next');
await play('Broken');
assert.equal(translated.textContent,'译Broken');
chrome.runtime.sendMessage=send;
listener({type:'removed',videoIds:['testVIDEO01']});
await play('Still playing');
assert.equal(translated.textContent,'译Still playing');
const beforeDelete=calls;
listener({type:'removed',videoIds:['testVIDEO03','testVIDEO02']});
await play('After deletion');
time+=60000;tick();await flush();
assert.equal(calls,beforeDelete);
assert.equal(overlay.isConnected,false);
location.search='?v=testVIDEO04';
await play('Other video');
assert.equal(translated.textContent,'译Other video');
console.log('Wake, lost messages, manual restart and deletion pause PASS');

let saved = {}, closed = 0;
const opened=[];
const popupChrome = {
  runtime:{getURL:path=>'extension://'+path,sendMessage:async ()=>({ok:opened.length>0})},
  tabs:{create:async opts=>opened.push(opts)},
  storage:{session:{get:async()=>({})},onChanged:{addListener(){}},local:{get:async defaults=>({...defaults,...saved}),set:async data=>{Object.assign(saved,data);}}}
};
async function popup(){
  const nodes = {};
  const element = ()=>({style:{setProperty(){}},offsetHeight:60,offsetWidth:150,children:[],value:'',append(child){this.children.push(child);},
    replaceChildren(){this.children=[];},focus(){},setAttribute(){},querySelector(){return get("feedback")}});
  const get = key=>nodes[key]??=element();
  get('preferences').inert=true;
  get('key').type='password';
  const context=vm.createContext({devicePixelRatio:2,chrome:popupChrome,window:{close(){closed++;}},document:{
    querySelector:get,getElementById:get,createElement:element
  }});
  vm.runInContext(read('semantic.js')+'\n'+read('cache.js')+'\n'+read('settings.js')+'\n'+read('sizing.js')+'\n'+read('popup.js'),context);
  await flush();
  vm.runInContext("openTranslations=async()=>({});transaction=async()=>null;loadPreferences()",context);
  await flush();
  return nodes;
}
assert.equal(manifest.name,'CC 字幕翻译');
for (const [size,file] of Object.entries(manifest.action.default_icon)) {
  const png=readFileSync('extension/'+file);
  assert.equal(png.readUInt32BE(16),Number(size));
  assert.equal(png.readUInt32BE(20),Number(size));
}
assert.ok(!read('popup.html').includes('自动识别'));
assert.match(read('popup.html'),/id="widthPercent" min="40" max="90"/);
const historyLabels=vm.runInNewContext(read('cache.js')+'\n'+read('history.js').split('async function render()')[0]+'\n({directionLabel,variant})');
const direction={videoId:'testVIDEO01',sourceLanguage:'English',language:'简体中文'};
for (const track of ['live','en|asr|||','en||English CC||','native:en:English']) {
  const item={...direction,track};
  assert.equal(historyLabels.directionLabel(item),'英文 → 简体中文');
  assert.equal(historyLabels.variant(item),historyLabels.variant(direction));
}
const panel = await popup();
assert.equal(panel.enabled.checked,false);
assert.doesNotMatch(read('popup.html'),/id="(sourceLanguage|language)"/);
assert.match(read('popup.html'),/英文.*简体中文/);
assert.equal(panel.resetStyle.hidden,true);
panel.layoutTab.onclick();
assert.equal(panel.offsetPx.value,20);
assert.equal(panel.resetLayout.hidden,true);
panel.offsetPx.value='21';
await panel.offsetPx.oninput();
assert.equal(panel.resetLayout.hidden,false);
panel.offsetPx.value='20';
await panel.offsetPx.oninput();
assert.equal(panel.resetLayout.hidden,true);
panel.styleTab.onclick();
assert.deepEqual(saved,{offsetPx:20});
assert.ok(!read('popup.html').includes('id="save"'));
assert.equal(panel.contextGlobal.checked,true);
panel.contextNone.checked=true;
await panel.contextNone.onchange();
assert.equal(saved.contextMode,'none');
assert.equal(panel.translationSample.textContent,'起风了。');
panel.enabled.checked=true;
await panel.enabled.onchange();
assert.equal(saved.enabled,true);
saved.sourceLanguage='日本語';
saved.language='한국어';
const previous=await popup();
assert.equal(previous.enabled.checked,true);
assert.equal(previous.sourceSample.textContent,"It's windy.");
assert.equal(previous.translationSample.textContent,'起风了。');
assert.equal(panel.translationColor.value,'#fab319');
assert.equal(panel.translationSample.style.color,'#fab319');
panel.translationColor.value='#ffbb00';
await panel.translationColor.oninput();
panel.sourceColor.value='#eeeeee';
await panel.sourceColor.oninput();
assert.equal(panel.sourceSize.value,'auto');
assert.equal(panel.order.value,'translationFirst');
assert.equal(panel.translationFont.value,'');
assert.equal(panel.sourceCustom.hidden,true);
panel.translationFont.value='Songti SC';
await panel.translationFont.onchange();
panel.sourceFont.value='@custom';
panel.sourceFont.onchange();
assert.equal(panel.sourceCustom.hidden,false);
panel.sourceCustom.value='  Courier New  ';
await panel.sourceCustom.oninput();
panel.sourceSize.value='17';
await panel.sourceSize.onchange();
panel.translationSize.value='27';
await panel.translationSize.onchange();
panel.order.value='sourceFirst';
await panel.order.onchange();
assert.equal(panel.preloadLocal.checked,true);
panel.preloadOff.checked=true;
await panel.preloadOff.onchange();
assert.equal(saved.preloadMode,'off');
assert.equal(panel.alphaValue.textContent,'50%');
panel.backgroundAlpha.value='0.35';
panel.backgroundAlpha.oninput();
assert.equal(panel.alphaValue.textContent,'35%');
assert.equal(panel.preview.style.backgroundColor,'rgba(0, 0, 0, 0.35)');
assert.equal(panel.preview.style.flexDirection,'column-reverse');
assert.equal(panel.sourceSample.style.fontSize,'17px');
assert.match(panel.sourceSample.style.fontFamily,/Courier New/);
assert.equal(panel.translationSample.style.color,'#ffbb00');
panel.enabled.checked=true;
await panel.enabled.onchange();
assert.equal(saved.enabled,true);

assert.equal(closed,0);
const restored=await popup();
assert.equal(restored.contextNone.checked,true);
restored.contextGlobal.checked=true;
await restored.contextGlobal.onchange();
assert.equal(saved.contextMode,'global');
assert.equal(restored.sourceSample.textContent,"It's windy.");
assert.equal(restored.translationFont.value,'Songti SC');
assert.equal(restored.sourceFont.value,'@custom');
assert.equal(restored.sourceCustom.value,'Courier New');
assert.equal(restored.sourceCustom.hidden,false);
assert.equal(restored.sourceSize.value,'17');
assert.equal(restored.translationSize.value,'27');
assert.equal(restored.order.value,'sourceFirst');
assert.equal(restored.preloadOff.checked,true);
const prior=saved;
saved={contextMode:'local'};
assert.equal((await popup()).contextLocal.checked,true);
for (const preloadMode of ['few','many']) {
  saved={preloadMode,preload:false};
  assert.equal((await popup()).preloadLocal.checked,true);
}
saved={preloadCount:0,preload:false,contextCount:0};
const legacy=await popup();
assert.equal(legacy.contextNone.checked,true);
assert.equal(legacy.preloadOff.checked,true);
saved={fullSpeed:true,preload:true,preloadCount:37,contextEnabled:false,contextCount:12,keyVersion:123};
const ai=await popup();
assert.equal(ai.preloadFull.checked,true);
ai.key.value='fixture-key';
ai.moreTab.onclick();
assert.equal(ai.resetAI.hidden,false);
await ai.resetAI.onclick();
assert.equal(ai.key.value,'fixture-key');
assert.equal(ai.resetAI.hidden,true);
assert.equal(ai.contextGlobal.checked,true);
assert.equal(ai.preloadLocal.checked,true);
assert.equal(saved.keyVersion,123);
assert.doesNotMatch(read('popup.html'),/translationEngine|translationMode/);
saved=prior;
assert.equal(restored.alphaValue.textContent,'35%');
assert.equal(restored.widthRow.hidden,true);
restored.widthMode.value='manual';
await restored.widthMode.onchange();
assert.equal(restored.widthRow.hidden,false);
restored.widthPercent.value='75';
await restored.widthPercent.oninput();
assert.equal(restored.preview.style.width,'75%');
restored.positionEdge.value='top';
await restored.positionEdge.onchange();
restored.offsetPx.value='56';
await restored.offsetPx.oninput();
restored.avoidControls.checked=false;
await restored.avoidControls.onchange();
assert.equal(restored.avoidRow.hidden,true);
assert.equal(restored.openSettings,undefined);
restored.moreTab.onclick();
restored.revealKey.onclick();
assert.equal(restored.key.type,'text');
restored.revealKey.onclick();
assert.equal(restored.key.type,'password');
restored.revealKey.onclick();
assert.equal(opened.length,0);
assert.equal(restored.preferences.hidden,false);
restored.layoutTab.onclick();
assert.equal(restored.layout.hidden,false);
assert.equal(restored.key.type,'password');
assert.equal(restored.preferences.hidden,true);
await restored.history.onclick();
assert.equal(opened[0].url,'extension://history.html');
assert.equal(opened[0].type,undefined);
await restored.history.onclick();
assert.equal(opened.length,2);
assert.equal(closed,2);
const reopened=await popup();
assert.equal(reopened.positionEdge.value,'top');
assert.equal(reopened.offsetPx.value,56);
assert.equal(reopened.avoidControls.checked,false);
assert.equal(reopened.preview.style.width,'75%');
assert.equal(restored.sourceColor.value,'#eeeeee');
assert.equal(restored.translationColor.value,'#ffbb00');
reopened.layoutTab.onclick();
assert.equal(reopened.resetStyle.hidden,true);
assert.equal(reopened.resetLayout.hidden,false);
await reopened.resetLayout.onclick();
assert.equal(reopened.resetLayout.hidden,true);
assert.equal(saved.offsetPx,20);
assert.equal(saved.positionEdge,'bottom');
assert.equal(saved.widthMode,'auto');
assert.equal(saved.widthPercent,80);
assert.equal(saved.avoidControls,true);
assert.equal(saved.translationSize,'27');
reopened.offsetPx.value='67';
await reopened.offsetPx.oninput();
reopened.styleTab.onclick();
reopened.preview.offsetHeight=500;
reopened.sourceSize.value='48';
await reopened.sourceSize.onchange();
assert.equal(reopened.sourceSample.style.fontSize,'48px');
assert.equal(reopened.resetStyle.hidden,false);
await reopened.resetStyle.onclick();
assert.equal(reopened.resetStyle.hidden,true);
assert.equal(saved.offsetPx,67);
assert.equal(saved.sourceSize,'auto');
assert.equal(reopened.sourceSample.style.fontSize,'13px');
popupChrome.storage.local.set=async()=>{throw Error('write failed');};
await restored.backgroundAlpha.oninput();
assert.equal(closed,2);
assert.match(restored.error.textContent,/保存失败/);
assert.equal(reopened.sourceSample.textContent,'Go!');
let reportWidth,lastPreview;
popupChrome.tabs.query=async()=>[{id:42}];
popupChrome.tabs.connect=()=>({onDisconnect:{addListener(){}},onMessage:{addListener(fn){reportWidth=fn;}},
  postMessage(data){lastPreview=data.sample;}});
const livePanel=await popup();
reportWidth({width:1200,ratio:2});
assert.equal(livePanel.translationSample.style.fontSize,'29px');
assert.equal(livePanel.sourceSize.children[0].textContent,'自动（19px）');
reportWidth({width:1284,ratio:2.5});
assert.equal(livePanel.translationSample.style.fontSize,'31px');
assert.equal(livePanel.sourceSample.style.fontSize,'20px');
assert.equal(livePanel.preview.style.zoom,'1.25');
assert.equal(lastPreview,undefined);
livePanel.moreTab.onclick();
assert.equal(lastPreview,undefined);
livePanel.layoutTab.onclick();
assert.equal(lastPreview,undefined);
console.log('Popup PASS');

let captureTrack;
const timeline=vm.runInNewContext(read('timeline.js')+'\nccTimeline',{
  document:{addEventListener(name,fn){captureTrack=fn;}}
});
const sample=JSON.stringify({events:Array.from({length:80},(_,i)=>({
  tStartMs:i*2000,dDurationMs:1800,segs:[{utf8:'Caption '+i+'.'}]
}))});
const rows=timeline.parse(sample);
for (const size of [1,2,7,20,37,50]) {
  const done = new Set();
  for (;;) {
    const batch = timeline.plan(rows,0,done,{count:size});
    if (!batch.length) break;
    assert.ok(batch.length <= (done.size ? 20 : 1));
    batch.forEach(i=>done.add(i));
  }
  assert.equal(done.size,size);
  const threshold = Math.ceil(size/2);
  assert.equal(timeline.plan(rows,threshold-1,done,{count:size,refill:false,rate:0.25}).length,0);
  assert.ok(timeline.plan(rows,threshold,done,{count:size,refill:false}).length>0);
}
const buffered=n=>new Set(Array.from({length:n},(_,i)=>i));
const planned=(n,options={})=>timeline.plan(rows,0,buffered(n),{count:50,...options}).length;
assert.deepEqual([0,1,3,6,11,21].map(n=>planned(n)),[1,1,3,5,10,20]);
assert.deepEqual([0.5,1,2,4].map(rate=>planned(16,{rate})),[20,10,5,3]);
assert.equal(planned(3,{ms:1000}),1);
assert.equal(planned(21,{count:23}),2);
assert.equal(planned(12,{count:20,refill:false,rate:5}),1);
const fast=timeline.observeLatency(undefined,{modelMs:1400,modelCues:5});
const slow=timeline.observeLatency(undefined,{modelMs:9000,modelCues:5});
assert.equal(timeline.observeLatency(slow,{cached:[1]}),slow);
assert.equal(timeline.observeLatency(fast,{modelMs:0,modelCues:1}),fast);
assert.ok(timeline.observeLatency(slow,{modelMs:1400,modelCues:5})>fast);
assert.deepEqual([fast,3000,slow].map(latency=>planned(8,{latency})),[10,5,3]);
assert.equal(planned(0,{latency:fast}),1);
assert.equal(planned(2,{latency:fast}),1);
assert.equal(planned(8,{latency:slow,rate:2}),1);
assert.equal(planned(11,{latency:slow,count:20,refill:false,rate:2}),1);
assert.equal(planned(11,{latency:fast,count:20,refill:false,rate:2}),0);
const gap=buffered(35);
gap.delete(1);
assert.deepEqual([...timeline.plan(rows,0,gap,{fullSpeed:true})],[1]);
gap.delete(0);
assert.deepEqual([...timeline.plan(rows,0,gap,{fullSpeed:true})],[0]);
const episode=Array.from({length:850},(_,i)=>({start:i*1000,end:(i+1)*1000,text:'Cue '+i}));
const fullPlan=(ready,extra={})=>timeline.plan(episode,0,buffered(ready),{fullSpeed:true,...extra});
assert.deepEqual([0,4,5,14,15,30,60,120,240].map(n=>fullPlan(n).length),[1,1,5,5,10,20,50,100,200]);
assert.equal(fullPlan(240,{rate:2}).length,100);
assert.equal(fullPlan(240,{latency:9000}).length,50);
assert.equal(fullPlan(240,{cap:80}).length,80);
assert.equal(fullPlan(15,{pending:new Set(fullPlan(15))}).length,0);
const waitingIds=new Set(fullPlan(240));
const secondWave=fullPlan(240,{pending:waitingIds});
assert.equal(secondWave.length,0);
assert.deepEqual([...timeline.plan(episode,740,buffered(240),{fullSpeed:true,pending:waitingIds})],[740]);
assert.equal(fullPlan(240,{count:20,fullSpeed:false}).length,0);
const slowRows=rows.map((r,i)=>({...r,start:i*30000,end:(i+1)*30000}));
assert.equal(timeline.plan(slowRows,0,buffered(2),{fullSpeed:true}).length,50);
const longRows=rows.map(r=>({...r,text:'a'.repeat(1500)}));
assert.equal(timeline.plan(longRows,0,buffered(21),{fullSpeed:true}).length,12);
const known=new Set([0,6,39,68,73]);
const order=[];
for (;;) {
  const batch=timeline.plan(rows,67,known,{count:4,fullSpeed:true});
  if (!batch.length) break;
  assert.ok(batch.length<=200);
  order.push(...batch);
  for (const i of batch) known.add(i);
}
assert.deepEqual(order,Array.from({length:80},(_,i)=>(i+67)%80).filter(i=>![0,6,39,68,73].includes(i)));
assert.deepEqual([...timeline.plan(rows,80,new Set([0,1]),{fullSpeed:true})].slice(0,2),[2,3]);
const tailDone=new Set([74,75,76,77,78,79,72]);
const reversePlan=pending=>[...timeline.plan(rows,74,tailDone,{fullSpeed:true,cap:3,pending})];
assert.deepEqual(reversePlan(),[70,71,73]);
assert.deepEqual(reversePlan(new Set([70,71,73])),[]);
for (const id of [70,71,73]) tailDone.add(id);
assert.deepEqual(reversePlan(),[67,68,69]);
assert.equal(timeline.indexAt(rows,1799),0);
assert.equal(timeline.indexAt(rows,1800),1);
assert.equal(timeline.indexAt(rows,2000),1);
assert.equal(timeline.indexAt(rows,160000),80);
assert.equal(timeline.parse('WEBVTT\n\n00:00:02.500 --> 00:00:04.000\nHello')[0].start,2500);
assert.ok(timeline.matches('Caption begins now','Previous line Caption'));
assert.ok(!timeline.matches('Bonjour','Hello'));
assert.equal(timeline.parse(JSON.stringify({events:[
  {tStartMs:100,dDurationMs:5000,segs:[{utf8:'one'}]},
  {tStartMs:200,dDurationMs:1,segs:[{utf8:'\n'}]},
  {tStartMs:600,dDurationMs:1000,segs:[{utf8:'two'}]}
]}))[0].end,600);
let adjustPlayback;
let sequence=[],inflight=0,hold,finish,ccOn=true,malformed=false;
const mockChrome={
  storage:{local:{get:async d=>({...d,enabled:true})},onChanged:{addListener(fn){adjustPlayback=fn;}}},
  runtime:{id:'test',getURL:s=>s,onConnect:{addListener(fn){connect=fn;}},onMessage:{addListener(){}},async sendMessage(msg){
    if (msg.type==='translate') return {translation:'fallback'};
    assert.equal(msg.type,'batch');
    assert.equal(++inflight,1);
    sequence.push([msg.items[0].start/2000,msg.items.length]);
    if (hold) await new Promise(resolve=>{finish=resolve;});
    inflight--;
    if (malformed) {malformed=false;return {format:true,error:'译文格式异常'};}
    return {translations:msg.items.map(item=>'译'+item.text)};
  }}
};
const trackPlayer={...player,querySelector(selector){
  if(selector==='video')return video;
  if(selector==='.ytp-subtitles-button')return {getAttribute:()=>String(ccOn)};
  return bar;
}};
const fixture={
  chrome:mockChrome,ccTimeline:timeline,location:{pathname:'/watch',search:'?v=testVIDEO01'},
  URLSearchParams,MutationObserver,ResizeObserver:class{observe(){} disconnect(){}},
  Date:{now:()=>time},setInterval(fn){tick=fn},getComputedStyle:()=>({lineHeight:'32px'}),
  document:{title:'Example',querySelector:()=>null,createElement:makeNode,getElementById:()=>trackPlayer}
};
const trackNotice=()=>captureTrack({detail:JSON.stringify({videoId:'testVIDEO01',track:'en',body:sample})});
trackNotice();
vm.runInNewContext(read('semantic.js')+'\n'+read('sizing.js')+'\n'+read('captions.js'),fixture);
const [box,upper,lower]=nodes.slice(-3);
function seek(index){
  video.currentTime=index*2;
  line.textContent='Caption '+index+'.';
  tick();
}
await flush();
seek(0);
assert.equal(upper.textContent,'翻译中...');
await flush();
assert.deepEqual(sequence,[[0,1],[1,1],[2,1],[3,3],[6,5],[11,9]]);
video.currentTime=1.81;
tick();
assert.equal(box.isConnected,false);
video.currentTime=2.01;
tick();
assert.equal(upper.textContent,'译Caption 1.');
seek(1);
assert.equal(upper.textContent,'译Caption 1.');
assert.equal(lower.textContent,'Caption 1.');
seek(9);
await flush();
assert.equal(sequence.length,6);
seek(10);
await flush();
assert.deepEqual(sequence.slice(-2),[[20,5],[25,5]]);
hold=true;
seek(40);
assert.deepEqual(sequence.at(-1),[40,1]);
seek(60);
assert.equal(upper.textContent,'翻译中...');
hold=false;
finish();
await flush();
assert.deepEqual(sequence.slice(-6),[[60,1],[61,1],[62,1],[63,3],[66,5],[71,9]]);
assert.equal(upper.textContent,'译Caption 60.');
seek(1);
assert.equal(upper.textContent,'译Caption 1.');
ccOn=false;
tick();
assert.equal(box.isConnected,false);
ccOn=true;
video.currentTime=3.9;
line.textContent='';
tick();
assert.equal(box.isConnected,false);
malformed=true;
seek(31);
await flush();
time+=300;tick();await flush();
assert.equal(upper.textContent,'译Caption 31.');
assert.deepEqual(sequence.slice(-7),[[31,1],[31,1],[32,1],[33,1],[34,3],[37,5],[43,8]]);
seek(36);
assert.equal(upper.textContent,'译Caption 36.');
adjustPlayback({preload:{newValue:false}},'local');
const before=sequence.length;
seek(56);
await flush();
assert.deepEqual(sequence.slice(before),[[56,1]]);
adjustPlayback({preload:{newValue:true},preloadCount:{newValue:4}},'local');
tick();
await flush();
assert.deepEqual(sequence.slice(before),[[56,1],[57,1],[58,1],[59,1]]);
const fullBefore=sequence.length;
adjustPlayback({fullSpeed:{newValue:true}},'local');
seek(53);
await flush();
assert.deepEqual(sequence.slice(fullBefore),[[53,1],[54,1],[55,1],[30,3]]);
seek(0);seek(79);await flush();
assert.equal(sequence.length,fullBefore+4);
// A seek changes the next batch, without issuing a second request in parallel.
const seekBefore=sequence.length;
hold=true;
trackNotice();
seek(44);
assert.deepEqual(sequence.at(-1),[44,1]);
seek(74);
hold=false;
finish();
await flush();
assert.deepEqual(sequence.slice(seekBefore,seekBefore+5),[[44,1],[74,1],[75,1],[76,1],[77,3]]);
assert.equal(sequence[seekBefore+5][0],0);
assert.equal(sequence.slice(seekBefore).reduce((sum,batch)=>sum+batch[1],0),80);
adjustPlayback({fullSpeed:{newValue:false},preload:{newValue:false}},'local');
const normalBatch=mockChrome.runtime.sendMessage;
let failures=0;
mockChrome.runtime.sendMessage=async msg=>{
  if (msg.items?.[0].start===28000 && failures<2) {
    failures++;
    return {format:true,error:'译文不完整'};
  }
  return normalBatch(msg);
};
trackNotice();seek(14);await flush();
assert.equal(failures,2);
assert.match(upper.textContent,/译文不完整/);
tick();await flush();
assert.match(upper.textContent,/译文不完整/);
seek(15);await flush();
assert.equal(upper.textContent,'译Caption 15.');
seek(14);await flush();
assert.equal(upper.textContent,'译Caption 14.');
assert.equal(timeline.parse(JSON.stringify({events:[null,
  {tStartMs:0,segs:[{utf8:'a'.repeat(1501)}]},
  {tStartMs:2000,dDurationMs:1900,segs:[null,{utf8:'next'}]}
]}))[0].text,'next');
// With preloading disabled, adjacent fragments do not expand the current request.
const fragments=['We found','a better way.','Next sentence.'];
captureTrack({detail:JSON.stringify({videoId:'testVIDEO01',track:'en',body:JSON.stringify({
  events:fragments.map((utf8,i)=>({tStartMs:i*2000,dDurationMs:1800,segs:[{utf8}]}))
})})});
let dispatched=0;
mockChrome.runtime.sendMessage=async msg=>{
  if (msg.items?.[0].start===0 && ++dispatched===1) {
    assert.equal(msg.items.length,1);
    return {exhausted:true,format:true,error:'缺少一行'};
  }
  return normalBatch(msg);
};
async function playFragment(i) {
  video.currentTime=i*2;
  line.textContent=fragments[i];
  tick();await flush();
}
await playFragment(0);
assert.match(upper.textContent,/翻译错误/);
await playFragment(1);
assert.equal(upper.textContent,'译a better way.');
assert.equal(dispatched,1);
await playFragment(2);
assert.equal(upper.textContent,'译Next sentence.');
await playFragment(0);
assert.equal(upper.textContent,'译We found');
assert.equal(dispatched,2);
// Start with cached buffer and hold one large batch while the viewer seeks.
const heldBatches=[];
mockChrome.runtime.sendMessage=async msg=>{
  if (msg.hydrate) return {cached:Array.from({length:240},(_,i)=>[i,'缓存'+i])};
  return new Promise(resolve=>heldBatches.push({msg,resolve:()=>resolve({
    ok:true,translations:msg.items.map(c=>'译'+c.text)
  })}));
};
adjustPlayback({preloadMode:{newValue:'full'}},'local');
captureTrack({detail:JSON.stringify({videoId:'testVIDEO01',track:'en',body:JSON.stringify({
  events:episode.map(r=>({tStartMs:r.start,dDurationMs:1000,segs:[{utf8:r.text}]}))
})})});
video.currentTime=0;
line.textContent='Cue 0';
tick();await flush();tick();tick();
assert.deepEqual(heldBatches.map(({msg})=>[msg.items[0].start,msg.items.length]),[[240000,200]]);
video.currentTime=740;
line.textContent='Cue 740';
tick();tick();
assert.equal(heldBatches.length,2);
assert.equal(heldBatches[1].msg.urgent,true);
assert.equal(heldBatches[1].msg.items.length,1);
heldBatches[1].resolve();await flush();
assert.equal(upper.textContent,'译Cue 740');
adjustPlayback({preloadMode:{newValue:'off'}},'local');
heldBatches[0].resolve();await flush();
assert.equal(heldBatches.length,2);
assert.equal(upper.textContent,'译Cue 740');
console.log('Timeline, serial prefetch, urgent seek, full speed and fallback PASS');


const model=vm.runInNewContext(read('semantic.js')+'\n'+read('skills.js')+'\n'+read('model.js')+'\n({promptRows,translateRows,parseTranslations})',{
  AbortSignal,TextEncoder,CCPi:{translate:async payload=>{
    assert.equal(payload.key,'fake');
    assert.match(payload.messages[0].content,/from English into 简体中文/);
    const input=JSON.parse(payload.messages[1].content);
    assert.deepEqual(input.reference.map(c=>c.id),[1,2,5,6]);
    const translations=input.cues.map(({id})=>({id,text:'译'+id}));
    return {reason:'stop',content:JSON.stringify({translations})};
  }}
});
const refs=[{text:'one',translation:'一'},{text:'two'},{text:'three',translation:'三'}];
assert.equal(model.promptRows(refs,[1],1).reference[0].translation,undefined);
assert.ok(model.promptRows(refs,[1],1,false).reference.every(r=>r.text && !('translation' in r)));
assert.equal(model.promptRows(rows,[0],15).reference.length,15);
assert.equal(model.promptRows(rows,[79],15).reference.length,15);
assert.equal(model.promptRows(rows,[20,21],0).reference.length,0);
assert.equal((await model.translateRows('fake','简体中文',rows,[3,4],2,'English')).get(3),'译3');
const fullRows=Array.from({length:120},(_,i)=>({text:'London '+i,translation:'旧译文'}));
assert.equal(model.promptRows(fullRows,[60],50).reference.length,100);
const oversized=Array.from({length:1300},(_,id)=>({text:'片'.repeat(450)+id,translation:'never send'}));
for (const count of [50,'global']) {
  const targets=[0,210,420,620,820,1020,1299];
  const {limited,reference}=model.promptRows(oversized,targets,count);
  assert.ok(limited && Buffer.byteLength(JSON.stringify(reference))<=768*1024);
  assert.ok(reference.every((r,i)=>!r.translation && (!i || reference[i-1].id<r.id)));
  for (const id of targets) assert.ok(reference.some(r=>Math.abs(r.id-id)===1));
}
assert.deepEqual(model.promptRows(oversized,[640],'global'),model.promptRows(oversized,[650],'global'));
const tailA=model.promptRows(oversized,[1299],'global');
const tailB=model.promptRows([...oversized,{text:'New live cue'}],[1300],'global');
assert.ok(tailA.first_id>0 && tailA.first_id===tailB.first_id);
assert.deepEqual(tailA.reference,tailB.reference.slice(0,-1));
assert.ok(Buffer.byteLength(JSON.stringify(tailB))<=768*1024);
const captured=[];
const checkContext=vm.runInNewContext(read('semantic.js')+'\n'+read('skills.js')+'\n'+read('model.js')+'\ntranslateRows',{AbortSignal,TextEncoder,CCPi:{translate:async({messages})=>{
  assert.ok(!JSON.stringify(messages.slice(0,-1)).includes('旧译文'));
  captured.push(messages);
  const task=JSON.parse(messages.at(-1).content);
  const translations=task.cues.map(({id})=>({id,text:'译文'}));
  const content=JSON.stringify({translations,terms:[{source:'London',kind:'place',translation:'伦敦'},{source:'不存在',kind:'name'}]});
  return {reason:'stop',content};}
}});
for(const [i,count] of [[60,'global'],[70,'global'],[11,0],[15,50]]) {
  await checkContext('fake','简体中文',fullRows,[i],count,'English');
}
assert.deepEqual(JSON.parse(captured[0][1].content).reference,fullRows.map(r=>r.text));
assert.deepEqual(captured[0].slice(0,2),captured[1].slice(0,2));
assert.ok(captured.every(request=>!JSON.stringify(request).includes('outputExample')));
await checkContext('fake','简体中文',[...fullRows,{text:'New live cue'}],[120],'global');
assert.ok(captured.at(-1)[1].content.startsWith(captured[0][1].content.slice(0,-2)));
const neighborsAt=i=>JSON.parse(captured.at(i).at(-1).content).neighbors;
assert.deepEqual(neighborsAt(0),[55,56,57,58,59,61,62,63,64,65].map(id=>({id,...fullRows[id]})));
assert.equal(neighborsAt(2),undefined);
assert.deepEqual(neighborsAt(3).map(n=>n.id),[10,11,12,13,14,16,17,18,19,20]);
assert.deepEqual(neighborsAt(4).map(n=>n.id),[115,116,117,118,119]);
await checkContext('fake','简体中文',fullRows,[1,2,5,22],50);
assert.deepEqual(neighborsAt(-1).map(n=>n.id),[0,3,4,6,7,8,9,10,17,18,19,20,21,23,24,25,26,27]);
await checkContext('fake','简体中文',fullRows.map(r=>({...r,translation:'长'.repeat(3000)})),[60],'global');
assert.ok(Buffer.byteLength(JSON.stringify(neighborsAt(-1)))<=32768);
assert.deepEqual(neighborsAt(-1).map(n=>n.id),[58,59,61]);
for (const request of captured) {
  assert.ok(!('terms' in JSON.parse(request.at(-1).content)));
  assert.doesNotMatch(request[0].content,/glossary|list up to 5|source-language hints/i);
  assert.doesNotMatch(JSON.stringify(request),/伦敦|不存在/);
}
assert.deepEqual(JSON.parse(captured[2][1].content).reference,[]);
await assert.rejects(checkContext('fake','简体中文',fullRows,[1,2],0),/只能翻译一条/);
const unusual='he said "hello"\nC:\\folder {test}';
let reason='stop';
const probe=vm.runInNewContext(read('semantic.js')+'\n'+read('skills.js')+'\n'+read('model.js')+'\ntranslateRows',{AbortSignal,TextEncoder,CCPi:{translate:async({messages})=>{
  assert.equal(JSON.parse(messages[1].content).cues[0].text,unusual);
  return {reason,content:'{"translations":[{"id":0,"text":"成功"}]}'};
}}});
const probeCall=()=>probe('fake','简体中文',[{text:unusual}],[0],0);
assert.equal((await probeCall()).get(0),'成功');
reason='length';
await assert.rejects(probeCall,/截断/);
const blankRefs=[undefined,'','   ',null,42].map(translation=>({text:'source',translation}));
assert.ok(model.promptRows([...blankRefs,{text:'target'}],[5],5,true).reference.every(r=>!('translation' in r)));
await checkContext('fake','简体中文',[...blankRefs,{text:'target'},{text:'next',translation:'...'}],[5],50);
assert.equal(neighborsAt(-1),undefined);
const parsedLines=translations=>model.parseTranslations(JSON.stringify({translations}),[3,4]);
const lineA={id:3,text:'甲'},lineB={id:4,text:'乙'};
assert.equal(parsedLines([lineA,lineB]).get(4),'乙');
for(const bad of [[lineA],[lineB,lineA],[lineA,lineB,lineB],[lineA,lineB,{id:5,text:'多余'}],
  [lineA,{id:4,text:' '}],[lineA,{id:4,text:'甲\n乙'}],[lineA,{id:'4',text:'错位'}]]) {
  assert.throws(()=>parsedLines(bad),e=>e.format);
}
assert.throws(()=>model.parseTranslations('{"8":"unfinished',[8]),e=>e.malformed);
assert.throws(()=>parsedLines([lineA,lineB,lineB]),e=>e.partial?.size===1 && e.partial.get(3)==='甲');
assert.throws(()=>parsedLines([lineB,lineA]),e=>e.format && !e.partial);
console.log('Context and strict DeepSeek response validation PASS');

let icon,activate;
const storageListeners=[];
const injected=[];
const record=async options=>options.files.forEach(file=>injected.push([options.target.tabId,file]));
vm.runInNewContext(read('semantic.js')+'\n'+read('worker.js'),{importScripts(){},chrome:{
  storage:{local:{get:async()=>({enabled:true})},onChanged:{addListener(fn){storageListeners.push(fn);}}},
  runtime:{onMessage:{addListener(){}},onInstalled:{addListener(){}},onStartup:{addListener(){}}},
  windows:{onFocusChanged:{addListener(){}}},
  tabs:{onActivated:{addListener(fn){activate=fn;}},
    query:async filter=>{
      assert.equal(filter.url,'https://www.youtube.com/*');
      return [{id:1,status:'complete'},{id:2,status:'complete'},{id:3,status:'complete',discarded:true}];
    },
    sendMessage:async id=>{if(id===2) throw Error('missing');return true;}
  },
  action:{setIcon(options){icon=options.path;}},
  scripting:{executeScript:record,insertCSS:record}
}});
storageListeners.forEach(toggle=>toggle({enabled:{newValue:true}},'local'));
activate();
await flush();
assert.deepEqual(injected,[[2,'semantic.js'],[2,'timeline.js'],[2,'capture.js'],[2,'captions.css'],[2,'sizing.js'],[2,'captions.js']]);
console.log('Reconnect only missing YouTube scripts PASS');
for (const theme of ['light','dark']) {
  storageListeners.forEach(fn=>fn({uiTheme:{newValue:theme}},'local'));
  assert.equal(icon,undefined);
}
for (const size of [16,32,48,128]) {
  assert.equal(manifest.action.default_icon[size],'cc-toolbar-'+size+'.png');
  assert.equal(manifest.icons[size],'cc-'+size+'.png');
}
console.log('Fixed CC toolbar icon PASS');

const exampleRows=[
 'What I really wanted to do','was to create a world','that players could get lost in.',
 'I think the reason','why this game is so successful','is because of its level design.',
 "And that's something",'I want to talk about today.'
].map((text,i)=>({text,start:2000*i,end:2000*(i+1)}));
const allIds=exampleRows.map((_,i)=>i);
const exampleTranslations=['我真正想做的','是创造一个世界','让玩家能够沉浸其中。',
  '我认为这款游戏','如此成功的原因','在于它的关卡设计。','而这就是','我今天想谈的内容。'];
let modelCalls=[],replyMode='valid';
const semanticTest=vm.runInNewContext(read('semantic.js')+'\n'+read('skills.js')+'\n'+read('model.js')+
 '\n({ccSemantic,translateRows})',{AbortSignal,TextEncoder,CCPi:{translate:async({messages})=>{
    const input=JSON.parse(messages[1].content);
   modelCalls.push({input,messages});
   const translations=input.cues.map(({id})=>({id,text:exampleTranslations[id]}));
   if (replyMode==='missing' || replyMode==='recover' && modelCalls.length===1) translations.shift();
   if (replyMode==='fragment') translations[0].text='在本视频中。我';
   if (replyMode==='connector') translations[0].text='游戏开发职业系统。但是';
   if (replyMode==='repeat') translations[1].text=translations[0].text+'，继续';
   if (replyMode==='uneven') translations[1].text='这里有一段相当长的字幕，和前面的短句放在一起时阅读速度差异很大。';
   const content=replyMode==='malformed'?'{"translations":':JSON.stringify({translations});
   return {reason:'stop',content};}
 }});
const semanticRun=()=>semanticTest.translateRows('fake','简体中文',exampleRows,allIds,15);
const semanticOutput=await semanticRun();
assert.deepEqual([...semanticOutput.keys()],allIds);
assert.equal(semanticOutput.get(7),'我今天想谈的内容。');
assert.equal(modelCalls[0].input.required_lines,8);
assert.equal(modelCalls[0].input.groups,undefined);
assert.deepEqual(modelCalls[0].input.cues.map(c=>c.id),allIds);
assert.equal(modelCalls[0].input.cues[7].start_ms,14000);
assert.equal(modelCalls[0].input.cues[7].end_ms,16000);
assert.equal(modelCalls[0].input.cues[0].duration_ms,2000);
assert.equal(modelCalls[0].input.cues[0].characters,exampleRows[0].text.length);
for (replyMode of ['fragment','connector','repeat','uneven']) {
  modelCalls=[];
  const output=await semanticRun();
  assert.equal(output.size,8);
  assert.equal(modelCalls.length,1,replyMode+' should not trigger a retry');
  if (replyMode==='fragment') assert.equal(output.get(0),'在本视频中。我');
}
for (replyMode of ['missing','malformed','recover']) {
  modelCalls=[];
  if (replyMode==='recover') assert.equal((await semanticRun()).size,8);
  else await assert.rejects(semanticRun,e=>e.format && (replyMode==='malformed' || e.partial.size===7));
  assert.equal(modelCalls.length,2);
  assert.equal(modelCalls[1].messages.length,3);
  if (replyMode!=='malformed') {
    assert.deepEqual(modelCalls[1].input.cues.map(c=>c.id),[0]);
    assert.equal(modelCalls[1].input.reference[0].translation,undefined);
    assert.deepEqual(modelCalls[1].input.neighbors,[1,2,3,4,5].map(id=>({
      id,text:exampleRows[id].text,translation:exampleTranslations[id]
    })));
  }
}
console.log('Flat cues, timing metadata, single retry and partial recovery PASS');

replyMode='valid';
modelCalls=[];
await semanticRun();
assert.equal(modelCalls.length,1);
const skillPrompt=modelCalls[0].messages[0].content;
assert.match(skillPrompt,/literal identifiers/);
assert.match(skillPrompt,/original cues/);
assert.match(skillPrompt,/required_lines/);
// Cache gaps, speaker labels, abbreviations, punctuation, pauses and length do not
// split, truncate or expand the IDs picked by the scheduler.
const mixedRows=exampleRows.map((r,i)=>({...r,start:i*5000,end:i*5000+1000}));
mixedRows[0].text='Dr.';
mixedRows[2].text='>> Alice: '+ 'text '.repeat(110);
for (const ids of [[0],[1,3,7],allIds]) {
  modelCalls=[];
  await semanticTest.translateRows('fake','简体中文',mixedRows,ids,50);
  assert.equal(modelCalls.length,1);
  const task=modelCalls[0].input;
  assert.deepEqual(task.cues.map(c=>c.id),ids);
  assert.equal(task.required_lines,ids.length);
  assert.equal(task.groups,undefined);
  assert.deepEqual(task.reference.map(c=>c.id),allIds.filter(id=>!ids.includes(id)));
}
const missingSDK=vm.runInNewContext(read('semantic.js')+'\n'+read('skills.js')+'\n'+read('model.js')+'\ntranslateRows',{AbortSignal,TextEncoder});
await assert.rejects(missingSDK('fake','简体中文',exampleRows,[0],0),/Pi SDK 未加载/);
console.log('Pi-only translation with both subtitle skills PASS');
