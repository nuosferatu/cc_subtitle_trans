(()=>{
  const button=document.getElementById('download');
  const notice=document.getElementById('downloadNotice');
  let current,busy=false,version=0,failure='';
  async function refreshDownload() {
    if (busy) return;
    const ticket=++version;
    try {
      const [tab]=await chrome.tabs.query({active:true,currentWindow:true,url:'https://www.youtube.com/*'});
      if (ticket!==version) return;
      const videoId=youtubeVideoId(tab);
      if (current?.videoId!==videoId) failure='';
      if (!videoId) {
        current=null;
        button.disabled=true;
        notice.textContent='';
        renderTaskButton(button,{state:'idle',pct:0,known:true,label:'请打开 YouTube 视频',scope:'英文 → 简体中文'});
        return;
      }
      const key=sessionKey({videoId,...fixedDirection});
      const [summary,{manualJobs}]=await Promise.all([
        transaction(['summaries'],'readonly',store=>store.get(key)),
        chrome.storage.local.get({manualJobs:[]})
      ]);
      if (ticket!==version) return;
      current={videoId,tabId:tab.id};
      const job=manualJobs.find(j=>j.id===JSON.stringify(key));
      const running=job && !job.error;
      const known=!!summary?.complete;
      const done=known && summary.done===summary.total;
      const state=running?'running':done?'done':'idle';
      const pct=known && summary.total?100*summary.done/summary.total:0;
      const label=running?'停止加载':done?'已全部翻译':'全速加载';
      renderTaskButton(button,{state,pct,known,label,scope:'英文 → 简体中文'});
      button.disabled=state==='done';
      notice.textContent=running || done?'':failure || job?.error || '';
    } catch {
      if (ticket!==version) return;
      button.disabled=true;
      notice.textContent='无法读取下载状态';
    }
  }
  button.onclick=async()=>{
    if (busy || !current || button.disabled) return;
    busy=button.disabled=true;
    button.setAttribute('aria-busy','true');
    ++version;
    const stop=button.dataset.state==='running';
    notice.textContent='';
    try {
      const result=await chrome.runtime.sendMessage({...current,type:stop?'popup-stop':'popup-start'});
      failure=result?.ok?'':result?.error || '请重新加载插件后重试';
    } catch { failure='无法更新任务，请重试'; }
    finally {
      button.removeAttribute('aria-busy');
      busy=false;
      await refreshDownload();
    }
  };
  chrome.storage.onChanged.addListener((changes,area)=>{
    if (area==='local' && changes.manualJobs) void refreshDownload();
  });
  // Playback can update the summary even when no manual job is active.
  setInterval(refreshDownload,1500);
  void refreshDownload();
})();
