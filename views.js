'use strict';
/* Stats views: overview, wrapped, explore. Each view renders into #main. */

const main=$('#main');
const draws=[];const ro=new ResizeObserver(()=>draws.forEach(f=>f()));
const PLATS=['S','A'];
const usedSrc=()=>{const u=new Set();for(const p of P)u.add(p.s);return PLATS.filter(s=>u.has(s))};
const legend=()=>`<div class="legend">${usedSrc().map(s=>`<span><b style="background:${SRC[s].c}"></b>${SRC[s].n}</span>`).join('')}</div>`;
const segs=(o,max)=>PLATS.map(s=>o.src[s]?`<i style="width:${o.src[s]/max*100}%;background:${SRC[s].c}" title="${SRC[s].n}"></i>`:'').join('');
const extLink=(href,text)=>`<a href="${esc(href)}" target="_blank" rel="noopener">${esc(text)}</a>`;

/* The Spotify ↔ Apple Music graph: listening over time, by platform, with ranges, hours/share and tap-to-inspect. */
const RV={range:'all',mode:'hours'};
function riverData(range){
  const now=Date.now();
  if(range==='all'||range==='5y'){
    const ms=[...IDX.months.keys()];if(!ms.length)return [];let m0=Math.min(...ms);const m1=Math.max(...ms);
    if(range==='5y'){const d=new Date();m0=Math.max(m0,d.getFullYear()*12+d.getMonth()-59)}
    const out=[];for(let m=m0;m<=m1;m++){const v=IDX.months.get(m)||{},d=new Date(Math.floor(m/12),m%12,1);
      out.push({t:d.getTime(),S:(v.S||0)/36e5,A:(v.A||0)/36e5,label:d.toLocaleDateString(undefined,{month:'long',year:'numeric'}),yr:m%12===0?d.getFullYear():null})}
    return out;
  }
  const weeks=range==='1y'?52:26,start=now-weeks*7*DAY,bins=Array.from({length:weeks},(_,i)=>({t:start+i*7*DAY,S:0,A:0}));
  for(let i=P.length-1;i>=0&&P[i].t>=start;i--){const p=P[i],b=bins[Math.min(weeks-1,Math.floor((p.t-start)/(7*DAY)))];if(p.s==='S'||p.s==='A')b[p.s]+=msOf(p)/36e5}
  let lastM=-1;for(const b of bins){const d=new Date(b.t);b.label='Week of '+d.toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'});
    if(d.getMonth()!==lastM){b.mo=d.toLocaleDateString(undefined,{month:'short'});lastM=d.getMonth()}}
  return bins;
}
function river(el){
  el.className='graph';
  const draw=()=>{
    const data=riverData(RV.range),share=RV.mode==='share',W=el.clientWidth||600,narrow=W<560,H=narrow?230:320;
    const pad={l:narrow?34:44,r:8,t:14,b:26},n=data.length;
    const ranges=[['all','All time'],['5y','5 yrs'],['1y','12 mo'],['6m','6 mo']];
    const totS=data.reduce((s,d)=>s+d.S,0),totA=data.reduce((s,d)=>s+d.A,0),tot=totS+totA||1;
    let svg='';
    if(n>1){
      const val=d=>{const t=d.S+d.A;return share?(t?{S:d.S/t*100,A:d.A/t*100}:null):{S:d.S,A:d.A}};
      const V=data.map(val);let max=share?100:Math.max(1,...V.map(v=>v?v.S+v.A:0));
      const step=share?25:(max>160?80:max>80?40:max>40?20:max>20?10:max>8?4:max>4?2:1);if(!share)max=Math.ceil(max/step)*step;
      const x=i=>pad.l+i*(W-pad.l-pad.r)/(n-1),y=v=>H-pad.b-(v/max)*(H-pad.t-pad.b);
      for(let g=0;g<=max+1e-9;g+=step)svg+=`<line x1="${pad.l}" x2="${W-pad.r}" y1="${y(g)}" y2="${y(g)}" stroke="var(--line)" stroke-dasharray="${g?'2 4':''}"/><text x="${pad.l-6}" y="${y(g)+4}" text-anchor="end" font-size="11" font-family="var(--mono)" fill="var(--mute)">${g}${share?'%':'h'}</text>`;
      const pts=(f)=>V.map((v,i)=>`${x(i).toFixed(1)},${y(v?f(v):0).toFixed(1)}`);
      const sTop=pts(v=>v.S),aTop=pts(v=>v.S+v.A),base=V.map((v,i)=>`${x(i).toFixed(1)},${y(0).toFixed(1)}`);
      svg+=`<defs><linearGradient id="gS" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--sp)" stop-opacity=".95"/><stop offset="1" stop-color="var(--sp)" stop-opacity=".55"/></linearGradient>
        <linearGradient id="gA" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--am)" stop-opacity=".95"/><stop offset="1" stop-color="var(--am)" stop-opacity=".55"/></linearGradient></defs>`;
      svg+=`<polygon fill="url(#gS)" points="${sTop.join(' ')} ${base.slice().reverse().join(' ')}"/>`;
      svg+=`<polygon fill="url(#gA)" points="${aTop.join(' ')} ${sTop.slice().reverse().join(' ')}"/>`;
      svg+=`<polyline fill="none" stroke="var(--am)" stroke-width="2" points="${aTop.join(' ')}"/><polyline fill="none" stroke="var(--sp)" stroke-width="2" points="${sTop.join(' ')}"/>`;
      // x labels
      const yrs=data.filter(d=>d.yr).length,every=yrs>(narrow?6:12)?2:1;let k=0;
      data.forEach((d,i)=>{const lab=d.yr?(k++%every===0?(narrow?"'"+String(d.yr).slice(2):d.yr):''):(d.mo&&(!narrow||i%2===0)?d.mo:'');if(lab)svg+=`<text x="${x(i)}" y="${H-6}" font-size="11" font-family="var(--mono)" fill="var(--mute)" text-anchor="middle">${lab}</text>`});
      // platform switch marker
      if(IDX.switchT&&IDX.switchT>=data[0].t&&IDX.switchT<=data[n-1].t+31*DAY){let i=0;while(i<n-1&&data[i+1].t<=IDX.switchT)i++;const sx=x(i),right=sx<W*.55;
        svg+=`<line x1="${sx}" x2="${sx}" y1="${pad.t}" y2="${H-pad.b}" stroke="var(--ink)" stroke-dasharray="3 3"/><text x="${right?sx+6:sx-6}" y="${pad.t+10}" text-anchor="${right?'start':'end'}" font-size="11" font-family="var(--mono)" fill="var(--ink)">${esc((narrow?'→ ':'SWITCHED TO ')+IDX.switchTo.toUpperCase())}</text>`}
      svg+=`<line id="gCur" x1="0" x2="0" y1="${pad.t}" y2="${H-pad.b}" stroke="var(--ink)" stroke-width="1" visibility="hidden"/>`;
      el._geo={x,n,pad,W,V,share};
    }
    el.innerHTML=`<div class="g-ctl"><div class="chips">${ranges.map(([k,l])=>`<button class="sm ${RV.range===k?'on':''}" data-rv="${k}">${l}</button>`).join('')}</div>
      <div class="chips"><button class="sm ${!share?'on':''}" data-rm="hours">Hours</button><button class="sm ${share?'on':''}" data-rm="share">Share %</button></div></div>
      <div class="g-plot">${n>1?`<svg viewBox="0 0 ${W} ${H}" height="${H}" role="img" aria-label="Listening per ${RV.range==='1y'||RV.range==='6m'?'week':'month'}, Spotify vs Apple Music">${svg}</svg><div class="g-tip" hidden></div>`:'<p class="note">Not enough listening in this range yet.</p>'}</div>
      <div class="g-leg"><span><b style="background:var(--sp)"></b>Spotify <em>${fmtN(totS)} h · ${Math.round(totS/tot*100)}%</em></span><span><b style="background:var(--am)"></b>Apple Music <em>${fmtN(totA)} h · ${Math.round(totA/tot*100)}%</em></span></div>`;
    el.querySelectorAll('[data-rv]').forEach(b=>b.onclick=()=>{RV.range=b.dataset.rv;draw()});
    el.querySelectorAll('[data-rm]').forEach(b=>b.onclick=()=>{RV.mode=b.dataset.rm;draw()});
    const sv=el.querySelector('svg'),tip=el.querySelector('.g-tip'),cur=el.querySelector('#gCur');
    if(sv&&el._geo){const show=ev=>{const r=sv.getBoundingClientRect(),g=el._geo,px=(ev.clientX-r.left)*(g.W/r.width);
        const i=Math.max(0,Math.min(g.n-1,Math.round((px-g.pad.l)/((g.W-g.pad.l-g.pad.r)/(g.n-1))))),d=data[i],t=d.S+d.A;
        cur.setAttribute('x1',g.x(i));cur.setAttribute('x2',g.x(i));cur.setAttribute('visibility','visible');
        tip.hidden=false;tip.innerHTML=`<b>${esc(d.label)}</b><span><i style="background:var(--sp)"></i>Spotify ${d.S.toFixed(1)} h${t?` · ${Math.round(d.S/t*100)}%`:''}</span><span><i style="background:var(--am)"></i>Apple Music ${d.A.toFixed(1)} h${t?` · ${Math.round(d.A/t*100)}%`:''}</span>`;
        const left=g.x(i)/g.W*r.width;tip.style.left=Math.max(4,Math.min(r.width-tip.offsetWidth-4,left-tip.offsetWidth/2))+'px'};
      sv.addEventListener('pointermove',show);sv.addEventListener('pointerdown',show);
      sv.addEventListener('pointerleave',e=>{if(e.pointerType==='mouse'){tip.hidden=true;cur.setAttribute('visibility','hidden')}})}
  };
  draws.push(draw);ro.observe(el);draw();
}
const songArt=(artist,track,album,size='sm')=>album?albumArt(artist,album,size,track):artTile('t',artist,track,size);
function rows(list,kind){const max=list[0]?.ms||1;return `<ol class="rows">${list.map((o,i)=>{
  const ak=kind==='A'?o.k:o.p.ak,artist=aName(ak);
  const t=kind==='A'?aLink(o.k):kind==='T'?esc(o.p.k):`<a class="lnk" href="${albumHref(o.k)}">${esc(o.p.b)}</a>`;
  const sub=kind==='A'?fmtN(o.n)+' plays':aLink(ak);
  const art=kind==='A'?artistArt(o.k,'sm'):kind==='B'?albumArt(artist,o.p.b,'sm'):songArt(artist,o.p.k,o.p.b);
  return `<li class="row art-row"><span class="rk">${i+1}</span>${art}<div class="nm"><b>${t}</b><small>${sub}</small><div class="segs">${segs(o,max)}</div></div><span class="v">${fmtH(o.ms)}${kind!=='A'?`<small>${fmtN(o.n)} plays</small>`:''}</span></li>`}).join('')}</ol>`}

