'use strict';
/* Data tab: imports, connections, backup, settings. */

function srcStatus(s){const r=RAW[s];if(!r.length)return '<span class="note">Not added yet</span>';let a=Infinity,b=0;for(const p of r){if(p.t<a)a=p.t;if(p.t>b)b=p.t}
  const dup=s==='B'&&IDX?.dup?.[s]?` · ${fmtN(r.length-IDX.dup[s])} new, ${fmtN(IDX.dup[s])} already counted`:'';
  return `<b>${fmtN(r.length)}</b> plays · ${esc(fmtD(a))} – ${esc(fmtD(b))}${dup}`}

function viewData(){
  main.innerHTML=`<section class="band"><div class="wrap">
    <h1>Bring in your history</h1><p class="lede">Drop export zips exactly as they arrive (Spotify, Apple, or a ListenBrainz export of your Apple Music plays) or a Crossfade backup. Re-importing a source replaces its old data.</p>
    <label class="drop" id="drop" style="margin-top:20px"><input type="file" id="file" multiple accept=".zip,.json,.jsonl,.csv,.gz"><h2>Drop files here</h2><span class="note">my_spotify_data.zip · Apple Media Services information.zip · listenbrainz_*.zip · crossfade-backup</span><span class="btn on">Choose files</span></label>
    <div class="log" id="log" aria-live="polite">${esc(LOG.join('\n'))||'Waiting for files…'}</div>
    <div class="srcs">
      <div class="card src"><h3><i style="background:var(--sp)"></i>Spotify</h3><p class="note">${srcStatus('S')}</p>
        <details><summary>How to get it</summary><ol class="steps"><li>spotify.com → Account → Privacy settings → Download your data</li><li>Tick <b>Extended streaming history</b> (the default package only covers a year)</li><li>Confirm the email; it can take up to 30 days</li><li>Drop <code>my_spotify_data.zip</code> here</li></ol></details>
        ${RAW.S.length?'<p><button class="sm" data-clear="S">Remove</button></p>':''}</div>
      <div class="card src"><h3><i style="background:var(--am)"></i>Apple Music</h3><p class="note">${srcStatus('A')}</p>
        <details><summary>How to get it</summary><ol class="steps"><li>privacy.apple.com → Request a copy of your data</li><li>Tick <b>Apple Media Services information</b>; 1 GB file size is fine</li><li>Usually ready within a week</li><li>Drop the zip(s) here, all parts together</li></ol></details>
        <p class="chips">${RAW.A.length?'<button class="sm" data-clear="A">Remove</button>':''}${IDX.unknownA?`<button class="sm" id="fix">Fix ${fmtN(IDX.unknownA)} plays with no artist</button>`:''}</p></div>
      <div class="card src"><h3><i style="background:var(--lb)"></i>ListenBrainz <span class="pill">Apple Music only</span></h3>
        <p class="note" style="margin:4px 0 8px">Used only to bring in Apple Music plays (sent there by the FastScrobbler app). Spotify connects directly under <a href="#connect">Connections</a>.</p><p class="note">${srcStatus('B')}</p>
        <div class="ctl" style="margin:10px 0"><label class="f"><b>Username</b><input id="lbUser" autocomplete="off" autocapitalize="off" value="${esc(prefs.lbUser)}" placeholder="your ListenBrainz name"></label>
          <label class="f"><b>Token (optional)</b><input id="lbToken" type="password" autocomplete="off" value="${esc(prefs.lbToken)}" placeholder="unlocks top songs"></label></div>
        <p class="chips"><button class="sm" id="lbSave">Save</button><button class="sm" id="lbSync" ${prefs.lbUser?'':'disabled'}>Sync recent listens</button>${RAW.B.length?'<button class="sm" data-clear="B">Remove</button>':''}</p>
        <details><summary>Full history and token</summary><ol class="steps"><li><b>Older Apple Music plays already on ListenBrainz:</b> listenbrainz.org → Settings → Export, then drop the zip here. “Sync” only fetches recent plays.</li><li><b>Token (optional):</b> from listenbrainz.org/settings. Enables “Top songs” and “Unheard songs” in Discover.</li><li>Plays already counted from other sources are skipped automatically.</li></ol></details></div>
    </div>
  </div></section>
  <section class="band" style="padding-top:0"><div class="wrap cols">
    ${accountCard()}
    <div class="card"><h2>Backup &amp; other devices</h2><p class="sub">Your data lives only in this browser. Download a backup to keep it safe or to move it to your phone: open Crossfade there and drop the backup file on this page. Keys and tokens are never included.</p>
      <p class="chips"><button id="backup" ${P.length?'':'disabled'}>Download backup</button><button id="persist">Keep data on this device</button></p><p class="note" id="persistNote"></p></div>
    <div class="card"><h2>Settings</h2>
      <label class="f"><b>Count a play after <span id="msl">${prefs.minSec}</span> seconds</b><input type="range" id="min" min="0" max="90" step="5" value="${prefs.minSec}"><span>30s matches how Spotify and Apple count streams. Shorter plays are left out everywhere (scrobbles already follow their own rule).</span></label>
      <label class="f" style="margin-top:16px"><b>Open other songs in</b><span class="note" style="display:block;margin:2px 0 6px">Songs you played open on the platform you played them on. This is for everything else, like recommendations.</span><select id="player"><option value="auto">Automatic (${esc(PLAYERS[(()=>{const k=prefs.player;prefs.player='auto';_player=null;const id=playerId();prefs.player=k;return id})()][0])})</option>${Object.entries(PLAYERS).map(([id,[n]])=>`<option value="${id}" ${prefs.player===id?'selected':''}>${esc(n)}</option>`).join('')}</select><span>Where “Open in…” buttons and song links take you.</span></label>
      <p style="margin-top:16px">${vibeChip()||'<a class="btn sm" href="#vibe">Choose a look</a>'}</p>
      <div class="chips" style="margin-top:12px"><a class="btn" href="#start">Setup guide</a><button id="demoBtn">Load demo data</button><button id="wipe">Erase everything</button></div>
      <p class="note" id="wipeQ" hidden>Erase all imported data, saved artists, keys and settings from this device? <button class="sm" id="wipeY">Yes, erase</button> <button class="sm" id="wipeN">Cancel</button></p>
      <details><summary>Where your data goes</summary><p class="note">Your history is kept in this browser. When you're signed in, a private copy is saved to your Crossfade account so it's on your other devices; friends only ever see a short summary. Other requests go to Spotify (if connected) and to public music databases, ListenBrainz and MusicBrainz (artist names and IDs, your ListenBrainz username).</p></details></div>
  </div></section>`;
  bindAccount();
  $('#player').onchange=async e=>{prefs.player=e.target.value;_player=null;await savePrefs();toast('Songs will open in '+playerName())};
  const drop=$('#drop'),fi=$('#file'),done=()=>{computeVibe();render()};
  fi.onchange=()=>fi.files.length&&importFiles([...fi.files],done);
  drop.ondragover=e=>{e.preventDefault();drop.classList.add('over')};drop.ondragleave=()=>drop.classList.remove('over');
  drop.ondrop=e=>{e.preventDefault();drop.classList.remove('over');importFiles([...e.dataTransfer.files],done)};
  $$('[data-clear]').forEach(b=>b.onclick=async()=>{const s=b.dataset.clear;RAW[s]=[];META.forcePush=true;await kset('raw:'+s,[]);await kset('meta',META);rebuild();log('Removed '+SRC[s].n+' data.');render()});
  $('#lbSave').onclick=async()=>{prefs.lbUser=$('#lbUser').value.trim();prefs.lbToken=$('#lbToken').value.trim();await savePrefs();log('Saved ListenBrainz settings.');startLive();render()};
  $('#lbSync').onclick=async e=>{e.target.disabled=true;log('Syncing ListenBrainz…');
    try{const r=await syncListenBrainz(n=>log('…'+fmtN(n)+' listens fetched'));rebuild();
      log('✓ ListenBrainz: '+fmtN(r.added)+' new listens.'+(r.fresh?' That covers your most recent plays; for your full history, drop a ListenBrainz export zip here.':''))}
    catch(err){log('ListenBrainz: '+(err.status===404?'user not found. Check the spelling.':err.message))}render()};
  $('#backup').onclick=async()=>{const n=await makeBackup();if(n)toast('Backup saved: '+n)};
  $('#persist').onclick=async()=>{let ok=false;try{ok=await navigator.storage?.persist?.()}catch(e){}
    $('#persistNote').textContent=ok?'This browser will keep your data unless you clear it yourself.':'The browser did not promise to keep it. On iPhone, add Crossfade to your Home Screen and keep a backup.'};
  $('#min').oninput=e=>{prefs.minSec=+e.target.value;$('#msl').textContent=prefs.minSec};$('#min').onchange=()=>{savePrefs();rebuild();syncMinPlay(true);log('Play threshold set to '+prefs.minSec+'s.')};
  $('#wipe').onclick=()=>$('#wipeQ').hidden=false;$('#wipeN').onclick=()=>$('#wipeQ').hidden=true;
  $('#wipeY').onclick=async()=>{await kclear();RAW=blank();META={demo:false,forcePush:true};prefs={...DEFAULT_PREFS,fixes:{},likes:[],nopes:[]};MBMAP.clear();MBINFO.clear();
    D={recs:null,tags:[],tagW:null,unheard:null,releases:null,mode:null,busy:false,err:'',phase:'',srcs:[]};rebuild();LOG.length=0;render()};
}
