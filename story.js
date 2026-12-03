'use strict';
/* Wrapped as a story: full-screen slides you tap through, each one saveable as a 1080×1920 image. */

function storySlides(from,to,title,label){
  const a=agg({from,to});if(!a.n)return [];
  const tA=topN(a.A,'ms',5,true),tT=topN(a.T,'n',5,true),mins=a.ms/6e4;
  const span=to===Infinity?Date.now()-from:to-from,prevA=agg({from:from-span,to:from});
  const delta=prevA.ms>a.ms*.05?Math.round((a.ms-prevA.ms)/prevA.ms*100):null;
  const newArt=[...a.A.keys()].filter(k=>k!=='?'&&IDX.art.get(k).first>=from);
  const fresh=topN(new Map([...a.A].filter(([k])=>newArt.includes(k))),'ms',1)[0];
  const day=new Map(),hours=Array(24).fill(0),wd=Array(7).fill(0);
  for(let i=lbT(from);i<P.length;i++){const p=P[i];if(p.t>=to)break;const d=new Date(p.t);hours[d.getHours()]+=msOf(p);wd[d.getDay()]+=msOf(p);
    const dk=p.tk+'@'+d.toDateString();const o=day.get(dk)||{n:0,p,t:p.t};o.n++;day.set(dk,o)}
  let obs=null;for(const o of day.values())if(!obs||o.n>obs.n)obs=o;
  const bucket=[[5,11,'Early bird','Your music day starts before most people\'s coffee.'],[12,17,'Daytime drifter','Afternoons are when you press play.'],[18,22,'Golden-hour listener','Evenings are your prime time.'],[23,28,'Night owl','Your best listening happens after dark.']];
  const hb=bucket.map(([s,e,n,d])=>{let v=0;for(let h=s;h<=e;h++)v+=hours[h%24];return {v,n,d}}).sort((x,y)=>y.v-x.v)[0];
  const days=['Sundays','Mondays','Tuesdays','Wednesdays','Thursdays','Fridays','Saturdays'],bestDay=days[wd.indexOf(Math.max(...wd))];
  const top1=tA[0],t1=tT[0],v=THEMES[currentTheme()];
  const S=[];
  S.push({kind:'intro',kicker:'Crossfade',title,sub:`${label}. Every source, one story.`});
  S.push({kind:'big',kicker:'You listened for',big:fmtN(mins),unit:'minutes',sub:`That's ${(mins/1440).toFixed(1)} days of music${delta!==null?`, ${delta>=0?'up':'down'} ${Math.abs(delta)}% on the period before`:''}.`});
  if(top1)S.push({kind:'artist',kicker:'Your top artist',title:aName(top1.k),img:{kind:'a',artist:aName(top1.k)},sub:`${fmtH(top1.ms)} together, ${(top1.ms/a.ms*100).toFixed(1)}% of everything you played.`});
  if(tA.length>2)S.push({kind:'list',kicker:'Top artists',list:tA.map(o=>({t:aName(o.k),s:fmtH(o.ms),img:{kind:'a',artist:aName(o.k)}}))});
  if(tT.length>2)S.push({kind:'list',kicker:'Top songs',list:tT.map(o=>({t:o.p.k,s:aName(o.p.ak)+' · '+fmtN(o.n)+'×',img:{kind:'al',artist:aName(o.p.ak),second:o.p.b}}))});
  S.push({kind:'big',kicker:'New to you',big:fmtN(newArt.length),unit:'artists',sub:fresh?`Biggest find: ${aName(fresh.k)}, ${fmtH(fresh.ms)} since you met.`:'You stayed loyal to the ones you love.'});
  if(obs&&obs.n>2)S.push({kind:'big',kicker:'Most obsessive day',big:obs.n+'×',unit:obs.p.k,sub:`${aName(obs.p.ak)}, on ${fmtDay(obs.t)}. No regrets.`});
  S.push({kind:'big',kicker:'Your listening clock',big:hb.n,unit:'',sub:`${hb.d} And ${bestDay} are your biggest days.`});
  if(prefs.vibe?.genres?.length)S.push({kind:'vibe',kicker:'Your sound',title:v.name,list:prefs.vibe.genres.slice(0,5).map(g=>({t:g}))});
  S.push({kind:'summary',kicker:title,stats:[['Minutes',fmtN(mins)],['Top artist',top1?aName(top1.k):'—'],['Top song',t1?t1.p.k:'—'],['New artists',fmtN(newArt.length)]]});
  return S;
}

