'use strict';
/* Crossfade Live: plays sent straight to Crossfade.
   - a private token per person for ListenBrainz-compatible apps (not shown in the app right now)
   - a direct Spotify connection (server checks every minute, and every 20s while the app is open)
   - instant updates through Supabase Realtime */

const FN_BASE=(CFG.supabaseUrl||'')+'/functions/v1';
const RECEIVER=FN_BASE+'/live';
const HUB={tokens:null,spotify:null,apple:null,mk:null,mkP:null,channel:null,serverNow:null,lastPull:0,pokeAt:0};

/* ---------- plays stored on the server ---------- */
let pullP=null;
function pullServerListens(){if(!pullP)pullP=Promise.race([_pull(),sleep(30000).then(()=>{throw new Error('timed out')})]).finally(()=>{pullP=null});return pullP}
async function _pull(){
  if(!USER)return 0;
  const since=RAW.X.reduce((m,p)=>p.t>m?p.t:m,0);let added=0,from=since?new Date(since).toISOString():'1970-01-01T00:00:00Z';
  for(let page=0;page<50;page++){
    const cols='listened_at,artist,track,album,duration_ms,source'+(HUB.noArtCol?'':',art_url');
    let {data,error}=await SB.from('listens').select(cols).eq('user_id',USER.id).gte('listened_at',from).order('listened_at',{ascending:true}).limit(1000);
    if(error&&/art_url/.test(error.message||'')){HUB.noArtCol=true;page--;continue} // database step not run yet
    if(error)throw error;if(!data?.length)break;
    const have=new Set(RAW.X.map(p=>p.t+'|'+p.k));
    for(const r of data){const p=serverListen(r);const k=p.t+'|'+p.k;if(!have.has(k)){have.add(k);RAW.X.push(p);added++}}
    if(data.length<1000)break;from=data.at(-1).listened_at;
  }
  if(added){RAW.X.sort((a,b)=>a.t-b.t);await kset('raw:X',RAW.X)}
  HUB.lastPull=Date.now();return added;
}
const serverListen=r=>{const p={t:Date.parse(r.listened_at),a:r.artist,k:r.track,b:r.album||'',ms:null,d:r.duration_ms||null,sk:0,v:r.source||'Crossfade Live'};if(r.art_url){p.art=r.art_url;seedArt(p.a,p.b,p.k,p.art,true)}return p};

/* ---------- realtime ---------- */
function startRealtime(){
  if(!SB||!USER||HUB.channel)return;
  HUB.channel=SB.channel('live-'+USER.id)
    .on('postgres_changes',{event:'INSERT',schema:'public',table:'listens',filter:`user_id=eq.${USER.id}`},async payload=>{
      const p=serverListen(payload.new);if(RAW.X.some(x=>x.t===p.t&&x.k===p.k))return;
      RAW.X.push(p);RAW.X.sort((a,b)=>a.t-b.t);await kset('raw:X',RAW.X);rebuild();
      if(['now','overview'].includes(curView()))render();else{paintMini();if(typeof histMaybeRefresh==='function')histMaybeRefresh()}})
    .on('postgres_changes',{event:'*',schema:'public',table:'now_playing'},payload=>{
      const row=payload.new&&payload.new.user_id?payload.new:null;if(!row)return;
      if(row.user_id===USER.id){HUB.serverNow=row;applyLiveNow()}
      else onFriendRow(row)})
    .subscribe(status=>{
      if(status==='SUBSCRIBED'){HUB.rtOK=Date.now();return}
      if(['CHANNEL_ERROR','TIMED_OUT','CLOSED'].includes(status)){ // dropped (common when a phone sleeps): rebuild it
        HUB.rtOK=0;const ch=HUB.channel;HUB.channel=null;try{if(ch)SB.removeChannel(ch)}catch(e){}
        clearTimeout(HUB.rtRetry);HUB.rtRetry=setTimeout(()=>{if(document.visibilityState==='visible')startRealtime()},4000)}
    });
}
// A friend's "playing now" changed (from the live channel or a fast check): update every place that shows it.
function onFriendRow(row){
  const old=LIVE.friends.get(row.user_id)?.row;LIVE.friends.set(row.user_id,{row,at:Date.now()});watchSongEnd(row.user_id,rowNow(row));
  const moved=!old||old.track!==row.track||old.playing!==row.playing;
  if(moved&&typeof loadFriendsLast==='function')setTimeout(()=>loadFriendsLast(true).then(()=>{if(curView()==='now')paintFriendsNow()}).catch(()=>{}),4000);
  const v=curView();
  if(v==='now')paintFriendsNow();
  else if(moved&&!isTyping()){const f=FR?.friends.find(x=>x.id===row.user_id);
    if(v==='f'&&f&&decodeURIComponent(location.hash.slice(3))===f.profile.username){PV.recent.delete(f.id);viewProfile(f.profile.username)}
    else if(v==='friends')render()}
}
/* ---------- fast "what's playing" while Crossfade is open ----------
   Skips can't be predicted, so while the app is on screen we ask the server about Spotify every few seconds
   (every 4 s while a Spotify song is playing, every 12 s otherwise). It answers with the row straight away. */
