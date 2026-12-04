'use strict';
/* Crossfade core: helpers, storage, normalisation, merged play index, file importers, backup. */

const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const DAY=864e5, YEAR=365.25*DAY, EST=210000; // EST: assumed length of a scrobble with no duration
const SRC={S:{n:'Spotify',c:'var(--sp)'},A:{n:'Apple Music',c:'var(--am)'},X:{n:'Crossfade Live',c:'var(--cx)'},B:{n:'ListenBrainz',c:'var(--am)'}};
const SRCS=['S','A','X','B'];
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const fmtN=n=>Math.round(n).toLocaleString();
const fmtK=n=>n>=1e6?(n/1e6).toFixed(n>=1e7?0:1)+'M':n>=1e4?Math.round(n/1e3)+'k':fmtN(n);
const fmtH=ms=>{const h=ms/36e5;return h>=100?fmtN(h)+' h':h>=1?h.toFixed(1)+' h':Math.round(ms/6e4)+' min'};
const fmtD=t=>new Date(t).toLocaleDateString(undefined,{month:'short',year:'numeric'});
const fmtDay=t=>new Date(t).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'});
const PLAYERS={apple:['Apple Music',q=>'https://music.apple.com/search?term='+encodeURIComponent(q)],spotify:['Spotify',q=>'https://open.spotify.com/search/'+encodeURIComponent(q)],
};
let _player=null;
function playerId(){ // the person's choice, else the service they've used most lately
  if(prefs.player&&prefs.player!=='auto'&&PLAYERS[prefs.player])return prefs.player;
  if(_player)return _player;
  const c={};const map={S:'spotify',A:'apple'},vmap={Spotify:'spotify','Apple Music':'apple'};
  const cut=(P.at(-1)?.t||0)-90*DAY;for(let i=P.length-1;i>=0&&P[i].t>=cut;i--){const id=vmap[P[i].v]||map[P[i].s];if(id)c[id]=(c[id]||0)+1}
  _player=Object.entries(c).sort((a,b)=>b[1]-a[1])[0]?.[0]||'apple';return _player;
}
const playerName=()=>PLAYERS[playerId()][0];
const appleUrl=q=>PLAYERS[playerId()][1](q); // (kept name: links not tied to one play go through here)
// A specific play opens on the platform it was played on; anything else falls back to the setting.
const platOf=x=>{const v=String(x?.via||x?.v||'');if(/spotify/i.test(v)||x?.s==='S')return 'spotify';if(/apple/i.test(v)||x?.s==='A')return 'apple';
  const sn=typeof HUB!=='undefined'&&HUB.serverNow;if(sn&&sn.playing&&/spotify/i.test(sn.source||'')&&normT(sn.track||'')===normT(x?.k||''))return 'spotify';return playerId()};
const openUrlFor=(x,q)=>PLAYERS[platOf(x)][1](q);
const openNameFor=x=>PLAYERS[platOf(x)][0];
const msOf=p=>p.ms??p.d??EST;
const blank=()=>({S:[],A:[],X:[],B:[]});

/* ---------- storage (IndexedDB, best-effort) ---------- */
let dbp=null;
const db=()=>dbp||(dbp=new Promise((res,rej)=>{try{const r=indexedDB.open('crossfade',1);r.onupgradeneeded=()=>r.result.createObjectStore('kv');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)}catch(e){rej(e)}}));
async function kget(k){try{const d=await db();return await new Promise((res,rej)=>{const q=d.transaction('kv').objectStore('kv').get(k);q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error)})}catch(e){return undefined}}
async function kset(k,v){try{const d=await db();await new Promise((res,rej)=>{const tx=d.transaction('kv','readwrite');tx.objectStore('kv').put(v,k);tx.oncomplete=res;tx.onerror=()=>rej(tx.error)})}catch(e){}}
async function kclear(){try{const d=await db();await new Promise(res=>{const tx=d.transaction('kv','readwrite');tx.objectStore('kv').clear();tx.oncomplete=res;tx.onerror=res})}catch(e){}}

