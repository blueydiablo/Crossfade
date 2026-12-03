'use strict';
/* Discovery: open-data recommendations weighted by your merged history.
   Similarity: ListenBrainz Labs (free) + Last.fm (only if a Pro key is present). Artist matching: MusicBrainz. */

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

async function findArtists(){
  const seeds=seedsFromHistory(+prefs.seeds);if(!seeds.length)return;
  const known=new Set([...IDX.art].filter(([,o])=>o.n>=prefs.known).map(([k])=>k)),seedK=new Set(seeds.map(s=>s.k)),nope=new Set(prefs.nopes.map(normA));
  let tick=progress('Matching your artists to MusicBrainz (first run takes about a minute, then it is cached)…',seeds.length);
  for(const s of seeds){s.info=await resolveArtist(s.k,s.name);tick()}
  await saveMb();
  const seedMb=new Set(seeds.map(s=>s.info?.mbid).filter(Boolean));
  const tagW=new Map();const addTag=(t,w)=>{t=t.toLowerCase();if(!BAD_TAG.test(t))tagW.set(t,(tagW.get(t)||0)+w)};
  for(const s of seeds.slice(0,20))(s.info?.tags||[]).forEach((t,i)=>addTag(t,s.w*(1-i/10)));
  const C=new Map(),used=new Set();let lfmErr=null;
  const add=(s,c,src)=>{const ck=normA(c.name);if(known.has(ck)||seedK.has(ck)||nope.has(ck)||(c.mbid&&seedMb.has(c.mbid)))return;
    let o=C.get(ck);if(!o)C.set(ck,o={name:c.name,k:ck,mbid:c.mbid||null,by:{lb:0,lf:0},why:new Map(),heard:IDX.art.get(ck)?.n||0,info:null});
    if(!o.mbid&&c.mbid)o.mbid=c.mbid;const v=s.w*(c.match||0);o.by[src]+=v;o.why.set(s.name,(o.why.get(s.name)||0)+v);used.add(src)};
  tick=progress('Finding artists similar to yours…',seeds.length*(hasLfm()?2:1));
  await Promise.all(seeds.map(async s=>{
    const jobs=[];
    jobs.push((async()=>{if(s.info?.mbid){let list=[];try{list=await labsSimilar(s.info.mbid)}catch(e){try{list=await lbRadioSimilar(s.info.mbid)}catch(e2){}}
      for(const c of list)add(s,c,'lb')}tick()})());
    if(hasLfm())jobs.push((async()=>{try{const j=await lfm({method:'artist.getsimilar',artist:s.name,limit:'60'});
      for(const c of [].concat(j?.similarartists?.artist||[]))add(s,{name:c.name,mbid:c.mbid||null,match:+c.match||0},'lf');
      if(s.w>.3){const t=await lfm({method:'artist.gettoptags',artist:s.name}).catch(()=>null);[].concat(t?.toptags?.tag||[]).slice(0,6).forEach(x=>addTag(x.name,s.w*(+x.count||0)/100))}}
      catch(e){lfmErr=e.message}tick()})());
    await Promise.all(jobs);
  }));
  if(!C.size){D.err=lfmErr||'No similar artists came back. ListenBrainz may be busy, or none of your top artists are in its similarity data yet. Try again in a few minutes.';return}
  const srcs=[...used];D.srcs=srcs;
  for(const o of C.values())o.raw=srcs.reduce((s,x)=>s+o.by[x],0)/srcs.length;
  const cand=[...C.values()].sort((a,b)=>b.raw-a.raw).slice(0,80);
  tick=progress('Checking popularity and genres…',3+(hasLfm()?cand.length:0));
  const ids=cand.map(c=>c.mbid).filter(Boolean);
  const pop=await lbPopularity(ids);tick();
  const infos=await mbArtistsByIds(ids);tick();tick();
  for(const c of cand){const p=c.mbid&&pop.get(c.mbid);c.lbUsers=p?.users||0;const inf=c.mbid&&infos.get(c.mbid);if(inf)c.info=inf;c.tags=(inf?.tags||[]).filter(t=>!BAD_TAG.test(t))}
  if(hasLfm())await Promise.all(cand.map(async c=>{try{const j=await lfm({method:'artist.getinfo',artist:c.name});const a=j?.artist;
    c.lfListeners=+(a?.stats?.listeners||0);const t=[].concat(a?.tags?.tag||[]).map(x=>x.name.toLowerCase()).filter(x=>!BAD_TAG.test(x));
    c.tags=[...new Set([...(c.tags||[]),...t])];c.lfUrl=a?.url;
    const bio=(a?.bio?.summary||'').replace(/<a [^>]*>.*?<\/a>/g,'').replace(/<[^>]+>/g,'').trim();c.bio=bio.length>220?bio.slice(0,bio.lastIndexOf(' ',220))+'…':bio}catch(e){}tick()}));
  const tmax=Math.max(1e-9,...tagW.values());D.tagW=new Map([...tagW].map(([k,v])=>[k,v/tmax]));D.tags=[...D.tagW].sort((a,b)=>b[1]-a[1]).slice(0,12);
  D.recs=cand;rescore();
  if(lfmErr&&srcs.length)D.err='Last.fm was skipped: '+lfmErr;
}
function rescore(){if(!D.recs)return;const pop=+prefs.pop;
  // popularity is compared on a log scale within this batch, so it works whether counts come from Last.fm or ListenBrainz
  const val=c=>c.lfListeners||c.lbUsers||0,logs=D.recs.map(val).filter(v=>v>0).map(v=>Math.log(v+1));
  const lo=Math.min(...logs),hi=Math.max(...logs);
  for(const c of D.recs){const v=val(c),r=v>0&&hi>lo?(Math.log(v+1)-lo)/(hi-lo):0;
    const ov=Math.min(1,(c.tags||[]).slice(0,6).reduce((s,t)=>s+(D.tagW?.get(t)||0),0)/2);
    c.score=c.raw*(1+.6*ov)*(1-.85*pop*r)}
  D.recs.sort((a,b)=>b.score-a.score)}

