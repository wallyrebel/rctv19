const version = new URL(import.meta.url).search;
const [{panelFor,cameraFor,cameraHtml,initCameras,syncCameraPlayers}, {WEATHER_CONFIG},
  {RADAR_URL,modeAt,isActiveAlert,alertEnd,SOURCES,assembleWeather,collectWeather}, {regions,makeRadar,alertColor}] = await Promise.all([
  import('./cameras.mjs'+version), import('./config.mjs'+version),
  import('./model.mjs'+version), import('./rctv-radar.mjs'+version)
]);
const $=id=>document.getElementById(id),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const central=(stamp,full=false)=>stamp&&Number.isFinite(Date.parse(stamp))?new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',month:full?'short':undefined,day:full?'numeric':undefined,hour:'numeric',minute:'2-digit',timeZoneName:'short'}).format(new Date(stamp)):'Time unavailable';
const safeLink=u=>{try{const url=new URL(u);return url.protocol==='https:'?esc(url.href):'#';}catch{return '#';}};
const local=['localhost','127.0.0.1'].includes(location.hostname),query=new URLSearchParams(location.search);
const requested=query.get('view'),view=['fixed','rotating'].includes(requested)?requested:document.body.dataset.view;
const broadcast=view!=='public';document.body.classList.toggle('broadcast',broadcast);

