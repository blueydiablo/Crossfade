'use strict';
/* Now: the home screen. What's playing, today's numbers ticking up, recent plays, friends listening right now. */

/* ---------- Aura: the Now page takes on the vibe of the song ---------- */
// A rough read from the artist's genre: how lively the page moves, and a few mood words. Colours come from the cover.
const VIBES=[ // most specific first
  [/metal|hardcore|grindcore|thrash/,.95,'Heavy · loud · relentless'],
  [/shoegaze|dream|bedroom|lo.?fi|chill|slowcore/,.3,'Hazy · soft · dreamy'],
  [/edm|house|techno|dance|electro|drum|bass|trance|garage|dubstep|club/,.9,'Euphoric · pulsing · late-night'],
  [/hip.?hop|rap|trap|drill|grime/,.8,'Heavy · confident · head-nod'],
  [/art rock|art pop|alternative|indie|post-punk/,.55,'Moody · textured · wandering'],
  [/punk|rock|grunge|emo/,.75,'Loud · raw · restless'],
  [/r&b|soul|funk/,.55,'Smooth · warm · slow-burn'],
  [/folk|country|americana|singer|songwriter|acoustic/,.4,'Warm · earthy · storytelling'],
  [/jazz|blues|bossa/,.4,'Loose · smoky · after-hours'],
  [/classical|ambient|soundtrack|score|new age|piano|orchestral/,.2,'Still · spacious · cinematic'],
  [/k-?pop|pop|disco|latin|reggaeton|afrobeats?/,.7,'Bright · catchy · glossy']];
const vibeOf=g=>{const s=String(g||'').toLowerCase();for(const [re,e,w] of VIBES)if(re.test(s))return {e,words:w,genre:g};return {e:.5,words:'Somewhere in between',genre:g||''}};
let AURA={key:'',vibe:null};
function applyAuraMotion(v){const r=document.documentElement.style,e=v?.e??.5;
  r.setProperty('--aura-drift',(22-e*13).toFixed(1)+'s');r.setProperty('--aura-beat',(1.6-e*1.05).toFixed(2)+'s')}
async function loadVibe(t){
  const k=normA(t.a),key=k;if(AURA.key===key&&AURA.vibe)return AURA.vibe;
  AURA.key=key;AURA.vibe=null;
  let g=GENRE.get(k);if(g===undefined)g=await artistGenre(k,t.a).catch(()=>'');
  const tags=(MBINFO.get(k)?.tags||[]).join(' ');
  const v=vibeOf(g||tags);if(!g&&tags)v.genre=tags.split(' ')[0];
  if(AURA.key!==key)return null;AURA.vibe=v;applyAuraMotion(v);
  return v;
}
// When the song changes on the Now page, the old cover drifts out before the new one floats in.
let NOWKEY='',swapT=0;
function renderNowSmooth(){
  if(curView()!=='now'){render();return}
  const band=$('.now-band');
  if(!band||matchMedia('(prefers-reduced-motion: reduce)').matches){render();return}
  band.classList.add('np-leave');clearTimeout(swapT);swapT=setTimeout(render,420);
}

