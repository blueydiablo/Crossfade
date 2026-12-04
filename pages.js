'use strict';
/* Artist and album pages: everything about one artist or album in your history. */

const artistHref=k=>'#a/'+encodeURIComponent(k);
const albumHref=k=>'#al/'+encodeURIComponent(k);
const aLink=(k,text)=>k==='?'?esc(text??aName(k)):`<a class="lnk" href="${artistHref(k)}">${esc(text??aName(k))}</a>`;

/* viewArtist lives in artist.js */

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
