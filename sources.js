'use strict';
/* Outside data: ListenBrainz (free), ListenBrainz Labs, MusicBrainz (free), Last.fm (optional, needs a Pro key since Dec 2026).
   Every call is throttled per service and cached in IndexedDB. */

function makeGate(ms){let p=Promise.resolve(),last=0;return ()=>(p=p.then(()=>sleep(Math.max(0,last+ms-Date.now()))).then(()=>{last=Date.now()}))}
const GATE={lfm:makeGate(220),lb:makeGate(200),labs:makeGate(250),mb:makeGate(1100)};
class HttpError extends Error{constructor(status,msg,body){super(msg);this.status=status;this.body=body}}

async function getJSON(url,{gate,headers={},method='GET',body=null,cacheFor=0,tries=3}={}){
  const ck='http:'+method+' '+url+(body?' '+body:'');
  if(cacheFor){const c=await kget(ck);if(c&&Date.now()-c.t<cacheFor)return c.v}
  let lastErr;
  for(let i=0;i<tries;i++){
    if(gate)await gate();
    let r;
    try{r=await fetch(url,{method,headers:body?{'Content-Type':'application/json',...headers}:headers,body})}
    catch(e){lastErr=new HttpError(0,'Network error reaching '+new URL(url).host);await sleep(1200*(i+1));continue}
    if(r.status===429||r.status===503||r.status===502){lastErr=new HttpError(r.status,'Busy: '+new URL(url).host);await sleep(2500*(i+1));continue}
    let j=null;try{j=await r.json()}catch(e){}
    if(!r.ok)throw new HttpError(r.status,(j&&(j.error||j.message))||('HTTP '+r.status),j);
    if(cacheFor)kset(ck,{t:Date.now(),v:j});
    return j;
  }
  throw lastErr||new Error('Request failed');
}
const WEEK=7*DAY, MONTH=30*DAY;

/* ---------- Last.fm (optional) ---------- */
const hasLfm=()=>!!prefs.lfmKey;
async function lfm(params,{cache=true}={}){
  if(!prefs.lfmKey)throw new Error('No Last.fm API key.');
  const qs=new URLSearchParams({...params,format:'json'});if(/^artist\./.test(params.method))qs.set('autocorrect','1');
  qs.set('api_key',prefs.lfmKey);
  try{
    const j=await getJSON('https://ws.audioscrobbler.com/2.0/?'+qs,{gate:GATE.lfm,cacheFor:cache?2*WEEK:0});
    if(j?.error===6)return null;
    if(j?.error)throw new HttpError(400,'Last.fm: '+j.message,j);
    return j;
  }catch(e){
    if(e.body?.error===6)return null;
    if([10,26,4,9].includes(e.body?.error)||e.status===403)throw new Error('Last.fm rejected the key. Since 1 Dec 2026 keys only work on Last.fm Pro accounts.');
    throw e;
  }
}

/* ---------- ListenBrainz ---------- */
const LB='https://api.listenbrainz.org/1';
const lbHeaders=()=>prefs.lbToken?{Authorization:'Token '+prefs.lbToken}:{};
const hasLbToken=()=>!!prefs.lbToken;

// Pull listens newer than what we have (or the newest few thousand if nothing yet). Full history comes from the export zip.
async function syncListenBrainz(onPage){
  const user=prefs.lbUser.trim();if(!user)throw new Error('Add your ListenBrainz username first.');
  const have=RAW.B.reduce((m,p)=>p.t>m?p.t:m,0);
  const got=[];let pages=0;
  if(have){
    let min=Math.floor(have/1000);
    for(;pages<25;pages++){
      const j=await getJSON(`${LB}/user/${encodeURIComponent(user)}/listens?min_ts=${min}&count=1000`,{gate:GATE.lb,headers:lbHeaders()});
      const ls=j?.payload?.listens||[];if(!ls.length)break;
      for(const x of ls){const p=lbListen(x);if(p)got.push(p)}
      const mx=Math.max(...ls.map(x=>+x.listened_at));onPage&&onPage(got.length);
      if(ls.length<1000||mx<=min)break;min=Math.floor(mx);
    }
  }else{
    let max=Math.floor(Date.now()/1000)+60;
    for(;pages<5;pages++){
      const j=await getJSON(`${LB}/user/${encodeURIComponent(user)}/listens?max_ts=${max}&count=1000`,{gate:GATE.lb,headers:lbHeaders()});
      const ls=j?.payload?.listens||[];if(!ls.length)break;
      for(const x of ls){const p=lbListen(x);if(p)got.push(p)}
      onPage&&onPage(got.length);if(ls.length<1000)break;max=Math.min(...ls.map(x=>+x.listened_at));
    }
  }
  const seen=new Set(RAW.B.map(p=>p.t+'|'+p.k));let added=0;
  for(const p of got){const k=p.t+'|'+p.k;if(seen.has(k))continue;seen.add(k);RAW.B.push(p);added++}
  RAW.B.sort((a,b)=>a.t-b.t);await kset('raw:B',RAW.B);await saveMb();await saveCaa();
  return {added,fresh:!have};
}

