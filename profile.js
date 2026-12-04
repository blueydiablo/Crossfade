'use strict';
/* Profiles: your own (#me) and friends' (#f/username).
   Photo + bio, top artists/songs/albums by period, recent plays, and a compatibility breakdown. */

/* ---------- richer summary (what friends can see) ---------- */
const PERIODS=[['w','Week',7],['m1','Month',30],['m3','3 mo',91],['m6','6 mo',182],['m12','12 mo',365],['all','All time',0]];
function packTops(a,na=25,nt=25,nb=15){
  return {h:+(a.ms/36e5).toFixed(1),n:a.n,
    A:topN(a.A,'ms',na,true).map(o=>[aName(o.k),Math.round(o.ms/6e4),o.n]),
    T:topN(a.T,'ms',nt,true).map(o=>[o.p.k,aName(o.p.ak),o.n,o.p.b||'',Math.round(o.ms/6e4)]),
    B:topN(a.B,'ms',nb,true).filter(o=>o.p.b).map(o=>[o.p.b,aName(o.p.ak),Math.round(o.ms/6e4),o.n])};
}
function summaryExtras(){
  const now=Date.now(),p={},y={};
  for(const [k,,d] of PERIODS)p[k]=d?packTops(agg({from:now-d*DAY})):packTops(agg(),50,40,25);
  for(const yr of IDX.years)y[yr]=packTops(agg({from:new Date(yr,0,1).getTime(),to:new Date(yr+1,0,1).getTime()}),15,15,10);
  // when you listen (share of the last year, by hour), which platform, how loyal to favourites, genres
  const clock=Array(24).fill(0),plat={S:0,A:0},art=new Map();let tot=0;
  for(let i=P.length-1;i>=0&&P[i].t>now-365*DAY;i--){const q=P[i],ms=msOf(q);clock[new Date(q.t).getHours()]+=ms;tot+=ms;if(q.s==='S'||q.s==='A')plat[q.s]+=ms;art.set(q.ak,(art.get(q.ak)||0)+ms)}
  const top10=[...art.values()].sort((a,b)=>b-a).slice(0,10).reduce((s,v)=>s+v,0);
  const g=new Map();for(const [name,mins] of p.all.A){const ge=GENRE.get(normA(name));if(ge)g.set(ge,(g.get(ge)||0)+mins)}
  const gt=[...g.values()].reduce((s,v)=>s+v,0)||1;
  return {p,y,clock:clock.map(v=>tot?Math.round(v/tot*1000)/10:0),plat:{S:+(plat.S/36e5).toFixed(1),A:+(plat.A/36e5).toFixed(1)},
    adv:tot?+(top10/tot).toFixed(2):null,genres:Object.fromEntries([...g].sort((a,b)=>b[1]-a[1]).slice(0,10).map(([k,v])=>[k,+(v/gt).toFixed(3)]))};
}

/* ---------- compatibility, explained ---------- */
const artistsOf=(s,per)=>s?.p?.[per]?.A||(per==='all'?s?.all?.artists:per==='m3'||per==='m1'?(s?.month?.artists||s?.year?.artists):per==='m12'?s?.year?.artists:null)||[];
const tracksOf=(s,per)=>s?.p?.[per]?.T||(per==='all'?s?.all?.tracks:null)||[];
function cosArtists(a,b){const A=new Map(a.map(([n,m])=>[normA(n),Math.sqrt(m||1)])),B=new Map(b.map(([n,m])=>[normA(n),Math.sqrt(m||1)]));
  let d=0,na=0,nb=0;for(const [k,v] of A){na+=v*v;if(B.has(k))d+=v*B.get(k)}for(const v of B.values())nb+=v*v;return na&&nb?d/Math.sqrt(na*nb):0}