if (broadcast) {
  const scale=()=>{
    const ratio=Math.min(innerWidth/1920,innerHeight/1080);
    $('weather-app').style.transform='translate(-50%,-50%) scale('+ratio+')';
  };
  addEventListener('resize',scale);
  scale();
}
const stormStatsTemplate=$('storm-stats').innerHTML;
const cities=['ripley','tupelo','jackson','biloxi'];
const citiesByName={ripley:'Ripley',tupelo:'Tupelo',jackson:'Jackson',biloxi:'Biloxi'};
const setHtml=(node,html)=>{if(node.dataset.lastHtml!==html){node.innerHTML=html;node.dataset.lastHtml=html;}};
let data=null, config=WEATHER_CONFIG, mode=modeAt(config), panelIndex=0, alertIndex=0, networkFailed=false;
let region=Object.hasOwn(regions,query.get('region'))?query.get('region'):mode==='storm'?'coast':'mississippi';
let studio, radar, product=null, previousFocus='', lastSync='';
const studioApi=window.WXStudio;
const clockFormat=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',hour:'numeric',minute:'2-digit',timeZoneName:'short'});
const dateFormat=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',weekday:'long',month:'short',day:'numeric'});
function source(id){
  const s=data?.sources?.[id];
  if(!s) return {state:'unavailable'};
  if(networkFailed||(id==='alerts'&&(!s.lastSuccess||Date.now()-Date.parse(s.lastSuccess)>180000))){
    return {...s,state:s.lastSuccess?'delayed':'unavailable'};
  }
  return s;
}
function status(id,s){
  const state=s.state||'unavailable', el=$(id);
  el.textContent=state==='current'?'Updated':state==='delayed'?'Delayed':'Unavailable';
  el.className='source-status '+state;
}
function activeAlerts(){
  return (source('alerts').data?.alerts||[]).filter(a=>isActiveAlert(a));
}
function timing(a){
  return alertEnd(a)?'Until '+central(a.ends,true):'Bulletin expires '+central(a.expires,true);
}
function officialTime(a){
  return '<time>'+esc(timing(a))+'</time>';
}
function publicAlert(a){
  return '<article class="alert-card" style="--alert:'+alertColor(a)+'">'+
    '<h3>'+esc(a.event)+'</h3><strong>'+esc(a.area)+'</strong>'+officialTime(a)+
    '<p>'+esc(a.headline)+'</p><details><summary>Details and instructions</summary>'+
    '<p>'+esc(a.description)+'</p><p>'+esc(a.instruction)+'</p></details>'+
    '<a href="'+safeLink(a.url)+'" target="_blank" rel="noopener">Official NWS alert ↗</a></article>';
}
// Show complete NWS sentences only. Never cut off a negation or manufacture a storm track.
function facts(a){
  const text=String(a.description||'').replace(/\s+/g,' ').trim();
  const fields=[];
  for(const match of text.matchAll(/(?:^|\s)(HAZARD|SOURCE|IMPACT)\.{3}\s*(.+?)(?=\s+(?:[A-Z]{3,}\.{3}|\*|Locations impacted)|$)/g)){
    if(match[2].length<142) fields.push([match[1],match[2]]);
  }
  if(fields.length)return fields.slice(0,2);
  if(a.headline&&a.headline.length<=210) return [['NWS bulletin',a.headline]];
  return [];
}
function alertDetail(a,position,total,focused,fresh){
  const area=a.area||a.areaDesc||'See official bulletin';
  const shape=studioApi.rings(a).length?(a.geometry?'NWS polygon':'County outline only'):'No mapped boundary';
  const details=facts(a);
  return '<article class="bulletin" style="--alert:'+alertColor(a)+'">'+
    '<div class="bulletin-top"><span>'+esc(a.event)+'</span>'+officialTime(a)+'</div>'+
    '<div class="bulletin-body"><span class="eyebrow">Affected area</span><strong class="locations">'+esc(area)+'</strong>'+
    details.map(([key,value])=>'<div class="fact"><span class="eyebrow">'+esc(key)+'</span><p>'+esc(value)+'</p></div>').join('')+
    '<div class="bulletin-foot"><span>'+esc((focused?'Focused area':position+' of '+total)+'  ·  '+shape)+'</span>'+
    '<span>NWS issued '+central(a.sent,true)+'</span>'+
    (fresh?'':'<b>Alert feed delayed • Check the NWS</b>')+
    '</div></div></article>';
}
function alertPanel(alerts,focus,fresh){
  const current=focus||alerts[alertIndex%alerts.length];
  if(current)return alertDetail(current,alertIndex%alerts.length+1,alerts.length,!!focus,fresh);
  if(!fresh)return '<div class="unknown-card"><h3>Checking NWS alerts</h3><p>Current warnings cannot be confirmed here. Follow National Weather Service and local emergency instructions.</p></div>';
  return '<div class="clear-card"><h3>No active Mississippi alerts reported</h3><p>Keep weather alerts enabled. Conditions can change between radar scans.</p></div>'+
    '<div class="watch-guide"><strong>Watch</strong><span>Conditions favor hazardous weather.</span><strong>Warning</strong><span>Take action and follow official instructions.</span></div>';
}
function forecastHtml(id,compact=false){const s=source(id),f=s.data,periods=f?.periods?.filter(p=>Date.parse(p.endTime)>Date.now())||[];
 if(!periods.length)return `<article class="forecast-city"><h3>${esc(f?.name||id[0].toUpperCase()+id.slice(1))}</h3><div class="unknown-card"><p>Forecast unavailable</p></div></article>`;
 const p=periods[0];return `<article class="forecast-city"><h3>${esc(f.name)}</h3><div class="forecast-first"><span class="temperature">${p.temperature===null?'—':esc(p.temperature)+'°'+esc(p.temperatureUnit)}</span><p>${esc(p.name)} · ${esc(p.shortForecast)}</p><p>${p.rainChance===null?'Rain chance unavailable':'Rain '+esc(p.rainChance)+'%'} · ${esc(p.windDirection)} ${esc(p.windSpeed)}</p></div>${periods.slice(1,compact?4:7).map(p=>`<div class="forecast-period"><span>${esc(p.name)}</span><strong>${p.temperature===null?'—':esc(p.temperature)+'°'+esc(p.temperatureUnit)}</strong></div>`).join('')}<p class="source-note">NWS issued ${central(f.issuedAt,true)}${s.state!=='current'?' · DELAYED':''}<br><a href="${safeLink(f.url)}" target="_blank" rel="noopener">Official forecast</a></p></article>`;
}
function newsPanel(){const s=source('news'),stories=s.data?.stories||[];return stories.length?stories.slice(0,broadcast?1:3).map(p=>`<article class="story-card"><small>${esc(p.source)} · ${central(p.publishedAt,true)}</small><h3><a href="${safeLink(p.url)}" target="_blank" rel="noopener">${esc(p.title)}</a></h3><p>${esc(p.excerpt)}</p></article>`).join('')+(s.state!=='current'?'<p class="source-note">NEWS REFRESH DELAYED</p>':''):'<div class="unknown-card"><h3>News updates unavailable</h3><p>Verified publisher updates will appear here when available.</p></div>';}

