'use strict';
/* Discovery: open, non-commercial music data blended with your own listening.
   Signals: listening-similarity (ListenBrainz), band/collaborator links (MusicBrainz), influences (Wikidata),
   weekly personal picks (ListenBrainz), friends' rotation and your own history. The UI never names them. */

let D={recs:null,tags:[],tagW:null,unheard:null,releases:null,mode:null,busy:false,err:'',phase:'',srcs:[]};
const BAD_TAG=/^(seen live|favou?rites?|my favou?rite|albums i own|under 2000 listeners|beautiful|awesome|love|spotify|check out|\d+ of \d+ stars)$/;

function progress(label,total){D.phase=label;const ph=$('#phase');if(ph)ph.textContent=label;let done=0;const el=$('#prog i');if(el)el.style.width='0%';
  return ()=>{done++;const e=$('#prog i');if(e)e.style.width=Math.min(100,done/Math.max(1,total)*100)+'%'}}
function seedsFromHistory(n){
  const w=weights(),seeds=[...w].sort((a,b)=>b[1]-a[1]).slice(0,n);if(!seeds.length)return [];
  const mx=seeds[0][1],list=seeds.map(([k,v])=>({k,name:aName(k),w:v/mx}));
  for(const l of prefs.likes)if(!list.some(s=>s.k===normA(l)))list.push({k:normA(l),name:l,w:.6});
  return list;
}

/* ---------- the signals ----------
   Several independent, non-commercial views of "what goes with your taste", blended.
   An artist that several of them agree on rises to the top. */
const SIG={lb:1,graph:.7,lineage:.6,friends:.55,weekly:.85};
// Your own history shapes the seeds: what's rising lately, what you play at this hour, what you tend to skip.
function seedBoosts(seeds){
  const now=Date.now(),hr=new Date().getHours(),rec=new Map(),old=new Map(),hour=new Map(),tot=new Map(),sk=new Map();
  for(const p of P){if(p.ak==='?')continue;
    if(p.t>now-30*DAY)rec.set(p.ak,(rec.get(p.ak)||0)+1);else if(p.t>now-120*DAY)old.set(p.ak,(old.get(p.ak)||0)+1);
    if(p.t>now-365*DAY){tot.set(p.ak,(tot.get(p.ak)||0)+1);const h=new Date(p.t).getHours(),d=Math.abs(h-hr);if(Math.min(d,24-d)<=2)hour.set(p.ak,(hour.get(p.ak)||0)+1)}
    if(p.sk)sk.set(p.ak,(sk.get(p.ak)||0)+1)}
  for(const s of seeds){
    const r=rec.get(s.k)||0,o=(old.get(s.k)||0)/3,mom=r>=3?Math.min(1,Math.max(0,(r-o)/(o+3))):0;
    const t=tot.get(s.k)||0,hshare=t>=10?(hour.get(s.k)||0)/t:0;
    const n=IDX.art.get(s.k)?.n||0,skr=n>=10?(sk.get(s.k)||0)/n:0;
    s.w*=(1+.6*mom)*(1+.8*Math.max(0,hshare-.21))*(1-.6*Math.min(1,skr*2));
    s.rising=mom>.4;s.tonight=hshare>.35;
  }
  const mx=Math.max(1e-9,...seeds.map(s=>s.w));for(const s of seeds)s.w/=mx;
  return seeds.sort((a,b)=>b.w-a.w);
}
const REL_OK=/member|collaborat|supporting|founder|subgroup|is person|tribute|vocal|instrument|producer|conductor/i;
async function relatedArtists(mbid){
  const j=await getJSON(`${MB}/artist/${mbid}?inc=artist-rels&fmt=json`,{gate:GATE.mb,cacheFor:MONTH});
  return (j?.relations||[]).filter(r=>r['target-type']==='artist'&&r.artist?.name&&REL_OK.test(r.type||'')).map(r=>({name:r.artist.name,mbid:r.artist.id,match:1}));
}
async function influences(seeds){
  const ids=seeds.map(s=>s.info?.mbid).filter(Boolean).slice(0,30);if(!ids.length)return [];
  const q=`SELECT ?sm ?om ?oLabel ?dir WHERE { VALUES ?sm { ${ids.map(i=>`"${i}"`).join(' ')} } ?s wdt:P434 ?sm . { ?s wdt:P737 ?o . BIND("from" AS ?dir) } UNION { ?o wdt:P737 ?s . BIND("to" AS ?dir) } ?o wdt:P434 ?om . SERVICE wikibase:label { bd:serviceParam wikibase:language "en". } } LIMIT 500`;
  const j=await getJSON('https://query.wikidata.org/sparql?format=json&query='+encodeURIComponent(q),{cacheFor:WEEK});
  return (j?.results?.bindings||[]).map(b=>({seedMb:b.sm?.value,name:b.oLabel?.value,mbid:b.om?.value,dir:b.dir?.value})).filter(x=>x.name&&!/^Q\d+$/.test(x.name));
}
function friendPicks(){
  if(!USER||!PROFILE||!FR?.friends?.length)return [];
  let me;try{me=myExtendedSummary()}catch(e){return []}
  const out=[];
  for(const f of FR.friends){if(!f.summary)continue;const c=compareTaste(me,f.summary),top=c.fromThem[0]?.w||1,nm=f.profile?.display_name||f.profile?.username||'a friend';
    for(const x of c.fromThem.slice(0,15))out.push({name:x.n,match:(x.w/top)*(.3+.7*c.score/100),who:nm})}
  return out;
}
async function weeklyPicks(){
  if(!prefs.lbUser)return [];
  const j=await getJSON(`${LB}/user/${encodeURIComponent(prefs.lbUser)}/playlists/createdfor?count=25`,{gate:GATE.lb,cacheFor:DAY});
  const pl=(j?.playlists||[]).map(x=>x.playlist).find(p=>/exploration/i.test(p?.title||''));if(!pl)return [];
  const id=String(pl.identifier||'').split('/').filter(Boolean).pop();if(!id)return [];
  const d=await getJSON(`${LB}/playlist/${id}`,{gate:GATE.lb,cacheFor:DAY});
  return (d?.playlist?.track||[]).filter(t=>t.creator&&t.title).map(t=>({name:t.creator.split(/\s*(?:,|&|\bfeat\.?|\bft\.?)\s*/i)[0],song:t.title,match:1}));
}
async function dzTopSongs(name,limit=25){
  const j=await deezer('search/artist?q='+encodeURIComponent(name)+'&limit=5');const k=normA(name);
  const hit=(j?.data||[]).find(a=>normA(a.name)===k);if(!hit)return [];
  const t=await deezer(`artist/${hit.id}/top?limit=${limit}`);
  return (t?.data||[]).map(x=>({name:x.title,listeners:0}));
}

