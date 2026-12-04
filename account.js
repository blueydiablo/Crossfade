'use strict';
/* Accounts (Supabase): sign in with an emailed code, private cloud copy of your history,
   and a small shared "taste summary" that only accepted friends can read. */

const CFG=window.CF_CONFIG||{};
// A request that never answers (common on phones when the signal changes) is cut off, so live updates can't freeze.
function fetchWithin(ms){return (u,o={})=>{const c=new AbortController(),t=setTimeout(()=>c.abort(),ms);
  if(o.signal){if(o.signal.aborted)c.abort();else o.signal.addEventListener('abort',()=>c.abort(),{once:true})}
  return fetch(u,{...o,signal:c.signal}).finally(()=>clearTimeout(t))}}
const sbFetch=(u,o)=>fetchWithin(/\/storage\/v1\//.test(String(u))?120000:15000)(u,o);
const SB=(window.supabase&&CFG.supabaseUrl&&CFG.supabaseKey)?window.supabase.createClient(CFG.supabaseUrl,CFG.supabaseKey,{global:{fetch:sbFetch},auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}}):null;
let USER=null, PROFILE=null, SYNC={busy:false,msg:'',at:0};
const hasAccounts=()=>!!SB;

async function initAccount(){
  if(!SB)return;
  const {data}=await SB.auth.getSession();USER=data?.session?.user||null;
  if(/access_token=|error_description=/.test(location.hash))history.replaceState(null,'','#friends');
  SB.auth.onAuthStateChange((ev,session)=>{const was=USER?.id;USER=session?.user||null;
    if(USER&&USER.id!==was){loadProfile().then(()=>{cloudSync();startHub();startLive();render();loadBookmarks(true).catch(()=>{})})}else if(!USER&&was){PROFILE=null;stopRealtime();render()}});
  if(USER){await loadProfile();setTimeout(()=>cloudSync(),800);await finishSpotify();startHub();startLive()}
  else await finishSpotify();
}
async function loadProfile(){
  if(!USER)return null;
  const {data}=await SB.from('profiles').select('*').eq('id',USER.id).maybeSingle();PROFILE=data||null;return PROFILE;
}
async function signUpPassword(email,password){
  const {data,error}=await SB.auth.signUp({email,password});if(error)throw error;
  if(!data.session)throw new Error('confirm email is on');
  USER=data.user;await loadProfile();return USER;
}
async function signInPassword(email,password){
  const {data,error}=await SB.auth.signInWithPassword({email,password});if(error)throw error;
  USER=data.user;await loadProfile();return USER;
}
async function saveProfile(username,display){
  username=username.trim().toLowerCase();
  if(!/^[a-z0-9_]{3,24}$/.test(username))throw new Error('Usernames are 3–24 characters: lowercase letters, numbers and _.');
  const row={id:USER.id,username,display_name:display.trim().slice(0,40)||null};
  const {data,error}=await SB.from('profiles').upsert(row).select().single();
  if(error)throw new Error(error.code==='23505'?'That username is taken. Try another.':error.message);
  PROFILE=data;prefs.cloud=prefs.cloud??true;await savePrefs();cloudSync();return data;
}
async function signOut(){stopRealtime();await SB.auth.signOut();USER=null;PROFILE=null;FR=null;
  LIVE.friends.clear();if(typeof FLAST!=='undefined')FLAST.map.clear();if(typeof FLS!=='undefined')FLS.clear();PV.recent.clear();PV.mine=null;render()}
async function deleteAccount(){
  await SB.storage.from('history').remove([USER.id+'/history.json.gz']);
  const {error}=await SB.rpc('delete_me');if(error)throw error;
  await SB.auth.signOut();USER=null;PROFILE=null;FR=null;
}

