import {WEATHER_CONFIG} from './config.mjs';
export const RADAR_URL='https://opengeo.ncep.noaa.gov/geoserver/conus/conus_bref_qcd/ows';
export const REGIONS={coast:{name:'Mississippi coast & Gulf',bbox:[-95,25.5,-81,34.5]},mississippi:{name:'Mississippi',bbox:[-94,29,-86,36.5]}};
export const SOURCES=[
 {id:'storm',url:'https://www.nhc.noaa.gov/CurrentStorms.json',minutes:5,maxAge:360,kind:'storm'},
 {id:'alerts',url:'https://api.weather.gov/alerts/active?area=MS,LA,AL,FL',minutes:1,maxAge:3,kind:'alerts'},
 {id:'radar',url:RADAR_URL+'?service=WMS&version=1.3.0&request=GetCapabilities',minutes:5,maxAge:15,kind:'radar'},
 ...[{id:'biloxi',name:'Biloxi',point:'30.396,-88.885'},{id:'jackson',name:'Jackson',point:'32.299,-90.184'},{id:'tupelo',name:'Tupelo',point:'34.258,-88.703'},{id:'ripley',name:'Ripley',point:'34.729,-88.950'}].map(city=>({...city,url:'https://api.weather.gov/points/'+city.point,minutes:15,maxAge:120,kind:'forecast'})),
 {id:'news',url:'https://tippahnews.com/wp-json/wp/v2/posts?search=Isaias&per_page=8',minutes:10,maxAge:120,kind:'news'}
];
export function modeAt(config=WEATHER_CONFIG,now=new Date()){
 if(config.modeOverride==='regular')return 'regular';
 if(config.modeOverride==='storm')return 'storm';
 if(!config.launchAt)return 'storm';
 const launch=Date.parse(config.launchAt);return Number.isFinite(launch)&&+now<launch+48*3600000?'storm':'regular';
}
export function expiresAt(config=WEATHER_CONFIG){return config.launchAt?new Date(Date.parse(config.launchAt)+48*3600000).toISOString():null;}
export function validTime(value,now=new Date()){const time=Date.parse(value);if(!Number.isFinite(time)||time>+now+60000)throw Error('Missing or future-dated source time');return new Date(time).toISOString();}
export function nhcUrl(value){const u=new URL(value);if(u.protocol!=='https:'||u.hostname!=='www.nhc.noaa.gov')throw Error('Unexpected NHC product origin');return u.href;}
export function parseStorm(text,now=new Date(),config=WEATHER_CONFIG){
 const feed=JSON.parse(text);if(!Array.isArray(feed.activeStorms))throw Error('Invalid NHC feed');
 const s=feed.activeStorms.find(s=>s.id===config.stormId);
 if(!s)return {storm:null,issuedAt:now.toISOString(),inactive:true};
 if(s.name?.toLowerCase()!==config.stormName.toLowerCase()||!s.id.endsWith(String(config.stormYear)))throw Error('NHC storm identity mismatch');
 const issuedAt=validTime(s.publicAdvisory?.issuance,now);validTime(s.lastUpdate,now);
 const number=v=>{const n=Number(v);return v!==null&&v!==''&&Number.isFinite(n)?n:null;};
 return {issuedAt,inactive:false,storm:{id:s.id,name:s.name,classification:s.classification,windKt:number(s.intensity),pressureMb:number(s.pressure),latitude:s.latitude,longitude:s.longitude,movementDir:number(s.movementDir),movementKt:number(s.movementSpeed),advisoryNumber:s.publicAdvisory.advNum,issuedAt,updatedAt:s.lastUpdate,advisoryUrl:nhcUrl(s.publicAdvisory.url),graphicsUrl:nhcUrl(s.forecastGraphics.url),trackIssueAt:validTime(s.forecastGraphics.issuance,now)}};
}
export function parseRadar(text,now=new Date()){
 const dimension=text.match(/<Dimension\b[^>]*name="time"[^>]*>([\s\S]*?)<\/Dimension>/i)?.[1];
 if(!dimension)throw Error('Radar time dimension unavailable');
 const available=dimension.trim().split(',').map(v=>v.trim()).filter(v=>Number.isFinite(Date.parse(v))&&Date.parse(v)<=+now&&Date.parse(v)>+now-2*3600000).sort();
 if(available.length<2)throw Error('Radar animation unavailable');
 // Six-minute spacing, using actual available instants, rather than invented timestamps.
 const frames=[];for(const t of [...available].reverse())if(!frames.length||Date.parse(frames.at(-1))-Date.parse(t)>=5*60000)frames.push(t);
 return {issuedAt:available.at(-1),frames:frames.reverse().slice(-18),legendUrl:RADAR_URL+'?service=WMS&version=1.3.0&request=GetLegendGraphic&format=image%2Fpng&width=500&height=30&layer=conus_bref_qcd',sourceUrl:'https://radar.weather.gov/'};
}
const priorities = new Map([
  'Tornado Warning','Flash Flood Warning','Severe Thunderstorm Warning','Extreme Wind Warning',
  'Hurricane Warning','Storm Surge Warning','Tropical Storm Warning'
].map((event,i)=>[event,i]));
export function alertPriority(a) {
  return priorities.get(a.event) ?? (/Warning$/.test(a.event) ? 7 :
    a.event==='Tornado Watch' ? 8 : a.event==='Severe Thunderstorm Watch' ? 9 :
    /Watch$/.test(a.event) ? 10 : 11);
}
// NWS CAP: expires retires a bulletin. Only ends gives the event's expected
// end time. An update may replace the bulletin while the hazard continues.
export function alertEnd(a) {
  return Number.isFinite(Date.parse(a.ends)) ? a.ends : null;
}
export function isActiveAlert(a,now=Date.now()) {
  return Date.parse(a.effective || a.sent)<=+now && Date.parse(a.expires)>+now &&
    (a.ends==null || Date.parse(a.ends)>+now);
}
function msCounties(geocode) {
  // Keep six-digit SAME strings, including any county subdivision prefix.
  // A county UGC is usable as backup; forecast zone numbers are not FIPS.
  const same=Array.isArray(geocode.SAME) ? geocode.SAME : [];
  const codes=same.map(s=>String(s).padStart(6,'0')).filter(s=>/^\d28\d{3}$/.test(s));
  for (const code of Array.isArray(geocode.UGC) ? geocode.UGC : []) {
    if (/^MSC\d{3}$/.test(code) && !codes.some(s=>s.endsWith(code.slice(3)))) codes.push('028'+code.slice(3));
  }
  return [...new Set(codes)];
}
function alertGeometry(g) {
  const polygon=rings=>Array.isArray(rings) && rings.length && rings.every(ring=>
    Array.isArray(ring) && ring.length>=4 && ring.every(p=>Array.isArray(p) &&
      Number.isFinite(p[0]) && Math.abs(p[0])<=180 && Number.isFinite(p[1]) && Math.abs(p[1])<=90));
  if (g?.type==='Polygon' && polygon(g.coordinates)) return g;
  if (g?.type==='MultiPolygon' && Array.isArray(g.coordinates) && g.coordinates.length && g.coordinates.every(polygon)) return g;
  if (g?.type==='GeometryCollection' && Array.isArray(g.geometries) && g.geometries.length && g.geometries.every(alertGeometry)) return g;
  return null;
}
function normalizeAlerts(data,now=Date.now()) {
  if (!Array.isArray(data?.features)) throw Error('Invalid NWS alerts response');
  const current=new Map();
  for (const f of data.features) {
    const p=f?.properties;
    if (!p?.status) throw Error('Invalid NWS alert');
    if (p.status!=='Actual' || p.messageType==='Cancel') continue;
    const id=p.id || f.id || p['@id'];
    if (!id || !p.event || !Number.isFinite(Date.parse(p.effective||p.sent)) ||
        !Number.isFinite(Date.parse(p.expires)) || (p.ends!=null && !alertEnd(p))) {
      throw Error('Invalid NWS alert metadata');
    }
    if (!isActiveAlert(p,now)) continue;
    const geocode=p.geocode || {}, same=msCounties(geocode);
    const references=Array.isArray(p.references) ? p.references : [];
    const replaces=references.map(r=>String(r?.identifier || r?.['@id'] || '').split('/').pop()).filter(Boolean);
    current.set(id,{
      id,event:p.event,headline:p.headline,description:p.description,instruction:p.instruction,
      area:p.areaDesc,areaDesc:p.areaDesc,warning:/Warning$/.test(p.event),
      mississippi:same.length>0 || /\bMS\b/i.test(p.areaDesc) ||
        (Array.isArray(geocode.UGC) && geocode.UGC.some(code=>/^MS[CZ]\d{3}$/.test(code))) ||
        (Array.isArray(p.affectedZones) && p.affectedZones.some(url=>/\/MS[CZ]\d{3}$/.test(url))) ||
        /(?:^|;\s*)Mississippi(?:;|$)/i.test(p.areaDesc),
      severity:p.severity,sent:p.sent,effective:p.effective,
      expires:p.expires,ends:alertEnd(p),geometry:alertGeometry(f.geometry),
      same,geocode,affectedZones:p.affectedZones || [],replaces,url:p['@id'] || f.id
    });
  }
  return [...current.values()].sort((a,b)=>Number(b.mississippi)-Number(a.mississippi) ||
    alertPriority(a)-alertPriority(b) || Date.parse(b.sent)-Date.parse(a.sent));
}