// Keep useful content on air while MDOT connects or recovers. Only switch
// the title, attribution and image together once the player is progressing.
function cameraStandby(){
  const fallback=$('complementary-panel').querySelector('.camera-fallback');
  if(!fallback)return;
  const camera=$('complementary-panel').querySelector('.camera-player');
  if(!camera)return;
  const video=camera.querySelector('video');
  const ready=!!video && !video.paused && video.readyState>=3 && video.currentTime>0 &&
    camera.dataset.playback==='playing';
  camera.hidden=!ready;
  fallback.hidden=ready;
  $('panel-title').textContent=ready?'Coastal cameras':'Local forecast';
  $('panel-kicker').textContent=ready?'Mississippi DOT':'National Weather Service';
  if(ready){
    $('alerts-status').textContent='MDOT';
    $('alerts-status').className='source-status';
  }else status('alerts-status',source(fallback.dataset.city));
}
function renderComplement(ms,focus,held){
  const s=source('alerts'), fresh=s.state==='current';
  const warnings=ms.filter(a=>a.warning);
  const cameraOverride=query.get('panel')==='cameras';
  let panel=held||focus?'alerts':panelFor({view,index:panelIndex,cameraOverride,hasWarnings:!!warnings.length});
  if(panel==='news'&&mode==='regular')panel='alerts';
  if(panel==='track'&&mode==='regular')panel='forecast';
  let title,kicker,html,feed=s;
  if(panel==='cameras'){
    title='Coastal cameras'; kicker='Mississippi DOT';
    html=cameraHtml(cameraFor(panelIndex,query.get('camera')),broadcast);
    if(broadcast&&!cameraOverride){
      const id=cities[Math.floor(panelIndex/3)%cities.length];
      html+='<div class="camera-fallback" data-city="'+id+'">'+forecastHtml(id,true)+'</div>';
    }
  }else if(panel==='forecast'){
    const id=cities[Math.floor(panelIndex/3)%cities.length];
    title='Local forecast'; kicker='National Weather Service';
    html=forecastHtml(id,true); feed=source(id);
  }else if(panel==='news'){
    title='Storm coverage'; kicker='Mississippi News Group'; html=newsPanel(); feed=source('news');
  }else if(panel==='track'){
    feed=source('storm'); const storm=feed.data?.storm;
    title='Storm track'; kicker='National Hurricane Center';
    html=storm?.trackImage?'<img class="track-image" src="'+safeLink(storm.trackImage)+'" alt="Official NHC forecast cone"><p class="source-note">NHC issued '+central(storm.trackIssueAt,true)+'. Hazards extend beyond the forecast cone.</p>':'<div class="unknown-card"><h3>Storm track unavailable</h3><p>Check the National Hurricane Center.</p></div>';
  }else{
    title=focus?(focus.warning?'Warning focus':'Alert focus'):panel==='warning'?'MS warnings':'Mississippi alerts';
    kicker='National Weather Service';
    html=alertPanel(panel==='warning'?warnings:ms,focus,fresh);
  }
  $('panel-title').textContent=title;
  $('panel-kicker').textContent=kicker;
  $('updates').dataset.panel=panel;
  status('alerts-status',feed);
  if(panel==='cameras'){
    $('alerts-status').textContent='MDOT';
    $('alerts-status').className='source-status';
  }
  const slot=$('complementary-panel');
  if(slot.dataset.lastHtml!==html){
    setHtml(slot,html);
    syncCameraPlayers();
  }
  cameraStandby();
  $('rotation-progress').hidden=!!focus||held||view!=='rotating'||cameraOverride;
}
function renderStats(){
  const s=source('storm'),storm=s.data?.storm;
  $('storm-stats').classList.toggle('delayed',mode==='storm'&&s.state!=='current');
  if(mode==='regular'){
    setHtml($('storm-stats'),cities.map(id=>{
      const f=source(id),p=f.data?.periods?.find(p=>Date.parse(p.endTime)>Date.now());
      const t=p?.temperature!=null?esc(p.temperature)+'°'+esc(p.temperatureUnit):'—';
      return '<div class="regional-stat"><div><small>'+esc(citiesByName[id])+' · Forecast</small>'+
        '<span>'+esc(p?.shortForecast||'Awaiting NWS')+'</span></div><strong>'+t+'</strong>'+
        '<em>'+(f.state!=='current'?'Delayed':p?.rainChance!=null?'Rain '+esc(p.rainChance)+'%':esc(p?.name))+'</em></div>';
    }).join(''));
    $('official-advisory').hidden=true;
    return;
  }
  $('storm-stats').removeAttribute('data-last-html');
  if(!$('storm-wind'))$('storm-stats').innerHTML=stormStatsTemplate;
 $('storm-class').textContent=storm?({HU:'Hurricane',TS:'Tropical storm',TD:'Tropical depression'}[storm.classification]||storm.classification):s.data?.inactive?'Not active in feed':'Unavailable';
 $('storm-wind').textContent=storm?.windKt!=null?`${storm.windKt} kt`:'Unavailable';$('storm-pressure').textContent=storm?.pressureMb!=null?`${storm.pressureMb} mb`:'Unavailable';$('storm-movement').textContent=storm?.movementDir!=null?`${String(storm.movementDir).padStart(3,'0')}° · ${storm.movementKt??'—'} kt`:'Unavailable';$('storm-advisory').textContent=storm?storm.advisoryNumber.toUpperCase().replace(/^0+(?=\d)/,''):s.state==='current'?'No current advisory':'Unavailable';$('storm-time').textContent=storm?`Issued ${central(storm.issuedAt,true)}${s.state==='current'?'':' · DELAYED'}`:'NHC source time unavailable';
 $('official-advisory').hidden=!storm?.advisoryText;if(storm?.advisoryText){$('advisory-text').textContent=storm.advisoryText;$('advisory-link').href=storm.advisoryUrl;}
}