function emptyView(){return `<section class="band"><div class="wrap empty"><p class="duo"><span class="sp">Spotify</span> <i>×</i> <span class="am">Apple Music</span></p><h1>Two apps. One history.</h1>
  <p class="lede" style="margin-inline:auto">Crossfade tracks Spotify and Apple Music together, live. Your whole listening life in one set of stats, new music no platform is pushing, and taste battles with your friends.</p>
  <div class="chips"><a class="btn on" href="#start">Get started</a><button id="demoBtn">Try it with demo data</button></div></div></section>`}

function recentCard(){
  const now=Date.now(),a=agg({from:now-7*DAY}),prev=agg({from:now-14*DAY,to:now-7*DAY});
  const latest=IDX.last,stale=now-latest>3*DAY;
  const delta=prev.ms?Math.round((a.ms-prev.ms)/prev.ms*100):null;
  return `<div class="card"><h2>Last 7 days</h2><p class="sub">${a.n?`${fmtH(a.ms)} · ${fmtN(a.n)} plays${delta!==null?` · ${delta>=0?'+':''}${delta}% vs the week before`:''}`:'No plays in your data for the last week.'}
    ${stale?` Your newest play is from ${esc(fmtDay(latest))}. ${prefs.lbUser?'Sync ListenBrainz on the Data tab to catch up.':'Connect ListenBrainz on the Data tab to keep this current.'}`:''}</p>
    ${a.n?`<div class="cols" style="gap:16px"><div><h3>Artists</h3>${rows(topN(a.A,'ms',5,true),'A')}</div><div><h3>Songs</h3>${rows(topN(a.T,'n',5,true),'T')}</div></div>`:''}</div>`;
}