/* ---------- normalisation: "Song (Remastered 2011)" on Spotify == "Song" on Apple ---------- */
const strip=s=>String(s||'').normalize('NFKD').replace(/[̀-ͯ]/g,'').toLowerCase();
const aCache=new Map(), tCache=new Map();
function normA(a){let r=aCache.get(a);if(r!==undefined)return r;
  r=strip(a).replace(/\s+(feat\.?|ft\.?|featuring)\s+.*$/,'').replace(/&/g,' and ').replace(/[^\p{L}\p{N}]+/gu,' ').trim().replace(/^the /,'')||'?';
  aCache.set(a,r);return r}
function normT(t){let r=tCache.get(t);if(r!==undefined)return r;
  const s=strip(t).replace(/\s*[\(\[][^\)\]]*(feat|ft\.|with |remaster|version|edit|mono|stereo|explicit|clean|bonus|deluxe|anniversary)[^\)\]]*[\)\]]/g,'')
    .replace(/\s+-\s+.*(remaster|version|edit|mono|stereo|explicit|anniversary|bonus).*$/,'').replace(/\s+(feat\.?|ft\.?)\s+.*$/,'');
  r=s.replace(/[^\p{L}\p{N}]+/gu,' ').trim()||'?';tCache.set(t,r);return r}
const fixKey=(k,b)=>normT(k)+'|'+strip(b);
const lb=(arr,x)=>{let lo=0,hi=arr.length;while(lo<hi){const m=(lo+hi)>>1;if(arr[m]<x)lo=m+1;else hi=m}return lo};

/* ---------- state ---------- */
let RAW=blank(), META={demo:false}, P=[], IDX=null;
const DEFAULT_PREFS={player:'auto',minSec:30,lbUser:'',lbToken:'',hl:2,pop:.4,seeds:40,known:3,fixes:{},likes:[],nopes:[],req:{},ob:{},themeChoice:'auto',vibe:null,cloud:true,share:true};
let prefs={...DEFAULT_PREFS};
const savePrefs=()=>kset('prefs',prefs);
const NAMES=new Map();       // artistKey -> display name
const MBMAP=new Map();       // artistKey -> MusicBrainz artist id (from ListenBrainz data or lookups)
const saveMb=()=>kset('mbmap',Object.fromEntries(MBMAP));
const aName=k=>k==='?'?'Unknown artist':(NAMES.get(k)||k);

