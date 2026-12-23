import {weatherFromCache} from '../../weather/cache.mjs';
export async function onRequest(context){
  if(context.request.method!=='GET')return new Response('Method not allowed',{status:405,headers:{Allow:'GET'}});
  const origin=new URL(context.request.url).origin;
  let edge;
  try{edge=caches.default;}catch{edge=null;}
  // A damaged cache must not block the official sources.
  for(const cache of edge?[edge,null]:[null]){
    try{
      const data=await weatherFromCache(cache,origin);
      if(!data.sources.alerts.data && !data.sources.radar.data)break;
      const ready=data.sources.alerts.state==='current' && data.sources.radar.state==='current';
      return Response.json(data,{headers:{'Cache-Control':ready?'public,max-age=15':'no-store','X-Content-Type-Options':'nosniff'}});
    }catch{ /* Retry without edge storage if it was in use. */ }
  }
  return Response.json({error:'Weather data unavailable'},{status:503,headers:{'Cache-Control':'no-store'}});
}
