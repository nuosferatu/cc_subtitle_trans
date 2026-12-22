(() => {
if (globalThis.__ccCaptionsInstalled) return;
// An invalidated extension context can leave its last overlay in the DOM.
for (const stale of document.querySelectorAll?.('#movie_player > .oc-cc') || []) {
  stale.parentNode.classList.remove('oc-cc-active');
  stale.remove();
}
const overlay = document.createElement('div');
const translated = document.createElement('div');
const original = document.createElement('div');
overlay.className = 'oc-cc';
translated.className = 'oc-translation';
original.className = 'oc-source';
overlay.append(translated,original);
const observer = new MutationObserver(records => {
  if (records.some(record => !overlay.contains(record.target))) tick();
});
function hide() {
  player?.classList.remove('oc-cc-active');
  overlay.remove();
}
const cache = new Map(), cacheTimes = new Map();
let playback=null, preload=true, preloadCount=20, fullSpeed=false;
let pausedId,pausedDirectionOnly=false;
let metricsPort, lastWidth, lastRatio;
chrome.runtime.onConnect.addListener(port=>{
  if (port.name!=='cc-metrics' || port.sender?.url!==chrome.runtime.getURL('popup.html')) return;
  metricsPort=port;
  lastWidth=lastRatio=undefined;
  port.onDisconnect.addListener(()=>{ if (metricsPort===port) metricsPort=null; });
  tick();
});
let player, video, url, generation = 0, enabled = false, stopped = false;
const disconnected='扩展连接中断，正在重试';
let liveFailures=0;
let errorText = '', current = '', changed = 0, pendingSince = 0, busy = false, retryAt = 0;
function reset() {
  playback=newPlayback();
  generation++;
  hide();
  current = '';
  pendingSince = 0;
  busy = false;
  liveFailures=0;
  cache.clear();
  cacheTimes.clear();
}
const styleDefaults = {
  translationColor:'#fab319',sourceColor:'#dedede',
  translationFont:'',sourceFont:'',
  order:'translationFirst',translationSize:'auto',sourceSize:'auto',
  backgroundAlpha:0.5,widthMode:'auto',widthPercent:80,
  positionEdge:'bottom',offsetPx:20,avoidControls:true
};
const appearance = {...styleDefaults};
function fontFamily(value) {
  if (typeof value !== 'string' || !value.trim()) return '';
  return JSON.stringify(value.trim().slice(0,80)) + ', system-ui, sans-serif';
}
function fontSize(value) {
  const n = Number(value);
  return Number.isInteger(n) && n >= 12 && n <= 48 ? n+'px' : '';
}
function applySizes(width) {
  const auto=ccSizes(width);
  overlay.style.fontSize=auto.translation+'px';
  translated.style.fontSize=fontSize(appearance.translationSize);
  original.style.fontSize=fontSize(appearance.sourceSize) || auto.source+'px';
}
function controlsInset(bounds) {
  if (!appearance.avoidControls || player.classList.contains('ytp-autohide') ||
      player.classList.contains('ytp-hide-controls')) return 0;
  const selectors=['.ytp-chrome-bottom','.ytp-chrome-controls','.ytp-progress-bar-container'];
  let inset=0;
  for (const selector of selectors) {
    const bar=player.querySelector(selector);
    if (!bar || bar.checkVisibility?.({checkOpacity:true,checkVisibilityCSS:true})===false) continue;
    const rect=bar.getBoundingClientRect();
    const style=getComputedStyle(bar);
    if (!rect.height || !rect.width || rect.top>=bounds.bottom || rect.bottom<=bounds.top ||
        style.visibility==='hidden' || style.opacity==='0') continue;
    inset=Math.max(inset,bounds.bottom-rect.top);
  }
  return inset;
}
function positionRows() {
  if (!overlay.isConnected || !player) return;
  const bounds=player.getBoundingClientRect();
  const top=appearance.positionEdge==='top';
  const edge=top?'top':'bottom', opposite=top?'bottom':'top';
  const limit=Math.max(0,bounds.height-overlay.getBoundingClientRect().height);
  const offset=Math.max(0,Number(appearance.offsetPx)||0);
  const inset=top?0:controlsInset(bounds);
  const value=Math.min(inset+offset,limit)+'px';
  if (overlay.style[opposite]) overlay.style[opposite]='';
  if (overlay.style[edge]!==value) overlay.style[edge]=value;
}
const rowObserver = new ResizeObserver(positionRows);
rowObserver.observe(overlay);
function applyAppearance() {
  const manual=appearance.widthMode==='manual';
  overlay.style.width=manual?Math.max(40,Math.min(90,Number(appearance.widthPercent)||80))+'%':'max-content';
  overlay.style.maxWidth=manual?'100%':'90%';
  overlay.style.backgroundColor = 'rgba(0, 0, 0, '+appearance.backgroundAlpha+')';
  translated.style.color = appearance.translationColor;
  original.style.color = appearance.sourceColor;
  translated.style.fontFamily = fontFamily(appearance.translationFont);
  original.style.fontFamily = fontFamily(appearance.sourceFont);
  applySizes(player?.getBoundingClientRect().width);
  overlay.style.flexDirection = appearance.order === 'sourceFirst' ? 'column-reverse' : 'column';
  positionRows();
}
let configVersion=0;
async function configure() {
  const version=++configVersion;
  reset();
  enabled = false;
  stopped = false;
  retryAt = 0;
  const {enabled:active,preload:pre,preloadCount:count,fullSpeed:full,...settings} = await chrome.storage.local.get({enabled:false,preload:true,preloadCount:20,fullSpeed:false,...styleDefaults});
  if (version!==configVersion || !chrome.runtime.id) return;
  preload=pre && count>0;
  preloadCount=count;
  fullSpeed=full;
  for (const key of Object.keys(styleDefaults)) appearance[key] = settings[key];
  applyAppearance();
  enabled = active;
  if (active) tick();
}
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (pausedDirectionOnly && (changes.sourceLanguage || changes.language)) pausedId=null;
  if (changes.enabled || changes.keyVersion) {
    pausedId=null;
    if (changes.enabled?.newValue) ccTimeline.resetRecovery();
    void configure();
    return;
  }
  const changedKeys=Object.keys(changes);
  if (changedKeys.length && changedKeys.every(key=>['uiTheme','translationEngine','translationMode','contextCount','contextEnabled','includeTranslations'].includes(key))) return;
  const keys = Object.keys(styleDefaults).filter(key=>changes[key]);
  if ((keys.length || changes.preloadCount || changes.preload || changes.fullSpeed) && !changes.sourceLanguage && !changes.language) {
    if (changes.preloadCount || changes.preload || changes.fullSpeed) {
      if (changes.fullSpeed) fullSpeed=changes.fullSpeed.newValue ?? false;
      if (changes.preloadCount) preloadCount=changes.preloadCount.newValue ?? 20;
      if (changes.preload) preload=changes.preload.newValue ?? true;
      if (playback) playback.refill = true;
    }
    for (const key of keys) appearance[key] = changes[key].newValue ?? styleDefaults[key];
    applyAppearance();
    return;
  }
  configure();
});
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
  if (msg.type==='cc-timeline') {
    const media=document.getElementById('movie_player')?.querySelector('video');
    const currentId=new URLSearchParams(location.search).get('v') || location.pathname.split('/')[2];
    if (!media || currentId!==msg.videoId || media.duration===Infinity) return;
    const find=()=>ccTimeline.available(msg.videoId,media).find(t=>{
      const [lang,,,translated]=t.track.split('|');
      const code=translated || (lang.startsWith('native:')?lang.split(':')[1]:lang);
      return !code || code===msg.lang || code.startsWith(msg.lang+'-');
    });
    const track=find();
    if (track) {reply(track);return;}
    ccTimeline.resetRecovery();
    Promise.resolve(ccTimeline.recover(msg.videoId)).then(()=>reply(find()||null),()=>reply(null));
    return true;
  }
  if (msg.type==='cc-probe') {
    reply(true);
    if (!enabled && msg.enabled) void configure();
    return;
  }
  if (msg.type==='line-updated' && currentVideoId()===msg.videoId && !pausedId) {
    const index=playback.track?.rows.findIndex(row=>row.start===msg.start && row.text===msg.text);
    if (index>=0) {
      playback.done.set(index,msg.translation);
      playback.skipped.delete(index);
      if (playback.track===playback.savedTrack) playback.track.rows[index].translation=msg.translation;
    }
    if (cacheTimes.get(msg.text)===msg.start) cache.set(msg.text,msg.translation);
    return;
  }
  if (msg.type==='removed') {
    const id=currentVideoId();
    if (id && msg.videoIds?.includes(id)) {
      pausedId=id;
      pausedDirectionOnly=!!msg.directionOnly;
      reset();
    }
  }
});
configure();
function show(text) {
  if (original.textContent !== current) original.textContent = current;
  if (translated.textContent !== text) translated.textContent = text;
  if (!player.classList.contains('oc-cc-active')) player.classList.add('oc-cc-active');
  if (overlay.parentNode !== player) player.append(overlay);
  positionRows();
}
function videoTitle() {
  const title=document.querySelector('ytd-watch-metadata h1')?.textContent?.trim()
    || document.title.replace(/^(?:\(\d+\) )?(.+?) - YouTube$/, '$1').trim();
  return title.slice(0,150);
}