async function labsSimilar(mbid){
  // Labs needs an algorithm name; try the one ListenBrainz's own artist pages use first.
  const ALGS=['session_based_days_7500_session_300_contribution_3_threshold_10_limit_100_filter_True_skip_30',
              'session_based_days_7500_session_300_contribution_5_threshold_10_limit_100_filter_True_skip_30',
              'session_based_days_9000_session_300_contribution_5_threshold_15_limit_50_skip_30'];
  const start=labsSimilar.alg||0;
  for(let i=start;i<ALGS.length;i++){
    try{
      const j=await getJSON(`https://labs.api.listenbrainz.org/similar-artists/json?artist_mbids=${mbid}&algorithm=${ALGS[i]}`,{gate:GATE.labs,cacheFor:MONTH});
      const list=(Array.isArray(j)?j:[]).filter(x=>x&&x.artist_mbid&&x.name&&x.artist_mbid!==mbid);
      labsSimilar.alg=i;
      const mx=Math.max(1,...list.map(x=>+x.score||0));
      return list.map(x=>({name:x.name,mbid:x.artist_mbid,match:(+x.score||0)/mx,type:x.type,comment:x.comment}));
    }catch(e){if(e.status===400&&i<ALGS.length-1)continue;if(e.status===400)return [];throw e}
  }
  return [];
}
async function lbRadioSimilar(mbid){ // fallback when Labs is unavailable: no scores, so rank by listen count
  const j=await getJSON(`${LB}/lb-radio/artist/${mbid}?mode=easy&max_similar_artists=40&max_recordings_per_artist=1&pop_begin=0&pop_end=100`,{gate:GATE.lb,cacheFor:WEEK});
  const out=[];for(const [k,arr] of Object.entries(j||{})){if(k===mbid||!arr?.length)continue;out.push({name:arr[0].similar_artist_name,mbid:k,match:0})}
  out.forEach((o,i)=>o.match=1-i/(out.length+1));return out;
}
async function lbPopularity(mbids){
  const res=new Map();
  for(let i=0;i<mbids.length;i+=500){
    const chunk=mbids.slice(i,i+500);
    try{const j=await getJSON(`${LB}/popularity/artist`,{gate:GATE.lb,method:'POST',body:JSON.stringify({artist_mbids:chunk}),headers:lbHeaders(),cacheFor:WEEK});
      for(const x of j||[])if(x?.artist_mbid)res.set(x.artist_mbid,{users:x.total_user_count||0,listens:x.total_listen_count||0})}catch(e){}
  }
  return res;
}
async function lbTopRecordings(mbid){
  if(!prefs.lbToken)throw new Error('Add your free ListenBrainz token on the Data tab to see top songs.');
  const j=await getJSON(`${LB}/popularity/top-recordings-for-artist/${mbid}`,{gate:GATE.lb,headers:lbHeaders(),cacheFor:WEEK});
  return (Array.isArray(j)?j:[]).map(r=>({name:r.recording_name,listeners:r.total_user_count||0,plays:r.total_listen_count||0}));
}
async function lbFreshReleases(){
  const j=await getJSON(`${LB}/explore/fresh-releases/?days=90&past=true&future=true&sort=release_date`,{gate:GATE.lb,cacheFor:6*36e5});
  return j?.payload?.releases||[];
}

