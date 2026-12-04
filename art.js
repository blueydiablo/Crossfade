'use strict';
/* Art layer: artist photos and album covers, looked up lazily as they scroll into view.
   Sources: Cover Art Archive (from ListenBrainz listens), Deezer and iTunes Search (JSONP, no key).
   Results (including misses) are cached in IndexedDB so each image is looked up once. */

const ARTMEM=new Map();          // key -> url ('' = none found)
const CAA=new Map();             // albumKey -> cover url learned from ListenBrainz listens
const GENRE=new Map();           // artistKey -> iTunes primary genre
const saveCaa=()=>kset('caamap',Object.fromEntries(CAA));
const albumKey=(a,b)=>normA(a)+'|'+strip(b);

function jsonp(url,timeout=9000){
  return new Promise((res,rej)=>{
    const cb='cfj_'+Math.random().toString(36).slice(2),s=document.createElement('script');
    const done=()=>{delete window[cb];s.remove();clearTimeout(t)};
    const t=setTimeout(()=>{done();rej(new Error('timeout'))},timeout);
    window[cb]=d=>{done();res(d)};s.onerror=()=>{done();rej(new Error('jsonp failed'))};
    s.src=url+(url.includes('?')?'&':'?')+'callback='+cb;document.head.appendChild(s);
  });
}
// Deezer allows 50 requests in any 5 seconds: let a screenful go out at once, then pace (we keep under 44)
function makeBucket(n,ms){const ts=[];return async()=>{for(;;){const now=Date.now();while(ts.length&&now-ts[0]>=ms)ts.shift();
  if(ts.length<n){ts.push(now);return}await sleep(ts[0]+ms-now+5)}}}
const GATE_DZ=makeBucket(44,5000), GATE_IT=makeGate(3200);
const dzOK=u=>u&&!/\/images\/(artist|cover)\/\//.test(u);
async function deezer(path){await GATE_DZ();return jsonp('https://api.deezer.com/'+path+(path.includes('?')?'&':'?')+'output=jsonp')}
async function itunes(qs){await GATE_IT();return jsonp('https://itunes.apple.com/search?'+qs)}

const albNorm=s=>normT(String(s||'').replace(/\s*[-–]\s*(single|ep)\s*$/i,'').replace(/\s*[\(\[](single|ep)[\)\]]\s*$/i,''));
const sameA=(x,ka)=>{const a=normA(x||'');return a===ka||a.startsWith(ka+' ')||ka.startsWith(a+' ')}; // "Artist & Friend" still counts
const big=u=>u?u.replace(/\/\d+x\d+(bb)?\./,'/600x600bb.'):'';
async function findArtistImage(name){
  const j=await deezer('search/artist?q='+encodeURIComponent(name)+'&limit=5');const k=normA(name);
  const hit=(j?.data||[]).find(a=>normA(a.name)===k);
  return hit&&dzOK(hit.picture_big)?hit.picture_big:'';
}
// Covers are found in two passes. The fast pass (Deezer, a few tenths of a second) shows most covers at once;
// anything it misses goes to a slow background pass (Apple's search, limited to one request every 3 s) that
// fills tiles in as it finds them, without holding up the rest.
async function findAlbumImage(artist,album,track,slow){
  const ka=normA(artist),kb=albNorm(album);
  if(!slow){
    try{const j=await deezer('search/album?q='+encodeURIComponent(`artist:"${artist}" album:"${album}"`)+'&limit=8');
      const list=j?.data||[],t=x=>albNorm(x.title);
      const hit=list.find(x=>sameA(x.artist?.name,ka)&&t(x)===kb)||list.find(x=>sameA(x.artist?.name,ka)&&kb.length>=4&&(t(x).startsWith(kb)||kb.startsWith(t(x))));
      if(hit&&dzOK(hit.cover_big))return hit.cover_big}catch(e){}
    if(track){const u=await findTrackImage(artist,track,album,false).catch(()=>'');if(u)return u}
    return '';
  }
  try{const j=await deezer('search/album?q='+encodeURIComponent(artist+' '+album)+'&limit=10'); // loose: odd characters in tags
    const hit=(j?.data||[]).find(x=>sameA(x.artist?.name,ka)&&albNorm(x.title)===kb);if(hit&&dzOK(hit.cover_big))return hit.cover_big}catch(e){}
  try{const r=await itunes('term='+encodeURIComponent(artist+' '+album)+'&entity=album&limit=10');
    const h=(r?.results||[]).find(x=>sameA(x.artistName,ka)&&albNorm(x.collectionName)===kb);if(h?.artworkUrl100)return big(h.artworkUrl100)}catch(e){}
  if(track)return await findTrackImage(artist,track,album,true).catch(()=>'')||'';
  return '';
}
async function findTrackImage(artist,track,album,slow){
  const ka=normA(artist),kt=normT(track),kb=album?albNorm(album):'';
  if(!slow){
    try{const j=await deezer('search/track?q='+encodeURIComponent(`artist:"${artist}" track:"${track}"`)+'&limit=10');
      const list=(j?.data||[]).filter(x=>sameA(x.artist?.name,ka)),hit=list.find(x=>normT(x.title)===kt&&(!kb||albNorm(x.album?.title)===kb))||list.find(x=>normT(x.title)===kt)||list[0];
      if(hit&&dzOK(hit.album?.cover_big))return hit.album.cover_big}catch(e){}
    return '';
  }
  try{const j=await deezer('search?q='+encodeURIComponent(artist+' '+track)+'&limit=10');
    const hit=(j?.data||[]).find(x=>sameA(x.artist?.name,ka)&&normT(x.title)===kt);if(hit&&dzOK(hit.album?.cover_big))return hit.album.cover_big}catch(e){}
  try{const r=await itunes('term='+encodeURIComponent(artist+' '+track)+'&entity=song&limit=10');
    const list=(r?.results||[]).filter(x=>sameA(x.artistName,ka)),h=list.find(x=>normT(x.trackName)===kt)||list[0];
    if(h?.artworkUrl100)return big(h.artworkUrl100)}catch(e){}
  return '';
}
async function artistGenre(k,name){
  if(GENRE.has(k))return GENRE.get(k);
  const c=await kget('genre:'+k);if(c!==undefined){GENRE.set(k,c);return c}
  let g='';try{const r=await itunes('term='+encodeURIComponent(name)+'&entity=musicArtist&limit=5');
    g=((r?.results||[]).find(x=>normA(x.artistName)===k)||{}).primaryGenreName||''}catch(e){return ''}
  GENRE.set(k,g);kset('genre:'+k,g);return g;
}