const FAST={busy:false,at:0,legacy:false,fr:{}};
async function askNow(id){
  const r=await fetchWithin(8000)(FN_BASE+'/spotify-sync',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({user_id:id,mode:'now'})});
  const j=await r.json().catch(()=>null);if(!j||!('now' in j)){FAST.legacy=true;return undefined}return j;
}
async function fastNow(){
  if(FAST.busy||document.visibilityState!=='visible'||!navigator.onLine||!USER||!PROFILE)return;
  const mine=prefs.spotifyLinked||HUB.spotify,spPlaying=LIVE.now&&/spotify/i.test(LIVE.now.via||'');
  const gap=FAST.legacy?20000:spPlaying?4000:12000;
  FAST.busy=true;
  try{
    if(mine&&Date.now()-FAST.at>=gap){FAST.at=Date.now();
      const j=FAST.legacy?undefined:await askNow(USER.id);
      if(j){HUB.pokes=HUB.pokes||{};HUB.pokes[USER.id]=Date.now();
        const other=HUB.serverNow&&HUB.serverNow.source!=='Spotify'&&rowNow(HUB.serverNow); // Apple Music playing right now
        if(j.now&&(j.now.playing||!other))HUB.serverNow=j.now;
        else if(!j.now&&j.spotify&&HUB.serverNow?.source==='Spotify')HUB.serverNow={...HUB.serverNow,playing:false,updated_at:new Date().toISOString()};
        applyLiveNow()}
      else{await pokeSpotify(true);await loadServerNow().catch(()=>{});applyLiveNow()} // older server function: read the row instead
    }
    // friends on Spotify, while you're looking at them (Now page or their profile): every 8 s
    const v=curView();if(!FAST.legacy&&FR&&(v==='now'||v==='f')){
      const want=FR.friends.filter(f=>{const n=friendNow(f.id);return n&&/spotify/i.test(n.via||'')&&(v==='now'||decodeURIComponent(location.hash.slice(3))===f.profile.username)}).slice(0,3);
      for(const f of want){if(Date.now()-(FAST.fr[f.id]||0)<8000)continue;FAST.fr[f.id]=Date.now();
        const j=await askNow(f.id).catch(()=>undefined);if(j?.now)onFriendRow({...j.now,user_id:f.id})}
    }
  }catch(e){}finally{FAST.busy=false}
}
setInterval(fastNow,1000);
function stopRealtime(){if(HUB.channel){SB.removeChannel(HUB.channel);HUB.channel=null}}
const nowFromRow=r=>{if(!r)return null;if(r.art_url)seedArt(r.artist,r.album,r.track,r.art_url,true);return {a:r.artist,k:r.track,b:r.album||'',dur:r.duration_ms||0,via:r.source||'',src:'Crossfade',started:Date.parse(r.started_at||r.updated_at),art:r.art_url||''}};
// A now_playing row counts as "playing" if the server says so and the song can't have ended yet
// (the server refreshes it every minute while something plays).
function rowNow(r){
  if(!r||!r.playing)return null;const n=nowFromRow(r);
  const age=Date.now()-n.started,limit=(n.dur||8*60000)+90000,seen=Date.now()-Date.parse(r.updated_at||r.started_at||0);
  return age<limit||seen<150000?n:null;
}
function freshServerNow(){return rowNow(HUB.serverNow)}
async function loadServerNow(){
  if(!USER)return;const {data,error}=await SB.from('now_playing').select('*').eq('user_id',USER.id).maybeSingle();
  if(error)throw error;HUB.serverNow=data||null; // on a network hiccup, keep what we had
}
// Friends' "playing now" straight from the server (Spotify and Apple Music alike), for everyone at once.
async function loadFriendsNow(){
  const ids=(FR?.friends||[]).map(f=>f.id);if(!USER||!ids.length)return;
  const {data,error}=await SB.from('now_playing').select('*').in('user_id',ids);if(error)throw error;
  const got=new Set();for(const row of data||[]){got.add(row.user_id);LIVE.friends.set(row.user_id,{row,at:Date.now()});watchSongEnd(row.user_id,rowNow(row))}
  for(const id of ids)if(!got.has(id)&&LIVE.friends.get(id)?.row)LIVE.friends.set(id,{row:null,at:Date.now()});
}
function applyLiveNow(){
  const n=freshServerNow();
  if(n){const changed=nowKey(n)!==nowKey(LIVE.now),moved=!changed&&LIVE.now&&platOf(n)!==platOf(LIVE.now);
    LIVE.now=n;LIVE.since=n.started||Date.now();watchSongEnd(USER.id,n);
    if(changed){setAmbientFromNow();paintMini();if(curView()==='now')renderNowSmooth()}
    else if(moved){paintMini();if(curView()==='now')render()}
    else if(curView()==='now'&&typeof NOWKEY!=='undefined'&&NOWKEY!==nowKey(n)&&!$('.now-band.np-leave'))renderNowSmooth()}
  else if(LIVE.now?.src==='Crossfade'){LIVE.last={...LIVE.now,ended:Date.now()};LIVE.now=null;setAmbientFromNow();paintMini();if(curView()==='now')renderNowSmooth()}
}

