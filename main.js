'use strict';
/* Router + startup. */

function render(){
  draws.length=0;ro.disconnect();
  const v=(location.hash||'#overview').slice(1),views={overview:viewOverview,wrapped:viewWrapped,explore:viewExplore,discover:viewDiscover,data:viewData};
  const view=views[v]?v:'overview';
  $$('#nav a').forEach(a=>a.getAttribute('href')==='#'+view?a.setAttribute('aria-current','page'):a.removeAttribute('aria-current'));
  $('#demo').hidden=!META.demo;
  $('#fresh').textContent=P.length?'Through '+fmtDay(IDX.last):'';
  if(!P.length&&view!=='data')main.innerHTML=emptyView();else views[view]();
  const dbtn=$('#demoBtn');if(dbtn)dbtn.onclick=async()=>{await loadDemo();location.hash='#overview';render()};
}
let lastView=location.hash;
addEventListener('hashchange',()=>{render();if(location.hash!==lastView)scrollTo(0,0);lastView=location.hash});

(async()=>{
  const [s,a,b,l,p,m,mb]=await Promise.all([kget('raw:S'),kget('raw:A'),kget('raw:B'),kget('raw:L'),kget('prefs'),kget('meta'),kget('mbmap')]);
  RAW={S:s||[],A:a||[],B:b||[],L:l||[]};
  if(p){prefs={...DEFAULT_PREFS,...p};if(p.key&&!p.lfmKey)prefs.lfmKey=p.key;if(p.user&&!p.lfmUser)prefs.lfmUser=p.user}
  if(m)META=m;if(mb)for(const [k,v] of Object.entries(mb))MBMAP.set(k,v);
  rebuild();if(!P.length&&!location.hash)history.replaceState(null,'','#data');render();
  // installable app + offline shell
  if('serviceWorker' in navigator&&location.protocol.startsWith('http')){
    navigator.serviceWorker.register('sw.js').then(reg=>{
      reg.addEventListener('updatefound',()=>{const w=reg.installing;w&&w.addEventListener('statechange',()=>{
        if(w.state==='installed'&&navigator.serviceWorker.controller)toast('A new version of Crossfade is ready',{label:'Reload',fn:()=>location.reload()})})});
    }).catch(()=>{});
  }
})();
