const fixedDirection=Object.freeze({sourceLanguage:'English',language:'简体中文'});
function supportedDirection(s) {
  return selectedSource(s.sourceLanguage)===fixedDirection.sourceLanguage &&
    canonicalLanguage(s.language)===fixedDirection.language;
}
// Retain legacy labels and keys for viewing and deleting previous translations.
const languageNames={English:'英文','简体中文':'简体中文','繁體中文':'繁体中文','日本語':'日文','한국어':'韩文'};
function canonicalLanguage(value) {
  return ({英文:'English',英语:'English',en:'English',繁体中文:'繁體中文',日文:'日本語',日语:'日本語',韩文:'한국어',韩语:'한국어',ja:'日本語',ko:'한국어',zh:'简体中文','zh-Hant':'繁體中文','zh-Hans':'简体中文'})[value]||value;
}
function languageLabel(value) {
  const id=canonicalLanguage(value);
  return languageNames[id]||id;
}
function selectedSource(value) {
  return !value || value==='auto'?'English':canonicalLanguage(value);
}
function sourceForRecord(s) {
  if (s.sourceLanguage && s.sourceLanguage!=='auto') return canonicalLanguage(s.sourceLanguage);
  const [code,,,target]=s.track.split('|');
  const lang=target||(code.startsWith('native:')?code.split(':')[1]:code);
  if (!lang || lang==='live') return 'auto';
  if (/^zh-(TW|HK|Hant)/i.test(lang)) return '繁體中文';
  return canonicalLanguage(lang.split('-')[0]);
}
// A screen capture samples the cue during playback, not necessarily at its start.
const cueText=text=>text.replace(/\s+/g,' ').trim();
const cueId=cue=>cue.start+'|'+cueText(cue.text);
function screenMatch(rows,sample) {
  const text=cueText(sample.text);
  let closest, distance=Infinity;
  for (const row of rows) {
    if (cueText(row.text)!==text) continue;
    if (row.start===sample.start || (row.start<=sample.start && sample.start<row.end)) return row;
    const gap=Math.abs(row.start-sample.start);
    if (gap<distance && gap<(Number.isFinite(row.end)?250:1500)) {
      closest=row;
      distance=gap;
    }
  }
  return closest;
}
// Parsed timelines are non-overlapping. Older releases interleaved all tracks.
function mixedTimeline(s) {
  return !!s?.complete && s.rows.some((r,i)=>r.screen || (i && s.rows[i-1].end>r.start));
}
function preferStored(stored,incoming) {
  if (!stored?.complete || mixedTimeline(stored)) return false;
  if (!incoming.complete) return true;
  return stored.track!==incoming.track &&
    ccSemantic.trackRank(stored.track)>=ccSemantic.trackRank(incoming.track);
}
function combineSessions(a,b) {
  if (!b) return a;
  const [older,newer]=a.updated>b.updated?[b,a]:[a,b];
  if (a.complete || b.complete) {
    const primary=preferStored(older,newer)?older:newer;
    const other=primary===a?b:a;
    const exact=new Map(),samples=new Map();
    for (const r of other.rows) {
      if (!r.translation) continue;
      if (Number.isFinite(r.end) || other.complete && !r.screen) exact.set(cueId(r),r.translation);
      else {
        const text=cueText(r.text);
        if (!samples.has(text)) samples.set(text,[]);
        samples.get(text).push(r);
      }
    }
    const rows=primary.rows.map(row=>{
      const translation=row.translation || exact.get(cueId(row)) ||
        samples.get(cueText(row.text))?.find(r=>row.start<=r.start && r.start<row.end)?.translation;
      return translation?{...row,translation}:row;
    });
    const record={...primary,rows,usage:newer.usage??older.usage,updated:newer.updated,
      title:newer.title && newer.title!==newer.videoId?newer.title:older.title};
    // Keep one recovery copy outside the active timeline and model input.
    const backup=older.timelineBackup || newer.timelineBackup ||
      (mixedTimeline(other) || other.track!==primary.track && other.rows.some(r=>r.translation)
        ?{track:other.track,rows:other.rows}:null);
    if (backup) record.timelineBackup=backup;
    return record;
  }
  const timed=new Map(), byText=new Map(), rows=[];
  const isScreen=(row,session)=>!Number.isFinite(row.end) && (!session.complete || row.screen);
  // Index timed rows first, then fold live samples into the matching intervals.
  for (const session of [older,newer]) for (const row of session.rows) {
    if (isScreen(row,session)) continue;
    const id=cueId(row);
    const previous=timed.get(id);
    timed.set(id,{...row,translation:row.translation||previous?.translation});
  }
  function append(row) {
    const key=cueText(row.text);
    if (!byText.has(key)) byText.set(key,[]);
    byText.get(key).push(row);
    rows.push(row);
  }
  for (const row of timed.values()) append(row);
  for (const session of [older,newer]) for (const row of session.rows) {
    if (!isScreen(row,session)) continue;
    const match=screenMatch(byText.get(cueText(row.text))||[],row);
    if (match) match.translation ||= row.translation;
    else append({...row,screen:true});
  }
  const primary=newer.complete?newer:older.complete?older:newer;
  return {...primary,usage:newer.usage??older.usage,updated:newer.updated,
    title:newer.title && newer.title!==newer.videoId?newer.title:older.title,
    rows:rows.sort((x,y)=>x.start-y.start)};
}
// Rewrite only legacy keys. Both stores change in the same upgrade transaction.
function migrateLanguages(tx) {
  const sessions=tx.objectStore('sessions'),index=tx.objectStore('summaries');
  const request=sessions.openCursor();
  request.onsuccess=()=>{
    const c=request.result;
    if (!c) return;
    const s=c.value;
    s.sourceLanguage=selectedSource(sourceForRecord(s));
    s.language=canonicalLanguage(s.language);
    const key=sessionKey(s);
    if (indexedDB.cmp(key,c.key)===0) { c.continue();return; }
    const existing=sessions.get(key);
    existing.onsuccess=()=>{
      const merged=combineSessions(s,existing.result);
      writeSession(sessions,index,merged);
      index.delete(c.key);
      c.delete();
      c.continue();
    };
  };
}
// Only extension pages and the background worker open this database.
let database;
function openTranslations() {
  if (!database) database=new Promise((resolve,reject)=>{
    const request=indexedDB.open('youtube-cc',4);
    request.onupgradeneeded=event=>{
      if (event.oldVersion>=2) return migrateLanguages(request.transaction);
      const db=request.result;
      const sessions=db.createObjectStore('sessions');
      const summaries=db.createObjectStore('summaries');
      db.createObjectStore('settings');
      // Older caches contain only translated cues, without a title or a total.
      if (!db.objectStoreNames.contains('translations')) return;
      const groups=new Map();
      const cursor=request.transaction.objectStore('translations').openCursor();
      cursor.onsuccess=()=>{
        const c=cursor.result;
        if (c) {
          const [,videoId,track,language,start,end,text]=c.key;
          const id=JSON.stringify([videoId,track,canonicalLanguage(language)]);
          if (!groups.has(id)) groups.set(id,new Map());
          const group=groups.get(id);
          if (!group.has(start) || group.get(start).created<c.value.created)
            group.set(start,{start,end,text,...c.value});
          c.continue();
          return;
        }
        const merged=new Map();
        for (const [id,group] of groups) {
          const [videoId,track,language]=JSON.parse(id);
          const rows=[...group.values()].sort((a,b)=>a.start-b.start);
          const updated=rows.reduce((n,c)=>Math.max(n,c.created),0);
          const record={videoId,track,language,sourceLanguage:selectedSource(sourceForRecord({track})),title:videoId,rows,complete:false,updated};
          const direction=JSON.stringify(sessionKey(record));
          merged.set(direction,combineSessions(record,merged.get(direction)));
        }
        for (const record of merged.values()) writeSession(sessions,summaries,record);
        db.deleteObjectStore('translations');
      };
    };
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>{
      request.result.onversionchange=()=>{request.result.close();database=null;};
      resolve(request.result);
    };
  }).catch(error=>{database=null;throw error;});
  return database;
}
async function transaction(names,mode,action) {
  const db=await openTranslations();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(names,mode);
    tx.onabort=()=>reject(tx.error);
    const request=action(...names.map(name=>tx.objectStore(name)));
    tx.oncomplete=()=>resolve(request?.result);
  });
}
const readSession=key=>transaction(['sessions'],'readonly',s=>s.get(key));
const summaries=()=>transaction(['summaries'],'readonly',s=>s.getAll());
const readKey=()=>transaction(['settings'],'readonly',s=>s.get('key'));
const saveKey=value=>transaction(['settings'],'readwrite',s=>value?s.put(value,'key'):s.delete('key'));
// Track is metadata. The empty legacy track slot groups live and timed cues.
function sessionKey({videoId,language,sourceLanguage}) {
  return [videoId,'',canonicalLanguage(language),selectedSource(sourceLanguage)];
}
function writeSession(data,index,session) {
  // Discard legacy glossary data on the next write without rewriting the whole database.
  const {rows,terms,timelineBackup,...meta}=session;
  const key=sessionKey(meta);
  data.put(timelineBackup?{...meta,rows,timelineBackup}:{...meta,rows},key);
  index.put({...meta,total:rows.length,done:rows.filter(c=>c.translation).length},key);
}
// The summary and the full record share a transaction. Read the committed
// counters here so a stale timeline snapshot cannot erase earlier requests.
function saveSession(session,delta) {
  return transaction(['sessions','summaries'],'readwrite',(data,index)=>{
    const request=index.get(sessionKey(session));
    request.onsuccess=()=>{
      const previous=request.result;
      const usage={...(previous?.usage || session.usage)};
      if (!usage.requests && previous?.done) usage.incompleteHistory=true;
      if (delta?.requests) {
        for (const [key,value] of Object.entries(delta)) usage[key]=(usage[key]||0)+value;
      }
      if (Object.keys(usage).length) session.usage=usage;
      session.updated=Math.max(Date.now(),(previous?.updated||0)+1);
      writeSession(data,index,session);
    };
  });
}
// Keep the video, language pair, source cues and timing. Reset the summary atomically.
function clearTranslations(ids,direction) {
  return transaction(['sessions','summaries'],'readwrite',(data,index)=>{
    for (const id of ids) {
      const range=direction?IDBKeyRange.only(JSON.parse(direction)):IDBKeyRange.bound([id],[id,[]]);
      const request=data.openCursor(range);
      request.onsuccess=()=>{
        const cursor=request.result;
        if (!cursor) return;
        const session=cursor.value;
        for (const row of session.rows) delete row.translation;
        delete session.timelineBackup;
        session.updated=Math.max(Date.now(),(session.updated||0)+1);
        writeSession(data,index,session);
        cursor.continue();
      };
    }
  });
}
function deleteVideos(ids) {
  return transaction(['sessions','summaries'],'readwrite',(data,index)=>{
    for (const id of ids) {
      const range=IDBKeyRange.bound([id],[id,[]]);
      data.delete(range);
      index.delete(range);
    }
  });
}

function youtubeVideoId(tab) {
  if (!tab?.url?.startsWith('https://www.youtube.com/')) return;
  const url=new URL(tab.url);
  const id=url.pathname==='/watch'?url.searchParams.get('v'):
    url.pathname.match(/^\/(?:shorts|live|embed)\/([\w-]{11})(?:\/|$)/)?.[1];
  if (/^[\w-]{11}$/.test(id||'')) return id;
}
