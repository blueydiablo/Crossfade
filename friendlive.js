'use strict';
/* Friends, live.
   1) "Last played": each friend's most recent saved play, for Friends listening now.
   2) Live stats: a friend's shared stats are a snapshot their app uploads when it's open. Here we add every play
      the server has saved since that snapshot, so their tops, years, compatibility and blend stay current
      even when their app is closed. Periods the snapshot is too old for are rebuilt from the server's plays. */

/* ---------- last played ---------- */
const FLAST={map:new Map(),at:0,retry:0};
async function loadFriendsLast(force){
  if(!USER||!SB||!FR?.friends?.length)return;
  if(!force&&Date.now()-FLAST.at<45000)return;
  if(Date.now()<FLAST.retry)return;
  FLAST.at=Date.now();
  const {data,error}=await SB.rpc('friends_last_played');
  if(error){FLAST.retry=Date.now()+5*60000;return} // database step not run yet: use the now-playing row instead
  const before=new Map(FLAST.map);
  for(const r of data||[]){if(r.art_url)seedArt(r.artist,r.album,r.track,r.art_url,true);FLAST.map.set(r.user_id,{t:Date.parse(r.listened_at),a:r.artist,k:r.track,b:r.album||'',v:r.source||''})}
  // a friend finished a song: refresh their live stats in the background
  for(const f of FR.friends){const a=before.get(f.id),b=FLAST.map.get(f.id);if(b&&(!a||a.t!==b.t))refreshFriendLive(f,true).catch(()=>{})}
}
// newest of: their last saved play, or the song on their now-playing row
function friendLast(id){
  const l=FLAST.map.get(id),row=LIVE.friends.get(id)?.row;
  const r=row?.track?{t:Date.parse(row.updated_at||row.started_at||0),a:row.artist,k:row.track,b:row.album||'',v:row.source||''}:null;
  if(l&&r)return r.t>l.t+5*60000?r:l;return l||r||null;
}

