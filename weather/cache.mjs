import {SOURCES,collectWeather,assembleWeather,modeAt} from './model.mjs';
import {WEATHER_CONFIG} from './config.mjs';
const inflight=new Map();
// One short-lived, public snapshot per warm isolate. Keep parsed values only,
// never live I/O. Cloudflare's cache remains authoritative on a cold start.
let recent;
export async function weatherFromCache(cache,origin,now=new Date(),request=fetch,config=WEATHER_CONFIG){
 const mode=modeAt(config,now);
 if(recent?.origin===origin && recent.mode===mode && recent.stormId===config.stormId &&
    +now>=recent.at && +now<recent.until) {
   // Recheck alert expiry and source age on every response, even on a hit.
   return assembleWeather(recent.snapshots,now,config);
 }
 const sources=SOURCES.filter(source=>mode!=='regular'||!['storm','news'].includes(source.id));
 const snapshots=await Promise.all(sources.map(async source=>{
 const key=new Request(new URL('/__weather_cache/v1/'+source.id,origin));let previous=null;
 try{const stored=await cache.match(key);if(stored)previous=await stored.json();}catch{}
 if(previous&&+now-Date.parse(previous.lastAttempt)<source.minutes*60000)return previous;
 const id=origin+'|'+source.id;if(inflight.has(id))return inflight.get(id);
 const job=(async()=>{const next=await collectWeather(source,previous,now,request,config);try{await cache.put(key,Response.json(next,{headers:{'Cache-Control':'public,max-age=86400'}}));}catch{next.error=next.error||'Weather cache write unavailable';}return next;})();
 inflight.set(id,job);try{return await job;}finally{inflight.delete(id);}
 }));
 // Never postpone a scheduled source check. Faults bypass this fast path.
 if(snapshots.every(s=>s.lastSuccess && !s.error)){
   const until=Math.min(+now+10000,...snapshots.map((s,i)=>Date.parse(s.lastAttempt)+sources[i].minutes*60000));
   recent={origin,mode,stormId:config.stormId,at:+now,until,snapshots};
 }else recent=undefined;
 return assembleWeather(snapshots,now,config);
}
