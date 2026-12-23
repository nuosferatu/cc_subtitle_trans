// The host remembers which videos should resume across a browser restart.
// Pi journals individual batches. The subtitle cache determines what remains.
const manual=new Map();
const wakeName='cc-manual';
let pumping=false;
const manualReady=chrome.storage.local.get({manualJobs:null}).then(async({manualJobs})=>{
  manualJobs ??= (await chrome.storage.session.get({manualJobs:[]})).manualJobs;
  for (const {id,error,failure,limit=40} of manualJobs) {
    let key;
    try {key=JSON.parse(id);} catch {continue;}
    if (!Array.isArray(key) || !validId(key[0])) continue;
    manual.set(id,{id,key,error:error || (failure && failure+'。点击闪电继续'),limit});
  }
  if (manual.size) await persistJobs();
});
let saving=Promise.resolve();
function persistJobs() {
  saving=saving.catch(()=>{}).then(async()=>{
    const manualJobs=Array.from(manual.values(),({id,error,done,limit,failure})=>({id,error:error||'',done:done||0,limit,failure}));
    await chrome.storage.local.set({manualJobs});
    if (manualJobs.some(j=>!j.error)) {
      if (!await chrome.alarms.get(wakeName)) chrome.alarms.create(wakeName,{periodInMinutes:1});
    } else await chrome.alarms.clear(wakeName);
  });
  return saving;
}
function cancelJob(job) {
  manual.delete(job.id);
  job.cancel?.();
  for (const task of flights) if (task.job===job) task.controller.abort();
}
async function manualCommand({type,id}) {
  await manualReady;
  if (typeof id!=='string' || id.length>500) return {error:'无效记录'};
  const current=manual.get(id);
  if (type==='manual-stop') {
    if (current) cancelJob(current);
    await persistJobs();
    return {ok:true};
  }
  if (current && !current.error) return {ok:true};
  const key=JSON.parse(id);
  if (!Array.isArray(key) || !validId(key[0]) || clearingJob(key[0],id)) return {error:'无效记录'};
  const record=await readSession(key);
  if (!record || clearingJob(key[0],id) || JSON.stringify(sessionKey(record))!==id) return {error:'记录不存在'};
  if (!supportedDirection(record)) return {error:'仅支持英文到简体中文'};
  if (!manual.has(id) || manual.get(id).error) manual.set(id,{id,key,limit:current?.limit||40});
  await persistJobs();
  void pumpManual();
  return {ok:true};
}
async function historyBatch({action,items}) {
  if (!Array.isArray(items) || !['start','stop','delete'].includes(action)) return {ok:false};
  await manualReady;
  let failed=0;
  const targets=new Set(items);
  if (action==='delete') return removeVideos(targets);
  if (action==='stop') {
    for (const id of targets) if (manual.has(id)) cancelJob(manual.get(id));
  } else {
    const entries=await summaries();
    for (const s of entries) {
      const key=sessionKey(s),id=JSON.stringify(key);
      if (!targets.delete(id) || (s.complete && s.done===s.total)) continue;
      const current=manual.get(id);
      if (current && !current.error) continue;
      if (clearingJob(s.videoId,id) || !supportedDirection(s)) {
        failed++;
        continue;
      }
      manual.set(id,{id,key,limit:current?.limit||40});
    }
    failed+=targets.size;
  }
  await persistJobs();
  if (action==='start') void pumpManual();
  return {ok:true,failed};
}
async function tabTimeline(tabId,videoId) {
  try {
    const track=await chrome.tabs.sendMessage(tabId,{type:'cc-timeline',videoId,lang:'en'},{frameId:0});
    if (track?.videoId===videoId && typeof track.track==='string' && track.track.length<=300 &&
        ccSemantic.englishTrack(track.track) && Array.isArray(track.rows) && track.rows.length &&
        track.rows.length<=50000 && track.rows.every(validCue) &&
        !mixedTimeline({complete:true,rows:track.rows})) return track;
  } catch { /* The tab may be navigating. */ }
}

// Start the same durable job as history, even before playback has created a record.
async function popupCommand({type,videoId,tabId}) {
  const meta={videoId,...fixedDirection};
  const key=sessionKey(meta),id=JSON.stringify(key);
  if (type==='popup-stop') return manualCommand({type:'manual-stop',id});
  const revision=revisions.get(videoId);
  const stale=()=>clearingJob(videoId,id) || revisions.get(videoId)!==revision;
  const tab=await chrome.tabs.get(tabId);
  if (!tab.active || youtubeVideoId(tab)!==videoId) return {error:'请重新打开当前视频的插件窗口'};
  if (!await readKey()) return {error:'请先在 AI 页填写 DeepSeek API Key'};
  const record=await readSession(key);
  if (!record?.complete || mixedTimeline(record) || ccSemantic.trackRank(record.track)<4) {
    await attach(tabId,false);
    const timeline=await tabTimeline(tabId,videoId);
    if (!timeline && !record) return {error:'未获取到完整英文字幕，请开启英文 CC 后重试'};
    if (timeline) await locked(async()=>{
      const latest=await readSession(key);
      if (stale()) return;
      if (latest) {
        if (!latest.complete || mixedTimeline(latest) ||
            ccSemantic.trackRank(timeline.track)>ccSemantic.trackRank(latest.track))
          await replaceTimeline(latest,timeline);
        return;
      }
      const title=tab.title?.replace(/ - YouTube$/,'').slice(0,150)||videoId;
      const rows=timeline.rows.map(({start,end,text})=>({start,end,text}));
      await saveSession({...meta,title,track:timeline.track,complete:true,rows});
    });
  }
  if (stale()) return {error:'记录已更改，请重试'};
  return manualCommand({type:'manual-start',id});
}

