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
  else if(view==='me')nav='friends';
  else if(view==='saved')nav='history';
  $$('#nav a').forEach(a=>a.getAttribute('href')==='#'+nav?a.setAttribute('aria-current','page'):a.removeAttribute('aria-current'));
  const g=$('.gear');if(g)g.classList.toggle('on',['data','start','vibe','connect'].includes(view));
  $('#demo').hidden=!META.demo;
  $('#fresh').textContent=P.length?'Through '+fmtDay(IDX.last):'';
  const needsData=!['data','start','vibe','friends','friend','now','connect','me','saved'].includes(view);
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
