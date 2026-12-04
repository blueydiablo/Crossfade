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
const GATE_DZ=makeGate(130), GATE_IT=makeGate(3200);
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
// Album cover: the exact album first, then the same album on Apple Music, then (when we know a song from it)
// that song's cover, then a looser search. Nothing from a different album.
async function findAlbumImage(artist,album,track){
  const ka=normA(artist),kb=albNorm(album);
  try{const j=await deezer('search/album?q='+encodeURIComponent(`artist:"${artist}" album:"${album}"`)+'&limit=8');
    const list=j?.data||[],t=x=>albNorm(x.title);
    const hit=list.find(x=>sameA(x.artist?.name,ka)&&t(x)===kb)||list.find(x=>sameA(x.artist?.name,ka)&&kb.length>=4&&(t(x).startsWith(kb)||kb.startsWith(t(x))));
    if(hit&&dzOK(hit.cover_big))return hit.cover_big}catch(e){}
  try{const r=await itunes('term='+encodeURIComponent(artist+' '+album)+'&entity=album&limit=10');
    const h=(r?.results||[]).find(x=>sameA(x.artistName,ka)&&albNorm(x.collectionName)===kb);
    if(h?.artworkUrl100)return big(h.artworkUrl100)}catch(e){}
  if(track){const u=await findTrackImage(artist,track,album).catch(()=>'');if(u)return u}
  try{const j=await deezer('search/album?q='+encodeURIComponent(artist+' '+album)+'&limit=10'); // loose: odd characters, typos in tags
    const hit=(j?.data||[]).find(x=>sameA(x.artist?.name,ka)&&albNorm(x.title)===kb);if(hit&&dzOK(hit.cover_big))return hit.cover_big}catch(e){}
  return '';
}
async function findTrackImage(artist,track,album){
  const ka=normA(artist),kt=normT(track),kb=album?albNorm(album):'';
  try{const j=await deezer('search/track?q='+encodeURIComponent(`artist:"${artist}" track:"${track}"`)+'&limit=10');
    const list=(j?.data||[]).filter(x=>sameA(x.artist?.name,ka)),hit=list.find(x=>normT(x.title)===kt&&(!kb||albNorm(x.album?.title)===kb))||list.find(x=>normT(x.title)===kt)||list[0];
    if(hit&&dzOK(hit.album?.cover_big))return hit.album.cover_big}catch(e){}
  try{const r=await itunes('term='+encodeURIComponent(artist+' '+track)+'&entity=song&limit=10');
    const list=(r?.results||[]).filter(x=>sameA(x.artistName,ka)),h=list.find(x=>normT(x.trackName)===kt)||list[0];
    if(h?.artworkUrl100)return big(h.artworkUrl100)}catch(e){}
  try{const j=await deezer('search?q='+encodeURIComponent(artist+' '+track)+'&limit=10');
    const hit=(j?.data||[]).find(x=>sameA(x.artist?.name,ka)&&normT(x.title)===kt);if(hit&&dzOK(hit.album?.cover_big))return hit.album.cover_big}catch(e){}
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
async function artUrl(kind,artist,second='',track=''){return lookupArt(artKey(kind,artist,second),artist,second,track)}
async function artFor(el){return lookupArt(el.dataset.art,el.dataset.a||'',el.dataset.b||'',el.dataset.k||'')}
async function lookupArt(key,a,b,k){
  if(ARTMEM.has(key))return ARTMEM.get(key);
  const c=await kget('art3:'+key);
  if(c&&(c.u||Date.now()-c.t<3*DAY)){ARTMEM.set(key,c.u);return c.u}
  let u='';
  try{
    if(key.startsWith('a:'))u=await findArtistImage(a);
    else if(key.startsWith('al:'))u=CAA.get(albumKey(a,b))||await findAlbumImage(a,b,k);
    else if(key.startsWith('t:'))u=await findTrackImage(a,b);
    if(!u&&!key.startsWith('a:'))u=await artUrl('a',a,'').catch(()=>'')||''; // never blank: the artist's photo as a last resort
  }catch(e){return null} // network trouble: don't cache, try again next time
  ARTMEM.set(key,u);kset('art3:'+key,{t:Date.now(),u});return u;
}
function seedArt(artist,album,track,url,persist){
  if(!url||!artist)return;
  const keys=[track?artKey('t',artist,track):null,album?artKey('al',artist,album):null].filter(Boolean);
  for(const key of keys){if(ARTMEM.get(key)===url)continue;ARTMEM.set(key,url);if(persist)kset('art3:'+key,{t:Date.now(),u:url});
    for(const el of document.querySelectorAll('.art[data-art]'))if(el.dataset.art===key&&!el.classList.contains('has'))paint(el,url)}
}
function paint(el,u){
  if(!u){el.classList.add('none');return}
  const img=new Image();img.alt='';img.decoding='async';img.referrerPolicy='no-referrer';
  img.onload=()=>{el.style.backgroundImage=`url("${u.replace(/"/g,'%22')}")`;el.classList.add('has')};img.src=u;
}
const artQ=[];let artBusy=0;
async function pump(){
  while(artQ.length&&artBusy<4){const el=artQ.shift();if(!el.isConnected)continue;artBusy++;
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
