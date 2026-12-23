// Shared by the isolated player and service worker. Times are milliseconds.
var ccSemantic = globalThis.ccSemantic || (() => {
  // Read legacy switches without overwriting a user's existing preferences.
  const defaults={contextMode:null,preloadMode:null,contextEnabled:null,contextCount:null,preload:true,preloadCount:20,fullSpeed:false};
  function preferences(s) {
    const contextMode=['none','local','global'].includes(s.contextMode)?s.contextMode:
      s.contextEnabled===false || s.contextCount===0?'none':
      s.contextEnabled===true || s.contextCount>0?'local':'global';
    const preloadMode=['off','local','full'].includes(s.preloadMode)?s.preloadMode:
      ['few','many'].includes(s.preloadMode)?'local':
      s.preload===false || s.preloadCount===0?'off':s.fullSpeed?'full':'local';
    return {contextMode,preloadMode};
  }
  // Screen-only captions can lack a language tag. Prefer the effective track language.
  function englishTrack(track='') {
    const [source,,,translated]=track.split('|');
    const code=translated || (source.startsWith('native:')?source.split(':')[1]:source);
    return !code || code==='live' || /^en(?:-|$)/i.test(code);
  }
  function trackRank(track='') {
    if (!track || track==='live' || !englishTrack(track)) return 0;
    const [source,kind,,target,vss]=track.split('|');
    if (target) return 1;
    if (kind==='asr' || /^a\./.test(vss) || /auto.generated|自动生成/i.test(source)) return 2;
    return source.startsWith('native:')?3:4;
  }
  function nextLimit(limit,result) {
    if (result.modelCues>1 && (result.timeout || (result.format && result.modelCues>20) || result.modelMs>18000))
      return Math.min(limit,Math.floor(result.modelCues/2));
    if (result.ok && result.modelMs>0 && result.modelMs<8000 && result.modelCues===limit)
      return Math.min(200,limit*2);
    return limit;
  }
  return {defaults,preferences,englishTrack,trackRank,nextLimit};
})();