// Repair on history open without starting a translation or inventing track boundaries.
async function repairTimeline(videoId) {
  const key=sessionKey({videoId,...fixedDirection});
  const revision=revisions.get(videoId);
  if (!mixedTimeline(await readSession(key))) return {ok:true};
  const tabs=await chrome.tabs.query({url:'https://www.youtube.com/*'});
  for (const tab of tabs) {
    if (tab.discarded || youtubeVideoId(tab)!==videoId) continue;
    await attach(tab.id,false);
    const timeline=await tabTimeline(tab.id,videoId);
    if (!timeline) continue;
    return locked(async()=>{
      const latest=await readSession(key);
      if (revision!==revisions.get(videoId) || removing.has(videoId) || !latest) return {ok:false};
      if (mixedTimeline(latest)) await replaceTimeline(latest,timeline);
      return {ok:true};
    });
  }
  return {ok:false};
}
async function replaceTimeline(session,timeline) {
  const rows=timeline.rows.map(({start,end,text})=>({start,end,text}));
  const next=combineSessions({...session,track:timeline.track,complete:true,
    updated:Math.max(Date.now(),session.updated+1),rows},session);
  await saveSession(next);
  return next;
}
async function recoverTimeline(job,record) {
  const {videoId,sourceLanguage}=record;
  const others=(await summaries()).filter(s=>s.complete && s.videoId===videoId &&
    s.sourceLanguage===sourceLanguage && JSON.stringify(sessionKey(s))!==job.id);
  for (const s of others) {
    const session=await readSession(sessionKey(s));
    const rows=session?.rows.filter(validCue);
    if (rows?.length && !mixedTimeline(session) && ccSemantic.englishTrack(s.track)) return {rows,track:s.track};
  }
  const tabs=await chrome.tabs.query({url:'https://www.youtube.com/*'});
  for (const tab of tabs) {
    if (manual.get(job.id)!==job) return;
    if (tab.discarded || youtubeVideoId(tab)!==videoId) continue;
    const track=await tabTimeline(tab.id,videoId);
    if (track) return track;
  }
}
async function manualStep(job) {
  const stale=()=>manual.get(job.id)!==job || clearingJob(job.key[0],job.id);
  const settings=await chrome.storage.local.get(translationOptions);
  const snapshot=await readSession(job.key);
  if (!snapshot || !supportedDirection(snapshot) || stale()) return true;
  let timeline;
  if (!snapshot.complete || mixedTimeline(snapshot)) {
    const cancelled=new Promise(resolve=>{job.cancel=resolve;});
    timeline=await Promise.race([recoverTimeline(job,snapshot),cancelled]);
    job.cancel=null;
  }
  if (stale()) return true;
  const plan=await locked(async()=>{
    const active=backgroundBatch();
    if (active) return {wait:active.done};
    let session=await readSession(job.key);
    if (!session || stale()) return {};
    if (!session.complete || mixedTimeline(session)) {
      if (!timeline) throw Error('还没有完整字幕，请打开视频并开启对应的 CC 后重试');
      session=await replaceTimeline(session,timeline);
    }
    if (stale()) return {};
    // Leave the near-term buffer to the fast playback lane while other work exists.
    const head=playheads.get(job.id);
    const near=head && Date.now()-head.time<30000 ? session.rows.findIndex(r=>r.start>=head.position) : -1;
    const single=ccSemantic.preferences(settings).contextMode==='none';
    const limit=single?1:job.limit;
    const indices=[],deferred=[];
    let chars=0,wait;
    function append(i) {
      const size=session.rows[i].text.length;
      if (indices.length>=limit || chars+size>18000) return false;
      indices.push(i);
      chars+=size;
      return true;
    }
    for (let i=0;i<session.rows.length;i++) {
      const row=session.rows[i];
      if (row.translation || job.failed?.has(cueId(row))) continue;
      const shared=owner(session,row);
      if (shared) {wait=shared.done;continue;}
      if (near>=0 && i>=near && i<near+20) {deferred.push(i);continue;}
      if (!append(i)) break;
    }
    if (!indices.length) for (const i of deferred) if (!append(i)) break;
    if (!indices.length) return {wait};
    return {task:reserve(session,indices,job,stale,true)};
  });
  if (plan.wait) {
    if (stale()) return true;
    await Promise.race([plan.wait,new Promise(resolve=>{job.cancel=resolve;})]);
    job.cancel=null;
    return false;
  }
  if (!plan.task) {
    if (job.failure) throw Error(job.failure);
    return true;
  }
  const result=await runBatch(plan.task,settings);
  if (stale()) return true;
  job.limit=ccSemantic.nextLimit(job.limit,result);
  if (!result.ok) {
    if (result.format && result.exhausted) {
      job.failed ||= new Set();
      for (const row of plan.task.items) if (!row.translation) job.failed.add(cueId(row));
      job.failure='翻译错误 · '+result.error;
    } else throw Error(result.error||'翻译中断，请重试');
  }
  return false;
}
async function pumpManual() {
  await manualReady;
  if (pumping) return;
  pumping=true;
  try {
    for (;;) {
      const job=[...manual.values()].find(j=>!j.error);
      if (!job) break;
      try {
        const finished=await manualStep(job);
        if (manual.get(job.id)!==job) continue;
        manual.delete(job.id);
        if (!finished) manual.set(job.id,job);
      } catch (e) {
        if (manual.get(job.id)!==job) continue;
        job.error=(e.message||'翻译失败')+'。点击闪电继续';
      }
      await persistJobs();
    }
  } finally { pumping=false; }
}
chrome.alarms.onAlarm.addListener(alarm=>{
  if (alarm.name===wakeName) void pumpManual();
});
void pumpManual();