function viewOverview(){
  const a=agg(),now=Date.now(),yrs=((IDX.last-IDX.first)/YEAR);
  const ride=[...IDX.art.entries()].filter(([k])=>k!=='?').sort((x,y)=>y[1].years.size-x[1].years.size||y[1].ms-x[1].ms).slice(0,10);
  const forgot=[...IDX.art.entries()].filter(([k,o])=>k!=='?'&&o.last<now-365*DAY).sort((x,y)=>y[1].ms-x[1].ms).slice(0,10);
  const yA=agg({from:new Date(new Date().getFullYear(),0,1).getTime()});
  main.innerHTML=`<section class="band"><div class="wrap">
    <div class="chips" style="margin-bottom:12px">${vibeChip()}<a class="btn sm on" href="#wrapped">Your Wrapped →</a></div><h1>${fmtN(a.ms/36e5)} hours of music since ${esc(fmtD(IDX.first))}</h1>
    <p class="lede">${fmtN(a.n)} plays of ${fmtN(a.T.size)} songs by ${fmtN(a.A.size)} artists across ${yrs.toFixed(1)} years. Green is Spotify, red is Apple Music. Tap the graph to see any month.</p>
    <div id="river" style="margin-top:20px"></div>
    <div class="tiles">
      <div class="tile"><small>This year so far</small><strong>${fmtH(yA.ms)}</strong></div>
      <div class="tile"><small>Average per day</small><strong>${Math.round(a.ms/6e4/Math.max(1,(IDX.last-IDX.first)/DAY))} min</strong></div>
      <div class="tile"><small>Skip rate</small><strong>${skipRate(a)}</strong></div>
      ${PLATS.filter(s=>a.bySrc[s]).map(s=>`<div class="tile"><small>On ${SRC[s].n}</small><strong>${fmtH(a.bySrc[s])}</strong></div>`).join('')}
    </div></div></section>
  <section class="band" style="padding-top:0"><div class="wrap" style="display:grid;gap:clamp(16px,3vw,40px)">
    ${setupCard()}${recentCard()}
    <div class="cols">
    <div class="card"><h2>All-time artists</h2><p class="sub">Ranked by listening time on every source combined.</p>${rows(topN(a.A,'ms',15,true),'A')}</div>
    <div class="card"><h2>All-time songs</h2><p class="sub">The same song on different platforms counts once, even with different titles.</p>${rows(topN(a.T,'ms',15,true),'T')}</div>
    <div class="card"><h2>Ride or die</h2><p class="sub">Artists you've played in the most different years.</p><ol class="rows">${ride.map(([k,o],i)=>`<li class="row art-row"><span class="rk">${i+1}</span>${artistArt(k,'sm')}<div class="nm"><b>${aLink(k)}</b><small>${[...o.years].sort().join(', ')}</small></div><span class="v">${o.years.size} yrs</span></li>`).join('')}</ol></div>
    <div class="card"><h2>Forgotten favourites</h2><p class="sub">Big names in your history you haven't played in a year or more.</p><ol class="rows">${forgot.map(([k,o],i)=>`<li class="row art-row"><span class="rk">${i+1}</span>${artistArt(k,'sm')}<div class="nm"><b>${aLink(k)}</b><small>Last played ${esc(fmtD(o.last))}</small></div><span class="v">${fmtH(o.ms)}</span></li>`).join('')||'<li class="note">Nothing yet.</li>'}</ol></div>
  </div></div></section>`;
  river($('#river'));
}