function rebuild(){
  const minMs=prefs.minSec*1000;
  // Live plays (Crossfade, ListenBrainz) are dropped when Spotify/Apple exports (or an earlier live source)
  // already has the same song title within 15 minutes, so a play is never counted twice.
  const byTitle=new Map(),W=15*6e4;
  const addT=(k,t)=>{let a=byTitle.get(k);if(!a)byTitle.set(k,a=[]);a.push(t)};
  const sortAll=()=>{for(const a of byTitle.values())a.sort((x,y)=>x-y)};
  const isDup=p=>{const a=byTitle.get(normT(p.k));if(!a)return false;const i=lb(a,p.t-W);return i<a.length&&a[i]<=p.t+W};
  if(RAW.X.length||RAW.B.length){for(const s of ['S','A'])for(const p of RAW[s])addT(normT(p.k),p.t);sortAll()}
  const out=[],nameCount=new Map(),short=[],dup={X:0,B:0};
  const push=(p,s)=>{
    let a=p.a;if(!a&&s==='A')a=prefs.fixes[fixKey(p.k,p.b)]||'';
    const ak=a?normA(a):'?';
    out.push({t:p.t,s,a,k:p.k,b:p.b||'',ms:p.ms,d:p.d,sk:p.sk||0,v:p.v,ak,tk:ak+'|'+normT(p.k),...(p.art?{art:p.art}:{})});
    if(p.art&&typeof seedArt==='function')seedArt(a||p.a,p.b,p.k,p.art);
    if(a){let m=nameCount.get(ak);if(!m)nameCount.set(ak,m=new Map());m.set(a,(m.get(a)||0)+1)}
  };
  for(const s of ['S','A'])for(const p of RAW[s]){if(p.ms!=null&&p.ms<minMs){short.push(p.t);continue}push(p,s)}
  // Crossfade Live plays (Spotify sync) come next, then ListenBrainz (Apple Music); each skips plays already counted
  // Live plays are shown under the platform they were played on (Apple Music or Spotify), however they arrived.
  // Every play belongs to Spotify or Apple Music. Plays that don't say which (e.g. old imported history)
  // go to the platform you mostly used that month; with nothing known that month, to Spotify before
  // your first known Apple Music play and Apple Music after it.
  const known=new Map();let firstA=Infinity;
  const note=(t,k)=>{const d=new Date(t),mk=d.getFullYear()*12+d.getMonth();let m=known.get(mk);if(!m)known.set(mk,m={S:0,A:0});m[k]++;if(k==='A'&&t<firstA)firstA=t};
  for(const p of RAW.S)note(p.t,'S');for(const p of RAW.A)note(p.t,'A');
  for(const r of [RAW.X,RAW.B])for(const p of r){if(p.v==='Apple Music')note(p.t,'A');else if(p.v==='Spotify')note(p.t,'S')}
  const plat=p=>{if(p.v==='Apple Music')return 'A';if(p.v==='Spotify')return 'S';
    const d=new Date(p.t),m=known.get(d.getFullYear()*12+d.getMonth());if(m&&(m.S||m.A))return m.S>m.A?'S':'A';
    return firstA<Infinity&&p.t<firstA?'S':'A'};
  const keptX=[];for(const p of RAW.X){if(isDup(p)){dup.X++;continue}push(p,plat(p));keptX.push(p)}
  if(keptX.length&&RAW.B.length){for(const p of keptX)addT(normT(p.k),p.t);sortAll()}
  for(const p of RAW.B){if(isDup(p)){dup.B++;continue}push(p,plat(p))}
  out.sort((x,y)=>x.t-y.t);P=out;NAMES.clear();_player=null;
  for(const [k,m] of nameCount){let best='',n=-1;for(const [d,c] of m)if(c>n){n=c;best=d}NAMES.set(k,best)}
  const art=new Map(),played=new Set(),months=new Map(),years=new Set();
  for(const p of P){
    const d=new Date(p.t),mk=d.getFullYear()*12+d.getMonth();years.add(d.getFullYear());
    let mo=months.get(mk);if(!mo)months.set(mk,mo={S:0,A:0,X:0,B:0});mo[p.s]+=msOf(p);
    let o=art.get(p.ak);if(!o)art.set(p.ak,o={ms:0,n:0,first:p.t,last:p.t,years:new Set()});
    o.ms+=msOf(p);o.n++;o.last=p.t;o.years.add(d.getFullYear());played.add(p.tk);
  }
  short.sort((x,y)=>x-y);
  // a platform switch is only shown when the data shows one: one service stops around when the other starts
  const span=r=>r.length?[r.reduce((m,p)=>p.t<m?p.t:m,Infinity),r.reduce((m,p)=>p.t>m?p.t:m,0)]:null;
  const pS=P.filter(p=>p.s==='S'),pA=P.filter(p=>p.s==='A'),sS=span(pS),sA=span(pA);let sw=null;
  if(sS&&sA&&pS.length>100&&pA.length>100){
    if(sA[0]>sS[0]&&sS[1]<sA[0]+60*DAY)sw={t:sA[0],to:'Apple Music'};else if(sS[0]>sA[0]&&sA[1]<sS[0]+60*DAY)sw={t:sS[0],to:'Spotify'}}
  IDX={art,played,months,short,dup,years:[...years].sort(),first:P[0]?.t,last:P.at(-1)?.t,switchT:sw?.t||null,switchTo:sw?.to||'',
       unknownA:RAW.A.filter(p=>!p.a&&!prefs.fixes[fixKey(p.k,p.b)]).length};
  if(typeof scheduleSync==='function')scheduleSync();
}