/* ---------- live stats ---------- */
const FLS=new Map(); // friend id -> {baseAt, s, busy, at}
const rowOf=r=>{if(r.art_url)seedArt(r.artist,r.album,r.track,r.art_url);return {t:Date.parse(r.listened_at),a:r.artist||'',k:r.track||'',b:r.album||'',ms:r.duration_ms||EST,v:r.source||''}};
async function friendRows(f,since){
  const key='fl:'+f.id;let c=await kget(key);
  if(!c||!Array.isArray(c.rows)||since<c.from)c={rows:[],from:since};
  let after=c.rows.length?c.rows.at(-1).t:since;
  for(let page=0;page<12;page++){
    const {data,error}=await SB.rpc('friend_listens',{p_user:f.id,p_since:new Date(after).toISOString()});
    if(error)throw error;
    if(!data?.length)break;
    for(const r of data)c.rows.push(rowOf(r));
    after=c.rows.at(-1).t;if(data.length<5000)break;
  }
  if(since>c.from){c.rows=c.rows.filter(r=>r.t>since);c.from=since}
  kset(key,c);return c.rows;
}
function fromV1(x){if(!x)return null;return {h:x.hours||0,n:x.plays||0,A:(x.artists||[]).map(a=>[a[0],a[1]||0,a[2]||0]),T:(x.tracks||[]).map(t=>[t[0],t[1],t[2]||0,t[3]||'',Math.round((t[2]||0)*3.5)]),B:[]}}
// add plays on top of a packed top list ({h,n,A,T,B}); null base = build from the plays alone
function addTops(base,rows,na,nt,nb){
  const A=new Map(),T=new Map(),B=new Map();
  for(const [name,m,n] of base?.A||[])A.set(normA(name),{name,m:m||0,n:n||0});
  for(const [song,artist,n,album,m] of base?.T||[])T.set(normA(artist)+'|'+normT(song),{song,artist,n:n||0,album:album||'',m:m??(n||0)*3.5});
  for(const [album,artist,m,n] of base?.B||[])B.set(normA(artist)+'|'+strip(album),{album,artist,m:m||0,n:n||0});
  let mins=0;
  for(const r of rows){const m=r.ms/6e4;mins+=m;const ak=normA(r.a);
    let a=A.get(ak);if(!a)A.set(ak,a={name:r.a,m:0,n:0});a.m+=m;a.n++;
    const tk=ak+'|'+normT(r.k);let t=T.get(tk);if(!t)T.set(tk,t={song:r.k,artist:r.a,n:0,album:r.b,m:0});t.m+=m;t.n++;if(!t.album&&r.b)t.album=r.b;
    if(r.b){const bk=ak+'|'+strip(r.b);let b=B.get(bk);if(!b)B.set(bk,b={album:r.b,artist:r.a,m:0,n:0});b.m+=m;b.n++}}
  const by=(x,y)=>y.m-x.m;
  return {h:+((base?.h||0)+mins/60).toFixed(1),n:(base?.n||0)+rows.length,
    A:[...A.values()].sort(by).slice(0,na).map(x=>[x.name,Math.round(x.m),x.n]),
    T:[...T.values()].sort(by).slice(0,nt).map(x=>[x.song,x.artist,x.n,x.album,Math.round(x.m)]),
    B:[...B.values()].sort(by).slice(0,nb).map(x=>[x.album,x.artist,Math.round(x.m),x.n])};
}
function liveSummary(base,rows){
  const now=Date.now(),cut=base.through||base.at||0,delta=rows.filter(r=>r.t>cut);
  const s=JSON.parse(JSON.stringify(base));s.p=s.p||{};s.y=s.y||{};
  for(const [k,,d] of PERIODS){
    if(!d){s.p.all=addTops(base.p?.all||fromV1(base.all),delta,50,40,25);continue}
    const start=now-d*DAY;
    if(base.p?.[k]&&cut>=start)s.p[k]=addTops(base.p[k],delta,25,25,15);             // snapshot still covers this window
    else{const fresh=addTops(null,rows.filter(r=>r.t>=start),25,25,15);           // too old: rebuild from the server's plays
      const v1=k==='m1'?fromV1(base.month):k==='m12'?fromV1(base.year):null;
      s.p[k]=fresh.n||!v1?fresh:addTops(v1,delta,25,25,15)}
  }
  const byYear=new Map();for(const r of delta){const y=new Date(r.t).getFullYear();let a=byYear.get(y);if(!a)byYear.set(y,a=[]);a.push(r)}
  for(const [y,rs] of byYear)s.y[y]=addTops(base.y?.[y]||null,rs,15,15,10);
  if(delta.length){
    const plat={S:0,A:0};for(const r of delta)plat[/apple/i.test(r.v)?'A':'S']+=r.ms;
    s.plat={S:+((base.plat?.S||0)+plat.S/36e5).toFixed(1),A:+((base.plat?.A||0)+plat.A/36e5).toFixed(1)};
    const yr=new Date().getFullYear(),baseYr=new Date(cut).getFullYear();
    const thisYr=delta.filter(r=>new Date(r.t).getFullYear()===yr).reduce((m,r)=>m+r.ms,0)/36e5;
    s.thisYear=+((baseYr===yr?base.thisYear||0:0)+thisYr).toFixed(1);
    s.through=delta.at(-1).t;
  }
  // older parts of the app read these
  const t4=t=>[t[0],t[1],t[2],t[3]];
  s.all={...(base.all||{}),hours:s.p.all.h,plays:s.p.all.n,artists:s.p.all.A,tracks:s.p.all.T.map(t4)};
  s.year={...(base.year||{}),hours:s.p.m12.h,plays:s.p.m12.n,artists:s.p.m12.A,tracks:s.p.m12.T.map(t4)};
  s.month={...(base.month||{}),hours:s.p.m1.h,plays:s.p.m1.n,artists:s.p.m1.A,tracks:s.p.m1.T.map(t4)};
  s.live={plays:delta.length,at:now};s.v=2;
  return s;
}
async function refreshFriendLive(f,force){
  const base=f.base||f.summary;if(!USER||!base||!SB)return;
  const st=FLS.get(f.id)||{};if(st.busy)return;
  if(!force&&st.at&&Date.now()-st.at<60000&&st.baseAt===base.at)return;
  st.busy=true;FLS.set(f.id,st);
  try{
    const cut=base.through||base.at||0,since=base.p?cut:Math.min(cut,Date.now()-366*DAY);
    const rows=await friendRows(f,since);
    const s=liveSummary(base,rows),prev=f.summary;
    f.base=base;f.summary=s;Object.assign(st,{s,baseAt:base.at,at:Date.now(),err:null});
    const changed=!prev?.live||prev.live.plays!==s.live.plays||prev.through!==s.through;
    if(changed&&!isTyping()){const v=curView();
      if(v==='f'&&decodeURIComponent(location.hash.slice(3))===f.profile.username)viewProfile(f.profile.username);
      else if(v==='friends')render()}
  }catch(e){st.err=e;st.at=Date.now()} // database step not run yet: keep the snapshot
  finally{st.busy=false}
}
function applyFriendLive(){
  for(const f of FR?.friends||[]){const st=FLS.get(f.id);
    if(st?.s&&f.summary&&st.baseAt===f.summary.at){f.base=f.summary;f.summary=st.s}}
}
// keep live stats attached when the friends list reloads
{const _lf=loadFriends;loadFriends=async function(...a){const r=await _lf.apply(this,a);applyFriendLive();
  for(const f of FR?.friends||[])refreshFriendLive(f).catch(()=>{});return r}}
