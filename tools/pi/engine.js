import {BACKGROUND_CONTEXT as ctx} from '@earendil-works/chord/context';
import {createModels} from '@earendil-works/pi-ai/models';
import {deepseekProvider} from '@earendil-works/pi-ai/providers/deepseek';
import {Harness, createRegistry, defineExtension, hook, GenerationTask, UsageDoc, defineDoc, defineTool, ToolTask} from '@earendil-works/pi-durable';
import {IndexedDbStorage} from '@earendil-works/pi-durable/storage/indexeddb';

import {arr,int,obj,str} from '@earendil-works/pi-schema';

const sessions=new Map();
const dbName=id=>'cc-pi-en-zh-v1-'+id;
const agent={model:{provider:'deepseek',modelId:'deepseek-flash'},thinkingLevel:'off',maxTurns:2};

// Only compact receipts survive here. No API keys or repeated transcript prefixes.
const Pending=defineDoc({kind:'cc.pending',version:1,scope:'session',
  initial:()=>({batches:{}}),checkpointWhen:()=>true});
async function batchKey(call) {
  const bytes=new TextEncoder().encode(JSON.stringify(call.cues));
  const hash=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
}
const submitName='submit_translations';
const idsSchema=obj({ids:arr(int({minimum:0}),{minItems:1,maxItems:10})});
function subtitleTools(calls) {
  const read=(name,description,parameters,query)=>defineTool({
    name,description,parameters,replay:'safe',
    execute(args,api) {
      const call=calls.get(api.conversationId);
      if (!call?.context) throw Error('Context unavailable');
      const result=query(call.context,args);
      return {output:[{type:'text',text:JSON.stringify(result)}]};
    }
  });
  return [
    defineTool({
      name:submitName,description:'Submit all requested translations in order exactly once. Ends this batch.',
      parameters:obj({translations:arr(obj({id:int({minimum:0}),text:str({minLength:1})}),{minItems:1,maxItems:200})}),
      replay:'safe',
      execute(args) {
        // A tool only stages a candidate. The worker owns ID checks and the final write.
        return {details:args,control:{terminate:true}};
      }
    }),
    read('get_subtitles','Read original text and timing for up to 10 in-scope IDs.',idsSchema,
      (c,{ids})=>c.sources(ids)),
    read('get_translations','Read existing translations beside the targets only.',idsSchema,
      (c,{ids})=>c.neighbors.filter(r=>ids.includes(r.id))),
    read('get_video_info','Read the caption time range and language pair.',obj({}),c=>c.info),
    read('get_translation_progress','Read available and translated cue counts.',obj({}),c=>c.progress())
  ];
}

async function openSession(id) {
  const calls=new Map(), contexts=new WeakMap();
  const models=createModels();
  models.setProvider(deepseekProvider());
  const stream=models.streamSimple.bind(models);
  models.streamSimple=(model,context,options)=>{
    const call=contexts.get(context.messages[0]);
    if (!call) throw Error('Missing translation input');
    return stream(model,context,{...options,apiKey:call.key,maxTokens:call.maxTokens,
      fetch:async(url,init)=>{
        if (String(url)!=='https://api.deepseek.com/chat/completions') throw Error('Unexpected Pi request');
        const headers={'Content-Type':'application/json',Authorization:'Bearer '+call.key};
        const res=await fetch(url,{...init,headers,credentials:'omit',redirect:'error'});
        call.status=res.status;
        return res;
      }});
  };
  const registry=createRegistry();
  const tools=subtitleTools(calls);
  registry.install(defineExtension({name:'subtitles',tools,hooks:[
    hook(ToolTask,{
      afterTool(tool,result) {
        if (result.isError || tool.name===submitName) return {...result,control:{terminate:true}};
      }
    }),
    hook(GenerationTask,{
      beforeRequest(request,api) {
        const call=calls.get(api.conversationId);
        if (!call) throw Error('Inactive translation');
        const messages=call.messages.map(m=>({...m,timestamp:Date.now()}));
        messages[0].toolsAdded=request.messages.flatMap(m=>m.toolsAdded||[]);
        // Only the current round's tools follow the stable prefix. No prior batch history.
        const start=request.messages.findIndex(m=>m.role==='assistant');
        if (start>=0) messages.push(...request.messages.slice(start).filter(m=>m.role!=='system'));
        contexts.set(messages[0],call);
        return {messages};
      },
      beforeProviderRequest({payload},api) {
        const call=calls.get(api.conversationId);
        const mustSubmit=!call.context || call.rounds || call.retry;
        const tool_choice=mustSubmit?{type:'function',function:{name:submitName}}:'required';
        return {payload:{...payload,tool_choice,thinking:{type:'disabled'}}};
      },
      afterResponse(message,api) {
        const call=calls.get(api.conversationId);
        if (call) {call.reply=message;call.rounds=(call.rounds||0)+1;}
      }
    })
  ]}));
  const storage=await IndexedDbStorage.open(dbName(id));
  try {
    const harness=await Harness.open(storage,{models,registry,settings:{
      stream:{maxRetries:0,cacheRetention:'none'},retry:{enabled:false,maxRetries:0},
      compaction:{enabled:false},contextRetentionMs:0,documentRetentionMs:0
    }},ctx);
    // Only recover completed receipts. Never restart an old playback request
    // with a different video's credentials or an obsolete playhead.
    const pending=await harness.snapshot(Pending,ctx);
    const recovered=new Map(Object.entries(pending?.batches||{}));
    for (const item of (await harness.inspect(ctx)).submissions)
      await harness.abortSubmission(item.id,ctx);
    return {harness,calls,recovered,submit:tools[0]};
  } catch(e) {await storage.close(ctx);throw e;}
}