/* ---------- scrobble tokens ---------- */
const randToken=()=>[...crypto.getRandomValues(new Uint8Array(24))].map(b=>b.toString(16).padStart(2,'0')).join('');
async function loadTokens(){const {data}=await SB.from('scrobble_tokens').select('token,label,created_at,last_used').order('created_at');HUB.tokens=data||[];return HUB.tokens}
async function createToken(label){const token=randToken();const {error}=await SB.from('scrobble_tokens').insert({token,user_id:USER.id,label});if(error)throw error;await loadTokens();return token}
async function revokeToken(token){const {error}=await SB.from('scrobble_tokens').delete().eq('token',token);if(error)throw error;await loadTokens()}

/* ---------- Spotify (direct) ---------- */
const SPOTIFY_SCOPES='user-read-recently-played user-read-currently-playing user-read-playback-state';
const spotifyRedirect=()=>location.origin+location.pathname;
const b64url=buf=>btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
async function connectSpotify(){
  if(!CFG.spotifyClientId)throw new Error('Spotify isn\'t set up on this site yet.');
  const verifier=b64url(crypto.getRandomValues(new Uint8Array(48))),state=b64url(crypto.getRandomValues(new Uint8Array(12)));
  const challenge=b64url(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier)));
  localStorage.setItem('cf_sp',JSON.stringify({verifier,state,at:Date.now()}));
  const q=new URLSearchParams({client_id:CFG.spotifyClientId,response_type:'code',redirect_uri:spotifyRedirect(),code_challenge_method:'S256',code_challenge:challenge,scope:SPOTIFY_SCOPES,state});
  location.href='https://accounts.spotify.com/authorize?'+q;
}
async function finishSpotify(){ // runs on load when Spotify sends us back with ?code=
  const qs=new URLSearchParams(location.search);if(!qs.has('code')&&!qs.has('error'))return false;
  const saved=JSON.parse(localStorage.getItem('cf_sp')||'null');localStorage.removeItem('cf_sp');
  history.replaceState(null,'',location.pathname+'#connect');
  if(qs.get('error')){toast('Spotify connection cancelled');return true}
  if(!saved||saved.state!==qs.get('state')){toast('Spotify connection expired. Try again.');return true}
  if(!USER){toast('Sign in first, then connect Spotify');return true}
  try{
    const r=await fetch('https://accounts.spotify.com/api/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},
      body:new URLSearchParams({client_id:CFG.spotifyClientId,grant_type:'authorization_code',code:qs.get('code'),redirect_uri:spotifyRedirect(),code_verifier:saved.verifier})});
    const j=await r.json();if(!r.ok)throw new Error(j.error_description||j.error||'token exchange failed');
    let name='';try{const me=await (await fetch('https://api.spotify.com/v1/me',{headers:{Authorization:'Bearer '+j.access_token}})).json();name=me.display_name||me.id||''}catch(e){}
    const {error}=await SB.rpc('save_spotify_link',{p_client_id:CFG.spotifyClientId,p_refresh:j.refresh_token,p_access:j.access_token,p_expires:new Date(Date.now()+(j.expires_in||3600)*1000).toISOString(),p_name:name});
    if(error)throw error;
    prefs.spotifyLinked=true;await savePrefs();toast('Spotify connected'+(name?` as ${name}`:''));pokeSpotify(true);
  }catch(e){toast('Spotify: '+(e.message||e))}
  return true;
}
async function loadSpotifyStatus(){const {data,error}=await SB.rpc('spotify_status');if(error)throw error;HUB.spotify=data?.[0]||null;prefs.spotifyLinked=!!HUB.spotify;HUB.statusAt=Date.now();return HUB.spotify}
async function unlinkSpotify(){const {error}=await SB.rpc('unlink_spotify');if(error)throw error;HUB.spotify=null;prefs.spotifyLinked=false;await savePrefs()}
async function pokeSpotify(force,who){
  if(!USER)return;const id=who||USER.id;
  if(!who&&!(prefs.spotifyLinked||prefs.appleLinked||prefs.lbUser))return;
  HUB.pokes=HUB.pokes||{};if(!force&&Date.now()-(HUB.pokes[id]||0)<20000)return;
  if(force&&Date.now()-(HUB.pokes[id]||0)<3000)return; // never hammer the server
  HUB.pokes[id]=Date.now();if(!who)HUB.pokeAt=Date.now();
  try{await fetchWithin(12000)(FN_BASE+'/spotify-sync',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({user_id:id})})}catch(e){}
}
// When a song is due to end, ask the server straight away (and twice more if needed),
// so the next song shows within seconds instead of waiting for the next regular check.
const ENDT=new Map();
function watchSongEnd(id,n){
  const prev=ENDT.get(id);if(!n||!n.dur||!n.started){if(prev){clearTimeout(prev.t);ENDT.delete(id)}return}
  const key=nowKey(n)+'@'+Math.round(n.started/1000);if(prev?.key===key)return;if(prev)clearTimeout(prev.t);
  const due=n.started+n.dur+1500-Date.now();if(due>20*60000)return;
  const step=(tries)=>{const t=setTimeout(async()=>{
      const own=id===USER?.id,fast=!FAST.legacy&&/spotify/i.test(n.via||'')?await askNow(id).catch(()=>undefined):undefined;
      if(fast){if(own){if(fast.now&&(fast.now.playing||HUB.serverNow?.source==='Spotify'))HUB.serverNow=fast.now;applyLiveNow()}else if(fast.now)onFriendRow({...fast.now,user_id:id})}
      else{await pokeSpotify(true,own?null:id);await sleep(1800);
        if(own){await loadServerNow().catch(()=>{});applyLiveNow()}
        else{await loadFriendsNow().catch(()=>{});if(curView()==='now')paintFriendsNow()}}
      const cur=id===USER?.id?LIVE.now:friendNow(id);
      if(cur&&nowKey(cur)===nowKey(n)&&tries<2)step(tries+1);else ENDT.delete(id);
    },tries?[0,4000,8000][tries]:Math.max(0,due));ENDT.set(id,{key,t})};
  step(0);
}

