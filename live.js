'use strict';
/* Live: what's playing right now and today's numbers, updated while Crossfade is open.
   Spotify comes straight from Crossfade's server; Apple Music comes through ListenBrainz.
   Plays missed while the app was closed are caught up on open. */

const LIVE={now:null,since:0,last:null,tick:0,timer:null,err:'',friends:new Map(),polling:false,lastSync:0};
const SERVICE=[[/spotify/i,'Spotify'],[/soundcloud/i,'SoundCloud'],[/youtube/i,'YouTube'],[/apple|itunes|music\.app/i,'Apple Music'],[/tidal/i,'Tidal'],[/deezer/i,'Deezer'],[/bandcamp/i,'Bandcamp'],[/last\.?fm/i,'Last.fm'],[/plex|jellyfin|navidrome/i,'your library']];
function serviceOf(ai){const s=[ai?.music_service,ai?.music_service_name,ai?.origin_url,ai?.submission_client,ai?.media_player].filter(Boolean).join(' ');for(const [re,n] of SERVICE)if(re.test(s))return n;return ai?.submission_client||''}
function nowFromLB(l){const m=l?.track_metadata;if(!m?.track_name)return null;const ai=m.additional_info||{};
  return {a:m.artist_name,k:m.track_name,b:m.release_name||'',dur:+ai.duration_ms||(+ai.duration?ai.duration*1000:0)||0,via:serviceOf(ai),src:'ListenBrainz'}}
const nowKey=n=>n?normA(n.a)+'|'+normT(n.k):'';

async function livePoll(){
  if(!navigator.onLine){LIVE.err='';return} // the Offline pill says it; we resume on reconnect
  if(LIVE.polling&&Date.now()-LIVE.pollAt<30000)return; // a stuck check is abandoned after 30s
  LIVE.polling=true;LIVE.pollAt=Date.now();LIVE.tick++;
  if(USER&&PROFILE&&(!HUB.channel||(HUB.channel.state&&HUB.channel.state!=='joined'&&HUB.channel.state!=='joining'))){stopRealtime();startRealtime()}
  try{
    let now=null;
    if(USER&&PROFILE){pokeSpotify();await loadServerNow().catch(()=>{});now=freshServerNow();if(Date.now()-HUB.lastPull>120000){const n=await pullServerListens().catch(()=>0);if(n){rebuild();if(['now','overview'].includes(curView()))render()}}}
    if(!now&&prefs.lbUser){
      const j=await getJSON(`${LB}/user/${encodeURIComponent(prefs.lbUser)}/playing-now`,{gate:GATE.lb,headers:lbHeaders()});
      now=nowFromLB(j?.payload?.listens?.[0]);
    }
    if(USER&&PROFILE){const srv=freshServerNow();if(srv)now=srv} // direct Spotify wins, even if it arrived mid-poll
    const changed=nowKey(now)!==nowKey(LIVE.now);
    if(changed){if(LIVE.now)LIVE.last={...LIVE.now,ended:Date.now()};LIVE.now=now;LIVE.since=Date.now()}
    else if(now&&LIVE.now&&(now.via!==LIVE.now.via||now.src!==LIVE.now.src)){LIVE.now={...LIVE.now,...now};paintMini();if(curView()==='now')render()} // same song, better label (e.g. Spotify)
    // pull new finished listens when the song changes, and at least every minute
    if(prefs.lbUser&&(changed||Date.now()-LIVE.lastSync>60000)){
      LIVE.lastSync=Date.now();
      const r=await syncListenBrainz();
      if(r.added){rebuild();if(!['now','overview'].includes(curView())){paintMini();histMaybeRefresh()}else render()}
    }
    if(USER&&FR&&curView()==='now'&&LIVE.tick%2===0){await pollFriendsNow().catch(()=>{});paintFriendsNow()}
    LIVE.err='';
    if(changed){setAmbientFromNow();paintMini();if(curView()==='now')renderNowSmooth()}
    else{paintLiveTicks()}
  }catch(e){LIVE.err=e.status===404?'ListenBrainz user not found. Check the username on the Connections page.':!navigator.onLine||e.status===0?'':'Live updates hiccuped. Retrying automatically.'}
  finally{LIVE.polling=false}
}
function startLive(){
  stopLive();syncLbWatchSetting().catch(()=>{});if(!prefs.lbUser&&!USER)return;
  const go=()=>{if(document.visibilityState==='visible')livePoll()};
  go();LIVE.timer=setInterval(go,15000);
}
function stopLive(){clearInterval(LIVE.timer);LIVE.timer=null}
const curView=()=>{const h=decodeURIComponent((location.hash||'#now').slice(1));return h.split('/')[0]||'now'};

