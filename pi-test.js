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
  check(body.stream,'Pi streaming required');
  const text=scenario==='broken' || (scenario==='retry' && calls.length===1)?'{':answer;
  const chunks=[text.slice(0,8),text.slice(8)].map((content,i)=>'data: '+JSON.stringify({
    usage:i===1?usage:undefined,id:'mock',object:'chat.completion.chunk',model:body.model,
    choices:[{index:0,delta:{role:'assistant',content},finish_reason:i===1?'stop':null}]
  })+'\n\n');
  return new Response(chunks.join('')+'data: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}});
};
async function validatePi(){
  async function run(expected,signal) {
    calls=[];
    const metrics=[];
    const data=await translateRows('mock','简体中文',rows,[0,1],15,'English',signal,{onUsage:(_,u)=>metrics.push(u)});
    check(metrics.length===expected && metrics.every(u=>u?.prompt_tokens===120 && u.completion_tokens===30 && (u.prompt_cache_hit_tokens??u.prompt_tokens_details?.cached_tokens)===90),'usage '+JSON.stringify(metrics));
    check(data.get(1)==='创造一个世界。','Pi output');
    check(calls.length===expected,'request count');
    const {url,body,options}=calls[0];
    check(url==='https://api.deepseek.com/chat/completions' && body.model==='deepseek-flash','model');
    check(options.redirect==='error' && options.credentials==='omit','privacy');
    check(new Headers(options.headers).get('authorization')==='Bearer mock','credential');
    check(body.response_format.type==='json_object' && body.thinking.type==='disabled','payload');
    check(body.stream===true && !body.tools,'engine');
    return body.messages;
  }
  const messages=await run(1);
  check(ccSubtitleSkills.length===2 && ccSubtitleSkills.every(skill=>messages[0].content.includes(skill)),'missing skills');
  scenario='retry';
  await run(2);
  check(calls[1].body.messages.length===3,'retry feedback');
  for (scenario of ['broken',401,402,429,503,'abort']) {
    const ctrl=new AbortController();
    if (scenario==='abort') setTimeout(()=>ctrl.abort(),60);
    let error;
    try { await run(1,ctrl.signal); } catch(e) {error=e;}
    check(error && (scenario==='broken'?error.format:scenario==='abort'?ctrl.signal.aborted:error.status===scenario),'error mapping '+scenario+' '+error);
    check(calls.length===(scenario==='broken'||scenario===503?2:1),'retry cap '+scenario);
  }
}
self.addEventListener('install',event=>event.waitUntil(validatePi().then(
  ()=>report('/pi-result?ok'),err=>report('/pi-result?'+encodeURIComponent(err.message)))));