/* ---------- private history sync ---------- */
const fingerprint=()=>SRCS.map(s=>RAW[s].length+':'+RAW[s].reduce((m,p)=>p.t>m?p.t:m,0)).join(',')+'|'+prefs.likes.length+'|'+prefs.nopes.length+'|'+Object.keys(prefs.fixes).length;
async function gz(str){return await new Response(new Blob([str]).stream().pipeThrough(new CompressionStream('gzip'))).blob()}
async function gunz(blob){return await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).text()}
function mergeRaw(remote){
  let added=0;
  for(const s of SRCS){const have=new Set(RAW[s].map(p=>p.t+'|'+p.k));
    for(const p of remote.RAW?.[s]||[]){if(isDemoPlay(p))continue;const k=p.t+'|'+p.k;if(!have.has(k)){have.add(k);RAW[s].push(p);added++}}
    RAW[s].sort((a,b)=>a.t-b.t)}
  const rp=remote.prefs||{};
  prefs.likes=[...new Set([...prefs.likes,...(rp.likes||[])])];prefs.nopes=[...new Set([...prefs.nopes,...(rp.nopes||[])])];
  prefs.fixes={...(rp.fixes||{}),...prefs.fixes};
  if(!prefs.lbUser&&rp.lbUser)prefs.lbUser=rp.lbUser;
  if((!prefs.themeChoice||prefs.themeChoice==='auto')&&rp.themeChoice)prefs.themeChoice=rp.themeChoice;
  for(const [k,v] of Object.entries(remote.mbmap||{}))if(!MBMAP.has(k))MBMAP.set(k,v);
  return added;
}
let syncTimer=null;
function scheduleSync(){if(!USER||!PROFILE)return;clearTimeout(syncTimer);syncTimer=setTimeout(()=>cloudSync(),4000)}
async function cloudSync(){
  if(!USER||!PROFILE||SYNC.busy)return;SYNC.busy=true;SYNC.msg='Syncing…';paintSync();
  let added=0;
  try{
    if(META.demo){SYNC.msg='Demo data is never synced. Exit demo to sync your own history.';return}
    if(prefs.cloud!==false){
      const path=USER.id+'/history.json.gz';
      const {data:list}=await SB.storage.from('history').list(USER.id);
      const remote=(list||[]).find(f=>f.name==='history.json.gz');
      const remoteAt=remote?Date.parse(remote.updated_at||remote.created_at||0):0;
      // after you remove data (or leave demo mode) this device's copy wins, so removed plays don't come back
      if(remote&&remoteAt>(META.cloudAt||0)&&!META.forcePush){
        const {data:blob,error}=await SB.storage.from('history').download(path);if(error)throw error;
        const j=JSON.parse(await gunz(blob));if(j.app==='crossfade'){added=mergeRaw(j);
          if(added){await Promise.all([...SRCS.map(s=>kset('raw:'+s,RAW[s])),savePrefs(),saveMb()]);if(META.demo){META.demo=false}rebuild()}}
      }
      if(fingerprint()!==META.cloudFp||!remote||META.forcePush){
        const {lfmKey,lfmUser,lbToken,...safePrefs}=prefs;
        const body=await gz(JSON.stringify({app:'crossfade',v:2,at:Date.now(),prefs:safePrefs,mbmap:Object.fromEntries(MBMAP),RAW}));
        const {error}=await SB.storage.from('history').upload(path,body,{upsert:true,contentType:'application/gzip'});if(error)throw error;
      }
      META.cloudAt=Date.now();META.cloudFp=fingerprint();META.forcePush=false;await kset('meta',META);
      if(added)toast(`Synced ${fmtN(added)} plays from your other devices`);
    }
    if(prefs.share!==false&&P.length)await pushSummary();
    else if(prefs.share!==false&&!P.length)await SB.from('summaries').delete().eq('user_id',USER.id);
    SYNC.msg='Synced '+new Date().toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});SYNC.at=Date.now();
  }catch(e){SYNC.msg='Sync failed: '+(e.message||e);console.warn(e)}
  finally{SYNC.busy=false;paintSync();if(added)render()}
}
function paintSync(){const el=$('#syncState');if(el)el.textContent=SYNC.msg}

/* ---------- shared taste summary ---------- */
function buildSummary(){
  const now=Date.now(),all=agg(),yr=agg({from:now-365*DAY}),mo=agg({from:now-30*DAY});
  const pack=(a,na,nt)=>({hours:+(a.ms/36e5).toFixed(1),plays:a.n,
    artists:topN(a.A,'ms',na,true).map(o=>[aName(o.k),Math.round(o.ms/6e4),o.n]),
    tracks:topN(a.T,'n',nt,true).map(o=>[o.p.k,aName(o.p.ak),o.n,o.p.b||''])});
  const yA=agg({from:new Date(new Date().getFullYear(),0,1).getTime()});
  return {v:2,lb:prefs.shareLive!==false&&prefs.lbUser?prefs.lbUser:null,name:PROFILE.display_name||PROFILE.username,vibe:{theme:currentTheme(),genres:prefs.vibe?.genres||[]},
    since:IDX.first,through:IDX.last,thisYear:+(yA.ms/36e5).toFixed(1),all:pack(all,200,50),year:pack(yr,120,40),month:pack(mo,30,20),at:now,
    ...(typeof summaryExtras==='function'?summaryExtras():{})};
}
async function pushSummary(){
  const {error}=await SB.from('summaries').upsert({user_id:USER.id,data:buildSummary(),updated_at:new Date().toISOString()});
  if(error)throw error;
}

