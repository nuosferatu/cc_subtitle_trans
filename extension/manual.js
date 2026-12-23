// One background lane alongside the playback lane. Only job IDs and errors
// survive a service-worker suspension. Completed rows are committed in IndexedDB.
const manual=new Map();
const wakeName='cc-manual';
let pumping=false;
const manualReady=chrome.storage.session.get({manualJobs:[]}).then(({manualJobs})=>{
  for (const {id,error,failure,limit=40} of manualJobs)
    manual.set(id,{id,key:JSON.parse(id),error:error || (failure && failure+'。点击闪电继续'),limit});
});
let saving=Promise.resolve();
function persistJobs() {
  saving=saving.catch(()=>{}).then(async()=>{
    const manualJobs=Array.from(manual.values(),({id,error,done,limit,failure})=>({id,error:error||'',done:done||0,limit,failure}));
    await chrome.storage.session.set({manualJobs});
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
async function recoverTimeline(job,record) {
  const {videoId,sourceLanguage}=record;
  const others=(await summaries()).filter(s=>s.complete && s.videoId===videoId &&
    s.sourceLanguage===sourceLanguage && JSON.stringify(sessionKey(s))!==job.id);
  for (const s of others) {
    const session=await readSession(sessionKey(s));
    const rows=session?.rows.filter(validCue);
    if (rows?.length && ccSemantic.englishTrack(s.track)) return {rows,track:s.track};
  }
  const tabs=await chrome.tabs.query({url:'https://www.youtube.com/*'});
  for (const tab of tabs) {
    if (manual.get(job.id)!==job) return;
    if (!tab.url || tab.discarded) continue;
    const url=new URL(tab.url);
    if ((url.searchParams.get('v')||url.pathname.split('/')[2])!==videoId) continue;
    try {
      const track=await chrome.tabs.sendMessage(tab.id,{type:'cc-timeline',videoId,lang:'en'});
      if (track?.videoId===videoId && typeof track.track==='string' && ccSemantic.englishTrack(track.track) && track.rows?.length &&
          track.rows.length<=50000 && track.rows.every(validCue)) return track;
    } catch { /* Try another matching tab. */ }
  }
}
async function manualStep(job) {
  const stale=()=>manual.get(job.id)!==job || clearingJob(job.key[0],job.id);
  const settings=await chrome.storage.local.get(translationOptions);
  const snapshot=await readSession(job.key);
  if (!snapshot || !supportedDirection(snapshot) || stale()) return true;
  let timeline;
  if (!snapshot.complete) {
    const cancelled=new Promise(resolve=>{job.cancel=resolve;});
    timeline=await Promise.race([recoverTimeline(job,snapshot),cancelled]);
    job.cancel=null;
  }
  if (stale()) return true;
  const plan=await locked(async()=>{
    let session=await readSession(job.key);
    if (!session || stale()) return {};
    if (!session.complete) {
      if (!timeline) throw Error('还没有完整字幕，请打开视频并开启对应的 CC 后重试');
      session=combineSessions({...session,track:timeline.track,complete:true,updated:Date.now(),
        rows:timeline.rows.map(({start,end,text})=>({start,end,text}))},session);
      await saveSession(session);
    }
    if (stale()) return {};
    // Leave the near-term buffer to the fast playback lane while other work exists.
    const head=playheads.get(job.id);
    const near=head && Date.now()-head.time<30000 ? session.rows.findIndex(r=>r.start>=head.position) : -1;
    const deferred=[];
    const indices=[];
    let chars=0,wait;
    for (let i=0;i<session.rows.length && indices.length<job.limit;i++) {
      const row=session.rows[i];
      if (row.translation || job.failed?.has(cueId(row))) continue;
      const shared=owner(session,row);
      if (shared) { wait=shared.done;continue; }
      if (near>=0 && i>=near && i<near+20) { deferred.push(i);continue; }
      if (indices.length && chars+row.text.length>6000) break;
      chars+=row.text.length;
      indices.push(i);
    }
    if (!indices.length) for (const i of deferred) {
      chars+=session.rows[i].text.length;
      if (chars>6000 || indices.length>=job.limit) break;
      indices.push(i);
    }
    if (!indices.length) return {wait};
    const batch=ccSemantic.preferences(settings).contextMode==='none' ? indices.slice(0,1) :
      job.limit<40 ? indices : ccSemantic.align(session.rows,indices,i=>{
      const row=session.rows[i];
      return row.translation || job.failed?.has(cueId(row)) || owner(session,row) || deferred.includes(i) && !deferred.includes(indices[0]);
    },40);
    return {task:reserve(session,batch,job,stale)};
  });
  if (plan.wait) {await plan.wait;return false;}
  if (!plan.task) {
    if (job.failure) throw Error(job.failure);
    return true;
  }
  const result=await runBatch(plan.task,settings);
  if (stale()) return true;
  if (result.ok) return false;
  if (result.format && result.exhausted) {
    job.failed ||= new Set();
    for (const row of plan.task.items) if (!row.translation) job.failed.add(cueId(row));
    job.failure='翻译错误 · '+result.error;
    return false;
  }
  throw Error(result.error||'翻译中断，请重试');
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
