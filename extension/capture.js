// MAIN world: copy only caption responses already requested by the player.
// Do not pass request headers, signed URLs or unrelated response bodies.
(() => {
  if (window.__ccCaptureInstalled) return;
  window.__ccCaptureInstalled=true;
  function identify(url) {
    try {
      const u = new URL(url, location.href);
      if (u.origin !== location.origin || u.pathname !== '/api/timedtext') return;
      const p = u.searchParams;
      const videoId = p.get('v');
      if (!/^[\w-]{11}$/.test(videoId || '')) return;
      const track = ['lang','kind','name','tlang','vssId'].map(k=>p.get(k)||'').join('|');
      return {videoId,track};
    } catch {}
  }
  function emit(meta, body) {
    if (typeof body === 'string' && body.length && body.length <= 8000000) {
      document.dispatchEvent(new CustomEvent('oc-cc-track',{detail:JSON.stringify({...meta,body})}));
    }
  }
  const originalFetch = window.fetch;
  window.fetch = function(...args) {
    const pending = originalFetch.apply(this,args);
    pending.then(res=>{
      const meta = identify(res.url);
      if (meta && res.ok) return res.clone().text().then(text=>emit(meta,text));
    }).catch(()=>{});
    return pending;
  };
  const open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function(method,url,...args) {
    const result = open.call(this,method,url,...args);
    const meta = identify(url);
    if (meta) this.addEventListener('load',function(){
      if (this.status !== 200 || !identify(this.responseURL)) return;
      if (!this.responseType || this.responseType==='text') emit(meta,this.responseText);
      else if (this.responseType==='json') emit(meta,JSON.stringify(this.response));
      else if (this.responseType==='arraybuffer') emit(meta,new TextDecoder().decode(this.response));
      else if (this.responseType==='blob') this.response.text().then(text=>emit(meta,text)).catch(()=>{});
    },{once:true});
    return result;
  };
})();
