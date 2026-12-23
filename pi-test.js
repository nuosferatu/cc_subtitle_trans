// Isolated service-worker fixture. No API key, browsing data or external network.
importScripts('vendor/pi.js','semantic.js','skills.js','model.js');
const report=fetch.bind(self);
let calls,scenario;
const check=(ok,message)=>{if (!ok) throw Error(message);};
const rows=['I want','to create a world.'].map((text,i)=>({text,start:i*2000,end:i*2000+2000}));
const usage={prompt_tokens:120,completion_tokens:30,prompt_tokens_details:{cached_tokens:90},total_tokens:150};
const answer=JSON.stringify({translations:[{id:0,text:'我想'},{id:1,text:'创造一个世界。'}]});
self.fetch=async (url,options)=>{
  const body=JSON.parse(options.body);
  calls.push({url,body,options});
  if (scenario==='abort') {
    return new Promise((resolve,reject)=>{
      const abort=()=>reject(new DOMException('Cancelled','AbortError'));
      if (options.signal.aborted) abort();
      else options.signal.addEventListener('abort',abort,{once:true});
    });
  }
  if (typeof scenario==='number') return Response.json({error:{message:'test'}},{status:scenario});
  check(body.stream && body.stream_options?.include_usage,'Pi streaming usage required');
  const query=scenario?.startsWith?.('get_') && calls.length===1;
  const name=query?scenario:'submit_translations';
  const text=query?(scenario==='get_subtitles' || scenario==='get_translations'?'{"ids":[0,2,70]}':'{}'):
    scenario==='single'?JSON.stringify({translations:[{id:0,text:'单条'}]}):
    scenario==='badId'?JSON.stringify({translations:[{id:99,text:'错误'}]}):scenario==='broken' || (scenario==='retry' && calls.length===1)?'{}':answer;
  const chunks=[text.slice(0,8),text.slice(8)].map((content,i)=>'data: '+JSON.stringify({
    usage:i===1 && scenario!=='tail'?usage:undefined,id:'mock',object:'chat.completion.chunk',model:body.model,
    choices:[{index:0,delta:{role:'assistant',tool_calls:[{index:0,...(i===0?{id:'call_'+calls.length,type:'function'}:{}),
      function:{...(i===0?{name}:{}),arguments:content}}]},finish_reason:i===1?'tool_calls':null}]
  })+'\n\n');
  if (scenario==='tail') chunks.push('data: '+JSON.stringify({
    id:'mock',object:'chat.completion.chunk',model:body.model,choices:[],
    usage:{prompt_tokens:120,completion_tokens:30,prompt_cache_hit_tokens:90,total_tokens:150}
  })+'\n\n');
  return new Response(chunks.join('')+'data: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}});
};
async function validatePi(){
  async function run(expected,signal) {
    calls=[];
    const metrics=[];
    const data=await translateRows('mock','简体中文',rows,[0,1],15,'English',signal,(_,u)=>metrics.push(u));
    check(metrics.length===expected && metrics.every(u=>u?.prompt_tokens===120 && u.completion_tokens===30 && (u.prompt_cache_hit_tokens??u.prompt_tokens_details?.cached_tokens)===90),'usage '+JSON.stringify(metrics));
    check(data.get(1)==='创造一个世界。','Pi output');
    check(calls.length===expected,'request count');
    const {url,body,options}=calls[0];
    check(url==='https://api.deepseek.com/chat/completions' && body.model==='deepseek-flash','model');
    check(options.redirect==='error' && options.credentials==='omit','privacy');
    check(new Headers(options.headers).get('authorization')==='Bearer mock','credential');
    check(body.tool_choice==='required' && body.thinking.type==='disabled','payload');
    check(body.stream===true && body.tools.length===5,'engine');
    return body.messages;
  }
  const messages=await run(1);
  const task=JSON.parse(messages[1].content);
  check(!task.groups && task.cues.length===2 && task.required_lines===2 && task.cues[1].start_ms===2000,'flat timed cues');
  check(ccSubtitleSkills.length===2 && ccSubtitleSkills.every(skill=>messages[0].content.includes(skill)),'missing skills');
  scenario='tail';
  await run(1);
  await CCPi.close('fixture');
  const totals=await CCPi.usage('fixture');
  check(totals.models['deepseek/deepseek-flash'].totalTokens===300,'durable reopen usage');
  calls=[];
  const parallel=await Promise.all(['videoA','videoA','videoB'].map(id=>
    translateRows('mock','简体中文',rows,[0,1],15,'English',undefined,undefined,id)));
  check(parallel.every(data=>data.get(0)==='我想') && calls.length===3,'parallel durable sessions');
  check((await CCPi.usage('videoA')).models['deepseek/deepseek-flash'].totalTokens===300,'parallel aggregate');
  check((await CCPi.usage('videoB')).models['deepseek/deepseek-flash'].totalTokens===150,'isolated video');
  const resume=async callback=>translateRows('mock','简体中文',rows,[0,1],15,'English',undefined,callback,'videoB');
  await CCPi.close('videoB');
  let receipt;
  check((await resume((ms,u,info)=>{receipt=info.receipt;})).get(1)==='创造一个世界。' &&
    calls.length===3 && receipt,'recover settled batch without fetching');
  await CCPi.acknowledge('videoB',[receipt]);
  await CCPi.close('videoB');
  await resume();
  check(calls.length===4,'acknowledged result not replayed');
  await CCPi.remove('videoA');
  await CCPi.remove('videoB');
  check(!(await indexedDB.databases()).some(d=>d.name.endsWith('videoA')),'durable delete');
  scenario='retry';
  await run(2);
  check(calls[1].body.messages.length===3,'retry feedback');
  for (scenario of ['get_subtitles','get_translations','get_video_info','get_translation_progress']) {
    calls=[];
    const extras=Array.from({length:70},(_,i)=>({start:5000+i*2000,end:6000+i*2000,
      text:'cue-'+(i+2),translation:'译-'+(i+2)}));
    let stats;
    const queried=await translateRows('mock','简体中文',[...rows,...extras],[0,1],50,'English',undefined,
      (ms,u,meta)=>{stats={u,meta};});
    const follow=calls[1]?.body,tool=follow?.messages.find(m=>m.role==='tool');
    check(queried.size===2 && calls.length===2 && follow.tool_choice.function.name==='submit_translations' &&
      tool && !tool.content.includes('cue-70') && !tool.content.includes('译-70'),'query boundaries '+scenario);
    if (scenario==='get_subtitles') check(tool.content.includes('cue-2'),'source query');
    if (scenario==='get_translations') check(tool.content.includes('译-2'),'neighbor query');
    check(stats.u.prompt_tokens===240 && stats.meta.rounds===2,'both rounds metered');
  }
  scenario='single';
  calls=[];
  const one=await translateRows('mock','简体中文',rows,[0],0);
  check(one.size===1 && calls.length===1 && calls[0].body.tools.length===1 &&
    calls[0].body.tool_choice.function.name==='submit_translations','no context no reads');
  for (scenario of ['broken','badId',401,402,429,503,'abort']) {
    const ctrl=new AbortController();
    if (scenario==='abort') setTimeout(()=>ctrl.abort(),60);
    let error;
    try { await run(1,ctrl.signal); } catch(e) {error=e;}
    check(error && (scenario==='broken'||scenario==='badId'?error.format:scenario==='abort'?ctrl.signal.aborted:error.status===scenario),'error mapping '+scenario+' '+error);
    check(calls.length===(scenario==='broken'||scenario==='badId'||scenario===503?2:1),'retry cap '+scenario);
  }
}
self.addEventListener('install',event=>event.waitUntil(validatePi().then(
  ()=>report('/pi-result?ok'),err=>report('/pi-result?'+encodeURIComponent(scenario+' '+err.stack)))));
