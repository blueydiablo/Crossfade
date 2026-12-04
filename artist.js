'use strict';
/* Artist pages: bio, fun facts, greatest hits, underrated songs, discography, full song catalog, your history,
   sounds-like. Works for any artist, not just ones in your history, so Discover can link straight here.
   Sources (no keys): Deezer (catalog, popularity, 30-second previews), Wikidata + Wikipedia (bio and facts),
   MusicBrainz (matching), ListenBrainz (listener counts, used for "underrated"). Everything is cached. */

const AX={k:null,d:null,cat:null,disc:'album',csort:'pop',cfilter:'all',cq:'',climit:80,hits:10,open:null};
const artistHrefName=name=>'#a/'+encodeURIComponent(normA(name))+'/'+encodeURIComponent(name);
const artistLinkAny=(name,text)=>{if(!name||/^unknown artist$/i.test(name))return esc(text??name??'');const k=normA(name);if(k==='?')return esc(text??name);return `<a class="lnk" href="${IDX?.art.has(k)?artistHref(k):artistHrefName(name)}">${esc(text??name)}</a>`};

/* ---------- cached lookups ---------- */
async function cachedVal(key,ttl,fn){
  const c=await kget(key);if(c&&Date.now()-c.t<ttl)return c.v;
  const v=await fn();kset(key,{t:Date.now(),v});return v;
}
const dzErr=j=>{if(j?.error)throw new Error(j.error.message||'Deezer error');return j};
async function dzFindArtist(name){
  return cachedVal('ax:dza:'+normA(name),MONTH,async()=>{
    const j=dzErr(await deezer('search/artist?q='+encodeURIComponent(name)+'&limit=10'));const k=normA(name);
    const exact=(j?.data||[]).filter(a=>normA(a.name)===k).sort((a,b)=>(b.nb_fan||0)-(a.nb_fan||0));
    const a=exact[0];if(!a)return null;
    return {id:a.id,name:a.name,pic:dzOK(a.picture_xl)?a.picture_xl:dzOK(a.picture_big)?a.picture_big:'',fans:a.nb_fan||0,nAlb:a.nb_album||0};
  });
}
const dzTrack=t=>({id:t.id,title:t.title,dur:t.duration||0,rank:t.rank||0,prev:t.preview||'',exp:!!t.explicit_lyrics,alb:t.album?.id||null,albT:t.album?.title||'',cover:dzOK(t.album?.cover_medium)?t.album.cover_medium:''});
async function dzTopTracks(id){return cachedVal('ax:top:'+id,WEEK,async()=>(dzErr(await deezer(`artist/${id}/top?limit=50`))?.data||[]).map(dzTrack))}
async function dzAlbums(id){
  return cachedVal('ax:albs:'+id,WEEK,async()=>{
    let out=[],idx=0;
    for(let i=0;i<4;i++){const j=dzErr(await deezer(`artist/${id}/albums?limit=100&index=${idx}`));const d=j?.data||[];
      out=out.concat(d.map(a=>({id:a.id,title:a.title,date:a.release_date||'',type:(a.record_type||'album').toLowerCase(),fans:a.fans||0,cover:dzOK(a.cover_medium)?a.cover_medium:'',big:dzOK(a.cover_big)?a.cover_big:'',exp:!!a.explicit_lyrics})));
      if(!j?.next||d.length<100)break;idx+=100}
    return out;
  });
}
async function dzAlbum(id){
  return cachedVal('ax:alb:'+id,MONTH,async()=>{const a=dzErr(await deezer('album/'+id));
    return {id:a.id,title:a.title,date:a.release_date||'',type:(a.record_type||'album').toLowerCase(),label:a.label||'',fans:a.fans||0,dur:a.duration||0,
      genres:(a.genres?.data||[]).map(g=>g.name),cover:dzOK(a.cover_big)?a.cover_big:'',tracks:(a.tracks?.data||[]).map(t=>({...dzTrack(t),alb:a.id,albT:a.title}))}});
}
async function dzRelated(id){return cachedVal('ax:rel:'+id,MONTH,async()=>(dzErr(await deezer(`artist/${id}/related?limit=16`))?.data||[]).map(a=>({name:a.name,fans:a.nb_fan||0,pic:dzOK(a.picture_medium)?a.picture_medium:''})))}