/* ---------- Today: the numbers under the song ---------- */
function todayPanel(s){
  const now=new Date(),wd=now.toLocaleDateString(undefined,{weekday:'long'}),hrNow=now.getHours();
  const usualTxt=s.usual>6e4&&now-startOfDay()>36e5?(r=>`<span class="td-delta ${r>=0?'up':'down'}">${r>=0?'↑':'↓'} ${Math.abs(Math.round(r*100))}%</span> vs a usual ${esc(wd)}`)(s.ms/s.usual-1)
    :s.ms&&!s.usual?`More than a usual ${esc(wd)}`:'';
  const hm=Math.max(...s.hours,1);
  const bars=s.hours.map((v,h)=>`<i class="${h===hrNow?'now':h>hrNow?'later':''}" style="height:${v?Math.max(12,Math.round(v/hm*100)):4}%" title="${h}:00"></i>`).join('');
  const top=s.topA,tn=top?aName(top.k):'';
  const mini=[];
  if(s.fresh.length)mini.push(`<div class="td-mini"><small>New to you today</small><b>${s.fresh.length} new artist${s.fresh.length===1?'':'s'}</b><span>${s.fresh.slice(0,3).map(k=>aLink(k)).join(', ')}${s.fresh.length>3?' and more':''}</span></div>`);
  if(s.otd)mini.push(`<div class="td-mini otd"><small>On this day · ${s.otd.year}</small><b>${aLink(s.otd.k)}</b><span>${s.otd.y} year${s.otd.y===1?'':'s'} ago today, ${fmtH(s.otd.ms)} of them</span></div>`);
  if(s.rep&&(!s.topSong||normT(s.rep.p.k)!==normT(s.topSong.p.k)))mini.push(`<div class="td-mini"><small>On repeat</small><b>${esc(s.rep.p.k)}</b><span>${fmtN(s.rep.n)} plays today · ${aLink(s.rep.p.ak)}</span></div>`);
  const sp=s.split.S+s.split.A;
  if(sp)mini.push(`<div class="td-mini"><small>Today on</small><div class="td-split"><i style="width:${s.split.S/sp*100}%;background:var(--sp)"></i><i style="width:${s.split.A/sp*100}%;background:var(--am)"></i></div><span>Spotify ${Math.round(s.split.S/sp*100)}% · Apple Music ${Math.round(s.split.A/sp*100)}%</span></div>`);
  return `<div class="np-tiles today">
    <div class="td-main">
      <div class="td-card td-time"><small>Today</small>
        <strong><span id="liveMins">${fmtN(s.mins)}</span><em> min</em></strong>
        <span class="td-sub">${fmtN(s.plays)} play${s.plays===1?'':'s'} · ${fmtN(s.songs)} song${s.songs===1?'':'s'} · ${fmtN(s.artists)} artist${s.artists===1?'':'s'}</span>
        <div class="td-hours" aria-label="When you listened today">${bars}</div>
        <span class="td-sub">${usualTxt||(s.yMins?`${fmtN(s.yMins)} min yesterday`:'&nbsp;')}</span></div>
      <div class="td-card td-streak"><small>Streak</small>
        <strong>${s.streak}<em> day${s.streak===1?'':'s'}</em></strong>
        <div class="td-week">${s.week.map(w=>`<span class="${w.on?'on':''}${w.today?' td':''}"><i></i>${esc(w.label)}</span>`).join('')}</div>
        <span class="td-sub">${s.best>s.streak?`Best ever: ${fmtN(s.best)} days`:s.streak?'Your best streak yet':'Play something to start one'}</span></div>
      <div class="td-card td-top"><small>Top today</small>
        ${top?`<div class="td-art">${artistArt(top.k,'md')}<div><b class="fitname" style="--len:${Math.max(4,tn.length)}">${aLink(top.k)}</b>
          <span class="td-sub">${fmtH(top.ms)} · ${Math.round(s.topShare*100)}% of today</span></div></div>
          ${s.topSong&&s.topSong.n>1?`<span class="td-sub td-song">On repeat: “${esc(s.topSong.p.k)}” ×${s.topSong.n}</span>`:''}`:'<strong>—</strong><span class="td-sub">Nothing yet today</span>'}</div>
    </div>
    ${mini.length?`<div class="td-more">${mini.join('')}</div>`:''}
  </div>`;
}

const ago=t=>{const s=(Date.now()-t)/1000;if(s<60)return 'just now';if(s<3600)return Math.round(s/60)+' min ago';if(s<86400)return Math.round(s/3600)+' h ago';return fmtDay(t)};
const clock=t=>new Date(t).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
const fmtDur=ms=>{const s=Math.round(ms/1000);return Math.floor(s/60)+':'+String(s%60).padStart(2,'0')};

