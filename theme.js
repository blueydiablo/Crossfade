'use strict';
/* "Your vibe": the site's palette and display type follow the listener's genres.
   Genres come from iTunes artist genres, MusicBrainz tags and Last.fm tags (when available),
   weighted by recent listening. The listener can override it. */

const THEMES={
  crossfade:{name:'Crossfade',blurb:'The original mix',font:'Archivo',w:800,
    L:{bg:'#f4f3f0',card:'#ffffff',ink:'#141217',mute:'#615c68',line:'#e3e0da',soft:'#ecebe7'},
    D:{bg:'#0e0d10',card:'#17151a',ink:'#efedf2',mute:'#a7a2ae',line:'#2a2730',soft:'#211e25'},acc:'#fa2d48',acc2:'#1db954'},
  golden:{name:'Golden hour',blurb:'Warm, woody, a little nostalgic',font:'Fraunces',w:800,
    L:{bg:'#f6efe3',card:'#fffaf1',ink:'#2a2118',mute:'#76674f',line:'#e6d9c2',soft:'#efe4d1'},
    D:{bg:'#1b1510',card:'#261d16',ink:'#f4e8d6',mute:'#b9a689',line:'#3a2d22',soft:'#2f241b'},acc:'#d9822b',acc2:'#7d9a52'},
  neon:{name:'Neon night',blurb:'Club lights after midnight',font:'Space Grotesk',w:700,
    L:{bg:'#eef0fb',card:'#ffffff',ink:'#0d0f2b',mute:'#5b5f86',line:'#d9dcf2',soft:'#e3e6f7'},
    D:{bg:'#080920',card:'#11132e',ink:'#eef0ff',mute:'#9da2d6',line:'#23264d',soft:'#181a3c'},acc:'#ff2bd6',acc2:'#00d9ff'},
  gold:{name:'Gold room',blurb:'Black, gold and a little purple',font:'Anton',w:400,
    L:{bg:'#f3f0e9',card:'#ffffff',ink:'#111111',mute:'#66604f',line:'#e2dccd',soft:'#ebe6da'},
    D:{bg:'#0b0b0b',card:'#151515',ink:'#f5efe0',mute:'#aaa18b',line:'#2a2722',soft:'#1e1c18'},acc:'#d4af37',acc2:'#8e5bd8'},
  amp:{name:'Amp',blurb:'Loud, raw, turned up',font:'Oswald',w:700,
    L:{bg:'#ecebe6',card:'#f8f7f3',ink:'#121212',mute:'#5d5a54',line:'#d6d3cb',soft:'#e2e0d9'},
    D:{bg:'#101010',card:'#1a1a1a',ink:'#f1efe9',mute:'#a6a39b',line:'#2e2e2e',soft:'#232323'},acc:'#e63b2e',acc2:'#f2c14e'},
  candy:{name:'Candy',blurb:'Bright, glossy, all hooks',font:'Poppins',w:800,
    L:{bg:'#fff1f7',card:'#ffffff',ink:'#2b1030',mute:'#80597f',line:'#f6d6e6',soft:'#fbe4ef'},
    D:{bg:'#1a0d1d',card:'#25132a',ink:'#ffe9f6',mute:'#c79bc3',line:'#3c2142',soft:'#2f1935'},acc:'#ff4fa3',acc2:'#7b61ff'},
  bluenote:{name:'Blue note',blurb:'Smoky room, brass and velvet',font:'DM Serif Display',w:400,
    L:{bg:'#eef2f7',card:'#ffffff',ink:'#0f1a2e',mute:'#56647c',line:'#d7deea',soft:'#e2e8f1'},
    D:{bg:'#0c1526',card:'#132038',ink:'#eef2fa',mute:'#9aabc8',line:'#22324f',soft:'#1a2944'},acc:'#e0a43a',acc2:'#4fa3d1'},
  hall:{name:'Concert hall',blurb:'Quiet, spacious, precise',font:'Cormorant Garamond',w:700,
    L:{bg:'#f5f4f0',card:'#ffffff',ink:'#1b1b1b',mute:'#686660',line:'#e2e0da',soft:'#ecebe6'},
    D:{bg:'#121417',card:'#1a1d21',ink:'#ecebe6',mute:'#a3a39d',line:'#2a2e33',soft:'#21252a'},acc:'#b08d57',acc2:'#7a8c99'},
  road:{name:'Open road',blurb:'Denim, dust and long drives',font:'Zilla Slab',w:700,
    L:{bg:'#f1ebe2',card:'#fbf8f3',ink:'#1f2a36',mute:'#62686f',line:'#ddd3c4',soft:'#e8e0d3'},
    D:{bg:'#141a21',card:'#1c242d',ink:'#efe8dc',mute:'#a5a9ad',line:'#2c3742',soft:'#232d37'},acc:'#c2803d',acc2:'#3f6e9c'},
  calor:{name:'Calor',blurb:'Heat, rhythm, sunset colours',font:'Rubik',w:800,
    L:{bg:'#fff4ec',card:'#ffffff',ink:'#2a1410',mute:'#7f5d52',line:'#f4dccd',soft:'#fbe7da'},
    D:{bg:'#1c0f0c',card:'#281612',ink:'#ffece2',mute:'#cf9f8d',line:'#43251e',soft:'#331d17'},acc:'#ff6b4a',acc2:'#00a99d'},
  dream:{name:'Dreamy',blurb:'Hazy, soft focus, reverb',font:'Unbounded',w:700,
    L:{bg:'#f3f0ff',card:'#ffffff',ink:'#1d1833',mute:'#6c6590',line:'#e0dbf5',soft:'#e9e5fb'},
    D:{bg:'#13101f',card:'#1c182d',ink:'#efeaff',mute:'#a9a2cf',line:'#2d2747',soft:'#241f3a'},acc:'#8b7cf6',acc2:'#f59ac0'},
};
// genre text -> theme, most specific first
const GENRE_RULES=[
  [/shoegaze|dream ?pop|bedroom|lo-?fi|chillwave|psychedelic|psych|ethereal|slowcore/,'dream',1.2],
  [/^(alternative|indie|indie rock|indie pop|alternative rock|alt-pop|alternative pop)$/,'dream',.6],
  [/k-?pop|j-?pop|hyperpop|dance ?pop|synth ?pop|electropop|teen pop|^pop$|^pop rock$|^pop\/|^pop /,'candy',1],
  [/house|techno|edm|electro|trance|dubstep|drum and bass|dnb|garage|electronic|dance|synthwave|club|bass music|idm/,'neon',1],
  [/hip ?hop|rap|trap|drill|grime|r&b|rnb|r and b|boom bap/,'gold',1],
  [/metal|punk|hardcore|grunge|emo|post-hardcore|garage rock|hard rock|\brock\b|alternative/,'amp',.9],
  [/jazz|soul|funk|blues|motown|neo-soul|gospel|swing|bossa/,'bluenote',1],
  [/classical|ambient|post-rock|neoclassical|soundtrack|score|piano|drone|minimal|orchestral|choral|new age/,'hall',1],
  [/country|bluegrass|americana|outlaw|honky|southern/,'road',1],
  [/latin|reggaeton|salsa|bachata|cumbia|afrobeat|afro|dancehall|reggae|samba|urbano|corrido|regional mexican|mpb/,'calor',1],
  [/folk|singer-songwriter|singer songwriter|acoustic|indie|chamber|baroque pop/,'golden',1],
];
function themeOfGenre(g){g=g.toLowerCase();for(const [re,t,w] of GENRE_RULES)if(re.test(g))return [t,w];return null}