const hourLabel=h=>{const d=new Date();d.setHours(h,0,0,0);return d.toLocaleTimeString(undefined,{hour:'numeric'})};
const peakHour=c=>c&&c.some(v=>v>0)?c.indexOf(Math.max(...c)):null;
function compat(me,them,name){
  const F=[];const first=(name||'They').split(' ')[0];
  // 1. all-time artists
  const aA=artistsOf(me,'all'),aB=artistsOf(them,'all'),cAll=cosArtists(aA,aB);
  const sharedAll=aA.filter(([n])=>aB.some(([m])=>normA(m)===normA(n)));
  F.push({k:'artists',w:.32,v:Math.round(100*Math.pow(cAll,.6)),label:'Favourite artists',why:sharedAll.length?`${sharedAll.length} artists in both of your all-time tops`:'Very different all-time favourites'});
  // 2. lately
  const rA=artistsOf(me,'m3'),rB=artistsOf(them,'m3');
  if(rA.length&&rB.length){const c=cosArtists(rA,rB),sh=rA.filter(([n])=>rB.some(([m])=>normA(m)===normA(n)));
    F.push({k:'lately',w:.2,v:Math.round(100*Math.pow(c,.6)),label:'Lately',why:sh.length?`Both into ${sh.slice(0,2).map(x=>x[0]).join(' and ')} right now`:'Listening to different things right now'})}
  // 3. genres
  const gA=me?.genres||{},gB=them?.genres||{},gk=Object.keys(gA).filter(k=>gB[k]);
  if(Object.keys(gA).length&&Object.keys(gB).length){const ov=gk.reduce((s,k)=>s+Math.min(gA[k],gB[k]),0);
    F.push({k:'genres',w:.14,v:Math.round(100*Math.min(1,ov*1.15)),label:'Genres',why:gk.length?`You both lean ${gk.sort((a,b)=>Math.min(gB[b],gA[b])-Math.min(gB[a],gA[a])).slice(0,3).join(', ')}`:'Different genre worlds'})}
  else if(me?.vibe?.genres?.length&&them?.vibe?.genres?.length){const sa=new Set(me.vibe.genres),sh=them.vibe.genres.filter(g=>sa.has(g));
    F.push({k:'genres',w:.14,v:Math.round(100*sh.length/Math.max(1,Math.min(me.vibe.genres.length,them.vibe.genres.length))),label:'Genres',why:sh.length?`You both lean ${sh.slice(0,3).join(', ')}`:'Different genre worlds'})}
  // 4. songs
  const tk=t=>normA(t[1])+'|'+normT(t[0]),tA=new Set(tracksOf(me,'all').map(tk)),tB=tracksOf(them,'all'),shT=tB.filter(t=>tA.has(tk(t)));
  if(tA.size&&tB.length)F.push({k:'songs',w:.12,v:Math.round(100*Math.min(1,shT.length/Math.max(4,Math.min(tA.size,tB.length)*.4))),label:'Shared songs',why:shT.length?`${shT.length} song${shT.length>1?'s':''} you both have on repeat${shT[0]?`, like “${shT[0][0]}”`:''}`:'No songs in common yet'});
  // 5. when you listen
  if(me?.clock&&them?.clock){const a=me.clock,b=them.clock;let d=0,na=0,nb=0;for(let i=0;i<24;i++){d+=a[i]*b[i];na+=a[i]*a[i];nb+=b[i]*b[i]}
    const c=na&&nb?d/Math.sqrt(na*nb):0,pa=peakHour(a),pb=peakHour(b);
    F.push({k:'clock',w:.12,v:Math.round(100*c),label:'Listening hours',why:pa===null||pb===null?'':Math.abs(pa-pb)<=1||Math.abs(pa-pb)>=23?`You both peak around ${hourLabel(pa)}`:`You peak around ${hourLabel(pa)}, ${first} around ${hourLabel(pb)}`})}
  // 6. adventurous vs loyal
  if(me?.adv!=null&&them?.adv!=null){const d=Math.abs(me.adv-them.adv);
    F.push({k:'adv',w:.1,v:Math.max(0,Math.round(100-d*200)),label:'Explorer vs loyal',why:d<.08?(me.adv>.5?'You both stay loyal to your favourites':'You both love exploring new artists'):me.adv>them.adv?`${first} explores more widely than you`:`You explore more widely than ${first}`})}
  const wsum=F.reduce((s,f)=>s+f.w,0)||1,score=Math.round(F.reduce((s,f)=>s+f.v*f.w,0)/wsum);
  // fun facts
  const facts=[];
  if(sharedAll[0]){const k=normA(sharedAll[0][0]),ra=aA.findIndex(([n])=>normA(n)===k)+1,rb=aB.findIndex(([n])=>normA(n)===k)+1;facts.push(`Your biggest shared obsession: <b>${esc(sharedAll[0][0])}</b> (#${ra} for you, #${rb} for ${esc(first)})`)}
  if(aB[0]){const k=normA(aB[0][0]),r=aA.findIndex(([n])=>normA(n)===k)+1;facts.push(r?`${esc(first)}'s #1, <b>${esc(aB[0][0])}</b>, is your #${r}`:`${esc(first)}'s #1, <b>${esc(aB[0][0])}</b>, isn't in your top artists… yet`)}
  if(me?.y&&them?.y){for(const yr of Object.keys(me.y).filter(y=>them.y[y]).sort()){const a5=(me.y[yr].A||[]).slice(0,5),b5=new Set((them.y[yr].A||[]).slice(0,5).map(x=>normA(x[0])));const hit=a5.find(x=>b5.has(normA(x[0])));if(hit){facts.push(`In ${yr} you both had <b>${esc(hit[0])}</b> in your top 5`);break}}}
  if(me?.plat&&them?.plat){const team=s=>s.plat.S+s.plat.A<1?null:s.plat.S>=s.plat.A?'Spotify':'Apple Music',a=team(me),b=team(them);if(a&&b)facts.push(a===b?`Same team: you're both mostly on ${a}`:`You're Team ${a}, ${esc(first)} is Team ${b}`)}
  if(me?.thisYear&&them?.thisYear){const r=them.thisYear/me.thisYear;if(r>1.25||r<.8)facts.push(r>1?`${esc(first)} has listened ${r.toFixed(1)}× more than you this year`:`You've listened ${(1/r).toFixed(1)}× more than ${esc(first)} this year`)}
  return {score,factors:F,facts};
}