let ST=null;
function openStory(from,to,title,label){
  const slides=storySlides(from,to,title,label);if(!slides.length)return;
  ST={slides,i:0,timer:null};
  let el=$('#storyView');if(!el){el=document.createElement('div');el.id='storyView';document.body.appendChild(el)}
  el.hidden=false;document.body.style.overflow='hidden';drawStory();
  addEventListener('keydown',storyKeys);
}
function closeStory(){const el=$('#storyView');if(el)el.hidden=true;document.body.style.overflow='';clearTimeout(ST?.timer);ST=null;removeEventListener('keydown',storyKeys)}
function storyKeys(e){if(!ST)return;if(e.key==='ArrowRight')stepStory(1);else if(e.key==='ArrowLeft')stepStory(-1);else if(e.key==='Escape')closeStory()}
function stepStory(d){if(!ST)return;const n=ST.i+d;if(n<0)return;if(n>=ST.slides.length){closeStory();return}ST.i=n;drawStory()}
function slideHTML(s){
  const imgT=im=>im?artTile(im.kind,im.artist,im.second||'',im.kind==='a'?'lg':'lg',im.kind==='a'):'';
  if(s.kind==='intro')return `<p class="sk">${esc(s.kicker)}</p><h2 class="st">${esc(s.title)}</h2><p class="ss">${esc(s.sub)}</p>`;
  if(s.kind==='big')return `<p class="sk">${esc(s.kicker)}</p><div class="sb">${esc(s.big)}</div>${s.unit?`<p class="su">${esc(s.unit)}</p>`:''}<p class="ss">${esc(s.sub)}</p>`;
  if(s.kind==='artist')return `<p class="sk">${esc(s.kicker)}</p>${imgT(s.img)}<h2 class="st">${esc(s.title)}</h2><p class="ss">${esc(s.sub)}</p>`;
  if(s.kind==='list'||s.kind==='vibe')return `<p class="sk">${esc(s.kicker)}</p>${s.title?`<h2 class="st">${esc(s.title)}</h2>`:''}<ol class="sl">${s.list.map((x,i)=>`<li><span class="n">${i+1}</span>${x.img?artTile(x.img.kind,x.img.artist,x.img.second||'','sm',x.img.kind==='a'):''}<div><b>${esc(x.t)}</b>${x.s?`<small>${esc(x.s)}</small>`:''}</div></li>`).join('')}</ol>`;
  if(s.kind==='summary')return `<p class="sk">${esc(s.kicker)}</p><div class="sg">${s.stats.map(([k,v])=>`<div><small>${esc(k)}</small><b>${esc(v)}</b></div>`).join('')}</div><p class="ss">crossfade · your music, minus the algorithm</p>`;
  return '';
}
function drawStory(){
  const el=$('#storyView'),s=ST.slides[ST.i];clearTimeout(ST.timer);
  el.innerHTML=`<div class="sbars">${ST.slides.map((_,i)=>`<i class="${i<ST.i?'done':i===ST.i?'now':''}"></i>`).join('')}</div>
    <div class="stop"><button class="sm" id="sClose" aria-label="Close">✕</button><button class="sm" id="sShare">Save image</button></div>
    <div class="sbody">${slideHTML(s)}</div>
    <button class="szone l" aria-label="Previous"></button><button class="szone r" aria-label="Next"></button>`;
  hydrateArt(el);
  $('#sClose').onclick=closeStory;$('#sShare').onclick=()=>shareSlide(s);
  el.querySelector('.szone.l').onclick=()=>stepStory(-1);el.querySelector('.szone.r').onclick=()=>stepStory(1);
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches)ST.timer=setTimeout(()=>stepStory(1),8000);
}

