'use strict';
/* Friends: sign in, profile, friend requests, taste comparison. */

const SIGN={mode:'up',email:'',err:'',busy:false};
const matchLabel=s=>s>=80?'Musical soulmates':s>=60?'Great match':s>=35?'Some real overlap':s>=15?'A little overlap':'Opposites attract';

function signInCard(){
  if(!hasAccounts())return `<div class="card"><h2>Accounts aren't set up on this site</h2><p class="sub">Crossfade still works fully on this device.</p></div>`;
  const up=SIGN.mode==='up';
  return `<div class="card signin"><h2>${up?'Create your account':'Sign in'}</h2>
    <p class="sub">Your full history syncs privately between your devices; friends only ever see a summary (top artists and songs, hours, and your vibe).</p>
    <form id="sForm" class="ctl" style="margin:0">
      <label class="f"><b>Email</b><input type="email" id="sE" name="email" autocomplete="email" required value="${esc(SIGN.email)}"></label>
      <label class="f"><b>Password</b><input type="password" id="sP" name="password" autocomplete="${up?'new-password':'current-password'}" required minlength="8" placeholder="${up?'At least 8 characters':''}"></label>
      <label class="f"><b>&nbsp;</b><button class="on" ${SIGN.busy?'disabled':''}>${up?'Create account':'Sign in'}</button></label></form>
    <p class="note">${up?'Already have an account? <button class="sm" id="sSwap">Sign in instead</button>':'New here? <button class="sm" id="sSwap">Create an account</button>'}</p>
    ${SIGN.err?`<p class="err">${esc(SIGN.err)}</p>`:''}</div>`;
}
function bindSignIn(){
  const f=$('#sForm');if(!f)return;
  f.onsubmit=async e=>{e.preventDefault();SIGN.email=$('#sE').value.trim();const pw=$('#sP').value;SIGN.busy=true;SIGN.err='';render();
    try{if(SIGN.mode==='up')await signUpPassword(SIGN.email,pw);else await signInPassword(SIGN.email,pw);cloudSync()}
    catch(err){SIGN.err=friendlyAuthError(err)}SIGN.busy=false;render()};
  $('#sSwap').onclick=()=>{SIGN.mode=SIGN.mode==='up'?'in':'up';SIGN.err='';render()};
}
function friendlyAuthError(e){const m=e.message||String(e);
  if(/already registered|already exists/i.test(m))return 'That email already has an account. Tap “Sign in instead”.';
  if(/invalid login|invalid credentials/i.test(m))return 'Email or password is wrong.';
  if(/confirm/i.test(m))return 'This site needs “Confirm email” turned off in Supabase (Authentication → Sign In / Providers → Email).';
  if(/password/i.test(m)&&/(6|8|short|weak)/i.test(m))return 'Pick a longer password (8+ characters).';
  return m}
function profileCard(){
  const suggest=(USER?.email||'').split('@')[0].toLowerCase().replace(/[^a-z0-9_]/g,'').slice(0,24);
  return `<div class="card"><h2>Pick your username</h2><p class="sub">Friends add you by this name.</p>
    <form id="pForm" class="ctl" style="margin:0"><label class="f"><b>Username</b><input id="pU" autocapitalize="off" autocomplete="off" required pattern="[a-z0-9_]{3,24}" value="${esc(suggest)}"></label>
      <label class="f"><b>Display name</b><input id="pD" placeholder="What friends see" maxlength="40"></label>
      <label class="f"><b>&nbsp;</b><button class="on">Save</button></label></form>
    <label class="check"><input type="checkbox" id="pCloud" ${prefs.cloud!==false?'checked':''}> Sync my full history privately between my devices</label>
    <label class="check"><input type="checkbox" id="pShare" ${prefs.share!==false?'checked':''}> Let friends see my summary (top artists and songs, hours, vibe)</label>
    ${SIGN.err?`<p class="err">${esc(SIGN.err)}</p>`:''}</div>`;
}
function bindProfile(){
  const f=$('#pForm');if(!f)return;
  f.onsubmit=async e=>{e.preventDefault();SIGN.err='';prefs.cloud=$('#pCloud').checked;prefs.share=$('#pShare').checked;await savePrefs();
    try{await saveProfile($('#pU').value,$('#pD').value);toast('Welcome, @'+PROFILE.username)}catch(err){SIGN.err=err.message}render()};
}
function friendAvatar(s,name,size='md'){const a=s?.all?.artists?.[0]?.[0];return a?artTile('a',a,'',size,true):`<span class="art ${size} round" style="--h:${hue(name)}"><i>${esc((name||'?').charAt(0).toUpperCase())}</i></span>`}