// Each worker owns its live sessions exclusively. A browser crash releases the lock.
function acquire(id) {
  let slot=sessions.get(id);
  if (!slot) {
    slot={count:0};
    slot.ready=new Promise((resolve,reject)=>{
      slot.closed=navigator.locks.request(dbName(id),async()=>{
        const session=await openSession(id);
        await new Promise(release=>{slot.release=release;resolve(session);});
        await session.harness.close(ctx);
      }).catch(reject);
    });
    sessions.set(id,slot);
  }
  clearTimeout(slot.timer);
  slot.count++;
  return slot;
}
export async function close(id) {
  const slot=sessions.get(id);
  if (!slot) return;
  sessions.delete(id);
  await slot.ready.catch(()=>{});
  slot.release?.();
  await slot.closed;
}
export async function usage(id) {
  const slot=acquire(id);
  try {return await (await slot.ready).harness.usage(ctx);}
  finally {release(id,slot);}
}
function release(id,slot) {
  if (!--slot.count && sessions.get(id)===slot)
    slot.timer=setTimeout(()=>void close(id),15000);
}
export async function remove(id) {
  await close(id);
  await navigator.locks.request(dbName(id),()=>IndexedDbStorage.delete(dbName(id)));
}
export async function acknowledge(id,receipts) {
  const slot=acquire(id);
  try {
    const {harness}=await slot.ready;
    await harness.commit(async tx=>{
      const {batches}=await tx.doc(Pending);
      for (const {key,submission} of receipts)
        if (batches[key]?.submission===submission) delete batches[key];
    },ctx);
  } finally {release(id,slot);}
}

async function admit(harness,call,key,calls,submit) {
  const conv=await harness.createConversation({ownership:{kind:'ownerless'},
    agent:call.context?agent:{...agent,tools:[submit]}},ctx);
  calls.set(conv.id,call);
  try {
    const input={type:'input',content:JSON.stringify({ids:call.ids||[]}),requestId:key||crypto.randomUUID()};
    if (!key) return {conv,submission:await conv.submit(input,ctx)};
    const id=await conv.commit(async tx=>{
      const {batches}=await tx.doc(Pending);
      const submission=await conv.admit(tx,input);
      batches[key]={submission,conversation:conv.id};
      return submission;
    },ctx);
    return {conv,submission:await harness.submission(id,ctx),receipt:{key,submission:id}};
  } catch (e) {calls.delete(conv.id);throw e;}
}

export async function translate(call) {
  const {videoId='fixture',signal}=call;
  const slot=acquire(videoId);
  try {
    const {harness,calls,recovered,submit}=await slot.ready;
    if (signal.aborted) return {reason:'aborted'};
    const key=call.cues?await batchKey(call):null;
    const old=recovered.get(key);
    recovered.delete(key);
    const prior=old && await harness.submission(old.submission,ctx);
    const completed=prior && (await prior.status(ctx)).status==='done';
    const {conv,submission,receipt}=completed?
      {conv:await harness.conversation(old.conversation,ctx),submission:prior,receipt:{key,submission:old.submission}}:
      await admit(harness,call,key,calls,submit);
    calls.set(conv.id,call);
    const abort=()=>conv.abort(ctx).catch(()=>{});
    try {
      signal.addEventListener('abort',abort,{once:true});
      if (signal.aborted) await abort();
      const settled=await submission.wait(ctx);
      const totals=await harness.snapshot(UsageDoc,conv.id,ctx);
      const tokens=totals?.models['deepseek/deepseek-flash'];
      const usage=tokens?.totalTokens ? {
        prompt_tokens:tokens.input+tokens.cacheRead+tokens.cacheWrite,
        prompt_cache_hit_tokens:tokens.cacheRead,completion_tokens:tokens.output
      }:undefined;
      const messages=(await conv.context(ctx)).messages;
      const answers=messages.filter(m=>m.role==='assistant');
      if (usage) usage.reported=answers.filter(m=>m.usage?.totalTokens).length || 1;
      const reply=call.reply || answers.at(-1);
      const results=messages.filter(m=>m.role==='toolResult' && m.toolName===submitName && !m.isError);
      const submitted=settled.status==='done' && results.length===1?results[0].details:undefined;
      const reason=signal.aborted?'aborted':submitted?'stop':reply?.stopReason==='length'?'length':
        call.status===200?'invalid':'error';
      return {status:call.status,usage,receipt,reason,submitted,rounds:call.rounds||answers.length||1};
    } finally {signal.removeEventListener('abort',abort);calls.delete(conv.id);}
  } finally {
    release(videoId,slot);
  }
}