function applyTheme(id){
  const t=THEMES[id]||THEMES.crossfade,r=document.documentElement.style;
  for(const k of ['bg','card','ink','mute','line','soft'])r.setProperty('--'+k,`light-dark(${t.L[k]},${t.D[k]})`);
  r.setProperty('--acc',t.acc);r.setProperty('--acc2',t.acc2);
  r.setProperty('--fd',`"${t.font}",Archivo,Inter,system-ui,sans-serif`);r.setProperty('--fw',t.w);
  r.setProperty('--hi',`light-dark(${t.L.ink},${t.D.ink})`);
  const id2='font-'+t.font.replace(/\s/g,'');
  if(t.font!=='Archivo'&&!document.getElementById(id2)){const l=document.createElement('link');l.id=id2;l.rel='stylesheet';
    l.href=`https://fonts.googleapis.com/css2?family=${encodeURIComponent(t.font)}:wght@${t.w}&display=swap`;document.head.appendChild(l)}
  for(const m of $$('meta[name=theme-color]'))m.content=m.media.includes('dark')?t.D.bg:t.L.bg;
  document.documentElement.dataset.vibe=id;
}
const currentTheme=()=>prefs.themeChoice&&prefs.themeChoice!=='auto'?prefs.themeChoice:(prefs.vibe?.theme||'crossfade');

