// Loaded in the isolated world before the YouTube player starts.
var ccTimeline = globalThis.ccTimeline || (() => {
  const tracks = new Map();
  const clean = s => s.replace(/\s+/g,' ').trim();
  function normalize(rows) {
    const result=[];
    for (const row of rows) {
      const text = clean(row.text);
      if (!text || !Number.isFinite(row.start) || row.start < 0) continue;
      if (text.length > 1500) continue;
      const prev=result.at(-1);
      if (prev && row.start < prev.start) return [];
      if (prev && row.start === prev.start) {
        if (prev.text.length+1+text.length>1500) continue;
        prev.text += ' '+text;
        prev.end = Math.max(prev.end,row.end);
        continue;
      }
      if (prev && (!Number.isFinite(prev.end) || prev.end <= prev.start || prev.end > row.start))
        prev.end=row.start;
      result.push({...row,text});
    }
    const last=result.at(-1);
    if (last && (!Number.isFinite(last.end) || last.end<=last.start)) result.pop();
    return result;
  }
  function parse(body) {
    const raw=body.trim();
    if (raw.startsWith('{')) {
      const {events} = JSON.parse(raw);
      if (!Array.isArray(events)) return [];
      return normalize(events.filter(e=>Array.isArray(e?.segs)).map(e=>({
        start:e.tStartMs,end:e.tStartMs+e.dDurationMs,text:e.segs.map(s=>typeof s?.utf8==='string'?s.utf8:'').join('')
      })));
    }
    if (raw.startsWith('WEBVTT')) {
      const ms = stamp=>Math.round(stamp.split(':').reduce((n,p)=>n*60+Number(p),0)*1000);
      const rows=[];
      for (const block of raw.split(/\r?\n\s*\r?\n/)) {
        const m=block.match(/^([\d:.]+)\s+-->\s+([\d:.]+).*\r?\n([\s\S]*)/m);
        if (m) rows.push({start:ms(m[1]),end:ms(m[2]),text:m[3].replace(/<[^>]*>/g,'')
          .replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&amp;','&')});
      }
      return normalize(rows);
    }
    if (!raw.startsWith('<') || /<!DOCTYPE/i.test(raw)) return [];
    const doc=new DOMParser().parseFromString(raw,'application/xml');
    return normalize([...doc.querySelectorAll('p[t],text[start]')].map(p=>{
      const legacy=p.hasAttribute('start');
      const start=legacy ? Math.round(+p.getAttribute('start')*1000) : +p.getAttribute('t');
      const duration=legacy ? Math.round(+p.getAttribute('dur')*1000) : +p.getAttribute('d');
      return {start,end:start+duration,text:p.textContent};
    }));
  }
  function remember(videoId,track,rows) {
    if (!rows.length || rows.length>50000 || rows.some(c=>c.text.length>1500)) return;
    const key=videoId+':'+track;
    tracks.delete(key);
    tracks.set(key,{videoId,track,rows});
    if (tracks.size>5) tracks.delete(tracks.keys().next().value);
  }
  document.addEventListener('oc-cc-track',event=>{
    try {
      if (typeof event.detail!=='string'||event.detail.length>12000000) return;
      const {videoId,track,body}=JSON.parse(event.detail);
      if (typeof videoId!=='string' || !/^[\w-]{11}$/.test(videoId) || typeof track!=='string' || track.length>300 ||
          typeof body!=='string' || body.length>8000000) return;
      remember(videoId,track,parse(body));
    } catch { /* Unsupported response: keep DOM captions. */ }
  });
  function indexAt(rows,time) {
    let lo=0, hi=rows.length;
    while (lo<hi) {
      const mid=(lo+hi)>>>1;
      if (rows[mid].end<=time) lo=mid+1;
      else hi=mid;
    }
    return lo;
  }
  let nativeTrack, nativeVideo, count;
  // A player can use a saved fetch function or finish loading before our hook.
  // Recover only an observed, same-origin caption URL for the active video.
  const attempted=new Set();
  let nextCheck=0, checkedVideo;
  const trackName=params=>['lang','kind','name','tlang','vssId'].map(k=>params.get(k)||'').join('|');
  function recover(videoId) {
    if (typeof performance==='undefined' || (checkedVideo===videoId && Date.now()<nextCheck)) return;
    checkedVideo=videoId;
    nextCheck=Date.now()+1500;
    const entry=performance.getEntriesByType('resource').reverse().filter(e=>{
      if (!e.name.startsWith(location.origin+'/api/timedtext?')) return false;
      const params=new URL(e.name).searchParams;
      return params.get('v')===videoId && ccSemantic.englishTrack(trackName(params));
    }).sort((a,b)=>ccSemantic.trackRank(trackName(new URL(b.name).searchParams))-
      ccSemantic.trackRank(trackName(new URL(a.name).searchParams)))[0];
    if (!entry || attempted.has(entry.name)) return;
    attempted.add(entry.name);
    if (attempted.size>12) attempted.delete(attempted.values().next().value);
    const params=new URL(entry.name).searchParams;
    const track=trackName(params);
    if (track.length>300) return;
    return fetch(entry.name,{mode:'same-origin',redirect:'error',cache:'force-cache',signal:AbortSignal.timeout(5000)})
      .then(res=>res.ok?res.text():'')
      .then(body=>{
        if (body && body.length<=8000000 && !tracks.has(videoId+':'+track))
          remember(videoId,track,parse(body));
      }).catch(()=>{});
  }
  function available(videoId,media) {
    // Some players expose a native text track instead of a timedtext response.
    const native=Array.from(media.textTracks||[]).find(t=>t.mode==='showing' &&
      ['subtitles','captions'].includes(t.kind) && t.cues?.length);
    if (native && (nativeTrack!==native || count!==native.cues.length || nativeVideo!==videoId)) {
      nativeTrack=native; count=native.cues.length; nativeVideo=videoId;
      remember(videoId,'native:'+native.language+':'+native.label,normalize(Array.from(native.cues,c=>({
        start:Math.round(c.startTime*1000),end:Math.round(c.endTime*1000),text:c.text||''
      }))));
    }
    return [...tracks.values()].reverse().filter(t=>t.videoId===videoId &&
      (!t.track.startsWith('native:') || (native && t.track==='native:'+native.language+':'+native.label)));
  }
  function matches(cue,text) {
    const a=cue.replace(/\s/g,''), b=text.replace(/\s/g,'');
    if (!b) return false;
    if (a===b || (Math.min(a.length,b.length)>=3 && (a.startsWith(b)||b.includes(a)))) return true;
    // Rolling ASR can leave the previous line above the start of the new cue.
    for (let n=Math.min(a.length,b.length);n>=4;n--) if (a.startsWith(b.slice(-n))) return true;
    return false;
  }
  // Normalize provider latency to a five-cue batch. Smooth out one-off spikes.
  // Cache reads have no sample, so they never make the model appear faster.
  function observeLatency(previous,{modelMs,modelCues}={}) {
    if (!(modelMs>0 && modelCues>0)) return previous;
    const sample=Math.min(25000,modelMs*Math.sqrt(5/modelCues));
    return previous?previous*0.7+sample*0.3:sample;
  }
  function batchSize(seconds,ready,latency,fullSpeed) {
    if (seconds<5 || !ready) return 1;
    if (fullSpeed) {
      const buffer=seconds/Math.max(1,(latency||0)/3000);
      if (buffer>=240) return 200;
      if (buffer>=120) return 100;
      if (buffer>=60) return 50;
      if (buffer>=30) return 20;
      if (buffer>=15) return 10;
      return buffer>=5?5:1;
    }
    if (ready<2) return 1;
    if (latency) seconds/=Math.max(0.65,Math.min(3,latency/3000));
    if (seconds>=40 && ready>=16) return 20;
    if (seconds>=20 && ready>=8) return 10;
    if (seconds>=10 && ready>=4) return 5;
    if (seconds>=5 && ready>=2) return 3;
    return 1;
  }
  function plan(rows,index,done,{ms=rows[index]?.start??0,rate=1,count=20,fullSpeed=false,refill=true,skipped,latency,pending,cap=200}={}) {
    if (done.size+(skipped?.size||0)===rows.length) return [];
    const size=Number.isInteger(count)?Math.max(1,Math.min(50,count)):20;
    const end=fullSpeed?rows.length:Math.min(rows.length,index+size);
    let first=index;
    while (first<end && done.has(first)) first++;
    const ready=first-index;
    const speed=Number.isFinite(rate) && rate>0?rate:1;
    const seconds=ready?Math.max(0,rows[first-1].end-ms)/1000/speed:0;
    let limit=batchSize(seconds,ready,latency,fullSpeed);
    // Pending requests do not add buffer time. A seek may still need a new urgent cue.
    const urgent=first===index && first<end && !skipped?.has(first) && !pending?.has(first);
    if (pending?.size && !urgent) return [];
    // A failed cue is a buffer gap, never a cached translation.
    while (first<end && (skipped?.has(first) || done.has(first) || pending?.has(first))) first++;
    const backfill=first===end;
    if (backfill) {
      if (!fullSpeed) return [];
      // The rest of the video is covered. Backfill without delaying any future cue.
      // Work outward from the playhead, keeping each request chronological.
      first=index-1;
      limit=200;
    } else if (!fullSpeed && !refill && ready>Math.floor(size/2) && seconds>=Math.max(5,(latency||0)/500)) {
      return [];
    }
    limit=Math.min(limit,cap);
    const batch=[];
    let chars=0;
    for (let i=first;(backfill?i>=0:i<end) && batch.length<limit;i+=backfill?-1:1) {
      if (done.has(i) || skipped?.has(i) || pending?.has(i)) continue;
      // Bound unusually verbose captions even when the time buffer is long.
      chars+=rows[i].text.length;
      if (batch.length && chars>(fullSpeed?18000:6000)) break;
      batch.push(i);
    }
    return backfill?batch.reverse():batch;
  }
  return {resetRecovery(){attempted.clear();nextCheck=0;},available,recover,indexAt,matches,observeLatency,plan,parse};
})();