/* ---------- Apple Music (direct, via Apple's MusicKit sign-in) ---------- */
const MUSICKIT_SRC='https://js-cdn.music.apple.com/musickit/v3/musickit.js';
function loadMusicKit(){
  if(window.MusicKit?.configure)return Promise.resolve(window.MusicKit);
  return new Promise((res,rej)=>{
    let done=false;const ok=()=>{if(!done&&window.MusicKit?.configure){done=true;clearInterval(iv);clearTimeout(to);res(window.MusicKit)}};
    const iv=setInterval(ok,200),to=setTimeout(()=>{if(!done){done=true;clearInterval(iv);rej(new Error('Apple Music sign-in didn\'t load. Check your connection and try again.'))}},20000);
    document.addEventListener('musickitloaded',ok,{once:true});
    if(!document.querySelector('script[data-mk]')){const sc=document.createElement('script');sc.src=MUSICKIT_SRC;sc.async=true;sc.dataset.mk='1';
      sc.onerror=()=>{if(!done){done=true;clearInterval(iv);clearTimeout(to);rej(new Error('Couldn\'t load Apple Music sign-in.'))}};document.head.appendChild(sc)}
  });
}
// Loads Apple's sign-in ahead of time, so tapping the button can open Apple's window straight away (browsers block late pop-ups).
function prepApple(){
  if(HUB.mk)return Promise.resolve(HUB.mk);if(HUB.mkP)return HUB.mkP;
  HUB.mkP=(async()=>{
    const r=await fetch(FN_BASE+'/spotify-sync',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'apple-token'})});
    const j=await r.json().catch(()=>({}));if(!r.ok||!j.token)throw new Error(j.error||'Apple Music isn\'t available right now.');
    const MK=await loadMusicKit();const inst=await MK.configure({developerToken:j.token,app:{name:'Crossfade',build:'1.0'}});
    HUB.mk=inst||MK.getInstance();return HUB.mk;
  })();
  HUB.mkP.catch(()=>{HUB.mkP=null});return HUB.mkP;
}
async function connectApple(){
  if(!USER)throw new Error('Sign in to Crossfade first.');
  const mk=HUB.mk||await prepApple();
  let mut;try{mut=await mk.authorize()}catch(e){throw new Error('Apple Music sign-in was cancelled or blocked. If nothing opened, allow pop-ups for this site and try again.')}
  if(!mut)throw new Error('Apple Music didn\'t return a sign-in.');
  const {data}=await SB.auth.getSession();const jwt=data?.session?.access_token;
  const r=await fetch(FN_BASE+'/spotify-sync',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+jwt},body:JSON.stringify({action:'apple-connect',music_user_token:mut})});
  const j=await r.json().catch(()=>({}));if(!r.ok||j.status!=='ok')throw new Error(j.error||('error '+r.status));
  prefs.appleLinked=true;await savePrefs();await loadAppleStatus().catch(()=>{});
  if(!HUB.apple)HUB.apple={status:'ok',connected_at:new Date().toISOString()};
}
async function loadAppleStatus(){const {data,error}=await SB.rpc('apple_status');if(error)throw error;HUB.apple=data?.[0]||null;prefs.appleLinked=!!HUB.apple;return HUB.apple}
async function unlinkApple(){const {error}=await SB.rpc('unlink_apple');if(error)throw error;HUB.apple=null;prefs.appleLinked=false;await savePrefs();try{await HUB.mk?.unauthorize()}catch(e){}}

