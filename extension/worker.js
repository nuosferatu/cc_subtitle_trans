importScripts('cache.js','semantic.js','skills.js','model.js');
// Keep history accessible if the SDK fails to load. Translation reports the error.
try { importScripts('vendor/pi.js'); } catch {}
const revisions=new Map();
const removing=new Set();
const validId=id=>typeof id==='string' && /^[\w-]{11}$/.test(id);
const validText=text=>typeof text==='string' && text.trim() && text.length<=1500;
const validCue=c=>Number.isFinite(c?.start) && c.start>=0 && Number.isFinite(c.end) &&
  c.end>c.start && validText(c.text);
function validRequest(m) {
  if (!validId(m?.videoId) || typeof m.title!=='string' || m.title.length>150) return false;
  if (m.type==='translate') return validText(m.text) && Number.isFinite(m.start) && m.start>=0;
  return m.type==='batch' && typeof m.track==='string' && m.track.length<=300 &&
    Array.isArray(m.items) && m.items.length>0 && m.items.length<=200 && m.items.every(validCue) &&
    m.items.reduce((n,item)=>n+item.text.length,0)<=18000 &&
    (!m.rows || (Array.isArray(m.rows) && m.rows.length<=50000 && m.rows.every(validCue)));
}
// Serialize short database changes only. Never hold this lock during network I/O.
let writes=Promise.resolve();
function locked(fn) {
  const next=writes.then(fn);
  writes=next.catch(()=>{});
  return next;
}
const flights=new Set();
const playheads=new Map();
const laneQueue=[];
let playing=false,playEpoch=0;
const translationOptions=ccSemantic.defaults;
function matchRow(row,items) {
  return items.some(item=>cueId(item)===cueId(row) ||
    (!Number.isFinite(item.end) && screenMatch([row],item)) ||
    (!Number.isFinite(row.end) && screenMatch([item],row)));
}
function owner(session,row) {
  const id=JSON.stringify(sessionKey(session));
  return [...flights].find(f=>f.id===id && matchRow(row,f.items));
}
function reserve(session,indices,job,stale,background) {
  const task={id:JSON.stringify(sessionKey(session)),videoId:session.videoId,job,stale,background,
    session,indices,items:indices.map(i=>session.rows[i]),controller:new AbortController()};
  task.done=new Promise(resolve=>task.release=resolve);
  flights.add(task);
  return task;
}
// Check under locked() before reserving. Waiters re-read the saved translations.
function backgroundBatch() {
  return [...flights].find(task=>task.background);
}
// Merge per-attempt counters into the latest direction under the same lock as translations.
function usageRecorder() {
  const delta={requests:0,ms:0,reported:0,input:0,output:0,hits:0};
  const receipts=[];
  function onUsage(ms,usage,{cues,limited,receipt,rounds=1}={}) {
    if (receipt) receipts.push(receipt);
    if (cues) {
      delta.measured=(delta.measured||0)+1;
      delta.requested=(delta.requested||0)+cues;
      if (limited) delta.limited=(delta.limited||0)+1;
    }
    delta.requests+=rounds;
    delta.ms+=Math.max(0,ms);
    if (!Number.isFinite(usage?.prompt_tokens) || !Number.isFinite(usage.completion_tokens)) return;
    delta.reported+=usage.reported??rounds;
    delta.input+=usage.prompt_tokens;
    delta.output+=usage.completion_tokens;
    delta.hits+=usage.prompt_cache_hit_tokens??usage.prompt_tokens_details?.cached_tokens??0;
  }
  async function save(latest) {
    await saveSession(latest,delta);
    // A failed transaction leaves the counters available for the final retry.
    delta.requests=0;
    if (receipts.length) await CCPi.acknowledge(latest.videoId,receipts).catch(()=>{});
  }
  return {onUsage,save,delta};
}
async function runBatch(task,settings) {
  const {session,indices,controller,job,stale}=task;
  const {rows}=session;
  const {language,sourceLanguage}=fixedDirection;
  const stats=usageRecorder();
  let timeout,timedOut=false;
  try {
    const key=await readKey();
    if (stale() || controller.signal.aborted) return {stop:true};
    if (!key) return {stop:true,error:'请在插件中填写 DeepSeek API Key'};
    const {contextMode}=ccSemantic.preferences(settings);
    const count=contextMode==='global'?'global':contextMode==='local'?50:0;
    // Large streamed responses need more time than the first few urgent cues.
    const timeoutMs=Math.min(90000,(job?28000:25000)+Math.max(0,indices.length-40)*400);
    timeout=setTimeout(()=>{timedOut=true;controller.abort();},timeoutMs);
    let values,partialError;
    try {
      values=await translateRows(key,language,rows,indices,count,sourceLanguage,controller.signal,stats.onUsage,session.videoId);
    } catch (e) {
      if (controller.signal.aborted && !timedOut) return {stop:true};
      const failure={exhausted:true,timeout:timedOut,error:timedOut?'翻译请求超时':e.message,format:!!e.format,malformed:!!e.malformed,invalidInput:!!e.invalidInput,stop:!!e.unavailable || e.status===401 || e.status===402};
      Object.assign(failure,{modelMs:stats.delta.ms,modelCues:indices.length});
      task.failure=failure;
      if (!e.partial?.size) return failure;
      // Save only unambiguous ID matches. Missing rows stay eligible for retry.
      values=e.partial;
      partialError=failure;
    }
    if (stale()) return {stop:true};
    if (controller.signal.aborted && !timedOut) return {stop:true};
    return await locked(async()=>{
      const latest=await readSession(sessionKey(session));
      if (!latest || stale()) return {stop:true};
      // Playback can insert rows or replace screen samples while a manual batch runs.
      const byId=new Map(latest.rows.map(row=>[cueId(row),row]));
      for (const [i,value] of values) {
        const row=byId.get(cueId(rows[i])) || (!Number.isFinite(rows[i].end) && screenMatch(latest.rows,rows[i]));
        if (!row) throw Error('字幕已变化，请重试');
        row.translation ||= value;
        rows[i].translation=row.translation;
      }
      await stats.save(latest);
      if (job) job.done=latest.rows.filter(r=>r.translation).length;
      return partialError || {ok:true,modelMs:stats.delta.ms,modelCues:indices.length};
    });
  } finally {
    clearTimeout(timeout);
    try {
      // A failed or cancelled attempt can still have a billable response.
      if (stats.delta.requests && !clearingJob(session.videoId,task.id)) await locked(async()=>{
        const latest=await readSession(sessionKey(session));
        if (!latest || clearingJob(session.videoId,task.id)) return;
        await stats.save(latest);
      });
    } finally {
      flights.delete(task);
      task.release();
    }
  }
}
async function preparePlayback(msg,stale) {
  const {videoId,title}=msg;
  const settings=await chrome.storage.local.get({enabled:false,...translationOptions});
  if (!settings.enabled || stale()) return {stop:true};
  const timed=msg.type==='batch';
  const track=timed?msg.track:'live';
  if (!ccSemantic.englishTrack(track)) return {stop:true};
  const meta={videoId,track,...fixedDirection};
  let session=await readSession(sessionKey(meta)) || {...meta,rows:[],complete:false};
  let dirty=session.title!==title;
  session.title=title;
  if (timed && msg.rows) {
    const timeline={...meta,title,updated:Date.now(),complete:true,
      rows:msg.rows.map(({start,end,text})=>({start,end,text}))};
    if (mixedTimeline(timeline)) return {error:'字幕时间轴重叠'};
    if (preferStored(session,timeline))
      return {timeline:{track:session.track,videoId,rows:session.rows}};
    timeline.updated=Math.max(timeline.updated,(session.updated||0)+1);
    session=combineSessions(timeline,session);
    dirty=true;
  }
  if (mixedTimeline(session)) return timed?{reload:true}:{error:'请开启英文 CC 重新获取字幕'};
  const position=timed?msg.playhead:msg.start;
  if (Number.isFinite(position)) {
    const id=JSON.stringify(sessionKey(session));
    playheads.set(id,{position,time:Date.now()});
    if (playheads.size>32) playheads.delete(playheads.keys().next().value);
  }
  const {rows}=session;
  let indices,byCue;
  if (timed) {
    byCue=new Map(rows.map((c,i)=>[cueId(c),i]));
    indices=msg.items.map(c=>byCue.get(cueId(c)));
    if (indices.some(i=>i===undefined)) return {reload:true};
  } else {
    const match=screenMatch(rows,msg);
    let i=match?rows.indexOf(match):-1;
    if (i<0 && session.complete) {
      return {timeline:{track:session.track,videoId,rows}};
    }
    if (i<0) {
      i=rows.findIndex(c=>c.start>msg.start);
      if (i<0) i=rows.length;
      rows.splice(i,0,{start:msg.start,text:msg.text,screen:true});
      dirty=true;
    }
    indices=[i];
  }
  if (stale()) return {stop:true};
  if (dirty) await saveSession(session);
  if (timed && msg.hydrate && msg.rows) {
    const cached=[];
    msg.rows.forEach((cue,i)=>{
      const value=rows[byCue.get(cueId(cue))]?.translation;
      if (value) cached.push([i,value]);
    });
    if (cached.length) return {cached};
  }
  const missing=[...new Set(indices.filter(i=>!rows[i].translation))];
  if (missing.length>1 && ccSemantic.preferences(settings).contextMode==='none') return {singleOnly:true};
  if (missing.length) {
    const shared=missing.map(i=>owner(session,rows[i])).find(Boolean);
    if (shared) return {wait:shared.done,shared};
    const background=timed && !msg.urgent;
    const active=background && backgroundBatch();
    if (active) return {wait:active.done};
    return {task:reserve(session,missing,null,stale,background),settings,indices};
  }
  return playbackResult(msg,session,indices);
}
function playbackResult(msg,session,indices) {
  const values=indices.map(i=>session.rows[i].translation);
  return msg.type==='batch'?{translations:values}:{translation:values[0]};
}
function enqueue(msg) {
  if (removing.has(msg.videoId)) return Promise.resolve({stop:true});
  const id=msg.videoId,revision=revisions.get(id),epoch=playEpoch;
  const stale=()=>epoch!==playEpoch || removing.has(id) || revisions.get(id)!==revision;
  return new Promise(resolve=>{
    const item={msg,resolve,stale,priority:msg.type==='translate'||msg.urgent?0:1};
    laneQueue.push(item);
    void pumpPlayback();
  });
}
async function pumpPlayback() {
  if (playing) return;
  playing=true;
  try {
    while (laneQueue.length) {
      laneQueue.sort((a,b)=>a.priority-b.priority);
      const item=laneQueue.shift();
      const {msg,resolve,stale}=item;
      try {
        if (stale()) {resolve({stop:true});continue;}
        const plan=await locked(()=>preparePlayback(msg,stale));
        if (plan.wait) {
          // A shared manual request must not block unrelated urgent playback.
          plan.wait.then(()=>{
            if (plan.shared?.failure && !stale()) {
              const failed=plan.shared.items.filter(r=>!r.translation);
              if (msg.type==='translate' && failed.some(r=>matchRow(r,[msg]))) return resolve(plan.shared.failure);
              if (msg.items?.some(r=>matchRow(r,failed))) {
                const translations=msg.items.map(row=>plan.shared.items.find(r=>matchRow(row,[r]))?.translation);
                return resolve({...plan.shared.failure,translations,failed:msg.items.map(row=>matchRow(row,failed))});
              }
            }
            laneQueue.push(item);void pumpPlayback();
          });
        } else if (plan.task) {
          const completion=runBatch(plan.task,plan.settings).then(result=>{
            if (result.ok || (result.exhausted && msg.type==='batch'))
              resolve({...result,...playbackResult(msg,plan.task.session,plan.indices)});
            else resolve(result);
          }).catch(()=>resolve({error:'字幕数据读写失败'}));
          if (!plan.task.background) await completion;
        } else resolve(plan);
      } catch { resolve({error:'字幕数据读写失败'}); }
    }
  } finally { playing=false; }
}
// Reuse a saved timeline when the current player has not delivered its CC file.
async function cachedTrack(videoId) {
  const settings=await chrome.storage.local.get({enabled:false});
  if (!settings.enabled || removing.has(videoId)) return null;
  const session=await readSession(sessionKey({videoId,...fixedDirection}));
  if (!session?.complete || mixedTimeline(session) || !ccSemantic.englishTrack(session.track)) return null;
  const rows=session.rows.filter(validCue);
  if (!rows.length || rows.some((row,i)=>i && row.start<rows[i-1].end)) return null;
  return {videoId,track:session.track,rows};
}
const editingVideos=new Map();
function clearingJob(videoId,id) {
  return editingVideos.has(videoId) && (!editingVideos.get(videoId) || editingVideos.get(videoId)===id);
}
async function removeVideos(ids,{translationsOnly=false,direction}={}) {
  if (!ids.size || [...ids].some(id=>!validId(id) || editingVideos.has(id))) return {ok:false};
  for (const id of ids) editingVideos.set(id,direction);
  const matches=(videoId,key)=>ids.has(videoId) && (!direction || key===direction);
  let pause=false;
  try {
    if (direction) {
      const key=JSON.parse(direction);
      if (!Array.isArray(key) || ids.size!==1 || !ids.has(key[0]) || !translationsOnly) return {ok:false};
      const record=await readSession(key);
      if (!record || JSON.stringify(sessionKey(record))!==direction) return {ok:false};
      pause=supportedDirection(record);
    } else pause=true;
    if (pause) for (const id of ids) {
      revisions.set(id,Symbol());
      removing.add(id);
    }
    await manualReady;
    for (const job of [...manual.values()]) if (matches(job.key[0],job.id)) cancelJob(job);
    for (const task of flights) if (matches(task.videoId,task.id)) task.controller.abort();
    await persistJobs();
    if (pause && typeof CCPi!=='undefined') {
      await Promise.all([...flights].filter(t=>matches(t.videoId,t.id)).map(t=>t.done));
      for (const id of ids) await CCPi.remove(id);
    }
    await locked(async()=>{
      if (!translationsOnly) return deleteVideos(ids);
      await clearTranslations(ids,direction);
      const affected=(await summaries()).filter(s=>matches(s.videoId,JSON.stringify(sessionKey(s))));
      if (!affected.length || affected.some(s=>s.done!==0)) throw Error('清除结果未通过检查');
    });
    for (const key of playheads.keys()) if (matches(JSON.parse(key)[0],key)) playheads.delete(key);
    if (pause) {
      const tabs=await chrome.tabs.query({});
      const message={type:'removed',videoIds:[...ids],directionOnly:!!direction};
      await Promise.allSettled(tabs.filter(t=>t.id!=null).map(t=>chrome.tabs.sendMessage(t.id,message)));
    }
    return {ok:true};
  } finally {
    for (const id of ids) {
      editingVideos.delete(id);
      removing.delete(id);
    }
  }
}
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
  const history=sender.url?.split('#')[0]===chrome.runtime.getURL('history.html');
  if (sender.url===chrome.runtime.getURL('popup.html') && validId(msg?.videoId) &&
      ['popup-start','popup-stop'].includes(msg.type)) {
    popupCommand(msg).then(reply,()=>reply({error:'无法更新任务，请重试'}));
    return true;
  }
  if (history && msg?.type==='repair-timeline' && validId(msg.videoId)) {
    repairTimeline(msg.videoId).then(reply,()=>reply({ok:false}));
    return true;
  }
  if (history && msg?.type==='history-status') {
    reply({clearTranslations:typeof clearTranslations==='function',usageVersion:1});
    return;
  }
  if (history && msg?.type==='clear-translations' && Array.isArray(msg.videoIds)) {
    if ('direction' in msg && (typeof msg.direction!=='string' || !msg.direction)) {
      reply({ok:false});
      return;
    }
    removeVideos(new Set(msg.videoIds),{translationsOnly:true,direction:msg.direction})
      .then(reply,e=>reply({ok:false,error:'清除译文时发生错误（'+(e?.name||'未知错误')+'）'}));
    return true;
  }
  if (history && msg?.type==='history-batch') {
    historyBatch(msg).then(reply,()=>reply({ok:false}));
    return true;
  }
  if (history && ['manual-start','manual-stop'].includes(msg?.type)) {
    manualCommand(msg).then(reply,()=>reply({error:'无法更新任务，请重试'}));
    return true;
  }
  if (history && msg?.type==='delete' && validId(msg.videoId)) {
    removeVideos(new Set([msg.videoId])).then(reply,()=>reply({ok:false}));
    return true;
  }
  if (sender.origin!=='https://www.youtube.com' || !sender.tab) return;
  if (msg?.type==='cachedTrack' && validId(msg.videoId)) {
    cachedTrack(msg.videoId).then(reply,()=>reply(null));
    return true;
  }
  if (!validRequest(msg)) return;
  enqueue(msg).then(reply);
  return true;
});
chrome.runtime.onInstalled.addListener(()=>{
  openTranslations().catch(()=>{});
  chrome.storage.local.remove(['projectId','projectName','projectPath']);
});