function newPlayback() {
  return {track:null,done:new Map(),skipped:new Map(),refill:true,retry:0,limit:20,busy:false};
}

function batchFailure(state,indices,result) {
  if (result?.stop && result.error) {
    stopped=true;
    errorText=result.error;
    retryAt=Date.now()+4500;
    return;
  }
  if (result?.exhausted) {
    const error='翻译错误 · '+(result.error || '未获得有效译文');
    for (const i of indices) state.skipped.set(i,error);
    state.retry=0;
    state.attempt=undefined;
    return;
  }
  state.limit=1;
  const index=indices[0];
  const error=result?.error||'本句翻译失败';
  const local=result?.format || result?.fallback || result?.invalidInput;
  // Narrow a failed batch to one cue. A single cue gets at most one retry.
  const exhausted=indices.length===1 && state.attempt===index;
  state.attempt=indices.length===1 && !exhausted ? index : undefined;
  if (exhausted) state.skipped.set(index,error===disconnected?'扩展连接中断':error);
  state.error=error;
  state.retryIndex=index;
  if (exhausted) state.misses=(state.misses||0)+1;
  // Throttle repeated background failures without delaying the next playing cue.
  state.retry=local ? (exhausted && state.misses>=2 ? Date.now()+3000 : 0) : Date.now()+3000;
  if (state.last!==index && !state.done.has(state.last) && !state.skipped.has(state.last)) state.retry=0;
}
async function fill(state,indices) {
  state.busy=Date.now();
  state.requested=indices;
  const {track}=state;
  try {
    const result=await chrome.runtime.sendMessage({
      type:'batch',urgent:indices.includes(state.last),playhead:track.rows[state.last]?.start,videoId:track.videoId,title:videoTitle(),track:track.track,
      hydrate:!state.registered,rows:state.registered?undefined:track.rows,
      items:indices.map(i=>track.rows[i])
    });
    if (playback!==state || !chrome.runtime.id) return;
    if (result?.cached?.length) {
      for (const [i,translation] of result.cached) {
        state.done.set(i,translation);
        state.skipped.delete(i);
      }
      state.registered=true;
      return;
    }
    if (result?.reload && state.registered) {
      state.registered=false;
      return;
    }
    const values=result?.translations;
    const missing=[];
    const aligned=Array.isArray(values) && values.length===indices.length;
    indices.forEach((i,j)=>{
      if (aligned && typeof values[j]==='string' && values[j].trim()) {
        state.done.set(i,values[j]);
        state.skipped.delete(i);
      } else missing.push(i);
    });
    if (missing.length) {
      if (result?.format || aligned) state.registered=true;
      const failed=result?.failed ? missing.filter(i=>result.failed[indices.indexOf(i)]) : missing;
      if (failed.length) batchFailure(state,failed,result);
    } else {
      state.registered=true;
      state.misses=0;
      state.limit=Math.min(20,state.limit*3);
      state.attempt=undefined;
      state.retry=0;
      state.error='';
    }
  } catch {
    if (playback!==state || !chrome.runtime.id) return;
    state.registered=false;
    batchFailure(state,indices,{error:disconnected});
  } finally {
    state.busy=false;
    // Never paint a response directly: the viewer may have sought elsewhere.
    if (playback===state && chrome.runtime.id) tick();
  }
}