/* ---------- Apple Music: let Crossfade's server watch ListenBrainz "playing now" ---------- */
// The server saves each finished song itself, so plays are kept even if the phone app never sends them as finished.
async function syncLbWatchSetting(){
  if(!USER||!PROFILE)return;const u=(prefs.lbUser||'').trim();
  if(HUB.lbWatched===u)return;
  const {error}=await SB.rpc('set_lb_watch',{p_lb_user:u});
  if(error){console.warn('lb watch',error.message);HUB.lbWatchErr=error.message;return}
  HUB.lbWatched=u;HUB.lbWatchErr='';
}

/* ---------- "count as a play" time, shared with the server (used for Spotify) ---------- */
async function syncMinPlay(force){
  if(!USER||!PROFILE)return;const v=+prefs.minSec||0;
  if(!force&&HUB.minSent===v)return;
  const {error}=await SB.rpc('set_min_play',{p_sec:v});
  if(!error)HUB.minSent=v;else console.warn('min play',error.message);
}

/* ---------- start/stop with sign-in ---------- */
async function startHub(){
  if(!USER||!PROFILE)return;
  try{await loadServerNow().catch(()=>{});const n=await pullServerListens();if(n)rebuild();startRealtime();applyLiveNow();
    Promise.allSettled([loadSpotifyStatus(),...(CFG.appleDirect?[loadAppleStatus()]:[])]).then(()=>repaintLiveBits());
    syncLbWatchSetting().catch(()=>{});syncMinPlay().catch(()=>{});if(n)render()}catch(e){console.warn('hub',e)}
}

