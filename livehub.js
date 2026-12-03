'use strict';
/* Crossfade Live: plays sent straight to Crossfade.
   - a private token per person for Web Scrobbler (SoundCloud & web players) and ListenBrainz-compatible apps
   - a direct Spotify connection (server checks every minute, and every 20s while the app is open)
   - instant updates through Supabase Realtime */

const FN_BASE=(CFG.supabaseUrl||'')+'/functions/v1';
const RECEIVER=FN_BASE+'/live';
const HUB={tokens:null,spotify:null,channel:null,serverNow:null,lastPull:0,pokeAt:0};

/* ---------- plays stored on the server ---------- */
let pullP=null;
function pullServerListens(){if(!pullP)pullP=_pull().finally(()=>{pullP=null});return pullP}
async function _pull(){
  if(!USER)return 0;
  const since=RAW.X.reduce((m,p)=>p.t>m?p.t:m,0);let added=0,from=since?new Date(since).toISOString():'1970-01-01T00:00:00Z';
  for(let page=0;page<50;page++){
    const {data,error}=await SB.from('listens').select('listened_at,artist,track,album,duration_ms,source').eq('user_id',USER.id).gte('listened_at',from).order('listened_at',{ascending:true}).limit(1000);
    if(error)throw error;if(!data?.length)break;
    const have=new Set(RAW.X.map(p=>p.t+'|'+p.k));
    for(const r of data){const p=serverListen(r);const k=p.t+'|'+p.k;if(!have.has(k)){have.add(k);RAW.X.push(p);added++}}
    if(data.length<1000)break;from=data.at(-1).listened_at;
  }
  if(added){RAW.X.sort((a,b)=>a.t-b.t);await kset('raw:X',RAW.X)}
  HUB.lastPull=Date.now();return added;
}
const serverListen=r=>({t:Date.parse(r.listened_at),a:r.artist,k:r.track,b:r.album||'',ms:null,d:r.duration_ms||null,sk:0,v:r.source||'Crossfade Live'});

/* ---------- realtime ---------- */
function startRealtime(){
  if(!SB||!USER||HUB.channel)return;
  HUB.channel=SB.channel('live-'+USER.id)
    .on('postgres_changes',{event:'INSERT',schema:'public',table:'listens',filter:`user_id=eq.${USER.id}`},async payload=>{
      const p=serverListen(payload.new);if(RAW.X.some(x=>x.t===p.t&&x.k===p.k))return;
      RAW.X.push(p);RAW.X.sort((a,b)=>a.t-b.t);await kset('raw:X',RAW.X);rebuild();
      if(['now','overview'].includes(curView()))render();else paintMini()})
    .on('postgres_changes',{event:'*',schema:'public',table:'now_playing'},payload=>{
      const row=payload.new&&payload.new.user_id?payload.new:null;if(!row)return;
      if(row.user_id===USER.id){HUB.serverNow=row;applyLiveNow()}
      else{LIVE.friends.set(row.user_id,{now:row.playing?nowFromRow(row):null,at:Date.now()});if(curView()==='now')paintFriendsNow()}})
    .subscribe();
}
function stopRealtime(){if(HUB.channel){SB.removeChannel(HUB.channel);HUB.channel=null}}
const nowFromRow=r=>r?{a:r.artist,k:r.track,b:r.album||'',dur:r.duration_ms||0,via:r.source||'',src:'Crossfade',started:Date.parse(r.started_at||r.updated_at)}:null;
function freshServerNow(){
  const r=HUB.serverNow;if(!r||!r.playing)return null;const n=nowFromRow(r);
  const age=Date.now()-n.started,limit=(n.dur||8*60000)+90000;
  return age<limit?n:null;
}
async function loadServerNow(){
  if(!USER)return;const {data}=await SB.from('now_playing').select('*').eq('user_id',USER.id).maybeSingle();HUB.serverNow=data||null;
}
function applyLiveNow(){
  const n=freshServerNow();
  if(n){const changed=nowKey(n)!==nowKey(LIVE.now);LIVE.now=n;LIVE.since=n.started||Date.now();
    if(changed){setAmbientFromNow();paintMini();if(curView()==='now')render()}}
  else if(LIVE.now?.src==='Crossfade'){LIVE.last={...LIVE.now,ended:Date.now()};LIVE.now=null;setAmbientFromNow();paintMini();if(curView()==='now')render()}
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
async function loadSpotifyStatus(){const {data}=await SB.rpc('spotify_status');HUB.spotify=data?.[0]||null;prefs.spotifyLinked=!!HUB.spotify;return HUB.spotify}
async function unlinkSpotify(){const {error}=await SB.rpc('unlink_spotify');if(error)throw error;HUB.spotify=null;prefs.spotifyLinked=false;await savePrefs()}
async function pokeSpotify(force){
  if(!USER||!prefs.spotifyLinked)return;if(!force&&Date.now()-HUB.pokeAt<20000)return;HUB.pokeAt=Date.now();
  try{await fetch(FN_BASE+'/spotify-sync',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({user_id:USER.id})})}catch(e){}
}