async function findArtists(){
  let seeds=seedsFromHistory(+prefs.seeds);if(!seeds.length)return;
  const known=new Set([...IDX.art].filter(([,o])=>o.n>=prefs.known).map(([k])=>k)),seedK=new Set(seeds.map(s=>s.k)),nope=new Set(prefs.nopes.map(normA));
  let tick=progress('Reading your taste…',seeds.length);
  for(const s of seeds){s.info=await resolveArtist(s.k,s.name);tick()}
  await saveMb();
  seeds=seedBoosts(seeds);
  const seedMb=new Set(seeds.map(s=>s.info?.mbid).filter(Boolean)),byMb=new Map(seeds.filter(s=>s.info?.mbid).map(s=>[s.info.mbid,s]));
  const tagW=new Map();const addTag=(t,w)=>{t=t.toLowerCase();if(!BAD_TAG.test(t))tagW.set(t,(tagW.get(t)||0)+w)};
  for(const s of seeds.slice(0,20))(s.info?.tags||[]).forEach((t,i)=>addTag(t,s.w*(1-i/10)));
  const C=new Map();
  const add=(src,c,w,reason)=>{const ck=normA(c.name);if(!ck||ck==='?'||known.has(ck)||seedK.has(ck)||nope.has(ck)||(c.mbid&&seedMb.has(c.mbid)))return;
    let o=C.get(ck);if(!o)C.set(ck,o={name:c.name,k:ck,mbid:c.mbid||null,by:{},why:new Map(),notes:new Map(),heard:IDX.art.get(ck)?.n||0,info:null});
    if(!o.mbid&&c.mbid)o.mbid=c.mbid;o.by[src]=(o.by[src]||0)+w;
    if(reason?.seed)o.why.set(reason.seed,(o.why.get(reason.seed)||0)+w);
    if(reason?.note&&!o.notes.has(reason.note))o.notes.set(reason.note,w);
    if(c.song&&!o.song)o.song=c.song};
  tick=progress('Following the threads…',seeds.length+4);
  const jobs=seeds.map(async s=>{
    if(s.info?.mbid){let list=[];try{list=await labsSimilar(s.info.mbid)}catch(e){try{list=await lbRadioSimilar(s.info.mbid)}catch(e2){}}
      for(const c of list)add('lb',c,s.w*(c.match||0),{seed:s.name})}
    tick()});
  jobs.push((async()=>{try{for(const s of seeds.slice(0,10))if(s.info?.mbid)for(const c of await relatedArtists(s.info.mbid))add('graph',c,s.w,{seed:s.name,note:`Shares a band or collaborators with ${s.name}`})}catch(e){}tick()})());
  jobs.push((async()=>{try{for(const x of await influences(seeds)){const s=byMb.get(x.seedMb);if(!s)continue;
    add('lineage',{name:x.name,mbid:x.mbid,match:1},s.w,{seed:s.name,note:x.dir==='from'?`One of ${s.name}'s influences`:`Inspired by ${s.name}`})}}catch(e){}tick()})());
  jobs.push((async()=>{try{for(const c of await weeklyPicks())add('weekly',c,c.match,{note:'Picked for you this week'})}catch(e){}tick()})());
  jobs.push((async()=>{try{for(const c of friendPicks())add('friends',c,c.match,{note:`Big in ${c.who}'s rotation`})}catch(e){}tick()})());
  await Promise.all(jobs);
  if(!C.size){D.err='Nothing new turned up this time. Try again in a few minutes, or slide “Hide artists you’ve played” to the right.';return}
  // each signal is scaled to its own strongest pick, then blended; agreement between signals is rewarded
  const mx={};for(const o of C.values())for(const [k,v] of Object.entries(o.by))mx[k]=Math.max(mx[k]||0,v);
  for(const o of C.values()){const ks=Object.keys(o.by);o.n=ks.length;o.raw=ks.reduce((s,k)=>s+SIG[k]*o.by[k]/(mx[k]||1),0)*(1+.35*(ks.length-1))}
  const cand=[...C.values()].sort((a,b)=>b.raw-a.raw).slice(0,80);
  tick=progress('Tuning the mix…',4);
  const ids=cand.map(c=>c.mbid).filter(Boolean);
  const pop=await lbPopularity(ids).catch(()=>new Map());tick();
  const infos=await mbArtistsByIds(ids).catch(()=>new Map());tick();
  for(const c of cand){const p=c.mbid&&pop.get(c.mbid);c.lbUsers=p?.users||0;const inf=c.mbid&&infos.get(c.mbid);if(inf)c.info=inf;c.tags=(inf?.tags||[]).filter(t=>!BAD_TAG.test(t))}
  const tmax=Math.max(1e-9,...tagW.values());D.tagW=new Map([...tagW].map(([k,v])=>[k,v/tmax]));D.tags=[...D.tagW].sort((a,b)=>b[1]-a[1]).slice(0,12);
  D.seedInfo=new Map(seeds.map(s=>[s.name,s]));
  D.recs=cand;rescore();tick();
  // a song to start with, for the top picks
  await Promise.all(D.recs.slice(0,24).filter(c=>!c.song).map(async c=>{try{const t=await dzTopSongs(c.name,3);if(t[0])c.song=t[0].name}catch(e){}}));tick();
}