let WY=null;
function viewWrapped(){
  const now=Date.now();
  const recent=[['w','This week',7,'Your week'],['1m','This month',30,'Your month'],['3m','3 months',91,'Your last 3 months'],['6m','6 months',182,'Your last 6 months'],['12m','12 months',365,'Your last 12 months']];
  const years=[...IDX.years].reverse().map(y=>[String(y),String(y)]);if(IDX.switchT)years.push(['apple','Since switching']);
  if(!WY||WY==='last12')WY='1m';
  let from,to,title,label;const r=recent.find(x=>x[0]===WY);
  if(r){from=now-r[2]*DAY;to=Infinity;title=r[3];label=r[1]==='This week'?'The last 7 days':r[1]==='This month'?'The last 30 days':'The last '+r[1]}
  else if(WY==='apple'){from=IDX.switchT;to=Infinity;title='Since you switched to '+IDX.switchTo;label='Since you switched'}
  else{from=new Date(+WY,0,1).getTime();to=new Date(+WY+1,0,1).getTime();title='Your '+WY+', wrapped';label='January to December '+WY}
  const span=Math.min(to,now)-from,unit=span<=32*DAY?'day':span<=120*DAY?'week':'month';
  const a=agg({from,to}),tA=topN(a.A,'ms',10,true),tT=topN(a.T,'ms',10,true),tB=topN(a.B,'ms',5,true);
  const fresh=topN(new Map([...a.A].filter(([k])=>k!=='?'&&IDX.art.get(k).first>=from)),'ms',5);
  const newCount=[...a.A.keys()].filter(k=>k!=='?'&&IDX.art.get(k).first>=from).length;
  const heat=Array.from({length:7},()=>Array(24).fill(0)),mon=new Map(),day=new Map();
  for(let i=lbT(from);i<P.length;i++){const p=P[i];if(p.t>=to)break;const d=new Date(p.t);heat[(d.getDay()+6)%7][d.getHours()]+=msOf(p);
    const mk=unit==='day'?Math.floor((p.t-from)/DAY):unit==='week'?Math.floor((p.t-from)/(7*DAY)):d.getFullYear()*12+d.getMonth();mon.set(mk,(mon.get(mk)||0)+msOf(p));
    const dk=p.tk+'@'+d.toDateString();const o=day.get(dk)||{n:0,p,d:p.t};o.n++;day.set(dk,o)}
  let obs=null;for(const o of day.values())if(!obs||o.n>obs.n)obs=o;
  const hmax=Math.max(1,...heat.flat()),mks=[...mon.keys()].sort((x,y)=>x-y),mmax=Math.max(1,...mon.values()),top1=tA[0];
  main.innerHTML=`<section class="band"><div class="wrap">
    <div class="wperiods"><div class="wp-row"><span class="wp-lab">Recent</span><div class="chips scroll" role="group" aria-label="Recent periods">${recent.map(([v,l])=>`<button class="sm ${v===WY?'on':''}" data-wy="${v}">${l}</button>`).join('')}</div></div>
      <div class="wp-row"><span class="wp-lab">Years</span><div class="chips scroll" role="group" aria-label="Years">${years.map(([v,l])=>`<button class="sm ${v===WY?'on':''}" data-wy="${esc(v)}">${esc(l)}</button>`).join('')}</div></div></div>
    <div class="wtitle"><h1>${esc(title)}</h1>${a.n?'<button class="go" id="storyBtn">▶ Play your story</button>':''}</div>
    ${a.n?`<div class="wgrid">
      <div class="card"><p class="sub">Minutes listened</p><div class="big">${fmtN(a.ms/6e4)}</div><p class="note">${fmtN(a.n)} plays · ${fmtN(a.A.size)} artists · ${fmtN(a.T.size)} songs · ${skipRate(a,from,to)} skipped</p>
        <div class="segs" style="height:10px">${segs({src:a.bySrc},a.ms)}</div>${legend()}</div>
      <div class="card"><p class="sub">Top artist</p>${top1?`<div style="display:flex;gap:16px;align-items:center">${artistArt(top1.k,'lg')}<div class="big" style="font-size:clamp(28px,4.5vw,52px)">${aLink(top1.k)}</div></div>`:'<div class="big">—</div>'}
        <p class="note">${top1?`${fmtH(top1.ms)}, ${(top1.ms/a.ms*100).toFixed(1)}% of everything you played`:''}</p>
        ${obs&&obs.n>2?`<p class="note"><b style="color:var(--ink)">Most obsessive day:</b> ${obs.n} plays of “${esc(obs.p.k)}” on ${esc(fmtDay(obs.d))}</p>`:''}</div>
      <div class="card"><h3>Top artists</h3>${rows(tA,'A')}</div>
      <div class="card"><h3>Top songs</h3>${rows(tT,'T')}</div>
      <div class="card"><h3>New to you: ${fmtN(newCount)} artists</h3><p class="sub">First-ever plays in this period.</p>${fresh.length?rows(fresh,'A'):'<p class="note">No new artists here.</p>'}</div>
      <div class="card"><h3>Top albums</h3>${rows(tB,'B')}</div>
      <div class="card"><h3>By ${unit}</h3><div class="mbars">${mks.map(k=>{const lab=unit==='day'?new Date(from+k*DAY).toLocaleDateString(undefined,mks.length<=8?{weekday:'narrow'}:{day:'numeric'}):unit==='week'?'W'+(k+1):new Date(Math.floor(k/12),k%12,1).toLocaleDateString(undefined,{month:'narrow'});
        const tip=unit==='day'?new Date(from+k*DAY).toLocaleDateString(undefined,{month:'short',day:'numeric'}):unit==='week'?'Week of '+new Date(from+k*7*DAY).toLocaleDateString(undefined,{month:'short',day:'numeric'}):new Date(Math.floor(k/12),k%12,1).toLocaleDateString(undefined,{month:'long',year:'numeric'});
        return `<div title="${esc(tip)}: ${fmtH(mon.get(k))}"><span style="height:${mon.get(k)/mmax*100}%"></span>${mks.length>20&&unit==='day'&&k%3?'':lab}</div>`}).join('')}</div></div>
      <div class="card"><h3>Listening clock</h3><p class="sub">When you listen, by day and hour.</p><div class="heat">
        <span></span>${Array.from({length:24},(_,h)=>`<span style="text-align:center">${h%6===0?h:''}</span>`).join('')}
        ${heat.map((r,d)=>`<span>${['Mon','Tue','Wed','Thu','Fri','Sat','Sun'][d]}</span>`+r.map(v=>`<i style="opacity:${(.06+v/hmax*.94).toFixed(2)}" title="${fmtH(v)}"></i>`).join('')).join('')}</div></div>
    </div>`:'<p class="lede">No plays in this period.</p>'}
  </div></section>`;
  $$('[data-wy]').forEach(b=>b.onclick=()=>{WY=b.dataset.wy;render()});
  const sb=$('#storyBtn');if(sb)sb.onclick=()=>openStory(from,to,title,label);
}