function agg({from=-Infinity,to=Infinity,src=null,ak=null}={}){
  const A=new Map,T=new Map,B=new Map,bySrc={S:0,A:0,X:0,B:0};let ms=0,n=0,sk=0;
  const add=(M,k,m,p)=>{let o=M.get(k);if(!o)M.set(k,o={k,ms:0,n:0,first:p.t,last:p.t,p,src:{S:0,A:0,X:0,B:0}});o.ms+=m;o.n++;o.last=p.t;o.src[p.s]+=m};
  const i0=from===-Infinity?0:lbT(from);
  for(let i=i0;i<P.length;i++){const p=P[i];if(p.t>=to)break;if((src&&p.s!==src)||(ak&&p.ak!==ak))continue;
    const m=msOf(p);ms+=m;n++;sk+=p.sk;bySrc[p.s]+=m;add(A,p.ak,m,p);add(T,p.tk,m,p);if(p.b)add(B,p.ak+'|'+strip(p.b),m,p)}
  return {A,T,B,ms,n,sk,bySrc};
}
function lbT(t){let lo=0,hi=P.length;while(lo<hi){const m=(lo+hi)>>1;if(P[m].t<t)lo=m+1;else hi=m}return lo}
function skipRate(a,from=-Infinity,to=Infinity){const sh=lb(IDX.short,to)-lb(IDX.short,from),tot=a.n+sh;return tot?((a.sk+sh)/tot*100).toFixed(1)+'%':'0%'}
const topN=(M,by='ms',n=10,skipUnknown=false)=>[...M.values()].filter(o=>!skipUnknown||!o.k.startsWith('?')).sort((a,b)=>b[by]-a[by]).slice(0,n);
function weights(){const now=Date.now(),hl=+prefs.hl,w=new Map();
  for(const p of P){if(p.ak==='?')continue;const f=hl>=10?1:Math.pow(.5,(now-p.t)/(hl*YEAR));w.set(p.ak,(w.get(p.ak)||0)+msOf(p)*f)}return w}

/* ---------- logging / toast ---------- */
const LOG=[];function log(m){LOG.push(m);const el=$('#log');if(el){el.textContent=LOG.join('\n');el.scrollTop=1e9}}
let toastT;function toast(msg,action){const el=$('#toast');el.innerHTML=esc(msg)+(action?` <button class="sm" id="toastBtn">${esc(action.label)}</button>`:'');el.hidden=false;
  if(action)$('#toastBtn').onclick=()=>{el.hidden=true;action.fn()};clearTimeout(toastT);if(!action)toastT=setTimeout(()=>el.hidden=true,4000)}

/* ---------- file importers ---------- */
const RELEVANT=/streaming_?history|play activity|library tracks|track play history|recently played|daily tracks|(^|\/)listens(\/|\.json)|crossfade-backup/i;
async function walkZip(zip,out,depth){
  for(const f of Object.values(zip.files)){
    if(f.dir)continue;const base=f.name.split('/').pop();
    if(/\.zip$/i.test(base)){if(depth<4){try{await walkZip(await JSZip.loadAsync(await f.async('arraybuffer')),out,depth+1)}catch(e){log('Could not open nested zip '+base)}}}
    else if(/\.(json|jsonl|csv)$/i.test(base)&&RELEVANT.test(f.name)&&!/video|podcast|audiobook/i.test(base))out.push({name:f.name,get:()=>f.async('string')});
  }
}
function parseCSV(text,onRow){return new Promise(res=>{let fields=null;
  Papa.parse(text,{header:true,skipEmptyLines:true,step:r=>{if(!fields)fields=r.meta.fields||[];onRow(r.data,fields)},complete:()=>res(fields||[])})})}
const pick=(fields,names)=>{const low=fields.map(f=>f.trim().toLowerCase());for(const n of names){const i=low.indexOf(n);if(i>=0)return fields[i]}return null};

// ListenBrainz listen (export line or API item) -> play; also learns artist MBIDs
function lbListen(x){
  const m=x.track_metadata||{},mm=m.mbid_mapping||{},ai=m.additional_info||{};
  if(!m.track_name||!m.artist_name)return null;
  const arts=mm.artists||[];
  if(arts.length){for(const a of arts)if(a.artist_mbid&&a.artist_credit_name){const k=normA(a.artist_credit_name);if(!MBMAP.has(k))MBMAP.set(k,a.artist_mbid)}}
  else if(mm.artist_mbids?.length===1){const k=normA(m.artist_name);if(!MBMAP.has(k))MBMAP.set(k,mm.artist_mbids[0])}
  if(mm.caa_id&&mm.caa_release_mbid&&m.release_name){const ck=albumKey(m.artist_name,m.release_name);if(!CAA.has(ck))CAA.set(ck,`https://coverartarchive.org/release/${mm.caa_release_mbid}/${mm.caa_id}-500.jpg`)}
  const d=+ai.duration_ms||(+ai.duration?ai.duration*1000:0)||null;
  const v=typeof serviceOf==='function'?serviceOf(ai):'';
  return {t:Math.round(+x.listened_at*1000),a:m.artist_name,k:m.track_name,b:m.release_name||'',ms:null,d,sk:0,...(v?{v}:{})};
}

