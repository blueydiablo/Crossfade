'use strict';
/* Stats views: overview, wrapped, explore. Each view renders into #main. */

const main=$('#main');
const draws=[];const ro=new ResizeObserver(()=>draws.forEach(f=>f()));
const usedSrc=()=>{const u=new Set();for(const p of P)u.add(p.s);return SRCS.filter(s=>u.has(s))};
const legend=()=>`<div class="legend">${usedSrc().map(s=>`<span><b style="background:${SRC[s].c}"></b>${SRC[s].n}</span>`).join('')}</div>`;
const segs=(o,max)=>SRCS.map(s=>o.src[s]?`<i style="width:${o.src[s]/max*100}%;background:${SRC[s].c}" title="${SRC[s].n}"></i>`:'').join('');
const extLink=(href,text)=>`<a href="${esc(href)}" target="_blank" rel="noopener">${esc(text)}</a>`;

function river(el){
  const ms=[...IDX.months.keys()];if(!ms.length)return;const m0=Math.min(...ms),m1=Math.max(...ms);
  const draw=()=>{const W=el.clientWidth,H=el.clientHeight,narrow=W<520,pad={l:narrow?30:40,r:6,t:16,b:24},n=m1-m0+1,bw=(W-pad.l-pad.r)/n;
    let max=0;for(const v of IDX.months.values())max=Math.max(max,SRCS.reduce((t,k)=>t+(v[k]||0),0));max=max/36e5||1;
    const step=max>160?80:max>80?40:max>40?20:max>20?10:5,y=h=>H-pad.b-(h/max)*(H-pad.t-pad.b);let s='';
    for(let g=0;g<=max;g+=step)s+=`<line x1="${pad.l}" x2="${W-pad.r}" y1="${y(g)}" y2="${y(g)}" stroke="var(--line)"/><text x="${pad.l-6}" y="${y(g)+4}" text-anchor="end" font-size="11" fill="var(--mute)">${g}h</text>`;
    const yrs=Math.ceil(n/12),every=narrow?(yrs>8?3:2):(yrs>14?2:1);
    for(let i=0;i<n;i++){const v=IDX.months.get(m0+i)||{S:0,A:0,X:0,B:0};let acc=0;const x=pad.l+i*bw;
      const label=new Date(Math.floor((m0+i)/12),(m0+i)%12,1).toLocaleDateString(undefined,{month:'short',year:'numeric'});
      for(const k of SRCS){const h=v[k]/36e5;if(!h)continue;s+=`<rect x="${x+.3}" y="${y(acc+h)}" width="${Math.max(bw-.6,.8)}" height="${y(acc)-y(acc+h)}" fill="${SRC[k].c}"><title>${esc(label)}: ${h.toFixed(1)} h on ${SRC[k].n}</title></rect>`;acc+=h}
      const yr=Math.floor((m0+i)/12);if((m0+i)%12===0&&yr%every===0)s+=`<text x="${x}" y="${H-6}" font-size="11" fill="var(--mute)">${narrow?"'"+String(yr).slice(2):yr}</text>`}
    if(IDX.switchT){const d=new Date(IDX.switchT),i=d.getFullYear()*12+d.getMonth()-m0,x=pad.l+i*bw,right=x<W*.45;
      s+=`<line x1="${x}" x2="${x}" y1="${pad.t}" y2="${H-pad.b}" stroke="var(--ink)" stroke-dasharray="3 3"/><text x="${right?x+6:x-6}" y="${pad.t+8}" text-anchor="${right?'start':'end'}" font-size="12" font-weight="600" fill="var(--ink)">${esc(narrow?IDX.switchTo:'Switched to '+IDX.switchTo)}</text>`}
    el.innerHTML=`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Hours listened per month, by source">${s}</svg>`};
  draws.push(draw);ro.observe(el);draw();
}
const songArt=(artist,track,album,size='sm')=>album?albumArt(artist,album,size):artTile('t',artist,track,size);
function rows(list,kind){const max=list[0]?.ms||1;return `<ol class="rows">${list.map((o,i)=>{
  const ak=kind==='A'?o.k:o.p.ak,artist=aName(ak);
  const t=kind==='A'?aLink(o.k):kind==='T'?esc(o.p.k):`<a class="lnk" href="${albumHref(o.k)}">${esc(o.p.b)}</a>`;
  const sub=kind==='A'?fmtN(o.n)+' plays':aLink(ak);
  const art=kind==='A'?artistArt(o.k,'sm'):kind==='B'?albumArt(artist,o.p.b,'sm'):songArt(artist,o.p.k,o.p.b);
  return `<li class="row art-row"><span class="rk">${i+1}</span>${art}<div class="nm"><b>${t}</b><small>${sub}</small><div class="segs">${segs(o,max)}</div></div><span class="v">${fmtH(o.ms)}${kind!=='A'?`<small>${fmtN(o.n)} plays</small>`:''}</span></li>`}).join('')}</ol>`}

