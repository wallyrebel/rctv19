import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {baseUrl,radarUrl,regions,viewport,paths,labels,alertColor} from '../src/assets/weather/rctv-radar.mjs';
import {RADAR_URL} from './model.mjs';

test('every radar region uses the identical extent for NOAA images and both Esri layers',()=>{
  for (const region of Object.values(regions)){
    for (const [w,h] of [[1400,721],[1400,593],[768,790]]){
      const frame=viewport(region.bbox,w,h);
      const params=new URL(radarUrl(RADAR_URL,frame,'2026-05-06T00:00:00Z')).searchParams;
      assert.equal(params.get('layers'),'conus_bref_qcd');
      assert.equal(params.get('time'),'2026-05-06T00:00:00Z');
      for(const reference of [true,false]){
        const geometry=new URL(baseUrl(frame,reference)).searchParams;
        assert.equal(params.get('bbox'),geometry.get('bbox'));
        assert.equal(params.get('width')+','+params.get('height'),geometry.get('size'));
      }
      const [x1,y1]=frame.project(frame.bounds), [x2,y2]=frame.project(frame.bounds.slice(2));
      assert.ok(Math.abs(x1)<1e-6 && Math.abs(y1-h)<1e-6);
      assert.ok(Math.abs(x2-w)<1e-6 && Math.abs(y2)<1e-6);
    }
  }
});
test('station requests do not reuse mosaic layer or styling',()=>{
  const map=viewport(regions.north.bbox,1400,720);
  const station={layer:'kgwx_sr_bvel',wms:'https://opengeo.ncep.noaa.gov/geoserver/kgwx/ows'};
  const task=new URL(radarUrl(RADAR_URL,map,'2026-05-06T01:40:00Z',station));
  assert.equal(task.pathname,'/geoserver/kgwx/ows');
  assert.equal(task.searchParams.get('layers'),station.layer);
  assert.equal(task.searchParams.get('styles'),'');
});
test('county outlines close, and presenter view labels North Mississippi cities',()=>{
  const map=viewport(regions.north.bbox,1400,720);
  const county=JSON.parse(readFileSync('src/assets/weather/counties.geojson','utf8')).features
    .find(f=>f.properties.GEOID==='28139');
  const ring=paths(county.geometry.coordinates,map);
  assert.match(ring,/^M[\d,.-]+L.+Z$/);
  assert.doesNotMatch(ring,/NaN|Infinity/);
  assert.match(labels(map,1370,720,21),/Ripley/);
  assert.notEqual(alertColor({event:'Tornado Warning'}),alertColor({event:'Flash Flood Warning'}));
});
test('the weather station preserves the public and 16:9 controls across builds',()=>{
  const template=readFileSync('src/_includes/weather-shell.njk','utf8');
  const client=readFileSync('src/assets/weather/client.mjs','utf8');
  assert.ok(template.indexOf('studio.js') < template.indexOf('client.mjs'));
  assert.match(template,/data-wx-map/);
  const ids=[...template.matchAll(/\bid="([^"]+)"/g)].map(r=>r[1]);
  assert.equal(new Set(ids).size,ids.length);
  for(const hit of (client+readFileSync('src/assets/weather/rctv-radar.mjs','utf8')).matchAll(/\$\('([\w-]+)'\)/g)){
    assert.ok(ids.includes(hit[1]),'missing template element '+hit[1]);
  }
  assert.match(client,/alertEnd\(a\)\?'Until '\+central\(a\.ends/);
  assert.doesNotMatch(client,/'Until '\+central\(a\.expires/);
});