async function importFiles(files,after){
  const items=[];log('Reading '+files.length+' file(s)…');
  for(const f of files){
    if(/crossfade-backup/i.test(f.name)){await restoreBackup(f);continue}
    if(/\.zip$/i.test(f.name)){try{await walkZip(await JSZip.loadAsync(f),items,0)}catch(e){log('Could not open '+f.name+': '+e.message)}}
    else items.push({name:f.name,get:()=>f.text()});
  }
  const spExt=[],spBasic=[],apRows=[],lbRows=[],lib=new Map(),libT=new Map(),helper=new Map();let sawPlayEnd=false;
  for(const it of items){
    let text;try{text=await it.get()}catch(e){log('Skipped '+it.name);continue}
    const base=it.name.split('/').pop();
    if(/\.jsonl$/i.test(base)){let n=0;for(const line of text.split('\n')){if(!line.trim())continue;try{const p=lbListen(JSON.parse(line));if(p){lbRows.push(p);n++}}catch(e){}}
      if(n)log('ListenBrainz listens: '+it.name+' ('+n+')');continue}
    if(/\.json$/i.test(base)){
      let j;try{j=JSON.parse(text)}catch(e){log('Not valid JSON: '+base);continue}
      if(j&&j.app==='crossfade'){await restoreBackupData(j);continue}
      if(j?.payload?.listens)j=j.payload.listens;
      if(!Array.isArray(j)||!j.length)continue;const f=j[0];
      if('ts' in f&&'ms_played' in f){for(const r of j){if(!r.master_metadata_track_name)continue;const ms=+r.ms_played||0;
        spExt.push({t:Date.parse(r.ts)-ms,a:r.master_metadata_album_artist_name||'',k:r.master_metadata_track_name,b:r.master_metadata_album_album_name||'',ms,sk:(r.skipped===true||(r.reason_end==='fwdbtn'&&ms<60000))?1:0})}
        log('Spotify extended history: '+base+' ('+j.length+' rows)')}
      else if('endTime' in f&&'trackName' in f){for(const r of j){if(!r.trackName||!r.artistName)continue;const ms=+r.msPlayed||0;
        spBasic.push({t:Date.parse(r.endTime.replace(' ','T')+':00Z')-ms,a:r.artistName,k:r.trackName,b:'',ms,sk:0})}
        log('Spotify basic history: '+base)}
      else if('listened_at' in f&&'track_metadata' in f){let n=0;for(const x of j){const p=lbListen(x);if(p){lbRows.push(p);n++}}log('ListenBrainz listens: '+base+' ('+n+')')}
      else if('Title' in f&&('Artist' in f||'Album Artist' in f)){for(const r of j){const a=r.Artist||r['Album Artist'];if(!r.Title||!a)continue;
        lib.set(fixKey(r.Title,r.Album||''),a);const tk=normT(r.Title);libT.set(tk,libT.has(tk)&&libT.get(tk)!==a?null:a)}
        log('Apple library tracks: '+base+' ('+j.length+')')}
      continue;
    }
    let kind=null;const c={};
    await parseCSV(text,(row,fields)=>{
      if(!kind){
        c.title=pick(fields,['song name','content name','track name','title']);
        c.artist=pick(fields,['artist name','container artist name','content artist name','song artist name']);
        c.album=pick(fields,['album name','container album name']);
        c.start=pick(fields,['event start timestamp','event timestamp','play date utc']);
        c.end=pick(fields,['event end timestamp']);
        c.dur=pick(fields,['play duration milliseconds']);c.media=pick(fields,['media duration in milliseconds']);
        c.evt=pick(fields,['event type']);c.reason=pick(fields,['end reason type']);
        c.desc=pick(fields,['track description','track name']);
        kind=c.dur&&c.title&&(c.start||c.end)?'play':c.desc?'helper':'skip';
      }
      if(kind==='play'){
        const title=row[c.title];if(!title)return;
        let ms=+row[c.dur]||0;const media=+row[c.media]||0;if(ms<=0)return;
        if(media>0)ms=Math.min(ms,media*1.2);ms=Math.min(ms,30*60000);
        const evt=c.evt?String(row[c.evt]||''):'';if(evt==='PLAY_END')sawPlayEnd=true;
        let t=c.start&&row[c.start]?Date.parse(row[c.start]):NaN;if(isNaN(t)&&c.end&&row[c.end])t=Date.parse(row[c.end])-ms;if(isNaN(t))return;
        apRows.push({t,a:c.artist?(row[c.artist]||''):'',k:title,b:c.album?(row[c.album]||''):'',ms:Math.round(ms),sk:/skip/i.test(row[c.reason]||'')?1:0,evt});
      }else if(kind==='helper'){
        const d=String(row[c.desc]||''),i=d.indexOf(' - ');if(i>0)helper.set(normT(d.slice(i+3)),d.slice(0,i));
      }
    });
    if(kind==='play')log('Apple Music play activity: '+base);else if(kind==='helper')log('Apple helper file: '+base);
  }
  if(META.demo&&(spExt.length||spBasic.length||apRows.length||lbRows.length)){RAW=blank();META.demo=false;META.forcePush=true;await kset('meta',META);await Promise.all(SRCS.map(s=>kset('raw:'+s,[])))}
  const dedupe=rows=>{const seen=new Set();return rows.filter(p=>{const k=p.t+'|'+p.k;if(seen.has(k))return false;seen.add(k);return true})};
  const sp=spExt.length?spExt:spBasic;
  if(sp.length){RAW.S=dedupe(sp);await kset('raw:S',RAW.S);
    log('✓ Spotify: '+fmtN(RAW.S.length)+' plays'+(spExt.length?'':' (basic package only covers about a year; request Extended streaming history for everything)'))}
  if(apRows.length){
    let rows=sawPlayEnd?apRows.filter(r=>r.evt==='PLAY_END'):apRows;let filled=0;
    rows=dedupe(rows).map(r=>{let a=r.a;if(!a){a=lib.get(fixKey(r.k,r.b))||libT.get(normT(r.k))||helper.get(normT(r.k))||'';if(a)filled++}
      return {t:r.t,a,k:r.k,b:r.b,ms:r.ms,sk:r.sk}});
    RAW.A=rows;await kset('raw:A',RAW.A);const miss=rows.filter(r=>!r.a).length;
    log('✓ Apple Music: '+fmtN(rows.length)+' plays'+(filled?', '+fmtN(filled)+' artist names recovered from your library':'')+(miss?', '+fmtN(miss)+' still missing an artist (use “Fix unknown artists”)':''));
  }
  if(lbRows.length){
    // an export replaces older ListenBrainz data but keeps anything synced after it
    const maxT=lbRows.reduce((m,p)=>p.t>m?p.t:m,0);
    RAW.B=dedupe(lbRows.concat(RAW.B.filter(p=>p.t>maxT)));await kset('raw:B',RAW.B);await saveMb();await saveCaa();
    if(lbRows.length>500){prefs.ob={...prefs.ob,lbx:true};await savePrefs()}
    rebuild();log('✓ ListenBrainz: '+fmtN(RAW.B.length)+' listens. '+fmtN(IDX.dup.B)+' are already in your Spotify/Apple data and are skipped; the rest fill gaps.');
  }
  if(!sp.length&&!apRows.length&&!lbRows.length&&items.length)log('No listening history found in those files. Expected Spotify Streaming_History_Audio_*.json, Apple “Play Activity” CSV, or a ListenBrainz export zip.');
  rebuild();after&&after();
}

