/* PegScope — no analytics, wallets, external scripts, or client-side API keys. */
(() => {
  'use strict';
  const $=id=>document.getElementById(id), ns='http://www.w3.org/2000/svg';
  const colors=['#28744d','#365eb2','#a5571f'], dashes=['','6 3','2 3'];
  const medium=new Intl.NumberFormat('en-US',{maximumFractionDigits:2,minimumFractionDigits:2});
  const compact=new Intl.NumberFormat('en-US',{notation:'compact',maximumFractionDigits:2});
  const utc=(x,opts={})=>new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23',...opts}).format(new Date(x));
  const signed=v=>v==null?'—':(v>0?'+':v<0?'−':'')+medium.format(Math.abs(v));
  const money=v=>v==null?'—':'$'+Number(v).toFixed(5);
  const friendly=s=>String(s).split(/[-_ ]/).filter(Boolean).map(w=>({cpmm:'CPMM',clmm:'CLMM',dlmm:'DLMM',amm:'AMM',v4:'v4',v3:'v3',v2:'v2',dex:'DEX'}[w.toLowerCase()]||w[0].toUpperCase()+w.slice(1))).join(' ');
  const states={'in-band':'Inside the band',local:'Isolated move',broad:'Shared move',mixed:'Split directions',insufficient:'Latest close unavailable'};
  const el=(tag,txt)=>{let e=document.createElement(tag);if(txt!==undefined)e.textContent=txt;return e};
  function svg(tag,attr,txt){let e=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attr))e.setAttribute(k,v);if(txt!==undefined)e.textContent=txt;return e}
  function refAt(iso){let t=Date.parse(iso)/1000;let match=null;for(const q of refs){if(q.t>t)break;match=q}return match&&t-match.t<=4500?match:null;}
  function safeLink(raw){try{const u=new URL(raw);return u.protocol==='https:'?u.href:null}catch{return null}}
  function anchor(txt,url){let a=el('a',txt),safe=safeLink(url);if(safe){a.href=safe;a.target='_blank';a.rel='noopener noreferrer'}return a}
  let snap, refs=[], view, hours=24,band=10,index=-1, positions=[], chartWidth=0;
  function amount(id,v){let e=$(id);e.replaceChildren(el('span',v==null?'—':(id==='median'?signed(v):medium.format(v))));if(v!=null)e.append(el('small',' bp'))}
  function summarize(){
    const h=view.headline; $('signalTitle').textContent=states[h.state];$('signalDetail').textContent=h.timestamp?utc(h.timestamp)+' UTC · '+h.text:'Missing a venue in the latest hour. Earlier aligned observations are shown below.';
    amount('median',view.latest.medianDeviationBps);amount('spread',view.latest.spreadBps);
    $('coverage').textContent=view.coverage.alignedBars+' / '+view.coverage.expectedBars;
    $('coverageHint').textContent='complete '+(snap.intervalMinutes===60?'hours':'intervals');
    $('legend').replaceChildren(...snap.pools.map((p,i)=>{let l=el('span'),s=svg('svg',{viewBox:'0 0 22 8','aria-hidden':'true'});s.append(svg('line',{x1:0,x2:22,y1:4,y2:4,stroke:colors[i],'stroke-width':2.5,'stroke-dasharray':dashes[i]}));l.append(s,document.createTextNode(friendly(p.dex)));return l}));
    const global=el('span'),key=svg('svg',{viewBox:'0 0 22 8','aria-hidden':'true'});key.append(svg('line',{x1:0,x2:22,y1:4,y2:4,stroke:'#626570','stroke-width':1.5,'stroke-dasharray':'4 4'}));global.append(key,anchor('CoinGecko global','https://www.coingecko.com/en/coins/usd-coin'));$('legend').append(global);
  }
  function plot(){
    const p=$('plot'),rows=view.history,w=Math.max(252,Math.round(p.getBoundingClientRect().width)||920),h=190;
    chartWidth=w;p.setAttribute('viewBox','0 0 '+w+' '+h);p.replaceChildren(svg('title',{id:'plotTitle'},'USDC deviation from one dollar'),svg('desc',{id:'plotDesc'},'Hourly USDC close in basis points on three Solana venues. The table below shows the selected hour. No missing observations are filled.'));
    const L=40,R=w-9,T=13,B=h-23;let from=Date.parse(view.window.start),to=Date.parse(view.window.end),step=snap.intervalMinutes*60000;
    const globalMarks=rows.map(r=>refAt(r.timestamp));const ext=Math.max(band,...rows.flatMap(r=>r.pools.map(m=>Math.abs(m.deviationBps))),...globalMarks.filter(Boolean).map(g=>Math.abs((g.p-1)*10000)));const bound=Math.ceil(ext*1.12/5)*5;
    const X=t=>L+(Date.parse(t)-(from+step))/(to-from-step)*(R-L),Y=v=>T+(bound-v)/(bound*2)*(B-T);
    p.append(svg('rect',{x:L,y:Y(band),width:R-L,height:Y(-band)-Y(band),fill:'#edf2e5'}));
    const labels=new Set([-bound,-band,0,band,bound]);
    for(const v of [...labels].sort((a,b)=>a-b)){const y=Y(v);p.append(svg('line',{x1:L,x2:R,y1:y,y2:y,stroke:v===0?'#82917e':'#d9dfd1','stroke-width':v===0?1.25:.75,'stroke-dasharray':v===0?'':'3 4'}));if(v===0||Math.abs(v)===bound||Math.abs(Y(bound)-Y(band))>15)p.append(svg('text',{x:L-5,y:y+3,'text-anchor':'end',fill:'#4e6254','font-family':'monospace','font-size':10},(v>0?'+':'')+v))}
    const ticks=w<500?3:6;
    for(let j=0;j<ticks;j++){const t=from+step+Math.round((view.window.expectedBars-1)*j/(ticks-1))*step,iso=new Date(t).toISOString(),x=X(iso);p.append(svg('text',{x,y:B+17,'text-anchor':j===0?'start':j===ticks-1?'end':'middle',fill:'#4e6254','font-family':'monospace','font-size':10},iso.slice(11,16)))}
    for(let s=0;s<snap.pools.length;s++){let line='',prev=null;rows.forEach(r=>{const t=Date.parse(r.timestamp),x=X(r.timestamp),y=Y(r.pools[s].deviationBps);line+=(prev===null||t-prev>step?'M':'L')+x.toFixed(2)+' '+y.toFixed(2)+' ';prev=t;p.append(svg('circle',{cx:x,cy:y,r:1.6,fill:colors[s]}))}); if(line)p.append(svg('path',{d:line,fill:'none',stroke:colors[s],'stroke-width':2.1,'stroke-linejoin':'round','stroke-linecap':'round','stroke-dasharray':dashes[s]}))}
    let gline='',last=null;rows.forEach((r,i)=>{const g=globalMarks[i],t=Date.parse(r.timestamp);if(!g){last=null;return}gline+=(last===null||t-last>step?'M':'L')+X(r.timestamp).toFixed(2)+' '+Y((g.p-1)*10000).toFixed(2)+' ';last=t;});if(gline)p.append(svg('path',{d:gline,fill:'none',stroke:'#626570','stroke-width':1.6,'stroke-dasharray':'4 4'}));
    positions=rows.map(r=>X(r.timestamp));
    if(index>=0&&rows[index]){let r=rows[index],x=positions[index];p.append(svg('line',{x1:x,x2:x,y1:T-4,y2:B,stroke:'#233f33','stroke-width':1.2,'stroke-dasharray':'3 3'}));r.pools.forEach((m,i)=>p.append(svg('circle',{cx:x,cy:Y(m.deviationBps),r:3.4,fill:colors[i],stroke:'white','stroke-width':1.1})))}
    if(!rows.length)p.append(svg('text',{x:(L+R)/2,y:h/2,'text-anchor':'middle',fill:'#294434','font-size':14},'No overlapping hourly observations'));
    $('plotRange').textContent=utc(from+step)+' → '+utc(to);
  }
  function inspect(){
    const r=view.history[index];$('scrub').value=Math.max(0,index);
    $('inspectTime').textContent=r?utc(r.timestamp)+' UTC':'No aligned hour';$('scrub').setAttribute('aria-valuetext',$('inspectTime').textContent);
    $('venueTime').textContent=r?'Closing '+utc(r.timestamp)+' UTC · links open the underlying pools.':'No common close in this window.';
    let body=$('venuesBody');body.replaceChildren(...snap.pools.map((p,i)=>{let tr=el('tr'),th=el('th');th.scope='row';let dot=el('i');dot.className='pooldot';dot.style.background=colors[i];const mark=r?.pools[i];th.append(dot,anchor(friendly(p.dex)+' ↗',p.poolUrl));tr.append(th,el('td',money(mark?.priceUsd)),el('td',mark?signed(mark.deviationBps)+' bp':'—'),el('td','$'+compact.format(p.liquidityUsd)),el('td','$'+compact.format(p.volume24hUsd)));return tr}));
    $('noteTitle').textContent=r?states[r.state]+'.':'Insufficient evidence.';
    if(r){const outside=r.pools.filter(q=>Math.abs(q.deviationBps)>band);const names=outside.map(q=>friendly(snap.pools.find(p=>p.id===q.id).dex)).join(', ');
      $('noteText').textContent=(r.state==='in-band'?'All three closes stayed inside ±'+band+' bp':r.state==='mixed'?'Closes crossed opposite sides of ±'+band+' bp':r.state==='local'?names+' alone crossed the '+band+' bp band ('+r.direction+' $1)':outside.length+' venues crossed '+band+' bp '+r.direction+' $1')+'. The highest and lowest closes were '+medium.format(r.spreadBps)+' bp apart.';
      let ref=refAt(r.timestamp);if(ref){let diff=(r.medianDeviationBps-(ref.p-1)*10000);$('globalRef').textContent=money(ref.p)+' at '+utc(ref.t*1000)+' UTC. Pool median minus reference: '+signed(diff)+' bp.'}else $('globalRef').textContent='No CoinGecko global sample in the preceding 75 minutes; no reference comparison is shown.';
    }else{$('noteText').textContent='All three pools must report the same completed hour.';$('globalRef').textContent='No aligned close to compare.';}
    plot();
  }
  function update(preserve=false){let old=preserve&&view?.history[index]?.timestamp;view=PegMetrics.analyze(snap,{windowHours:hours,thresholdBps:band});let keep=old?view.history.findIndex(r=>r.timestamp===old):-1;index=keep>=0?keep:view.history.length-1;
    $('window24').setAttribute('aria-pressed',String(hours===24));$('window48').setAttribute('aria-pressed',String(hours===48));
    $('scrub').max=Math.max(0,view.history.length-1);$('scrub').disabled=view.history.length<2;$('peak').disabled=!view.history.length;$('export').disabled=!view.history.length;summarize();inspect();
  }
  function save(name,text,type){let url=URL.createObjectURL(new Blob([text],{type}));let a=el('a');a.download=name;a.href=url;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)}
  function csv(){let lines=[['hour_close_utc','dex','pool','usdc_close_usd','deviation_bps','venue_spread_bps','median_deviation_bps','band_bps','signal','global_usdc_usd','global_sample_utc','captured_at_utc','pool_url']];for(const r of view.history){let ref=refAt(r.timestamp);r.pools.forEach((m,i)=>lines.push([r.timestamp,snap.pools[i].dex,m.id,m.priceUsd,m.deviationBps,r.spreadBps,r.medianDeviationBps,band,r.state,ref?.p??'',ref?new Date(ref.t*1000).toISOString():'',snap.capturedAt,snap.pools[i].poolUrl]))}save('pegscope-'+hours+'h-'+snap.capturedAt.slice(0,10)+'.csv',lines.map(row=>row.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n')+'\r\n','text/csv;charset=utf-8')}
  async function json(url){let r=await fetch(url,{cache:'no-store'});if(!r.ok)throw Error('Snapshot request failed');return r.json()}
  async function init(){
    $('status').textContent='Loading the recorded observations…';try{
      let packTag=$('embedded-data'),bundle=packTag?JSON.parse(packTag.textContent):null;let pairs=bundle?[bundle.snapshot,bundle.reference]:await Promise.all([json('data/snapshot.json'),json('data/reference.json').catch(()=>null)]);
      snap=pairs[0];refs=(pairs[1]?.points||[]).filter(z=>Number.isFinite(z.p)&&z.p>0&&Number.isFinite(z.t)).sort((a,b)=>a.t-b.t);
      $('workspace').hidden=false;update();$('dateStamp').textContent=utc(snap.capturedAt,{year:'numeric'})+' UTC';
      $('providerText').textContent='Pool data: '+snap.provider+'. Captured '+snap.capturedAt+'. The chart is a dated snapshot, not a streaming price feed.';
      if(bundle?.provenance){$('provLink').href=URL.createObjectURL(new Blob([JSON.stringify(bundle.provenance,null,2)],{type:'application/json'}));$('provLink').download='provenance.json'}
      $('status').textContent='';
    }catch(e){$('workspace').hidden=true;$('dateStamp').textContent='Unavailable';$('status').replaceChildren(el('span','The snapshot could not be loaded. Open the standalone demo, or serve this project over local HTTP. '));let b=el('button','Retry');b.className='quiet';b.onclick=init;$('status').append(b)}
  }
  $('window24').onclick=()=>{hours=24;update(true)};$('window48').onclick=()=>{hours=48;update(true)};$('band').onchange=e=>{band=Number(e.target.value);update(true)};
  $('scrub').oninput=e=>{index=Number(e.target.value);inspect()};$('peak').onclick=()=>{let mx=-1;view.history.forEach((r,i)=>{if(r.spreadBps>=mx){mx=r.spreadBps;index=i}});inspect()};
  $('plot').onclick=e=>{if(!positions.length)return;let rect=$('plot').getBoundingClientRect(),x=(e.clientX-rect.left)*chartWidth/rect.width;index=positions.reduce((best,v,i)=>Math.abs(v-x)<Math.abs(positions[best]-x)?i:best,0);inspect()};$('export').onclick=csv;
  document.querySelector('nav a[href="#methods"]').onclick=()=>{$('methods').open=true};if(location.hash==='#methods')$('methods').open=true;
  if(typeof ResizeObserver==='function')new ResizeObserver(()=>{if(view&&chartWidth!==Math.round($('plot').getBoundingClientRect().width))plot()}).observe($('plot'));init();
})();