const E={range:'all',src:'',kind:'A',by:'ms',q:'',limit:100,open:null,from:'',to:''};
function rangeOf(){const now=Date.now(),r=E.range;
  if(E.from||E.to)return [E.from?new Date(E.from+'T00:00').getTime():-Infinity,E.to?new Date(E.to+'T00:00').getTime()+DAY:Infinity];
  if(r==='7')return [now-7*DAY,Infinity];if(r==='30')return [now-30*DAY,Infinity];if(r==='90')return [now-90*DAY,Infinity];if(r==='365')return [now-365*DAY,Infinity];
  if(r==='apple')return [IDX.switchT||-Infinity,Infinity];if(/^\d{4}$/.test(r))return [new Date(+r,0,1).getTime(),new Date(+r+1,0,1).getTime()];
  return [-Infinity,Infinity]}
function viewExplore(){
  const [from,to]=rangeOf(),a=agg({from,to,src:E.src||null}),M=E.kind==='A'?a.A:E.kind==='T'?a.T:a.B,q=strip(E.q);
  let list=[...M.values()].sort((x,y)=>y[E.by]-x[E.by]);
  if(q)list=list.filter(o=>strip(E.kind==='A'?aName(o.k):(o.p.k+' '+o.p.b+' '+aName(o.p.ak))).includes(q));
  const shown=list.slice(0,E.limit),max=list[0]?.[E.by]||1;
  const ranges=[['all','All time'],['7','7 days'],['30','30 days'],['90','90 days'],['365','12 months'],...(IDX.switchT?[['apple','Since switch']]:[]),...IDX.years.slice().reverse().map(y=>[String(y),String(y)])];
  main.innerHTML=`<section class="band"><div class="wrap">
    <h1>Explore everything</h1><p class="lede">${fmtN(a.n)} plays and ${fmtH(a.ms)} in this view. Tap anything to open its page.</p>
    <div class="ctl xctl">
      <label class="f"><b>Period</b><select id="eR">${ranges.map(([v,l])=>`<option value="${v}" ${v===E.range?'selected':''}>${esc(l)}</option>`).join('')}</select></label>
      <label class="f"><b>Platform</b><select id="eS"><option value="">Both</option>${usedSrc().map(s=>`<option value="${s}" ${E.src===s?'selected':''}>${SRC[s].n}</option>`).join('')}</select></label>
      <label class="f xq"><b>Search</b><input id="eQ" type="search" value="${esc(E.q)}" placeholder="Artist, song or album"></label>
    </div>
    <details class="xdates" ${E.from||E.to?'open':''}><summary>Custom dates</summary><span class="dates"><input type="date" id="eF" aria-label="From" value="${esc(E.from)}"><input type="date" id="eT" aria-label="To" value="${esc(E.to)}"></span></details>
    <div class="chips">${[['A','Artists'],['T','Songs'],['B','Albums']].map(([k,l])=>`<button class="sm ${E.kind===k?'on':''}" data-k="${k}">${l}</button>`).join('')}
      <span style="flex:1"></span>${[['ms','By time'],['n','By plays']].map(([k,l])=>`<button class="sm ${E.by===k?'on':''}" data-by="${k}">${l}</button>`).join('')}</div>
    <div class="card" style="margin-top:16px;padding-block:8px"><table class="xtab"><thead><tr><th class="n">#</th><th>${E.kind==='A'?'Artist':E.kind==='T'?'Song':'Album'}</th><th class="n">Plays</th><th class="n">Time</th><th class="n">First</th><th class="n">Last</th></tr></thead><tbody>
    ${shown.map((o,i)=>{const nm=E.kind==='A'?aName(o.k):E.kind==='T'?o.p.k:o.p.b,sub=E.kind==='A'?'':aName(o.p.ak);
      const href=E.kind==='A'?artistHref(o.k):E.kind==='B'?albumHref(o.k):artistHref(o.p.ak);
      const art=E.kind==='A'?artistArt(o.k,'sm'):E.kind==='B'?albumArt(aName(o.p.ak),o.p.b,'sm'):songArt(aName(o.p.ak),o.p.k,o.p.b);
      const r=`<tr class="click" data-href="${esc(href)}"><td class="n">${i+1}</td><td><div class="tcell">${art}<div><b>${esc(nm)}</b>${sub?`<br><small class="note">${esc(sub)}</small>`:''}</div>${E.kind==='T'?bmBtn(aName(o.p.ak),o.p.k,o.p.b,'','Explore'):''}</div><div class="segs">${segs(o,o.ms*max/(o[E.by]||1))}</div><small class="mmeta">${fmtN(o.n)} plays · ${fmtH(o.ms)} · ${esc(fmtD(o.first))}${fmtD(o.first)!==fmtD(o.last)?'–'+esc(fmtD(o.last)):''}</small></td><td class="n">${fmtN(o.n)}</td><td class="n">${fmtH(o.ms)}</td><td class="n">${esc(fmtD(o.first))}</td><td class="n">${esc(fmtD(o.last))}</td></tr>`;
      return r}).join('')}
    </tbody></table>${list.length>E.limit?`<p><button id="more">Show more (${fmtN(list.length-E.limit)} left)</button></p>`:''}</div>
  </div></section>`;
  const set=(k,v)=>{E[k]=v;E.limit=100;render()};
  $('#eR').onchange=e=>{E.from=E.to='';set('range',e.target.value)};$('#eS').onchange=e=>set('src',e.target.value);
  $('#eF').onchange=e=>set('from',e.target.value);$('#eT').onchange=e=>set('to',e.target.value);
  let qt;$('#eQ').oninput=e=>{clearTimeout(qt);qt=setTimeout(()=>{E.q=e.target.value;E.limit=100;render();const i=$('#eQ');i.focus();i.setSelectionRange(i.value.length,i.value.length)},250)};
  $$('[data-k]').forEach(b=>b.onclick=()=>{E.open=null;set('kind',b.dataset.k)});
  $$('[data-by]').forEach(b=>b.onclick=()=>set('by',b.dataset.by));
  $$('tr.click').forEach(r=>r.onclick=e=>{if(e.target.closest('a'))return;location.hash=r.dataset.href});
  const m=$('#more');if(m)m.onclick=()=>{E.limit+=200;const y=scrollY;render();scrollTo(0,y)};
}
function detail(ak,from,to){
  const a=agg({from,to,src:E.src||null,ak}),tt=topN(a.T,'n',12),yr=new Map();
  for(const p of P)if(p.ak===ak&&(!E.src||p.s===E.src)){const y=new Date(p.t).getFullYear();yr.set(y,(yr.get(y)||0)+msOf(p))}
  const ym=Math.max(1,...yr.values());
  return `<tr class="detail"><td colspan="6"><div class="cols"><div><h3>Top songs in this period</h3><ol class="tt">${tt.map(o=>`<li>${extLink(appleUrl(aName(ak)+' '+o.p.k),o.p.k)} <span class="note">· ${fmtN(o.n)} plays</span></li>`).join('')}</ol></div>
    <div><h3>Every year</h3>${IDX.years.map(y=>`<div style="display:grid;grid-template-columns:3.2em 1fr 4.5em;gap:8px;align-items:center;font-size:13px"><span>${y}</span><div class="segs" style="margin:0"><i style="width:${(yr.get(y)||0)/ym*100}%;background:var(--ink)"></i></div><span class="v">${fmtH(yr.get(y)||0)}</span></div>`).join('')}
    <p><a class="btn sm" href="${appleUrl(aName(ak))}" target="_blank" rel="noopener">Open in ${esc(playerName())} ↗</a></p></div></div></td></tr>`}
