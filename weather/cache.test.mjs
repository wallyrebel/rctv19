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