// Wikidata: who/where/when, labels, members, awards. Wikipedia: the bio.
async function wikiArtist(mbid){
  if(!mbid)return null;
  return cachedVal('ax:wd2:'+mbid,MONTH,async()=>{
    // Wikidata's search finds the artist by MusicBrainz id in a fraction of the time a database query takes
    const s=await getJSON(`https://www.wikidata.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent('haswbstatement:P434='+mbid)}&srlimit=1&format=json&origin=*`);
    const qid=s?.query?.search?.[0]?.title;if(!qid||!/^Q\d+$/.test(qid))return null;
    const e=(await getJSON(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${qid}&props=claims|sitelinks&sitefilter=enwiki&format=json&origin=*`))?.entities?.[qid];
    const title=e?.sitelinks?.enwiki?.title||'';
    const C=e?.claims||{};
    const ids=p=>(C[p]||[]).map(c=>c.mainsnak?.datavalue?.value?.id).filter(Boolean);
    const time=p=>{const v=(C[p]||[])[0]?.mainsnak?.datavalue?.value?.time;return v?v.replace(/^\+/,'').slice(0,10).replace(/-00/g,'-01'):''};
    const str=p=>(C[p]||[])[0]?.mainsnak?.datavalue?.value?.text||(C[p]||[])[0]?.mainsnak?.datavalue?.value||'';
    const raw={human:ids('P31').includes('Q5'),inception:time('P571'),born:time('P569'),died:time('P570'),ended:time('P576'),workStart:time('P2031'),workEnd:time('P2032'),birthName:typeof str('P1477')==='string'?str('P1477'):'',
      place:ids('P740')[0]||ids('P19')[0]||'',country:ids('P495')[0]||ids('P27')[0]||'',genres:ids('P136').slice(0,6),labels:ids('P264').slice(0,6),
      members:ids('P527').slice(0,8),instruments:ids('P1303').slice(0,5),awards:(C.P166||[]).length,noms:(C.P1411||[]).length};
    const need=[raw.place,raw.country,...raw.genres,...raw.labels,...raw.members,...raw.instruments].filter(Boolean);
    let L={};if(need.length){const r=await getJSON(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${[...new Set(need)].slice(0,50).join('|')}&props=labels&languages=en&format=json&origin=*`);
      for(const [id,x] of Object.entries(r?.entities||{}))L[id]=x?.labels?.en?.value||''}
    const lab=id=>L[id]||'',labs=a=>a.map(lab).filter(Boolean);
    return {...raw,title,place:lab(raw.place),country:lab(raw.country),genres:labs(raw.genres),labels:labs(raw.labels),members:labs(raw.members),instruments:labs(raw.instruments)};
  });
}
// MusicBrainz release groups: the original release date of every album, EP and single (not reissue dates)
async function mbReleaseGroups(mbid){
  if(!mbid)return [];
  return cachedVal('ax:rg:'+mbid,MONTH,async()=>{let out=[],off=0;
    for(let i=0;i<4;i++){const j=await getJSON(`${MB}/release-group?artist=${mbid}&fmt=json&limit=100&offset=${off}`,{gate:GATE.mb});
      const rg=j?.['release-groups']||[];
      out=out.concat(rg.map(r=>({title:r.title,type:String(r['primary-type']||'').toLowerCase(),sec:(r['secondary-types']||[]).map(x=>String(x).toLowerCase()),date:r['first-release-date']||''})));
      off+=rg.length;if(!rg.length||off>=(j?.['release-group-count']||0))break}
    return out});
}
const NOT_ORIGINAL=/\b(live|remaster(ed)?|deluxe|edition|anniversary|expanded|greatest hits|best of|collection|anthology|instrumentals?|remixes|sped up|slowed)\b/i;
const padDate=s=>!s?'':s.length===4?s+'-01-01':s.length===7?s+'-01':s.slice(0,10);
// One timeline of original releases drives every date on the page.
function buildTimeline(d){
  const now=new Date().getFullYear(),rel=new Map();
  const put=(title,type,date)=>{const y=yearOf(date);if(!y||y<1900||y>now+1)return;const key=normT(title)+'|'+type,cur=rel.get(key);if(!cur||date<cur.date)rel.set(key,{title,type,date})};
  for(const r of d.rg||[])if(!r.sec.length&&['album','ep','single'].includes(r.type)&&!NOT_ORIGINAL.test(r.title))put(r.title,r.type,padDate(r.date));
  const first=new Map();for(const v of rel.values()){const t=normT(v.title),c=first.get(t);if(!c||v.date<c)first.set(t,v.date)}
  // streaming services often carry a reissue's date: use the original, and fold duplicate editions together
  const keep=new Map();
  for(const a of d.albs){const o=first.get(normT(a.title));if(o&&(!a.date||o<a.date))a.date=o;
    const key=normT(a.title)+'|'+a.type,p=keep.get(key);if(!p||a.fans>p.fans||(a.fans===p.fans&&a.date<p.date))keep.set(key,a)}
  d.albs=[...keep.values()];
  if(!(d.rg||[]).length)for(const a of d.albs)if(a.type!=='compile'&&!NOT_ORIGINAL.test(a.title))put(a.title,a.type,a.date);
  for(const v of rel.values()){const t=normT(v.title),c=first.get(t);if(!c||v.date<c)first.set(t,v.date)}
  const list=[...rel.values()].sort((a,b)=>a.date.localeCompare(b.date)),ys=list.map(r=>yearOf(r.date));
  const wd=d.wd,born=yearOf(wd?.born),human=wd?wd.human:d.mb?.type==='Person';
  let start=ys[0]||0;const ws=yearOf(wd?.workStart);if(ws&&(!start||ws<start))start=ws;
  if(!human){const inc=yearOf(wd?.inception)||(d.mb?.type==='Group'?+(d.mb.begin||0):0);if(inc&&(!start||inc<start))start=inc}
  if(born&&start&&start<born+8)start=ys.find(y=>y>=born+8)||0; // a career never starts before childhood
  const end=yearOf(wd?.ended||wd?.workEnd||wd?.died)||0;
  d.tl={list,albums:list.filter(r=>r.type==='album'),start,end,latest:ys.at(-1)||0,born,human,first};
  return d.tl;
}
const songYear=(d,t)=>{const a=d.albs.find(x=>x.id===t.alb),ys=[yearOf(a?.date),yearOf(d.tl?.first.get(normT(t.title)))].filter(Boolean);return ys.length?Math.min(...ys):0};

async function wikiBio(title){
  if(!title)return null;
  return cachedVal('ax:wp:'+title,WEEK,async()=>{const j=await getJSON('https://en.wikipedia.org/api/rest_v1/page/summary/'+encodeURIComponent(title));
    return j?.extract?{text:j.extract,url:j.content_urls?.desktop?.page||('https://en.wikipedia.org/wiki/'+encodeURIComponent(title))}:null});
}
async function lbArtistRecs(mbid){
  if(!mbid)return [];
  return cachedVal('ax:lbrec:'+mbid,WEEK,async()=>{const j=await getJSON(`${LB}/popularity/top-recordings-for-artist/${mbid}`,{gate:GATE.lb,headers:lbHeaders()});
    return (Array.isArray(j)?j:[]).map(r=>({name:r.recording_name,album:r.release_name||'',users:r.total_user_count||0,plays:r.total_listen_count||0})).filter(r=>r.name)});
}

/* ---------- 30-second previews ---------- */
const PREV={a:null,btn:null};
function prevBtn(url,title){return !url?'<span class="pv off" aria-hidden="true"></span>':`<button type="button" class="pv" data-pv="${esc(url)}" aria-label="Play a 30-second preview of ${esc(title)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="pl" d="M8 5.5v13l11-6.5z"/><path class="pa" d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/></svg><i class="ring"></i></button>`}
function stopPreview(){if(PREV.a){PREV.a.pause()}if(PREV.btn){PREV.btn.classList.remove('playing');PREV.btn.style.removeProperty('--p')}PREV.btn=null}
document.addEventListener('click',e=>{
  const b=e.target.closest?.('[data-pv]');if(!b)return;e.preventDefault();e.stopPropagation();
  if(PREV.btn===b){stopPreview();return}
  stopPreview();
  if(!PREV.a){PREV.a=new Audio();PREV.a.preload='none';PREV.a.volume=.85;
    PREV.a.addEventListener('timeupdate',()=>{if(PREV.btn&&PREV.a.duration)PREV.btn.style.setProperty('--p',(PREV.a.currentTime/PREV.a.duration*100).toFixed(1))});
    PREV.a.addEventListener('ended',stopPreview)}
  PREV.a.src=b.dataset.pv;PREV.btn=b;b.classList.add('playing');
  PREV.a.play().catch(()=>{stopPreview();toast('Couldn\'t play the preview')});
},true);
addEventListener('hashchange',stopPreview);

/* ---------- small helpers ---------- */
const yearOf=d=>+String(d||'').slice(0,4)||0;
const mmss=s=>Math.floor(s/60)+':'+String(Math.round(s%60)).padStart(2,'0');
const longD=d=>{if(!d)return '';const t=new Date(d+'T12:00');return isNaN(t)?d:t.toLocaleDateString(undefined,{month:'long',day:'numeric',year:'numeric'})};
const dzCover=(u,size='sm',extra='')=>u?`<span class="art ${size} has${extra}" style="background-image:url('${esc(u)}')" aria-hidden="true"></span>`:`<span class="art ${size}${extra}" aria-hidden="true"><i>♪</i></span>`;
const isInterlude=t=>t.dur&&t.dur<75||/\b(interlude|intro|outro|skit|reprise)\b/i.test(t.title);
const TYPE_N={album:'Album',ep:'EP',single:'Single',compile:'Compilation'};
const ord=n=>n+(['th','st','nd','rd'][(n%100-20)%10]||['th','st','nd','rd'][n%100]||'th');
function mineMap(k){const m=new Map();if(!IDX?.art.has(k))return m;const a=agg({ak:k});for(const o of a.T.values())m.set(normT(o.p.k),o);return m}
const heardPill=(mine,title)=>{const o=mine.get(normT(title));return o?`<span class="pill you">you · ${fmtN(o.n)}×</span>`:'<span class="pill new">new to you</span>'};
const openPair=(artist,title)=>{const q=artist+' '+title;return `<a class="mini-open sp" href="${esc(PLAYERS.spotify[1](q))}" target="_blank" rel="noopener" aria-label="Open ${esc(title)} in Spotify">SP</a><a class="mini-open am" href="${esc(PLAYERS.apple[1](q))}" target="_blank" rel="noopener" aria-label="Open ${esc(title)} in Apple Music">AM</a>`};