/* ---------- friends ---------- */
let FR=null; // {friends:[{profile,summary,since}], incoming:[], outgoing:[]}
async function loadFriends(){
  if(!USER||!PROFILE)return null;
  const {data:fs,error}=await SB.from('friendships').select('*').or(`requester.eq.${USER.id},addressee.eq.${USER.id}`);if(error)throw error;
  const otherIds=[...new Set((fs||[]).map(f=>f.requester===USER.id?f.addressee:f.requester))];
  const profs=new Map();if(otherIds.length){const {data}=await SB.from('profiles').select('*').in('id',otherIds);for(const p of data||[])profs.set(p.id,p)}
  const acc=(fs||[]).filter(f=>f.status==='accepted').map(f=>f.requester===USER.id?f.addressee:f.requester);
  const sums=new Map();if(acc.length){const {data}=await SB.from('summaries').select('*').in('user_id',acc);for(const s of data||[])sums.set(s.user_id,s.data)}
  FR={friends:(fs||[]).filter(f=>f.status==='accepted').map(f=>{const id=f.requester===USER.id?f.addressee:f.requester;return {id,row:f,profile:profs.get(id),summary:sums.get(id)}}).filter(x=>x.profile),
      incoming:(fs||[]).filter(f=>f.status==='pending'&&f.addressee===USER.id).map(f=>({row:f,profile:profs.get(f.requester)})).filter(x=>x.profile),
      outgoing:(fs||[]).filter(f=>f.status==='pending'&&f.requester===USER.id).map(f=>({row:f,profile:profs.get(f.addressee)})).filter(x=>x.profile)};
  return FR;
}
async function addFriend(username){
  username=username.trim().toLowerCase().replace(/^@/,'');
  const {data:p}=await SB.from('profiles').select('*').eq('username',username).maybeSingle();
  if(!p)throw new Error(`No one is called @${username} yet.`);if(p.id===USER.id)throw new Error("That's you!");
  const pending=FR?.incoming.find(x=>x.profile.id===p.id);if(pending)return acceptFriend(pending.row.id);
  const {error}=await SB.from('friendships').insert({requester:USER.id,addressee:p.id});
  if(error)throw new Error(error.code==='23505'?'Request already sent.':error.message);
}
async function acceptFriend(id){const {error}=await SB.from('friendships').update({status:'accepted'}).eq('id',id);if(error)throw error}
async function removeFriendship(id){const {error}=await SB.from('friendships').delete().eq('id',id);if(error)throw error}

/* ---------- taste comparison ---------- */
function compareTaste(mine,theirs,period='all'){
  const vec=s=>{const m=new Map();for(const [n,min] of (s?.[period]?.artists||[]))m.set(normA(n),{n,v:Math.sqrt(min)});return m};
  const A=vec(mine),B=vec(theirs);let dot=0,na=0,nb=0;
  for(const [k,x] of A){na+=x.v*x.v;const y=B.get(k);if(y)dot+=x.v*y.v}for(const y of B.values())nb+=y.v*y.v;
  const cos=na&&nb?dot/Math.sqrt(na*nb):0,score=Math.round(100*Math.pow(cos,.6));
  const sa=[...A.values()].reduce((s,x)=>s+x.v,0)||1,sb=[...B.values()].reduce((s,x)=>s+x.v,0)||1;
  const shared=[...A].filter(([k])=>B.has(k)).map(([k,x])=>({k,n:x.n,w:Math.min(x.v/sa,B.get(k).v/sb)})).sort((a,b)=>b.w-a.w);
  const theirAll=new Set((theirs?.all?.artists||[]).map(([n])=>normA(n)));
  const fromThem=[...B].filter(([k])=>!A.has(k)&&(IDX?.art.get(k)?.n||0)<3).map(([k,x])=>({k,n:x.n,w:x.v})).sort((a,b)=>b.w-a.w);
  const fromMe=[...A].filter(([k])=>!B.has(k)&&!theirAll.has(k)).map(([k,x])=>({k,n:x.n,w:x.v})).sort((a,b)=>b.w-a.w);
  const tk=t=>normA(t[1])+'|'+normT(t[0]);const myT=new Map((mine?.[period]?.tracks||[]).map(t=>[tk(t),t]));
  const blend=[];for(const t of theirs?.[period]?.tracks||[])if(myT.has(tk(t)))blend.push({t:t[0],a:t[1],b:t[3],both:true});
  for(const t of (theirs?.[period]?.tracks||[]).slice(0,8))if(!myT.has(tk(t)))blend.push({t:t[0],a:t[1],b:t[3],who:'them'});
  for(const t of (mine?.[period]?.tracks||[]).slice(0,8))if(!blend.some(x=>normA(x.a)+'|'+normT(x.t)===tk(t)))blend.push({t:t[0],a:t[1],b:t[3],who:'me'});
  const ga=new Set(mine?.vibe?.genres||[]),genres=(theirs?.vibe?.genres||[]).filter(g=>ga.has(g));
  return {score,shared,fromThem,fromMe,blend,genres};
}
