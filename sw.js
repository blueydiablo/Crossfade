// Crossfade service worker: network-first for the app's own files (so updates land right away),
// cached copy when offline. API calls to music databases are never cached here.
const V='crossfade-v57';
const SHELL=['./','index.html','app.css','core.js','sources.js','art.js','theme.js','views.js','pages.js','story.js','onboard.js','config.js','supabase.js','account.js','friends.js','profile.js','live.js','livehub.js','now.js','discover.js','data.js','friendlive.js','artist.js','library.js','main.js',
  'jszip.min.js','papaparse.min.js','manifest.webmanifest','icon.svg','icon-192.png','icon-512.png','apple-touch-icon.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>c.addAll(SHELL)));self.skipWaiting()});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==V).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);
  if(e.request.method!=='GET'||u.origin!==location.origin)return;
  e.respondWith(fetch(e.request,{cache:'no-cache'}).then(r=>{if(r.ok){const c=r.clone();caches.open(V).then(cc=>cc.put(e.request,c))}return r})
    .catch(()=>caches.match(e.request,{ignoreSearch:true}).then(r=>r||caches.match('index.html'))));
});
