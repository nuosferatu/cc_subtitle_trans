const $=selector=>document.querySelector(selector);
function node(tag,text) {
  const el=document.createElement(tag);
  if (text!==undefined) el.textContent=text;
  return el;
}
const variant=s=>JSON.stringify(sessionKey(s));
const watchURL=id=>'https://www.youtube.com/watch?v='+encodeURIComponent(id);
const searchText=id=>$(id).value.trim().toLowerCase();
function stamp(ms) {
  const n=Math.floor(ms/1000);
  return [Math.floor(n/3600),Math.floor(n/60)%60,n%60].map(v=>String(v).padStart(2,'0')).join(':');
}
let records=[],selected,choice,version=0,last='',data,filter='all';
function thumbnail(id) {
  const wrap=node('span'),image=node('img');
  wrap.className='thumb';
  image.alt='';
  image.loading='lazy';
  image.referrerPolicy='no-referrer';
  image.onerror=()=>{wrap.textContent='CC';};
  image.src='https://i.ytimg.com/vi/'+encodeURIComponent(id)+'/mqdefault.jpg';
  wrap.append(image);
  return wrap;
}
const checked=new Set(), directions=new Map(), selectionOrder=new Map();
let selecting=false,visibleIds=[],batchBusy=false,orderByUser=false;
const unfinished=s=>supportedDirection(s) && (!s.complete || s.done<s.total);
function paintBatch() {
  const count=checked.size;
  const toggle=$('#toggleSelect'),all=$('#selectAll'),download=$('#downloadSelected');
  toggle.title=selecting?'退出选择模式':'选择';
  toggle.setAttribute('aria-label',toggle.title);
  toggle.setAttribute('aria-expanded',String(selecting));
  toggle.disabled=batchBusy || (!selecting && !visibleIds.length);
  all.hidden=$('#clearAll').hidden=download.hidden=$('#eraseSelected').hidden=$('#deleteSelected').hidden=!selecting;
  all.disabled=batchBusy || count===visibleIds.length;
  $('#clearAll').disabled=batchBusy || !count;
  $('#notice').textContent=selecting?'已选 '+count+' / '+visibleIds.length:'全部视频  '+visibleIds.length;
  const running=new Set(jobs.filter(j=>!j.error).map(j=>j.id));
  const chosen=records.filter(s=>checked.has(s.videoId));
  const pending=chosen.some(s=>unfinished(s) && !running.has(variant(s)));
  const stop=!pending && chosen.some(s=>running.has(variant(s)));
  download.title=stop?'停止加载':'全速加载';
  download.setAttribute('aria-label',download.title);
  download.dataset.action=stop?'stop':'start';
  download.disabled=batchBusy || !count || (!pending && !stop);
  $('#deleteSelected').disabled=batchBusy || !count;
  $('#eraseSelected').disabled=batchBusy || !chosen.some(s=>s.done || running.has(variant(s)));
  $('#eraseDirection').disabled=batchBusy || !data || variant(data)!==choice ||
    !records.some(s=>variant(s)===choice && (s.done || running.has(choice)));
  $('#remove').disabled=batchBusy;
  for (const el of document.querySelectorAll('#videos input')) {
    el.hidden=!selecting;
    el.disabled=batchBusy;
    el.checked=checked.has(el.value);
    el.parentNode.querySelector('.thumb').title=selecting?(el.checked?'取消勾选':'勾选视频'):'';
  }
  $('#videoQuery').disabled=batchBusy;
  $('#sort').disabled=selecting;
}
function drawVideos(groups,current) {
  // Keep the list still while each completed batch changes the update timestamp.
  const order=new Map(visibleIds.map((id,i)=>[id,i]));
  if (selecting) {
    for (const id of groups.keys()) if (!selectionOrder.has(id)) selectionOrder.set(id,selectionOrder.size);
  }
  for (const id of checked) if (!groups.has(id)) checked.delete(id);
  const entries=[...groups];
  if (selecting) entries.sort(([a],[b])=>selectionOrder.get(a)-selectionOrder.get(b));
  else if ($('#sort').value==='title') entries.sort((a,b)=>a[1][0].title.localeCompare(b[1][0].title));
  else if (jobs.some(j=>!j.error) && !orderByUser)
    entries.sort(([a],[b])=>(order.get(a)??Infinity)-(order.get(b)??Infinity));
  orderByUser=false;
  visibleIds=entries.map(([id])=>id);
  const container=$('#videos');
  const existing=new Map([...container.children].map(row=>[row.dataset.video,row]));
  for (const [id,row] of existing) if (!groups.has(id)) row.remove();
  for (const [index,[id,list]] of entries.entries()) {
    const s=id===selected?current:list[0];
    const row=existing.get(id)||createVideoRow(id);
    const button=row.querySelector('.videoLink');
    button.setAttribute('aria-current',String(id===selected));
    button.title=s.title||id;
    row.querySelector('b').textContent=button.title;
    row.querySelector('input').setAttribute('aria-label','选择 '+button.title);
    if (container.children[index]!==row) container.insertBefore(row,container.children[index]||null);
  }
  paintBatch();
  paintJobLabels();
}
function createVideoRow(id) {
  const row=node('div'),box=node('input'),card=node('div');
  row.className='videoEntry';
  row.dataset.video=id;
  box.type='checkbox';
  box.value=id;
  box.onchange=()=>{
    if (box.checked) checked.add(id); else checked.delete(id);
    $('#batchNotice').textContent='';
    paintBatch();
  };
  const button=node('button'),details=node('div'),cover=thumbnail(id);
  button.className='videoLink';
  details.append(node('b'),node('small'));
  button.append(cover,details);
  const action=$('#manual').cloneNode(true);
  action.removeAttribute('id');
  card.className='videoCard';
  card.onclick=event=>{
    if (action.contains(event.target)) return;
    if (selecting && cover.contains(event.target)) {
      box.click();
      return;
    }
    selected=id;
    choice=directions.get(id);
    render();
  };
  card.append(button,action);
  row.append(box,card);
  return row;
}
const lineValues=new WeakMap();
let lineNodes=new Map();
function lineKey(id,row) {return JSON.stringify([id,row.start,row.text]);}
// Preserve the current reading position across background translation updates.
function rememberPosition() {
  const container=$('#lines');
  const view=container.getBoundingClientRect();
  const anchors=new Map();
  function remember(section) {
    if (section && !anchors.has(section)) anchors.set(section,section.getBoundingClientRect().top);
  }
  // A translated cue can leave a search result or the “未翻译” filter.
  // Keep the next visible survivor in place without measuring offscreen rows.
  const first=document.elementFromPoint(view.left+view.width/2,view.top+1)?.closest('#lines section');
  // A partially clipped row may grow above the text the reader is looking at.
  const start=first && first.getBoundingClientRect().top<view.top-1?first.nextElementSibling:first;
  for (let el=start;el && el.getBoundingClientRect().top<view.bottom;el=el.nextElementSibling)
    remember(el);
  remember(first);
  return ()=>{
    for (const [el,top] of anchors) {
      if (!el.isConnected) continue;
      const delta=el.getBoundingClientRect().top-top;
      if (Math.abs(delta)>=0.5) container.scrollTop+=delta;
      break;
    }
  };
}
function createLine(row) {
  const section=node('section'),line=node('div'),time=node('a',stamp(row.start));
  time.href=watchURL(data.videoId)+'&t='+Math.floor(row.start/1000)+'s';
  time.target='_blank';
  time.rel='noopener noreferrer';
  time.title='从此处播放';
  line.append(node('strong'),node('span',row.text));
  section.append(time,line);
  return section;
}
function renderLines(reset=true) {
  const container=$('#lines'),q=searchText('#query');
  const next=new Map(),id=data && variant(data);
  for (const row of data?.rows||[]) {
    if (filter!=='all' && (filter==='done')!==!!row.translation) continue;
    if (q && !row.text.toLowerCase().includes(q) && !row.translation?.toLowerCase().includes(q)) continue;
    const key=lineKey(id,row);
    const section=lineNodes.get(key)||createLine(row);
    const value=row.translation||'';
    if (lineValues.get(section)!==value) {
      const translation=section.querySelector('strong');
      translation.textContent=value||'待翻译';
      translation.classList.toggle('missing',!value);
      lineValues.set(section,value);
    }
    next.set(key,section);
  }
  for (const [key,el] of lineNodes) if (!next.has(key)) el.remove();
  if (!next.size) {
    if (!container.firstChild) {
      const empty=node('div','没有匹配的字幕');
      empty.className='empty';
      container.append(empty);
    }
  } else {
    if (!lineNodes.size) container.querySelector('.empty')?.remove();
    let cursor=container.firstChild;
    const tail=document.createDocumentFragment();
    for (const el of next.values()) {
      if (!cursor) tail.append(el);
      else if (el===cursor) cursor=cursor.nextSibling;
      else container.insertBefore(el,cursor);
    }
    if (tail.firstChild) container.append(tail);
  }
  lineNodes=next;
  if (reset) container.scrollTop=0;
}
function directionLabel(s) {
  return languageLabel(selectedSource(s.sourceLanguage))+' → '+languageLabel(s.language);
}
function fitDirection(select) {
  if (CSS.supports('field-sizing','content')) return;
  // Older Chrome builds size a select from its widest option.
  const probe=document.createElement('select');
  probe.style.cssText='position:absolute;visibility:hidden;width:max-content';
  probe.append(select.selectedOptions[0].cloneNode(true));
  select.after(probe);
  select.style.width=probe.offsetWidth+'px';
  probe.remove();
}
async function render() {
  const ticket=++version;
  const groups=new Map(),q=searchText('#videoQuery');
  for (const s of records) {
    if (q && !(s.videoId+' '+s.title).toLowerCase().includes(q)) continue;
    if (!groups.has(s.videoId)) groups.set(s.videoId,[]);
    groups.get(s.videoId).push(s);
  }
  if (!groups.has(selected)) {selected=groups.keys().next().value;choice=null;}
  const variants=groups.get(selected)||[];
  const current=variants.find(s=>variant(s)===choice)||variants.find(supportedDirection)||variants[0];
  if (current) directions.set(selected,variant(current));
  drawVideos(groups,current);
  if (!current) {
    data=null;
    $('article').hidden=true;
    lineNodes.clear();
    $('#lines').replaceChildren();
    $('#empty').textContent=q?'没有匹配的视频':'暂无翻译记录';
    $('#empty').hidden=false;
    return;
  }
  choice=variant(current);
  paintManual();
  const changed=!data || variant(data)!==choice;
  const options=JSON.stringify(variants.map(variant));
  if (!changed && current.updated===data.updated && $('#variant').dataset.options===options) return;
  let next;
  try { next=await readSession(sessionKey(current)); }
  catch { if (ticket===version) {last='';$('#notice').textContent='读取失败，请重试';} return; }
  if (ticket!==version || !next) return;
  const restore=changed?null:rememberPosition();
  data=next;
  if (supportedDirection(next) && mixedTimeline(next)) {
    void chrome.runtime.sendMessage({type:'repair-timeline',videoId:next.videoId}).then(result=>{
      if (data!==next) return;
      if (result?.ok) void refresh();
      else $('#manualNotice').textContent='检测到重叠字幕，请打开视频并开启英文 CC 后刷新记录';
    }).catch(()=>{});
  }
  renderUsage(next);
  paintManual();
  $('article').hidden=false;
  $('#empty').hidden=true;
  const title=$('#watch');
  title.textContent=title.title=data.title||selected;
  title.href=watchURL(selected);
  $('#variant').replaceChildren(...variants.map(s=>new Option(directionLabel(s),variant(s))));
  $('#variant').disabled=variants.length===1;
  $('#variant').value=choice;
  fitDirection($('#variant'));
  $('#variant').dataset.options=options;
  if (changed) $('#query').value='';
  renderLines(changed);
  restore?.();
}
async function refresh() {
  try {
    const next=(await summaries()).sort((a,b)=>b.updated-a.updated);
    const signature=JSON.stringify(next);
    if (signature===last) return;
    last=signature;
    records=next;
    await render();
  } catch {last='';$('#notice').textContent='读取失败，请重试';}
}
$('#variant').onchange=e=>{fitDirection(e.target);choice=e.target.value;render();};
$('#videoQuery').oninput=()=>{checked.clear();$('#batchNotice').textContent='';render();};
$('#sort').onchange=()=>{orderByUser=true;render();};
$('#query').oninput=()=>renderLines();
for (const button of $('#filter').children) button.onclick=()=>{
  filter=button.value;
  for (const el of $('#filter').children) el.setAttribute('aria-pressed',String(el===button));
  renderLines();
};
let usageWorkerReady=true;
const reloadHint='翻译后台未就绪，请在 Chrome 扩展管理页重新加载「CC 字幕翻译」';
async function checkTranslationWorker() {
  try {
    const status=await chrome.runtime.sendMessage({type:'history-status'});
    usageWorkerReady=status?.usageVersion===1;
    if (data) renderUsage(data);
    if (status?.clearTranslations) return true;
  } catch { /* A stale service worker may not handle history messages. */ }
  $('#batchNotice').textContent=reloadHint;
  return false;
}
async function eraseTranslations(single) {
  if (batchBusy) return;
  const message={type:'clear-translations',videoIds:single?[data?.videoId]:[...checked]};
  if (!message.videoIds.length) return;
  if (single) {
    if (!data || variant(data)!==choice) return;
    message.direction=choice;
  }
  const scope=single?'《'+(data.title||data.videoId)+'》中「'+directionLabel(data)+'」的译文':
    '所选 '+checked.size+' 个视频所有翻译方向的译文';
  if (!confirm('删除'+scope+'？原文、时间轴和视频记录会保留。相关翻译将停止，已删除的译文无法恢复。')) return;
  batchBusy=true;
  paintManual();
  const notice=$('#batchNotice');
  notice.textContent='';
  try {
    if (!await checkTranslationWorker()) return;
    const result=await chrome.runtime.sendMessage(message);
    if (!result?.ok) {
      notice.textContent=result?.error || (result?'记录已变化或正在处理，请刷新后重试':reloadHint);
      return;
    }
    last='';
    await loadJobs();
    await refresh();
  } catch { notice.textContent='无法确认清除结果，请刷新记录页检查'; }
  finally {batchBusy=false;paintManual();}
}
$('#eraseDirection').onclick=()=>eraseTranslations(true);
$('#eraseSelected').onclick=()=>eraseTranslations(false);
$('#remove').onclick=async()=>{
  const videoId=data?.videoId;
  if (!videoId || !confirm('永久删除《'+(data.title||videoId)+'》的整条视频记录？所有语言的原文、译文和进度都会删除，无法恢复。当前播放页将暂停翻译。')) return;
  try {
    const result=await chrome.runtime.sendMessage({type:'delete',videoId});
    if (!result?.ok) throw Error();
    await refresh();
  } catch {$('#notice').textContent='删除失败，请重试';}
};