/* ---------- warm-up: load an artist's page quietly so opening it is instant ---------- */
const WARM=new Set();
function warmArtist(name){
  const k=normA(name||'');if(!k||k==='?'||WARM.has(k)||!navigator.onLine)return;WARM.add(k);
  const go=async()=>{try{const dz=await dzFindArtist(name);if(dz)await Promise.all([dzTopTracks(dz.id),dzAlbums(dz.id),dzRelated(dz.id)].map(p=>p.catch(()=>null)));
    const mb=await resolveArtist(k,name);if(mb?.mbid)await Promise.all([wikiArtist(mb.mbid).then(w=>w?.title&&wikiBio(w.title)),mbReleaseGroups(mb.mbid)].map(p=>p.catch(()=>null)))}catch(e){}};
  (window.requestIdleCallback||(f=>setTimeout(f,1500)))(()=>go(),{timeout:4000});
}

/* ---------- the page ---------- */
function viewArtist(arg){
  stopPreview();
  const cut=arg.indexOf('/'),k=cut<0?arg:arg.slice(0,cut),hint=cut<0?'':arg.slice(cut+1);
  const o=IDX?.art.get(k),name=o?aName(k):(hint||aName(k).replace(/\b\p{L}/gu,c=>c.toUpperCase())),here=location.hash;
  if(AX.k!==k){Object.assign(AX,{k,d:null,cat:null,disc:'album',csort:'pop',cfilter:'all',cq:'',climit:80,hits:10,open:null})}
  const mine=mineMap(k);
  let you='';
  if(o){
    const a=agg({ak:k}),songs=topN(a.T,'n',10);
    const rank=[...IDX.art.entries()].filter(([x])=>x!=='?').sort((x,y)=>y[1].ms-x[1].ms).findIndex(([x])=>x===k)+1;
    const yr=new Map();for(const p of P)if(p.ak===k){const y=new Date(p.t).getFullYear();let v=yr.get(y);if(!v)yr.set(y,v={S:0,A:0,t:0});v[p.s==='S'?'S':'A']+=msOf(p);v.t+=msOf(p)}
    const peak=[...yr].sort((x,y)=>y[1].t-x[1].t)[0],ym=Math.max(1,...[...yr.values()].map(v=>v.t));
    const years=[];for(let y=new Date(o.first).getFullYear();y<=IDX.years.at(-1);y++)years.push(y);
    you=`<section class="band ax-sec" id="ax-you"><div class="wrap">
      <div class="ax-h"><h2>You &amp; ${esc(name)}</h2><span class="note">#${rank} all-time for you</span></div>
      <div class="tiles"><div class="tile"><small>Plays</small><strong>${fmtN(o.n)}</strong></div><div class="tile"><small>Time</small><strong>${fmtH(o.ms)}</strong></div>
        <div class="tile"><small>First play</small><strong>${esc(fmtD(o.first))}</strong></div><div class="tile"><small>Peak year</small><strong>${peak?peak[0]:'—'}</strong></div></div>
      <div class="cols" style="margin-top:18px"><div class="card"><h3>Your most played</h3><ol class="rows">${songs.map((s,i)=>`<li class="row art-row"><span class="rk">${i+1}</span>${albumArt(name,s.p.b,'sm')}<div class="nm"><b>${extLink(openUrlFor(s.p,name+' '+s.p.k),s.p.k)}</b><small>${esc(s.p.b||'')}</small></div><span class="v hv"><span>${fmtN(s.n)}×<small>last ${esc(fmtD(s.last))}</small></span>${bmBtn(name,s.p.k,s.p.b,'',name+' page')}</span></li>`).join('')}</ol></div>
        <div class="card"><h3>Every year</h3>${years.map(y=>{const v=yr.get(y);return `<div class="yrow"><span>${y}</span><div class="segs" style="margin:0;height:10px;background:transparent">${v?['S','A'].map(s=>v[s]?`<i style="width:${v[s]/ym*100}%;background:${SRC[s].c}"></i>`:'').join(''):''}</div><span class="v">${v?fmtH(v.t):''}</span></div>`}).join('')}</div></div>
    </div></section>`;
  }
  const nav=[['story','Story'],['facts','Fun facts'],['hits','Hits'],['under','Underrated'],['disc','Discography'],['cat','Catalog'],...(o?[['you','You']]:[]),['like','Sounds like']];
  main.innerHTML=`<section class="band ax-hero"><div class="wrap">
    <div class="ax-top"><div class="ax-pic" id="axPic">${o?artistArt(k,'xl'):artTile('a',name,'','xl',true)}</div>
      <div class="ax-id"><p class="ax-kick">${o?'Artist · in your rotation':'Artist · new to you'}</p><h1>${esc(name)}</h1>
        <p class="ax-meta" id="axMeta"><span class="sk w60"></span></p>
        <div class="ax-chips" id="axChips"></div>
        <p class="chips" style="margin-top:14px"><a class="btn sm sp-b" href="${esc(PLAYERS.spotify[1](name))}" target="_blank" rel="noopener">Spotify ↗</a><a class="btn sm am-b" href="${esc(PLAYERS.apple[1](name))}" target="_blank" rel="noopener">Apple Music ↗</a>${!o?`<button class="sm" id="axLike">${prefs.likes.includes(name)?'✓ Saved to Discover':'Save to Discover'}</button>`:''}</p>
      </div></div>
    <div class="ax-start" id="axStart" hidden></div>
  </div></section>
  <div class="ax-nav" role="navigation" aria-label="On this page">${nav.map(([id,l])=>`<button type="button" data-go="ax-${id}">${l}</button>`).join('')}</div>
  <section class="band ax-sec" id="ax-story"><div class="wrap"><h2>The story</h2><div id="axBio"><p class="sk-p"><span class="sk"></span><span class="sk"></span><span class="sk w60"></span></p></div></div></section>
  <section class="band ax-sec" id="ax-facts"><div class="wrap"><h2>Liner notes <small>fun facts</small></h2><div id="axFacts" class="facts-grid"><div class="fact sk-card"></div><div class="fact sk-card"></div><div class="fact sk-card"></div></div></div></section>
  <section class="band ax-sec" id="ax-hits"><div class="wrap"><div class="ax-h"><h2>Greatest hits</h2><span class="note">Most played worldwide · tap ▶ for a 30-second preview</span></div><div id="axHits" class="card"><p class="note">Loading…</p></div></div></section>
  <section class="band ax-sec" id="ax-under"><div class="wrap"><div class="ax-h"><h2>Underrated</h2><span class="note">Deep cuts that deserve more ears</span></div><div id="axUnder" class="card"><p class="note">Digging through the crates…</p></div></div></section>
  <section class="band ax-sec" id="ax-disc"><div class="wrap"><div class="ax-h"><h2>Discography</h2><span class="note" id="axDiscN"></span></div><div id="axDisc"><p class="note">Loading…</p></div></div></section>
  <section class="band ax-sec" id="ax-cat"><div class="wrap"><div class="ax-h"><h2>Song catalog</h2><span class="note" id="axCatN"></span></div><div id="axCat" class="card"><p class="note">Loading…</p></div></div></section>
  ${you}
  <section class="band ax-sec" id="ax-like"><div class="wrap"><div class="ax-h"><h2>Sounds like</h2><span class="note">Artists fans of ${esc(name)} also play</span></div><div id="axLikeBox"><p class="note">Looking around…</p></div></div></section>`;
  hydrateArt(main);
  $$('[data-go]').forEach(b=>b.onclick=()=>{const el=document.getElementById(b.dataset.go);if(el)window.scrollTo({top:el.getBoundingClientRect().top+scrollY-(($('header')?.offsetHeight||0)+54),behavior:'smooth'})});
  const lk=$('#axLike');if(lk)lk.onclick=()=>{if(prefs.likes.includes(name))prefs.likes=prefs.likes.filter(x=>x!==name);else prefs.likes.push(name);savePrefs();lk.textContent=prefs.likes.includes(name)?'✓ Saved to Discover':'Save to Discover'};
  if(AX.d){paintArtist(k,name,here);return}
  loadArtist(k,name,here);
}