function liveSourcesCard(){
  // green = connected (not "played something lately"); the line underneath says when the last play came in
  const seen=new Map();for(let i=P.length-1;i>=0&&P[i].t>Date.now()-60*DAY;i--){const v=P[i].v||(P[i].s==='A'?'Apple Music':P[i].s==='S'?'Spotify':'');if(v&&!seen.has(v))seen.set(v,P[i].t)}
  const sp=HUB.spotify,ap=HUB.apple;
  const spOn=!!USER&&!!(sp||prefs.spotifyLinked),spBad=sp?.status==='reconnect';
  const apOn=!!USER&&(CFG.appleDirect?!!(ap||prefs.appleLinked):!!prefs.lbUser),apBad=CFG.appleDirect&&ap?.status==='reconnect';
  const spLast=seen.get('Spotify')||(sp?.last_played_at?Date.parse(sp.last_played_at):0);
  const apLast=seen.get('Apple Music')||(RAW.B.length?RAW.B.at(-1).t:0);
  const row=(name,on,bad,last,how)=>`<li class="src-row ${on&&!bad?'ok':''} ${bad?'warn':''}"><span class="dot"></span><div><b>${esc(name)}</b><small>${bad?'Needs reconnecting on the Connections page':on?`Connected${last?` · last play ${esc(ago(last))}`:' · waiting for your first play'}`:how}</small></div></li>`;
  return `<div class="card" id="liveSrc"><h2>Live sources</h2><p class="sub">Plays stream in by themselves once connected.</p><ul class="src-list">
    ${row('Spotify',spOn,spBad,spLast,USER?'Not connected yet.':'Sign in, then connect.')}
    ${row('Apple Music',apOn,apBad,apLast,USER?(CFG.appleDirect?'Not connected yet.':'Set up FastScrobbler on the Connections page.'):'Sign in, then connect.')}
  </ul><p class="chips" style="margin-top:14px"><a class="btn on" href="#connect">Manage connections</a></p>${LIVE.err?`<p class="err">${esc(LIVE.err)}</p>`:''}</div>`;
}

