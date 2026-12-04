'use strict';
/* Library: song bookmarks (a wishlist to add to playlists later) and the full listening History page. */

/* ================= bookmarks ================= */
// Saved on this device straight away; when signed in, also kept in your account so every device sees them.
const BM={map:new Map(),del:new Set(),uid:null,err:null,loadedAt:0,tab:'todo',q:''};
const bmKey=(a,k)=>normA(a||'?')+'|'+normT(k||'');
const BM_ICON='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 3.5h11v17l-5.5-4-5.5 4z"/></svg>';
const viaName=x=>{const v=String(x||'');return /spotify/i.test(v)||v==='S'?'Spotify':/apple/i.test(v)||v==='A'?'Apple Music':''};

const bmReady=(async()=>{const l=await kget('bookmarks');if(l&&Array.isArray(l.items)){BM.uid=l.uid||null;for(const b of l.items)BM.map.set(b.key,b);for(const k of l.del||[])BM.del.add(k)}paintAllBm()})();
const saveBmLocal=()=>kset('bookmarks',{uid:BM.uid,items:[...BM.map.values()],del:[...BM.del]});

// The little bookmark button that sits on any song row. from = where it was saved from (shown on the Bookmarks page).
function bmBtn(a,k,b,via,from){
  if(!k)return '';const key=bmKey(a,k),on=BM.map.has(key);
  const d=esc(JSON.stringify({a:a||'',k,b:b||'',v:viaName(via),f:from||''}));
  return `<button type="button" class="bm${on?' saved':''}" data-bm="${d}" data-bmk="${esc(key)}" aria-pressed="${on}" title="${on?'Bookmarked':'Bookmark this song'}" aria-label="${on?'Remove bookmark':'Bookmark'}: ${esc(k)}">${BM_ICON}</button>`;
}
function paintBm(key){
  const on=BM.map.has(key);
  for(const b of document.querySelectorAll('[data-bmk]'))if(b.dataset.bmk===key){b.classList.toggle('saved',on);b.setAttribute('aria-pressed',on);b.title=on?'Bookmarked':'Bookmark this song'}
  const n=$('#bmCount');if(n)n.textContent=bmTodo();
}
function paintAllBm(){for(const b of document.querySelectorAll('[data-bmk]')){const on=BM.map.has(b.dataset.bmk);b.classList.toggle('saved',on);b.setAttribute('aria-pressed',on)}const n=$('#bmCount');if(n)n.textContent=bmTodo()}
const bmTodo=()=>{let n=0;for(const b of BM.map.values())if(!b.added)n++;return n||''};
const briefToast=(msg,action,ms=5000)=>{toast(msg,action);clearTimeout(toastT);toastT=setTimeout(()=>{const el=$('#toast');if(el)el.hidden=true},ms)};

async function pushBm(b){
  if(!USER||!SB)return;
  const row={user_id:USER.id,key:b.key,artist:b.artist,track:b.track,album:b.album||'',via:b.via||'',saved_from:b.saved_from||'',added:!!b.added,created_at:b.created_at};
  const {error}=await SB.from('bookmarks').upsert(row,{onConflict:'user_id,key'});
  if(error){BM.err=error;return}
  BM.err=null;const cur=BM.map.get(b.key);if(cur){cur.synced=true;saveBmLocal()}
}
async function dropBm(key){
  if(!USER||!SB)return;
  const {error}=await SB.from('bookmarks').delete().eq('user_id',USER.id).eq('key',key);
  if(!error){BM.del.delete(key);saveBmLocal()}else BM.err=error;
}
async function loadBookmarks(force){
  await bmReady;
  if(!USER||!SB)return;
  if(!force&&Date.now()-BM.loadedAt<60000)return;BM.loadedAt=Date.now();
  if(BM.uid&&BM.uid!==USER.id){BM.map=new Map([...BM.map].filter(([,b])=>!b.synced));BM.del.clear()} // someone else's list on this device
  BM.uid=USER.id;
  for(const k of [...BM.del])await dropBm(k);
  const {data,error}=await SB.from('bookmarks').select('key,artist,track,album,via,saved_from,added,created_at').eq('user_id',USER.id);
  if(error){BM.err=error;return}
  BM.err=null;
  const next=new Map(data.map(r=>[r.key,{...r,synced:true}]));
  for(const b of BM.map.values())if(!b.synced&&!BM.del.has(b.key)){next.set(b.key,b);pushBm(b)} // made on this device while offline / signed out
  BM.map=next;saveBmLocal();paintAllBm();
  if(curView()==='saved')render();
}
function setBookmark(d,on){
  const key=bmKey(d.a,d.k),old=BM.map.get(key);
  if(on){
    const b=old||{key,artist:d.a||'Unknown artist',track:d.k,album:d.b||'',via:d.v||'',saved_from:d.f||'',added:false,created_at:new Date().toISOString()};
    b.synced=false;BM.map.set(key,b);BM.del.delete(key);saveBmLocal();paintBm(key);pushBm(b);
  }else{
    if(!old)return;BM.map.delete(key);BM.del.add(key);saveBmLocal();paintBm(key);dropBm(key);
  }
}
function toggleBookmark(d){
  const key=bmKey(d.a,d.k);
  if(BM.map.has(key)){const old=BM.map.get(key);setBookmark(d,false);
    briefToast('Removed from bookmarks',{label:'Undo',fn:()=>{BM.map.set(key,{...old,synced:false});BM.del.delete(key);saveBmLocal();paintBm(key);pushBm(BM.map.get(key));if(curView()==='saved')render()}});
    if(curView()==='saved')render();
  }else{setBookmark(d,true);if(curView()!=='saved')briefToast('Bookmarked: '+d.k,{label:'View',fn:()=>{location.hash='#saved'}})}
}
// one listener for every bookmark button on every page (runs before row clicks so it never opens the row)
document.addEventListener('click',e=>{
  const b=e.target.closest?.('[data-bm]');if(!b)return;
  e.preventDefault();e.stopPropagation();
  try{toggleBookmark(JSON.parse(b.dataset.bm))}catch(x){console.warn('bookmark',x)}
},true);