async function loadArtist(k,name,here){
  const still=()=>location.hash===here;
  const d={name,mb:null,dz:null,top:[],albs:[],wd:null,bio:null,lb:[],rel:[],albDetail:new Map()};AX.d=d;
  setTimeout(()=>{d.waited=true;if(still()&&d.dzDone&&!d.base){buildTimeline(d);paintArtist(k,name,here)}},2500);
  const step=async(fn)=>{try{await fn()}catch(e){console.warn('artist',e)}if(still())paintArtist(k,name,here)};
  await Promise.all([
    step(async()=>{try{d.dz=await dzFindArtist(name);if(!d.dz)return;
      const [top,albs,rel]=await Promise.all([dzTopTracks(d.dz.id).catch(()=>[]),dzAlbums(d.dz.id).catch(()=>[]),dzRelated(d.dz.id).catch(()=>[])]);d.top=top;d.albs=albs;d.rel=rel}
      finally{d.dzDone=true;if(d.waited)buildTimeline(d)}}),
    step(async()=>{const knownId=MBMAP.get(k);d.mb=await resolveArtist(k,name);
      if(d.mb&&!knownId&&d.mb.name&&normA(d.mb.name)!==k){MBMAP.delete(k);d.mb=null} // never show another artist's story
      if(!d.mb?.mbid)return;
      const [wd,lb,rg]=await Promise.all([wikiArtist(d.mb.mbid).catch(()=>null),lbArtistRecs(d.mb.mbid).catch(()=>[]),mbReleaseGroups(d.mb.mbid).catch(()=>[])]);d.wd=wd;d.lb=lb;d.rg=rg;
      if(wd?.title)d.bio=await wikiBio(wd.title).catch(()=>null)}),
  ]);
  if(!still())return;
  buildTimeline(d);d.base=true;paintArtist(k,name,here); // facts, bio and similar artists show now; album details fill in after
  // the 4 most-loved studio albums, for deep cuts and album facts (fetched together)
  const studio=d.albs.filter(a=>a.type==='album'&&!NOT_ORIGINAL.test(a.title)).sort((a,b)=>b.fans-a.fans).slice(0,4);
  await Promise.all(studio.map(a=>dzAlbum(a.id).then(x=>d.albDetail.set(a.id,x)).catch(()=>{})));
  d.ready=true;if(still())paintArtist(k,name,here);
}