let jobs=[];
const changing=new Set();
// Both buttons use the same cue-weighted calculation. The detail scope has one direction.
function paintTask(button,list,tasks,sidebar=false) {
  const valid=list.filter(s=>supportedDirection(s));
  const active=valid.some(s=>tasks.has(variant(s)) && !tasks.get(variant(s)).error);
  const pending=valid.some(s=>unfinished(s) && (!tasks.has(variant(s)) || tasks.get(variant(s)).error));
  const blocked=!valid.length;
  const done=!blocked && !active && !pending;
  const stop=active && !pending;
  const state=stop?'running':done?'done':'idle';
  const total=valid.reduce((sum,s)=>sum+s.total,0);
  const count=valid.reduce((sum,s)=>sum+Math.min(s.total,Math.max(s.done,tasks.get(variant(s))?.done||0)),0);
  const known=valid.every(s=>s.complete);
  const pct=known && total?100*count/total:0;
  const error=valid.filter(unfinished).map(s=>tasks.get(variant(s))?.error).find(Boolean);
  const label=blocked?'仅支持英文到简体中文':stop?'停止加载':done?'已全部翻译':'全速加载';
  const scope=sidebar?'英文 → 简体中文':list.length?directionLabel(list[0]):'';
  button.disabled=blocked || done || batchBusy || valid.some(s=>changing.has(variant(s))) ||
    (!sidebar && (!data || variant(data)!==choice));
  renderTaskButton(button,{state,pct,known,label,scope,videoTitle:sidebar && (list[0].title||list[0].videoId)});
  if (!sidebar) {
    $('#manualNotice').textContent=blocked?'旧版记录，仅供查看':error||'';
    return;
  }
  const videoId=list[0].videoId;
  button.onclick=()=>batchAction(stop?'stop':'start',videoId);
  const status=button.parentNode.querySelector('small');
  status.className=error?'failed':'';
  status.textContent=error?'翻译失败 · 重试':'';
  if (error) button.title=error+' · '+button.title;
}
function paintJobLabels() {
  const tasks=new Map(jobs.map(j=>[j.id,j]));
  const grouped=new Map();
  for (const s of records) {
    if (!grouped.has(s.videoId)) grouped.set(s.videoId,[]);
    grouped.get(s.videoId).push(s);
  }
  for (const el of document.querySelectorAll('.videoEntry')) {
    const list=grouped.get(el.dataset.video);
    if (list) paintTask(el.querySelector('.taskButton'),list,tasks,true);
  }
  paintTask($('#manual'),records.filter(s=>variant(s)===choice),tasks);
}
$('#toggleSelect').onclick=()=>{
  selecting=!selecting;
  checked.clear();
  selectionOrder.clear();
  $('#batchNotice').textContent='';
  if (selecting) {
    for (const id of visibleIds) selectionOrder.set(id,selectionOrder.size);
    paintBatch();
  } else {
    orderByUser=true;
    render();
  }
};
$('#selectAll').onclick=()=>{
  for (const id of visibleIds) checked.add(id);
  $('#batchNotice').textContent='';
  paintBatch();
};
$('#clearAll').onclick=()=>{
  checked.clear();
  $('#batchNotice').textContent='';
  paintBatch();
};
async function batchAction(action,videoId) {
  const scope=videoId?new Set([videoId]):checked;
  if (batchBusy || !scope.size) return;
  const ids=[...scope];
  const active=new Set(jobs.filter(j=>!j.error).map(j=>j.id));
  const targets=records.filter(s=>scope.has(s.videoId) &&
    (action==='stop'?active.has(variant(s)):unfinished(s) && !active.has(variant(s)))).map(variant);
  if (action==='delete') {
    if (!confirm('永久删除所选 '+ids.length+' 个视频的全部记录？所有语言的原文、译文和进度都会删除，无法恢复。相关翻译将停止。')) return;
  } else {
    if (!targets.length) return;
    if (action==='start' && (!videoId || targets.length>1) && !confirm('补齐 '+targets.length+' 个视频中缺失的英文到简体中文译文？将使用 DeepSeek 额度。')) return;
  }
  batchBusy=true;
  paintManual();
  const notice=$('#batchNotice');
  notice.textContent='处理中…';
  try {
    const result=await chrome.runtime.sendMessage({type:'history-batch',action,items:action==='delete'?ids:targets});
    if (!result?.ok) throw Error();
    if (action==='delete' && !result.failed) { checked.clear();selectionOrder.clear();selecting=false;orderByUser=true; }
    await loadJobs();
    await refresh();
    notice.textContent=result.failed?result.failed+' 项操作失败，请重试':'';
  } catch { notice.textContent='操作中断，请检查记录后重试'; }
  finally {batchBusy=false;paintManual();}
}
$('#downloadSelected').onclick=()=>batchAction($('#downloadSelected').dataset.action);
$('#deleteSelected').onclick=()=>batchAction('delete');
function paintManual() {
  paintBatch();
  paintJobLabels();
}
async function loadJobs() {
  const result=await chrome.storage.local.get({manualJobs:[]});
  jobs=result.manualJobs;
  paintManual();
}
chrome.storage.onChanged.addListener((changes,area)=>{
  if (area!=='local' || !changes.manualJobs) return;
  jobs=changes.manualJobs.newValue||[];
  paintManual();
  void refresh();
});
$('#manual').onclick=()=>{
  if (data && variant(data)===choice) return changeTask(choice,$('#manual').dataset.state==='running');
};
async function changeTask(id,stop) {
  if (changing.has(id) || batchBusy) return;
  changing.add(id);
  directions.set(JSON.parse(id)[0],id);
  $('#batchNotice').textContent='';
  paintManual();
  let error='';
  try {
    const result=await chrome.runtime.sendMessage({type:stop?'manual-stop':'manual-start',id});
    if (!result?.ok) error=result?.error||'操作失败，请重试';
    await loadJobs();
    await refresh();
  } catch { error='无法连接扩展，请重试'; }
  finally {
    changing.delete(id);
    paintManual();
    if (error) $(id===choice?'#manualNotice':'#batchNotice').textContent=error;
  }
};
void loadJobs();
void checkTranslationWorker();