function viewNow(){
  const n=LIVE.now,last=n?null:(LIVE.last||(P.length?{a:P.at(-1).a,k:P.at(-1).k,b:P.at(-1).b,ended:P.at(-1).t,via:P.at(-1).v||SRC[P.at(-1).s].n}:null));
  const t=n||last,s=liveStats();
  const recent=P.slice(-24).reverse();
  const cover=t?(t.b?albumArt(t.a,t.b,'np',t.k):artTile('t',t.a,t.k,'np')):'<span class="art np"><i>♪</i></span>';
  const ak=t?normA(t.a):null,known=ak&&IDX?.art.get(ak);
  const key=t?normA(t.a)+'|'+normT(t.k):'',entering=key!==NOWKEY&&NOWKEY!=='';NOWKEY=key;
  document.documentElement.classList.toggle('np-song',!!t);
  const v=t&&AURA.key===ak?AURA.vibe:null;
  main.innerHTML=`<section class="band now-band${entering?' np-enter':''}"><div class="wrap now">
    <div class="np-cover">${cover}</div>
    <div class="np-meta" style="--plat:${t?({spotify:'var(--sp)',apple:'var(--am)'})[platOf(t)]||'var(--acc)':'var(--acc)'}">
      <p class="np-status">${n?`<span class="eq"><i></i><i></i><i></i></span>Now playing · ${esc(openNameFor(n))}`:t?`Last played ${esc(ago(t.ended))}${t.via?` · ${esc(t.via)}`:''}`:'Nothing playing yet'}</p>
      <h1 class="np-title">${t?esc(t.k):(USER||prefs.lbUser)?'Press play anywhere':'Connect a live source'}</h1>
      <p class="np-artist">${t?artistLinkAny(t.a)+(t.b?` <span>· ${esc(t.b)}</span>`:''):(USER||prefs.lbUser)?'Crossfade is listening. Start a song on any connected service.':'Connect a service to stream your plays in live.'}</p>
      ${n?.dur?`<div class="np-bar"><i id="nowProg"></i></div><p class="np-time"><span id="nowElapsed">0:00</span><span>${fmtDur(n.dur)}</span></p>`:''}
      ${t?`<p class="chips"><a class="btn on" href="${openUrlFor(t,t.a+' '+t.k)}" target="_blank" rel="noopener">Open in ${esc(openNameFor(t))} ↗</a>${bmBtn(t.a,t.k,t.b,openNameFor(t),n?'Now playing':'Recent plays').replace('class="bm','class="bm big')}${known?`<a class="btn" href="${artistHref(ak)}">${esc(t.a)}</a>`:''}</p>`:''}
    </div>
    ${todayPanel(s)}
  </div></section>
  <section class="band" style="padding-top:0"><div class="wrap cols">
    <div class="card tracklist"><h2>Tracklist <small>RECENT PLAYS</small></h2>${recent.length?`<ol class="rows">${recent.map(p=>`<li class="row art-row"><span class="rk tiny" style="--c:${SRC[p.s].c}">${p.t>startOfDay()?esc(clock(p.t)):esc(new Date(p.t).toLocaleDateString(undefined,{month:'short',day:'numeric'}))}</span>${songArt(p.a,p.k,p.b)}<div class="nm"><b>${extLink(openUrlFor(p,p.a+' '+p.k),p.k)}</b><small>${aLink(p.ak,p.a)}${p.v?` · ${esc(p.v)}`:''}</small></div><span class="v"><span class="src-tag" style="--c:${SRC[p.s].c}" title="${SRC[p.s].n}">${({S:'SP',A:'AM',B:'LB',X:'CF'})[p.s]||''}</span>${bmBtn(p.a,p.k,p.b,SRC[p.s].n,'Recent plays')}</span></li>`).join('')}</ol><a class="tl-more" href="#history">Full history →</a>`:'<p class="note">Your plays will show up here.</p>'}</div>
    <div style="display:grid;gap:clamp(16px,3vw,40px);align-content:start">
      ${USER&&PROFILE?`<div class="card"><h2>Friends listening now</h2><div id="frNow"><p class="note">Checking…</p></div></div>`:''}
      ${liveSourcesCard()}
    </div>
  </div></section>`;
  hydrateArt(main);paintLiveTicks();
  if(t){if(v)applyAuraMotion(v);else loadVibe(t).catch(()=>{});if(typeof warmArtist==='function'){warmArtist(t.a);if(s.topA)warmArtist(aName(s.topA.k))}}
  if(USER&&PROFILE)(async()=>{try{if(!FR)await loadFriends();await Promise.allSettled([pollFriendsNow(),loadFriendsLast()]);paintFriendsNow()}catch(e){const b=$('#frNow');if(b)b.innerHTML='<p class="note">Couldn\'t load friends.</p>'}})();
}
function paintFriendsNow(){
  const box=$('#frNow');if(!box||!FR)return;
  const list=FR.friends.map(f=>({f,l:{now:friendNow(f.id),last:friendLast(f.id)}})).sort((a,b)=>(b.l.now?1:0)-(a.l.now?1:0)||(b.l.last?.t||0)-(a.l.last?.t||0));
  if(!list.length){box.innerHTML='<p class="note">Add friends on the Friends tab to see what they\'re playing.</p>';return}
  box.innerHTML=`<ol class="rows">${list.map(({f,l})=>{const nm=f.profile.display_name||f.profile.username,n=l?.now;
    return `<li class="row art-row"><span class="rk"></span>${n?(n.b?albumArt(n.a,n.b,'sm'):artTile('t',n.a,n.k,'sm')):avatarOf(f.profile,f.summary,'sm')}<div class="nm"><b><a class="lnk" href="#f/${encodeURIComponent(f.profile.username)}">${esc(nm)}</a></b>${n?`<small>${esc(n.k)} · ${artistLinkAny(n.a)}</small>`:(x=>x?.k?`<small class="fl-song">${esc(x.k)} · ${artistLinkAny(x.a)}</small><small class="fl-when">Last played ${esc(ago(x.t))}</small>`:'<small>Nothing played yet</small>')(l.last)}</div><span class="v">${n?'<span class="eq"><i></i><i></i><i></i></span>':l.last?.k?(/spotify/i.test(l.last.v)?'<span class="src-tag" style="--c:var(--sp)">SP</span>':/apple/i.test(l.last.v)?'<span class="src-tag" style="--c:var(--am)">AM</span>':'')+bmBtn(l.last.a,l.last.k,l.last.b,l.last.v,nm+'\'s plays'):''}</span></li>`}).join('')}</ol>`;
  hydrateArt(box);
}