function renderTicker(ms,focus){
  const fresh=source('alerts').state==='current';
  const rows=focus?[focus,...ms.filter(a=>a.id!==focus.id)]:ms;
  const parts=rows.map(a=>a.event.toUpperCase()+'   '+a.area+'  ·  '+timing(a));
  if(!fresh)parts.unshift('Alert refresh delayed. Check the National Weather Service for current warnings.');
  if(mode==='storm'&&source('storm').data?.storm){
    const st=source('storm').data.storm;
    parts.push('NHC '+st.name+' advisory '+st.advisoryNumber+' issued '+central(st.issuedAt,true));
  }
  if(!parts.length)parts.push('No active Mississippi alerts reported by the National Weather Service.');
  parts.push('Follow official warnings and local emergency instructions.');
  const text=parts.join('     •     ')+'     •     ';
  const track=$('ticker-track');
  if(track.dataset.text!==text){
    track.dataset.text=text;
    track.innerHTML='<span>'+esc(text)+'</span><span aria-hidden="true">'+esc(text)+'</span>';
    track.style.animationDuration=Math.max(20,track.scrollWidth/(broadcast?188:112))+'s';
  }
  const warnings=ms.filter(a=>a.warning);
  $('ticker-label').textContent=!fresh?'Alert feed delayed':warnings.length?'NWS warnings':ms.length?'NWS alerts':'Weather update';
  document.body.classList.toggle('has-warning',warnings.length>0);
  document.body.classList.toggle('feed-delayed',!fresh);
}
function renderPublic(alerts){
  const s=source('alerts');
  setHtml($('alert-list'),alerts.map(publicAlert).join(''));
  $('alerts-explanation').textContent=s.state==='current'?(alerts.length?'Mississippi alerts appear first, followed by Louisiana, Alabama and Florida.':'No active alerts reported by NWS for Mississippi, Louisiana, Alabama or Florida.'):'Alert feed delayed. Confirm current warnings with the National Weather Service.';
  $('alerts-checked').textContent='Last checked '+central(s.lastAttempt,true);
  setHtml($('forecast-list'),cities.map(id=>forecastHtml(id)).join(''));
  $('news').hidden=mode!=='storm';
  if(mode==='storm')setHtml($('news-list'),newsPanel());
}
function renderSponsors(){const sponsors=config.sponsors||[];const html=sponsors.filter(s=>s.image).map(s=>`<img class="sponsor-image ${s.width>s.height?'banner':'square'}" src="${esc(s.image)}" alt="${esc(s.name)}" width="${s.width}" height="${s.height}">`).join('');setHtml($('sponsor-images'),html);$('sponsors').hidden=!html;}