/* ---------- avatar + small pieces ---------- */
function avatarOf(profile,summary,size='md'){
  const name=profile?.display_name||profile?.username||'?';
  if(profile?.avatar_url)return `<img class="art ${size} round avatar" src="${esc(profile.avatar_url)}" alt="" loading="lazy">`;
  return friendAvatar(summary,name,size);
}
// Any photo, cropped how you like: drag to move, pinch / scroll / slider to zoom, rotate. Saved as a 512px square.
async function decodeImage(file){
  try{return await createImageBitmap(file,{imageOrientation:'from-image'})}catch(e){}
  const url=URL.createObjectURL(file);
  try{const img=new Image();img.src=url;await img.decode();return img}
  catch(e){throw new Error('That photo format can\'t be opened here. Try a JPG or PNG (on iPhone, a screenshot of the photo works).')}
  finally{setTimeout(()=>URL.revokeObjectURL(url),5000)}
}
function cropPhoto(file){
  return new Promise(async(resolve,reject)=>{
    let src;try{src=await decodeImage(file)}catch(e){reject(e);return}
    const W0=src.width,H0=src.height;
    const wrap=document.createElement('div');wrap.className='crop-modal';wrap.setAttribute('role','dialog');wrap.setAttribute('aria-modal','true');wrap.setAttribute('aria-label','Crop your photo');
    wrap.innerHTML=`<div class="crop-box"><h3>Crop your photo</h3><p class="note">Drag to move. Pinch, scroll or use the slider to zoom.</p>
      <div class="crop-stage"><canvas></canvas><div class="crop-ring" aria-hidden="true"></div></div>
      <label class="crop-zoom"><span aria-hidden="true">−</span><input type="range" min="1" max="5" step="0.01" value="1" aria-label="Zoom"><span aria-hidden="true">+</span></label>
      <div class="chips crop-acts"><button type="button" class="sm" data-c="rot">Rotate ⟳</button><button type="button" class="sm" data-c="reset">Reset</button><span style="flex:1"></span><button type="button" class="sm ghost" data-c="cancel">Cancel</button><button type="button" class="on" data-c="ok">Use photo</button></div></div>`;
    document.body.appendChild(wrap);document.documentElement.classList.add('modal-open');
    const cv=wrap.querySelector('canvas'),stage=wrap.querySelector('.crop-stage'),zr=wrap.querySelector('input[type=range]'),ctx=cv.getContext('2d');
    let S=0,dpr=Math.min(2,devicePixelRatio||1),rot=0,zoom=1,cx=0,cy=0; // cx,cy: image-space point at the centre
    const dims=()=>rot%2?[H0,W0]:[W0,H0];
    const base=()=>{const [w,h]=dims();return S/Math.min(w,h)}; // scale that just covers the square
    const clamp=()=>{const [w,h]=dims(),sc=base()*zoom,hw=S/2/sc,hh=S/2/sc;cx=Math.min(w-hw,Math.max(hw,cx));cy=Math.min(h-hh,Math.max(hh,cy))};
    const reset=()=>{const [w,h]=dims();zoom=1;zr.value=1;cx=w/2;cy=h/2};
    function draw(target=ctx,size=S*dpr){
      const [w,h]=dims(),sc=base()*zoom*(size/S);
      target.save();target.fillStyle='#111';target.fillRect(0,0,size,size);
      target.translate(size/2,size/2);target.scale(sc,sc);target.translate(-cx,-cy);
      // draw the source rotated into the w×h frame
      target.translate(w/2,h/2);target.rotate(rot*Math.PI/2);target.drawImage(src,-W0/2,-H0/2);target.restore();
    }
    const size=()=>{S=stage.clientWidth;cv.width=cv.height=Math.round(S*dpr);cv.style.width=cv.style.height=S+'px';clamp();draw()};
    reset();size();addEventListener('resize',size);
    const setZoom=(z,fx,fy)=>{ // keep the point under the finger still
      z=Math.min(5,Math.max(1,z));const sc0=base()*zoom,sc1=base()*z;
      if(fx!=null){const px=cx+(fx-S/2)/sc0,py=cy+(fy-S/2)/sc0;cx=px-(fx-S/2)/sc1;cy=py-(fy-S/2)/sc1}
      zoom=z;zr.value=z;clamp();draw()};
    zr.oninput=()=>setZoom(+zr.value);
    const pts=new Map();let pinch0=null;
    const local=e=>{const r=stage.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top]};
    stage.addEventListener('pointerdown',e=>{stage.setPointerCapture(e.pointerId);pts.set(e.pointerId,local(e));if(pts.size===2){const [a,b]=[...pts.values()];pinch0={d:Math.hypot(a[0]-b[0],a[1]-b[1]),z:zoom}}});
    stage.addEventListener('pointermove',e=>{if(!pts.has(e.pointerId))return;const prev=pts.get(e.pointerId),cur=local(e);pts.set(e.pointerId,cur);
      if(pts.size===1){const sc=base()*zoom;cx-=(cur[0]-prev[0])/sc;cy-=(cur[1]-prev[1])/sc;clamp();draw()}
      else if(pts.size===2&&pinch0){const [a,b]=[...pts.values()];setZoom(pinch0.z*Math.hypot(a[0]-b[0],a[1]-b[1])/pinch0.d,(a[0]+b[0])/2,(a[1]+b[1])/2)}});
    const up=e=>{pts.delete(e.pointerId);if(pts.size<2)pinch0=null};
    stage.addEventListener('pointerup',up);stage.addEventListener('pointercancel',up);
    stage.addEventListener('wheel',e=>{e.preventDefault();const [x,y]=local(e);setZoom(zoom*Math.exp(-e.deltaY*.0015),x,y)},{passive:false});
    const close=v=>{removeEventListener('resize',size);wrap.remove();document.documentElement.classList.remove('modal-open');resolve(v)};
    wrap.addEventListener('keydown',e=>{if(e.key==='Escape')close(null)});
    wrap.querySelector('[data-c=rot]').onclick=()=>{rot=(rot+1)%4;reset();draw()};
    wrap.querySelector('[data-c=reset]').onclick=()=>{reset();draw()};
    wrap.querySelector('[data-c=cancel]').onclick=()=>close(null);
    wrap.onclick=e=>{if(e.target===wrap)close(null)};
    wrap.querySelector('[data-c=ok]').onclick=()=>{const out=document.createElement('canvas');out.width=out.height=512;draw(out.getContext('2d'),512);
      out.toBlob(b=>close(b),'image/jpeg',.88)};
    wrap.querySelector('[data-c=ok]').focus();
  });
}
async function uploadAvatar(blob){
  if(!(blob instanceof Blob))throw new Error('No photo');
  const path=`${USER.id}/avatar-${Date.now()}.jpg`; // a new file each time: no overwrite needed, and no stale cached photo
  const {error}=await SB.storage.from('avatars').upload(path,blob,{contentType:'image/jpeg',cacheControl:'31536000'});
  if(error)throw new Error(/row-level security|policy/i.test(error.message||'')?'Photo storage needs the database fix (supabase-avatar-fix.sql) run in Supabase.':error.message);
  const old=PROFILE?.avatar_url||'';
  const url=SB.storage.from('avatars').getPublicUrl(path).data.publicUrl;
  const res=await saveProfileExtras({avatar_url:url});
  const m=old.match(/\/avatars\/(.+?)(\?|$)/);if(m&&m[1]!==path)SB.storage.from('avatars').remove([decodeURIComponent(m[1])]).catch(()=>{}); // tidy up the previous photo
  return res;
}
async function saveProfileExtras(fields){
  const {data,error}=await SB.from('profiles').update(fields).eq('id',USER.id).select().single();
  if(error)throw new Error(/column|schema cache/i.test(error.message)?'Profile features need the latest Supabase setup (supabase-profiles.sql).':error.message);
  PROFILE=data;return data;
}

