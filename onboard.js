'use strict';
/* Guided setup: what's connected, what's been requested, what's missing. */

function setupSteps(){
  const req=prefs.req||{},signed=!!(USER&&PROFILE);
  const reqLine=(k,min,max)=>req[k]?`Requested ${fmtDay(req[k])}. Usually arrives by ${fmtDay(req[k]+min*DAY)}${max>min?`–${fmtDay(req[k]+max*DAY)}`:''}.`:'';
  return [
    {id:'acct',title:'Create your Crossfade account',done:signed,opt:false,body:'Free. Your history syncs across your devices, and live connections need an account.',link2:'#friends',link2t:'Create account'},
    {id:'spotify',title:'Connect Spotify',done:!!(HUB.spotify||prefs.spotifyLinked),opt:true,body:'Direct to Crossfade: sign in to Spotify once and your plays stream in by themselves.',link2:'#connect',link2t:'Connect'},
    CFG.appleDirect?{id:'apple',title:'Connect Apple Music',done:!!(HUB.apple||prefs.appleLinked),opt:true,body:'Direct to Crossfade: sign in with your Apple Account once (needs an Apple Music subscription).',link2:'#connect',link2t:'Connect'}
      :{id:'lb',title:'Apple Music (via FastScrobbler)',done:!!prefs.lbUser,opt:true,body:'Install the free FastScrobbler app on your iPhone, connect it to ListenBrainz with your token from listenbrainz.org/settings, then enter your ListenBrainz username here. ListenBrainz is only used for Apple Music. Keep FastScrobbler open on screen while you listen (thanks, Apple). Full steps are under Connections.',form:'lb'},
    {id:'S',title:'Past Spotify history',done:RAW.S.length>0,opt:true,
      body:RAW.S.length?'':(reqLine('S',5,30)||'For your full history before today: spotify.com → Account → Privacy settings → Download your data → tick Extended streaming history.'),req:'S'},
    {id:'A',title:'Past Apple Music history',done:RAW.A.length>0,opt:true,
      body:RAW.A.length?'':(reqLine('A',3,7)||'For your full history before today: privacy.apple.com → Request a copy of your data → tick Apple Media Services information.'),req:'A'},
    {id:'vibe',title:'Meet your vibe',done:!!prefs.vibe,opt:false,body:'Once there is some history, Crossfade picks a look that matches your sound.',link:'#vibe'},
  ];
}
function setupProgress(){const s=setupSteps();return {done:s.filter(x=>x.done).length,total:s.length,steps:s}}

function setupCard(){
  const {done,total}=setupProgress();if(done===total||prefs.ob?.hide)return '';
  return `<div class="card setup-mini"><div><h3>Finish setting up</h3><p class="sub" style="margin:4px 0 0">${done} of ${total} steps done</p></div>
    <div class="meter"><i style="width:${done/total*100}%"></i></div><a class="btn sm on" href="#start">Continue</a><button class="sm" id="obHide" aria-label="Hide setup">Hide</button></div>`;
}

function viewStart(){
  const {done,total,steps}=setupProgress();
  main.innerHTML=`<section class="band"><div class="wrap narrow">
    <h1>${P.length?'Your setup':'Welcome to Crossfade'}</h1>
    <p class="lede">One live history for Spotify and Apple Music, discovery no platform controls, and friends to compare taste with. Work through these at your own pace.</p>
    <div class="meter big-meter"><i style="width:${done/total*100}%"></i></div><p class="note">${done} of ${total} done</p>
    <ol class="steps-list">${steps.map((s,i)=>`<li class="step ${s.done?'done':''}">
      <span class="tick">${s.done?'✓':i+1}</span>
      <div><h3>${esc(s.title)}${s.opt?' <span class="pill">optional</span>':''}</h3>${s.body?`<p class="note">${esc(s.body)}</p>`:''}
        ${!s.done&&s.form==='lb'?`<div class="inline"><input id="obUser" placeholder="ListenBrainz username" autocapitalize="off" autocomplete="off"><button class="sm on" id="obUserSave">Connect</button></div><p class="note">Only needed for Apple Music. No account yet? <a href="https://listenbrainz.org/" target="_blank" rel="noopener">Create one free</a>.</p>`:''}
        ${!s.done&&s.form==='token'?`<div class="inline"><input id="obTok" type="password" placeholder="Paste token" autocomplete="off"><button class="sm on" id="obTokSave">Save</button></div>`:''}
        ${!s.done&&s.toggle?`<button class="sm" data-ob="${s.toggle}">I've done this</button>`:''}
        ${!s.done&&s.req?`<button class="sm" data-req="${s.req}">${prefs.req?.[s.req]?'Requested again today':'I\'ve requested it'}</button>`:''}
        ${s.link2&&!s.done?`<a class="btn sm on" href="${s.link2}">${esc(s.link2t||'Open')}</a>`:''}
        ${s.link&&s.done?`<a class="btn sm" href="${s.link}">See your vibe</a>`:''}
      </div></li>`).join('')}</ol>
    <label class="drop" id="drop" style="margin-top:20px"><input type="file" id="file" multiple accept=".zip,.json,.jsonl,.csv,.gz"><h2>Drop exports here</h2><span class="note">Spotify, Apple, ListenBrainz zips, or a Crossfade backup</span><span class="btn on">Choose files</span></label>
    <div class="log" id="log" aria-live="polite">${esc(LOG.join('\n'))||'Waiting for files…'}</div>
    <p class="chips" style="margin-top:18px">${P.length?'<a class="btn on" href="#overview">Go to my stats</a>':'<button id="demoBtn">Explore with demo data first</button>'}<a class="btn" href="#data">All data settings</a></p>
  </div></section>`;
  const fi=$('#file'),drop=$('#drop'),done2=()=>{computeVibe();render()};
  fi.onchange=()=>fi.files.length&&importFiles([...fi.files],done2);
  drop.ondragover=e=>{e.preventDefault();drop.classList.add('over')};drop.ondragleave=()=>drop.classList.remove('over');
  drop.ondrop=e=>{e.preventDefault();drop.classList.remove('over');importFiles([...e.dataTransfer.files],done2)};
  const us=$('#obUserSave');if(us)us.onclick=async()=>{const u=$('#obUser').value.trim();if(!u)return;prefs.lbUser=u;await savePrefs();log('Connecting ListenBrainz…');render();
    try{const r=await syncListenBrainz(n=>log('…'+fmtN(n)+' listens'));rebuild();log('✓ ListenBrainz connected: '+fmtN(r.added)+' recent listens.');computeVibe();startLive()}catch(e){log('ListenBrainz: '+(e.status===404?'user not found. Check the spelling.':e.message));prefs.lbUser='';await savePrefs()}render()};
  const ts=$('#obTokSave');if(ts)ts.onclick=async()=>{prefs.lbToken=$('#obTok').value.trim();await savePrefs();render()};
  $$('[data-ob]').forEach(b=>b.onclick=async()=>{prefs.ob={...prefs.ob,[b.dataset.ob]:true};await savePrefs();render()});
  $$('[data-req]').forEach(b=>b.onclick=async()=>{prefs.req={...prefs.req,[b.dataset.req]:Date.now()};await savePrefs();render()});
}