export function parseAlerts(text,now=new Date()){
 const raw=JSON.parse(text);
 const alerts=normalizeAlerts(raw,now);
 return {issuedAt:validTime(raw.updated||now.toISOString(),now),alerts};
}
export function parseForecast(text,now=new Date()){
 const raw=JSON.parse(text),p=raw.properties;if(!Array.isArray(p?.periods)||!p.periods.length)throw Error('NWS forecast unavailable');
 const issuedAt=validTime(p.updateTime||p.updated,now);
 if(+now-Date.parse(issuedAt)>24*3600000)throw Error('NWS forecast issuance is over 24 hours old');
 return {issuedAt,periods:p.periods.filter(p=>Date.parse(p.endTime)>+now).slice(0,14).map(p=>({name:p.name,startTime:p.startTime,endTime:p.endTime,isDaytime:p.isDaytime,temperature:p.temperature,temperatureUnit:p.temperatureUnit,rainChance:p.probabilityOfPrecipitation?.value,windSpeed:p.windSpeed,windDirection:p.windDirection,shortForecast:p.shortForecast,detailedForecast:p.detailedForecast}))};
}
export function stripHtml(s){return String(s||'').replace(/<[^>]*>/g,' ').replace(/&amp;/g,'&').replace(/&#8217;|&#039;/g,"'").replace(/&#8211;/g,'–').replace(/&quot;/g,'"').replace(/\s+/g,' ').trim();}
export function parseNews(text,now=new Date()){
 const rows=JSON.parse(text);if(!Array.isArray(rows))throw Error('Invalid publisher feed');
 const stories=rows.filter(p=>/\bIsaias\b/i.test(p.title?.rendered)&&Date.parse(p.date_gmt+'Z')<=+now).map(p=>({title:stripHtml(p.title.rendered),url:p.link,publishedAt:p.date_gmt+'Z',source:'Tippah News',excerpt:stripHtml(p.excerpt.rendered).slice(0,300)})).filter(p=>{try{return new URL(p.url).hostname==='tippahnews.com';}catch{return false;}});
 return {issuedAt:stories[0]?.publishedAt||now.toISOString(),stories};
}
export async function collectWeather(source,previous,now=new Date(),request=fetch,config=WEATHER_CONFIG){
 const lastAttempt=now.toISOString();
 try{
 const get=async url=>{const r=await request(url,{signal:AbortSignal.timeout(15000),headers:{'User-Agent':'RCTV19Weather/1.0 (+https://rctv19.com/contact/)',Accept:'application/geo+json,application/json,text/html,application/xml'}});if(!r.ok){await r.body?.cancel();throw Error('HTTP '+r.status);}const text=await r.text();if(text.length>3000000)throw Error('Source response too large');return text;};
 let text=await get(source.url),data;
 if(source.kind==='forecast'){const point=JSON.parse(text).properties;const url=point?.forecast;if(!url||new URL(url).hostname!=='api.weather.gov')throw Error('Invalid NWS forecast URL');text=await get(url);data={...parseForecast(text,now),name:source.name,url};}
 else if(source.kind==='storm'){
 data=parseStorm(text,now,config);
 if(data.storm){
 // Supplementary products fail independently; never attach an unverified rotating slot.
 try{const page=await get(data.storm.advisoryUrl);const pre=page.match(/<pre[^>]*>([\s\S]*?)<\/pre>/i)?.[1]||page.replace(/<[^>]+>/g,' ');if(!pre.includes(config.stormId.toUpperCase())||!new RegExp('\\b'+config.stormName+'\\b','i').test(pre))throw Error('Advisory identity mismatch');data.storm.advisoryText=pre.trim();data.storm.advisoryError=null;}catch(e){data.storm.advisoryError=e.message;}
 try{let page=await get(data.storm.graphicsUrl);if(!page.toLowerCase().includes(config.stormId))throw Error('Graphics storm identity mismatch');const coneLink=[...page.matchAll(/href=["']([^"']+\?cone(?:#[^"']*)?)["']/gi)].map(m=>m[1])[0];if(coneLink)page=await get(nhcUrl(new URL(coneLink.replace(/&amp;/g,'&'),data.storm.graphicsUrl).href));const candidate=[...page.matchAll(/(?:src|href)\s*=\s*["']([^"']+\.png(?:\?[^"']*)?)["']/gi)].map(m=>m[1]).find(url=>url.toLowerCase().includes(config.stormId)&&/5day_cone(?!_sm|_es|_fr)/i.test(url));if(!candidate)throw Error('Verified storm cone unavailable');data.storm.trackImage=nhcUrl(new URL(candidate,data.storm.graphicsUrl).href);data.storm.trackError=null;}catch(e){data.storm.trackError=e.message;}
 }
 }else data=({radar:parseRadar,alerts:parseAlerts,news:parseNews}[source.kind])(text,now);
 return {id:source.id,lastAttempt,lastSuccess:lastAttempt,error:null,data};
 }catch(e){return {id:source.id,lastAttempt,lastSuccess:previous?.lastSuccess||null,error:e.message,data:previous?.data||null};}
}
export function assembleWeather(snapshots,now=new Date(),config=WEATHER_CONFIG){
 const sources=Object.fromEntries(SOURCES.map(s=>{const v=snapshots.find(v=>v.id===s.id);return [s.id,{...v,id:s.id,state:!v?.lastSuccess?'unavailable':v.error||+now-Date.parse(v.lastSuccess)>s.maxAge*60000?'delayed':'current',sourceUrl:s.url,intervalMinutes:s.minutes}];}));
 const a=sources.alerts;if(a.data)a.data={...a.data,alerts:a.data.alerts.filter(v=>isActiveAlert(v,now))};
 const r=sources.radar;if(r.data&&+now-Date.parse(r.data.issuedAt)>15*60000)r.state='delayed';
 const s=sources.storm;if(s.data?.storm&&+now-Date.parse(s.data.issuedAt)>6*3600000)s.state='delayed';
 return {checkedAt:now.toISOString(),mode:modeAt(config,now),launchAt:config.launchAt,expiresAt:expiresAt(config),config,sources};
}