// work out the listener's vibe from the genres of their recent top artists
let vibeBusy=false,vibeAgain=false;
async function computeVibe(force=false){
  if(!P.length)return;
  if(vibeBusy){vibeAgain=true;return}
  if(!force&&prefs.vibe&&Date.now()-prefs.vibe.at<7*DAY&&prefs.vibe.n===P.length)return;
  vibeBusy=true;
  try{
    const now=Date.now(),w=new Map();
    for(let i=lbT(now-2*YEAR);i<P.length;i++){const p=P[i];if(p.ak!=='?')w.set(p.ak,(w.get(p.ak)||0)+msOf(p))}
    if(w.size<5)for(const p of P)if(p.ak!=='?')w.set(p.ak,(w.get(p.ak)||0)+msOf(p));
    const tops=[...w].sort((a,b)=>b[1]-a[1]).slice(0,25),tot=tops.reduce((s,x)=>s+x[1],0)||1;
    const gScore=new Map(),tScore=new Map();
    for(const [k,v] of tops){
      const share=v/tot,genres=new Set();
      const g=await artistGenre(k,aName(k));if(g)genres.add(g.toLowerCase());
      const mbi=MBINFO.get(k)||(await kget('mbi:'+k))?.info;for(const t of (mbi?.tags||[]).slice(0,4))genres.add(t);
      for(const g2 of genres){gScore.set(g2,(gScore.get(g2)||0)+share);const m=themeOfGenre(g2);if(m)tScore.set(m[0],(tScore.get(m[0])||0)+share*m[1]/genres.size)}
    }
    const theme=[...tScore].sort((a,b)=>b[1]-a[1])[0]?.[0]||'crossfade';
    const genres=[...gScore].sort((a,b)=>b[1]-a[1]).slice(0,6).map(x=>x[0]);
    const old=prefs.vibe?.theme;prefs.vibe={theme,genres,at:Date.now(),n:P.length};await savePrefs();
    if(currentTheme()===theme&&old!==theme){applyTheme(theme);render()}
  }finally{vibeBusy=false;if(vibeAgain){vibeAgain=false;setTimeout(()=>computeVibe(),500)}}
}
function vibeChip(){
  const v=prefs.vibe,t=THEMES[currentTheme()];
  if(!v&&!prefs.themeChoice)return '';
  const g=(v?.genres||[]).slice(0,3).join(' · ');
  return `<a class="vibe" href="#vibe"><span class="dot"></span>Your vibe: <b>${esc(t.name)}</b>${g?` <span class="note">${esc(g)}</span>`:''}</a>`;
}
function viewVibe(){
  const v=prefs.vibe,cur=currentTheme(),auto=!prefs.themeChoice||prefs.themeChoice==='auto';
  main.innerHTML=`<section class="band"><div class="wrap">
    <h1>Your vibe</h1>
    <p class="lede">${v?`From what you've played most over the last two years, your sound leans <b>${esc((v.genres||[]).slice(0,4).join(', ')||'eclectic')}</b>, so Crossfade dresses as <b>${esc(THEMES[v.theme].name)}</b>.`:'Crossfade is still working out your sound from your top artists.'} Pick another look any time, or let it follow your listening.</p>
    <div class="chips" style="margin-top:16px"><button class="${auto?'on':''}" data-theme="auto">Follow my listening</button><button id="revibe">Re-check my sound</button></div>
    <div class="themes">${Object.entries(THEMES).map(([id,t])=>`<button class="theme-card ${!auto&&cur===id?'on':''}" data-theme="${id}" style="--tb:${t.D.bg};--tc:${t.D.card};--ti:${t.D.ink};--ta:${t.acc};--ta2:${t.acc2};--tf:'${t.font}'">
      <span class="sw"><i></i><i></i></span><b>${esc(t.name)}</b><small>${esc(t.blurb)}</small>${v?.theme===id?'<em>your match</em>':''}</button>`).join('')}</div>
  </div></section>`;
  for(const t of Object.values(THEMES))if(t.font!=='Archivo'){const id2='font-'+t.font.replace(/\s/g,'');if(!document.getElementById(id2)){const l=document.createElement('link');l.id=id2;l.rel='stylesheet';l.href=`https://fonts.googleapis.com/css2?family=${encodeURIComponent(t.font)}:wght@${t.w}&display=swap`;document.head.appendChild(l)}}
  $$('[data-theme]').forEach(b=>b.onclick=async()=>{prefs.themeChoice=b.dataset.theme;await savePrefs();applyTheme(currentTheme());render()});
  $('#revibe').onclick=async e=>{e.target.disabled=true;e.target.textContent='Listening…';await computeVibe(true);applyTheme(currentTheme());render()};
}