// Static content scripts do not run again on an already open page after reload.
const attaching=new Set();
async function attach(tabId,enabled=true) {
  if (attaching.has(tabId)) return;
  attaching.add(tabId);
  try {
    if (await chrome.tabs.sendMessage(tabId,{type:'cc-probe',enabled}).catch(()=>false)) return;
    const target={tabId};
    await chrome.scripting.executeScript({target,files:['semantic.js','timeline.js']});
    await chrome.scripting.executeScript({target,world:'MAIN',files:['capture.js']});
    await chrome.scripting.insertCSS({target,files:['captions.css']});
    await chrome.scripting.executeScript({target,files:['sizing.js','captions.js']});
  } finally {
    attaching.delete(tabId);
  }
}
async function reconnect(active=false) {
  if (!(await chrome.storage.local.get({enabled:false})).enabled) return;
  const tabs=await chrome.tabs.query({url:'https://www.youtube.com/*',...(active?{active:true}:{})});
  await Promise.allSettled(tabs.filter(t=>t.id!=null && !t.discarded && t.status==='complete')
    .map(t=>attach(t.id)));
}
chrome.runtime.onInstalled.addListener(()=>void reconnect());
chrome.runtime.onStartup.addListener(()=>void reconnect());
chrome.tabs.onActivated.addListener(()=>void reconnect(true));
chrome.windows.onFocusChanged.addListener(id=>{
  if (id!==chrome.windows.WINDOW_ID_NONE) void reconnect(true);
});
chrome.storage.onChanged.addListener((changes,area)=>{
  if (area!=='local' || !changes.enabled) return;
  if (changes.enabled.newValue) return void reconnect();
  playEpoch++;
  playheads.clear();
  for (const task of flights) if (!task.job) task.controller.abort();
});

importScripts('manual.js');
