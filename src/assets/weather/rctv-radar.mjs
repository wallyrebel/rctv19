// Base map, NOAA frames, NWS polygons and place labels use a single EPSG:3857 viewport.
// Project in meters, then pad one axis. Never stretch one map layer independently.
export const regions = {
  mississippi: {name:'Mississippi', bbox:[-92.1,29.38,-87.65,35.48]},
  north: {name:'North Mississippi', bbox:[-91.1,33.22,-87.82,35.48]},
  tippah: {name:'Tippah County area', bbox:[-89.68,34.28,-88.32,35.17]},
  coast: {name:'Gulf Coast', bbox:[-94.6,25.75,-81.1,33.6]}
};
const EARTH = 6378137, DEG = Math.PI / 180;
const xy = ([x, y]) => [EARTH * x * DEG, EARTH * Math.asinh(Math.tan(Math.max(-85, Math.min(85, y)) * DEG))];
const ll = ([x, y]) => [x / EARTH / DEG, Math.atan(Math.sinh(y / EARTH)) / DEG];
export function viewport(bounds, width, height) {
  let [w, s] = xy(bounds), [e, n] = xy(bounds.slice(2));
  const unit = Math.max((e-w)/width, (n-s)/height, 1);
  const cx = (w+e)/2, cy = (n+s)/2;
  w = cx-unit*width/2; s = cy-unit*height/2;
  e = cx+unit*width/2; n = cy+unit*height/2;
  const bbox = [w,s,e,n].map(v=>v.toFixed(3)).join(',');
  return {width, height, bbox, bounds:[...ll([w,s]), ...ll([e,n])], project(point) {
    const [x,y] = xy(point);
    return [(x-w)/unit, (n-y)/unit];
  }};
}
export function radarUrl(server, {width, height, bbox}, time, product=null) {
  return (product?.wms||server)+'?'+new URLSearchParams({
    service:'WMS', version:'1.3.0', request:'GetMap', layers:product?.layer||'conus_bref_qcd',
    styles:product?'':'radar_reflectivity', format:'image/png', transparent:'true',
    crs:'EPSG:3857', bbox, width, height, time
  });
}
export function baseUrl({width, height, bbox}, reference) {
  return 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_'+
    (reference?'Reference':'Base')+'/MapServer/export?'+new URLSearchParams({
      bbox, bboxSR:'3857', imageSR:'3857', size:width+','+height, format:'png32',
      transparent:'true', dpi:'144', f:'image'
    });
}
export function alertColor(alert) {
  if(alert.event==='Tornado Warning') return '#ff434f';
  if(alert.event==='Severe Thunderstorm Warning') return '#ffdf28';
  if(alert.event==='Flash Flood Warning') return '#27f887';
  if(alert.event==='Extreme Wind Warning') return '#fc75ff';
  if(alert.event==='Tornado Watch') return '#ff98d6';
  if(/Flood Warning/.test(alert.event)) return '#51e3aa';
  return /Advisory/.test(alert.event) ? '#65d7ff' : '#ffad40';
}
export function paths(rings, map) {
  return rings.map(ring=>ring.length<3 ? '' : 'M'+ring.map(point=>map.project(point)
    .map(v=>Math.round(v*10)/10).join(',')).join('L')+'Z').join('');
}
// Approximate municipal centers only. These are labels, never used to locate alerts.
const places = [
  ['Ripley',-88.95,34.73],['Tupelo',-88.703,34.258],['Jackson',-90.184,32.299],
  ['Biloxi',-88.885,30.396],['Hattiesburg',-89.29,31.33],['Meridian',-88.7,32.36],
  ['Greenville',-91.06,33.41],['Oxford',-89.52,34.37],['Corinth',-88.52,34.94],
  ['Southaven',-90,34.99],['Columbus',-88.42,33.5],['Clarksdale',-90.57,34.2],
  ['Natchez',-91.4,31.56],['Greenwood',-90.18,33.52],['McComb',-90.45,31.24],
  ['Vicksburg',-90.88,32.35],['Gulfport',-89.09,30.37],['Laurel',-89.13,31.69],
  ['Grenada',-89.81,33.77],['Starkville',-88.82,33.45],['Kosciusko',-89.59,33.06],
  ['Memphis',-90.05,35.15],['Booneville',-88.57,34.66],['New Albany',-89.01,34.49],
  ['Walnut',-88.9,34.95],['Falkner',-88.93,34.84],['Blue Mountain',-89.03,34.67],
  ['Ashland',-89.18,34.83],['Holly Springs',-89.45,34.77],['Pontotoc',-89,34.25],
  ['Batesville',-89.95,34.31],['Iuka',-88.19,34.81],['Amory',-88.49,33.98],
  ['Pascagoula',-88.56,30.37],['Bay St. Louis',-89.34,30.31],['Picayune',-89.68,30.53],
  ['New Orleans',-90.07,29.95],['Mobile',-88.04,30.7],['Pensacola',-87.22,30.42],
  ['Birmingham',-86.81,33.52],['Tuscaloosa',-87.57,33.21],['Baton Rouge',-91.14,30.45],
  ['Shreveport',-93.75,32.52],['Little Rock',-92.29,34.75],['Nashville',-86.78,36.16]
];
export function labels(map, width, height, size) {
  const boxes=[], html=[];
  for(const [name,lon,lat] of places) {
    const [x,y]=map.project([lon,lat]), left=x*width/map.width, top=y*height/map.height;
    const half=Math.max(2, name.length*.31)*size+5;
    const r=[left-half,top-size*1.55,left+half,top+7];
    if (r[0]<4||r[1]<6||r[2]>width-4||r[3]>height-12 ||
        (r[0]<Math.min(width*.54,340)&&r[1]<size*4.2) ||
        boxes.some(b=>r[2]>b[0] && r[0]<b[2] && r[3]>b[1] && r[1]<b[3])) continue;
    boxes.push(r);
    html.push('<span style="left:'+100*x/map.width+'%;top:'+100*y/map.height+'%">'+name+'</span>');
  }
  return html.join('');
}
function imageAt(src, high=false) {
  return new Promise(resolve=>{
    const img=new Image();
    const finish=result=>{ clearTimeout(timer); img.onload=img.onerror=null; resolve(result); };
    const timer=setTimeout(()=>{finish(null);img.removeAttribute('src');},15000);
    img.decoding='async';
    if(high) img.fetchPriority='high';
    img.onerror=()=>finish(null);
    img.onload=()=>finish(img.naturalWidth>0 ? img : null);
    img.src=src;
  });
}
export function makeRadar({server, central, studio, broadcast}) {
  const $=id=>document.getElementById(id);
  const stage=document.querySelector('.map-stage');
  let collection=null, current=null, requested='', displays='', next=null, serial=0;
  let loop=[], index=0, playing=broadcast || !matchMedia('(prefers-reduced-motion:reduce)').matches;
  let follow=true, partial=false, mapError=false, pending=false, failed=false;
  let outlinesKey='', mapKey='', retryAfter=0, productKey='';
  function paintOverlays() {
    if (!current || !next) return;
    const {map}=current, {alerts,focus,fresh}=next;
    const key=map.bbox+'|'+map.width+'|'+!!collection;
    if (key!==mapKey) {
      mapKey=key;
      $('map-shapes').setAttribute('viewBox','0 0 '+map.width+' '+map.height);
      const counties=collection?.features||[];
      $('county-path').setAttribute('d', counties.map(f=>paths(
        f.geometry.type==='Polygon'? f.geometry.coordinates : f.geometry.coordinates.flat(), map
      )).join(''));
      $('map-places').innerHTML=labels(map, stage.clientWidth, stage.clientHeight,
        parseFloat(getComputedStyle($('map-places')).fontSize));
    }
    const alertKey=[key,fresh,focus?.id,...alerts.map(a=>a.id)].join('|');
    if(alertKey===outlinesKey) return;
    outlinesKey=alertKey;
    const selected=focus?.id;
    const layers=alerts.filter(a=>a.warning || /Watch$/.test(a.event) || a.id===selected).reverse();
    if(selected) layers.sort((a,b)=>Number(a.id===selected)-Number(b.id===selected));
    const drawn=[];
    for(const a of layers) {
      const d=paths(studio.rings(a),map);
      if(!d) continue;
      const chosen=a.id===selected, width=chosen?5:a.warning?3:2;
      const dash=a.geometry ? '' : ' stroke-dasharray="10 6"';
      const color=alertColor(a);
      drawn.push('<g opacity="'+(chosen||!selected?1:.65)+'"'+dash+'>'+
        '<path d="'+d+'" stroke="#04121f" stroke-width="'+(width+2)+'"/>'+
        '<path d="'+d+'" stroke="'+color+'" stroke-width="'+width+'" fill="'+color+
        '" fill-opacity="'+(chosen?.09:.025)+'" fill-rule="evenodd"/></g>');
    }
    $('warning-shapes').innerHTML=drawn.join('');
    $('map-key').hidden=!drawn.length;
    $('map-key').textContent=fresh?'Solid NWS polygons  •  Dashed county areas':'Alert data delayed';
  }
  function showFrame(){
    if (!loop.length) return;
    loop.forEach((f,i)=>f.img.hidden=i!==index);
    $('frame-time').textContent=central(loop[index].time,true);
    $('frame-progress').style.width=100*(index+1)/loop.length+'%';
    $('frame-count').textContent=playing&&loop.length>1 ? (index+1)+' / '+loop.length :
      index===loop.length-1?'Latest':'Paused';
    $('radar-play').textContent=playing?'Pause':'Play';
    $('radar-play').setAttribute('aria-label',playing?'Pause radar animation':'Play radar animation');
  }
  function health(){
    if(!next)return;
    const feed=next.radar, stamp=loop.at(-1)?.time;
    const stale=feed.state!=='current'||!stamp||Date.now()-Date.parse(stamp)>900000;
    const loading=pending&&!stamp;
    $('radar-unavailable').hidden=!!stamp;
    $('radar-unavailable').textContent=loading?'Loading NOAA radar…':'Radar unavailable. Check the National Weather Service.';
    $('radar-issued').textContent=stamp?'Latest scan '+central(stamp):'Waiting for NOAA radar';
    $('radar-health').textContent=!stamp?'':failed||stale?'Radar delayed • Last available scan shown':
      mapError?'Base map delayed':partial?'Some radar frames unavailable':pending?'Updating radar…':'';
    $('radar-status').textContent=loading?'Loading':!stamp?'Unavailable':failed||stale||partial||mapError?'Delayed':'Updated';
    $('radar-status').className='source-status '+(loading?'':failed||stale||partial||mapError?'delayed':'current');
  }
  // Render the newest image first. A superseded response must never replace a
  // newer presenter selection, even if the old request finishes out of order.
  async function load(view, frames, key) {
    const ticket=++serial;
    requested=key;
    pending=true;
    const {map}=view;
    const moved=current?.map.bbox!==map.bbox || current?.map.width!==map.width;
    if(moved){
      partial=failed=mapError=false;
      loop=[]; index=0; mapKey=''; outlinesKey=''; displays='';
      $('radar-frames').replaceChildren();
      $('map-base').hidden=$('map-labels').hidden=true;
      $('frame-time').textContent='Loading…';
      $('frame-count').textContent='';
      $('frame-progress').style.width='0%';
      current=view;
      paintOverlays();
    }
    $('map-region').textContent=view.label;
    health();
    const read=async time=>{
      const img=await imageAt(radarUrl(server,map,time,view.product), time===frames.at(-1));
      if(!img) return null;
      img.className='radar-frame'; img.alt='NOAA radar '+central(time,true);
      return {img,time};
    };
    const latestTask=read(frames.at(-1));
    const baseTask=moved||mapError||$('map-base').hidden?
      Promise.all([imageAt(baseUrl(map,false),true),imageAt(baseUrl(map,true))]).then(([base,labels])=>{
        if(ticket!==serial)return;
        mapError=!base||!labels;
        if(base) { $('map-base').src=base.src; $('map-base').hidden=false; }
        if(labels) { $('map-labels').src=labels.src; $('map-labels').hidden=false; }
      }):Promise.resolve();
    const latest=await latestTask;
    if(ticket!==serial)return;
    if(latest&&!loop.length){
      loop=[latest]; index=0;
      $('radar-frames').replaceChildren(latest.img);
      showFrame(); health();
    }
    const previous=frames.slice(0,-1);
    const ready=[];
    // Bound outstanding requests when a presenter moves the map rapidly.
    const worker=async()=>{
      while(previous.length&&ticket===serial) {
        const frame=await read(previous.pop());
        if(frame) ready.push(frame);
      }
    };
    await Promise.all([baseTask,worker(),worker(),worker(),worker()]);
    if(ticket!==serial)return;
    if(latest) ready.push(latest);
    ready.sort((a,b)=>Date.parse(a.time)-Date.parse(b.time));
    pending=false;
    failed=!latest;
    partial=ready.length<frames.length;
    if (ready.length && (latest || !loop.length)) {
      const held=loop[index]?.time;
      loop=ready;
      index=!playing&&!follow?loop.findIndex(f=>f.time===held):-1;
      if(index<0) index=loop.length-1;
      $('radar-frames').replaceChildren(...loop.map(f=>f.img));
      displays=key;
      showFrame();
    }
    requested=''; retryAfter=Date.now()+30000;
    health();
  }
  function update(state){
    next=state;
    const {bbox,label,radar,product}=state;
    const layer=product?[product.wms,product.layer,product.station].join('|'):'mosaic';
    if(productKey!==layer){
      productKey=layer;
      // A blank frame is preferable to displaying rainfall as wind velocity.
      ++serial; requested=displays=''; pending=failed=partial=false; loop=[];
      $('radar-frames').replaceChildren();
      $('frame-time').textContent='Loading…';
      $('frame-count').textContent='';
      $('frame-progress').style.width='0%';
      $('radar-station').textContent=product?product.station:'NOAA radar';
      $('radar-product').textContent=product?[product.label,product.units].filter(Boolean).join(' · '):'Reflectivity · dBZ';
      $('map-caption').textContent=product?.caption||'';
      $('map-caption').hidden=!product?.caption;
      const legend=$('radar-legend-image');
      legend.hidden=true; legend.removeAttribute('src');
      legend.alt=product?product.label+' legend ('+product.units+')':'Official NOAA radar reflectivity legend';
    }
    const width=broadcast?1400:Math.max(768,Math.min(1400,stage.clientWidth*2));
    const height=Math.round(width*stage.clientHeight/stage.clientWidth);
    if(!Number.isFinite(height)||height<1)return;
    const map=viewport(bbox,width,height);
    const frames=radar.data?.frames||[];
    const key=[layer,map.bbox,width,height,...frames].join('|');
    if(radar.data?.legendUrl&&$('radar-legend-image').getAttribute('src')!==radar.data.legendUrl){
      $('radar-legend-image').src=radar.data.legendUrl;
      
    }
    if(!frames.length){
      if(!current || map.bbox!==current.map.bbox){
        ++serial; requested=displays=''; pending=false; loop=[]; current={map,label};
        $('radar-frames').replaceChildren();
        $('map-base').hidden=$('map-labels').hidden=true;
        $('frame-time').textContent='Unavailable';
        $('frame-count').textContent='';
      }
    } else if(key!==requested&&((key!==displays&&!failed)||((failed||partial||mapError)&&Date.now()>=retryAfter)||map.bbox!==current?.map.bbox)) {
      void load({map,label,product},frames,key);
    }
    $('map-region').textContent=label;
    paintOverlays();
    health();
  }
  function playback(action){
    if(action==='resume'){playing=true;follow=true;}
    else if(action==='latest'){playing=false;follow=true;index=Math.max(0,loop.length-1);}
    else if(action==='play'){playing=!playing;follow=false;}
    showFrame();
  }
  $('radar-legend-image').addEventListener('load',event=>{
    const img=event.target;
    img.hidden=img.naturalWidth<img.naturalHeight*2 || img.src!==next?.radar.data?.legendUrl;
  });
  $('radar-legend-image').addEventListener('error',()=>{$('radar-legend-image').hidden=true;});
  $('radar-play').addEventListener('click',()=>playback('play'));
  $('radar-latest').addEventListener('click',()=>playback('latest'));
  studio.counties.then(data=>{collection=data;paintOverlays();});
  const observer=new ResizeObserver(()=>{if(next){mapKey='';update(next);}});
  observer.observe(stage);
  setInterval(()=>{if(playing && loop.length>1){index=(index+1)%loop.length;showFrame();}},700);
  setInterval(health,1000);
  return {update, playback, getBounds:()=>current?.map.bounds||null};
}
