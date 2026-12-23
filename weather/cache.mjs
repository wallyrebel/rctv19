import {SOURCES,collectWeather,assembleWeather,modeAt} from './model.mjs';
import {WEATHER_CONFIG} from './config.mjs';

// Keep only parsed values between Worker requests. An unfinished fetch or
// Cache API promise belongs to the particular request that started it.
let recent;
function valid(source,entry,now){
  if(!entry || entry.id!==source.id || !Number.isFinite(Date.parse(entry.lastAttempt)) ||
     Date.parse(entry.lastAttempt)>+now+60000)return false;
  if(!entry.data)return !entry.lastSuccess && !!entry.error;
  if(!Number.isFinite(Date.parse(entry.lastSuccess)))return false;
  if(source.kind==='alerts')return Array.isArray(entry.data.alerts) &&
    entry.data.alerts.every(a=>a && typeof a.id==='string' && Number.isFinite(Date.parse(a.expires)));
  return true;
}

async function snapshot(cache,origin,source,now,request,config){
  let key, previous=null;
  try{
    key=new Request(new URL('/__weather_cache/v1/'+source.id,origin));
    const stored=await cache?.match(key);
    if(stored){
      const entry=await stored.json();
      if(valid(source,entry,now))previous=entry;
    }
  }catch{ /* An unavailable cache must not stop an upstream request. */ }
  if(previous && +now-Date.parse(previous.lastAttempt)<source.minutes*60000)return previous;
  const next=await collectWeather(source,previous,now,request,config);
  if(cache && key){
    try{
      await cache.put(key,Response.json(next,{headers:{'Cache-Control':'public,max-age=86400'}}));
    }catch{ /* Preserve the current upstream result and its original timestamp. */ }
  }
  return next;
}

export async function weatherFromCache(cache,origin,now=new Date(),request=fetch,config=WEATHER_CONFIG){
  const mode=modeAt(config,now);
  if(recent?.origin===origin && recent.mode===mode && recent.stormId===config.stormId &&
     +now>=recent.at && +now<recent.until){
    return assembleWeather(recent.snapshots,now,config);
  }
  const sources=SOURCES.filter(s=>mode!=='regular'||!['storm','news'].includes(s.id));
  const settled=await Promise.allSettled(sources.map(s=>snapshot(cache,origin,s,now,request,config)));
  const snapshots=settled.map((result,i)=>result.status==='fulfilled' && result.value ? result.value :
    {id:sources[i].id,lastAttempt:now.toISOString(),lastSuccess:null,error:'Source unavailable',data:null});
  const output=assembleWeather(snapshots,now,config);
  if(snapshots.every(s=>s.lastSuccess && !s.error)){
    const until=Math.min(+now+10000,...snapshots.map((s,i)=>Date.parse(s.lastAttempt)+sources[i].minutes*60000));
    recent={origin,mode,stormId:config.stormId,at:+now,until,snapshots};
  }else recent=undefined;
  return output;
}