function viewFriends(){
  if(!USER||!PROFILE){
    main.innerHTML=`<section class="band"><div class="wrap narrow"><h1>Friends</h1><p class="lede">Compare taste, swap discoveries, and build blends with the people you listen with.</p><div style="margin-top:20px">${USER?profileCard():signInCard()}</div></div></section>`;
    USER?bindProfile():bindSignIn();return;
  }
  const me=P.length?buildSummary():null;
  main.innerHTML=`<section class="band"><div class="wrap">
    <div class="wtitle" style="margin-top:0"><div><h1>Friends</h1><p class="note" style="margin:6px 0 0">You're <b>@${esc(PROFILE.username)}</b></p></div>
      <button id="invite">Invite someone</button></div>
    <form id="addF" class="inline" style="max-width:520px;margin-top:18px"><input id="addU" placeholder="Add a friend by username" autocapitalize="off" autocomplete="off"><button class="on">Send request</button></form>
    <div id="frbox" style="margin-top:22px"><p class="note">Loading friends…</p></div>
  </div></section>`;
  $('#invite').onclick=async()=>{const url=location.origin+location.pathname;const msg=`Come compare music taste with me on Crossfade: ${url} — add me: @${PROFILE.username}`;
    try{if(navigator.share)await navigator.share({text:msg});else{await navigator.clipboard.writeText(msg);toast('Invite copied')}}catch(e){}};
  $('#addF').onsubmit=async e=>{e.preventDefault();const u=$('#addU').value;if(!u.trim())return;
    try{await addFriend(u);toast('Request sent to @'+u.trim().replace(/^@/,''));await loadFriends();paintFriends(me)}catch(err){toast(err.message)}};
  loadFriends().then(()=>paintFriends(me)).catch(err=>{const b=$('#frbox');if(b)b.innerHTML=`<p class="err">${esc(err.message)}</p>`});
}
function paintFriends(me){
  const box=$('#frbox');if(!box||!FR)return;
  const cards=FR.friends.map(f=>{const s=f.summary,name=f.profile.display_name||f.profile.username,c=s&&me?compareTaste(me,s):null,t=THEMES[s?.vibe?.theme]||null;
    return `<a class="card friend" href="#f/${encodeURIComponent(f.profile.username)}">${friendAvatar(s,name,'lg')}
      <div><h3>${esc(name)}</h3><p class="note" style="margin:2px 0 8px">@${esc(f.profile.username)}${t?` · ${esc(t.name)}`:''}</p>
      ${c?`<div class="match"><b>${c.score}%</b><span>${esc(matchLabel(c.score))}</span></div>`:'<p class="note">No stats shared yet</p>'}
      ${s?.year?.artists?.[0]?`<p class="note" style="margin:8px 0 0">Lately: ${esc(s.year.artists.slice(0,3).map(a=>a[0]).join(', '))}</p>`:''}</div></a>`}).join('');
  box.innerHTML=`${FR.incoming.length?`<div class="card" style="margin-bottom:16px"><h3>Friend requests</h3>${FR.incoming.map(x=>`<div class="reqrow"><span><b>${esc(x.profile.display_name||x.profile.username)}</b> <span class="note">@${esc(x.profile.username)}</span></span><span class="chips"><button class="sm on" data-acc="${x.row.id}">Accept</button><button class="sm" data-del="${x.row.id}">Decline</button></span></div>`).join('')}</div>`:''}
    ${FR.friends.length?`<div class="friends">${cards}</div>`:`<div class="card"><h3>No friends yet</h3><p class="sub">Tap “Invite someone” to send a friend your link, or add them by username. Once you've both accepted, you'll see how your taste lines up.</p></div>`}
    ${FR.outgoing.length?`<p class="note" style="margin-top:16px">Waiting for: ${FR.outgoing.map(x=>`@${esc(x.profile.username)} <button class="sm" data-del="${x.row.id}" style="min-height:28px">cancel</button>`).join(' ')}</p>`:''}`;
  hydrateArt(box);
  $$('[data-acc]').forEach(b=>b.onclick=async()=>{try{await acceptFriend(b.dataset.acc);await loadFriends();paintFriends(me)}catch(e){toast(e.message)}});
  $$('[data-del]').forEach(b=>b.onclick=async e=>{e.preventDefault();try{await removeFriendship(b.dataset.del);await loadFriends();paintFriends(me)}catch(err){toast(err.message)}});
}