function libTabs(cur){
  return `<div class="libtabs" role="tablist"><a href="#history" role="tab" aria-selected="${cur==='history'}" class="${cur==='history'?'on':''}">History</a><a href="#saved" role="tab" aria-selected="${cur==='saved'}" class="${cur==='saved'?'on':''}">Bookmarks <span class="cnt" id="bmCount">${bmTodo()}</span></a></div>`;
}

function viewSaved(){
  const all=[...BM.map.values()].sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at)));
  const todo=all.filter(b=>!b.added),done=all.filter(b=>b.added);
  const q=BM.q.trim().toLowerCase();
  let list=BM.tab==='todo'?todo:BM.tab==='added'?done:all;
  if(q)list=list.filter(b=>(b.track+' '+b.artist+' '+b.album).toLowerCase().includes(q));
  const tableMissing=BM.err&&(BM.err.code==='42P01'||BM.err.code==='PGRST205'||/bookmarks/.test(BM.err.message||''));
  const where=!USER?'<p class="note bm-note">Saved on this device. <a href="#friends">Sign in</a> to keep them on all your devices.</p>'
    :tableMissing?'<p class="note bm-note">Saved on this device for now. They\'ll sync to your account once the bookmarks database step is done.</p>':'';
  const row=b=>{const q2=b.artist+' '+b.track,known=IDX?.art.get(normA(b.artist));
    return `<li class="bm-row${b.added?' done':''}">${songArt(b.artist,b.track,b.album)}
      <div class="nm"><b>${esc(b.track)}</b><small>${known?aLink(normA(b.artist),b.artist):esc(b.artist)}${b.album?` · ${esc(b.album)}`:''}</small>
        <small class="bm-from">${b.via?`<span class="src-tag" style="--c:${b.via==='Spotify'?'var(--sp)':'var(--am)'}">${b.via==='Spotify'?'SP':'AM'}</span> `:''}${b.saved_from?esc(b.saved_from)+' · ':''}${esc(fmtDay(Date.parse(b.created_at)||Date.now()))}</small></div>
      <div class="bm-acts">
        <a class="btn sm sp" href="${esc(PLAYERS.spotify[1](q2))}" target="_blank" rel="noopener">Spotify ↗</a>
        <a class="btn sm am" href="${esc(PLAYERS.apple[1](q2))}" target="_blank" rel="noopener">Apple Music ↗</a>
        <button class="sm${b.added?' on':''}" data-bmdone="${esc(b.key)}" aria-pressed="${!!b.added}">${b.added?'✓ Added':'Mark added'}</button>
        <button class="sm ghost" data-bmdel="${esc(b.key)}" aria-label="Remove ${esc(b.track)}">Remove</button>
      </div></li>`};
  main.innerHTML=`<section class="band"><div class="wrap lib">
    ${libTabs('saved')}
    <h1>Bookmarks</h1>
    <p class="lede">Songs you've saved to add to a playlist later. Tap ${'<span class="bm saved inline">'+BM_ICON+'</span>'} on any song in Crossfade (History, Now, Discover, Explore, friends' profiles) to save it here.</p>
    ${where}
    <div class="hctl">
      <div class="chips">${[['todo','To add',todo.length],['added','Added',done.length],['all','All',all.length]].map(([k,l,n])=>`<button class="sm ${BM.tab===k?'on':''}" data-bmtab="${k}">${l} <small>${n}</small></button>`).join('')}</div>
      <div class="xctl"><label class="f xq"><b>Search</b><input id="bmQ" type="search" value="${esc(BM.q)}" placeholder="Song, artist or album"></label></div>
    </div>
    <div class="card bm-card">${list.length?`<ol class="rows bm-list">${list.map(row).join('')}</ol>
      <p class="chips" style="margin-top:14px"><button class="sm" id="bmCopy">Copy ${list.length===1?'this song':'these '+list.length+' songs'}</button>${BM.tab==='todo'&&list.length>1?`<button class="sm" id="bmAllDone">Mark all added</button>`:''}</p>`
      :`<p class="note">${all.length?(q?'Nothing matches that search.':BM.tab==='todo'?'All caught up. Everything you bookmarked has been added.':'Nothing marked as added yet.'):'No bookmarks yet. Find a song you like in History, Discover or a friend\'s profile and tap the bookmark icon.'}</p>`}</div>
    <p class="note" style="margin-top:14px">"Open" searches the song in that app, where you can add it to any playlist. Mark it added when you're done and it moves out of your to-do list.</p>
  </div></section>`;
  $$('[data-bmtab]').forEach(b=>b.onclick=()=>{BM.tab=b.dataset.bmtab;render()});
  const qi=$('#bmQ');let qt;qi.oninput=()=>{clearTimeout(qt);qt=setTimeout(()=>{BM.q=qi.value;const pos=qi.selectionStart;render();const n=$('#bmQ');n.focus();try{n.setSelectionRange(pos,pos)}catch(e){}},200)};
  $$('[data-bmdone]').forEach(b=>b.onclick=()=>{const x=BM.map.get(b.dataset.bmdone);if(!x)return;x.added=!x.added;x.synced=false;saveBmLocal();pushBm(x);paintAllBm();
    if(x.added)briefToast('Marked as added',{label:'Undo',fn:()=>{x.added=false;x.synced=false;saveBmLocal();pushBm(x);render()}});render()});
  $$('[data-bmdel]').forEach(b=>b.onclick=()=>{const x=BM.map.get(b.dataset.bmdel);if(x)toggleBookmark({a:x.artist,k:x.track})});
  const cp=$('#bmCopy');if(cp)cp.onclick=async()=>{try{await navigator.clipboard.writeText(list.map(b=>`${b.track} - ${b.artist}`).join('\n'));toast('Copied '+list.length+' song'+(list.length===1?'':'s'))}catch(e){toast('Copy failed')}};
  const ad=$('#bmAllDone');if(ad)ad.onclick=()=>{if(!ad.dataset.sure){ad.dataset.sure=1;ad.textContent='Tap again to confirm';return}
    for(const x of list){x.added=true;x.synced=false;pushBm(x)}saveBmLocal();paintAllBm();render()};
  hydrateArt(main);
  loadBookmarks();
}