/* ---------- Connections screen ---------- */
function copyBtn(text,label='Copy'){return `<button class="sm" data-copy="${esc(text)}">${label}</button>`}
function appleDirectCard(ap,iphoneNote){return `    <div class="card conn"><div class="conn-h"><span class="logo" style="background:#fa2d48">♪</span><div><h2>Apple Music</h2><p class="sub">Direct to Crossfade with your Apple Account. Checked every minute, even with Crossfade closed.</p></div></div>
      ${ap?`<p><span class="pill ok">Connected</span> ${ap.status==='reconnect'?'<span class="err">Apple Music needs you to reconnect (Apple sign-ins expire after a few months).</span>':''} <span class="note">${ap.last_played_at?`Latest play synced ${esc(ago(Date.parse(ap.last_played_at)))}`:'Waiting for your next song'}</span></p>
        <p class="chips">${ap.status==='reconnect'?'<button class="on" id="apGo">Reconnect Apple Music</button>':''}<button class="sm" data-sync>Sync now</button><button class="sm" id="apOff">Disconnect</button></p>`
      :`<p class="chips"><button class="on" id="apGo" ${HUB.mk?'':'disabled'}>${HUB.mk?'Connect Apple Music':'Getting Apple sign-in ready…'}</button></p>
        <p class="note">Needs an Apple Music subscription. Apple opens a window where you sign in with your Apple Account and tap Allow. ${iphoneNote}</p>
        ${HUB.apErr?`<p class="err">${esc(HUB.apErr)}</p>`:''}`}
      <p class="note">How it works: Apple only shares a short list of recently played songs, with no play times. Crossfade checks it every minute, so each play is timed to within a minute, and a song played twice in a row counts once. Apple doesn't share what's playing at this exact moment, so “Now” shows a song once Apple lists it.</p>
      <details class="adv"><summary>Rather use ListenBrainz instead?</summary>
        <div class="disclaimer" style="margin-top:10px"><b>ListenBrainz is only used for Apple Music.</b> It's an optional alternative to the direct connection above; you don't need both.</div>
      <p class="note">Use the free FastScrobbler app connected to ListenBrainz, then enter your ListenBrainz username:</p>
      <div class="inline" style="max-width:460px"><input id="cLb" placeholder="ListenBrainz username" autocapitalize="off" value="${esc(prefs.lbUser||'')}"><button class="sm on" id="cLbSave">Save</button></div>
      </details>
    </div>`}
function appleFsCard(lbLast){const apLast=(()=>{for(let i=P.length-1;i>=0;i--)if(P[i].s==='A'&&(RAW.X.length||RAW.B.length)&&P[i].v)return P[i].t;return 0})();return `<div class="card conn"><div class="conn-h"><span class="logo" style="background:#fa2d48">♪</span><div><h2>Apple Music</h2><p class="sub">Through the free FastScrobbler app and ListenBrainz, because Apple doesn't let websites see what you play.</p></div></div>
      <div class="disclaimer"><b>ListenBrainz is only used for Apple Music.</b> Spotify connects straight to Crossfade. ListenBrainz is a free, open, non-profit service that simply carries your Apple Music plays across.</div>
      ${prefs.lbUser&&USER?`<p><span class="pill ok">Tracking ${esc(prefs.lbUser)}</span> <span class="note">${apLast?`Latest Apple Music play saved ${esc(ago(apLast))}`:'Waiting for your first Apple Music song'}</span></p><p class="chips"><button class="sm" data-sync>Sync now</button></p>`:''}
      <div class="flow"><span>Apple Music</span><i>→</i><span>FastScrobbler</span><i>→</i><span>ListenBrainz</span><i>→</i><span class="me">Crossfade</span></div>
      <ol class="steps">
        <li><b>Make a ListenBrainz account.</b> Free at <a href="https://listenbrainz.org" target="_blank" rel="noopener">listenbrainz.org</a>.</li>
        <li><b>Install FastScrobbler</b> (free) from the App Store on your iPhone.</li>
        <li><b>Copy your ListenBrainz token.</b> Sign in at <a href="https://listenbrainz.org/settings/" target="_blank" rel="noopener">listenbrainz.org/settings</a>, find <b>User token</b> and tap copy. It's a long code of letters and numbers.</li>
        <li><b>Connect FastScrobbler to ListenBrainz.</b> Open FastScrobbler, choose <b>ListenBrainz</b> (not Last.fm), paste your token and save. Allow access to Apple Music when it asks.</li>
        <li><b>Turn on Listening History:</b> iPhone Settings → Apps → Music → <b>Use Listening History</b>. FastScrobbler uses it to catch up on any plays it missed.</li>
                <li><b>Enter your ListenBrainz username here:</b></li></ol>
      <div class="inline" style="max-width:460px"><input id="cLb" placeholder="ListenBrainz username" autocapitalize="off" value="${esc(prefs.lbUser||'')}"><button class="sm on" id="cLbSave">Save</button></div>
      <p class="note">Keep your token private; it works like a password for your ListenBrainz account.</p>
      <p class="note">Crossfade saves each song FastScrobbler shows as playing once you’ve listened for about a minute, even if the app never reports it as finished.</p>
      <div class="disclaimer warn"><b>Keep FastScrobbler open on your screen while you listen.</b> Not in the background: actually open. If you switch to another app or lock your phone, your Apple Music plays stop making it here. Why? Apple, in its infinite wisdom, won't let other apps or websites see what you're listening to, unless you pay them $99 a year for a peek. So FastScrobbler has to stay awake and take notes, like a friend at the show writing down the setlist on a napkin. Spotify, by comparison, just tells us. Your move, Apple.</div>
      <details class="adv"><summary>Tips for reliable tracking</summary><ul class="steps">
        <li>Keep FastScrobbler open on screen while you listen. It's the only way Apple Music plays get through.</li>
        <li>Start your music in Apple Music, then switch back to FastScrobbler and leave it up.</li>
        <li>If you switched away, open FastScrobbler again. It may catch up on some recent plays, but not always.</li>
        <li>Use only one scrobbler app at a time, or plays may be counted twice.</li>
        <li>Apple Music plays usually show up within a few minutes. Spotify is checked every minute.</li></ul></details>
    </div>`}