function rescore(){if(!D.recs)return;const pop=+prefs.pop;
  // popularity is compared on a log scale within this batch, using ListenBrainz listener counts
  const val=c=>c.lbUsers||0,logs=D.recs.map(val).filter(v=>v>0).map(v=>Math.log(v+1));
  const lo=Math.min(...logs),hi=Math.max(...logs);
  for(const c of D.recs){const v=val(c),r=v>0&&hi>lo?(Math.log(v+1)-lo)/(hi-lo):0;
    const ov=Math.min(1,(c.tags||[]).slice(0,6).reduce((s,t)=>s+(D.tagW?.get(t)||0),0)/2);
    c.score=c.raw*(1+.6*ov)*(1-.85*pop*r)}
  D.recs.sort((a,b)=>b.score-a.score)}

async function topSongsFor(name,mbid){
  if(hasLbToken()&&mbid){try{const r=await lbTopRecordings(mbid);if(r.length)return r}catch(e){}}
  const r=await dzTopSongs(name);if(r.length)return r;
  throw new Error('No songs found for this artist yet.');
}
async function unheard(){
  const favs=seedsFromHistory(15).filter(s=>IDX.art.has(s.k)),out=[];
  const tick=progress('Digging through your favourites’ catalogues…',favs.length*2);
  for(const s of favs){s.info=await resolveArtist(s.k,s.name);tick()}
  await Promise.all(favs.map(async s=>{let list=[];try{list=await topSongsFor(s.name,s.info?.mbid)}catch(e){D.err=e.message}tick();
    const seen=new Set();const tr=list.filter(t=>{const n=normT(t.name);if(IDX.played.has(s.k+'|'+n)||seen.has(n))return false;seen.add(n);return true}).slice(0,4);
    if(tr.length)out.push({k:s.k,w:s.w,name:s.name,tracks:tr})}));
  D.unheard=out.sort((a,b)=>b.w-a.w);if(out.length)D.err='';
}
async function freshReleases(){
  const tick=progress('Checking what just dropped…',1);
  const rel=await lbFreshReleases();tick();
  const mbToKey=new Map([...MBMAP].map(([k,v])=>[v,k]));
  const liked=new Set(prefs.likes.map(normA));
  const out=[];
  for(const r of rel){
    let key=null;
    for(const m of r.artist_mbids||[]){const k=mbToKey.get(m);if(k&&IDX.art.get(k)?.n>=2){key=k;break}}
    if(!key){const parts=String(r.artist_credit_name||'').split(/\s*(?:,|&|\bx\b|\/|\bfeat\.?|\bft\.?|\bwith\b|\band\b)\s*/i).concat([r.artist_credit_name]);
      for(const p of parts){const k=normA(p);if((IDX.art.get(k)?.n||0)>=3||liked.has(k)){key=k;break}}}
    if(key)out.push({...r,key,plays:IDX.art.get(key)?.n||0,saved:liked.has(key)});
  }
  const today=new Date().toLocaleDateString('en-CA');
  D.releases={soon:out.filter(r=>r.release_date>today).sort((a,b)=>a.release_date.localeCompare(b.release_date)),
              out:out.filter(r=>r.release_date<=today).sort((a,b)=>b.release_date.localeCompare(a.release_date)||b.plays-a.plays),total:rel.length};
}
async function runDiscover(mode){if(D.busy)return;D.busy=true;D.mode=mode;D.err='';render();
  try{if(mode==='artists')await findArtists();else if(mode==='unheard')await unheard();else if(mode==='releases')await freshReleases()}
  catch(e){D.err=e.message||String(e)}
  D.busy=false;render()}