/* ================= full listening history ================= */
const H={per:'w',year:0,day:'',q:'',src:'',shown:0,list:[],days:null,io:null};
const HPER=[['d','Day'],['w','Week'],['m1','Month'],['m3','3 mo'],['m6','6 mo'],['m12','Year'],['all','All time']];
const HSTEP=150;
const isoDay=t=>{const d=new Date(t);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
const addDays=(t,n)=>{const d=new Date(t);d.setDate(d.getDate()+n);return d.getTime()};
function histRange(){
  if(H.year)return [new Date(H.year,0,1).getTime(),new Date(H.year+1,0,1).getTime()];
  if(H.per==='d'){const s=H.day?new Date(H.day+'T00:00').getTime():startOfDay();return [s,addDays(s,1)]}
  const n={w:7,m1:30,m3:91,m6:182,m12:365}[H.per];
  return n?[addDays(startOfDay(),-(n-1)),Infinity]:[-Infinity,Infinity];
}
function histFilter(){
  const [from,to]=histRange(),q=H.q.trim().toLowerCase(),src=H.src;
  const list=[],days=new Map(),arts=new Map(),songs=new Set(),split={S:0,A:0};let ms=0;
  const i0=from===-Infinity?0:lbT(from),i1=to===Infinity?P.length:lbT(to);
  for(let i=i1-1;i>=i0;i--){const p=P[i];
    if(src&&p.s!==src)continue;
    if(q&&!(p.k+' '+(p.a||aName(p.ak))+' '+(p.b||'')).toLowerCase().includes(q))continue;
    list.push(i);const m=msOf(p),d=startOfDay(p.t);ms+=m;split[p.s==='S'?'S':'A']+=m;
    let o=days.get(d);if(!o)days.set(d,o={n:0,ms:0});o.n++;o.ms+=m;
    arts.set(p.ak,(arts.get(p.ak)||0)+m);songs.add(p.tk);
  }
  const top=[...arts].filter(([k])=>k!=='?').sort((a,b)=>b[1]-a[1])[0];
  H.list=list;H.days=days;H.stats={n:list.length,ms,artists:arts.size,songs:songs.size,split,top,from:list.length?P[list.at(-1)].t:null,to:list.length?P[list[0]].t:null};
}
function dayLabel(d){
  const t=startOfDay();if(d===t)return 'Today';if(d===addDays(t,-1))return 'Yesterday';
  const dt=new Date(d),y=dt.getFullYear()!==new Date().getFullYear();
  return dt.toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric',...(y?{year:'numeric'}:{})});
}
function histRow(p){
  const a=p.a||aName(p.ak),via=SRC[p.s]?.n||'',dur=p.ms??p.d;
  return `<li class="row art-row hrow"><span class="rk">${esc(clock(p.t))}</span>${songArt(a,p.k,p.b)}<div class="nm"><b>${extLink(openUrlFor(p,a+' '+p.k),p.k)}</b><small>${aLink(p.ak,a)}${p.b?` · ${esc(p.b)}`:''}</small></div><span class="v hv">${dur?`<small class="dur">${fmtDur(dur)}</small>`:''}<span class="src-tag" style="--c:${SRC[p.s].c}" title="${esc(via)}">${p.s==='S'?'SP':'AM'}</span>${bmBtn(a,p.k,p.b,via,'History')}</span></li>`;
}
function histAppend(n){
  const box=$('#hList');if(!box)return;
  const end=Math.min(H.list.length,H.shown+n);if(end<=H.shown)return;
  let html='',cur=null,lastOl=box.querySelector('.hday:last-child ol'),lastD=lastOl?+lastOl.closest('.hday').dataset.d:null;
  const groups=[];for(let i=H.shown;i<end;i++){const p=P[H.list[i]],d=startOfDay(p.t);if(!cur||cur.d!==d)groups.push(cur={d,rows:[]});cur.rows.push(histRow(p))}
  for(const g of groups){
    if(g.d===lastD&&lastOl){lastOl.insertAdjacentHTML('beforeend',g.rows.join(''));continue}
    const o=H.days.get(g.d);
    html+=`<div class="hday" data-d="${g.d}"><h3 class="hday-h"><span>${esc(dayLabel(g.d))}</span><small>${fmtN(o.n)} play${o.n===1?'':'s'} · ${fmtH(o.ms)}</small></h3><ol class="rows">${g.rows.join('')}</ol></div>`;
  }
  if(html)box.insertAdjacentHTML('beforeend',html);
  H.shown=end;hydrateArt(box);
  const more=$('#hMore');if(more){const left=H.list.length-H.shown;more.hidden=left<=0;more.querySelector('button').textContent=`Show more (${fmtN(left)} left)`}
}
function histResults(keep){
  histFilter();const s=H.stats,box=$('#hRes');if(!box)return;
  const tot=s.split.S+s.split.A||1;
  const span=s.n?(H.per==='d'&&!H.year?dayLabel(startOfDay(s.to)):`${fmtDay(s.from)} – ${fmtDay(s.to)}`):'';
  box.innerHTML=`<div class="hsum">
      <div><b>${fmtN(s.n)}</b><small>plays</small></div><div><b>${fmtH(s.ms)}</b><small>listening</small></div>
      <div><b>${fmtN(s.songs)}</b><small>songs</small></div><div><b>${fmtN(s.artists)}</b><small>artists</small></div>
      ${s.top?`<div class="htop"><b class="ell">${aLink(s.top[0])}</b><small>top artist · ${fmtH(s.top[1])}</small></div>`:''}
    </div>
    ${s.n?`<div class="hsplit" title="Spotify ${Math.round(s.split.S/tot*100)}% · Apple Music ${Math.round(s.split.A/tot*100)}%"><i style="width:${s.split.S/tot*100}%;background:var(--sp)"></i><i style="width:${s.split.A/tot*100}%;background:var(--am)"></i></div>
    <p class="note hspan">${esc(span)}${s.split.S&&s.split.A?` · Spotify ${Math.round(s.split.S/tot*100)}% · Apple Music ${Math.round(s.split.A/tot*100)}%`:''}</p>`:''}
    <div id="hList" class="hlist"></div>
    ${s.n?'':`<div class="card"><p class="note">${H.q?'No plays match that search here. Try a longer period.':H.per==='d'&&!H.year?'Nothing played that day.':'No plays in this period yet.'}</p></div>`}
    <p id="hMore" class="hmore" hidden><button class="sm">Show more</button></p>`;
  const want=keep?Math.max(HSTEP,keep):HSTEP;H.shown=0;histAppend(want);
  $('#hMore button').onclick=()=>histAppend(HSTEP);
  if(H.io)H.io.disconnect();
  if('IntersectionObserver' in window){H.io=new IntersectionObserver(es=>{if(es.some(e=>e.isIntersecting))histAppend(HSTEP)},{rootMargin:'900px 0px'});H.io.observe($('#hMore'))}
}
function viewHistory(){
  const years=[...(IDX?.years||[])].reverse();
  const dayCtl=H.per==='d'&&!H.year?`<span class="hdaypick"><button class="sm" id="hPrev" aria-label="Previous day">‹</button><input type="date" id="hDay" aria-label="Day" value="${esc(H.day||isoDay(Date.now()))}" max="${isoDay(Date.now())}"><button class="sm" id="hNext" aria-label="Next day" ${!H.day||H.day>=isoDay(Date.now())?'disabled':''}>›</button></span>`:'';
  main.innerHTML=`<section class="band"><div class="wrap lib">
    ${libTabs('history')}
    <h1>History</h1>
    <p class="lede">Every play, newest first, from Spotify and Apple Music. Tap ${'<span class="bm inline">'+BM_ICON+'</span>'} to bookmark a song for later.</p>
    <div class="hctl">
      <div class="chips scroll">${HPER.map(([k,l])=>`<button class="sm ${!H.year&&H.per===k?'on':''}" data-hper="${k}">${l}</button>`).join('')}</div>
      ${years.length>1?`<div class="chips scroll">${years.map(y=>`<button class="sm ${H.year===y?'on':''}" data-hyear="${y}">${y}</button>`).join('')}</div>`:''}
      ${dayCtl}
      <div class="xctl">
        <label class="f"><b>Platform</b><select id="hSrc"><option value="">Both</option><option value="S" ${H.src==='S'?'selected':''}>Spotify</option><option value="A" ${H.src==='A'?'selected':''}>Apple Music</option></select></label>
        <label class="f xq"><b>Search</b><input id="hQ" type="search" value="${esc(H.q)}" placeholder="Song, artist or album"></label>
      </div>
    </div>
    <div id="hRes"></div>
  </div></section>`;
  const hh=$('header')?.offsetHeight;if(hh)document.documentElement.style.setProperty('--hdr-h',hh+'px');
  const keep=H.keep;H.keep=0;histResults(keep);
  $$('[data-hper]').forEach(b=>b.onclick=()=>{H.per=b.dataset.hper;H.year=0;if(H.per!=='d')H.day='';render()});
  $$('[data-hyear]').forEach(b=>b.onclick=()=>{const y=+b.dataset.hyear;H.year=H.year===y?0:y;render()});
  const hd=$('#hDay');if(hd){hd.onchange=()=>{H.day=hd.value;render()};
    const step=n=>{const cur=H.day?new Date(H.day+'T00:00').getTime():startOfDay();const nx=addDays(cur,n);if(nx>startOfDay())return;H.day=isoDay(nx);render()};
    $('#hPrev').onclick=()=>step(-1);$('#hNext').onclick=()=>step(1)}
  $('#hSrc').onchange=e=>{H.src=e.target.value;histResults()};
  const qi=$('#hQ');let qt;qi.oninput=()=>{clearTimeout(qt);qt=setTimeout(()=>{H.q=qi.value;histResults()},220)};
}
// new plays arrived while History is open: show them if you're at the top and not typing
function histMaybeRefresh(){
  if(curView()!=='history'||isTyping()||scrollY>300)return;
  H.keep=H.shown;render();
}