/* ---------- start/stop with sign-in ---------- */
async function startHub(){
  if(!USER||!PROFILE)return;
  try{await loadServerNow();const n=await pullServerListens();if(n)rebuild();startRealtime();applyLiveNow();loadSpotifyStatus().catch(()=>{});if(n)render()}catch(e){console.warn('hub',e)}
}

/* ---------- Connections screen ---------- */
function copyBtn(text,label='Copy'){return `<button class="sm" data-copy="${esc(text)}">${label}</button>`}
function viewConnect(){
  const signed=USER&&PROFILE,tok=HUB.tokens?.[0]?.token,sp=HUB.spotify;
  const webhook=tok?`${RECEIVER}/webhook?token=${tok}`:'';
  const recentBy=v=>{for(let i=P.length-1;i>=0&&P[i].t>Date.now()-14*DAY;i--)if((P[i].v||'')===v)return P[i].t;return 0};
  main.innerHTML=`<section class="band"><div class="wrap narrow">
    <h1>Connections</h1><p class="lede">Plays from every service, sent straight to Crossfade and shown the moment they happen.</p>
    ${!signed?`<div class="card" style="margin-top:20px"><h2>Sign in first</h2><p class="sub">Live connections belong to your Crossfade account, so they work on every device.</p><a class="btn on" href="#friends">Sign in or create an account</a></div>`:`
    <div class="card conn" style="margin-top:20px"><div class="conn-h"><span class="logo" style="background:#1db954">S</span><div><h2>Spotify</h2><p class="sub">Direct from Spotify, checked every minute, even with Crossfade closed.</p></div></div>
      ${sp?`<p><span class="pill ok">Connected${sp.spotify_name?` as ${esc(sp.spotify_name)}`:''}</span> ${sp.status==='reconnect'?'<span class="err">Spotify needs you to reconnect.</span>':''} <span class="note">${sp.last_played_at?`Latest play synced ${esc(ago(Date.parse(sp.last_played_at)))}`:''}</span></p>
        <p class="chips">${sp.status==='reconnect'?'<button class="on" id="spGo">Reconnect Spotify</button>':''}<button class="sm" id="spSync">Sync now</button><button class="sm" id="spOff">Disconnect</button></p>`
      :CFG.spotifyClientId?`<p class="chips"><button class="on" id="spGo">Connect Spotify</button></p><p class="note">On iPhone, do this in Safari (not the Home Screen app). Spotify sends you back here once you approve. The site owner may need to add your Spotify email first (Spotify limits apps like this to 5 people).</p>`
      :`<p class="note">Spotify isn't switched on for this site yet. The site owner adds a Spotify app ID to enable it.</p>`}
    </div>
    <div class="card conn"><div class="conn-h"><span class="logo" style="background:#ff5500">☁</span><div><h2>SoundCloud &amp; web players</h2><p class="sub">SoundCloud, YouTube, Bandcamp and 100+ sites, via the free Web Scrobbler extension.</p></div></div>
      ${tok?`<ol class="steps"><li>Install <b>Web Scrobbler</b>: Chrome/Edge/Firefox on a computer, or the App Store version for Safari on iPhone.</li>
        <li>Open its settings → <b>Accounts</b> → <b>Webhook</b> → add this address:</li></ol>
        <div class="codebox"><code>${esc(webhook)}</code>${copyBtn(webhook)}</div>
        <ol class="steps" start="3"><li>Play something on SoundCloud in that browser. It shows up on your Now screen within seconds.</li></ol>
        ${recentBy('SoundCloud')?`<p><span class="pill ok">Receiving · last play ${esc(ago(recentBy('SoundCloud')))}</span></p>`:''}`
      :`<p class="chips"><button class="on" id="mkTok">Create my private link</button></p>`}
    </div>
    <div class="card conn"><div class="conn-h"><span class="logo" style="background:#353070">⇄</span><div><h2>Other apps (Android, desktop, Plex…)</h2><p class="sub">Any app that lets you set a custom <b>ListenBrainz</b> server can send straight to Crossfade.</p></div></div>
      ${tok?`<p class="note">In the app's ListenBrainz settings, use:</p>
        <div class="codebox"><small>Server / API URL</small><code>${esc(RECEIVER)}</code>${copyBtn(RECEIVER)}</div>
        <div class="codebox"><small>Token</small><code>${esc(tok)}</code>${copyBtn(tok)}</div>
        <p class="note">Works with Pano Scrobbler (Android), Navidrome, Jellyfin and other ListenBrainz-compatible players. Keep the token private, since it lets apps add plays to your account. <button class="sm" id="rotTok">Make a new token</button></p>`
      :`<p class="note">Create your private link above first.</p>`}
    </div>
    <div class="card conn"><div class="conn-h"><span class="logo" style="background:#fa2d48">♪</span><div><h2>Apple Music</h2><p class="sub">Apple doesn't let any website see what you're playing, so Apple Music takes one extra hop.</p></div></div>
      <div class="flow"><span>Apple Music</span><i>→</i><span>scrobbler app</span><i>→</i><span>Last.fm</span><i>→</i><span>ListenBrainz</span><i>→</i><span class="me">Crossfade</span></div>
      <ol class="steps"><li><b>On your iPhone</b>, install a free Apple Music scrobbler such as <b>Orchard</b> (or QuietScrob / FastScrobbler) and sign it into your <b>Last.fm</b> account. It reports each song as you play it.</li>
        <li><b>On listenbrainz.org</b> (free account): Settings → Connect services → <b>Last.fm</b>, enter your Last.fm username. New plays copy over within a couple of minutes.</li>
        <li><b>Here</b>: enter your ListenBrainz username below. Crossfade checks it every 15 seconds while open and catches up whenever you return.</li></ol>
      <div class="inline" style="max-width:460px"><input id="cLb" placeholder="ListenBrainz username" autocapitalize="off" value="${esc(prefs.lbUser||'')}"><button class="sm on" id="cLbSave">Save</button></div>
      <p class="note">Expect Apple Music songs a minute or two after they finish, and no instant “playing now” (Apple's limit, not Crossfade's). ${recentBy('Last.fm')||RAW.B.length?`<span class="pill ok">Receiving via ListenBrainz</span>`:''}</p>
    </div>`}
  </div></section>`;
  $$('[data-copy]').forEach(b=>b.onclick=async()=>{try{await navigator.clipboard.writeText(b.dataset.copy);b.textContent='Copied'}catch(e){toast('Copy failed: select and copy it instead')}});
  const g=$('#spGo');if(g)g.onclick=()=>connectSpotify().catch(e=>toast(e.message));
  const ss=$('#spSync');if(ss)ss.onclick=async()=>{ss.disabled=true;await pokeSpotify(true);await pullServerListens();rebuild();await loadSpotifyStatus();render()};
  const so=$('#spOff');if(so)so.onclick=async()=>{if(so.dataset.sure){await unlinkSpotify();render()}else{so.dataset.sure=1;so.textContent='Tap again to disconnect'}};
  const mk=$('#mkTok');if(mk)mk.onclick=async()=>{mk.disabled=true;try{await createToken('Crossfade link')}catch(e){toast(e.message)}render()};
  const rt=$('#rotTok');if(rt)rt.onclick=async()=>{if(!rt.dataset.sure){rt.dataset.sure=1;rt.textContent='Tap again: old links stop working';return}
    const old=HUB.tokens.map(t=>t.token);await createToken('Crossfade link');for(const t of old)await revokeToken(t);render()};
  const ls=$('#cLbSave');if(ls)ls.onclick=async()=>{prefs.lbUser=$('#cLb').value.trim();await savePrefs();startLive();toast('Saved');render()};
  if(signed&&!HUB.tokens)loadTokens().then(()=>{if(curView()==='connect')render()});
  if(signed&&HUB.spotify===null&&!HUB._spLoaded){HUB._spLoaded=1;loadSpotifyStatus().then(()=>{if(curView()==='connect')render()}).catch(()=>{})}
}
