'use strict';
/* Artist and album pages: everything about one artist or album in your history. */

const artistHref=k=>'#a/'+encodeURIComponent(k);
const albumHref=k=>'#al/'+encodeURIComponent(k);
const aLink=(k,text)=>k==='?'?esc(text??aName(k)):`<a class="lnk" href="${artistHref(k)}">${esc(text??aName(k))}</a>`;

function viewArtist(k){
  const o=IDX.art.get(k);
  if(!o){main.innerHTML=`<section class="band"><div class="wrap"><h1>${esc(aName(k))}</h1><p class="lede">Not in your history yet.</p><p><a class="btn" href="${appleUrl(aName(k))}" target="_blank" rel="noopener">Open in ${esc(playerName())} ↗</a></p></div></section>`;return}
  const name=aName(k),a=agg({ak:k}),songs=topN(a.T,'n',15),albums=topN(a.B,'ms',12);
  const rank=[...IDX.art.entries()].filter(([x])=>x!=='?').sort((x,y)=>y[1].ms-x[1].ms).findIndex(([x])=>x===k)+1;
  const yr=new Map();for(const p of P)if(p.ak===k){const y=new Date(p.t).getFullYear();let v=yr.get(y);if(!v)yr.set(y,v={S:0,A:0,X:0,B:0,t:0});v[p.s]+=msOf(p);v.t+=msOf(p)}
  const peak=[...yr].sort((x,y)=>y[1].t-x[1].t)[0],ym=Math.max(1,...[...yr.values()].map(v=>v.t));
  const years=[];for(let y=new Date(o.first).getFullYear();y<=IDX.years.at(-1);y++)years.push(y);
  const info=MBINFO.get(k),meta=[info?.type,info?.country,info?.begin&&'since '+info.begin,GENRE.get(k)].filter(Boolean).join(' · ');
  main.innerHTML=`<section class="band hero-band"><div class="wrap hero">
    ${artistArt(k,'xl')}
    <div><p class="note" style="margin:0">Artist${rank?` · #${rank} all-time`:''}</p><h1>${esc(name)}</h1>${meta?`<p class="note" id="ameta" style="margin:6px 0 0">${esc(meta)}</p>`:'<p class="note" id="ameta" style="margin:6px 0 0"></p>'}
      <div class="tiles" style="margin-top:16px">
        <div class="tile"><small>Plays</small><strong>${fmtN(o.n)}</strong></div>
        <div class="tile"><small>Time</small><strong>${fmtH(o.ms)}</strong></div>
        <div class="tile"><small>First play</small><strong>${esc(fmtD(o.first))}</strong></div>
        <div class="tile"><small>Peak year</small><strong>${peak?peak[0]:'—'}</strong></div>
      </div>
      <div class="segs" style="height:8px;margin-top:14px">${segs({src:a.bySrc},a.ms)}</div>${legend()}
      <p class="chips" style="margin-top:14px"><a class="btn on sm" href="${appleUrl(name)}" target="_blank" rel="noopener">Open in ${esc(playerName())} ↗</a><a class="btn sm" href="#explore">Back to Explore</a></p></div>
  </div></section>
  <section class="band" style="padding-top:0"><div class="wrap cols">
    <div class="card"><h2>Your top songs</h2><p class="sub">Everything you've played by ${esc(name)}, most-played first.</p>
      <ol class="rows">${songs.map((s,i)=>`<li class="row art-row"><span class="rk">${i+1}</span>${albumArt(name,s.p.b,'sm')}<div class="nm"><b>${extLink(appleUrl(name+' '+s.p.k),s.p.k)}</b><small>${esc(s.p.b||'')}</small></div><span class="v hv"><span>${fmtN(s.n)}×<small>last ${esc(fmtD(s.last))}</small></span>${bmBtn(name,s.p.k,s.p.b,'',name+' page')}</span></li>`).join('')}</ol></div>
    <div class="card"><h2>Every year</h2><p class="sub">How much ${esc(name)} you played, by source.</p>
      ${years.map(y=>{const v=yr.get(y);return `<div class="yrow"><span>${y}</span><div class="segs" style="margin:0;height:10px;background:transparent">${v?['S','A'].map(s=>v[s]?`<i style="width:${v[s]/ym*100}%;background:${SRC[s].c}"></i>`:'').join(''):''}</div><span class="v">${v?fmtH(v.t):''}</span></div>`}).join('')}</div>
    ${albums.length?`<div class="card" style="grid-column:1/-1"><h2>Albums</h2><div class="covers">${albums.map(b=>`<a class="cover" href="${albumHref(b.k)}">${albumArt(name,b.p.b,'fill')}<b>${esc(b.p.b)}</b><small>${fmtN(b.n)} plays · ${fmtH(b.ms)}</small></a>`).join('')}</div></div>`:''}
    <div class="card"><h2>Similar artists</h2><p class="sub">From what ListenBrainz listeners play alongside ${esc(name)}.</p><div id="sim"><p class="note">Looking them up…</p></div></div>
    <div class="card"><h2>New from ${esc(name)}</h2><p class="sub">Releases in the last 90 days or coming soon.</p><div id="arel"><p class="note">Checking…</p></div></div>
  </div></section>`;
  hydrateArt(main);
  (async()=>{
    const inf=await resolveArtist(k,name);const el=$('#ameta');
    const g=await artistGenre(k,name).catch(()=>'');
    if(el&&location.hash===artistHref(k))el.textContent=[inf?.type,inf?.country,inf?.begin&&'since '+inf.begin,g,...(inf?.tags||[]).slice(0,3)].filter(Boolean).filter((x,i,arr)=>arr.indexOf(x)===i).join(' · ');
    const box=$('#sim');if(!box)return;
    if(!inf?.mbid){box.innerHTML='<p class="note">Couldn\'t match this artist on MusicBrainz.</p>'}
    else{let list=[];try{list=await labsSimilar(inf.mbid)}catch(e){try{list=await lbRadioSimilar(inf.mbid)}catch(e2){}}
      if(!$('#sim'))return;
      box.innerHTML=list.length?`<ol class="rows">${list.slice(0,12).map(c=>{const ck=normA(c.name),mine=IDX.art.get(ck);
        return `<li class="row art-row"><span class="rk"></span>${artTile('a',c.name,'','sm',true)}<div class="nm"><b>${mine?aLink(ck,c.name):extLink(appleUrl(c.name),c.name)}</b><small>${mine?fmtN(mine.n)+' plays by you':'New to you'}</small></div><span class="v">${mine?'':'<span class="pill">new</span>'}</span></li>`}).join('')}</ol>`:'<p class="note">ListenBrainz has no similarity data for this artist yet.</p>';
      hydrateArt(box)}
    const rb=$('#arel');if(!rb)return;
    try{const rel=await lbFreshReleases();const mine=rel.filter(r=>(inf?.mbid&&(r.artist_mbids||[]).includes(inf.mbid))||normA(r.artist_credit_name)===k);
      rb.innerHTML=mine.length?mine.map(releaseRow).join(''):'<p class="note">Nothing new in the last 90 days.</p>'}catch(e){rb.innerHTML='<p class="note">Couldn\'t reach ListenBrainz.</p>'}
  })();
}

function releaseRow(r){
  const img=r.caa_id&&r.caa_release_mbid?`<span class="art md has" style="background-image:url('https://coverartarchive.org/release/${esc(r.caa_release_mbid)}/${esc(r.caa_id)}-250.jpg')"></span>`:albumArt(r.artist_credit_name,r.release_name,'md');
  return `<div class="rel">${img}<div class="nm"><b>${extLink(appleUrl(r.artist_credit_name+' '+r.release_name),r.release_name)}</b><small>${esc(r.artist_credit_name)}</small></div><div style="text-align:right"><span class="pill">${esc(r.release_group_primary_type||'Release')}</span><div class="note" style="margin-top:4px;white-space:nowrap">${esc(new Date(r.release_date+'T12:00').toLocaleDateString(undefined,{month:'short',day:'numeric'}))}</div></div></div>`;
}

function viewAlbum(key){
  const [ak]=key.split('|');const all=agg({ak}),b=all.B.get(key);
  if(!b){main.innerHTML=`<section class="band"><div class="wrap"><h1>Album not found</h1><p><a href="#explore">Back to Explore</a></p></div></section>`;return}
  const name=aName(ak),album=b.p.b,tracks=[...all.T.values()].filter(t=>strip(t.p.b)===strip(album)).sort((x,y)=>y.n-x.n);
  main.innerHTML=`<section class="band hero-band"><div class="wrap hero">
    ${albumArt(name,album,'xl')}
    <div><p class="note" style="margin:0">Album · ${aLink(ak)}</p><h1>${esc(album)}</h1>
      <div class="tiles" style="margin-top:16px"><div class="tile"><small>Plays</small><strong>${fmtN(b.n)}</strong></div><div class="tile"><small>Time</small><strong>${fmtH(b.ms)}</strong></div>
        <div class="tile"><small>First</small><strong>${esc(fmtD(b.first))}</strong></div><div class="tile"><small>Last</small><strong>${esc(fmtD(b.last))}</strong></div></div>
      <p class="chips" style="margin-top:14px"><a class="btn on sm" href="${appleUrl(name+' '+album)}" target="_blank" rel="noopener">Open in ${esc(playerName())} ↗</a></p></div>
  </div></section>
  <section class="band" style="padding-top:0"><div class="wrap"><div class="card"><h2>Songs you've played</h2>
    <ol class="rows">${tracks.map((t,i)=>`<li class="row"><span class="rk">${i+1}</span><div class="nm"><b>${extLink(appleUrl(name+' '+t.p.k),t.p.k)}</b><small>first ${esc(fmtD(t.first))} · last ${esc(fmtD(t.last))}</small><div class="segs">${segs(t,tracks[0].ms)}</div></div><span class="v">${fmtN(t.n)}×<small>${fmtH(t.ms)}</small></span></li>`).join('')}</ol></div></div></section>`;
  hydrateArt(main);
}