/* ---------- MusicBrainz ---------- */
const MB='https://musicbrainz.org/ws/2';
const luc=s=>String(s).replace(/([+\-&|!(){}\[\]^"~*?:\\\/])/g,'\\$1');
const mbInfo=a=>({mbid:a.id,name:a.name,type:a.type||'',country:a.country||a.area?.name||'',dis:a.disambiguation||'',
  begin:(a['life-span']?.begin||'').slice(0,4),tags:(a.tags||[]).sort((x,y)=>y.count-x.count).map(t=>t.name.toLowerCase()).slice(0,8)});
async function mbSearchArtist(name){
  const j=await getJSON(`${MB}/artist/?query=${encodeURIComponent('artist:"'+luc(name)+'"')}&fmt=json&limit=5`,{gate:GATE.mb,cacheFor:6*MONTH});
  const list=j?.artists||[],k=normA(name);
  const best=list.find(a=>normA(a.name)===k&&+a.score>=90)||list.find(a=>(a.aliases||[]).some(x=>normA(x.name)===k))||(list[0]&&+list[0].score>=98?list[0]:null);
  return best?mbInfo(best):null;
}
async function mbArtistsByIds(ids){
  const res=new Map();
  for(let i=0;i<ids.length;i+=40){
    const q=ids.slice(i,i+40).map(x=>'arid:'+x).join(' OR ');
    try{const j=await getJSON(`${MB}/artist/?query=${encodeURIComponent(q)}&fmt=json&limit=100`,{gate:GATE.mb,cacheFor:MONTH});
      for(const a of j?.artists||[])res.set(a.id,mbInfo(a))}catch(e){}
  }
  return res;
}
async function mbRecordingArtist(title,album){
  let q='recording:"'+luc(title)+'"';if(album)q+=' AND release:"'+luc(album)+'"';
  const j=await getJSON(`${MB}/recording/?query=${encodeURIComponent(q)}&fmt=json&limit=5`,{gate:GATE.mb,cacheFor:6*MONTH});
  const r=(j?.recordings||[]).find(x=>normT(x.title)===normT(title))||j?.recordings?.[0];
  return r?.['artist-credit']?.[0]?.name||'';
}
const MBINFO=new Map();
async function resolveArtist(k,name){
  if(MBINFO.has(k))return MBINFO.get(k);
  let info=null;const known=MBMAP.get(k);
  const cached=await kget('mbi:'+k);
  if(cached&&(cached.info||Date.now()-cached.t<MONTH))info=cached.info;
  else{
    let ok=true;try{info=await mbSearchArtist(name)}catch(e){info=null;ok=false}
    if(ok)kset('mbi:'+k,{t:Date.now(),info}); // network failures are not cached
  }
  // an MBID learned from your own ListenBrainz listens beats a name search
  if(known&&info?.mbid!==known)info={mbid:known,name,type:'',country:'',dis:'',begin:'',tags:[]};
  if(info?.mbid&&!MBMAP.has(k))MBMAP.set(k,info.mbid);
  MBINFO.set(k,info);return info;
}

/* ---------- history fixers / Last.fm scrobble import ---------- */
async function fixUnknownArtists(onProgress){
  const miss=new Map();for(const p of RAW.A)if(!p.a){const k=fixKey(p.k,p.b);if(prefs.fixes[k])continue;const o=miss.get(k)||{k:p.k,b:p.b,n:0};o.n++;miss.set(k,o)}
  const list=[...miss.entries()].sort((a,b)=>b[1].n-a[1].n).slice(0,200);let done=0,got=0;
  for(const [key,o] of list){
    let a='';try{a=await mbRecordingArtist(o.k,o.b)}catch(e){}
    if(!a&&hasLfm()){try{const j=await lfm({method:'track.search',track:o.k,limit:'5'});const r=[].concat(j?.results?.trackmatches?.track||[]);a=(r.find(x=>normT(x.name)===normT(o.k))||r[0])?.artist||''}catch(e){}}
    if(a){prefs.fixes[key]=a;got++}done++;onProgress&&onProgress(done,list.length);
    if(done%20===0)await savePrefs();
  }
  await savePrefs();return {got,total:list.length};
}
async function importLastfmScrobbles(onPage){
  const user=prefs.lfmUser.trim();if(!user)throw new Error('Add your Last.fm username first.');
  const out=[];let page=1,pages=1;
  do{const j=await lfm({method:'user.getrecenttracks',user,limit:'200',page:String(page)},{cache:false});
    const r=j?.recenttracks;pages=Math.min(+(r?.['@attr']?.totalPages||1),1000);
    for(const x of [].concat(r?.track||[])){if(x['@attr']?.nowplaying||!x.date)continue;
      out.push({t:+x.date.uts*1000,a:x.artist?.['#text']||x.artist?.name||'',k:x.name,b:x.album?.['#text']||'',ms:null,sk:0})}
    onPage&&onPage(page,pages);page++}while(page<=pages);
  RAW.L=out;await kset('raw:L',RAW.L);return out.length;
}
