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
// Today's numbers. The heavy parts (streaks, your usual day, this day in past years) are worked out
// once a minute or when a play arrives; only the minutes counter ticks every second.
let TS={key:'',v:null};
function dayStats(){
  const now=Date.now(),sod=startOfDay(),key=P.length+'|'+Math.floor(now/60000)+'|'+sod;
  if(TS.key===key)return TS.v;
  const i0=lbT(sod),today=P.slice(i0),todayAgg=agg({from:sod}),yest=agg({from:startOfDay(sod-DAY/2),to:sod});
  // hours of today
  const hours=Array(24).fill(0);for(const p of today)hours[new Date(p.t).getHours()]+=msOf(p);
  // streaks: current, best, and the last 7 days
  const days=new Set();for(const p of P)days.add(startOfDay(p.t));
  let streak=0,d=sod;if(!days.has(d))d=startOfDay(d-DAY/2);while(days.has(d)){streak++;d=startOfDay(d-DAY/2)}
  let best=0,run=0,prev=0;for(const x of [...days].sort((a,b)=>a-b)){run=prev&&Math.round((x-prev)/DAY)===1?run+1:1;if(run>best)best=run;prev=x}
  const week=[];for(let k=6;k>=0;k--){const t=startOfDay(sod-k*DAY+DAY/2);week.push({on:days.has(t),label:new Date(t).toLocaleDateString(undefined,{weekday:'narrow'}),today:k===0})}
  // your usual: the same weekday over the last 8 weeks, up to this time of day
  const since=now-sod;let usual=0,n=0;
  for(let w=1;w<=8;w++){const ds=startOfDay(sod-w*7*DAY+DAY/2);if(ds<(IDX?.first||0))break;usual+=agg({from:ds,to:ds+since}).ms;n++}
  usual=n?usual/n:0;
  // top artist today, and the song on repeat
  const topA=topN(todayAgg.A,'ms',1,true)[0]||null,rep=topN(todayAgg.T,'n',1,true)[0];
  const topSong=topA?topN(agg({from:sod,ak:topA.k}).T,'n',1,true)[0]:null;
  // new to you today: artists heard for the first time today
  const fresh=[...todayAgg.A.keys()].filter(k=>k!=='?'&&IDX?.art.get(k)?.first>=sod);
  // this day in past years
  const ago=[];const dt=new Date(sod);
  for(let y=1;y<=20;y++){const s=new Date(dt);s.setFullYear(dt.getFullYear()-y);const st=s.getTime();if(st<(IDX?.first||Infinity)-DAY)break;
    const a=agg({from:st,to:st+DAY});if(a.n>=3){const ta=topN(a.A,'ms',1,true)[0];if(ta)ago.push({y,year:s.getFullYear(),k:ta.k,ms:ta.ms,n:a.n})}}
  const otd=ago.length?(ago.length>1?ago.at(-1):ago[0]):null;
  const split={S:todayAgg.bySrc.S||0,A:(todayAgg.bySrc.A||0)+(todayAgg.bySrc.B||0)};
  TS={key,v:{ms:todayAgg.ms,plays:todayAgg.n,yMins:yest.ms/6e4,hours,streak,best,week,usual,topA,topShare:topA&&todayAgg.ms?topA.ms/todayAgg.ms:0,
    topSong,rep:rep&&rep.n>=3?rep:null,fresh,otd,split,songs:todayAgg.T.size,artists:todayAgg.A.size}};
  return TS.v;
}
function liveStats(){
  const s=dayStats(),nowMs=LIVE.now?Math.max(0,Math.min(Date.now()-LIVE.since,LIVE.now.dur||Infinity)):0;
  return {...s,mins:(s.ms+nowMs)/6e4};
}
function paintLiveTicks(){
  const s=liveStats(),m=$('#liveMins');if(m)m.textContent=fmtN(s.mins);
  const pr=$('#nowProg');if(pr&&LIVE.now?.dur){const f=Math.min(1,(Date.now()-LIVE.since)/LIVE.now.dur);pr.style.width=(f*100).toFixed(1)+'%';
    const el=$('#nowElapsed');if(el){const sec=Math.round(Math.min(Date.now()-LIVE.since,LIVE.now.dur)/1000);el.textContent=Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0')}}
}
setInterval(()=>{if(LIVE.now&&curView()==='now')paintLiveTicks()},1000);

/* ---------- ambient art + palette ---------- */
let AMB={key:'',url:''};
async function setAmbient(kind,artist,second,track){
  if(prefs.liquid===false){clearAmbient();return}
  const key=kind+'|'+artist+'|'+second;if(AMB.key===key)return;AMB.key=key;
  let u=await artUrl(kind,artist,second).catch(()=>null);
  if(!u&&kind==='al'&&track)u=await artUrl('t',artist,track).catch(()=>null);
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
  if(n.b)setAmbient('al',n.a,n.b,n.k);else setAmbient('t',n.a,n.k);
}
// Colours for the page, read from the playing cover. Three colours, all from the cover:
// its main colour, a second real colour only if the cover truly has one, otherwise lighter and deeper
// shades of the main one. Black-and-white covers get greys. A cover that can't be read gets soft neutrals,
// never stand-in colours that aren't in the art.
const PAL_NEUTRAL=['hsl(220 8% 74%)','hsl(220 6% 52%)','hsl(220 10% 34%)'];
function setPalette(c,on=true){const r=document.documentElement.style;r.setProperty('--live',c[0]);r.setProperty('--live2',c[1]);r.setProperty('--live3',c[2]);
  document.documentElement.classList.toggle('has-live',on)}
function resetPalette(){setPalette(PAL_NEUTRAL,false)}
function samplePalette(u){
  const img=new Image();img.crossOrigin='anonymous';img.referrerPolicy='no-referrer';
  img.onerror=()=>resetPalette();
  img.onload=()=>{try{
    const N=48,c=document.createElement('canvas');c.width=c.height=N;const x=c.getContext('2d');x.drawImage(img,0,0,N,N);
    const d=x.getImageData(0,0,N,N).data,bins=Array.from({length:12},()=>({w:0,r:0,g:0,b:0,n:0}));
    let total=0,colourful=0,light=0,lw=0,lr=0,lg=0,lb=0;
    for(let i=0;i<d.length;i+=4){const r=d[i],g=d[i+1],b=d[i+2],mx=Math.max(r,g,b),mn=Math.min(r,g,b),s=mx?(mx-mn)/mx:0,v=mx/255;total++;
      if(s<.2||v<.18){if(v>.72){light++;lr+=r;lg+=g;lb+=b;lw++}continue} // whites, greys, blacks: not a colour
      colourful++;let h=mx===r?(g-b)/(mx-mn):mx===g?2+(b-r)/(mx-mn):4+(r-g)/(mx-mn);h=(h*60+360)%360;
      const bin=bins[Math.floor(h/30)%12],wt=s*s*v;bin.w+=wt;bin.n++;bin.r+=r*wt;bin.g+=g*wt;bin.b+=b*wt}
    if(colourful/total<.06){setPalette(['hsl(0 0% 88%)','hsl(0 0% 60%)','hsl(0 0% 36%)'],false);return} // black-and-white cover: greys (buttons keep your vibe colour)
    const top=bins.map((b,i)=>({...b,i})).filter(b=>b.w>0).sort((a,b)=>b.w-a.w),main=top[0];
    const far=(a,b)=>Math.min(Math.abs(a.i-b.i),12-Math.abs(a.i-b.i));
    // a second or third colour must really be on the cover: a decent share of the colourful pixels, not a speck
    const real=t=>t.n>=colourful*.1&&t.w>=main.w*.2;
    const sec=top.find(t=>t!==main&&far(t,main)>=2&&real(t));
    const third=sec&&top.find(t=>t!==main&&t!==sec&&far(t,main)>=2&&far(t,sec)>=2&&real(t));
    const hsl=b=>toHsl(b.r/b.w,b.g/b.w,b.b/b.w),m=hsl(main);
    const fmt=([h,s,l])=>`hsl(${Math.round(h)} ${Math.round(s*100)}% ${Math.round(l*100)}%)`;
    const lift=([h,s,l])=>[h,Math.max(.35,s),Math.max(.55,Math.min(.74,l))]; // readable on the dark page, same hue
    const c1=lift(m);
    const lightTint=light/total>.2?(([h,s,l])=>[h,Math.min(.35,s),.86])(toHsl(lr/lw,lg/lw,lb/lw).map((v,i)=>i===0&&!lw?m[0]:v)):null;
    const c2=sec?lift(hsl(sec)):lightTint?[c1[0],Math.max(.25,Math.min(.45,c1[1])),.84]:[c1[0],c1[1],Math.min(.84,c1[2]+.14)];
    const c3=third?lift(hsl(third)):[c1[0],Math.min(1,c1[1]+.1),Math.max(.36,c1[2]-.24)];
    setPalette([c1,c2,c3].map(fmt));
  }catch(e){resetPalette()}}; // image not shareable: soft neutrals, never made-up colours
  img.src=u;
}
function toHsl(r,g,b){r/=255;g/=255;b/=255;const mx=Math.max(r,g,b),mn=Math.min(r,g,b);let h=0,s=0,l=(mx+mn)/2;
  if(mx!==mn){const d=mx-mn;s=l>.5?d/(2-mx-mn):d/(mx+mn);h=mx===r?(g-b)/d+(g<b?6:0):mx===g?(b-r)/d+2:(r-g)/d+4;h*=60}return [h,s,l]}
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
