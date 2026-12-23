import test from 'node:test';
import assert from 'node:assert/strict';
import {weatherFromCache} from './cache.mjs';

test('warm burst cache still removes ended warnings, respects origin, source deadlines and 10s cap',async()=>{
  const start=Date.parse('2026-12-23T20:00:00Z');
  const stamp=ms=>new Date(start+ms).toISOString();
  const warning={id:'w',ends:stamp(3000),effective:stamp(-60000),expires:stamp(60000)};
  let reads=0, upstream=0;
  const cache={
    async match(key){
      reads++;
      const id=new URL(key.url).pathname.split('/').pop();
      const when=stamp(id==='alerts'?-53000:0);
      const data=id==='alerts'?{alerts:[warning]}:{issuedAt:stamp(0)};
      return Response.json({id,lastSuccess:when,lastAttempt:when,data});
    },
    async put(){}
  };
  const get=(ms,origin='https://test.example')=>weatherFromCache(cache,origin,new Date(start+ms),
    async()=>{upstream++;return Response.json({features:[]});},{modeOverride:'regular'});
  assert.equal((await get(0)).sources.alerts.data.alerts.length,1);
  const batch=reads;
  assert.ok(batch>0);
  assert.equal((await get(3000)).sources.alerts.data.alerts.length,0);
  assert.equal(reads,batch);
  await get(4000,'https://other.example');
  assert.equal(reads,2*batch);
  await get(7000,'https://other.example');
  assert.equal(upstream,1);
  await get(16000,'https://other.example');
  assert.equal(reads,3*batch);
  await get(17000,'https://other.example');
  assert.equal(reads,4*batch);
});

test('a malformed alert cache entry cannot take down the radar and forecasts',async()=>{
 const now=new Date('2026-12-23T21:00:00Z'), time=now.toISOString();
 const cache={async match(key){
   const id=new URL(key.url).pathname.split('/').pop();
   const data=id==='alerts'?{alerts:[null]}:{issuedAt:time};
   return Response.json({id,data,lastSuccess:time,lastAttempt:time});
 },async put(){throw Error('read only');}};
 const result=await weatherFromCache(cache,'https://damaged.example',now,async()=>Response.json({features:[]}),{modeOverride:'regular'});
 assert.equal(result.sources.alerts.state,'current');
 assert.equal(result.sources.radar.state,'current');
 assert.deepEqual(result.sources.alerts.data.alerts,[]);
});

test('no edge cache and a failed forecast leave current NWS alerts available',async()=>{
 const result=await weatherFromCache(null,'https://no-cache.example',new Date(),async url=>{
   if(url.includes('/alerts/'))return Response.json({features:[]});
   throw Error('missing upstream');
 },{modeOverride:'regular'});
 assert.equal(result.sources.alerts.state,'current');
 assert.equal(result.sources.ripley.state,'unavailable');
 assert.equal(result.sources.radar.state,'unavailable');
});

test('a failed station response triggers direct recovery and keeps independent timestamps',async()=>{
 const {readFileSync}=await import('node:fs');
 const {SOURCES,assembleWeather,collectWeather}=await import('./model.mjs');
 const client=readFileSync('src/assets/weather/client.mjs','utf8');
 const block=client.slice(client.indexOf('let refreshing=false;'),client.indexOf('function tick(){'));
 const {runInNewContext}=await import('node:vm');
 let syncs=0,official=0,station=0;
 const context={SOURCES,assembleWeather,collectWeather,AbortSignal,local:false,config:{modeOverride:'regular',apiUrl:'/api/weather'},data:null,
   sync(){syncs++;},renderSponsors(){},networkFailed:false,fetch:async url=>{
    if(url==='/api/weather'){station++;return new Response('',{status:503});}
    if(url.includes('/alerts/')){official++;return Response.json({features:[]});}
    throw Error('No other feeds');
   }};
 const refresh=runInNewContext(block+';refresh',context);
 await refresh();await refresh();
 assert.equal(context.data.sources.alerts.state,'current');
 assert.equal(context.data.sources.radar.state,'unavailable');
 assert.equal(context.data.sources.ripley.state,'unavailable');
 assert.equal(official,1);
 assert.equal(station,2);
 assert.equal(syncs,2);
});