function viewConnect(){
  const signed=USER&&PROFILE,tok=HUB.tokens?.[0]?.token,sp=HUB.spotify,ap=HUB.apple;
    const recentBy=v=>{for(let i=P.length-1;i>=0&&P[i].t>Date.now()-14*DAY;i--)if((P[i].v||'')===v)return P[i].t;return 0};
  const lbLast=RAW.B.length?RAW.B.at(-1).t:0;
  const iphoneNote='On iPhone, do this in Safari (not the Home Screen app); you\'re sent back here once you approve.';
  main.innerHTML=`<section class="band"><div class="wrap narrow">
    <h1>Connections</h1><p class="lede">Connect once and your Spotify and Apple Music plays stream in by themselves, on every device.</p>
    ${!signed?`<div class="card" style="margin-top:20px"><h2>Sign in first</h2><p class="sub">Connections belong to your Crossfade account, so they work on every device.</p><a class="btn on" href="#friends">Sign in or create an account</a></div>`:`
    <div class="card conn" style="margin-top:20px"><div class="conn-h"><span class="logo" style="background:#1db954">S</span><div><h2>Spotify</h2><p class="sub">Direct to Crossfade. Checked every minute, even with Crossfade closed. Only Spotify plays.</p></div></div>
      ${sp?`<p><span class="pill ok">Connected${sp.spotify_name?` as ${esc(sp.spotify_name)}`:''}</span> ${sp.status==='reconnect'?'<span class="err">Spotify needs you to reconnect.</span>':''} <span class="note">${sp.last_played_at?`Latest play synced ${esc(ago(Date.parse(sp.last_played_at)))}`:''}</span></p>
        <p class="chips">${sp.status==='reconnect'?'<button class="on" id="spGo">Reconnect Spotify</button>':''}<button class="sm" data-sync>Sync now</button><button class="sm" id="spOff">Disconnect</button></p>`
      :CFG.spotifyClientId?`<p class="chips"><button class="on" id="spGo">Connect Spotify</button></p><p class="note">${iphoneNote} Spotify only allows a few people per app like this, so the site owner may need to add your Spotify email first.</p>`
      :`<p class="note">Spotify isn't switched on for this site yet.</p>`}
    </div>
    ${CFG.appleDirect?appleDirectCard(ap,iphoneNote):appleFsCard(lbLast)}
    `}
  </div></section>`;
  $$('[data-copy]').forEach(b=>b.onclick=async()=>{try{await navigator.clipboard.writeText(b.dataset.copy);b.textContent='Copied'}catch(e){toast('Copy failed: select and copy it instead')}});
  const g=$('#spGo');if(g)g.onclick=()=>connectSpotify().catch(e=>toast(e.message));
  $$('[data-sync]').forEach(ss=>ss.onclick=async()=>{ss.disabled=true;await pokeSpotify(true);await pullServerListens();rebuild();await Promise.allSettled([loadSpotifyStatus(),...(CFG.appleDirect?[loadAppleStatus()]:[])]);render()});
  const ag=$('#apGo');if(ag)ag.onclick=async()=>{ag.disabled=true;ag.textContent='Waiting for Apple…';HUB.apErr='';
    try{await connectApple();toast('Apple Music connected');pokeSpotify(true)}catch(e){HUB.apErr=e.message||String(e)}render()};
  const ao=$('#apOff');if(ao)ao.onclick=async()=>{if(ao.dataset.sure){try{await unlinkApple()}catch(e){toast(e.message)}render()}else{ao.dataset.sure=1;ao.textContent='Tap again to disconnect'}};
  if(CFG.appleDirect&&signed&&(!ap||ap.status==='reconnect')&&!HUB.mk)prepApple().then(()=>{if(curView()==='connect')render()},e=>{HUB.apErr=e.message;if(curView()==='connect'){const b=$('#apGo');if(b){b.textContent='Apple Music unavailable';}const n=b?.closest('.conn');if(n&&!n.querySelector('.err'))n.querySelector('.chips').insertAdjacentHTML('afterend',`<p class="err">${esc(e.message)}</p>`)}});
  const so=$('#spOff');if(so)so.onclick=async()=>{if(so.dataset.sure){await unlinkSpotify();render()}else{so.dataset.sure=1;so.textContent='Tap again to disconnect'}};
  const mk=$('#mkTok');if(mk)mk.onclick=async()=>{mk.disabled=true;try{await createToken('Crossfade link')}catch(e){toast(e.message)}render();const d=$('details.adv');if(d)d.open=true};
  const rt=$('#rotTok');if(rt)rt.onclick=async()=>{if(!rt.dataset.sure){rt.dataset.sure=1;rt.textContent='Tap again: old links stop working';return}
    const old=HUB.tokens.map(t=>t.token);await createToken('Crossfade link');for(const t of old)await revokeToken(t);render();const d=$('details.adv');if(d)d.open=true};
  const ls=$('#cLbSave');if(ls)ls.onclick=async()=>{prefs.lbUser=$('#cLb').value.trim();await savePrefs();HUB.lbWatched=undefined;await syncLbWatchSetting().catch(()=>{});try{if(prefs.share!==false&&P.length)await pushSummary()}catch(e){}startLive();toast(HUB.lbWatchErr?'Saved on this device, but the server didn\'t get it: '+HUB.lbWatchErr:'Saved. Crossfade is now watching your Apple Music plays.');render()};
    if(signed&&!HUB._stLoaded){HUB._stLoaded=1;Promise.allSettled([loadSpotifyStatus(),...(CFG.appleDirect?[loadAppleStatus()]:[])]).then(()=>{if(curView()==='connect')render()})}
}