async function topSongsFor(name,mbid){
  if(hasLbToken()&&mbid){try{const r=await lbTopRecordings(mbid);if(r.length)return r}catch(e){if(!hasLfm())throw e}}
  if(hasLfm()){const j=await lfm({method:'artist.gettoptracks',artist:name,limit:'40'});return [].concat(j?.toptracks?.track||[]).map(t=>({name:t.name,listeners:+t.listeners||0}))}
  throw new Error('Add your free ListenBrainz token on the Data tab to see top songs.');
}
async function unheard(){
  const favs=seedsFromHistory(15).filter(s=>IDX.art.has(s.k)),out=[];
  const tick=progress('Looking up the most-played songs of your favourites…',favs.length*2);
  for(const s of favs){s.info=await resolveArtist(s.k,s.name);tick()}
  await Promise.all(favs.map(async s=>{let list=[];try{list=await topSongsFor(s.name,s.info?.mbid)}catch(e){D.err=e.message}tick();
    const seen=new Set();const tr=list.filter(t=>{const n=normT(t.name);if(IDX.played.has(s.k+'|'+n)||seen.has(n))return false;seen.add(n);return true}).slice(0,4);
    if(tr.length)out.push({k:s.k,w:s.w,name:s.name,tracks:tr})}));
  D.unheard=out.sort((a,b)=>b.w-a.w);if(out.length)D.err='';
}
async function freshReleases(){
  const tick=progress('Fetching new and upcoming releases from ListenBrainz…',1);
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
  const hlLabel=()=>+prefs.hl>=10?'All years count equally':`Listening from ${prefs.hl} yr ago counts half`;
  const popLabel=()=>+prefs.pop<.15?'Popularity doesn\'t matter':+prefs.pop<.5?'Lean away from huge names':+prefs.pop<.8?'Favour smaller artists':'Dig deep underground';
  const now=Date.now(),redis=[...IDX.art].filter(([k,o])=>k!=='?'&&o.last<now-365*DAY).sort((x,y)=>y[1].ms-x[1].ms).slice(0,24);
  const all=agg(),oldT=[...all.T.values()].filter(o=>o.n>=10&&o.last<now-540*DAY&&!o.k.startsWith('?')).sort((a,b)=>b.n-a.n).slice(0,24);
  const shown=(D.recs||[]).filter(c=>!prefs.nopes.includes(c.name)&&!prefs.likes.includes(c.name)).slice(0,36);
  const canSongs=hasLbToken()||hasLfm();
  const modes=[['artists','New artists'],['releases','New releases'],['unheard','Unheard songs'],['redis','Rediscover']];
  main.innerHTML=`<section class="band"><div class="wrap">
    <h1>Find music no platform is pushing</h1>
    <p class="lede">Recommendations come from what real listeners play together on ListenBrainz${hasLfm()?' and Last.fm':''}, weighted by <em>your</em> merged history. No sponsored placements, no label deals, no “trending”. You set the dials.</p>
    <div class="chips scroll" style="margin-top:18px">${modes.map(([m,l])=>`<button class="${D.mode===m?'on':''}" data-run="${m}" ${D.busy?'disabled':''}>${l}</button>`).join('')}</div>
    ${D.busy?`<div class="prog" id="prog"><i></i></div><p class="note" id="phase">${esc(D.phase)}</p>`:''}
    ${D.err?`<p style="color:var(--am);font-weight:600">${esc(D.err)}</p>`:''}
    ${D.mode==='artists'||!D.mode?`<div class="ctl">
      <label class="f"><b>Freshness</b><input type="range" id="dHL" min="0.5" max="10" step="0.5" value="${prefs.hl}"><span id="dHLl">${hlLabel()}</span></label>
      <label class="f"><b>Popularity</b><input type="range" id="dPop" min="0" max="1" step="0.05" value="${prefs.pop}"><span id="dPopl">${popLabel()}</span></label>
      <label class="f"><b>Seed artists: <span id="dSl">${prefs.seeds}</span></b><input type="range" id="dS" min="10" max="80" step="5" value="${prefs.seeds}"><span>How many of your top artists to branch out from</span></label>
      <label class="f"><b>“Already know them” after <span id="dKl">${prefs.known}</span> plays</b><input type="range" id="dK" min="1" max="20" step="1" value="${prefs.known}"><span>Artists below this still count as new</span></label>
    </div>
    <details><summary>Exactly how the ranking works</summary><p class="note">1. Each artist in your history gets a weight: listening time, with older plays faded by the Freshness half-life. 2. Your top seed artists (plus anything you've saved) are matched to MusicBrainz IDs, then sent to ListenBrainz's similar-artists data${hasLfm()?' and Last.fm\'s':''}, which come from what people actually listen to back-to-back. 3. Each candidate scores Σ(seed weight × similarity)${hasLfm()?', averaged across the two sources':''}, so artists near several of your favourites rise. 4. Anything you've played at least the “already know” number of times, or marked “Not for me”, is removed. 5. A boost for sharing genres with your top artists, and a popularity penalty set by the dial, comparing listener counts on a log scale. The “because” line on each card shows which of your artists pulled it in.</p></details>`:''}
  </div></section>
  <section class="band" style="padding-top:0"><div class="wrap">${discoverResults(shown,redis,oldT,canSongs)}</div></section>`;
  const sl=(id,key,fn)=>{const el=$(id);if(el)el.oninput=e=>{prefs[key]=+e.target.value;fn&&fn();savePrefs()}};
  sl('#dHL','hl',()=>$('#dHLl').textContent=hlLabel());sl('#dS','seeds',()=>$('#dSl').textContent=prefs.seeds);sl('#dK','known',()=>$('#dKl').textContent=prefs.known);
  sl('#dPop','pop',()=>$('#dPopl').textContent=popLabel());const dp=$('#dPop');if(dp)dp.onchange=()=>{rescore();render()};
  $$('[data-run]').forEach(b=>b.onclick=()=>{const m=b.dataset.run;D.err='';
    if(m==='redis'||(m==='unheard'&&!canSongs)){D.mode=m;D.unheard=m==='unheard'?null:D.unheard;render();return}
    const have=(m==='artists'&&D.recs?.length)||(m==='releases'&&D.releases)||(m==='unheard'&&D.unheard?.length);
    if(have){D.mode=m;render()}else runDiscover(m)});
  const ag=$('#again');if(ag)ag.onclick=()=>runDiscover(D.mode);
  $$('[data-like]').forEach(b=>b.onclick=()=>{prefs.likes.push(b.dataset.like);savePrefs();toast('Saved '+b.dataset.like);render()});
  $$('[data-nope]').forEach(b=>b.onclick=()=>{prefs.nopes.push(b.dataset.nope);savePrefs();render()});
  $$('[data-unlike]').forEach(b=>b.onclick=()=>{prefs.likes=prefs.likes.filter(x=>x!==b.dataset.unlike);savePrefs();render()});
  $$('[data-tt]').forEach(b=>b.onclick=async()=>{b.disabled=true;const box=b.closest('.rec').querySelector('.ttb');box.innerHTML='<p class="note">Loading…</p>';
    try{const list=(await topSongsFor(b.dataset.tt,b.dataset.mbid||null)).slice(0,5);box.innerHTML='<ol class="tt">'+list.map(t=>`<li>${extLink(appleUrl(b.dataset.tt+' '+t.name),t.name)}</li>`).join('')+'</ol>'}
    catch(e){box.innerHTML=`<p class="note">${esc(e.message)}</p>`}});
  const cp=$('#copySaved');if(cp)cp.onclick=async()=>{try{await navigator.clipboard.writeText(prefs.likes.join('\n'));toast('Copied '+prefs.likes.length+' artists')}catch(e){toast('Copy failed')}};
}

function discoverResults(shown,redis,oldT,canSongs){
  const saved=prefs.likes.length?`<div class="card" style="margin-bottom:20px"><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center"><h2>Saved to check out (${prefs.likes.length})</h2><button class="sm" id="copySaved">Copy list</button></div>
    <p class="sub">Saved artists become seeds next time you search, and their new releases show up under New releases.</p><div class="chips">${prefs.likes.map(n=>`<span class="tag" style="font-size:14px;padding:4px 4px 4px 12px;display:inline-flex;gap:6px;align-items:center">${extLink(appleUrl(n),n)}<button class="sm" style="min-height:30px;padding:0 10px" data-unlike="${esc(n)}" aria-label="Remove ${esc(n)}">×</button></span>`).join('')}</div></div>`:'';
  const again=`<button class="sm" id="again" style="margin-bottom:14px">Refresh</button>`;
  if(D.mode==='redis')return saved+`<div class="cols"><div class="card"><h2>Artists you drifted from</h2><p class="sub">Heavy in your history, untouched for 12+ months.</p><ol class="rows">${redis.map(([k,o],i)=>`<li class="row"><span class="rk">${i+1}</span><div class="nm"><b>${extLink(appleUrl(aName(k)),aName(k))}</b><small>${fmtH(o.ms)} total · last ${esc(fmtD(o.last))}</small></div><span class="v">${o.years.size} yrs</span></li>`).join('')||'<li class="note">Nothing yet.</li>'}</ol></div>
    <div class="card"><h2>Songs you wore out, then lost</h2><p class="sub">10+ plays, nothing in the last 18 months.</p><ol class="rows">${oldT.map((o,i)=>`<li class="row"><span class="rk">${i+1}</span><div class="nm"><b>${extLink(appleUrl(aName(o.p.ak)+' '+o.p.k),o.p.k)}</b><small>${esc(aName(o.p.ak))} · last ${esc(fmtD(o.last))}</small></div><span class="v">${fmtN(o.n)}×</span></li>`).join('')||'<li class="note">Nothing yet.</li>'}</ol></div></div>`;
  if(D.mode==='unheard'){
    if(!canSongs&&!D.unheard)return saved+`<div class="card"><h2>Unheard songs needs a free ListenBrainz token</h2><p class="sub">ListenBrainz only serves “top songs for an artist” to signed-in apps. Copy your token from <a href="https://listenbrainz.org/settings/" target="_blank" rel="noopener">listenbrainz.org/settings</a> and paste it on the Data tab. It stays on this device.</p></div>`;
    if(D.unheard&&!D.unheard.length)return saved+again+'<p class="note">No unheard songs came back for your favourites this time.</p>';
    if(D.unheard)return saved+again+`<h2>Songs you've never played by artists you love</h2><p class="lede" style="margin-bottom:16px">Their most-played tracks that aren't anywhere in your history.</p><div class="recs">${D.unheard.map(u=>`<div class="card rec"><h3>${esc(u.name)}</h3><ol class="tt">${u.tracks.map(t=>`<li>${extLink(appleUrl(u.name+' '+t.name),t.name)}${t.listeners?` <span class="note">${fmtK(t.listeners)} listeners</span>`:''}</li>`).join('')}</ol></div>`).join('')}</div>`;
  }
  if(D.mode==='releases'&&D.releases){const R=D.releases;
    const item=r=>{const img=r.caa_id&&r.caa_release_mbid?`<img class="art" loading="lazy" alt="" src="https://coverartarchive.org/release/${esc(r.caa_release_mbid)}/${esc(r.caa_id)}-250.jpg" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'art'}))">`:'<div class="art"></div>';
      return `<div class="rel">${img}<div class="nm"><b>${extLink(appleUrl(r.artist_credit_name+' '+r.release_name),r.release_name)}</b><small>${esc(r.artist_credit_name)} · ${r.saved?'saved artist':fmtN(r.plays)+' plays by you'}</small></div><div style="text-align:right"><span class="pill">${esc(r.release_group_primary_type||'Release')}</span><div class="note" style="margin-top:4px;white-space:nowrap">${esc(new Date(r.release_date+'T12:00').toLocaleDateString(undefined,{month:'short',day:'numeric'}))}</div></div></div>`};
    return saved+again+`<div class="cols"><div class="card"><h2>Out now</h2><p class="sub">Released in the last 90 days by artists in your history.</p>${R.out.map(item).join('')||'<p class="note">Nothing from your artists in the last 90 days.</p>'}</div>
      <div class="card"><h2>Coming soon</h2><p class="sub">Announced releases ListenBrainz knows about.</p>${R.soon.map(item).join('')||'<p class="note">Nothing announced yet.</p>'}</div></div>
      <p class="note">Checked ${fmtN(R.total)} recent releases on ListenBrainz/MusicBrainz.</p>`;
  }
  if(D.mode==='artists'&&D.recs)return saved+`${D.tags.length?`<div style="margin-bottom:18px"><h3 style="margin-bottom:8px">Your sound, by genre tags</h3><div class="chips">${D.tags.map(([t])=>`<span class="tag" style="font-size:14px">${esc(t)}</span>`).join('')}</div></div>`:''}
    <div class="recs">${shown.map(c=>{const why=[...c.why].sort((a,b)=>b[1]-a[1]).slice(0,3).map(x=>`<b>${esc(x[0])}</b>`);
      const inf=c.info,meta=[inf?.type,inf?.country,inf?.begin&&('since '+inf.begin),inf?.dis].filter(Boolean).join(' · ');
      const url=c.mbid?`https://listenbrainz.org/artist/${c.mbid}/`:(c.lfUrl||appleUrl(c.name));
      const pop=c.lfListeners?fmtK(c.lfListeners)+' Last.fm listeners':c.lbUsers?fmtK(c.lbUsers)+' ListenBrainz listeners':'';
      return `<div class="card rec"><div class="top"><h3>${extLink(url,c.name)}</h3><span class="note" style="white-space:nowrap">${esc(pop)}</span></div>
      ${meta?`<p class="note" style="margin:0">${esc(meta)}</p>`:''}
      ${(c.tags||[]).length?`<div class="chips">${c.tags.slice(0,4).map(t=>`<span class="tag">${esc(t)}</span>`).join('')}</div>`:''}
      <p class="why" style="margin:0">Because you play ${why.length>1?why.slice(0,-1).join(', ')+' and '+why.at(-1):why[0]}${c.heard?` · you've played them ${c.heard}×`:''}</p>
      ${c.bio?`<p class="note" style="margin:0">${esc(c.bio)}</p>`:''}<div class="ttb"></div>
      <div class="acts"><a class="btn sm on" href="${appleUrl(c.name)}" target="_blank" rel="noopener">Apple Music ↗</a>${canSongs?`<button class="sm" data-tt="${esc(c.name)}" data-mbid="${esc(c.mbid||'')}">Top songs</button>`:''}<button class="sm" data-like="${esc(c.name)}">Save</button><button class="sm" data-nope="${esc(c.name)}">Not for me</button></div></div>`}).join('')}</div>
    <p class="note" style="margin-top:16px">Similarity from ${D.srcs.map(s=>s==='lb'?'ListenBrainz':'Last.fm').join(' + ')}; artist details from MusicBrainz.</p>`;
  return saved||'<p class="note">Pick a mode above. <b>New artists</b> branches out from your favourites; <b>New releases</b> shows what your artists just put out.</p>';
}