function paintArtist(k,name,here){
  const d=AX.d;if(!d||location.hash!==here)return;
  const mine=mineMap(k),o=IDX?.art.get(k),wd=d.wd,dz=d.dz;
  /* hero */
  const h1=$('.ax-id h1');if(h1&&dz?.name&&!o&&h1.textContent!==dz.name)h1.textContent=dz.name;
  if(dz?.pic){const pic=$('#axPic');if(pic&&!pic.dataset.set){pic.dataset.set=1;pic.innerHTML=`<span class="art xl round has" style="background-image:url('${esc(dz.pic)}')"></span>`}
    const hero=$('.ax-hero');if(hero&&!hero.style.getPropertyValue('--ax-img'))hero.style.setProperty('--ax-img',`url("${dz.pic}")`)}
  const tl=buildTimeline(d),start=tl.start,end=tl.end;
  const where=wd?.place||d.mb?.country||'',type=wd?.human?'Solo artist':d.mb?.type==='Group'||wd?.members?.length?'Band':d.mb?.type||'';
  const genres=(wd?.genres?.length?wd.genres:d.mb?.tags||[]).slice(0,3);
  const meta=[type,where&&(wd?.human?'from ':'formed in ')+where,start&&(end?`${start}–${end}`:`since ${start}`)].filter(Boolean);
  const mEl=$('#axMeta');if(mEl&&(d.ready||meta.length))mEl.innerHTML=meta.length?esc(meta.join(' · ').replace(/^./,c=>c.toUpperCase())):'';
  const pick=t=>tl.list.length?tl.list.filter(r=>r.type===t):d.albs.filter(a=>a.type===t),albums=pick('album'),eps=pick('ep'),singles=pick('single');
  const chips=[dz?.fans?`<span><b>${fmtK(dz.fans)}</b> fans</span>`:'',albums.length?`<span><b>${albums.length}</b> album${albums.length===1?'':'s'}</span>`:'',start?`<span><b>${Math.max(1,(end||new Date().getFullYear())-start)}</b> yrs of music</span>`:'',...genres.map(g=>`<span class="g">${esc(g)}</span>`)].filter(Boolean);
  const cEl=$('#axChips');if(cEl)cEl.innerHTML=chips.join('');
  const st=$('#axStart');
  if(st&&d.top.length){const first=d.top.find(t=>!mine.has(normT(t.title))),fav=d.albs.filter(a=>a.type==='album'&&!NOT_ORIGINAL.test(a.title)).sort((a,b)=>b.fans-a.fans)[0];
    if(first||fav){st.hidden=false;st.innerHTML=`<b class="ax-start-h">${o?'Haven\'t heard yet':'Start here'}</b>
      ${first?`<div class="ax-start-i">${prevBtn(first.prev,first.title)}<div><small>${o?'Their biggest song you\'ve never played':'Their biggest song'}</small><b>${esc(first.title)}</b></div>${bmBtn(name,first.title,first.albT,'','Artist page')}</div>`:''}
      ${fav?`<div class="ax-start-i">${dzCover(fav.cover,'sm')}<div><small>Most-loved album</small><b>${esc(fav.title)}</b><small>${yearOf(fav.date)||''}</small></div></div>`:''}`}}
  /* story */
  const bio=$('#axBio');
  if(bio&&(d.bio||d.base||d.ready)){
    const facts=[wd?.birthName&&wd.human&&normA(wd.birthName)!==normA(name)?['Born as',wd.birthName]:null,wd?.born&&wd.human?['Born',longD(wd.born)+(wd.place?' · '+wd.place:'')]:null,
      wd?.inception&&!wd.human?['Formed',yearOf(wd.inception)+(wd.place?' · '+wd.place:'')]:null,wd?.ended?['Split',String(yearOf(wd.ended))]:null,
      wd?.members?.length?['Members',wd.members.join(', ')]:null,wd?.instruments?.length?['Plays',wd.instruments.join(', ')]:null,
      wd?.labels?.length?['Labels',wd.labels.join(', ')]:null,genres.length?['Sound',genres.join(', ')]:null].filter(Boolean);
    const auto=`${name} ${type==='Band'?'are a band':type==='Solo artist'?'is a solo artist':'is an artist'}${where?` from ${where}`:''}${start?`, making music since ${start}`:''}.${albums.length?` ${albums.length} album${albums.length===1?'':'s'}, ${eps.length} EP${eps.length===1?'':'s'} and ${singles.length} single${singles.length===1?'':'s'} so far.`:''}${d.top[0]?` Their most-played song is “${d.top[0].title}”.`:''}`;
    bio.innerHTML=`<div class="ax-story"><div class="ax-bio">${d.bio?`<p>${esc(d.bio.text)}</p><p class="note">From <a href="${esc(d.bio.url)}" target="_blank" rel="noopener">Wikipedia ↗</a></p>`:`<p>${esc(auto)}</p>`}</div>
      ${facts.length?`<dl class="ax-dl">${facts.map(([a,b])=>`<div><dt>${esc(a)}</dt><dd>${esc(b)}</dd></div>`).join('')}</dl>`:''}</div>`;
  }
  /* facts */
  const fEl=$('#axFacts');if(fEl&&(d.base||d.ready||(d.dzDone&&d.waited))){const fs=artistFacts(k,name,d,mine);
    fEl.innerHTML=fs.length?fs.map((f,i)=>`<div class="fact" style="--i:${i}"><span class="fact-n">${String(i+1).padStart(2,'0')}</span><b>${f.big}</b><p>${f.text}</p></div>`).join(''):'<p class="note">Not enough data on this artist for fun facts yet.</p>'}
  /* hits */
  const hEl=$('#axHits');
  if(hEl&&(d.top.length||d.ready)){
    const max=d.top[0]?.rank||1;
    const list=d.top.slice(0,AX.hits);
    hEl.innerHTML=list.length?`<ol class="rows hits">${list.map((t,i)=>`<li class="hit">
      <span class="rk">${i+1}</span>${dzCover(t.cover,'sm')}${prevBtn(t.prev,t.title)}
      <div class="nm"><b>${esc(t.title)}${t.exp?' <span class="ex" title="Explicit">E</span>':''}</b><small>${esc(t.albT)}${songYear(d,t)?' · '+songYear(d,t):''} · ${mmss(t.dur)}</small><div class="pop"><i style="width:${Math.max(4,Math.sqrt(t.rank/max)*100)}%"></i></div></div>
      <span class="hit-r">${heardPill(mine,t.title)}<span class="hit-a">${openPair(name,t.title)}${bmBtn(name,t.title,t.albT,'','Greatest hits')}</span></span></li>`).join('')}</ol>
      ${d.top.length>AX.hits?`<p class="hmore"><button class="sm" id="axMoreHits">Show top ${Math.min(50,AX.hits+15)}</button></p>`:''}`:'<p class="note">Couldn\'t find this artist\'s catalog on Deezer.</p>';
    const mh=$('#axMoreHits');if(mh)mh.onclick=()=>{AX.hits=Math.min(50,AX.hits+15);paintArtist(k,name,here)};
  }
  /* underrated */
  const uEl=$('#axUnder');if(uEl&&d.ready){const u=underrated(d,mine);
    uEl.innerHTML=u.length?`<ol class="rows hits">${u.map((t,i)=>`<li class="hit under"><span class="rk gem" aria-hidden="true">◆</span>${dzCover(t.cover,'sm')}${prevBtn(t.prev,t.title)}
      <div class="nm"><b>${esc(t.title)}</b><small class="why">${t.why}</small></div>
      <span class="hit-r">${heardPill(mine,t.title)}<span class="hit-a">${openPair(name,t.title)}${bmBtn(name,t.title,t.albT||'','','Underrated')}</span></span></li>`).join('')}</ol>`:'<p class="note">Not enough data yet to spot the deep cuts for this artist.</p>'}
  /* discography */
  paintDisc(k,name,here,mine);
  /* catalog */
  paintCatalog(k,name,here,mine);
  /* sounds like */
  const sEl=$('#axLikeBox');if(sEl&&(d.base||d.ready||d.dzDone)){
    const seen=new Set([k]),list=[];for(const r of d.rel){const rk=normA(r.name);if(seen.has(rk))continue;seen.add(rk);list.push(r)}
    sEl.innerHTML=list.length?`<div class="like-grid">${list.slice(0,12).map(r=>{const rk=normA(r.name),me=IDX?.art.get(rk);
      return `<a class="like" href="${me?artistHref(rk):artistHrefName(r.name)}">${r.pic?`<span class="art md round has" style="background-image:url('${esc(r.pic)}')"></span>`:artTile('a',r.name,'','md',true)}<b>${esc(r.name)}</b><small>${me?fmtN(me.n)+' plays by you':'<span class="pill new">new to you</span>'}</small></a>`}).join('')}</div>`:'<p class="note">No similar artists found.</p>';
    hydrateArt(sEl)}
}

function underrated(d,mine){
  const out=[],have=new Set(),topT=new Set(d.top.slice(0,15).map(t=>normT(t.title)));
  const dzBy=new Map();for(const t of [...d.top,...[...d.albDetail.values()].flatMap(a=>a.tracks)])if(!dzBy.has(normT(t.title)))dzBy.set(normT(t.title),t);
  // 1) ListenBrainz: songs few people know, but the people who find them keep replaying
  const lb=d.lb.filter(r=>r.users>0);
  if(lb.length>=12){
    const top=lb.reduce((m,r)=>r.users>m.users?r:m,lb[0]),hitRatio=top.plays/top.users;
    const byUsers=[...lb].sort((a,b)=>b.users-a.users),pop=new Set(byUsers.slice(0,10).map(r=>normT(r.name)));
    const minU=Math.max(8,top.users*.004);
    const cand=lb.filter(r=>!pop.has(normT(r.name))&&!topT.has(normT(r.name))&&r.users>=minU).map(r=>({...r,ratio:r.plays/r.users}));
    const med=cand.map(r=>r.ratio).sort((a,b)=>a-b)[Math.floor(cand.length/2)]||1;
    for(const r of cand.filter(r=>r.ratio>=med*1.1).sort((a,b)=>b.ratio-a.ratio)){
      const key=normT(r.name);if(have.has(key))continue;have.add(key);const dzT=dzBy.get(key);
      const share=Math.max(1,Math.round(r.users/top.users*100));
      out.push({title:r.name,albT:r.album||dzT?.albT||'',cover:dzT?.cover||'',prev:dzT?.prev||'',
        why:r.ratio>hitRatio?`Fans replay it ${r.ratio.toFixed(1)}× each, more than “${esc(top.name)}” (${hitRatio.toFixed(1)}×), with ${share}% of the listeners`
          :`Only ${share}% as many listeners as “${esc(top.name)}”, yet the people who find it play it ${r.ratio.toFixed(1)}× each`});
      if(out.length>=6)break;
    }
  }
  // 2) Deezer: strong album tracks that never made their top 50
  const top50=new Set(d.top.map(t=>normT(t.title)));
  const cuts=[];for(const a of d.albDetail.values()){const tr=a.tracks.filter(t=>!isInterlude(t)&&!top50.has(normT(t.title)));
    tr.sort((x,y)=>y.rank-x.rank);if(tr[0])cuts.push({t:tr[0],a,i:a.tracks.indexOf(tr[0])+1,of:a.tracks.length});if(tr[1])cuts.push({t:tr[1],a,i:a.tracks.indexOf(tr[1])+1,of:a.tracks.length,second:true})}
  cuts.sort((x,y)=>(x.second?1:0)-(y.second?1:0)||y.t.rank-x.t.rank);
  for(const c of cuts){if(out.length>=8)break;const key=normT(c.t.title);if(have.has(key))continue;have.add(key);
    out.push({title:c.t.title,albT:c.a.title,cover:c.t.cover||c.a.cover,prev:c.t.prev,
      why:`Track ${c.i} of ${c.of} on <i>${esc(c.a.title)}</i> (${yearOf(d.tl?.first.get(normT(c.a.title))||c.a.date)}), never made their top 50${c.t.dur>=360?` · a ${mmss(c.t.dur)} journey`:''}`})}
  return out;
}

