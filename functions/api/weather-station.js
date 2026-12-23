import {scans,sites} from '../../weather/station.mjs';
export async function onRequest({request,waitUntil}){
  if(request.method!=='GET')return new Response('Method not allowed',{status:405});
  const url=new URL(request.url),site=url.searchParams.get('site');
  if(!sites.has(site))return Response.json({error:'Unknown radar site'},{status:400});
  url.search='?site='+site;
  const cached=await caches.default.match(url.href);
  if(cached)return cached;
  try{
    const response=Response.json(await scans(site),{headers:{'Cache-Control':'public, max-age=60'}});
    waitUntil(caches.default.put(url.href,response.clone()));
    return response;
  }catch{return Response.json({error:'No current site imagery'},{status:503,headers:{'Cache-Control':'no-store'}});}
}