/* ---------- live numbers ---------- */
function startOfDay(t=Date.now()){const d=new Date(t);d.setHours(0,0,0,0);return d.getTime()}
function liveStats(){
  const today=agg({from:startOfDay()}),yest=agg({from:startOfDay()-DAY,to:startOfDay()});
  const days=new Set();for(let i=P.length-1;i>=0&&P[i].t>Date.now()-400*DAY;i--)days.add(startOfDay(P[i].t));
  let streak=0,d=startOfDay();if(!days.has(d))d-=DAY;while(days.has(d)){streak++;d-=DAY}
  const nowMs=LIVE.now?Math.min(Date.now()-LIVE.since,LIVE.now.dur||Infinity):0;
  return {mins:(today.ms+nowMs)/6e4,plays:today.n,yMins:yest.ms/6e4,streak,topA:topN(today.A,'ms',1,true)[0]};
}
function paintLiveTicks(){
  const s=liveStats(),m=$('#liveMins');if(m)m.textContent=fmtN(s.mins);
  const pr=$('#nowProg');if(pr&&LIVE.now?.dur){const f=Math.min(1,(Date.now()-LIVE.since)/LIVE.now.dur);pr.style.width=(f*100).toFixed(1)+'%';
    const el=$('#nowElapsed');if(el){const sec=Math.round(Math.min(Date.now()-LIVE.since,LIVE.now.dur)/1000);el.textContent=Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0')}}
}
setInterval(()=>{if(LIVE.now&&curView()==='now')paintLiveTicks()},1000);

/* ---------- ambient art + palette ---------- */
let AMB={key:'',url:''};
async function setAmbient(kind,artist,second){
  if(prefs.liquid===false){clearAmbient();return}
  const key=kind+'|'+artist+'|'+second;if(AMB.key===key)return;AMB.key=key;
  let u=await artUrl(kind,artist,second).catch(()=>null);
  if(!u&&kind!=='a')u=await artUrl('a',artist,'').catch(()=>null);
  if(AMB.key!==key)return;
  const wrap=$('#ambient');if(!wrap)return;
  if(!u){clearAmbient();return}
  if(u===AMB.url)return;AMB.url=u;
  const layer=document.createElement('i');layer.style.backgroundImage=`url("${u.replace(/"/g,'%22')}")`;
  const img=new Image();img.referrerPolicy='no-referrer';img.onload=()=>{wrap.appendChild(layer);requestAnimationFrame(()=>layer.classList.add('on'));
    [...wrap.children].slice(0,-1).forEach(old=>{old.classList.remove('on');setTimeout(()=>old.remove(),1600)})};img.src=u;
  samplePalette(/^(data:|blob:|\/)/.test(u)||u.startsWith(location.origin)?u:FN_BASE+'/spotify-sync?img='+encodeURIComponent(u));
}
function clearAmbient(){AMB={key:'',url:''};const w=$('#ambient');if(w)[...w.children].forEach(o=>{o.classList.remove('on');setTimeout(()=>o.remove(),1600)});resetPalette()}
function setAmbientFromNow(){
  const n=LIVE.now||LIVE.last||(P.length?{a:P.at(-1).a,k:P.at(-1).k,b:P.at(-1).b}:null);
  if(!n||!n.a){clearAmbient();return}
  if(n.b)setAmbient('al',n.a,n.b);else setAmbient('t',n.a,n.k);
}
function resetPalette(){const r=document.documentElement.style;r.removeProperty('--live');r.removeProperty('--live2');r.removeProperty('--live3');document.documentElement.classList.remove('has-live')}
function samplePalette(u){
  const img=new Image();img.crossOrigin='anonymous';img.referrerPolicy='no-referrer';
  img.onload=()=>{try{
    const c=document.createElement('canvas');c.width=c.height=36;const x=c.getContext('2d');x.drawImage(img,0,0,36,36);
    const d=x.getImageData(0,0,36,36).data,bins=Array.from({length:12},()=>({w:0,r:0,g:0,b:0}));
    for(let i=0;i<d.length;i+=4){const r=d[i],g=d[i+1],b=d[i+2],mx=Math.max(r,g,b),mn=Math.min(r,g,b),s=mx?(mx-mn)/mx:0,v=mx/255;
      if(v<.15)continue;let h=0;if(mx!==mn){h=mx===r?(g-b)/(mx-mn):mx===g?2+(b-r)/(mx-mn):4+(r-g)/(mx-mn);h=(h*60+360)%360}
      const bin=bins[Math.floor(h/30)%12],wt=s*s*v+.02;bin.w+=wt;bin.r+=r*wt;bin.g+=g*wt;bin.b+=b*wt}
    const top=bins.map((b,i)=>({...b,i})).filter(b=>b.w>0).sort((a,b)=>b.w-a.w);if(!top.length)return;
    // a black-and-white or grey cover has no real colour: keep the vibe colours
    {const t=top[0],rr=t.r/t.w,gg=t.g/t.w,bb=t.b/t.w,mx=Math.max(rr,gg,bb),mn=Math.min(rr,gg,bb);if(!mx||(mx-mn)/mx<.2){resetPalette();return}}
    const col=b=>vivid(b.r/b.w,b.g/b.w,b.b/b.w),a=col(top[0]),b2=top.find(t=>Math.min(Math.abs(t.i-top[0].i),12-Math.abs(t.i-top[0].i))>=2)||top[1]||top[0];
    const far=(t,u)=>Math.min(Math.abs(t.i-u.i),12-Math.abs(t.i-u.i));
    const b3=top.find(t=>t!==b2&&far(t,top[0])>=2&&far(t,b2)>=2)||top.find(t=>t!==top[0]&&t!==b2);
    const r=document.documentElement.style;r.setProperty('--live',a);r.setProperty('--live2',col(b2));
    const c3=b3?col(b3):a.replace(/(\d+)%\)$/,(m,l)=>Math.max(40,l-22)+'%)');
    r.setProperty('--live3',c3);document.documentElement.classList.add('has-live');
  }catch(e){/* image not shareable: keep the vibe colours */}};
  img.src=u;
}
function vivid(r,g,b){ // keep the cover's own hue and saturation; only lift the lightness so it reads on black
  r/=255;g/=255;b/=255;const mx=Math.max(r,g,b),mn=Math.min(r,g,b);let h=0,s=0,l=(mx+mn)/2;
  if(mx!==mn){const d=mx-mn;s=l>.5?d/(2-mx-mn):d/(mx+mn);h=mx===r?(g-b)/d+(g<b?6:0):mx===g?(b-r)/d+2:(r-g)/d+4;h*=60}
  return `hsl(${Math.round(h)} ${Math.round(Math.max(.35,s)*100)}% ${Math.round(Math.max(.62,Math.min(.78,l))*100)}%)`;
}

/* ---------- mini player (shown on every screen except Now) ---------- */
function paintMini(){
  document.documentElement.classList.toggle('is-playing',!!LIVE.now);
  const tape=document.querySelector('.tape');if(tape&&LIVE.now)tape.innerHTML=platOf(LIVE.now)==='spotify'?'SIDE A<span class="tape-plat"> · SPOTIFY</span>':'SIDE B<span class="tape-plat"> · APPLE<span class="tape-long"> MUSIC</span></span>';
  const el=$('#mini');if(!el)return;const n=LIVE.now;
  if(!n||curView()==='now'){el.hidden=true;document.body.classList.remove('has-mini');return}
  el.hidden=false;document.body.classList.add('has-mini');el.innerHTML=`<a href="#now" style="--plat:${({spotify:'var(--sp)',apple:'var(--am)'})[platOf(n)]||'var(--acc)'}">${n.b?albumArt(n.a,n.b,'sm'):artTile('t',n.a,n.k,'sm')}<span class="mi"><b>${esc(n.k)}</b><small>${esc(n.a)}</small></span><span class="eq" aria-label="Playing now"><i></i><i></i><i></i></span></a>`;
  hydrateArt(el);
}

/* ---------- friends listening now ---------- */
async function pollFriendsNow(){
  if(!FR?.friends?.length)return;
  await Promise.allSettled([loadFriendsNow(),loadFriendsLast()]); // Crossfade's server knows both Spotify and Apple Music
  // ListenBrainz only as a backup, for friends the server has nothing fresh for
  await Promise.all(FR.friends.filter(f=>f.summary?.lb&&!rowNow(LIVE.friends.get(f.id)?.row)).map(async f=>{
    try{const j=await getJSON(`${LB}/user/${encodeURIComponent(f.summary.lb)}/playing-now`,{gate:GATE.lb});
      const e=LIVE.friends.get(f.id)||{};LIVE.friends.set(f.id,{...e,lb:nowFromLB(j?.payload?.listens?.[0]),lbAt:Date.now()})}catch(e){}
  }));
}
// what a friend is playing right now, judged fresh at the moment it's shown
function friendNow(id){const e=LIVE.friends.get(id);if(!e)return null;return rowNow(e.row)||(e.lb&&Date.now()-(e.lbAt||0)<180000?e.lb:null)}