/* ---------- backup / restore ---------- */
async function makeBackup(){
  const {lfmKey,lfmUser,lbToken,...safePrefs}=prefs; // keys and tokens are never written to backups
  const data={app:'crossfade',v:2,at:Date.now(),META,prefs:safePrefs,mbmap:Object.fromEntries(MBMAP),RAW};
  const json=JSON.stringify(data),stamp=new Date().toLocaleDateString('en-CA');
  let blob,name;
  if(typeof CompressionStream!=='undefined'){blob=await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'))).blob();name=`crossfade-backup-${stamp}.json.gz`}
  else{blob=new Blob([json],{type:'application/json'});name=`crossfade-backup-${stamp}.json`}
  const file=new File([blob],name,{type:blob.type||'application/octet-stream'});
  if(navigator.canShare&&navigator.canShare({files:[file]})&&/iPhone|iPad|Android/i.test(navigator.userAgent)){
    try{await navigator.share({files:[file],title:'Crossfade backup'});return name}catch(e){if(e.name==='AbortError')return null}}
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;document.body.appendChild(a);a.click();
  setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},2000);return name;
}
async function restoreBackup(file){
  try{let text;
    if(/\.gz$/i.test(file.name)){text=await new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).text()}else text=await file.text();
    await restoreBackupData(JSON.parse(text));
  }catch(e){log('Could not read backup: '+e.message)}
}
async function restoreBackupData(j){
  if(j.app!=='crossfade'||!j.RAW){log('That file is not a Crossfade backup.');return}
  RAW={...blank(),...j.RAW};META=j.META||{demo:false};
  prefs={...DEFAULT_PREFS,...j.prefs,lbToken:prefs.lbToken};delete prefs.lfmKey;delete prefs.lfmUser;
  MBMAP.clear();for(const [k,v] of Object.entries(j.mbmap||{}))MBMAP.set(k,v);
  await Promise.all([...SRCS.map(s=>kset('raw:'+s,RAW[s])),kset('meta',META),savePrefs(),saveMb()]);
  log('✓ Restored backup from '+fmtDay(j.at)+': '+SRCS.map(s=>SRC[s].n+' '+fmtN(RAW[s].length)).join(', '));
}