// key formats: a:<artistKey> | al:<artistKey>|<album> | t:<artistKey>|<track>
const artKey=(kind,artist,second)=>{const ak=normA(artist);return kind==='a'?'a:'+ak:kind==='al'?'al:'+ak+'|'+strip(second):'t:'+ak+'|'+normT(second)};
async function artUrl(kind,artist,second='',track='',wait=true){return lookupArt(artKey(kind,artist,second),artist,second,track,wait)}
async function artFor(el){return lookupArt(el.dataset.art,el.dataset.a||'',el.dataset.b||'',el.dataset.k||'',false)}
// every saved cover, read once at startup instead of one database read per tile
const ART_READY=(async()=>{try{const d=await db();await new Promise(res=>{const now=Date.now(),
  q=d.transaction('kv').objectStore('kv').openCursor(IDBKeyRange.bound('art3:','art3;'));
  q.onsuccess=()=>{const c=q.result;if(!c){res();return}const v=c.value,key=c.key.slice(5);
    if(v&&(v.u||now-v.t<3*DAY)&&!ARTMEM.has(key))ARTMEM.set(key,v.u);c.continue()};q.onerror=()=>res()})}catch(e){}})();
const INFLIGHT=new Map();
async function lookupArt(key,a,b,k,wait){
  if(ARTMEM.has(key))return ARTMEM.get(key);
  await ART_READY;if(ARTMEM.has(key))return ARTMEM.get(key);
  const f=INFLIGHT.get(key+(wait?'|w':''));if(f)return f;
  const p=lookupArt2(key,a,b,k,wait).finally(()=>INFLIGHT.delete(key+(wait?'|w':'')));INFLIGHT.set(key+(wait?'|w':''),p);return p;
}
async function lookupArt2(key,a,b,k,wait){
  let u='';
  try{
    if(key.startsWith('a:'))u=await findArtistImage(a);
    else if(key.startsWith('al:'))u=CAA.get(albumKey(a,b))||await findAlbumImage(a,b,k,false);
    else if(key.startsWith('t:'))u=await findTrackImage(a,b,'',false);
  }catch(e){return null} // network trouble: don't cache, try again next time
  if(!u&&!key.startsWith('a:')){
    if(!wait){slowArt(key,a,b,k);return null} // the slow pass will paint it when found
    u=await slowFind(key,a,b,k);
  }
  ARTMEM.set(key,u);kset('art3:'+key,{t:Date.now(),u});return u;
}
async function slowFind(key,a,b,k){
  let u='';
  try{u=key.startsWith('al:')?await findAlbumImage(a,b,k,true):await findTrackImage(a,b,'',true)}catch(e){}
  if(!u)u=await artUrl('a',a,'').catch(()=>'')||''; // never blank: the artist's photo as a last resort
  return u;
}
const SLOW=new Map();let slowBusy=false;
function slowArt(key,a,b,k){if(!SLOW.has(key))SLOW.set(key,{a,b,k});if(!slowBusy)slowRun()}
async function slowRun(){
  slowBusy=true;
  while(SLOW.size){const [key,{a,b,k}]=SLOW.entries().next().value;SLOW.delete(key);
    if(ARTMEM.has(key))continue;
    if(![...document.querySelectorAll('.art[data-art]')].some(el=>el.dataset.art===key))continue; // scrolled away: skip for now
    const u=await slowFind(key,a,b,k);ARTMEM.set(key,u);kset('art3:'+key,{t:Date.now(),u});paintKey(key,u)}
  slowBusy=false;
}
function paintKey(key,u){for(const el of document.querySelectorAll('.art[data-art]'))if(el.dataset.art===key&&!el.classList.contains('has'))paint(el,u)}
function seedArt(artist,album,track,url,persist){
  if(!url||!artist)return;
  const keys=[track?artKey('t',artist,track):null,album?artKey('al',artist,album):null].filter(Boolean);
  for(const key of keys){if(ARTMEM.get(key)===url)continue;ARTMEM.set(key,url);if(persist)kset('art3:'+key,{t:Date.now(),u:url});paintKey(key,url)}
}
// small tiles get a small copy of the cover (much less to download)
const sized=(u,px)=>px>=400?u:u.replace(/\/(\d+)x\1-(\d+-\d+-\d+-\d+)\.jpg$/,`/${px}x${px}-$2.jpg`).replace(/\/(\d+)x\1bb\./,`/${px}x${px}bb.`).replace(/-(500|1200)\.jpg$/,px<=250?'-250.jpg':'-500.jpg');
function paint(el,u){
  if(!u){el.classList.add('none');return}
  const w=el.getBoundingClientRect().width||44;u=sized(u,w<=64?250:w<=200?500:1000);
  const img=new Image();img.alt='';img.decoding='async';img.referrerPolicy='no-referrer';
  img.onload=()=>{el.style.backgroundImage=`url("${u.replace(/"/g,'%22')}")`;el.classList.add('has')};img.src=u;
}
const artQ=[];let artBusy=0;
async function pump(){
  while(artQ.length&&artBusy<6){const el=artQ.shift();if(!el.isConnected)continue;artBusy++;
    artFor(el).then(u=>{if(u!==null)paint(el,u)}).finally(()=>{artBusy--;pump()})}
}
const artIO=new IntersectionObserver(es=>{for(const e of es)if(e.isIntersecting){artIO.unobserve(e.target);
  const k=e.target.dataset.art;if(ARTMEM.has(k))paint(e.target,ARTMEM.get(k));else{artQ.push(e.target);pump()}}},{rootMargin:'200px'});
function hydrateArt(root=document){for(const el of root.querySelectorAll('.art[data-art]:not(.has):not(.none)'))artIO.observe(el)}

// placeholder tile: coloured initial, replaced by the image when one is found
function hue(s){let h=0;for(const c of String(s))h=(h*31+c.charCodeAt(0))%360;return h}
function artTile(kind,artist,second,size='',round=false,track=''){
  const ak=normA(artist),key=artKey(kind,artist,second);
  const label=(kind==='a'?artist:second||artist).replace(/^the\s+/i,'').trim().charAt(0).toUpperCase()||'♪';
  return `<span class="art ${size} ${round?'round':''}" data-art="${esc(key)}" data-a="${esc(artist)}" data-b="${esc(second||'')}"${track?` data-k="${esc(track)}"`:''} style="--h:${hue(ak+(second||''))}" aria-hidden="true"><i>${esc(label)}</i></span>`;
}
const artistArt=(k,size,round=true)=>artTile('a',aName(k),'',size,round);
const albumArt=(artist,album,size,track='')=>album?artTile('al',artist,album,size,false,track):artTile('a',artist,'',size);
