import {runAgentLoop} from '@earendil-works/pi-agent-core';
import {stream} from '@earendil-works/pi-ai/api/openai-completions';
import {DEEPSEEK_MODELS} from '@earendil-works/pi-ai/providers/deepseek.models';

export async function translate({messages,key,maxTokens,signal}) {
  const model=DEEPSEEK_MODELS['deepseek-flash'];
  // One stateless turn per attempt. The extension owns retries and user cancellation.
  let status,requested=false;
  const transcript=messages.map(m=>({...m,timestamp:Date.now()}));
  const result=await runAgentLoop(transcript,{messages:[],tools:[]},{
    model,apiKey:key,convertToLlm:messages=>messages,maxTokens,maxRetries:0,
    cacheRetention:'none',
    fetch:async (url,init)=>{
      if (requested || String(url)!=='https://api.deepseek.com/chat/completions') throw Error('Unexpected Pi request');
      requested=true;
      // Omit SDK telemetry headers and browser credentials.
      const headers={'Content-Type':'application/json',Authorization:'Bearer '+key};
      const res=await fetch(url,{...init,headers,credentials:'omit',redirect:'error'});
      status=res.status;
      return res;
    },
    onPayload:payload=>({...payload,response_format:{type:'json_object'},thinking:{type:'disabled'}})
  },()=>{},signal,stream);
  const reply=result.at(-1);
  const tokens=reply?.usage;
  const usage=tokens?.totalTokens ? {
    prompt_tokens:tokens.input+tokens.cacheRead+tokens.cacheWrite,
    prompt_cache_hit_tokens:tokens.cacheRead,
    completion_tokens:tokens.output
  }:undefined;
  return {status,usage,reason:reply?.stopReason,content:reply?.content?.filter(c=>c.type==='text').map(c=>c.text).join('')};
}