/* ---------- the profile page ---------- */
const PV={kind:'A',per:'m1',edit:false,recent:new Map(),mine:null,mineAt:0};
function myExtendedSummary(){if(!PV.mine||Date.now()-PV.mineAt>60000||PV.mineN!==P.length){PV.mine=buildSummary();PV.mineAt=Date.now();PV.mineN=P.length}return PV.mine}
function topsBlock(s,first){
  const years=Object.keys(s?.y||{}).sort().reverse(),hasP=!!s?.p;
  const pers=hasP?PERIODS.map(([k,l])=>[k,l]):[['m1','Month'],['m12','12 mo'],['all','All time']];
  if(!pers.some(([k])=>k===PV.per)&&!years.includes(PV.per))PV.per=pers[0][0];
  const src=years.includes(PV.per)?s.y[PV.per]:hasP?s.p[PV.per]:{A:artistsOf(s,PV.per),T:PV.per==='all'?s?.all?.tracks:PV.per==='m12'?s?.year?.tracks:s?.month?.tracks,B:[]};
  const list=(src?.[PV.kind]||[]).slice(0,15);
  const row=(x,i)=>{
    if(PV.kind==='A'){const k=normA(x[0]),mine=IDX.art.get(k);return `<li class="row art-row"><span class="rk">${i+1}</span>${artTile('a',x[0],'','sm',true)}<div class="nm"><b>${mine?aLink(k,x[0]):artistLinkAny(x[0])}</b><small>${fmtN(x[1])} min${x[2]?` · ${fmtN(x[2])} plays`:''}</small></div></li>`}
    if(PV.kind==='T')return `<li class="row art-row"><span class="rk">${i+1}</span>${songArt(x[1],x[0],x[3]||'')}<div class="nm"><b>${extLink(appleUrl(x[1]+' '+x[0]),x[0])}</b><small>${artistLinkAny(x[1])}${x[2]?` · ${fmtN(x[2])} plays`:''}</small></div><span class="v">${bmBtn(x[1],x[0],x[3]||'','',PV.from||'Profile')}</span></li>`;
    return `<li class="row art-row"><span class="rk">${i+1}</span>${albumArt(x[1],x[0],'sm')}<div class="nm"><b>${extLink(appleUrl(x[1]+' '+x[0]),x[0])}</b><small>${artistLinkAny(x[1])} · ${fmtN(x[2])} min</small></div></li>`};
  const live=first&&s?.live?`<p class="live-note"><span class="ldot"></span>Live · ${s.live.plays?`includes ${fmtN(s.live.plays)} play${s.live.plays===1?'':'s'} since ${esc(first)} last opened Crossfade`:'up to date'}</p>`:'';
  return `<div class="card tops"><div class="tops-h"><h2>Top ${PV.kind==='A'?'artists':PV.kind==='T'?'songs':'albums'}</h2>
      <div class="chips">${[['A','Artists'],['T','Songs'],['B','Albums']].map(([k,l])=>`<button class="sm ${PV.kind===k?'on':''}" data-pk="${k}">${l}</button>`).join('')}</div></div>
    <div class="chips scroll" role="group" aria-label="Period">${pers.map(([k,l])=>`<button class="sm ${PV.per===k?'on':''}" data-pp="${k}">${l}</button>`).join('')}${years.map(y=>`<button class="sm ${PV.per===y?'on':''}" data-pp="${y}">${y}</button>`).join('')}</div>
    ${live}<ol class="rows">${list.map(row).join('')||`<li class="note">${PV.kind==='B'&&!hasP?'Albums show once their stats update.':'Nothing in this period.'}</li>`}</ol>
    ${!hasP&&first?`<p class="note">Catching up on ${esc(first)}'s latest plays…</p>`:''}</div>`;
}
// Hide the saved copy of the song that's playing right now (the server saves a play once it passes
// the "counts as a play" time, while it's still playing), and any back-to-back double-save of one play.
function dedupeRecent(items,live){
  if(!Array.isArray(items))return items;
  const same=(p,q)=>normT(p.k)===normT(q.k)&&normA(p.a)===normA(q.a);
  let cut=-Infinity;
  if(live?.k){const st=live.started||Date.now();cut=Math.min(st,Date.now()-(live.dur||10*60000))-3*60000}
  const out=[];
  for(const p of items){
    if(live?.k&&p.t>=cut&&same(p,live))continue;
    const prev=out.at(-1);if(prev&&same(p,prev)&&Math.abs(prev.t-p.t)<90000)continue;
    out.push(p);
  }
  return out;
}
// A small now-playing player at the top of a profile: the song they're on (or last played), cleanly.
function playerBlock(live,last,first,isMe,allowed){
  const x=live||last;if(!x?.k||(allowed===false&&!live))return '';
  const plat=platOf({via:x.via}),pc=plat==='spotify'?'var(--sp)':'var(--am)',pn=plat==='spotify'?'Spotify':'Apple Music';
  let bar='';
  if(live&&live.dur&&live.started){const el=Math.max(0,Date.now()-live.started),pct=Math.min(100,el/live.dur*100),left=Math.max(0,live.dur-el);
    bar=`<div class="fp-bar"><i style="--from:${pct.toFixed(1)}%;animation-duration:${Math.round(left)}ms"></i></div><span class="fp-time">${fmtDur(live.dur)}</span>`}
  const who=isMe?'You':esc(first);
  return `<div class="fp-player${live?' on':''}" style="--pc:${pc}">
    <div class="fp-bg" aria-hidden="true">${x.b?albumArt(x.a,x.b,'fill',x.k):artTile('t',x.a,x.k,'fill')}</div>
    <div class="fp-row">${x.b?albumArt(x.a,x.b,'lg',x.k):artTile('t',x.a,x.k,'lg')}
      <div class="fp-meta"><small>${live?`<span class="eq"><i></i><i></i><i></i></span>${who} ${isMe?'are':'is'} listening · ${pn}`:`Last played${x.ended?' '+esc(ago(x.ended)):''} · ${pn}`}</small>
        <b>${esc(x.k)}</b><span>${artistLinkAny(x.a)}${x.b?` · ${esc(x.b)}`:''}</span>
        ${bar?`<div class="fp-prog">${bar}</div>`:''}
        <div class="fp-acts"><a class="btn sm on" href="${esc(openUrlFor({via:x.via},x.a+' '+x.k))}" target="_blank" rel="noopener"><span class="fp-open">Open in </span>${pn} ↗</a>${bmBtn(x.a,x.k,x.b,x.via,isMe?'Now playing':first+'\'s plays')}</div>
      </div></div></div>`;
}
function recentBlock(items,live,first,isMe,allowed){
  const more=Array.isArray(items)&&items.length>10&&!PV.allRecent;
  items=dedupeRecent(items,live);
  const tag=v=>/spotify/i.test(v||'')?'<span class="src-tag" style="--c:var(--sp)">SP</span>':/apple/i.test(v||'')?'<span class="src-tag" style="--c:var(--am)">AM</span>':'';
  const last=live?null:(isMe?(LIVE.last||(P.length?{a:aName(P.at(-1).ak),k:P.at(-1).k,b:P.at(-1).b,via:SRC[P.at(-1).s]?.n,ended:P.at(-1).t}:null))
    :(PV.lastFor?(fl=>fl?.k?{a:fl.a,k:fl.k,b:fl.b,via:fl.v,ended:fl.t}:null)(friendLast(PV.lastFor)):null)||(Array.isArray(items)&&items[0]?{a:items[0].a,k:items[0].k,b:items[0].b,via:items[0].v,ended:items[0].t}:null));
  return `<div class="fp-col">${playerBlock(live,last,first,isMe,allowed)}<div class="card tracklist"><h2>${isMe?'Your recent plays':`${esc(first)}'s recent plays`} <small>LAST ${items?.length||0}</small></h2>
    ${allowed===false?`<p class="note">${esc(first)} keeps their recent plays private.</p>`:items==null?'<p class="note">Loading…</p>':items.length?`<ol class="rows">${(more?items.slice(0,10):items).map(p=>`<li class="row art-row timed"><span class="rk">${esc(clockTime(p.t))}</span>${songArt(p.a,p.k,p.b)}<div class="nm"><b>${extLink(openUrlFor({via:p.v},p.a+' '+p.k),p.k)}</b><small>${artistLinkAny(p.a)} · ${esc(ago(p.t))}</small></div><span class="v">${tag(p.v)}${bmBtn(p.a,p.k,p.b,p.v,isMe?'Recent plays':first+'\'s plays')}</span></li>`).join('')}</ol>${more?`<button class="tl-more as-btn" id="pMoreRecent">Show all ${items.length} →</button>`:''}`:`<p class="note">No live plays yet. They appear here as ${isMe?'you':esc(first)} listen${isMe?'':'s'} on Spotify or Apple Music.</p>`}</div></div>`;
}
const clockTime=t=>{const d=new Date(t),today=startOfDay();return t>=today?d.toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'}):d.toLocaleDateString(undefined,{month:'short',day:'numeric'})};
function compatBlock(c,first){
  return `<div class="card compat"><div class="compat-h"><div class="match big-match"><b>${c.score}%</b><span>${esc(matchLabel(c.score))}</span></div><p class="sub" style="margin:0">Why you're ${c.score}% in tune with ${esc(first)}</p></div>
    <ul class="factors">${c.factors.map(f=>`<li><div class="f-top"><b>${esc(f.label)}</b><span>${f.v}%</span></div><div class="f-bar"><i style="width:${f.v}%"></i></div>${f.why?`<small>${esc(f.why)}</small>`:''}</li>`).join('')}</ul>
    ${c.facts.length?`<ul class="facts">${c.facts.map(x=>`<li>${x}</li>`).join('')}</ul>`:''}</div>`;
}
async function viewProfile(username){
  if(!USER||!PROFILE){location.hash='#friends';return}
  const isMe=!username||username===PROFILE.username;
  if(PV.who!==(username||'me')){PV.who=username||'me';PV.allRecent=false}
  let f=null;
  if(!isMe){if(!FR)await loadFriends().catch(()=>null);f=FR?.friends.find(x=>x.profile.username===username);
    if(!f){main.innerHTML=`<section class="band"><div class="wrap"><h1>@${esc(username)}</h1><p class="lede">You're not friends yet, or they removed you.</p><p><a class="btn" href="#friends">Back to friends</a></p></div></section>`;return}}
  const prof=isMe?PROFILE:f.profile,name=prof.display_name||prof.username,first=name.split(' ')[0];
  PV.from=isMe?'Your top songs':first+'\'s top songs';
  if(!isMe)refreshFriendLive(f).catch(()=>{});
  const s=isMe?(P.length?myExtendedSummary():null):f.summary;
  const me=P.length?myExtendedSummary():null;
  const t=THEMES[s?.vibe?.theme]||null,platH=s?.plat?(s.plat.S+s.plat.A):0;
  const c=!isMe&&s&&me?compat(me,s,name):null,old=!isMe&&s&&me?compareTaste(me,s,'all'):null;
  const live=isMe?LIVE.now:friendNow(f.id);PV.lastFor=isMe?null:f.id;
  if(!isMe&&typeof loadFriendsLast==='function')loadFriendsLast().catch(()=>{});
  const recentKey=isMe?'me':f.id;
  let recent=isMe?P.slice(-30).reverse().map(p=>({t:p.t,a:aName(p.ak),k:p.k,b:p.b,v:p.s==='S'?'Spotify':p.s==='A'?'Apple Music':p.v})):PV.recent.get(recentKey)?.items;
  const allowed=isMe?true:PV.recent.get(recentKey)?.allowed;
  const artRow=(x,i,extra='')=>{const mine=IDX.art.get(x.k);return `<li class="row art-row"><span class="rk">${i+1}</span>${artTile('a',x.n,'','sm',true)}<div class="nm"><b>${mine?aLink(x.k,x.n):artistLinkAny(x.n)}</b><small>${mine?fmtN(mine.n)+' plays by you':'new to you'}</small></div><span class="v">${extra}</span></li>`};
  main.innerHTML=`<section class="band"><div class="wrap">
    <div class="phead">${avatarOf(prof,s,'xl')}<div class="phead-t">
      <h1>${esc(name)}</h1><p class="handle">@${esc(prof.username)}${t?` · ${esc(t.name)}`:''}</p>
      ${prof.bio?`<p class="bio">${esc(prof.bio)}</p>`:isMe?'<p class="bio note">Add a bio so friends know your sound.</p>':''}
      <div class="pstats">${s?`<span><b>${fmtN(s.all?.hours||s.p?.all?.h||0)}</b> h all-time</span><span><b>${fmtN(s.thisYear||0)}</b> h this year</span>`:''}
        ${platH?`<span class="psplit" title="Last 12 months"><i style="width:${s.plat.S/platH*100}%;background:var(--sp)"></i><i style="width:${s.plat.A/platH*100}%;background:var(--am)"></i></span>`:''}</div>
      <div class="chips" style="margin-top:12px">${isMe?`<button class="sm ${PV.edit?'on':''}" id="pEdit">${PV.edit?'Close editing':'Edit profile'}</button><a class="btn sm" href="#friends">Friends</a>`:`<a class="btn sm" href="#friends">All friends</a>`}</div>
    </div></div>
    ${isMe&&PV.edit?`<form class="card pedit" id="pEditForm">
      <div class="pedit-photo">${avatarOf(prof,s,'lg')}<label class="btn sm">Change photo<input type="file" id="pPhoto" accept="image/*" hidden></label></div>
      <label class="f"><b>Display name</b><input id="pName" maxlength="40" value="${esc(prof.display_name||'')}"></label>
      <label class="f"><b>Bio</b><textarea id="pBio" maxlength="280" rows="3" placeholder="What are you into right now?">${esc(prof.bio||'')}</textarea><small class="note"><span id="pBioN">${(prof.bio||'').length}</span>/280</small></label>
      <label class="check"><input type="checkbox" id="pShare" ${prefs.share!==false?'checked':''}> Let friends see my stats (top artists, songs, hours, vibe)</label>
      <label class="check"><input type="checkbox" id="pRecent" ${prof.share_recent!==false?'checked':''}> Let friends see my 30 most recent plays</label>
      <p class="chips"><button class="on" type="submit">Save profile</button></p><p class="err" id="pErr" hidden></p></form>`:''}
  </div></section>
  <section class="band" style="padding-top:0"><div class="wrap cols">
    ${c?compatBlock(c,first):''}
    ${recentBlock(recent,live,first,isMe,allowed)}
    ${s?topsBlock(s,isMe?null:first):`<div class="card"><h2>Top artists</h2><p class="note">${isMe?'Import or connect some listening first.':esc(name)+" hasn't shared stats yet."}</p></div>`}
    ${old?`<div class="card"><h2>You both love</h2><ol class="rows">${old.shared.slice(0,10).map((x,i)=>artRow(x,i)).join('')||'<li class="note">No shared favourites yet. Opposites attract.</li>'}</ol></div>
    <div class="card"><h2>From ${esc(first)}'s world</h2><p class="sub">Their favourites you've barely or never played. Save one and Discover will explore from it.</p><ol class="rows">${old.fromThem.slice(0,12).map((x,i)=>artRow(x,i,`<button class="sm" data-like="${esc(x.n)}">${prefs.likes.includes(x.n)?'Saved':'Save to Discover'}</button>`)).join('')||'<li class="note">You already know all their favourites.</li>'}</ol></div>
    <div class="card"><h2>Blend</h2><p class="sub">Songs you both play, plus each of your current favourites.</p><ol class="rows">${old.blend.slice(0,24).map((x,i)=>`<li class="row art-row"><span class="rk">${i+1}</span>${songArt(x.a,x.t,x.b)}<div class="nm"><b>${extLink(appleUrl(x.a+' '+x.t),x.t)}</b><small>${artistLinkAny(x.a)}</small></div><span class="v"><span class="pill">${x.both?'both':x.who==='them'?esc(first):'you'}</span>${bmBtn(x.a,x.t,x.b,'','Blend with '+first)}</span></li>`).join('')}</ol>
      <p class="chips"><button class="sm" id="copyBlend">Copy song list</button></p></div>
    <div class="card"><h2>From your world, for ${esc(first)}</h2><p class="sub">Your favourites that aren't in their top artists. Send them a few.</p><ol class="rows">${old.fromMe.slice(0,10).map((x,i)=>artRow(x,i)).join('')}</ol></div>`:''}
  </div>${isMe?'':`<div class="wrap"><p style="margin-top:20px"><button class="sm" id="unfriend">Remove friend</button></p></div>`}</section>`;
  hydrateArt(main);
  // interactions
  $$('[data-pk]').forEach(b=>b.onclick=()=>{PV.kind=b.dataset.pk;viewProfile(username)});
  $$('[data-pp]').forEach(b=>b.onclick=()=>{PV.per=b.dataset.pp;const y=scrollY;viewProfile(username).then(()=>scrollTo(0,y))});
  $$('[data-like]').forEach(b=>b.onclick=async()=>{if(!prefs.likes.includes(b.dataset.like)){prefs.likes.push(b.dataset.like);await savePrefs();scheduleSync()}b.textContent='Saved';b.disabled=true});
  const cb=$('#copyBlend');if(cb)cb.onclick=async()=>{try{await navigator.clipboard.writeText(old.blend.map(x=>`${x.t} — ${x.a}`).join('\n'));toast('Copied '+old.blend.length+' songs')}catch(e){toast('Copy failed')}};
  const uf=$('#unfriend');if(uf)uf.onclick=async e=>{if(e.target.dataset.sure){await removeFriendship(f.row.id);FR=null;location.hash='#friends'}else{e.target.dataset.sure=1;e.target.textContent='Tap again to remove'}};
  const pe=$('#pEdit');if(pe)pe.onclick=()=>{PV.edit=!PV.edit;viewProfile(username)};
  const pm=$('#pMoreRecent');if(pm)pm.onclick=()=>{PV.allRecent=true;viewProfile(username)};
  const form=$('#pEditForm');
  if(form){
    const err=m=>{const e=$('#pErr');e.hidden=!m;e.textContent=m||''};
    $('#pBio').oninput=e=>$('#pBioN').textContent=e.target.value.length;
    $('#pPhoto').onchange=async e=>{const file=e.target.files?.[0];e.target.value='';if(!file)return;err('');
      try{const blob=await cropPhoto(file);if(!blob)return;toast('Uploading photo…');await uploadAvatar(blob);toast('Photo updated');viewProfile(username)}catch(x){err('Photo upload failed: '+(x.message||x))}};
    form.onsubmit=async e=>{e.preventDefault();err('');
      try{prefs.share=$('#pShare').checked;await savePrefs();
        await saveProfileExtras({display_name:$('#pName').value.trim().slice(0,40)||null,bio:$('#pBio').value.trim().slice(0,280)||null,share_recent:$('#pRecent').checked});
        if(prefs.share!==false&&P.length)pushSummary().catch(()=>{});else if(prefs.share===false)SB.from('summaries').delete().eq('user_id',USER.id).then(()=>{});
        PV.edit=false;toast('Profile saved');viewProfile(username)}catch(x){err(x.message||String(x))}};
  }
  // friends' recent plays come from the server
  if(!isMe&&!PV.recent.has(recentKey)){
    const {data,error}=await SB.rpc('friend_recent',{p_user:f.id});
    const items=error?[]:(data||[]).map(r=>{if(r.art_url)seedArt(r.artist,r.album,r.track,r.art_url,true);return {t:Date.parse(r.listened_at),a:r.artist,k:r.track,b:r.album||'',v:r.source||''}});
    PV.recent.set(recentKey,{items,allowed:f.profile.share_recent===false?false:true,at:Date.now()});
    if(location.hash===`#f/${encodeURIComponent(username)}`)viewProfile(username);
  }else if(!isMe&&Date.now()-PV.recent.get(recentKey).at>60000){PV.recent.delete(recentKey)}
}