function paint(){
  if(!studio||!radar)return;
  const all=activeAlerts(), ms=all.filter(a=>a.mississippi), fresh=source('alerts').state==='current';
  const snap=studio.state();
  const focus=snap.alert?ms.find(a=>a.id===snap.alert.id)||null:null;
  const held=snap.mode==='radar'||snap.mode==='warning';
  const focused=!!focus, boxed=(focused||snap.mode==='radar')&&snap.bbox;
  const normal=regions[focused?'mississippi':region];
  const bbox=boxed||normal.bbox;
  const label=boxed?(snap.label||'Selected area'):normal.name;
  const mapLabel=label.length<=65?label:'NWS alert area';
  const main=focus||ms.find(a=>a.warning);
  document.body.classList.toggle('focused',focused);
  document.body.classList.toggle('regular',mode==='regular');
  $('priority').hidden=!main;
  // A held county may be hundreds of miles from the top statewide warning.
  // Identify the affected area or explicitly direct viewers to the MS ticker.
  const location=main?.area||'';
  const singleArea=location && !location.includes(';') && location.length<=22;
  const context=singleArea?' · '+location:focus?'':' · See MS ticker';
  $('priority').textContent=main?(fresh?'':'Last received · ')+main.event+context:'';
  $('priority').style.fontSize=$('priority').textContent.length>40?'23px':'';
  $('priority').style.setProperty('--alert',main?alertColor(main):'#73d7ff');
  $('view-name').textContent=focused?(focus.warning?'Warning focus':'Alert focus'):held?'Radar hold':view==='fixed'?'Mississippi radar':'Mississippi';
  $('coverage-tag').textContent='Ripley · Mississippi';
  $('page-title').textContent=mode==='storm'?config.stormName+' coverage':'Weather Center';
  $('region').value=region;
  $('region').disabled=focused||!!boxed;
  renderStats();
  renderComplement(ms,focus,held);
  renderTicker(ms,focus);
  if(!broadcast)renderPublic(all);
  $('data-checked').textContent=fresh?'Alerts checked '+central(source('alerts').lastSuccess):'Confirm alerts at weather.gov';
  const feed=product?{
    state:Date.now()-Date.parse(product.times.at(-1))>900000?'delayed':'current',
    data:{frames:product.times,issuedAt:product.times.at(-1),legendUrl:product.legendUrl}
  }:source('radar');
  radar.update({bbox,label:mapLabel,alerts:ms,focus,fresh,radar:feed,product});
}
function sync(force=false){
  const m=modeAt(config);
  if(m!==mode){mode=m;region=m==='regular'?'mississippi':'coast';force=true;}
  const fresh=source('alerts').state==='current';
  const alerts=activeAlerts();
  const signature=[fresh,...alerts.map(a=>a.id)].join('|');
  if(force||signature!==lastSync){
    lastSync=signature;
    studio.update(alerts.filter(a=>a.mississippi),fresh);
    paint();
  }
}
// If the station endpoint itself fails, collect the same official data from
// the browser. Respect each provider's normal refresh interval. Keep the
// original observation time on every failed source and retry our server first.
let refreshing=false;
async function directWeather(){
  const now=new Date();
  const direct=(url,opts)=>fetch(url,{credentials:'omit',signal:AbortSignal.timeout(8000),
    headers:{Accept:opts.headers.Accept}});
  const snapshots=await Promise.all(SOURCES.filter(s=>['alerts','radar','forecast'].includes(s.kind)).map(async s=>{
    const previous=data?.sources?.[s.id];
    if(previous?.data && !previous.error && +now-Date.parse(previous.lastSuccess)<s.minutes*60000)return previous;
    if(previous?.directAttempt && +now-previous.directAttempt<60000)return previous;
    const fresh=await collectWeather(s,previous,now,direct,config);
    return {...fresh,directAttempt:+now};
  }));
  return assembleWeather(snapshots,now,config);
}
async function refresh(){
  if(refreshing)return;
  refreshing=true;
  try {
    const response=await fetch(local?'/api/weather':config.apiUrl,{cache:'no-store',signal:AbortSignal.timeout(18000)});
    if(!response.ok)throw Error('Weather API unavailable');
    const next=await response.json();
    if(!next.sources||!next.config)throw Error('Invalid weather response');
    data=next; config=next.config; networkFailed=false;
    renderSponsors();
  } catch {
    try{data=await directWeather();networkFailed=false;}
    catch{networkFailed=true;}
  } finally {
    refreshing=false;
    sync(true);
  }
}
function tick(){
  const now=new Date();
  $('clock').textContent=clockFormat.format(now);
  $('clock-date').textContent=dateFormat.format(now);
  sync();
  cameraStandby();
}
radar=makeRadar({server:RADAR_URL,central,studio:studioApi,broadcast});
studio=studioApi.mount({
  broadcast, name:'RCTV19', getBounds:radar.getBounds, onPlayback:radar.playback,
  onProduct:layer=>{product=layer;paint();},
  onChange:snap=>{
    if(broadcast&&snap.mode==='auto')radar.playback('resume');
    if(snap.alert?.id!==previousFocus){alertIndex=0;previousFocus=snap.alert?.id||'';}
    paint();
  }
});
$('studio-open').addEventListener('click',()=>studio.toggle());
$('region').addEventListener('change',event=>{region=event.target.value;paint();});
if(!broadcast)$('public-camera-player').innerHTML=cameraHtml(cameraFor(0));
initCameras();
tick(); renderSponsors(); void refresh();
setInterval(tick,1000);
setInterval(()=>{
  alertIndex++;
  if(view==='rotating'&&studio.state().mode==='auto'&&!studio.state().alert)panelIndex++;
  paint();
},25000);
setInterval(refresh,30000);