async function restoreTrack(videoId,state) {
  state.checkedStorage=true;
  try {
    const track=await chrome.runtime.sendMessage({type:'cachedTrack',videoId});
    if (state!==playback || !track?.rows?.length || !chrome.runtime.id) return;
    state.savedTrack=track;
    tick();
  } catch {
    state.checkedStorage=false;
    state.nextLookup=Date.now()+5000;
  }
}
function timedCue(videoId,text,cc) {
  if (!Number.isFinite(video.currentTime) || video.duration===Infinity ||
      player.classList.contains('ytp-live')) return false;

  const ms=video.currentTime*1000;
  const tracks=ccTimeline.available(videoId,video);
  if (!tracks.length && (cc==='true'||text)) {
    ccTimeline.recover(videoId);
    if (playback.savedTrack) tracks.push(playback.savedTrack);
    else if (preload && fullSpeed && !playback.checkedStorage && Date.now()>=(playback.nextLookup||0))
      void restoreTrack(videoId,playback);
  }
  let candidate, boundary;
  for (const track of tracks) {
    const index=ccTimeline.indexAt(track.rows,ms);
    const cue=track.rows[index];
    // The player can keep the previous line on screen briefly at cue boundaries.
    const previous=track.rows[index-1];
    const lagging=track===playback.track && previous && ms-previous.end<=250 &&
      text && ccTimeline.matches(previous.text,text);
    if (!cue || cue.start>ms) {
      // Start before the first line is visible when CC has one unambiguous track.
      if (!text && cc==='true' && tracks.length===1 && preload && (cue || fullSpeed))
        boundary={track,index,cue:null};
      if (lagging) boundary={track,index,cue:null};
      if (!text && cc==='true' && track===playback.track) boundary={track,index,cue:null};
      continue;
    }
    if (lagging) boundary={track,index,cue};
    const native=track.track.startsWith('native:');
    if (text && ccTimeline.matches(cue.text,text)) {
      if (cue.text===text) {candidate={track,index,cue};break;}
      candidate ??= {track,index,cue};
    } else if (!text && (native || (track===playback.track && cc==='true'))) {
      candidate={track,index,cue};
      break;
    }
  }
  candidate ??= boundary;
  if (!candidate && fullSpeed && preload && cc==='true' && !text && tracks.length===1) {
    const track=tracks[0],index=ccTimeline.indexAt(track.rows,ms);
    candidate={track,index,cue:track.rows[index]?.start<=ms?track.rows[index]:null};
  }
  if (!candidate) return false;
  const {track,index,cue}=candidate;
  if (playback.track!==track) {
    const restored=track===playback.savedTrack;
    playback=newPlayback();
    playback.track=track;
    if (restored) {
      playback.savedTrack=track;
      playback.registered=true;
      track.rows.forEach((row,i)=>{if (row.translation) playback.done.set(i,row.translation);});
    }
  }
  const state=playback;
  if (state.last!==undefined && (index<state.last || index>state.last+1)) {
    state.refill=!state.done.has(index);
  }
  if (state.last!==index && !state.done.has(index)) {
    if (index<state.last) state.skipped.clear();
    state.retry=0;
    state.attempt=undefined;
  }
  state.last=index;
  if (!state.busy && Date.now()>=state.retry) {
    const indices=ccTimeline.plan(track.rows,index,state.done,{
      ms,rate:video.playbackRate,refill:state.refill,skipped:state.skipped,
      count:preload?preloadCount:1,fullSpeed:preload && fullSpeed
    });
    if (!preload && !cue) indices.length=0;
    if (indices.length) {
      state.refill=true;
      const batch=state.limit===1 ? indices.slice(0,1) : ccSemantic.align(track.rows,indices,
        i=>state.done.has(i) || state.skipped.has(i),20);
      void fill(state,batch);
    } else {
      state.refill=false;
    }
  }
  const error=state.skipped.get(index) || (state.retryIndex===index && Date.now()<state.retry && state.error);
  return cue ? {text:cue.text,translation:state.done.get(index),error} : {text:''};
}