function viewDiscover(){
  const hlLabel=()=>+prefs.hl<=1?'Mostly what you’ve played this past year':+prefs.hl<=3?'Leans on your last few years':+prefs.hl<10?'A blend of recent and older favourites':'Your whole history counts equally';
  const popLabel=()=>+prefs.pop<.15?'Anything goes, famous or not':+prefs.pop<.5?'A mix, leaning away from the biggest names':+prefs.pop<.8?'Mostly smaller artists':'Deep underground only';
  const now=Date.now(),redis=[...IDX.art].filter(([k,o])=>k!=='?'&&o.last<now-365*DAY).sort((x,y)=>y[1].ms-x[1].ms).slice(0,24);
  const all=agg(),oldT=[...all.T.values()].filter(o=>o.n>=10&&o.last<now-540*DAY&&!o.k.startsWith('?')).sort((a,b)=>b.n-a.n).slice(0,24);
  const shown=(D.recs||[]).filter(c=>!prefs.nopes.includes(c.name)&&!prefs.likes.includes(c.name)).slice(0,36);
  const canSongs=true;
  const modes=[['artists','New artists'],['releases','New releases'],['unheard','Unheard songs'],['redis','Rediscover']];
  main.innerHTML=`<section class="band"><div class="wrap">
    <h1>Find music no platform is pushing</h1>
    <p class="lede">Built from your whole listening life. Nothing sponsored, nothing trending, no label deals. You set the dials.</p>
    <div class="chips scroll" style="margin-top:18px">${modes.map(([m,l])=>`<button class="${D.mode===m?'on':''}" data-run="${m}" ${D.busy?'disabled':''}>${l}</button>`).join('')}</div>
    ${D.busy?`<div class="prog" id="prog"><i></i></div><p class="note" id="phase">${esc(D.phase)}</p>`:''}
    ${D.err?`<p style="color:var(--am);font-weight:600">${esc(D.err)}</p>`:''}
    ${D.mode==='artists'||!D.mode?`<div class="card tune">
      <div class="tune-h"><h2>Tune your finds</h2><button class="sm" id="dReset">Reset</button></div>
      <div class="tune-grid">
        <label class="knob"><b>How adventurous?</b><input type="range" id="dPop" min="0" max="1" step="0.05" value="${prefs.pop}"><span class="ends"><span>Familiar names</span><span>Deep cuts</span></span><span class="cap" id="dPopl">${popLabel()}</span></label>
        <label class="knob"><b>Based on your…</b><input type="range" id="dHL" min="0.5" max="10" step="0.5" value="${prefs.hl}"><span class="ends"><span>Recent taste</span><span>All-time taste</span></span><span class="cap" id="dHLl">${hlLabel()}</span></label>
        <label class="knob"><b>Start from your top <span id="dSl">${prefs.seeds}</span> artists</b><input type="range" id="dS" min="10" max="80" step="5" value="${prefs.seeds}"><span class="ends"><span>Core favourites</span><span>Wider net</span></span></label>
        <label class="knob"><b>Hide artists you’ve played <span id="dKl">${prefs.known}</span>+ times</b><input type="range" id="dK" min="1" max="20" step="1" value="${prefs.known}"><span class="ends"><span>Only brand-new</span><span>Allow some you know</span></span></label>
      </div>
      <p class="note" style="margin:12px 0 0">Adventurousness updates instantly. The rest apply next time you tap New artists.</p>
    </div>
    <details><summary>How it picks</summary><p class="note">Your top artists are weighted by how much you play them, with recent listening counting more, artists you're into right now and at this time of day counting extra, and artists you often skip counting less. From them, Crossfade follows several threads at once: who real listeners play alongside them, who shares members or collaborators, who influenced them and who they inspired, picks made for you this week, and what your friends love. Artists that several threads agree on rise to the top. Anything you already know, or marked “Not for me”, is left out, and the Popularity dial pushes huge names down.</p></details>`:''}
  </div></section>
  <section class="band" style="padding-top:0"><div class="wrap">${discoverResults(shown,redis,oldT,canSongs)}</div></section>`;
  const sl=(id,key,fn)=>{const el=$(id);if(el)el.oninput=e=>{prefs[key]=+e.target.value;fn&&fn();savePrefs()}};
  sl('#dHL','hl',()=>$('#dHLl').textContent=hlLabel());sl('#dS','seeds',()=>$('#dSl').textContent=prefs.seeds);sl('#dK','known',()=>$('#dKl').textContent=prefs.known);
  sl('#dPop','pop',()=>$('#dPopl').textContent=popLabel());
  const rs=$('#dReset');if(rs)rs.onclick=()=>{Object.assign(prefs,{hl:2,pop:.4,seeds:40,known:3});savePrefs();rescore();render()};const dp=$('#dPop');if(dp)dp.onchange=()=>{rescore();render()};
  $$('[data-run]').forEach(b=>b.onclick=()=>{const m=b.dataset.run;D.err='';
    if(m==='redis'||(m==='unheard'&&!canSongs)){D.mode=m;D.unheard=m==='unheard'?null:D.unheard;render();return}
    const have=(m==='artists'&&D.recs?.length)||(m==='releases'&&D.releases)||(m==='unheard'&&D.unheard?.length);
    if(have){D.mode=m;render()}else runDiscover(m)});
  const ag=$('#again');if(ag)ag.onclick=()=>runDiscover(D.mode);
  $$('[data-like]').forEach(b=>b.onclick=()=>{prefs.likes.push(b.dataset.like);savePrefs();toast('Saved '+b.dataset.like);render()});
  $$('[data-nope]').forEach(b=>b.onclick=()=>{prefs.nopes.push(b.dataset.nope);savePrefs();render()});
  $$('[data-unlike]').forEach(b=>b.onclick=()=>{prefs.likes=prefs.likes.filter(x=>x!==b.dataset.unlike);savePrefs();render()});
  $$('[data-tt]').forEach(b=>b.onclick=async()=>{b.disabled=true;const box=b.closest('.rec').querySelector('.ttb');box.innerHTML='<p class="note">Loading…</p>';
    try{const list=(await topSongsFor(b.dataset.tt,b.dataset.mbid||null)).slice(0,5);box.innerHTML='<ol class="tt">'+list.map(t=>`<li>${extLink(appleUrl(b.dataset.tt+' '+t.name),t.name)} ${bmBtn(b.dataset.tt,t.name,'','','Discover')}</li>`).join('')+'</ol>'}
    catch(e){box.innerHTML=`<p class="note">${esc(e.message)}</p>`}});
  const cp=$('#copySaved');if(cp)cp.onclick=async()=>{try{await navigator.clipboard.writeText(prefs.likes.join('\n'));toast('Copied '+prefs.likes.length+' artists')}catch(e){toast('Copy failed')}};
}

function whyLine(c,why){
  const parts=[];
  if(why.length){const names=why.length>1?why.slice(0,-1).join(', ')+' and '+why.at(-1):why[0];
    const top=[...c.why].sort((a,b)=>b[1]-a[1])[0]?.[0],s=D.seedInfo?.get(top);
    parts.push(`Because you play ${names}${s?.rising?' (on repeat lately)':s?.tonight?' (a this-time-of-day favourite)':''}`)}
  for(const n of [...c.notes.keys()].slice(0,2))parts.push(esc(n));
  if(c.heard)parts.push(`you've played them ${c.heard}×`);
  return parts.join(' · ')||'A fresh find';
}
function discoverResults(shown,redis,oldT,canSongs){
  const saved=prefs.likes.length?`<div class="card" style="margin-bottom:20px"><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center"><h2>Saved to check out (${prefs.likes.length})</h2><button class="sm" id="copySaved">Copy list</button></div>
    <p class="sub">Saved artists become seeds next time you search, and their new releases show up under New releases.</p><div class="chips">${prefs.likes.map(n=>`<span class="tag" style="font-size:14px;padding:4px 4px 4px 12px;display:inline-flex;gap:6px;align-items:center">${extLink(appleUrl(n),n)}<button class="sm" style="min-height:30px;padding:0 10px" data-unlike="${esc(n)}" aria-label="Remove ${esc(n)}">×</button></span>`).join('')}</div></div>`:'';
  const again=`<button class="sm" id="again" style="margin-bottom:14px">Refresh</button>`;
  if(D.mode==='redis')return saved+`<div class="cols"><div class="card"><h2>Artists you drifted from</h2><p class="sub">Heavy in your history, untouched for 12+ months.</p><ol class="rows">${redis.map(([k,o],i)=>`<li class="row art-row"><span class="rk">${i+1}</span>${artistArt(k,'sm')}<div class="nm"><b>${aLink(k)}</b><small>${fmtH(o.ms)} total · last ${esc(fmtD(o.last))}</small></div><span class="v">${o.years.size} yrs</span></li>`).join('')||'<li class="note">Nothing yet.</li>'}</ol></div>
    <div class="card"><h2>Songs you wore out, then lost</h2><p class="sub">10+ plays, nothing in the last 18 months.</p><ol class="rows">${oldT.map((o,i)=>`<li class="row art-row"><span class="rk">${i+1}</span>${songArt(aName(o.p.ak),o.p.k,o.p.b)}<div class="nm"><b>${extLink(appleUrl(aName(o.p.ak)+' '+o.p.k),o.p.k)}</b><small>${aLink(o.p.ak)} · last ${esc(fmtD(o.last))}</small></div><span class="v hv"><span>${fmtN(o.n)}×</span>${bmBtn(aName(o.p.ak),o.p.k,o.p.b,'','Rediscover')}</span></li>`).join('')||'<li class="note">Nothing yet.</li>'}</ol></div></div>`;
  if(D.mode==='unheard'){
    if(D.unheard&&!D.unheard.length)return saved+again+'<p class="note">No unheard songs came back for your favourites this time.</p>';
    if(D.unheard)return saved+again+`<h2>Songs you've never played by artists you love</h2><p class="lede" style="margin-bottom:16px">Their most-played tracks that aren't anywhere in your history.</p><div class="recs">${D.unheard.map(u=>`<div class="card rec"><div class="rec-head">${artistArt(u.k,'md')}<h3>${aLink(u.k,u.name)}</h3></div><ol class="tt">${u.tracks.map(t=>`<li>${extLink(appleUrl(u.name+' '+t.name),t.name)}${t.listeners?` <span class="note">${t.listeners?fmtK(t.listeners)+' listeners':''}</span>`:''}</li>`).join('')}</ol></div>`).join('')}</div>`;
  }
  if(D.mode==='releases'&&D.releases){const R=D.releases;
    const item=r=>releaseRow({...r,artist_credit_name:r.artist_credit_name}).replace('</small>',` · ${r.saved?'saved artist':fmtN(r.plays)+' plays by you'}</small>`);
    return saved+again+`<div class="cols"><div class="card"><h2>Out now</h2><p class="sub">Released in the last 90 days by artists in your history.</p>${R.out.map(item).join('')||'<p class="note">Nothing from your artists in the last 90 days.</p>'}</div>
      <div class="card"><h2>Coming soon</h2><p class="sub">Announced and on the way.</p>${R.soon.map(item).join('')||'<p class="note">Nothing announced yet.</p>'}</div></div>
`;
  }
  if(D.mode==='artists'&&D.recs)return saved+`${D.tags.length?`<div style="margin-bottom:18px"><h3 style="margin-bottom:8px">Your sound, by genre tags</h3><div class="chips">${D.tags.map(([t])=>`<span class="tag" style="font-size:14px">${esc(t)}</span>`).join('')}</div></div>`:''}
    <div class="recs">${shown.map(c=>{const why=[...c.why].sort((a,b)=>b[1]-a[1]).slice(0,3).map(x=>`<b>${esc(x[0])}</b>`);
      const inf=c.info,meta=[inf?.type,inf?.country,inf?.begin&&('since '+inf.begin),inf?.dis].filter(Boolean).join(' · ');
      const url=appleUrl(c.name);
      const pop=[c.n>=3?'Strong match':c.n===2?'Good match':'',c.lbUsers?(c.lbUsers<2000?'Under the radar':fmtK(c.lbUsers)+' listeners'):''].filter(Boolean).join(' · ');
      return `<div class="card rec"><div class="rec-head">${artTile('a',c.name,'','md',true)}<div><h3>${artistLinkAny(c.name)}</h3><span class="note">${esc(pop)}</span></div></div>
      ${meta?`<p class="note" style="margin:0">${esc(meta)}</p>`:''}
      ${(c.tags||[]).length?`<div class="chips">${c.tags.slice(0,4).map(t=>`<span class="tag">${esc(t)}</span>`).join('')}</div>`:''}
      <p class="why" style="margin:0">${whyLine(c,why)}</p>${c.song?`<p class="note" style="margin:0">Start with ${extLink(appleUrl(c.name+' '+c.song),c.song)} ${bmBtn(c.name,c.song,'','','Discover')}</p>`:''}
      ${c.bio?`<p class="note" style="margin:0">${esc(c.bio)}</p>`:''}<div class="ttb"></div>
      <div class="acts"><a class="btn sm on" href="${appleUrl(c.name)}" target="_blank" rel="noopener">${esc(playerName())} ↗</a>${canSongs?`<button class="sm" data-tt="${esc(c.name)}" data-mbid="${esc(c.mbid||'')}">Top songs</button>`:''}<button class="sm" data-like="${esc(c.name)}">Save</button><button class="sm" data-nope="${esc(c.name)}">Not for me</button></div></div>`}).join('')}</div>
`;
  return saved||'<p class="note">Pick a mode above. <b>New artists</b> branches out from your favourites; <b>New releases</b> shows what your artists just put out.</p>';
}