/* ---------- staying in sync without refreshing ----------
   Phones freeze background pages and drop live connections. Whenever Crossfade comes back on screen
   (or the network returns) it re-syncs everything at once: what's playing, new plays, friends,
   connection status, and the live feed itself. */
let resumeAt=0;
async function resync(reason){
  if(Date.now()-resumeAt<3000)return;resumeAt=Date.now();
  if(USER&&PROFILE){
    if(!HUB.channel||HUB.channel.state!=='joined'){stopRealtime();startRealtime()}
    pokeSpotify(true);
    await Promise.allSettled([loadServerNow(),pullServerListens().then(n=>{if(n)rebuild()}),FR?loadFriendsNow():null,
      Date.now()-(HUB.statusAt||0)>60000?loadSpotifyStatus():null,typeof loadBookmarks==='function'?loadBookmarks():null]);
    applyLiveNow();
  }
  if(typeof livePoll==='function')await livePoll();
  repaintLiveBits();
  const v=curView();if(['now','overview','friends','f'].includes(v)&&!isTyping())render();
}
const isTyping=()=>{const a=document.activeElement;return !!a&&(a.tagName==='INPUT'||a.tagName==='TEXTAREA'||a.tagName==='SELECT'||a.isContentEditable)};
addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')resync('visible')});
addEventListener('pageshow',e=>{if(e.persisted)resync('pageshow')});
addEventListener('focus',()=>resync('focus'));
addEventListener('online',()=>{resumeAt=0;resync('online')});
// small parts that show "x min ago" or live status refresh themselves, no full redraw
function repaintLiveBits(){
  const ls=document.getElementById('liveSrc');if(ls)ls.outerHTML=liveSourcesCard();
  if(curView()==='now'&&typeof paintFriendsNow==='function')paintFriendsNow();
  paintMini();
}
setInterval(()=>{if(document.visibilityState==='visible')repaintLiveBits()},30000);