function emptyView(){return `<section class="band"><div class="wrap empty"><h1>Your music, minus the algorithm.</h1>
  <p class="lede" style="margin-inline:auto">Crossfade merges your Spotify and Apple Music history into one set of stats, then finds new music from open listening data, with no platform deciding what you hear. Everything stays on this device.</p>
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
    <p class="lede">${fmtN(a.n)} plays of ${fmtN(a.T.size)} songs by ${fmtN(a.A.size)} artists across ${yrs.toFixed(1)} years. Every bar is split by where you actually listened.</p>
    <div class="fig" id="river" style="margin-top:20px"></div>${legend()}
    <div class="tiles">
      <div class="tile"><small>This year so far</small><strong>${fmtH(yA.ms)}</strong></div>
      <div class="tile"><small>Average per day</small><strong>${Math.round(a.ms/6e4/Math.max(1,(IDX.last-IDX.first)/DAY))} min</strong></div>
      <div class="tile"><small>Skip rate</small><strong>${skipRate(a)}</strong></div>
      ${SRCS.filter(s=>a.bySrc[s]).map(s=>`<div class="tile"><small>On ${SRC[s].n}</small><strong>${fmtH(a.bySrc[s])}</strong></div>`).join('')}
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
  const now=Date.now(),opts=[...IDX.years.map(y=>[String(y),String(y)]).reverse(),['last12','Last 12 months']];
  if(IDX.switchT)opts.push(['apple','Since switching']);
  if(!WY)WY=String(IDX.years.at(-1));
  let from,to,title;
  if(WY==='last12'){from=now-365*DAY;to=Infinity;title='Your last 12 months'}
  else if(WY==='apple'){from=IDX.switchT;to=Infinity;title='Since you switched to '+IDX.switchTo}
  else{from=new Date(+WY,0,1).getTime();to=new Date(+WY+1,0,1).getTime();title='Your '+WY+', wrapped'}
  const a=agg({from,to}),tA=topN(a.A,'ms',10,true),tT=topN(a.T,'ms',10,true),tB=topN(a.B,'ms',5,true);
  const fresh=topN(new Map([...a.A].filter(([k])=>k!=='?'&&IDX.art.get(k).first>=from)),'ms',5);
  const newCount=[...a.A.keys()].filter(k=>k!=='?'&&IDX.art.get(k).first>=from).length;
  const heat=Array.from({length:7},()=>Array(24).fill(0)),mon=new Map(),day=new Map();
  for(let i=lbT(from);i<P.length;i++){const p=P[i];if(p.t>=to)break;const d=new Date(p.t);heat[(d.getDay()+6)%7][d.getHours()]+=msOf(p);
    const mk=d.getFullYear()*12+d.getMonth();mon.set(mk,(mon.get(mk)||0)+msOf(p));
    const dk=p.tk+'@'+d.toDateString();const o=day.get(dk)||{n:0,p,d:p.t};o.n++;day.set(dk,o)}
  let obs=null;for(const o of day.values())if(!obs||o.n>obs.n)obs=o;
  const hmax=Math.max(1,...heat.flat()),mks=[...mon.keys()].sort((x,y)=>x-y),mmax=Math.max(1,...mon.values()),top1=tA[0];
  main.innerHTML=`<section class="band"><div class="wrap">
    <div class="chips scroll" role="group" aria-label="Period">${opts.map(([v,l])=>`<button class="sm ${v===WY?'on':''}" data-wy="${esc(v)}">${esc(l)}</button>`).join('')}</div>
    <div class="wtitle"><h1>${esc(title)}</h1>${a.n?'<button class="go" id="storyBtn">▶ Play your story</button>':''}</div>
    ${a.n?`<div class="wgrid">
      <div class="card"><p class="sub">Minutes listened</p><div class="big">${fmtN(a.ms/6e4)}</div><p class="note">${fmtN(a.n)} plays · ${fmtN(a.A.size)} artists · ${fmtN(a.T.size)} songs · ${skipRate(a,from,to)} skipped</p>
        <div class="segs" style="height:10px">${segs({src:a.bySrc},a.ms)}</div>${legend()}</div>
      <div class="card"><p class="sub">Top artist</p>${top1?`<div style="display:flex;gap:16px;align-items:center">${artistArt(top1.k,'lg')}<div class="big" style="font-size:clamp(28px,4.5vw,52px)">${aLink(top1.k)}</div></div>`:'<div class="big">—</div>'}
        <p class="note">${top1?`${fmtH(top1.ms)}, ${(top1.ms/a.ms*100).toFixed(1)}% of everything you played`:''}</p>
        ${obs&&obs.n>2?`<p class="note"><b style="color:var(--ink)">Most obsessive day:</b> ${obs.n} plays of “${esc(obs.p.k)}” on ${esc(fmtDay(obs.d))}</p>`:''}</div>
      <div class="card"><h3>Top artists</h3>${rows(tA,'A')}</div>
      <div class="card"><h3>Top songs</h3>${rows(tT,'T')}</div>
      <div class="card"><h3>New to you: ${fmtN(newCount)} artists</h3><p class="sub">First-ever plays in this period, ranked by how hard you went.</p>${fresh.length?rows(fresh,'A'):'<p class="note">No new artists here.</p>'}</div>
      <div class="card"><h3>Top albums</h3>${rows(tB,'B')}</div>
      <div class="card"><h3>By month</h3><div class="mbars">${mks.map(k=>`<div title="${fmtH(mon.get(k))}"><span style="height:${mon.get(k)/mmax*100}%"></span>${new Date(Math.floor(k/12),k%12,1).toLocaleDateString(undefined,{month:'narrow'})}</div>`).join('')}</div></div>
      <div class="card"><h3>Listening clock</h3><p class="sub">When you play music, by weekday and hour (your local time).</p><div class="heat">
        <span></span>${Array.from({length:24},(_,h)=>`<span style="text-align:center">${h%6===0?h:''}</span>`).join('')}
        ${heat.map((r,d)=>`<span>${['Mon','Tue','Wed','Thu','Fri','Sat','Sun'][d]}</span>`+r.map(v=>`<i style="opacity:${(.06+v/hmax*.94).toFixed(2)}" title="${fmtH(v)}"></i>`).join('')).join('')}</div></div>
    </div>`:'<p class="lede">No plays in this period.</p>'}
  </div></section>`;
  $$('[data-wy]').forEach(b=>b.onclick=()=>{WY=b.dataset.wy;render()});
  const sb=$('#storyBtn');if(sb)sb.onclick=()=>openStory(from,to,title,WY==='last12'?'The last 12 months':WY==='apple'?'Since you switched':'January to December '+WY);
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
    <div class="ctl">
      <label class="f"><b>Period</b><select id="eR">${ranges.map(([v,l])=>`<option value="${v}" ${v===E.range?'selected':''}>${esc(l)}</option>`).join('')}</select></label>
      <label class="f"><b>Custom from / to</b><span style="display:flex;gap:6px"><input type="date" id="eF" value="${esc(E.from)}"><input type="date" id="eT" value="${esc(E.to)}"></span></label>
      <label class="f"><b>Source</b><select id="eS"><option value="">All sources</option>${usedSrc().map(s=>`<option value="${s}" ${E.src===s?'selected':''}>${SRC[s].n}</option>`).join('')}</select></label>
      <label class="f"><b>Search</b><input id="eQ" type="search" value="${esc(E.q)}" placeholder="Artist, song or album"></label>
    </div>
    <div class="chips">${[['A','Artists'],['T','Songs'],['B','Albums']].map(([k,l])=>`<button class="sm ${E.kind===k?'on':''}" data-k="${k}">${l}</button>`).join('')}
      <span style="flex:1"></span>${[['ms','By time'],['n','By plays']].map(([k,l])=>`<button class="sm ${E.by===k?'on':''}" data-by="${k}">${l}</button>`).join('')}</div>
    <div class="card" style="margin-top:16px;padding-block:8px"><table class="stack"><thead><tr><th class="n">#</th><th>${E.kind==='A'?'Artist':E.kind==='T'?'Song':'Album'}</th><th class="n">Plays</th><th class="n">Time</th><th class="n">First</th><th class="n">Last</th></tr></thead><tbody>
    ${shown.map((o,i)=>{const nm=E.kind==='A'?aName(o.k):E.kind==='T'?o.p.k:o.p.b,sub=E.kind==='A'?'':aName(o.p.ak);
      const href=E.kind==='A'?artistHref(o.k):E.kind==='B'?albumHref(o.k):artistHref(o.p.ak);
      const art=E.kind==='A'?artistArt(o.k,'sm'):E.kind==='B'?albumArt(aName(o.p.ak),o.p.b,'sm'):songArt(aName(o.p.ak),o.p.k,o.p.b);
      const r=`<tr class="click" data-href="${esc(href)}"><td class="n">${i+1}</td><td><div class="tcell">${art}<div><b>${esc(nm)}</b>${sub?`<br><small class="note">${esc(sub)}</small>`:''}</div></div><div class="segs">${segs(o,o.ms*max/(o[E.by]||1))}</div></td><td class="n">${fmtN(o.n)}</td><td class="n">${fmtH(o.ms)}</td><td class="n">${esc(fmtD(o.first))}</td><td class="n">${esc(fmtD(o.last))}</td></tr>`;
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
