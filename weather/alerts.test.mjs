import test from 'node:test';
import assert from 'node:assert/strict';
import {alertEnd,alertPriority,assembleWeather,isActiveAlert,parseAlerts} from './model.mjs';

const now=new Date('2026-12-23T20:30:00Z');
const expires='2026-12-24T04:00:00-06:00';
const ends='2026-12-24T12:00:00-06:00';
function cap(event,extra={},geometry=null) {
  return {id:'https://api.weather.gov/alerts/'+event,geometry,properties:{
    status:'Actual',messageType:'Alert',event,areaDesc:'Harrison, MS',geocode:{SAME:['028047']},
    sent:'2026-12-23T09:49:00-06:00',effective:'2026-12-23T09:49:00-06:00',expires,ends,...extra
  }};
}
const parse=(...features)=>parseAlerts(JSON.stringify({features}),now);

test('event end survives an earlier update deadline, but expired messages never stay on air',()=>{
  const data=parse(cap('Flood Warning'));
  const warning=data.alerts[0];
  assert.equal(alertEnd(warning),ends);
  assert.equal(warning.expires,expires);
  assert.equal(alertEnd(parse(cap('Flood Warning',{ends:null})).alerts[0]),null);
  assert.equal(isActiveAlert(warning,Date.parse(expires)-1),true);
  assert.equal(isActiveAlert(warning,Date.parse(expires)),false);
  const snapshot={id:'alerts',lastSuccess:now.toISOString(),data};
  assert.deepEqual(assembleWeather([snapshot],new Date(expires)).sources.alerts.data.alerts,[]);
  const earlier='2026-12-23T21:00:00Z';
  const shorter={...snapshot,data:parse(cap('Flood Warning',{ends:earlier}))};
  assert.deepEqual(assembleWeather([shorter],new Date(earlier)).sources.alerts.data.alerts,[]);
});

test('actual current warnings lead watches, with Mississippi prioritized over Gulf neighbors',()=>{
  const alerts=parse(
    cap('Tornado Warning',{id:'al',geocode:{SAME:['001097']},areaDesc:'Mobile, AL'}),
    cap('Tornado Watch'),cap('Severe Thunderstorm Warning'),cap('Tornado Warning',{id:'ms'}),
    cap('Flash Flood Warning'),cap('Extreme Wind Warning'),cap('Flood Warning'),
    cap('Cancelled',{messageType:'Cancel'}),cap('Ended',{ends:now.toISOString()}),
    cap('Future',{effective:'2026-12-23T21:00:00Z'}),cap('Drill',{status:'Test'})
  ).alerts;
  assert.deepEqual(alerts.map(alertPriority),[0,1,2,3,7,8,0]);
  assert.equal(alerts[0].id,'ms');
  assert.equal(alerts.at(-1).mississippi,false);
  assert.throws(()=>parse(cap('Tornado Warning',{expires:null})),/Invalid/);
});

test('preserves official polygons and update references, using true county codes only',()=>{
  const geometry={type:'Polygon',coordinates:[[[-89,34],[-88,34],[-88,35],[-89,34]]]};
  const p={id:'new',messageType:'Update',references:[{identifier:'old'}],geocode:{
    SAME:['047001','028003','028003'],UGC:['MSZ040','MSC139','TNC001']
  }};
  const a=parse(cap('Tornado Warning',p,geometry)).alerts[0];
  assert.deepEqual(a.geometry,geometry);
  assert.deepEqual(a.same,['028003','028139']);
  assert.deepEqual(a.replaces,['old']);
  assert.equal(a.area,a.areaDesc);
  const zone=parse(cap('Watch',{areaDesc:'Coastal Harrison',geocode:{UGC:['MSZ002']}},{type:'Polygon',coordinates:[]})).alerts[0];
  assert.equal(zone.geometry,null);
  assert.equal(zone.mississippi,true);
  assert.deepEqual(zone.same,[]);
});
