'use strict';
/* Router + startup. */

function render(){
  draws.length=0;ro.disconnect();
  const h=decodeURIComponent((location.hash||'#now').slice(1));
  document.documentElement.dataset.view=h.split('/')[0]||'now';
  const views={connect:viewConnect,now:viewNow,overview:viewOverview,wrapped:viewWrapped,explore:viewExplore,discover:viewDiscover,data:viewData,start:viewStart,vibe:viewVibe,friends:viewFriends,me:()=>viewProfile(null),history:viewHistory,saved:viewSaved};
  let view=views[h]?h:'now',nav=view;
  if(h.startsWith('a/')){view='artist';nav='explore'}else if(h.startsWith('al/')){view='album';nav='explore'}else if(h.startsWith('f/')){view='friend';nav='friends'}
  else if(view==='start'||view==='vibe'||view==='data'||view==='connect')nav=view==='vibe'?'overview':'';
  else if(view==='wrapped')nav='overview';
  else if(view==='me')nav='me';
  else if(view==='saved')nav='history';
  $$('#nav a').forEach(a=>a.getAttribute('href')==='#'+nav?a.setAttribute('aria-current','page'):a.removeAttribute('aria-current'));
  const g=$('.gear');if(g){const on=['data','start','vibe','connect'].includes(view);g.classList.toggle('on',on);on?g.setAttribute('aria-current','page'):g.removeAttribute('aria-current')}
  paintMeBtn(view==='me');
  $('#demo').hidden=!META.demo;
  $('#fresh').textContent=P.length?'Through '+fmtDay(IDX.last):'';
  const needsData=!['data','start','vibe','friends','friend','now','connect','me','saved','artist'].includes(view);
  if(!P.length&&needsData)main.innerHTML=emptyView();
  else if(view==='artist')viewArtist(h.slice(2));
  else if(view==='album')viewAlbum(h.slice(3));
  else if(view==='friend')viewFriend(decodeURIComponent(h.slice(2)));
  else views[view]();
  hydrateArt(main);paintMini();
  const dx=$('#demoExit');if(dx)dx.onclick=async()=>{await exitDemo();location.hash='#start';render()};
  const dbtn=$('#demoBtn');if(dbtn)dbtn.onclick=async()=>{await loadDemo();location.hash='#overview';render()};
  const oh=$('#obHide');if(oh)oh.onclick=async()=>{prefs.ob={...prefs.ob,hide:true};await savePrefs();render()};
}
let lastView=location.hash;
addEventListener('hashchange',()=>{render();if(location.hash!==lastView)scrollTo(0,0);lastView=location.hash});

(async()=>{
  const [s,a,b,l,p,m,mb,caa,x]=await Promise.all([kget('raw:S'),kget('raw:A'),kget('raw:B'),kget('raw:L'),kget('prefs'),kget('meta'),kget('mbmap'),kget('caamap'),kget('raw:X')]);
  RAW={S:s||[],A:a||[],X:x||[],B:b||[]};
  if(p){prefs={...DEFAULT_PREFS,...p};for(const k of ['lfmKey','lfmUser','key','user','scLinked'])delete prefs[k]}
  if(l)kset('raw:L',null); // Last.fm is no longer a source
  if(m)META=m;if(mb)for(const [k,v] of Object.entries(mb))MBMAP.set(k,v);if(caa)for(const [k,v] of Object.entries(caa))CAA.set(k,v);
  applyTheme(currentTheme());
  const purged=await purgeDemo();if(purged)console.info('Removed '+purged+' leftover demo plays');
  rebuild();if(!P.length&&!prefs.lbUser&&!location.hash)history.replaceState(null,'','#start');render();
  try{await initAccount();if(USER)render()}catch(e){console.warn('account init',e)}
  loadBookmarks(true).catch(e=>console.warn('bookmarks',e));
  if(P.length)setTimeout(()=>computeVibe(),1500);
  setAmbientFromNow();startLive();
  if('serviceWorker' in navigator&&location.protocol.startsWith('http')){
    navigator.serviceWorker.register('sw.js').then(reg=>{
      reg.addEventListener('updatefound',()=>{const w=reg.installing;w&&w.addEventListener('statechange',()=>{
        if(w.state==='installed'&&navigator.serviceWorker.controller)toast('A new version of Crossfade is ready',{label:'Reload',fn:()=>location.reload()})})});
    }).catch(()=>{});
  }
})();

/* ---------- top + bottom bars ---------- */
// Profile button next to the settings gear: your photo once you have one, otherwise a person icon.
function paintMeBtn(cur){
  const b=$('#meBtn'),av=$('#meAv');if(!b||!av)return;
  const signed=!!(typeof USER!=='undefined'&&USER&&typeof PROFILE!=='undefined'&&PROFILE);
  b.href=signed?'#me':'#friends';b.setAttribute('aria-label',signed?'Your profile':'Sign in');
  b.querySelector('.me-l').textContent=signed?'Profile':'Sign in';
  cur?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current');
  const url=signed&&PROFILE.avatar_url||'';
  if(av.dataset.url!==url){av.dataset.url=url;
    av.innerHTML=url?`<img src="${esc(url)}" alt="">`:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="8.5" r="4"/><path d="M4 20.5c1.2-4 4.3-6 8-6s6.8 2 8 6"/></svg>'}
}
// As you scroll the bars turn to frosted glass; scrolling down lets them drift out of the way, scrolling up brings them back.
(()=>{
  const root=document.documentElement,hdr=$('#top');let lastY=scrollY,acc=0,ticking=false;
  const setH=()=>{if(hdr)root.style.setProperty('--hdr-h',hdr.offsetHeight+'px')};
  setH();if(hdr&&'ResizeObserver' in window)new ResizeObserver(setH).observe(hdr);
  const update=()=>{ticking=false;const y=Math.max(0,scrollY),dy=y-lastY;lastY=y;
    root.classList.toggle('scrolled',y>6);
    if(y<90){acc=0;root.classList.remove('drift');return}
    acc=(Math.sign(dy)===Math.sign(acc)?acc:0)+dy; // needs a deliberate scroll, not a jitter
    if(acc>40)root.classList.add('drift');else if(acc<-24)root.classList.remove('drift');
    // reaching the bottom of the page brings the bars back
    if(innerHeight+y>=document.documentElement.scrollHeight-4)root.classList.remove('drift');
  };
  addEventListener('scroll',()=>{if(!ticking){ticking=true;requestAnimationFrame(update)}},{passive:true});
  // keyboard users: anything focused in a bar brings it back
  for(const el of [hdr,$('#nav')])el&&el.addEventListener('focusin',()=>root.classList.remove('drift'));
  addEventListener('hashchange',()=>{root.classList.remove('drift');acc=0});
})();
// offline pill: you can still browse everything saved on this device
(()=>{const set=()=>{const off=!navigator.onLine,p=$('#netPill');document.documentElement.classList.toggle('offline',off);if(p)p.hidden=!off;
    if(!off&&set.was){toast('Back online');if(typeof resync==='function')resync('online')}set.was=off};
  addEventListener('online',set);addEventListener('offline',set);set()})();