async function request(text, version, videoId) {
  busy = Date.now();
  pendingSince = 0;
  let result;
  const start=Math.max(0,Math.round(video.currentTime*1000)||0);
  try {
    result = await chrome.runtime.sendMessage({type:'translate', text, videoId, start, title:videoTitle()});
  } catch {
    result = {error:disconnected, stop:false};
  }
  if (!chrome.runtime.id || generation !== version) return;
  busy = false;
  if (result?.translation) {
    if (cache.size >= 500) {
      const oldest=cache.keys().next().value;
      cache.delete(oldest);
      cacheTimes.delete(oldest);
    }
    cacheTimes.set(text,start);
    cache.set(text, result.translation);
    if (current === text) show(result.translation);
  } else {
    if (current!==text) return;
    stopped=!!(result?.stop && result.error);
    liveFailures++;
    retryAt=stopped ? Date.now()+4500 : result?.exhausted || liveFailures>1 ? Infinity :
      Date.now()+(result?.format?250:3000);
    errorText = result?.error || '翻译暂不可用';
    if (liveFailures>1 && errorText===disconnected) errorText='扩展连接中断';
    if (current) show(cache.get(current) || errorText);
  }
}
function currentVideoId() {
  return new URLSearchParams(location.search).get('v')
    || location.pathname.match(/^\/(?:shorts|live|embed)\/([\w-]{11})/)?.[1];
}
function tick() {
  if (!chrome.runtime.id) {
    clearInterval(timer);
    observer.disconnect();
    rowObserver.disconnect();
    hide();
    return;
  }
  if (!enabled && !metricsPort) return;
  const next = document.getElementById('movie_player');
  const media = next?.querySelector('video');
  const videoId = currentVideoId();
  if (metricsPort) {
    const width=media && videoId ? next.getBoundingClientRect().width : 0;
    if (width!==lastWidth || lastRatio!==devicePixelRatio) {
      lastWidth=width;
      lastRatio=devicePixelRatio;
      try { metricsPort.postMessage({width,ratio:lastRatio}); } catch { metricsPort=null; }
    }
    if (!enabled) return;
  }
  const route = location.pathname + '?' + videoId;
  if (player !== next || video !== media || url !== route) {
    reset();
    stopped = false;
    retryAt = 0;
    observer.disconnect();
    player = next;
    if (player) observer.observe(player,{subtree:true,childList:true,characterData:true});
    video = media;
    url = route;
  }
  if (pausedId && pausedId===videoId) return;
  pausedId=null;
  const now = Date.now();
  // Detach a lost message without letting a late response repaint a newer cue.
  if (busy && now-busy>35000) {
    generation++;
    busy=false;
  }
  if (playback.busy && now-playback.busy>35000) {
    playback={...playback,done:new Map(playback.done),busy:false,registered:false};
  }
  if (stopped && now >= retryAt) { if (overlay.isConnected) hide(); return; }
  const lines = [];
  const activeId = document.querySelector('ytd-watch-flexy[video-id]:not([hidden])')?.getAttribute('video-id');
  const ready = /^[\w-]{11}$/.test(videoId || '') &&
    (location.pathname !== '/watch' || !activeId || activeId === videoId);
  const cc=player?.querySelector('.ytp-subtitles-button')?.getAttribute?.('aria-pressed');
  const watching=cc!=='false' && ready && video && !video.seeking && !player.classList.contains('ad-showing');
  if (watching) {
    const rows = player.querySelectorAll('.ytp-caption-window-container .caption-visual-line');
    for (const line of rows.length ? rows : player.querySelectorAll('.ytp-caption-segment')) {
      const rect = line.getBoundingClientRect();
      if (!rect.width || !rect.height || getComputedStyle(line).visibility === 'hidden') continue;
      lines.push(line.textContent);
    }
  }
  const visible = lines.join(' ').replace(/\s+/g,' ').trim();
  const timed = watching && !stopped && timedCue(videoId,visible,cc);
  if (!!timed !== !!playback.rendered) {
    generation++;
    current='';
    busy=false;
    pendingSince=0;
    hide();
    playback.rendered=!!timed;
  }
  const text = timed ? timed.text : visible;
  if (!text || text.length > 1500) {
    if (current) {
      generation++;
      busy = false;
      current = '';
      pendingSince = 0;
      hide();
    }
    return;
  }
  const bounds = player.getBoundingClientRect();
  applySizes(bounds.width);
  if (timed) {
    current=text;
    show(timed.translation || timed.error || '翻译中...');
    return;
  }
  if (text !== current) {
    if (!stopped) {
      liveFailures=0;
      retryAt=0;
      errorText='';
    }
    // Equal text at a later timestamp can be a different sentence.
    const stamp=Math.round(video.currentTime*1000);
    if (Number.isFinite(stamp) && Math.abs(stamp-(cacheTimes.get(text)??stamp))>=1500) cache.delete(text);
    current = text;
    changed = now;
    pendingSince ||= now;
  }
  if (now < retryAt || stopped) {
    show(cache.get(text) || errorText);
    return;
  }
  retryAt = 0;
  show(cache.get(text) || '翻译中...');
  if (cache.has(text)) {
    pendingSince = 0;
  } else if (!busy && (now - changed >= 75 || (pendingSince && now - pendingSince >= 650))) {
    request(text, generation, videoId);
  }
}
function wake(event) {
  if (document.hidden || !chrome.runtime.id || !enabled) return;
  if (event?.type==='seeked' && event.target===video && !stopped) {
    liveFailures=0;
    retryAt=0;
    if (playback?.track) {
      const target=ccTimeline.indexAt(playback.track.rows,video.currentTime*1000);
      if (playback.skipped.has(target) || playback.retryIndex===target) {
        playback.skipped.clear();
        playback.retry=0;
        playback.attempt=undefined;
        playback.refill=true;
      }
    }
  }
  if (event?.type==='seeked' && event.target===video && playback?.busy && playback.track) {
    const index=ccTimeline.indexAt(playback.track.rows,video.currentTime*1000);
    // A wait for shared work at the old position must not block the new cue.
    if (!playback.done.has(index) && !playback.requested?.includes(index))
      playback={...playback,busy:false,refill:true};
  }
  if (!stopped && errorText===disconnected) retryAt=0;
  if (playback?.error===disconnected) playback.retry=0;
  tick();
}
for (const event of ['pageshow','focus','online']) globalThis.addEventListener?.(event,wake);
for (const event of ['visibilitychange','resume','yt-navigate-finish','playing','seeked','ratechange'])
  document.addEventListener?.(event,wake,true);
const timer = setInterval(tick, 80);
globalThis.__ccCaptionsInstalled=true;
})();