let FP='all';
async function viewFriend(username){
  if(!USER||!PROFILE){location.hash='#friends';return}
  main.innerHTML='<section class="band"><div class="wrap"><p class="note">Loading…</p></div></section>';
  if(!FR)await loadFriends().catch(()=>null);
  const f=FR?.friends.find(x=>x.profile.username===username);
  if(!f){main.innerHTML=`<section class="band"><div class="wrap"><h1>@${esc(username)}</h1><p class="lede">You're not friends yet, or they removed you.</p><p><a class="btn" href="#friends">Back to friends</a></p></div></section>`;return}
  const s=f.summary,name=f.profile.display_name||f.profile.username;
  if(!s||!P.length){main.innerHTML=`<section class="band"><div class="wrap"><h1>${esc(name)}</h1><p class="lede">${!s?`${esc(name)} hasn't shared any stats yet.`:'Import some of your own history to compare.'}</p><p><a class="btn" href="#friends">Back to friends</a></p></div></section>`;return}
  const me=buildSummary(),c=compareTaste(me,s,FP),t=THEMES[s.vibe?.theme]||THEMES.crossfade;
  const per=[['all','All time'],['year','12 months'],['month','30 days']];
  const artRow=(x,i,extra='')=>{const mine=IDX.art.get(x.k);return `<li class="row art-row"><span class="rk">${i+1}</span>${artTile('a',x.n,'','sm',true)}<div class="nm"><b>${mine?aLink(x.k,x.n):extLink(appleUrl(x.n),x.n)}</b><small>${mine?fmtN(mine.n)+' plays by you':'new to you'}</small></div><span class="v">${extra}</span></li>`};
  main.innerHTML=`<section class="band"><div class="wrap">
    <div class="hero">${friendAvatar(s,name,'xl')}<div>
      <p class="note" style="margin:0">@${esc(f.profile.username)} · ${esc(t.name)}${s.vibe?.genres?.length?' · '+esc(s.vibe.genres.slice(0,3).join(', ')):''}</p>
      <h1>You &amp; ${esc(name)}</h1>
      <div class="match big-match"><b>${c.score}%</b><span>${esc(matchLabel(c.score))}${c.genres.length?` · you share ${esc(c.genres.slice(0,3).join(', '))}`:''}</span></div>
      <div class="chips scroll" style="margin-top:14px">${per.map(([k,l])=>`<button class="sm ${FP===k?'on':''}" data-fp="${k}">${l}</button>`).join('')}</div>
      <p class="note">${esc(name)}: ${fmtN(s.all.hours)} h all-time · ${fmtN(s.thisYear||0)} h this year · stats from ${esc(fmtDay(s.at))}</p></div></div>
  </div></section>
  <section class="band" style="padding-top:0"><div class="wrap cols">
    <div class="card"><h2>You both love</h2><p class="sub">Artists high on both of your lists.</p><ol class="rows">${c.shared.slice(0,10).map((x,i)=>artRow(x,i)).join('')||'<li class="note">No shared favourites in this period. Opposites attract.</li>'}</ol></div>
    <div class="card"><h2>From ${esc(name)}'s world</h2><p class="sub">Their favourites you've barely or never played.</p><ol class="rows">${c.fromThem.slice(0,12).map((x,i)=>artRow(x,i,`<button class="sm" data-like="${esc(x.n)}">Save</button>`)).join('')||'<li class="note">You already know all their favourites.</li>'}</ol></div>
    <div class="card"><h2>Blend</h2><p class="sub">Songs you both play, plus each of your current favourites. Tap to open in Apple Music.</p><ol class="rows">${c.blend.slice(0,24).map((x,i)=>`<li class="row art-row"><span class="rk">${i+1}</span>${songArt(x.a,x.t,x.b)}<div class="nm"><b>${extLink(appleUrl(x.a+' '+x.t),x.t)}</b><small>${esc(x.a)}</small></div><span class="v"><span class="pill">${x.both?'both':x.who==='them'?esc(name.split(' ')[0]):'you'}</span></span></li>`).join('')}</ol>
      <p><button class="sm" id="copyBlend">Copy song list</button></p></div>
    <div class="card"><h2>From your world, for them</h2><p class="sub">Your favourites that aren't anywhere in their top artists. Send them a few.</p><ol class="rows">${c.fromMe.slice(0,10).map((x,i)=>artRow(x,i)).join('')}</ol></div>
    <div class="card"><h2>${esc(name)} lately</h2><p class="sub">Their top artists over the last 30 days.</p><ol class="rows">${(s.month?.artists||[]).slice(0,8).map((a,i)=>artRow({k:normA(a[0]),n:a[0]},i,`${fmtN(a[1])} min`)).join('')||'<li class="note">Quiet month.</li>'}</ol></div>
  </div><div class="wrap"><p style="margin-top:20px"><button class="sm" id="unfriend">Remove friend</button></p></div></section>`;
  hydrateArt(main);
  $$('[data-fp]').forEach(b=>b.onclick=()=>{FP=b.dataset.fp;viewFriend(username)});
  $$('[data-like]').forEach(b=>b.onclick=async()=>{if(!prefs.likes.includes(b.dataset.like)){prefs.likes.push(b.dataset.like);await savePrefs();scheduleSync()}b.textContent='Saved';b.disabled=true});
  $('#copyBlend').onclick=async()=>{try{await navigator.clipboard.writeText(c.blend.map(x=>`${x.t} — ${x.a}`).join('\n'));toast('Copied '+c.blend.length+' songs')}catch(e){toast('Copy failed')}};
  $('#unfriend').onclick=async e=>{if(e.target.dataset.sure){await removeFriendship(f.row.id);FR=null;location.hash='#friends'}else{e.target.dataset.sure=1;e.target.textContent='Tap again to remove'}};
}

function accountCard(){
  if(!hasAccounts())return '';
  if(!USER)return `<div class="card"><h2>Account</h2><p class="sub">Sign in to sync between your phone and computer, and to add friends.</p><a class="btn on" href="#friends">Sign in</a></div>`;
  return `<div class="card"><h2>Account</h2><p class="sub">Signed in as ${esc(USER.email||'')}${PROFILE?` · @${esc(PROFILE.username)}`:''}</p>
    <label class="check"><input type="checkbox" id="aCloud" ${prefs.cloud!==false?'checked':''}> Sync my full history privately between devices</label>
    <label class="check"><input type="checkbox" id="aShare" ${prefs.share!==false?'checked':''}> Let friends see my summary</label>
    <p class="note" id="syncState">${esc(SYNC.msg||'')}</p>
    <p class="chips"><button class="sm" id="aSync">Sync now</button><button class="sm" id="aOut">Sign out</button><button class="sm" id="aDel">Delete account</button></p>
    <p class="note" id="aDelQ" hidden>This deletes your account, your cloud copy and your shared summary. Data on this device stays. <button class="sm" id="aDelY">Yes, delete</button></p></div>`;
}
function bindAccount(){
  const c=$('#aCloud');if(!c)return;
  c.onchange=async()=>{prefs.cloud=c.checked;await savePrefs();if(c.checked)cloudSync()};
  $('#aShare').onchange=async e=>{prefs.share=e.target.checked;await savePrefs();if(!e.target.checked&&USER){await SB.from('summaries').delete().eq('user_id',USER.id);toast('Your summary is no longer shared')}else cloudSync()};
  $('#aSync').onclick=()=>cloudSync();$('#aOut').onclick=()=>signOut();
  $('#aDel').onclick=()=>$('#aDelQ').hidden=false;
  $('#aDelY').onclick=async()=>{try{await deleteAccount();toast('Account deleted');render()}catch(e){toast(e.message)}};
}