/* ---------- 1080×1920 image of a slide ---------- */
function loadImg(u){return new Promise(res=>{if(!u)return res(null);const i=new Image();i.crossOrigin='anonymous';i.onload=()=>res(i);i.onerror=()=>res(null);i.src=u})}
function wrapText(ctx,text,x,y,maxW,lh,maxLines=3){
  const words=String(text).split(/\s+/);let line='',n=0;
  for(let i=0;i<words.length;i++){const test=line?line+' '+words[i]:words[i];
    if(ctx.measureText(test).width>maxW&&line){ctx.fillText(line,x,y);y+=lh;n++;line=words[i];if(n===maxLines-1){let rest=words.slice(i).join(' ');while(ctx.measureText(rest+'…').width>maxW&&rest.length)rest=rest.slice(0,-1);ctx.fillText(rest+(rest.length<words.slice(i).join(' ').length?'…':''),x,y);return y+lh}}
    else line=test}
  if(line){ctx.fillText(line,x,y);y+=lh}return y;
}
async function renderSlide(s){
  const t=THEMES[currentTheme()],W=1080,H=1920,c=document.createElement('canvas');c.width=W;c.height=H;const x=c.getContext('2d');
  try{await document.fonts.load(`${t.w} 100px "${t.font}"`);await document.fonts.load('600 40px Inter')}catch(e){}
  const F=(sz,w=t.w,fam=t.font)=>`${w} ${sz}px "${fam}", Inter, sans-serif`;
  x.fillStyle=t.D.bg;x.fillRect(0,0,W,H);
  let g=x.createRadialGradient(150,200,0,150,200,1100);g.addColorStop(0,t.acc+'cc');g.addColorStop(1,t.acc+'00');x.fillStyle=g;x.fillRect(0,0,W,H);
  g=x.createRadialGradient(W,H,0,W,H,1200);g.addColorStop(0,t.acc2+'aa');g.addColorStop(1,t.acc2+'00');x.fillStyle=g;x.fillRect(0,0,W,H);
  x.fillStyle=t.D.ink;x.textBaseline='alphabetic';const L=96,MW=W-2*L;let y=300;
  x.font=F(40,600,'Inter');x.globalAlpha=.8;x.fillText(String(s.kicker||'').toUpperCase(),L,y);x.globalAlpha=1;y+=120;
  const img=async im=>{if(!im)return null;const key=im.kind==='a'?'a:'+normA(im.artist):'al:'+normA(im.artist)+'|'+strip(im.second||'');return loadImg(ARTMEM.get(key))};
  if(s.kind==='intro'){x.font=F(150);y=wrapText(x,s.title,L,y+80,MW,160,4);x.font=F(46,400,'Inter');wrapText(x,s.sub,L,y+40,MW,62,3)}
  else if(s.kind==='big'){x.font=F(Math.min(260,1600/String(s.big).length));y=wrapText(x,s.big,L,y+180,MW,260,2);
    if(s.unit){x.font=F(80);y=wrapText(x,s.unit,L,y+10,MW,90,2)}x.font=F(46,400,'Inter');wrapText(x,s.sub,L,y+60,MW,62,4)}
  else if(s.kind==='artist'){const im=await img(s.img);if(im){x.save();x.beginPath();x.arc(W/2,y+330,330,0,7);x.clip();x.drawImage(im,W/2-330,y,660,660);x.restore();y+=760}else y+=80;
    x.font=F(120);y=wrapText(x,s.title,L,y+60,MW,130,2);x.font=F(46,400,'Inter');wrapText(x,s.sub,L,y+40,MW,62,3)}
  else if(s.kind==='list'||s.kind==='vibe'){if(s.title){x.font=F(110);y=wrapText(x,s.title,L,y+60,MW,120,2)+30}
    for(let i=0;i<s.list.length;i++){const it=s.list[i];const im=await img(it.img);let tx=L+90;
      x.font=F(70);x.globalAlpha=.6;x.fillText(String(i+1),L,y+70);x.globalAlpha=1;
      if(im){x.save();x.beginPath();x.roundRect?x.roundRect(L+90,y,140,140,it.img.kind==='a'?70:18):x.rect(L+90,y,140,140);x.clip();x.drawImage(im,L+90,y,140,140);x.restore();tx=L+260}
      x.font=F(58,700,'Inter');wrapText(x,it.t,tx,y+62,W-tx-L,64,1);if(it.s){x.font=F(38,400,'Inter');x.globalAlpha=.75;wrapText(x,it.s,tx,y+118,W-tx-L,44,1);x.globalAlpha=1}y+=210}}
  else if(s.kind==='summary'){y+=40;for(const [k,v] of s.stats){x.font=F(40,500,'Inter');x.globalAlpha=.75;x.fillText(k,L,y);x.globalAlpha=1;x.font=F(96);y=wrapText(x,v,L,y+110,MW,104,2)+70}}
  x.font=F(36,600,'Inter');x.globalAlpha=.7;x.fillText('crossfade',L,H-110);x.globalAlpha=1;
  return c;
}
async function shareSlide(s){
  const b=$('#sShare');if(b){b.disabled=true;b.textContent='Making image…'}clearTimeout(ST?.timer);
  try{const c=await renderSlide(s);let blob;try{blob=await new Promise(r=>c.toBlob(r,'image/png'))}catch(e){blob=null}
    if(!blob)throw new Error('image blocked');
    const file=new File([blob],'crossfade-wrapped.png',{type:'image/png'});
    if(navigator.canShare&&navigator.canShare({files:[file]})){try{await navigator.share({files:[file]})}catch(e){}}
    else{const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=file.name;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},2000)}
  }catch(e){toast('Could not make the image on this browser.')}
  if(b){b.disabled=false;b.textContent='Save image'}
}