function artistFacts(k,name,d,mine){
  const F=[],wd=d.wd,now=new Date().getFullYear(),add=(big,text)=>F.push({big,text});
  const tl=d.tl||buildTimeline(d),albums=tl.albums,all=tl.list,start=tl.start,end=tl.end;
  if(albums.length){const deb=albums[0],y=yearOf(deb.date),ago=now-y;
    const age=tl.human&&tl.born?y-tl.born:0;
    add(String(y),`Debut album <i>${esc(deb.title)}</i> came out ${ago>1?`${ago} years ago`:ago===1?'last year':'this year'}${age>=12&&age<=70?`, when ${esc(name)} was ${age}`:''}.`)}
  if(albums.length>=3){let gap=null;for(let i=1;i<albums.length;i++){const g=(Date.parse(albums[i].date)-Date.parse(albums[i-1].date))/YEAR;if(!gap||g>gap.g)gap={g,a:albums[i-1],b:albums[i]}}
    if(gap&&gap.g>=2)add(`${Math.round(gap.g)} yrs`,`The longest wait between albums: <i>${esc(gap.a.title)}</i> (${yearOf(gap.a.date)}) to <i>${esc(gap.b.title)}</i> (${yearOf(gap.b.date)}).`)}
  if(all.length>=5){const by=new Map();for(const r of all){const y=yearOf(r.date);by.set(y,(by.get(y)||0)+1)}const [y,n]=[...by].sort((a,b)=>b[1]-a[1]||b[0]-a[0])[0];
    if(n>=3)add(String(y),`Their busiest year: ${n} releases (albums, EPs and singles).`)}
  const hit=d.top[0];
  if(hit){const y=songYear(d,hit),latest=albums.at(-1);
    if(y&&latest&&normT(hit.albT)===normT(latest.title)&&now-y<=3)add('Fresh',`Their most-played song, “${esc(hit.title)}”, is from their latest album. Still peaking.`);
    else if(y&&now-y>=8)add(`${now-y} yrs`,`Their most-played song, “${esc(hit.title)}”, is ${now-y} years old and still their biggest.`);
    else if(y)add(String(y),`“${esc(hit.title)}” (${y}) is their most-played song right now.`)}
  if(d.top.length>=10){const c=new Map();for(const t of d.top.slice(0,10))c.set(t.albT,(c.get(t.albT)||0)+1);const [al,n]=[...c].sort((a,b)=>b[1]-a[1])[0];
    if(n>=4)add(`${n} of 10`,`of their top 10 songs come from <i>${esc(al)}</i>.`);
    else{const decs=new Set(d.top.slice(0,10).map(t=>Math.floor(songYear(d,t)/10)).filter(Boolean));if(decs.size>=3)add(`${decs.size} decades`,`Their top 10 spans ${decs.size} different decades.`)}}
  const tracks=[...d.top,...[...d.albDetail.values()].flatMap(a=>a.tracks)].filter(t=>t.dur);
  if(tracks.length>=10){const long=tracks.reduce((m,t)=>t.dur>m.dur?t:m),short=tracks.filter(t=>!isInterlude(t)).reduce((m,t)=>t.dur<m.dur?t:m,tracks[0]);
    if(long.dur>=360)add(mmss(long.dur),`Their epic: “${esc(long.title)}”. Shortest full song: “${esc(short.title)}” at ${mmss(short.dur)}.`);
    const avg=tracks.reduce((s,t)=>s+t.dur,0)/tracks.length;if(long.dur<360)add(mmss(avg),`The average song length. ${avg<200?'They get in and get out.':avg>300?'They like to take their time.':'Right in the pop-song sweet spot.'}`)}
  if(d.top.length>=20){const ex=d.top.slice(0,25).filter(t=>t.exp).length;if(ex===0)add('Clean','Not one of their top 25 songs is marked explicit.');else if(ex>=15)add(`${ex}/25`,'of their top songs carry an explicit tag.')}
  if(d.dz?.fans>=1000)add(fmtK(d.dz.fans),`fans follow ${esc(name)} on Deezer alone.`);
  if(wd?.awards>=3)add(String(wd.awards),`awards on record${wd.noms?`, plus ${wd.noms} more nominations`:''}.`);
  if(!tl.human&&wd?.members?.length>=2)add(`${wd.members.length}`,`members over the years, including ${esc(wd.members.slice(0,4).join(', '))}${wd.members.length>4?' and more':''}.`);
  if(wd?.labels?.length>=2)add(`${wd.labels.length} labels`,`have released their music, including ${esc(wd.labels.slice(0,2).join(' and '))}.`);
  if(start&&!end&&tl.latest>=now-2&&now-start>=10)add(`${now-start} yrs`,`of releasing music, and still going: their latest came out in ${tl.latest}.`);
  else if(start&&end&&end>start)add(`${end-start} yrs`,`of music, from ${start} to ${end}.`);
  else if(tl.latest&&tl.latest<=now-5&&!end)add(String(tl.latest),`was their last new release. ${now-tl.latest} years and counting.`);
  // you
  const o=IDX?.art.get(k);
  if(o){
    const firstP=P.find(p=>p.ak===k);
    if(firstP)add(fmtD(o.first),`You found them with “${esc(firstP.k)}”.`);
    const catalog=new Set(tracks.map(t=>normT(t.title)));let heard=0;for(const t of catalog)if(mine.has(t))heard++;
    if(catalog.size>=10&&heard)add(`${Math.round(heard/catalog.size*100)}%`,`of the songs we've seen from them, you've played (${heard} of ${catalog.size}).`);
    const fav=[...mine.values()].sort((a,b)=>b.n-a.n)[0];
    if(fav&&d.top.length>=20){const pos=d.top.findIndex(t=>normT(t.title)===normT(fav.p.k));
      if(pos<0)add('Deep cut',`Your favourite, “${esc(fav.p.k)}”, isn't even in their top 50. You have taste.`);
      else if(pos===0)add('#1',`Your favourite, “${esc(fav.p.k)}”, is everyone's favourite too.`);
      else add(`#${pos+1}`,`Your favourite, “${esc(fav.p.k)}”, is their #${pos+1} song worldwide.`)}
    const runtime=[...d.albDetail.values()].reduce((s,a)=>s+a.dur,0);
    if(runtime>1800&&o.ms>runtime*1000*2)add(`${Math.floor(o.ms/(runtime*1000))}×`,`You've listened long enough to play their ${d.albDetail.size} biggest albums back to back ${Math.floor(o.ms/(runtime*1000))} times.`);
  }else if(d.top[0])add('New','None of their songs are in your history yet. Tap ▶ on a hit below.');
  return F.slice(0,12);
}