refresh();
setInterval(()=>{if (!document.hidden) refresh();},2000);
document.addEventListener('visibilitychange',()=>{if (!document.hidden) refresh();});

function renderUsage({usage,rows}) {
  const {requests=0,reported=0,input=0,output=0,hits=0,ms=0,measured=0,requested=0,limited=0}=usage||{};
  const total=n=>n.toLocaleString('zh-CN');
  const historyGap=usage?.incompleteHistory || (!requests && rows.some(row=>row.translation));
  const summary=reported?total(input+output)+' Tokens':
    requests?'已请求 '+total(requests)+' 次，未收到 Token 用量':
    historyGap?'历史记录缺少用量数据':'尚未发起翻译请求';
  $('#usage summary').textContent='用量 · '+summary;
  const fields=[];
  if (!usageWorkerReady) fields.push('统计后台版本不匹配，请在扩展管理页重新加载插件');
  if (historyGap) fields.push('部分历史译文没有请求记录，无法补算用量');
  if (!requests && !historyGap) fields.push('发起翻译后会自动统计，读取已有译文不计费');
  if (requests && !reported) fields.push('未收到用量的请求不计入 Token 和费用估算');
  if (reported) {
    // DeepSeek Flash, CNY per million tokens, off-peak to peak.
    const cost=(hits*0.02+(input-hits)+output*4)/1e6;
    fields.push('输入 '+total(input),'输出 '+total(output),'未命中输入 '+total(input-hits),'缓存命中率 '+(input?(hits/input*100).toFixed(1)+'%':'—'),
      '估算费用 ¥'+cost.toFixed(6)+'–'+(cost*2).toFixed(6));
  }
  if (requests) fields.push('请求 '+requests+' 次','平均耗时 '+(ms/requests/1000).toFixed(2)+' 秒');
  if (measured) fields.push('平均每次 '+(requested/measured).toFixed(1)+' 条');
  if (limited) fields.push('上下文超出预算，已缩减 '+limited+' 次');
  if (reported && reported<requests) fields.push('仅统计 '+reported+' / '+requests+' 次请求的用量');
  $('#usageDetails').textContent=fields.join('　');
}