/* ---------- demo data (clearly labelled; replaced on first real import) ---------- */
const isDemoPlay=p=>/^Demo track \d+$/.test(p.k||'')&&/demo album/.test(p.b||'');
async function purgeDemo(){ // removes demo plays that leaked into real data (e.g. from an older cloud copy)
  if(META.demo)return 0;let n=0;
  for(const s of SRCS){const before=RAW[s].length;RAW[s]=RAW[s].filter(p=>!isDemoPlay(p));if(RAW[s].length!==before){n+=before-RAW[s].length;await kset('raw:'+s,RAW[s])}}
  if(n){META.forcePush=true;prefs.vibe=null;await kset('meta',META);await savePrefs()}
  return n;
}
async function exitDemo(){
  RAW=blank();META={...META,demo:false,forcePush:true};
  await Promise.all([...SRCS.map(s=>kset('raw:'+s,[])),kset('meta',META)]);rebuild();
}
async function loadDemo(){
  const ART=[['Radiohead',2015,2026,9],['Arctic Monkeys',2015,2019,8],['Frank Ocean',2016,2026,8],['Tame Impala',2015,2023,7],['The National',2017,2026,6],['Kendrick Lamar',2015,2026,7],['Bon Iver',2015,2021,5],['Fleet Foxes',2017,2022,4],
    ['Mitski',2018,2026,7],['Phoebe Bridgers',2019,2026,8],['Big Thief',2019,2026,6],['Japanese Breakfast',2021,2026,5],['Khruangbin',2018,2024,5],['Mac DeMarco',2015,2019,6],['Alvvays',2016,2026,4],['Turnstile',2022,2026,4],
    ['Fred again..',2022,2026,6],['SZA',2017,2026,5],['Sufjan Stevens',2015,2026,4],['The Strokes',2015,2020,5],['LCD Soundsystem',2016,2022,4],['Beach House',2015,2026,5],['Vampire Weekend',2015,2024,5],['boygenius',2023,2026,5],['Hozier',2015,2018,3]];
  const sw=Date.now()-240*DAY,start=new Date(2015,5,1).getTime(),S=[],A=[];let seed=7;const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647;
  for(let d=start;d<Date.now();d+=DAY){const y=new Date(d).getFullYear(),pool=ART.filter(a=>y>=a[1]&&y<=a[2]),tot=pool.reduce((s,a)=>s+a[3],0),n=8+Math.floor(rnd()*30);
    for(let i=0;i<n;i++){let r=rnd()*tot,a=pool[0];for(const x of pool){r-=x[3];if(r<=0){a=x;break}}
      const tn=1+Math.floor(Math.pow(rnd(),2)*12),skip=rnd()<.12,ms=skip?5000+rnd()*40000:150000+rnd()*120000,t=d+(7+rnd()*17)*36e5;
      if(t>Date.now())continue;
      (t<sw?S:A).push({t,a:a[0],k:'Demo track '+tn,b:a[0]+' — demo album '+(1+tn%3),ms:Math.round(ms),sk:skip?1:0})}}
  RAW={...blank(),S,A};META={demo:true};await Promise.all([...SRCS.map(s=>kset('raw:'+s,RAW[s])),kset('meta',META)]);rebuild();
}