function paintDisc(k,name,here,mine){
  const d=AX.d,el=$('#axDisc');if(!el||!d)return;
  if(!d.albs.length){if(d.ready)el.innerHTML='<p class="note">No releases found.</p>';return}
  const cnt={album:0,ep:0,single:0,compile:0};for(const a of d.albs)cnt[a.type]=(cnt[a.type]||0)+1;
  const n=$('#axDiscN');if(n)n.textContent=[cnt.album&&cnt.album+(cnt.album===1?' album':' albums'),cnt.ep&&cnt.ep+(cnt.ep===1?' EP':' EPs'),cnt.single&&cnt.single+(cnt.single===1?' single':' singles')].filter(Boolean).join(' · ');
  if(!cnt[AX.disc]&&AX.disc!=='all')AX.disc=cnt.album?'album':cnt.ep?'ep':'single';
  const list=d.albs.filter(a=>AX.disc==='all'||a.type===AX.disc).sort((a,b)=>b.date.localeCompare(a.date));
  const studio=d.albs.filter(a=>a.type==='album').sort((a,b)=>a.date.localeCompare(b.date));
  const loved=[...d.albs].sort((a,b)=>b.fans-a.fans)[0]?.id,debut=studio[0]?.id,latest=[...d.albs].sort((a,b)=>b.date.localeCompare(a.date))[0]?.id;
  let favA=null;if(IDX?.art.has(k)){const a=agg({ak:k});const top=topN(a.B,'n',1)[0];if(top)favA=normT(top.p.b)}
  el.innerHTML=`<div class="chips scroll" style="margin-bottom:14px">${[['album','Albums'],['ep','EPs'],['single','Singles'],['compile','Compilations'],['all','All']].filter(([t])=>t==='all'||cnt[t]).map(([t,l])=>`<button class="sm ${AX.disc===t?'on':''}" data-disc="${t}">${l} <small>${t==='all'?d.albs.length:cnt[t]}</small></button>`).join('')}</div>
    <div class="disc-grid">${list.map(a=>{const badges=[a.id===loved?'Most loved':'',a.id===debut?'Debut':'',a.id===latest?'Latest':'',favA&&normT(a.title)===favA?'Your favourite':''].filter(Boolean);
      return `<button type="button" class="disc ${AX.open===a.id?'open':''}" data-alb="${a.id}">${dzCover(a.big||a.cover,'fill')}${badges.length?`<span class="badges">${badges.map(b=>`<i>${b}</i>`).join('')}</span>`:''}<b>${esc(a.title)}</b><small>${yearOf(a.date)||''} · ${TYPE_N[a.type]||a.type}</small></button>`}).join('')}</div>
    <div id="axAlbum"></div>`;
  $$('[data-disc]').forEach(b=>b.onclick=()=>{AX.disc=b.dataset.disc;AX.open=null;paintDisc(k,name,here,mine)});
  $$('[data-alb]').forEach(b=>b.onclick=()=>{const id=+b.dataset.alb;AX.open=AX.open===id?null:id;$$('.disc').forEach(x=>x.classList.toggle('open',+x.dataset.alb===AX.open));openAlbum(k,name,here,mine)});
  if(AX.open)openAlbum(k,name,here,mine);
}
async function openAlbum(k,name,here,mine){
  const box=$('#axAlbum'),d=AX.d,id=AX.open;if(!box)return;
  if(!id){box.innerHTML='';return}
  box.innerHTML='<div class="card alb-panel"><p class="note">Opening the record…</p></div>';
  const btn=document.querySelector(`.disc[data-alb="${id}"]`);
  if(btn&&innerWidth<760)btn.after(box);else{const g=$('.disc-grid');if(g)g.after(box)}
  let a=d.albDetail.get(id);
  if(!a){try{a=await dzAlbum(id);d.albDetail.set(id,a)}catch(e){box.innerHTML='<div class="card alb-panel"><p class="note">Couldn\'t load this release.</p></div>';return}}
  if(AX.open!==id||location.hash!==here)return;
  const tr=a.tracks,max=Math.max(1,...tr.map(t=>t.rank));
  const real=tr.filter(t=>!isInterlude(t)),fav=[...real].sort((x,y)=>y.rank-x.rank)[0],gem=real.length>=5?[...real].sort((x,y)=>x.rank-y.rank)[0]:null;
  const tl=d.tl||buildTimeline(d),orig=tl.first.get(normT(a.title)),rdate=orig&&(!a.date||orig<a.date)?orig:a.date; // original release, not a reissue
  const studio=tl.albums,pos=a.type==='album'&&!NOT_ORIGINAL.test(a.title)?studio.findIndex(x=>normT(x.title)===normT(a.title)):-1;
  const exact=rdate&&rdate.slice(5)!=='01-01'; // a year-only date isn't given a weekday
  const heard=tr.filter(t=>mine.has(normT(t.title))).length,plays=tr.reduce((s,t)=>s+(mine.get(normT(t.title))?.n||0),0);
  const long=tr.reduce((m,t)=>t.dur>m.dur?t:m,tr[0]||{dur:0});
  const facts=[
    rdate?`Released ${esc(exact?new Date(rdate+'T12:00').toLocaleDateString(undefined,{weekday:'long',month:'long',day:'numeric',year:'numeric'}):String(yearOf(rdate)))}${orig&&a.date&&yearOf(a.date)>yearOf(orig)?` (this edition ${yearOf(a.date)})`:''}`:'',
    pos>=0?`Their ${ord(pos+1)} studio album${pos>0&&studio[0]?.date&&yearOf(rdate)>yearOf(studio[0].date)?`, ${yearOf(rdate)-yearOf(studio[0].date)} years after the debut`:''}`:'',
    a.label?`On ${esc(a.label)}`:'',
    tr.length?`${tr.length} track${tr.length===1?'':'s'} · ${Math.round(a.dur/60)} min${tr.length>=4?` · longest is “${esc(long.title)}” (${mmss(long.dur)})`:''}`:'',
    fav&&tr.length>2?`Fan favourite: <b>“${esc(fav.title)}”</b>`:'',
    gem&&gem!==fav?`Hidden gem: <b>“${esc(gem.title)}”</b>, the least-played song here`:'',
    a.fans?`${fmtK(a.fans)} fans on Deezer`:'',
    IDX?.art.has(k)?(heard?`You've played ${heard} of ${tr.length} songs here, ${fmtN(plays)} times in all`:'You haven\'t played anything from this one yet'):'',
    a.genres?.length?esc(a.genres.join(' · ')):''
  ].filter(Boolean);
  box.innerHTML=`<div class="card alb-panel"><div class="alb-head">${dzCover(a.cover,'lg')}<div><p class="ax-kick">${TYPE_N[a.type]||'Release'}</p><h3>${esc(a.title)}</h3></div></div>
      <p class="chips" style="margin:12px 0 0"><a class="btn sm sp-b" href="${esc(PLAYERS.spotify[1](name+' '+a.title))}" target="_blank" rel="noopener">Spotify ↗</a><a class="btn sm am-b" href="${esc(PLAYERS.apple[1](name+' '+a.title))}" target="_blank" rel="noopener">Apple Music ↗</a><button class="sm ghost" id="axClose">Close</button></p>
    <ul class="alb-facts">${facts.map(f=>`<li>${f}</li>`).join('')}</ul>
    <ol class="rows hits">${tr.map((t,i)=>`<li class="hit"><span class="rk">${i+1}</span>${prevBtn(t.prev,t.title)}<div class="nm"><b>${esc(t.title)}${t===fav&&tr.length>2?' <span class="pill hot">fan fave</span>':t===gem&&gem!==fav?' <span class="pill gemp">gem</span>':''}</b><small>${mmss(t.dur)}</small><div class="pop"><i style="width:${Math.max(3,Math.sqrt(t.rank/max)*100)}%"></i></div></div>
      <span class="hit-r">${mine.has(normT(t.title))?`<span class="pill you">you · ${fmtN(mine.get(normT(t.title)).n)}×</span>`:''}<span class="hit-a">${bmBtn(name,t.title,a.title,'',a.title)}</span></span></li>`).join('')}</ol></div>`;
  $('#axClose').onclick=()=>{AX.open=null;$$('.disc').forEach(x=>x.classList.remove('open'));box.innerHTML=''};
  if(innerWidth<760)box.scrollIntoView({behavior:'smooth',block:'nearest'});
}

function paintCatalog(k,name,here,mine){
  const d=AX.d,el=$('#axCat');if(!el||!d)return;
  const rel=d.albs.filter(a=>a.type!=='compile');
  if(!rel.length){if(d.ready)el.innerHTML='<p class="note">No catalog found.</p>';return}
  if(!AX.cat){
    el.innerHTML=`<p>Every song from all ${rel.length} of their releases in one list, with what you've heard ticked off. Sort it, search it, or find what you haven't heard yet.</p><p class="chips"><button class="on" id="axCatGo">Load the full catalog</button></p>`;
    $('#axCatGo').onclick=()=>loadCatalog(k,name,here,mine);return;
  }
  if(AX.cat.loading){el.innerHTML=`<p class="note">Loading release ${AX.cat.done} of ${rel.length}…</p><div class="hsplit"><i style="width:${AX.cat.done/rel.length*100}%;background:var(--acc)"></i></div>`;return}
  const all=AX.cat.songs,heardN=all.filter(s=>mine.has(normT(s.title))).length;
  const n=$('#axCatN');if(n)n.textContent=`${fmtN(all.length)} songs`;
  const q=AX.cq.trim().toLowerCase();
  let list=all.filter(s=>(AX.cfilter==='all'||(AX.cfilter==='new')!==mine.has(normT(s.title)))&&(!q||(s.title+' '+s.albT).toLowerCase().includes(q)));
  const S={pop:(a,b)=>b.rank-a.rank,new:(a,b)=>b.date.localeCompare(a.date),old:(a,b)=>a.date.localeCompare(b.date),long:(a,b)=>b.dur-a.dur,short:(a,b)=>a.dur-b.dur,az:(a,b)=>a.title.localeCompare(b.title)};
  list.sort(S[AX.csort]);
  const max=Math.max(1,...all.map(s=>s.rank));
  el.innerHTML=`<div class="cat-top"><div><b class="cat-big">${heardN}<small>/${all.length}</small></b><span class="note">songs you've heard</span></div><div class="hsplit" style="flex:1"><i style="width:${heardN/all.length*100}%;background:linear-gradient(90deg,var(--sp),var(--am))"></i></div></div>
    <div class="chips scroll">${[['all','All'],['new','Not heard yet'],['heard','Heard']].map(([f,l])=>`<button class="sm ${AX.cfilter===f?'on':''}" data-cf="${f}">${l}</button>`).join('')}</div>
    <div class="xctl hctl" style="margin:10px 0"><label class="f"><b>Sort</b><select id="axSort">${[['pop','Most popular'],['new','Newest'],['old','Oldest'],['long','Longest'],['short','Shortest'],['az','A–Z']].map(([v,l])=>`<option value="${v}" ${AX.csort===v?'selected':''}>${l}</option>`).join('')}</select></label>
      <label class="f xq"><b>Search</b><input id="axCq" type="search" value="${esc(AX.cq)}" placeholder="Song or album"></label></div>
    ${list.length?`<ol class="rows hits cat">${list.slice(0,AX.climit).map(s=>`<li class="hit">${prevBtn(s.prev,s.title)}<div class="nm"><b>${esc(s.title)}</b><small>${esc(s.albT)} · ${yearOf(s.date)||'?'} · ${mmss(s.dur)}</small><div class="pop"><i style="width:${Math.max(2,Math.sqrt(s.rank/max)*100)}%"></i></div></div>
      <span class="hit-r">${mine.has(normT(s.title))?'<span class="pill you">✓ heard</span>':''}<span class="hit-a">${openPair(name,s.title)}${bmBtn(name,s.title,s.albT,'','Catalog')}</span></span></li>`).join('')}</ol>
      ${list.length>AX.climit?`<p class="hmore"><button class="sm" id="axCatMore">Show more (${fmtN(list.length-AX.climit)} left)</button></p>`:''}`:'<p class="note">Nothing matches.</p>'}`;
  $$('[data-cf]').forEach(b=>b.onclick=()=>{AX.cfilter=b.dataset.cf;AX.climit=80;paintCatalog(k,name,here,mine)});
  $('#axSort').onchange=e=>{AX.csort=e.target.value;paintCatalog(k,name,here,mine)};
  const qi=$('#axCq');let qt;qi.oninput=()=>{clearTimeout(qt);qt=setTimeout(()=>{AX.cq=qi.value;AX.climit=80;const pos=qi.selectionStart;paintCatalog(k,name,here,mine);const n2=$('#axCq');n2.focus();try{n2.setSelectionRange(pos,pos)}catch(e){}},220)};
  const m=$('#axCatMore');if(m)m.onclick=()=>{AX.climit+=120;paintCatalog(k,name,here,mine)};
}
async function loadCatalog(k,name,here,mine){
  const d=AX.d,rel=d.albs.filter(a=>a.type!=='compile').sort((a,b)=>a.date.localeCompare(b.date));
  AX.cat={loading:true,done:0,songs:[]};paintCatalog(k,name,here,mine);
  const by=new Map();
  for(const a of rel){
    let x=d.albDetail.get(a.id);if(!x){try{x=await dzAlbum(a.id);d.albDetail.set(a.id,x)}catch(e){x=null}}
    if(location.hash!==here||!AX.cat)return;
    for(const t of x?.tracks||[]){const key=normT(t.title),cur=by.get(key);
      if(!cur)by.set(key,{...t,date:a.date,albT:a.title,cover:t.cover||a.cover});else if(t.rank>cur.rank)cur.rank=t.rank} // keep the original release, best popularity
    AX.cat.done++;if(AX.cat.done%3===0||AX.cat.done===rel.length)paintCatalog(k,name,here,mine);
  }
  AX.cat={loading:false,songs:[...by.values()]};paintCatalog(k,name,here,mine);
}
