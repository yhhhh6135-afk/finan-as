/* Gestor Financeiro — lógica da app. Arranca depois de o armazenamento estar pronto. */
KV.init().then(()=>{
const $=i=>document.getElementById(i);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const p2=n=>String(n).padStart(2,'0');
const ds=d=>d.getFullYear()+'-'+p2(d.getMonth()+1)+'-'+p2(d.getDate());
const pd=s=>{const[y,m,d]=String(s).split('-').map(Number);return new Date(y,(m||1)-1,d||1)};
const ldm=(y,m)=>new Date(y,m+1,0).getDate();
const TODAY=ds(new Date());
const eur=new Intl.NumberFormat('pt-PT',{style:'currency',currency:'EUR'});
const eur0=new Intl.NumberFormat('pt-PT',{style:'currency',currency:'EUR',maximumFractionDigits:0});
const f=v=>S.priv?'•••• €':eur.format(v||0), f0=v=>S.priv?'•••• €':eur0.format(Math.round(v||0));
const mName=(y,m)=>new Date(y,m,1).toLocaleDateString('pt-PT',{month:'long'});
const dLong=s=>pd(s).toLocaleDateString('pt-PT',{weekday:'long',day:'numeric',month:'long'});
const dShort=s=>pd(s).toLocaleDateString('pt-PT',{day:'numeric',month:'short'}).replace('.','');
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const REC={unica:'Única',semanal:'Semanal',mensal:'Mensal',anual:'Anual'};
const CAT_IN=['Salário','Freelance','Dividendos','Rendas','Investimentos','Outros'];
const CAT_OUT=['Renda','Alimentação','Transporte','Saúde','Educação','Lazer','Seguros','Comunicações','Vestuário','Poupança','Outros'];
const PRIO={alta:'Alta',media:'Média',baixa:'Baixa'};

/* ---------- estado ---------- */
let PRIV=false;try{PRIV=KV.get('gf-priv')==='1'}catch{}
let NDM=3;try{const v=KV.get('gf-ndm');if(['0','1','2','3','6','12'].includes(v))NDM=+v}catch{}
const S={priv:PRIV,ndm:NDM,items:new Map(),settings:null,mode:'wait',demo:false,tab:'hoje',y:new Date().getFullYear(),m:new Date().getMonth(),per:3,mk:'in',sel:null};
let db=null,col=null,colPath='',baseP='',unsub=null;
const P={list:[{id:'main',name:'Pessoal'}],active:'main'};
const dataKey=id=>id==='main'?'gf-data':'gf-data:'+id;
const pathOf=id=>id==='main'?baseP:baseP+'/lists/'+id;
const pName=()=>(P.list.find(x=>x.id===P.active)||P.list[0]).name;
try{const c=JSON.parse(KV.get('gf-profiles')||'null');if(c&&Array.isArray(c.list)&&c.list.length)P.list=c.list;const a=KV.get('gf-active');if(a&&P.list.some(x=>x.id===a))P.active=a}catch{}

function demoData(){
  const t=new Date(),y=t.getFullYear(),m=t.getMonth();
  const d=(mo,day)=>ds(new Date(y,m+mo,day));
  const it=[
    {id:'x1',kind:'in',name:'Salário',value:1450,date:d(0,1),rec:'mensal',last:true,cat:'Salário'},
    {id:'x2',kind:'in',name:'Projeto extra',value:300,date:d(1,15),rec:'unica',last:false,cat:'Freelance'},
    {id:'x3',kind:'out',name:'Renda',value:520,date:d(0,8),rec:'mensal',last:false,cat:'Renda'},
    {id:'x4',kind:'out',name:'Supermercado',value:65,date:d(0,3),rec:'semanal',last:false,cat:'Alimentação'},
    {id:'x5',kind:'out',name:'Telemóvel e internet',value:38,date:d(0,12),rec:'mensal',last:false,cat:'Comunicações'},
    {id:'x6',kind:'out',name:'Combustível',value:45,date:d(0,20),rec:'mensal',last:false,cat:'Transporte'},
    {id:'x7',kind:'out',name:'Seguro da mota',value:180,date:d(2,5),rec:'anual',last:false,cat:'Seguros'},
    {id:'x10',kind:'in',name:'Dividendos ETF',value:35,nd:true,date:d(0,1),win:3,every:3,count:'nao',cat:'Dividendos'},
    {id:'x8',kind:'debt',name:'Portátil a prestações',total:900,inst:75,date:d(-2,22),last:false,prio:'media',payments:[{d:d(-2,22),v:75},{d:d(-1,22),v:75}]},
    {id:'x9',kind:'debt',name:'Empréstimo pessoal',total:2400,inst:120,date:d(0,26),last:false,prio:'alta',payments:[]}
  ];
  return {items:new Map(it.map(i=>[i.id,i])),settings:{saldo:640,saldoData:TODAY,pMode:'pct',pVal:10}};
}
const data=()=>S.demo?DEMO:S;
let DEMO=demoData();
const settings=()=>data().settings||{saldo:0,saldoData:TODAY,pMode:'none',pVal:0};
/* contas: cada uma tem o seu saldo inicial (base) na data do saldo; o total é a soma */
function accounts(){const st=settings();if(Array.isArray(st.accounts)&&st.accounts.length)return st.accounts;return[{id:'banco',name:'Banco',base:+st.saldo||0},{id:'mao',name:'Em mão',base:0}]}
const activeAcc=()=>accounts().filter(a=>!a.arch);
const accName=id=>(accounts().find(a=>a.id===id)||{name:'Banco'}).name;
const accOf=it=>it.acc||'banco';
const r2=v=>Math.round(v*100)/100;
const list=k=>[...data().items.values()].filter(i=>i.kind===k);

/* ---------- motor de recorrência ---------- */
const addM=(y,m,n)=>{m+=n;return[y+Math.floor(m/12),((m%12)+12)%12]};
function windows(it,from,to){ // janelas de rendimentos sem data certa
  if(it.end&&it.end<to)to=it.end;
  const s=pd(it.date),len=Math.max(1,+it.win||1),every=+it.every||0,out=[];
  for(let k=0;k<400;k++){const[y,m]=addM(s.getFullYear(),s.getMonth(),k*every),a=ds(new Date(y,m,1));if(a>to)break;
    const[ey,em]=addM(y,m,len-1),b=ds(new Date(ey,em,ldm(ey,em)));if(b>=from)out.push({a,b,key:a.slice(0,7)});if(!every)break}
  return out;
}
const winTxt=w=>{const A=pd(w.a),B=pd(w.b),o={month:'short'};return w.a.slice(0,7)===w.b.slice(0,7)?'em '+A.toLocaleDateString('pt-PT',{month:'long'}):'entre '+A.toLocaleDateString('pt-PT',o).replace('.','')+' e '+B.toLocaleDateString('pt-PT',o).replace('.','')};
// último dia do intervalo "Sem data certa": hoje + n meses (0 = até ao fim deste mês)
const ndUntil=n=>{const t=pd(TODAY),[y,m]=addM(t.getFullYear(),t.getMonth(),n);return ds(new Date(y,m,n?Math.min(t.getDate(),ldm(y,m)):ldm(y,m)))};
function pendingND(from,to){const r=[];for(const it of data().items.values())if(it.nd&&(it.kind==='in'||it.kind==='out'))for(const w of windows(it,from,to))if(!it.got?.[w.key])r.push({it,w});return r}
function occ(it,from,to){ // from/to: date strings, inclusive
  if(it.end&&it.end<to)to=it.end;if(to<from)return[];
  const out=[],s=pd(it.date),F=pd(from),T=pd(to);
  if(it.rec==='unica'||!REC[it.rec]){if(it.date>=from&&it.date<=to)out.push(it.date);return out}
  if(it.rec==='semanal'){let d=new Date(s);if(d<F){const k=Math.ceil((F-d)/864e5/7);d.setDate(d.getDate()+k*7)}for(let g=0;d<=T&&g<600;g++){out.push(ds(d));d.setDate(d.getDate()+7)}return out}
  const step=it.rec==='anual'?12:1;
  let y=s.getFullYear(),m=s.getMonth();
  if(F>s){const diff=(F.getFullYear()-y)*12+F.getMonth()-m;const k=Math.max(0,Math.floor(diff/step));m+=k*step;y+=Math.floor(m/12);m%=12}
  for(let g=0;g<400;g++){
    const dd=new Date(y,m,it.last?ldm(y,m):Math.min(s.getDate(),ldm(y,m)));
    if(dd>T)break;
    if(dd>=F&&dd>=s)out.push(ds(dd));
    m+=step;y+=Math.floor(m/12);m%=12;
  }
  return out;
}
const paid=d=>(d.payments||[]).reduce((a,p)=>a+(+p.v||0),0);
function sched(d,until='2100-01-01'){ // prestações por pagar
  const out=[];let rem=Math.max(0,(+d.total||0)-paid(d));
  const pm=new Set((d.payments||[]).map(p=>String(p.d).slice(0,7)));
  const s=pd(d.date);let y=s.getFullYear(),m=s.getMonth();
  const inst=+d.inst>0?+d.inst:rem;
  for(let g=0;rem>0.005&&g<600;g++){
    const dd=ds(new Date(y,m,d.last?ldm(y,m):Math.min(s.getDate(),ldm(y,m))));
    if(dd>until)break;
    if(!pm.has(dd.slice(0,7))){const v=Math.min(inst,rem);rem-=v;out.push({d:dd,v,late:dd<TODAY})}
    m++;if(m>11){m=0;y++}
  }
  return out;
}
function events(from,to){
  const ev=[];
  for(const it of data().items.values()){
    if(it.nd&&(it.kind==='in'||it.kind==='out')){for(const w of windows(it,'1900-01-01',to)){const g=it.got?.[w.key],pl=+it.value||0,base={k:it.kind,name:it.name,plan:pl,nd:true,wkey:w.key,cat:it.cat,ref:it.id,w};
        base.acc=accOf(it);
        if(g){if(!g.skip&&g.d>=from&&g.d<=to)ev.push({...base,d:g.d,v:+g.v||0,done:true})}
        else if(it.count==='fim'||it.count==='ini'){const d=it.count==='ini'?(w.a<TODAY&&w.b>=TODAY?TODAY:w.a):w.b;if(d>=from&&d<=to)ev.push({...base,d,v:pl,unc:true})}}}
    else if(it.kind==='in'||it.kind==='out'){for(const d of occ(it,from,to)){const r=it.real?.[d],pl=+it.value||0;ev.push({d,k:it.kind,name:it.name,v:r!=null?+r:pl,plan:pl,done:r!=null,cat:it.cat,ref:it.id,rec:it.rec,acc:accOf(it)})}}
    else if(it.kind==='debt'){
      for(const x of sched(it,to))if(x.d>=from)ev.push({d:x.d,k:'debt',name:it.name,v:x.v,cat:'Dívidas',ref:it.id,late:x.late,acc:accOf(it)});
      for(const p of it.payments||[])if(p.d>=from&&p.d<=to)ev.push({d:p.d,k:'pay',name:it.name,v:+p.v||0,cat:'Dívidas',ref:it.id,acc:accOf(it)});
    }
    else if(it.kind==='tr'){if(it.date>=from&&it.date<=to)ev.push({d:it.date,k:'tr',name:it.name||'Transferência',v:+it.value||0,from:it.from,to:it.to,ref:it.id,done:it.date<=TODAY})}
    else if(it.kind==='adj'){if(it.date>=from&&it.date<=to)ev.push({d:it.date,k:'adj',name:'Acerto de saldo',v:+it.value||0,acc:it.acc,ref:it.id,done:true,cat:'Acerto'})}
  }
  return ev.sort((a,b)=>a.d<b.d?-1:a.d>b.d?1:(a.k==='in'?-1:1));
}
// efeito de um movimento no total, ou só numa conta (acc)
const sign=(e,acc)=>{if(acc){if(e.k==='tr')return e.to===acc?e.v:e.from===acc?-e.v:0;if((e.acc||'banco')!==acc)return 0}
  if(e.k==='tr')return 0;if(e.k==='adj')return e.v;return e.k==='in'?e.v:-e.v};
// valor para mostrar: sinal, classe de cor e valor absoluto
const amt=e=>e.k==='tr'?{s:'⇄ ',c:'mut',v:e.v}:e.k==='adj'?{s:e.v>=0?'+':'−',c:e.v>=0?'in':'exp',v:Math.abs(e.v)}:{s:e.k==='in'?'+':'−',c:e.k==='in'?'in':e.k==='out'?'exp':'debt',v:e.v};
// saldo ao fim de cada dia, a partir da data do saldo indicado
function balances(to,acc){
  const st=settings(),bd=st.saldoData||TODAY,map=new Map();
  const base=acc?+(accounts().find(a=>a.id===acc)?.base||0):+st.saldo||0;
  if(to<bd)return{map,bd,base};
  const ev=events(bd,to);let bal=base,i=0;
  for(let d=new Date(pd(bd));ds(d)<=to;d.setDate(d.getDate()+1)){
    const k=ds(d);while(i<ev.length&&ev[i].d===k){bal+=sign(ev[i],acc);i++}
    map.set(k,r2(bal));
  }
  return{map,bd,base};
}
// saldo real: saldo indicado + só o que já foi confirmado (acontecidos, recebidos, pagamentos)
function realState(acc){
  const st=settings(),bd=st.saldoData||TODAY,base=acc?+(accounts().find(a=>a.id===acc)?.base||0):+st.saldo||0;
  const all=events('1900-01-01',TODAY).filter(e=>(e.k==='adj'?e.v!==0:e.v>0)&&sign(e,acc)!==0);
  const ok=e=>e.done||e.k==='pay',conf=all.filter(ok),mov=conf.filter(e=>e.d>=bd);let bal=base,inc=0,out=0;
  for(const e of mov){const x=sign(e,acc);bal=r2(bal+x);e.bal=bal;if(x>0)inc+=x;else out-=x}
  return{bd,base,bal,inc,out,mov,old:conf.filter(e=>e.d<bd),wait:all.filter(e=>!ok(e)&&e.d>=bd)};
}
const realMsg=(t,d)=>d<(settings().saldoData||TODAY)?t+'. É anterior ao saldo que indicaste, por isso o saldo real não muda':t+' · saldo real '+f(realState().bal);
function startOfDay(k,b){ // saldo antes dos movimentos do dia k
  if(k<b.bd)return null;if(k===b.bd)return b.base??(+settings().saldo||0);
  const d=pd(k);d.setDate(d.getDate()-1);return b.map.get(ds(d))??null;
}
const sgn=v=>(v>=0?'+':'−')+f0(Math.abs(v));
const arrow=v=>v>=0?'▲':'▼';
function monthStats(y,m){
  const a=ds(new Date(y,m,1)),b=ds(new Date(y,m,ldm(y,m)));
  const ev=events(a,b);let inc=0,out=0,debt=0;
  for(const e of ev){if(e.k==='in')inc+=e.v;else if(e.k==='out')out+=e.v;else if(e.k==='debt'||e.k==='pay')debt+=e.v}
  const st=settings();const poup=st.pMode==='pct'?inc*(+st.pVal||0)/100:st.pMode==='fixo'?(+st.pVal||0):0;
  const pend=pendingND(a,b),nc=pend.filter(x=>x.w.b<=b&&(x.it.count||'nao')==='nao'),sum=k=>nc.filter(x=>x.it.kind===k).reduce((t,x)=>t+(+x.it.value||0),0);
  return{a,b,ev,inc,out,debt,poup,livre:inc-out-debt-poup,pend,unc:sum('in'),uncOut:sum('out')};
}

/* ---------- render ---------- */
function goTab(v){S.tab=v;const nav=v==='sum'||v==='debt'?'plan':v;
  document.querySelectorAll('[data-tab]').forEach(b=>b.dataset.tab===nav?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current'));
  document.querySelectorAll('[data-plan]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.plan===v)));
  document.querySelectorAll('section[data-v]').forEach(s=>s.classList.toggle('on',s.dataset.v===v));render();scrollTo(0,0)}
function render(){renderNote();$('pName').textContent=pName();$('pChip').setAttribute('aria-label','Perfil: '+pName()+'. Mudar de perfil');const pb=$('privBtn');pb.setAttribute('aria-pressed',String(S.priv));pb.setAttribute('aria-label',S.priv?'Mostrar valores':'Esconder valores');({hoje:renderHoje,cal:renderCal,sum:renderSum,debt:renderDebt,mov:renderMov})[S.tab]()}
function renderNote(){
  const n=$('note');let h='';
  if(S.demo)h=`<div class="g"><span>A ver dados de exemplo. Nada disto está guardado.</span><button data-act="startEmpty">Começar com os meus dados</button></div>`;
  else{
    const st=S.settings,age=st?(pd(TODAY)-pd(st.saldoData||TODAY))/864e5:0;
    if(st&&age>7){const b=balances(TODAY),v=startOfDay(TODAY,b);S.staleVal=v;
      h+=`<div class="g"><span>O teu saldo foi indicado a ${esc(dShort(st.saldoData))}. Hoje deve ser cerca de <b class="num">${esc(f(v))}</b>. Está certo?</span><span style="display:flex;gap:16px"><button data-act="saldoOk">Sim</button><button data-act="saldoUpd">Atualizar</button></span></div>`}
    const lb=st?.lastBackup,real=[...S.items.values()].filter(x=>x.kind!=='nota').length;
    if(real>=10&&(!lb||(pd(TODAY)-pd(lb))/864e5>30))h+=`<div class="g"${h?' style="margin-top:8px"':''}><span>${lb?'A última cópia de segurança foi a '+esc(dShort(lb))+'.':'Ainda não fizeste uma cópia de segurança.'}</span><button data-act="backup">Fazer cópia</button></div>`;
    if(S.mode==='local')h+=`<div class="g"${h?' style="margin-top:8px"':''}><span>Os dados estão a ser guardados só neste dispositivo.</span></div>`;
  }
  n.innerHTML=h;n.hidden=!h;
}
function renderHoje(){
  $('hojeData').textContent=dLong(TODAY).replace(/^./,c=>c.toUpperCase());
  const to=new Date();to.setDate(to.getDate()+30);const end30=ds(to);
  const{map,bd}=balances(end30),b=map.get(TODAY);
  $('hojeVal').textContent=b==null?'–':f0(b);$('hojeVal').className='big num'+(b<0?' out':'');
  const s0=startOfDay(TODAY,{map,bd});
  $('hojeSub').innerHTML=b==null?'Define o saldo atual nas definições.':`Início do dia: <b>${esc(f0(s0))}</b>${S.priv?'':` · <b class="${b-s0<0?'out':'in'}">${arrow(b-s0)} ${esc(sgn(b-s0))}</b> hoje`}`;
  const rs=realState();$('realVal').textContent=f(rs.bal);$('realVal').className='num'+(rs.bal<0?' out':'');
  const accs=activeAcc();
  $('accRow').innerHTML=accs.map(a=>{const v=realState(a.id).bal;return`<button class="accb" data-acc="${esc(a.id)}" aria-label="${esc(a.name)}: ${esc(f(v))}. Abrir conta"><small>${esc(a.name)}</small><b class="num${v<0?' out':''}">${esc(f(v))}</b></button>`}).join('')+(accs.length>1?`<button class="accb tr" data-act="transfer" aria-label="Transferir entre contas"><small>Transferir</small><b aria-hidden="true">⇄</b></button>`:'');
  let accNeg=null;if(accs.length>1)for(const a of accs){for(const[k,v]of balances(end30,a.id).map)if(k>=TODAY&&v<0){if(!accNeg||k<accNeg.k)accNeg={k,v,a};break}}
  let lo=null;for(const[k,v]of map)if(k>TODAY&&(!lo||v<lo[1]))lo=[k,v];
  const accWarn=accNeg&&!(lo&&lo[1]<0&&lo[0]<=accNeg.k)?`<button class="crit bad" data-acc="${esc(accNeg.a.id)}" style="width:100%;text-align:left;cursor:pointer;color:inherit;font:inherit;margin-bottom:10px"><span class="mut" style="font-size:.9375rem">⚠ ${esc(accNeg.a.name)} fica negativo, mesmo com dinheiro noutras contas</span><b class="num out" style="font-size:1.25rem">${esc(f0(accNeg.v))} a ${esc(dShort(accNeg.k))}</b></button>`:'';
  $('crit').innerHTML=accWarn+(lo?`<button class="crit${lo[1]<0?' bad':''}" data-day="${lo[0]}" style="width:100%;text-align:left;cursor:pointer;color:inherit;font:inherit"><span class="mut" style="font-size:.9375rem">${lo[1]<0?'⚠ Saldo negativo nos próximos 30 dias':'Ponto mais baixo nos próximos 30 dias'}</span><b class="num ${lo[1]<0?'out':''}" style="font-size:1.25rem">${esc(f0(lo[1]))} a ${esc(dShort(lo[0]))}</b></button>`:'');
  const back=new Date();back.setDate(back.getDate()-90);
  const allW=pendingND(ds(back),ndUntil(12)).sort((p,q)=>p.w.a<q.w.a?-1:p.w.a>q.w.a?1:0),lim=ndUntil(S.ndm),wait=allW.filter(x=>x.w.a<=lim);
  $('waitBox').hidden=!allW.length;$('ndRange').value=String(S.ndm);
  $('waitList').innerHTML=wait.length?wait.map(x=>pendRow(x,x.w.a<=TODAY)).join(''):'<p class="empty">Nada à espera neste intervalo. Escolhe um maior para ver mais.</p>';
  const evT=events(TODAY,TODAY);
  $('hojeList').innerHTML=evT.length?evT.map(evMark).join(''):'<p class="empty">Nada previsto para hoje.</p>';
  const a=new Date();a.setDate(a.getDate()+1);const z=new Date();z.setDate(z.getDate()+7);
  const ev7=events(ds(a),ds(z));
  $('semList').innerHTML=ev7.length?ev7.map(evRow).join(''):'<p class="empty">Nada previsto nos próximos 7 dias.</p>';
  const ns=list('nota').sort((x,y)=>x.ts<y.ts?1:-1);
  $('nList').innerHTML=ns.map(n=>`<li><span class="mut">${esc(dShort(n.date))}</span> · ${esc(n.text)} <button class="info" style="width:36px;height:36px;margin:0;vertical-align:middle;display:inline-grid" data-note-del="${esc(n.id)}" aria-label="Apagar nota">×</button></li>`).join('');
}
function renderCal(){
  const{y,m}=S;$('mTitle').textContent=mName(y,m)+(y!==new Date().getFullYear()?' '+y:'');
  const st=monthStats(y,m),end=st.b;
  const{map,bd}=balances(end);
  const endBal=map.get(end);
  const bb={map,bd};
  $('heroLbl').textContent=end<bd?'Mês anterior à data do saldo':'Saldo previsto no fim do mês ('+dShort(end)+')';
  $('heroVal').textContent=endBal==null?'–':f0(endBal);
  $('heroVal').className='big num'+(endBal<0?' out':'');
  const isNow=TODAY>=st.a&&TODAY<=end;
  const refK=isNow?TODAY:(bd>st.a?bd:st.a), ref=isNow?map.get(TODAY):startOfDay(refK,bb);
  const refL=isNow?'Hoje':refK===st.a?'Início do mês':'A '+dShort(refK);
  $('heroDelta').innerHTML=endBal==null||ref==null?'':`${refL}: <b class="${ref<0?'out':''}">${esc(f0(ref))}</b> · <b class="${endBal-ref<0?'out':'in'}">${arrow(endBal-ref)} ${esc(sgn(endBal-ref))}</b> até ao fim do mês`;
  let neg=null;for(const[k,v]of map)if(k>=st.a&&k<=end&&k>=TODAY&&v<0){neg=[k,v];break}
  $('calWarn').innerHTML=neg?`<button class="band" data-day="${neg[0]}"><span>⚠ O saldo fica negativo a ${esc(dShort(neg[0]))}: ${esc(f0(neg[1]))}</span><span>Ver dia</span></button>`:'';
  $('kIn').textContent=f(st.inc);$('kUnc').textContent=st.unc>0?'+ '+f(st.unc)+' sem data':'';$('kOut').textContent=f(st.out);$('kUncO').textContent=st.uncOut>0?'+ '+f(st.uncOut)+' possíveis':'';$('kDebt').textContent=f(st.debt);
  const fk=document.activeElement?.dataset?.day,focusK=fk&&$('grid').contains(document.activeElement)?fk:null;
  // grelha
  const first=new Date(y,m,1),off=(first.getDay()+6)%7,start=new Date(y,m,1-off);
  const byDay={};for(const e of events(ds(start),ds(new Date(y,m,1-off+41))))(byDay[e.d]||=[]).push(e);
  let g='',cells=[];const tabK=focusK||(TODAY>=st.a&&TODAY<=end?TODAY:st.a);
  for(let i=0;i<42;i++){
    const d=new Date(start);d.setDate(start.getDate()+i);const k=ds(d),ev=byDay[k]||[],b=map.get(k);
    if(i===35&&d.getMonth()!==m)break;
    const ks=new Set(ev.map(e=>e.k==='pay'?'debt':e.k));
    const dots=['in','out','debt'].filter(x=>ks.has(x)).map(x=>`<i class="d${x[0]}"></i>`).join('');
    const lbl=`${d.getDate()}${d.getMonth()!==m?' '+mName(d.getFullYear(),d.getMonth()):''}${k===TODAY?', hoje':''}${ev.length?', '+ev.length+' movimento'+(ev.length>1?'s':''):''}${b!=null?(b<0?', saldo negativo ':', saldo ')+f0(b):''}`;
    cells.push(`<div role="gridcell"><button class="day${d.getMonth()!==m?' x':''}${k===TODAY?' today':''}${b<0?' neg':''}${S.sel===k?' sel':''}" data-day="${k}" tabindex="${k===tabK?0:-1}" aria-label="${esc(lbl)}"${k===TODAY?' aria-current="date"':''}><b aria-hidden="true">${b<0?'<span class="neg-s">−</span>':''}${d.getDate()}</b><span class="dots" aria-hidden="true">${dots}</span></button></div>`);
  }
  for(let r=0;r<cells.length;r+=7)g+=`<div role="row">${cells.slice(r,r+7).join('')}</div>`;
  $('grid').innerHTML=g;
  if(!$('grid').querySelector('[tabindex="0"]'))$('grid').querySelector('.day')?.setAttribute('tabindex','0');
  if(focusK)$('grid').querySelector(`[data-day="${focusK}"]`)?.focus();
  drawSpark(st.a,end,map);
  // lista do mês
  const ev=st.ev;
  $('monthList').innerHTML=(st.pend.length?`<h2 style="padding-top:10px">Sem data certa</h2>${st.pend.map(x=>pendRow(x,x.w.a<=TODAY)).join('')}`:'')+`<h2 style="padding-top:10px">Movimentos de ${esc(mName(y,m))}</h2>`+(ev.length?[...ev].reverse().map(evRow).join(''):`<p class="empty">Sem movimentos este mês. Toca num dia para adicionar.</p>`);
}
function evMark(e){ // linha + ações "aconteceu"
  let a='';
  if(e.nd)a=`<button class="btn" data-recv="${esc(e.ref)}" data-key="${e.wkey}">${e.done?'Corrigir':e.k==='in'?'Recebi':'Gastei'}</button>`;
  else if((e.k==='in'||e.k==='out')&&e.d<=TODAY)a=e.done?`<button class="btn" data-real="${esc(e.ref)}" data-d="${e.d}">Corrigir valor real</button>`:`<button class="btn" data-real="${esc(e.ref)}" data-d="${e.d}">Aconteceu?</button>`;
  else if(e.k==='debt')a=`<button class="btn" data-pay="${esc(e.ref)}">Registar pagamento</button>`;
  return `<div class="evw">${evRow(e)}${a?`<div class="mk">${a}</div>`:''}</div>`;
}
function pendRow(x,withBtns){
  const late=x.w.b<TODAY,isIn=x.it.kind==='in',c=x.it.count||'nao';
  const when=late?`<span class="out">${isIn?'Devia ter chegado até ':'Janela terminou a '}${esc(dShort(x.w.b))}</span>`:(isIn?'Pode chegar ':'Pode ter de sair ')+esc(winTxt(x.w));
  const inPrev=c==='nao'?' · fora da previsão':c==='ini'?' · contado no início':' · contado no fim';
  return `<div class="evw"><button class="row" data-open="${esc(x.it.id)}" aria-label="${esc(x.it.name)}, editar"><span class="chip" aria-hidden="true"><b>?</b>sem dia</span><span class="t">${esc(x.it.name)}<small>${when}${inPrev}</small></span><span class="v num ${isIn?'in':'exp'}">${isIn?'+':'−'}${esc(f(x.it.value))}</span><span class="mut" aria-hidden="true" style="font-size:1.1rem;margin-left:-4px">›</span></button>${withBtns?`<div class="mk"><button class="btn" data-recv="${esc(x.it.id)}" data-key="${x.w.key}">${isIn?'Recebi':'Gastei'}</button><button class="btn" data-skip="${esc(x.it.id)}" data-key="${x.w.key}">${isIn?'Não veio':'Não gastei'}</button></div>`:''}</div>`;
}
function evRow(e){
  const A=amt(e),cls=A.c,multi=activeAcc().length>1;
  if(e.k==='tr'||e.k==='adj'){const dt=pd(e.d),sub=e.k==='tr'?accName(e.from)+' → '+accName(e.to):accName(e.acc)+' · acerto manual';
    return `<button class="row" data-open="${esc(e.ref)}" data-d="${e.d}"><span class="chip"><b>${dt.getDate()}</b>${esc(dt.toLocaleDateString('pt-PT',{month:'short'}).replace('.',''))}</span><span class="t">${esc(e.name)}<small>${esc(sub)}</small></span><span class="v num ${cls}">${A.s}${esc(f(A.v))}</span></button>`}
  const sub=(multi&&e.acc?accName(e.acc)+' · ':'')+(e.nd?(e.done?(e.k==='in'?'Recebido':'Gasto')+' ✓ · sem data certa'+(e.v!==e.plan?' · previsto '+f(e.plan):''):'Sem data certa · contado no '+(e.d===e.w.b&&(S.items.get(e.ref)||DEMO.items.get(e.ref))?.count==='fim'?'fim':'início')+' da janela'):e.k==='debt'?(e.late?'Prestação em atraso':'Prestação'):e.k==='pay'?'Pagamento registado ✓':e.done?(e.v===0?'Não aconteceu':'Aconteceu ✓'+(e.v!==e.plan?' · previsto '+f(e.plan):'')):(e.cat||'')+(e.rec&&e.rec!=='unica'?' · '+REC[e.rec]:''));
  const dt=pd(e.d);
  return `<button class="row" data-open="${esc(e.ref)}" data-d="${e.d}"><span class="chip"><b>${dt.getDate()}</b>${esc(dt.toLocaleDateString('pt-PT',{month:'short'}).replace('.',''))}</span><span class="t">${esc(e.name)}<small>${esc(sub)}</small></span><span class="v num ${cls}">${A.s}${esc(f(A.v))}</span></button>`;
}
const css=n=>getComputedStyle(document.documentElement).getPropertyValue(n).trim();
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change',()=>render());
function drawSpark(a,b,map){
  const cB=css('--brand'),cN=css('--neg'),cI=css('--ink'),cM=css('--mut');
  const svg=$('spark'),W=svg.clientWidth||320,H=96,pts=[];
  for(let d=pd(a);ds(d)<=b;d.setDate(d.getDate()+1)){const v=map.get(ds(d));if(v!=null)pts.push([d.getDate(),v])}
  $('sparkTbl').hidden=pts.length<2;
  if(pts.length<2){svg.innerHTML=`<text x="0" y="${H/2}" fill="${cM}" font-size="13">Define o saldo atual nas definições para ver a evolução.</text>`;return}
  const n=ldm(pd(a).getFullYear(),pd(a).getMonth());
  const vs=pts.map(p=>p[1]),mn=Math.min(0,...vs),mx=Math.max(...vs,1),pad=6;
  const X=d=>(d-1)/(n-1)*(W-2*pad)+pad,Y=v=>H-pad-(v-mn)/(mx-mn||1)*(H-2*pad-22);
  const line=pts.map((p,i)=>(i?'L':'M')+X(p[0]).toFixed(1)+' '+Y(p[1]).toFixed(1)).join(' ');
  const area=line+` L${X(pts.at(-1)[0]).toFixed(1)} ${H} L${X(pts[0][0]).toFixed(1)} ${H} Z`;
  const lo=pts.reduce((a,p)=>p[1]<a[1]?p:a);
  const A=pd(a),td=pd(TODAY),nod=pts[0][0]>1?pts[0][0]:0;
  const tdX=td.getFullYear()===A.getFullYear()&&td.getMonth()===A.getMonth()?X(td.getDate()):null;
  let extra='';
  if(nod){extra+=`<line x1="${pad}" x2="${X(nod)}" y1="${H-pad}" y2="${H-pad}" stroke="${cM}" stroke-dasharray="3 4"/>`;
    if(X(nod)-pad>130)extra+=`<text x="${X(nod)-8}" y="${H-12}" text-anchor="end" fill="${cM}" font-size="13">sem dados antes de ${esc(dShort(ds(new Date(A.getFullYear(),A.getMonth(),nod))))}</text>`}
  if(tdX!=null)extra+=`<line x1="${tdX}" x2="${tdX}" y1="18" y2="${H}" stroke="${cI}" stroke-opacity=".5" stroke-width="1"/><text x="${Math.min(tdX+5,W-34)}" y="${H-4}" fill="${cI}" font-size="13">hoje</text>`;
  const tx=Math.min(Math.max(X(lo[0]),40),W-40);
  svg.setAttribute('viewBox',`0 0 ${W} ${H}`);
  svg.innerHTML=`<defs><linearGradient id="sg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${cB}" stop-opacity=".35"/><stop offset="1" stop-color="${cB}" stop-opacity="0"/></linearGradient></defs>`+
  (mn<0?`<line x1="0" x2="${W}" y1="${Y(0)}" y2="${Y(0)}" stroke="${cN}" stroke-dasharray="4 4" stroke-width="1"/>`:'')+
  extra+`<path d="${area}" fill="url(#sg)"/><path d="${line}" fill="none" stroke="${cB}" stroke-width="2.2" stroke-linejoin="round"/>`+
  `<circle cx="${X(lo[0])}" cy="${Y(lo[1])}" r="4" fill="${lo[1]<0?cN:cI}"/><text x="${tx}" y="13" text-anchor="middle" fill="${cI}" font-size="13">mín. ${esc(f0(lo[1]))} · dia ${lo[0]}</text>`;
  const fp=pts[0],lp=pts.at(-1);
  svg.setAttribute('aria-label',`Saldo previsto: começa em ${f0(fp[1])} no dia ${fp[0]}, ${lo[0]!==fp[0]?`desce até ${f0(lo[1])} no dia ${lo[0]}, `:''}termina em ${f0(lp[1])} no dia ${lp[0]}.`);
  const ch=pts.filter((p,i)=>i===0||p[1]!==pts[i-1][1]);
  $('sparkRows').innerHTML=`<div class="calc">${ch.map(p=>`<span>Dia ${p[0]}</span><span class="num ${p[1]<0?'out':''}">${esc(f(p[1]))}</span>`).join('')}</div>`;
}
function renderSum(){
  document.querySelectorAll('#perSeg button').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.per===S.per)));
  const t=new Date(),rows=[];let acc=0;
  for(let i=0;i<S.per;i++){const y=t.getFullYear()+Math.floor((t.getMonth()+i)/12),m=(t.getMonth()+i)%12;const s=monthStats(y,m);acc+=s.poup;rows.push({y,m,...s,acc})}
  const last=rows.at(-1),{map}=balances(last.b);
  rows.forEach(r=>r.end=map.get(r.b));
  const mx=Math.max(1,...rows.map(r=>Math.max(r.inc,r.out+r.debt)));
  $('sumLbl').textContent=`No fim de ${mName(last.y,last.m)} deves ter cerca de`;
  $('sumVal').textContent=last.end==null?'–':f0(last.end);
  $('sumVal').className='big num'+(last.end<0?' out':'');
  const uncT=rows.reduce((t,r)=>t+r.unc,0),uncO=rows.reduce((t,r)=>t+r.uncOut,0);
  $('sumSub').textContent=(last.acc>0?`dos quais ${f0(last.acc)} reservados para poupança`:'Sem poupança automática definida')+(uncT>0||uncO>0?`. Não inclui ${[uncT>0&&`até ${f0(uncT)} de rendimentos`,uncO>0&&`até ${f0(uncO)} de despesas possíveis`].filter(Boolean).join(' nem ')} sem data certa.`:'');
  let neg=null;for(const[k,v]of map)if(k>=TODAY&&v<0){neg=[k,v];break}
  $('sumAlert').innerHTML=neg?`<div class="alert bad">O saldo fica negativo a ${esc(dLong(neg[0]))} (${esc(f0(neg[1]))}). Vê o calendário desse mês.</div>`:`<div class="alert ok">O saldo mantém-se positivo durante todo o período.</div>`;
  $('months').innerHTML=rows.map(r=>`<div class="mo"><header><b>${esc(mName(r.y,r.m))} ${r.y}</b><span class="num ${r.end<0?'out':''}">${r.end==null?'':esc(f0(r.end))}</span></header>
    <div class="bar" role="img" aria-label="Entradas ${esc(f(r.inc))}"><i style="width:${r.inc/mx*100}%;background:var(--pos)"></i></div>
    <div class="bar" role="img" aria-label="Saídas ${esc(f(r.out+r.debt))}, das quais prestações ${esc(f(r.debt))}"><i style="width:${(r.out+r.debt)/mx*100}%;background:linear-gradient(90deg,var(--mut) ${r.out/(r.out+r.debt||1)*100}%,var(--warn) 0)"></i></div>
    <p class="say">${esc(sentence(r))}</p>
    <div class="n"><div>Entradas<b class="in">${esc(f(r.inc))}</b></div><div>Despesas<b class="exp">${esc(f(r.out))}</b></div><div>Prestações<b class="debt">${esc(f(r.debt))}</b></div><div>Livre<b class="${r.livre<0?'out':''}">${esc(f(r.livre))}</b></div></div></div>`).join('');
  const cm=rows[0],cats={};for(const e of cm.ev)if(e.k==='out'||e.k==='debt'||e.k==='pay')cats[e.cat||'Outros']=(cats[e.cat||'Outros']||0)+e.v;
  const cs=Object.entries(cats).sort((a,b)=>b[1]-a[1]).slice(0,6),cmx=cs[0]?.[1]||1;
  $('cats').innerHTML=cs.length?cs.map(([c,v])=>`<div class="cat"><span>${esc(c)}</span><div class="bar" aria-hidden="true"><i style="width:${v/cmx*100}%;background:${c==='Dívidas'?'var(--warn)':'var(--mut)'}"></i></div><span class="num">${esc(f(v))}</span></div>`).join(''):`<p class="empty">Sem despesas este mês.</p>`;
  const pv={};for(const e of cm.ev)if(e.done&&(e.k==='in'||e.k==='out')){const c=(e.k==='in'?'↑ ':'')+(e.cat||'Outros');const o=pv[c]||={p:0,r:0,k:e.k};o.p+=e.plan;o.r+=e.v}
  const pe=Object.entries(pv);
  $('pvr').innerHTML=pe.length?pe.map(([c,o])=>{const d=o.r-o.p,bad=o.k==='out'?d>0:d<0;return`<div class="cat"><span>${esc(c)}</span><span class="num">${esc(f(o.r))}</span><span class="mut" style="order:3;flex:1 0 100%;font-size:.875rem">previsto ${esc(f(o.p))} · ${Math.abs(d)<.005?'igual ao previsto':`<b class="${bad?'out':'in'}">${d>0?'+':'−'}${esc(f(Math.abs(d)))} ${d>0?'acima':'abaixo'}</b>`}</span></div>`}).join(''):'<p class="empty">Ainda não marcaste movimentos como acontecidos. Usa “Aconteceu?” no ecrã Hoje ou num dia do calendário.</p>';
  const to=new Date();to.setDate(to.getDate()+30);
  const up=events(TODAY,ds(to)).filter(e=>e.k==='out'||e.k==='debt');
  $('upcoming').innerHTML=up.length?up.map(evRow).join(''):`<p class="empty">Nada a pagar nos próximos 30 dias.</p>`;
}
function sentence(r){
  const out=r.out+r.debt;let t=`Entram ${f0(r.inc)}, saem ${f0(out)}`;
  if(r.poup>0)t+=`, poupas ${f0(r.poup)}`;
  return t+(r.livre>=0?` e sobram ${f0(r.livre)}.`:` e faltam ${f0(-r.livre)}.`)+(r.unc>0?` Talvez entrem mais ${f0(r.unc)} sem data certa.`:'')+(r.uncOut>0?` Talvez saiam mais ${f0(r.uncOut)} em despesas possíveis.`:'');
}
function infoSheet(y,m){
  const st=monthStats(y,m),b=balances(st.b),bd=b.bd,res=st.inc-st.out-st.debt;
  const s0=startOfDay(bd>st.a?bd:st.a,b),e=b.map.get(st.b);
  const row=(l,v,c='')=>`<span>${esc(l)}</span><span class="num ${c}">${esc(v)}</span>`;
  openSheet('Como é calculado',`<p class="mut" style="text-transform:none">${esc(mName(y,m).replace(/^./,c=>c.toUpperCase()))} de ${y}, com os teus números</p>
  <div class="calc">${row('Entradas','+'+f(st.inc),'in')}${row('Despesas','−'+f(st.out),'out')}${row('Prestações','−'+f(st.debt),'debt')}
  <span class="tot">Resultado do mês</span><span class="tot num">${esc(f(res))}</span>
  ${row('Poupança','−'+f(st.poup))}<span class="tot">Livre</span><span class="tot num ${st.livre<0?'out':''}">${esc(f(st.livre))}</span></div>
  ${e==null||s0==null?'':`<div class="calc">${row(bd>st.a?'Saldo a '+dShort(bd)+' (início do dia)':'Saldo no início do mês',f(s0))}${row('Movimentos'+(bd>st.a?' a partir de '+dShort(bd):''),(e-s0>=0?'+':'−')+f(Math.abs(e-s0)))}<span class="tot">Saldo no fim do mês</span><span class="tot num ${e<0?'out':''}">${esc(f(e))}</span></div>`}
  <h3 style="font-size:1rem;margin-top:8px">O que quer dizer cada termo</h3>
  <div class="gl mut">
  <p><b>Entradas</b>: rendimentos do mês (salário, extras).</p>
  <p><b>Despesas</b>: gastos do mês, sem contar dívidas.</p>
  <p><b>Prestações</b>: pagamentos de dívidas previstos ou já registados no mês.</p>
  <p><b>Saídas</b>: despesas mais prestações.</p>
  <p><b>Poupança</b>: o que reservas por mês, conforme as definições. Não sai da conta; fica de parte.</p>
  <p><b>Livre</b>: o que sobra depois de saídas e poupança.</p>
  <p><b>Saldo</b>: dinheiro previsto na conta, a partir do saldo que indicaste a ${esc(dShort(bd))}. Inclui a poupança.</p></div>`);
}
function renderDebt(){
  const ds_=list('debt');let tot=0,pd_=0;
  for(const d of ds_){tot+=+d.total||0;pd_+=Math.min(paid(d),+d.total||0)}
  $('dRem').textContent=f0(tot-pd_);
  $('dBar').style.width=(tot?pd_/tot*100:0)+'%';
  $('dSub').textContent=ds_.length?`${f0(pd_)} pagos de ${f0(tot)} · ${ds_.filter(d=>paid(d)<+d.total).length} dívida(s) ativa(s)`:'';
  const ord={alta:0,media:1,baixa:2};
  $('debts').innerHTML=ds_.length?ds_.sort((a,b)=>(paid(a)>=a.total)-(paid(b)>=b.total)||ord[a.prio]-ord[b.prio]).map(d=>{
    const p=paid(d),pc=d.total?Math.min(100,p/d.total*100):0,s=sched(d),fin=p>=d.total-.005;
    const nx=s[0],late=s.filter(x=>x.late).length;
    return `<article class="g dc${fin?' done':''}"><header><h2>${esc(d.name)}</h2><span class="pr ${esc(d.prio)}">${esc(PRIO[d.prio]||'')}</span></header>
    <div class="bar" role="progressbar" aria-valuenow="${Math.round(pc)}" aria-valuemin="0" aria-valuemax="100" aria-label="Pago"><i style="width:${pc}%;background:var(--warn)"></i></div>
    <p class="num">${esc(f(p))} <span class="mut">de ${esc(f(d.total))} · ${Math.round(pc)}%</span></p>
    <p class="meta">${fin?'Concluída ✓':`Prestação ${esc(f(d.inst||d.total))}/mês · próxima a ${esc(dShort(nx.d))}${late?` · <span class="out">${late} em atraso</span>`:''} · fim previsto em ${esc(pd(s.at(-1).d).toLocaleDateString('pt-PT',{month:'long',year:'numeric'}))}`}</p>
    <div class="acts">${fin?'':`<button class="btn pri" data-pay="${esc(d.id)}">Registar pagamento</button>`}<button class="btn" data-open="${esc(d.id)}">Editar</button></div></article>`}).join(''):`<div class="g" style="padding:18px"><p class="empty">Ainda não tens dívidas registadas.</p><button class="btn pri wide" data-act="addDebt">Adicionar dívida</button></div>`;
}
function renderMov(){
  document.querySelectorAll('#movSeg button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mk===S.mk)));
  const its=list(S.mk).sort((a,b)=>b.value-a.value);
  const st=monthStats(new Date().getFullYear(),new Date().getMonth());
  $('movLbl').textContent=S.mk==='in'?'Rendimentos este mês':'Despesas este mês (sem prestações)';
  $('movTot').textContent=f0(S.mk==='in'?st.inc:st.out);$('movTot').className='big num '+(S.mk==='in'?'in':'exp');
  $('movList').innerHTML=its.length?its.map(i=>`<button class="row" data-open="${esc(i.id)}"><span class="t">${esc(i.name)}<small>${i.nd?`Sem data certa · janela de ${+i.win||1} ${(+i.win||1)>1?'meses':'mês'}${+i.every?' · repete a cada '+i.every+' '+(+i.every>1?'meses':'mês'):''} · ${esc(i.cat||'')}`:`${esc(REC[i.rec]||'')} · ${esc(i.cat||'')} · desde ${esc(dShort(i.date))}${i.end?' · até '+esc(dShort(i.end)):''}`}</small></span><span class="v num ${S.mk==='out'?'exp':'in'}">${esc(f(i.value))}</span></button>`).join(''):`<p class="empty">Nada registado ainda.</p><button class="btn pri wide" data-act="addItem" style="margin-bottom:14px">Adicionar ${S.mk==='in'?'rendimento':'despesa'}</button>`;
}

/* ---------- folhas (sheets) ---------- */
let lastFocus=null;
const BG=()=>document.querySelectorAll('header.top,#note,main,nav.tabs,#fab');
function openSheet(title,body,after,o={}){ // o.form: id do formulário (mostra Voltar no topo e o botão principal grande em baixo); o.focus: id do campo a focar (abre o teclado)
  if($('ov').hidden)lastFocus=document.activeElement;document.documentElement.classList.add('lock');$('sheet').style.transform='';fitOv();BG().forEach(e=>e.inert=true);
  const head=o.form?`<div class="sh nav"><h2 id="shT">${esc(title)}</h2><button type="button" class="nb" data-act="close">Voltar</button></div>`
    :`<div class="sh"><h2 id="shT">${esc(title)}</h2><button class="ib" data-act="close" aria-label="Fechar"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>`;
  const grab='<div class="sgrab" aria-hidden="true"></div>';
  $('sheet').innerHTML=head+body+(o.form?`<div class="sf"><button type="submit" class="btn pri wide" form="${o.form}">${esc(o.save||'Guardar')}</button>${grab}</div>`:grab);
  $('ov').hidden=false;$('sheet').scrollTop=0;after&&after();
  $('sheet').querySelectorAll('.amtw input').forEach(i=>{const fit=()=>{i.style.width=Math.max(4,(i.value||i.placeholder).length+.6)+'ch'};fit();i.addEventListener('input',fit);i.form?.addEventListener('click',()=>setTimeout(fit))});
  const fe=o.focus&&$(o.focus);(fe||$('sheet')).focus?.({preventScroll:true});
}

function closeSheet(){$('ov').hidden=true;document.documentElement.classList.remove('lock');$('sheet').innerHTML='';BG().forEach(e=>e.inert=false);const lf=lastFocus;if(lf&&!lf.isConnected&&lf.dataset?.day){document.querySelector(`[data-day="${lf.dataset.day}"]`)?.focus()}else lf?.focus?.()}
const opts=(arr,v)=>arr.map(o=>{const[k,l]=Array.isArray(o)?o:[o,o];return`<option value="${esc(k)}"${k===v?' selected':''}>${esc(l)}</option>`}).join('');

/* ---------- contas ---------- */
function accPick(id,cur,label='Conta'){const l=activeAcc();if(!l.some(a=>a.id===cur))cur=l[0]?.id||'banco';
  if(l.length<2)return`<input type="hidden" id="${id}" value="${esc(cur)}">`;
  return`<div><p class="gt">${esc(label)}</p><div class="seg" role="radiogroup" aria-label="${esc(label)}" id="${id}" data-v="${esc(cur)}">${l.map(a=>`<button type="button" role="radio" data-ap="${esc(a.id)}" aria-checked="${a.id===cur}" aria-pressed="${a.id===cur}">${esc(a.name)}</button>`).join('')}</div></div>`}
const pickVal=id=>{const e=$(id);return e?(e.dataset.v??e.value):'banco'};
document.addEventListener('click',e=>{const b=e.target.closest('[data-ap]');if(!b)return;const g=b.parentElement;g.dataset.v=b.dataset.ap;g.querySelectorAll('[data-ap]').forEach(x=>{x.setAttribute('aria-pressed',String(x===b));x.setAttribute('aria-checked',String(x===b))})},true);
function saveAccounts(list,extra={}){const st={...settings(),...(S.settings||{})};saveSettings({...st,...extra,accounts:list,saldo:r2(list.reduce((t,a)=>t+(+a.base||0),0))})}
function rebaseToday(){ // passa a data do saldo para hoje, com o saldo de cada conta no início de hoje
  const list=accounts().map(a=>{const b=balances(TODAY,a.id);return{...a,base:startOfDay(TODAY,b)??a.base}});saveAccounts(list,{saldoData:TODAY})}
function accSheet(id){
  const a=accounts().find(x=>x.id===id);if(!a)return;const h=realState(id),to=new Date();to.setDate(to.getDate()+30);
  const bm=balances(ds(to),id).map;let lo=null;for(const[k,v]of bm)if(k>=TODAY&&(!lo||v<lo[1]))lo=[k,v];
  const rows=[...h.mov].reverse().slice(0,40).map(e=>{const x=sign(e,id),dt=pd(e.d);return`<button class="row" data-open="${esc(e.ref)}"><span class="chip"><b>${dt.getDate()}</b>${esc(dt.toLocaleDateString('pt-PT',{month:'short'}).replace('.',''))}</span><span class="t">${esc(e.name)}<small>${esc(e.k==='tr'?accName(e.from)+' → '+accName(e.to):e.cat||'')}</small></span><span class="v num ${x>=0?'in':'exp'}">${x>=0?'+':'−'}${esc(f(Math.abs(x)))}<small>saldo ${esc(f(e.bal))}</small></span></button>`}).join('');
  openSheet(a.name,`<p class="mut">Saldo real agora</p><p class="big num${h.bal<0?' out':''}">${esc(f(h.bal))}</p>
    ${lo?`<p class="mut" style="font-size:.9375rem;margin-top:4px">Ponto mais baixo nos próximos 30 dias: <b class="num ${lo[1]<0?'out':''}">${esc(f(lo[1]))}</b> a ${esc(dShort(lo[0]))}</p>`:''}
    <div class="two" style="margin:14px 0"><button class="btn pri" data-adj="${esc(id)}">Acertar saldo</button><button class="btn" data-trfrom="${esc(id)}">Transferir</button></div>
    <h3 style="font-size:1rem">Movimentos confirmados</h3><div class="list" style="padding:0">${rows||'<p class="empty">Ainda sem movimentos confirmados nesta conta.</p>'}</div>
    <button class="btn wide" data-act="accounts" style="margin-top:12px">Gerir contas</button>`);
}
function adjForm(id){
  const a=accounts().find(x=>x.id===id);if(!a)return;const cur=realState(id).bal;
  openSheet('Acertar '+a.name,`<p class="mut" style="margin-bottom:10px">A app acha que tens <b class="num">${esc(f(cur))}</b>. Escreve quanto tens mesmo agora; a diferença fica registada como acerto.</p><form id="fAdj" novalidate>
    <label>Tenho agora (€)<input id="aVal" inputmode="decimal" value="${esc(String(cur).replace('.',','))}"></label><p class="mut num" id="aDiff" style="font-size:.9375rem"></p>
    <p class="err" id="aErr" role="alert"></p><button class="btn pri wide">Acertar</button></form>`,()=>{
    const upd=()=>{const v=num($('aVal').value),d=r2(v-cur);$('aDiff').textContent=isFinite(d)&&d?`Diferença: ${d>0?'+':'−'}${f(Math.abs(d))}`:''};$('aVal').addEventListener('input',upd);
    $('fAdj').onsubmit=e=>{e.preventDefault();const v=num($('aVal').value);if(!check('aErr',[['aVal',isFinite(v)]])){$('aErr').textContent='Indica um valor.';return}
      const d=r2(v-cur);if(!d){closeSheet();toast('O saldo já estava certo');return}
      const it={id:uid(),kind:'adj',acc:id,value:d,date:TODAY};save(it);closeSheet();toast(`${a.name} acertado: ${d>0?'+':'−'}${f(Math.abs(d))}`,()=>remove(it.id))};
  });
}
function adjEdit(it){
  openSheet('Acerto de saldo',`<p class="mut" style="margin-bottom:10px">${esc(accName(it.acc))} · ${esc(dLong(it.date))}</p><form id="fAdjE" novalidate>
    <div class="two"><label>Diferença (€, negativo se faltava)<input id="aeVal" inputmode="decimal" value="${esc(String(it.value).replace('.',','))}"></label><label>Data<input id="aeDate" type="date" value="${esc(it.date)}"></label></div>
    <p class="err" id="aeErr" role="alert"></p><button class="btn pri wide">Guardar</button><button type="button" class="btn danger wide" id="aeDel">Eliminar acerto</button></form>`,()=>{
    $('fAdjE').onsubmit=e=>{e.preventDefault();const v=num($('aeVal').value);if(!check('aeErr',[['aeVal',isFinite(v)&&v!==0],['aeDate',!!$('aeDate').value]])){$('aeErr').textContent='Indica uma diferença diferente de zero e uma data.';return}
      save({...it,value:r2(v),date:$('aeDate').value});closeSheet();toast('Acerto guardado')};
    $('aeDel').onclick=()=>delWithUndo(it,'Acerto eliminado');
  });
}
function trForm(it,pre={}){
  const l=activeAcc(),isNew=!it;if(l.length<2&&isNew){toast('Cria primeiro outra conta em Definições → Contas.');return}
  it=it||{kind:'tr',from:pre.from||'banco',to:pre.to||(pre.from==='mao'?'banco':'mao'),value:'',date:TODAY,name:''};
  const o=l.map(a=>[a.id,a.name]);
  openSheet(isNew?'Transferir':'Editar transferência',`<form id="fTr" novalidate>
    <div class="two"><label>De<select id="tFrom">${opts(o,it.from)}</select></label><label>Para<select id="tTo">${opts(o,it.to)}</select></label></div>
    <div class="vn"><label>Valor (€)<input id="tVal" inputmode="decimal" value="${esc(it.value)}" autocomplete="off"></label><label>Data<input id="tDate" type="date" value="${esc(it.date)}"></label></div>
    <label>Descrição (opcional)<input id="tName" value="${esc(it.name)}" placeholder="Levantamento" autocomplete="off"></label>
    <p class="mut" style="font-size:.875rem">O total não muda: o dinheiro só passa de uma conta para a outra.</p>
    <p class="err" id="tErr" role="alert"></p><button class="btn pri wide">${isNew?'Transferir':'Guardar'}</button>
    ${isNew?'':'<button type="button" class="btn danger wide" id="tDel">Eliminar transferência</button>'}</form>`,()=>{
    const auto=()=>{const f_=$('tFrom').value,t_=$('tTo').value;$('tName').placeholder=t_==='mao'?'Levantamento':f_==='mao'?'Depósito':'Transferência'};
    $('tFrom').onchange=$('tTo').onchange=auto;auto();
    $('fTr').onsubmit=e=>{e.preventDefault();const v=num($('tVal').value),a_=$('tFrom').value,b_=$('tTo').value;
      if(!check('tErr',[['tVal',v>0],['tTo',a_!==b_],['tDate',!!$('tDate').value]])){$('tErr').textContent=a_===b_?'Escolhe contas diferentes.':'Indica um valor maior que zero e uma data.';return}
      const o2={...it,id:it.id||uid(),kind:'tr',from:a_,to:b_,value:v,date:$('tDate').value,name:$('tName').value.trim()||$('tName').placeholder};
      save(o2);closeSheet();toast(`${o2.name}: ${f(v)} de ${accName(a_)} para ${accName(b_)}`,isNew?()=>remove(o2.id):()=>save(it))};
    const d=$('tDel');if(d)d.onclick=()=>delWithUndo(it,'Transferência eliminada');
  });
}
function accountsSheet(){
  const l=accounts();
  openSheet('Contas',`<p class="mut" style="font-size:.9375rem;margin-bottom:12px">O total do saldo é a soma das contas ativas e arquivadas.</p>
    <div class="plist">${l.map(a=>`<div class="prow"><button class="btn" data-acc="${esc(a.id)}">${esc(a.name)}${a.arch?' · arquivada':''} <span class="mut num" style="margin-left:auto">${esc(f(realState(a.id).bal))}</span></button><button class="ib" data-accedit="${esc(a.id)}" aria-label="Renomear ou arquivar ${esc(a.name)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 20h4L19 9l-4-4L4 16v4z"/></svg></button></div>`).join('')}</div>
    <form id="fAcc" novalidate><div class="vn"><label>Nova conta<input id="nAcc" maxlength="24" placeholder="Ex.: Revolut, MB Way" autocomplete="off"></label><label>Tem agora (€)<input id="nAccV" inputmode="decimal" placeholder="0"></label></div>
    <p class="err" id="nAccErr" role="alert"></p><button class="btn pri wide">Criar conta</button></form>`,()=>{
    $('fAcc').onsubmit=e=>{e.preventDefault();const n=$('nAcc').value.trim(),v=num($('nAccV').value||'0');
      if(!check('nAccErr',[['nAcc',!!n&&!l.some(a=>a.name.toLowerCase()===n.toLowerCase())],['nAccV',isFinite(v)]])){$('nAccErr').textContent=n?'Já existe uma conta com esse nome, ou o valor não é válido.':'Escreve um nome.';return}
      const id='a'+uid();rebaseToday();const cur=accounts();saveAccounts([...cur,{id,name:n,base:v||0}]);toast('Conta criada: '+n);accountsSheet()};
    $('sheet').querySelectorAll('[data-accedit]').forEach(b=>b.onclick=()=>accEdit(b.dataset.accedit));
  });
}
function accEdit(id){
  const a=accounts().find(x=>x.id===id);if(!a)return;const bal=realState(id).bal;
  openSheet('Editar conta',`<form id="fAE" novalidate><label>Nome<input id="aeName" maxlength="24" value="${esc(a.name)}"></label><p class="err" id="aeNErr" role="alert"></p>
    <button class="btn pri wide">Guardar</button>
    ${activeAcc().length>1||a.arch?`<button type="button" class="btn wide" id="aeArch">${a.arch?'Reativar conta':'Arquivar conta'}</button>`:''}
    ${a.arch||Math.abs(bal)<.005?'':'<p class="mut" style="font-size:.875rem">Para arquivar sem estragar o total, primeiro transfere ou acerta o saldo para 0 €.</p>'}
    <button type="button" class="btn wide" id="aeBack">Voltar</button></form>`,()=>{
    $('fAE').onsubmit=e=>{e.preventDefault();const n=$('aeName').value.trim();if(!check('aeNErr',[['aeName',!!n]])){$('aeNErr').textContent='Escreve um nome.';return}
      saveAccounts(accounts().map(x=>x.id===id?{...x,name:n}:x));toast('Conta renomeada');accountsSheet()};
    const ar=$('aeArch');if(ar)ar.onclick=()=>{saveAccounts(accounts().map(x=>x.id===id?{...x,arch:!x.arch}:x));toast(a.arch?'Conta reativada':'Conta arquivada');accountsSheet()};
    $('aeBack').onclick=accountsSheet;
  });
}
const vs=x=>x===''||x==null?'':String(x).replace('.',',');
function itemForm(it,kind,date,quick){
  const isNew=!it;it=it||{kind:kind||'out',name:'',value:'',date:date||TODAY,rec:'unica',last:false,cat:'Outros'};
  const cats=k=>k==='in'?CAT_IN:CAT_OUT;
  openSheet(isNew?'Novo movimento':'Editar movimento',`<form id="fItem" novalidate>
    ${isNew?`<label class="photo"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg><span>Ler de uma foto<small>Talão, fatura ou print do banco</small></span><input type="file" accept="image/*" id="iPhoto"></label>`:''}
    <div class="seg" role="group" aria-label="Tipo"><button type="button" data-k="out" aria-pressed="${it.kind==='out'}">Despesa</button><button type="button" data-k="in" aria-pressed="${it.kind==='in'}">Rendimento</button></div>
    <div class="amt ${it.kind}" id="iValAmt"><label for="iVal">Valor</label><div class="amtw"><input id="iVal" inputmode="decimal" enterkeyhint="next" placeholder="0,00" value="${esc(vs(it.value))}" autocomplete="off"><span aria-hidden="true">€</span></div></div>
    <div class="grp">
      <label class="fr"><span>Nome</span><input id="iName" enterkeyhint="done" autocapitalize="sentences" placeholder="Ex.: Supermercado" value="${esc(it.name)}" autocomplete="off" list="iNames"></label>
      <label class="fr"><span>Categoria</span><select id="iCat">${opts(cats(it.kind),it.cat)}</select></label>
    </div>
    ${accPick('iAcc',it.acc||(isNew?(it.kind==='in'?'banco':(KV.get('gf-lastacc')||'banco')):'banco'))}
    <datalist id="iNames">${[...new Set([...S.items.values()].filter(x=>x.kind==='in'||x.kind==='out').map(x=>x.name))].map(n=>`<option value="${esc(n)}">`).join('')}</datalist>
    <p class="gt">Quando</p>
    <div class="grp">
      <label class="fr"><span class="lbl" id="ndLbl"></span><input type="checkbox" class="tg" id="iNd"${it.nd?' checked':''}></label>
      <label class="fr" data-d><span>Data</span><input id="iDate" type="date" value="${esc(it.nd?TODAY:it.date)}"></label>
      <label class="fr" data-d><span>Repete</span><select id="iRec">${opts(Object.entries(REC),it.rec)}</select></label>
      <label class="fr" data-d id="rowLast"><span class="lbl">No último dia do mês</span><input type="checkbox" class="tg" id="iLast"${it.last?' checked':''}></label>
      <label class="fr" data-n><span id="fromLbl">A partir de</span><input id="iFrom" type="month" value="${esc(String(it.date).slice(0,7))}"></label>
      <label class="fr" data-n><span>Janela</span><select id="iWin">${opts([['1','1 mês'],['2','2 meses'],['3','3 meses'],['6','6 meses'],['12','12 meses']],String(it.win||3))}</select></label>
      <label class="fr" data-n><span>Repete</span><select id="iEvery">${opts([['0','Não'],['1','Todos os meses'],['3','A cada 3 meses'],['6','A cada 6 meses'],['12','Todos os anos']],String(it.every??3))}</select></label>
      <label class="fr" data-n><span>No saldo previsto</span><select id="iCount"></select></label>
      <label class="fr" id="rowEndM"><span>Termina</span><select id="iEndM">${opts([['','Nunca'],['d','Numa data']],it.end?'d':'')}</select></label>
      <label class="fr" id="rowEnd"><span>Termina a</span><input id="iEnd" type="date" value="${esc(it.end||'')}"></label>
    </div>
    <p class="hint" id="ndEx"></p>
    <p class="err" id="iErr" role="alert"></p>
    ${isNew?'':`<div class="grp"><button type="button" class="fr dz" id="iDel">Eliminar movimento</button></div>`}</form>`,()=>{
    let k=it.kind;const fm=$('fItem');
    let cnt=it.count||(it.nd?'nao':null),ndSet=!!it.nd;
    const rep=()=>$('iNd').checked?+$('iEvery').value>0:$('iRec').value!=='unica';
    const sync=()=>{const nd=$('iNd').checked,isIn=k==='in',rec=$('iRec').value;
      fm.querySelectorAll('[data-d]').forEach(r=>r.hidden=nd);fm.querySelectorAll('[data-n]').forEach(r=>r.hidden=!nd);
      $('rowLast').hidden=nd||!(rec==='mensal'||rec==='anual');
      $('rowEndM').hidden=!rep();$('rowEnd').hidden=!rep()||!$('iEndM').value;
      $('ndLbl').textContent=isIn?'Sem data certa (ex.: dividendos)':'Posso ter de gastar (sem data certa)';
      $('fromLbl').textContent=isIn?'Pode chegar a partir de':'Pode acontecer a partir de';
      const o=isIn?[['nao','Só ao receber'],['ini','No início da janela'],['fim','No fim da janela']]:[['ini','No início da janela'],['fim','No fim da janela'],['nao','Só quando gastar']];
      const cur=cnt&&o.some(x=>x[0]===cnt)?cnt:isIn?'fim':'ini';$('iCount').innerHTML=opts(o,cur);
      $('ndEx').hidden=!nd;$('ndEx').textContent=isIn?'Exemplo: dividendo trimestral que chega algures em cada trimestre: a partir de janeiro, janela de 3 meses, repete a cada 3 meses.':'Exemplo: reparação que pode surgir até março: a partir de janeiro, janela de 3 meses, não repete. “No início da janela” é o mais prudente.';
      $('iValAmt').className='amt '+k};
    $('iCount').addEventListener('change',()=>cnt=$('iCount').value);
    ['iRec','iEvery','iEndM'].forEach(i=>$(i).addEventListener('change',sync));
    const divCat=()=>{if($('iNd').checked&&k==='in'&&['Salário','Outros'].includes($('iCat').value))$('iCat').value='Dividendos'};
    // ao ligar "sem data certa" pela 1.ª vez: mês seguinte (ou o mês da data, se for mais à frente), janela de 1 mês, não repete
    $('iNd').onchange=()=>{if($('iNd').checked&&!ndSet){ndSet=true;cnt=null;const t=pd(TODAY),nx=ds(new Date(t.getFullYear(),t.getMonth()+1,1)).slice(0,7),cur=($('iDate').value||'').slice(0,7);
      $('iFrom').value=cur>nx?cur:nx;$('iWin').value='1';$('iEvery').value='0'}sync();divCat()};
    fm.querySelectorAll('[data-k]').forEach(b=>b.onclick=()=>{k=b.dataset.k;fm.querySelectorAll('[data-k]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));$('iCat').innerHTML=opts(cats(k),'');cnt=null;sync();divCat()});
    sync();
    $('iVal').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();$('iName').focus()}});
    $('iName').addEventListener('change',()=>{const n=$('iName').value.trim().toLowerCase(),m=[...S.items.values()].find(x=>(x.kind==='in'||x.kind==='out')&&x.name.toLowerCase()===n);
      if(m){if(m.kind!==k)fm.querySelector(`[data-k=${m.kind}]`).click();$('iCat').value=m.cat;if(!$('iVal').value)$('iVal').value=vs(m.value)}});
    fm.onsubmit=e=>{e.preventDefault();
      const v=num($('iVal').value),n=$('iName').value.trim();
      const nd=$('iNd').checked,fromOk=/^\d{4}-\d{2}$/.test($('iFrom').value);
      const start=nd?$('iFrom').value+'-01':$('iDate').value,wantEnd=rep()&&$('iEndM').value==='d',end=wantEnd?$('iEnd').value:'';
      const endOk=!wantEnd||(!!end&&end>=start);
      if(!check('iErr',[['iVal',v>0],['iName',!!n],nd?['iFrom',fromOk]:['iDate',!!$('iDate').value],['iEnd',endOk]])){$('iErr').textContent='Falta: '+[!(v>0)&&'valor maior que zero',!n&&'nome',nd?!fromOk&&'mês a partir do qual pode acontecer':!$('iDate').value&&'data',!endOk&&'data de fim (igual ou depois do início)'].filter(Boolean).join(', ')+'.';return}
      const acc=pickVal('iAcc');if(k==='out')KV.set('gf-lastacc',acc);
      const base={...it,id:it.id||uid(),kind:k,name:n,value:v,cat:$('iCat').value,acc,end:end||null};
      save(nd?{...base,nd:true,date:start,win:+$('iWin').value,every:+$('iEvery').value,count:$('iCount').value,rec:'unica',last:false}
             :{...base,nd:false,date:start,rec:$('iRec').value,last:$('rowLast').hidden?false:$('iLast').checked});closeSheet();toast(isNew?'Adicionado':'Guardado')};
    const ph=$('iPhoto');if(ph)ph.onchange=()=>{const fl=ph.files?.[0];if(fl)photoFlow(fl)};
    const del=$('iDel');if(del)del.onclick=()=>delWithUndo(it,'Eliminado');
  },{form:'fItem',save:isNew?'Adicionar':'Guardar',focus:quick?'iVal':null});
}

function debtForm(d){
  const isNew=!d;d=d||{kind:'debt',name:'',total:'',inst:'',date:TODAY,last:false,prio:'media',payments:[]};
  const np=(d.payments||[]).length;
  openSheet(isNew?'Nova dívida':'Editar dívida',`<form id="fDebt" novalidate>
    <div class="amt debt" id="dTotAmt"><label for="dTot">Valor total da dívida</label><div class="amtw"><input id="dTot" inputmode="decimal" enterkeyhint="next" placeholder="0,00" value="${esc(vs(d.total))}" autocomplete="off"><span aria-hidden="true">€</span></div></div>
    <div class="grp">
      <label class="fr"><span>Nome</span><input id="dName" placeholder="Ex.: Carro" value="${esc(d.name)}" autocomplete="off" autocapitalize="sentences"></label>
      <label class="fr"><span>Prestação mensal</span><input id="dInst" inputmode="decimal" placeholder="0,00 €" value="${esc(vs(d.inst))}"></label>
      <label class="fr"><span>Prioridade</span><select id="dPrio">${opts(Object.entries(PRIO),d.prio)}</select></label>
    </div>
    <p class="gt">Pagamentos</p>
    <div class="grp">
      <label class="fr"><span>1.ª prestação</span><input id="dDate" type="date" value="${esc(d.date)}"></label>
      <label class="fr"><span class="lbl">No último dia do mês</span><input type="checkbox" class="tg" id="dLast"${d.last?' checked':''}></label>
    </div>
    ${accPick('dAcc',d.acc||'banco','Paga a partir de')}
    ${isNew?'':`<p class="hint">${np} pagamento(s) registado(s), ${esc(f(paid(d)))} no total.</p>`}
    <p class="err" id="dErr" role="alert"></p>
    ${isNew?'':`<div class="grp">${np?'<button type="button" class="fr act" id="dUndo">Anular último pagamento</button>':''}<button type="button" class="fr dz" id="dDel">Eliminar dívida</button></div>`}</form>`,()=>{
    $('fDebt').onsubmit=e=>{e.preventDefault();
      const t=num($('dTot').value),i=num($('dInst').value)||0,n=$('dName').value.trim();
      if(!check('dErr',[['dTot',t>0],['dName',!!n],['dInst',!$('dInst').value.trim()||i>0],['dDate',!!$('dDate').value]])){$('dErr').textContent='Falta: '+[!(t>0)&&'valor total',!n&&'nome',$('dInst').value.trim()&&!(i>0)&&'prestação válida',!$('dDate').value&&'data da 1.ª prestação'].filter(Boolean).join(', ')+'.';return}
      save({...d,id:d.id||uid(),name:n,total:t,inst:i,date:$('dDate').value,last:$('dLast').checked,prio:$('dPrio').value,acc:pickVal('dAcc')});closeSheet();toast(isNew?'Dívida adicionada':'Guardado')};
    const del=$('dDel');if(del)del.onclick=()=>delWithUndo(d,'Dívida eliminada');
    const un=$('dUndo');if(un)un.onclick=()=>{const p=[...d.payments].sort((a,b)=>a.d<b.d?-1:1);p.pop();save({...d,payments:p});closeSheet();toast('Pagamento anulado',()=>save(d))};
  },{form:'fDebt',save:isNew?'Adicionar':'Guardar'});
}

function payForm(d){
  const rem=Math.max(0,d.total-paid(d)),nx=sched(d)[0],sug=Math.min(+d.inst||rem,rem);
  openSheet('Registar pagamento',`<form id="fPay" novalidate>
    <div class="ctx"><b>${esc(d.name)}</b><span>Falta pagar ${esc(f(rem))}</span></div>
    <div class="amt debt" id="pValAmt"><label for="pVal">Valor pago</label><div class="amtw"><input id="pVal" inputmode="decimal" enterkeyhint="next" placeholder="0,00" value="${esc(vs(sug.toFixed(2)))}" autocomplete="off"><span aria-hidden="true">€</span></div></div>
    <div class="chips"><button type="button" data-fill="${sug.toFixed(2)}">Prestação · ${esc(f(sug))}</button><button type="button" data-fill="${rem.toFixed(2)}">Pagar tudo · ${esc(f(rem))}</button></div>
    <div class="grp"><label class="fr"><span>Data</span><input id="pDate" type="date" value="${nx&&nx.d<TODAY?nx.d:TODAY}"></label></div>
    <p class="err" id="pErr" role="alert"></p></form>`,()=>{
    $('fPay').querySelectorAll('[data-fill]').forEach(b=>b.onclick=()=>$('pVal').value=vs(b.dataset.fill));
    $('fPay').onsubmit=e=>{e.preventDefault();const v=num($('pVal').value);
      if(!check('pErr',[['pVal',v>0],['pDate',!!$('pDate').value]])){$('pErr').textContent='Indica um valor maior que zero e uma data.';return}
      const pdt=$('pDate').value;save({...d,payments:[...(d.payments||[]),{d:pdt,v:Math.min(v,rem||v)}]});closeSheet();toast(realMsg('Pagamento registado',pdt),()=>save(d))};
  },{form:'fPay',save:'Registar'});
}

function daySheet(k){
  S.sel=k;render();
  const ev=events(k,k),bb=balances(k),b=bb.map.get(k),s0=startOfDay(k,bb);
  const calc=b==null?'<p class="mut">Este dia é anterior à data do saldo indicado, por isso não há previsão.</p>':`<div class="calc"><span>Início do dia</span><span class="num">${esc(f(s0))}</span>${ev.filter(e=>e.k!=='tr').map(e=>{const A=amt(e);return`<span>${A.s} ${esc(e.name)}</span><span class="num ${A.c}">${A.s}${esc(f(A.v))}</span>`}).join('')}<span class="tot">Fim do dia</span><span class="tot num ${b<0?'out':''}">${esc(f(b))}</span></div>`;
  openSheet(dLong(k),calc+`<h3 style="font-size:1rem;margin-top:4px">Movimentos</h3>
    <div class="list" style="padding:0 0 8px">${ev.length?ev.map(evMark).join(''):'<p class="empty">Sem movimentos neste dia.</p>'}</div>
    <div class="two"><button class="btn" data-add="in" data-d="${k}">+ Rendimento</button><button class="btn" data-add="out" data-d="${k}">+ Despesa</button></div>`);
}
function histRow(e){ // linha do histórico: abre a correção do movimento
  const dt=pd(e.d),a=e.k==='pay'||e.k==='tr'||e.k==='adj'?`data-open="${esc(e.ref)}"`:e.nd?`data-recv="${esc(e.ref)}" data-key="${e.wkey}"`:`data-real="${esc(e.ref)}" data-d="${e.d}"`;
  const sub=e.k==='tr'?accName(e.from)+' → '+accName(e.to):(e.k==='pay'?'Prestação':e.cat||'')+(e.plan!=null&&e.v!==e.plan?' · previsto '+f(e.plan):'');const A=amt(e);
  return `<button class="row" ${a}><span class="chip"><b>${dt.getDate()}</b>${esc(dt.toLocaleDateString('pt-PT',{month:'short'}).replace('.',''))}</span><span class="t">${esc(e.name)}<small>${esc(sub)}</small></span><span class="v num ${A.c}">${A.s}${esc(f(A.v))}${e.bal!=null?`<small>saldo ${esc(f(e.bal))}</small>`:''}</span></button>`;
}
function histSheet(){
  const h=realState(),byMonth=l=>{let m='',o='';for(const e of [...l].reverse()){const k=e.d.slice(0,7);if(k!==m){m=k;const d=pd(e.d);o+=`<h3>${esc(mName(d.getFullYear(),d.getMonth()).replace(/^./,c=>c.toUpperCase()))} ${d.getFullYear()}</h3>`}o+=histRow(e)}return o};
  openSheet('Saldo real',`<div class="hist"><p class="big num${h.bal<0?' out':''}">${esc(f(h.bal))}</p>
  <p class="mut" style="margin-top:6px;font-size:.9375rem">Só conta o que já confirmaste.</p>
  <div class="kpis"><div class="mut">Entrou<b class="in num">+${esc(f(h.inc))}</b></div><div class="mut">Saiu<b class="exp num">−${esc(f(h.out))}</b></div></div>
  ${h.wait.length?`<h3>Por confirmar</h3><p class="mut" style="font-size:.875rem">Já chegou a data, mas ainda não entra no saldo real.</p>${h.wait.map(evMark).join('')}`:''}
  ${h.mov.length?byMonth(h.mov):'<p class="empty">Ainda não há movimentos confirmados. Toca em “Aconteceu?” num movimento e ele aparece aqui.</p>'}
  <div class="calc" style="border-top:1px solid var(--line)"><span>Saldo indicado a ${esc(dShort(h.bd))}</span><b class="num">${esc(f(h.base))}</b></div>
  ${h.old.length?`<details class="tbl"><summary>Antes do saldo indicado (${h.old.length})</summary><p class="mut" style="font-size:.875rem">Já incluídos no saldo que indicaste.</p>${byMonth(h.old)}</details>`:''}</div>`);
}
function recvForm(id,key,skip){
  const it=S.items.get(id);if(!it)return;const w=windows(it,key+'-01','2100-01-01').find(x=>x.key===key);if(!w)return;
  const isIn=it.kind==='in';
  const put=g=>{const got={...(it.got||{})};if(g)got[key]=g;else delete got[key];save({...it,got});closeSheet();const tx=g?(g.skip?(isIn?'Marcado como não recebido':'Marcado como não gasto'):(isIn?'Recebimento registado':'Despesa registada')):'Voltou a pendente';toast(g&&!g.skip?realMsg(tx,g.d):tx,()=>save(it))};
  if(skip){put({d:w.b,v:0,skip:true});return}
  const cur=it.got?.[key];
  openSheet(isIn?'Recebi':'Gastei',`<form id="fRecv" novalidate>
    <div class="ctx"><b>${esc(it.name)}</b><span>Esperado ${esc(winTxt(w))} · ${esc(f(it.value))}</span></div>
    <div class="amt ${isIn?'in':'out'}" id="gValAmt"><label for="gVal">${isIn?'Valor recebido':'Valor gasto'}</label><div class="amtw"><input id="gVal" inputmode="decimal" enterkeyhint="next" placeholder="0,00" value="${esc(vs(cur&&!cur.skip?cur.v:it.value))}" autocomplete="off"><span aria-hidden="true">€</span></div></div>
    <div class="grp"><label class="fr"><span>Data</span><input id="gDate" type="date" value="${esc(cur&&!cur.skip?cur.d:TODAY)}"></label></div>
    <p class="err" id="gErr" role="alert"></p>
    <div class="grp"><button type="button" class="fr act" id="gSkip">${isIn?'Não veio desta vez':'Não gastei desta vez'}</button>${cur?'<button type="button" class="fr act" id="gClr">Voltar a pendente</button>':''}</div></form>`,()=>{
    $('fRecv').onsubmit=e=>{e.preventDefault();const v=num($('gVal').value);if(!check('gErr',[['gVal',v>=0],['gDate',!!$('gDate').value]])){$('gErr').textContent='Indica o valor e a data.';return}put({d:$('gDate').value,v})};
    $('gSkip').onclick=()=>put({d:w.b,v:0,skip:true});const c=$('gClr');if(c)c.onclick=()=>put(null);
  },{form:'fRecv',save:'Registar'});
}

function realForm(id,d){
  const it=S.items.get(id);if(!it)return;const plan=+it.value||0,cur=it.real?.[d];
  openSheet(it.kind==='in'?'Rendimento aconteceu?':'Despesa aconteceu?',`<form id="fReal" novalidate>
    <div class="ctx"><b>${esc(it.name)}</b><span>${esc(dLong(d))} · previsto ${esc(f(plan))}</span></div>
    <div class="amt ${it.kind}" id="rValAmt"><label for="rVal">Valor real</label><div class="amtw"><input id="rVal" inputmode="decimal" enterkeyhint="next" placeholder="0,00" value="${esc(vs(cur??plan))}" autocomplete="off"><span aria-hidden="true">€</span></div></div>
    <p class="err" id="rErr" role="alert"></p>
    <div class="grp"><button type="button" class="fr act" id="rNo">Não aconteceu</button>${cur!=null?'<button type="button" class="fr act" id="rClr">Voltar a previsto</button>':''}</div></form>`,()=>{
    const put=v=>{const real={...(it.real||{})};if(v==null)delete real[d];else real[d]=v;save({...it,real});closeSheet();toast(realMsg(v==null?'Voltou a previsto':v?'Registado':'Marcado como não aconteceu',d),()=>save(it))};
    $('fReal').onsubmit=e=>{e.preventDefault();const v=num($('rVal').value);if(!check('rErr',[['rVal',v>=0]])){$('rErr').textContent='Indica um valor (0 ou mais).';return}put(v)};
    $('rNo').onclick=()=>put(0);const c=$('rClr');if(c)c.onclick=()=>put(null);
  },{form:'fReal',save:'Confirmar'});
}

/* ---------- despesas a partir de fotos ---------- */
async function photoFlow(file){
  if(S.demo){toast('Isto é um exemplo. Começa com os teus dados para registar.');return}
  openSheet('Ler foto',`<div class="ocrw"><p id="ocrMsg">A preparar a leitura…</p><div class="bar"><i id="ocrBar" style="width:3%;background:var(--brand)"></i></div>
    <p class="hint" id="ocrSub">Na primeira vez descarrega cerca de 5 MB. Depois funciona sem internet. A foto não sai do telemóvel.</p></div>`);
  let text='';
  try{text=await GFOCR.read(file,m=>{const bar=$('ocrBar'),msg=$('ocrMsg');if(!bar)return;
      const pr=m.status==='recognizing text'?50+m.progress*50:Math.min(50,(m.progress||0)*50);bar.style.width=Math.max(3,pr)+'%';
      msg.textContent=m.status==='recognizing text'?'A ler a foto… '+Math.round(m.progress*100)+'%':'A preparar a leitura…'})}
  catch(e){if(!$('ocrMsg'))return;$('ocrMsg').textContent='Não consegui preparar a leitura.';$('ocrSub').textContent=navigator.onLine?'Tenta outra vez daqui a pouco.':'Na primeira utilização é preciso internet para descarregar a leitura de fotos.';return}
  if(!$('ocrMsg'))return; // fechaste a folha entretanto
  photoReview(GFOCR.parse(text,TODAY),text);
}
function photoReview(res,text){
  const accs=activeAcc(),has=id=>accs.some(a=>a.id===id);
  const acc=res.type==='fatura'?(has('mao')?'mao':accs[0]?.id):(has('banco')?'banco':accs[0]?.id);
  const outs=[...S.items.values()].filter(x=>x.kind==='out'||x.kind==='in');
  const dup=x=>outs.find(o=>o.kind===x.kind&&Math.abs((+o.value||0)-x.value)<.005&&occ(o,x.date,x.date).length);
  const items=res.items.map(x=>({...x,dup:dup(x)}));
  const why=res.type==='fatura'?'Parece uma fatura ou talão: vai para <b>'+esc(accName(acc))+'</b>.':'Parece uma lista de movimentos: vai para <b>'+esc(accName(acc))+'</b>.';
  const raw=`<details class="tbl"><summary>Ver texto lido</summary><pre class="raw">${esc(text.trim()||'(nada)')}</pre></details>`;
  if(!items.length){openSheet('Ler foto',`<div class="ctx"><b>Não encontrei valores nesta foto</b><span>Tenta uma foto mais direita e com boa luz, ou um print do ecrã.</span></div>
    <div class="grp"><button type="button" class="fr act" data-add="out">Adicionar à mão</button></div>${raw}`);return}
  openSheet('Confirmar',`<form id="fPhoto" novalidate>
    <div class="ctx"><b>Encontrei ${items.length} ${items.length>1?'movimentos':'movimento'}</b><span>${why} Revê antes de guardar.</span></div>
    ${accPick('phAcc',acc,'Conta')}
    ${items.map((x,i)=>`<div class="grp phi">
      <label class="fr"><input type="checkbox" class="tg" id="phOn${i}"${x.dup?'':' checked'} aria-label="Incluir ${esc(x.name)}"><input id="phN${i}" value="${esc(x.name)}" aria-label="Nome" style="text-align:left;font-weight:600"></label>
      <div class="fr"><input id="phD${i}" type="date" value="${x.date}" aria-label="Data" style="text-align:left"><input id="phV${i}" inputmode="decimal" value="${vs(x.value.toFixed(2))}" aria-label="Valor (€)" class="num ${x.kind==='in'?'in':''}" style="font-weight:600"><span class="mut" aria-hidden="true">€</span></div>
      <label class="fr"><span>Categoria</span><select id="phC${i}">${opts(x.kind==='in'?CAT_IN:CAT_OUT,x.cat)}</select></label>
      ${x.dup?`<p class="fr hint2">Parece já registado (“${esc(x.dup.name)}”). Ativa se for outro.</p>`:''}</div>`).join('')}
    <p class="err" id="phErr" role="alert"></p>${raw}</form>`,()=>{
    $('fPhoto').onsubmit=e=>{e.preventDefault();const a=pickVal('phAcc'),add=[];let bad=null;
      items.forEach((x,i)=>{if(!$('phOn'+i).checked)return;const v=num($('phV'+i).value),d=$('phD'+i).value,n=$('phN'+i).value.trim();
        if(!(v>0)||!d||!n){bad=bad||('phV'+i);return}
        const it={id:uid(),kind:x.kind,name:n,value:v,date:d,rec:'unica',last:false,cat:$('phC'+i).value,acc:a,src:'foto'};if(d<=TODAY)it.real={[d]:v};add.push(it)});
      if(bad){$(bad).focus();$('phErr').textContent='Há um movimento sem nome, data ou valor válido.';return}
      if(!add.length){$('phErr').textContent='Ativa pelo menos um movimento.';return}
      for(const it of add)save(it,true);render();closeSheet();
      toast(add.length===1?'1 movimento adicionado':add.length+' movimentos adicionados',()=>{for(const it of add)remove(it.id,true);render()})};
  },{form:'fPhoto',save:'Guardar'});
}
function backupJSON(){return JSON.stringify({v:1,exportado:TODAY,settings:S.settings,items:[...S.items.values()]})}
function markBackup(){saveSettings({...settings(),...(S.settings||{}),lastBackup:TODAY},true);renderNote()}
async function downloadBackup(){
  const name=`gestor-financeiro-${TODAY}.json`,blob=new Blob([backupJSON()],{type:'application/json'});
  try{const file=new File([blob],name,{type:'application/json'});
    if(navigator.canShare?.({files:[file]})){await navigator.share({files:[file],title:'Cópia do Gestor Financeiro'});markBackup();toast('Cópia guardada');return}
  }catch(e){if(e?.name==='AbortError')return}
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;document.body.append(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},2000);markBackup();toast('Cópia descarregada');
}
async function importFile(f){try{const o=JSON.parse(await f.text());doImport(o)}catch{toast('Não reconheci este ficheiro.')}}
function doImport(o){if(!o||!Array.isArray(o.items))throw 0;S.demo=false;try{KV.set('gf-nodemo','1')}catch{}
  for(const id of [...S.items.keys()])remove(id,true);for(const it of o.items)if(it&&it.id&&it.kind)save(it,true);if(o.settings)saveSettings(o.settings,true);render();closeSheet();toast('Dados importados')}
function settingsSheet(pre){
  const st={...settings()};let accs=accounts();
  if(pre!=null){accs=accs.map(a=>{const b=balances(TODAY,a.id);return{...a,base:startOfDay(TODAY,b)??a.base}});st.saldoData=TODAY}
  openSheet('Definições',`<form id="fSet" novalidate>
    <h3 style="font-size:1rem">Saldo atual</h3>
    <p class="mut" style="font-size:0.875rem">O que tinhas em cada conta no início do dia indicado, antes dos movimentos desse dia. As previsões partem destes valores.</p>
    <label>Em que dia<input id="sData" type="date" value="${esc(st.saldoData||TODAY)}"></label>
    <div class="two">${accs.filter(a=>!a.arch).map(a=>`<label>${esc(a.name)} (€)<input id="sAcc_${esc(a.id)}" data-accid="${esc(a.id)}" inputmode="decimal" value="${esc(a.base??'')}"></label>`).join('')}</div>
    <p class="mut num" style="font-size:.9375rem">Total: <b id="sTot"></b></p>
    <button type="button" class="btn wide" data-act="accounts">Gerir contas (criar, renomear, arquivar)</button>
    <h3 style="font-size:1rem;margin-top:6px">Poupança mensal</h3>
    <div class="two"><label>Modo<select id="sMode">${opts([['none','Nenhuma'],['pct','% dos rendimentos'],['fixo','Valor fixo']],st.pMode||'none')}</select></label><label>Valor<input id="sVal" inputmode="decimal" value="${esc(st.pVal??'')}"></label></div>
    <button class="btn pri wide">Guardar</button></form>
    <h3 style="font-size:1rem;margin:22px 0 6px">Perfil</h3>
    <button type="button" class="btn wide" data-act="profiles">Perfil atual: ${esc(pName())} · mudar ou criar</button>
    <h3 style="font-size:1rem;margin:22px 0 6px">Visualização</h3>
    <label class="chk"><input type="checkbox" id="sSolid"${document.documentElement.classList.contains('solid')?' checked':''}> Reduzir transparência (fundos sólidos)</label>
    <p class="mut" style="font-size:.875rem;margin-top:4px">Melhora o contraste. Fica guardado só neste dispositivo.</p>
    <h3 style="font-size:1rem;margin:22px 0 6px">Cópia de segurança</h3>
    <p class="mut" style="font-size:0.875rem;margin-bottom:10px">Os teus dados ficam guardados só neste telemóvel e a app funciona sem internet. Se apagares a app do ecrã principal, os dados apagam-se com ela: faz cópias de vez em quando e guarda-as em Ficheiros ou no iCloud Drive.</p>
    <p style="font-size:.9375rem;margin-bottom:10px">Última cópia: <b>${S.settings?.lastBackup?esc(dShort(S.settings.lastBackup)):'nunca'}</b></p>
    <button class="btn pri wide" id="sDl" style="margin-bottom:10px">Guardar cópia (.json)</button>
    <div class="two"><button class="btn" id="sCopy">Copiar dados</button><button class="btn" id="sImpT">Importar dados</button></div>
    <label class="btn wide" style="display:grid;place-items:center;margin-top:10px;color:var(--ink);cursor:pointer">Importar de ficheiro (.json)<input type="file" id="sFile" accept="application/json,.json" style="position:absolute;opacity:0;width:1px;height:1px"></label>
    <p class="gt" style="margin-top:22px">Apagar dados</p>
    <div class="grp"><button type="button" class="fr dz" data-act="clrHist">Apagar histórico</button><button type="button" class="fr dz" data-act="clrAll">Apagar todos os dados</button></div>
    <p class="hint">O histórico são os movimentos já confirmados do perfil ${esc(pName())}. “Todos os dados” apaga tudo, em todos os perfis.</p>
    <div id="sImp" hidden style="margin-top:10px;display:grid;gap:10px"><label>Cola aqui os dados copiados<textarea id="sTxt" rows="4"></textarea></label><button class="btn pri" id="sImpGo">Importar e substituir</button><p class="err" id="sErr" role="alert"></p></div>`,()=>{
    $('fSet').onsubmit=e=>{e.preventDefault();
      const list=accs.map(a=>{const i=$('sAcc_'+a.id);return i?{...a,base:num(i.value)||0}:a});
      saveAccounts(list,{saldoData:$('sData').value||TODAY,pMode:$('sMode').value,pVal:num($('sVal').value)||0});closeSheet();toast('Definições guardadas')};
    const tot=()=>{let t=0;$('fSet').querySelectorAll('[data-accid]').forEach(i=>t+=num(i.value)||0);accs.filter(a=>a.arch).forEach(a=>t+=+a.base||0);$('sTot').textContent=f(t)};
    $('fSet').addEventListener('input',tot);tot();
    $('sSolid').onchange=e=>{document.documentElement.classList.toggle('solid',e.target.checked);try{KV.set('gf-solid',e.target.checked?'1':'0')}catch{}};
    $('sDl').onclick=downloadBackup;
    $('sCopy').onclick=async()=>{const j=backupJSON();try{await navigator.clipboard.writeText(j);markBackup();toast('Dados copiados')}catch{$('sImp').hidden=false;$('sTxt').value=j;$('sTxt').select();toast('Seleciona e copia o texto')}};
    $('sImpT').onclick=()=>{$('sImp').hidden=false;$('sTxt').value='';$('sTxt').focus()};
    $('sImpGo').onclick=()=>{try{doImport(JSON.parse($('sTxt').value))}catch{$('sErr').textContent='Não reconheci estes dados.'}};
    $('sFile').onchange=e=>{const f=e.target.files?.[0];if(f)importFile(f)};
  });
}
const num=s=>{s=String(s).trim().replace(/\s|€/g,'');if(s.includes(','))s=s.replace(/\./g,'').replace(',','.');const v=parseFloat(s);return isFinite(v)?Math.round(v*100)/100:NaN};
let tt;function toast(t,undo){const e=$('toast');e.textContent=t;
  if(undo){const b=document.createElement('button');b.textContent='Anular';b.className='undo';b.onclick=()=>{undo();e.hidden=true;toast('Reposto')};e.append(' · ',b)}
  e.hidden=false;clearTimeout(tt);tt=setTimeout(()=>e.hidden=true,undo?6000:2200)}
function confirmSheet(title,html,label,fn,word){
  openSheet(title,`<form id="fConf" novalidate><div class="warn">${html}</div>
    ${word?`<label class="fr solo"><span>Escreve ${esc(word)}</span><input id="cWord" autocomplete="off" autocapitalize="characters" spellcheck="false"></label>`:''}
    <p class="err" id="cErr" role="alert"></p>
    <div class="grp"><button class="fr dz">${esc(label)}</button></div>
    <div class="grp"><button type="button" class="fr act" id="cBack">Cancelar</button></div></form>`,()=>{
    $('cBack').onclick=()=>settingsSheet();
    $('fConf').onsubmit=e=>{e.preventDefault();if(word&&$('cWord').value.trim().toUpperCase()!==word){$('cErr').textContent='Escreve '+word+' para confirmar.';$('cWord').focus();return}fn()};
  });
}
function clearHistory(){
  const before=[];
  for(const it of [...S.items.values()]){
    if(it.kind==='adj'){before.push(it);remove(it.id,true);continue}
    const has=(it.real&&Object.keys(it.real).length)||(it.got&&Object.keys(it.got).length)||(it.kind==='debt'&&(it.payments||[]).length);
    if(has){before.push(it);const n={...it};delete n.real;delete n.got;if(n.kind==='debt')n.payments=[];save(n,true)}
  }
  closeSheet();render();
  toast(before.length?`Histórico apagado (${before.length})`:'Não havia histórico para apagar',before.length?()=>{for(const o of before)save(o,true);render()}:undefined);
}
async function wipeAll(){
  try{await KV.clear();await KV.setNow('gf-nodemo','1')}catch{}
  location.reload();
}

function check(errId,rules){ // rules: [[fieldId, ok]]
  let first=null;for(const[id,ok]of rules){const el=$(id);el.setAttribute('aria-invalid',String(!ok));if(!ok){el.setAttribute('aria-describedby',errId);first=first||el}else el.removeAttribute('aria-describedby')}
  if(first)first.focus();return !first}
function delWithUndo(o,msg){remove(o.id);closeSheet();toast(msg,()=>save(o))}

/* ---------- guardar ---------- */
function leaveDemo(){if(S.demo){S.demo=false;try{KV.set('gf-nodemo','1')}catch{}}}
function cacheLocal(){try{KV.set(dataKey(P.active),JSON.stringify({settings:S.settings,items:[...S.items.values()]}))}catch{}}
function save(o,quiet){
  leaveDemo();S.items.set(o.id,o);cacheLocal();if(!quiet)render();
  if(col)db.doc(colPath+'/'+o.id).set(o).catch(()=>toast('Não foi possível guardar na conta'));
}
function remove(id,quiet){
  S.items.delete(id);cacheLocal();if(!quiet)render();
  if(col)db.doc(colPath+'/'+id).delete().catch(()=>toast('Não foi possível eliminar na conta'));
}
function saveSettings(o,quiet){
  leaveDemo();S.settings=o;cacheLocal();if(!quiet)render();
  if(col)db.doc(colPath+'/_settings').set({...o,kind:'settings'}).catch(()=>toast('Não foi possível guardar na conta'));
}
function checkDemo(){let nd=P.active!=='main'||P.list.length>1;try{nd=nd||KV.get('gf-nodemo')==='1'}catch{}S.demo=!nd&&S.items.size===0&&!S.settings}

/* ---------- eventos ---------- */
document.addEventListener('click',e=>{
  const t=e.target.closest('button');if(!t)return;
  if(t.dataset.tab||t.dataset.plan){const v=t.dataset.plan||(t.dataset.tab==='plan'?(S.planSub||'sum'):t.dataset.tab);if(v==='sum'||v==='debt')S.planSub=v;goTab(v);return}
  if(t.dataset.day){daySheet(t.dataset.day);return}
  if(t.dataset.per){S.per=+t.dataset.per;render();return}
  if(t.dataset.mk){S.mk=t.dataset.mk;render();return}
  if(t.dataset.add){itemForm(null,t.dataset.add,t.dataset.d);return}
  if(t.dataset.recv||t.dataset.skip){if(S.demo){toast('Isto é um exemplo. Começa com os teus dados para registar.');return}recvForm(t.dataset.recv||t.dataset.skip,t.dataset.key,!!t.dataset.skip);return}
  if(t.dataset.real){if(S.demo){toast('Isto é um exemplo. Começa com os teus dados para registar.');return}realForm(t.dataset.real,t.dataset.d);return}
  if(t.dataset.noteDel){const n=S.items.get(t.dataset.noteDel);if(n){remove(n.id);toast('Nota apagada',()=>save(n))}return}
  if(t.dataset.pay){const d=data().items.get(t.dataset.pay);if(d){if(S.demo){toast('Isto é um exemplo. Começa com os teus dados para registar.');return}payForm(d)}return}
  if(t.dataset.open){const it=data().items.get(t.dataset.open);if(!it)return;if(S.demo){toast('Isto é um exemplo. Começa com os teus dados para editar.');return}it.kind==='debt'?debtForm(it):it.kind==='tr'?trForm(it):it.kind==='adj'?adjEdit(it):itemForm(it);return}
  if(t.dataset.acc){accSheet(t.dataset.acc);return}
  if(t.dataset.adj){if(S.demo){toast('Isto é um exemplo. Começa com os teus dados para acertar.');return}adjForm(t.dataset.adj);return}
  if(t.dataset.trfrom){if(S.demo){toast('Isto é um exemplo. Começa com os teus dados.');return}trForm(null,{from:t.dataset.trfrom});return}
  const a=t.dataset.act;
  if(a==='prev'||a==='next'){S.m+=a==='prev'?-1:1;if(S.m<0){S.m=11;S.y--}if(S.m>11){S.m=0;S.y++}S.sel=null;render()}
  else if(a==='close')closeSheet();
  else if(a==='hist')histSheet();
  else if(a==='settings')settingsSheet();
  else if(a==='addItem')itemForm(null,S.tab==='mov'?S.mk:'out');
  else if(a==='quick')itemForm(null,'out',S.tab==='cal'&&S.sel?S.sel:TODAY,true);
  else if(a==='profiles'){profilesSheet()}
  else if(a==='clrHist')confirmSheet('Apagar histórico',`<p>Apaga o que já confirmaste no perfil <b>${esc(pName())}</b>: “Aconteceu?”, “Recebi/Gastei”, pagamentos de dívidas e acertos de saldo.</p><p>Os movimentos previstos, as dívidas e o saldo indicado ficam. Podes anular logo a seguir.</p>`,'Apagar histórico',clearHistory)
  else if(a==='clrAll')confirmSheet('Apagar todos os dados',`<p>Apaga <b>tudo</b> neste telemóvel: todos os perfis, movimentos, dívidas, contas, notas e definições.</p><p><b>Não dá para anular.</b> Se quiseres guardar alguma coisa, faz antes “Guardar cópia” (copia só o perfil aberto).</p>`,'Apagar tudo',wipeAll,'APAGAR')
  else if(a==='accounts'){accountsSheet()}
  else if(a==='transfer'){if(S.demo){toast('Isto é um exemplo. Começa com os teus dados.');return}trForm(null,{})}
  else if(a==='priv'){S.priv=!S.priv;try{KV.set('gf-priv',S.priv?'1':'0')}catch{}render();toast(S.priv?'Valores escondidos':'Valores visíveis')}
  else if(a==='backup'){settingsSheet();$('sDl')?.focus()}
  else if(a==='noteAdd'){const v=$('nTxt').value.trim();if(!v){$('nTxt').focus();return}save({id:uid(),kind:'nota',text:v.slice(0,500),date:TODAY,ts:Date.now()});$('nTxt').value='';toast('Nota guardada')}
  else if(a==='noteCopy'){const txt=list('nota').sort((x,y)=>x.ts-y.ts).map(n=>n.date+': '+n.text).join('\n');navigator.clipboard?.writeText(txt).then(()=>toast('Notas copiadas'),()=>toast('Não foi possível copiar'))}
  else if(a==='addDebt')debtForm();
  else if(a==='startEmpty'){leaveDemo();render();settingsSheet()}
  else if(a==='info'){S.tab==='sum'?infoSheet(new Date().getFullYear(),new Date().getMonth()):infoSheet(S.y,S.m)}
  else if(a==='saldoOk'){rebaseToday();toast('Saldo confirmado')}
  else if(a==='saldoUpd'){settingsSheet(S.staleVal)}
});
$('ov').addEventListener('click',e=>{if(e.target===$('ov'))closeSheet()});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('ov').hidden)closeSheet();
  if(e.key==='Tab'&&!$('ov').hidden){const f=[...$('sheet').querySelectorAll('button,input,select,textarea,summary,[tabindex]')].filter(x=>!x.disabled&&x.offsetParent!==null&&x.tabIndex>=0);
    if(f.length){const a=f[0],z=f.at(-1);if(e.shiftKey&&document.activeElement===a){e.preventDefault();z.focus()}else if(!e.shiftKey&&document.activeElement===z){e.preventDefault();a.focus()}else if(!$('sheet').contains(document.activeElement)){e.preventDefault();a.focus()}}}
  const day=document.activeElement?.dataset?.day&&$('grid').contains(document.activeElement)?document.activeElement:null;
  if(day&&/^(Arrow(Left|Right|Up|Down)|Home|End)$/.test(e.key)){e.preventDefault();
    const all=[...$('grid').querySelectorAll('.day')],i=all.indexOf(day),row=Math.floor(i/7);
    const j={ArrowLeft:i-1,ArrowRight:i+1,ArrowUp:i-7,ArrowDown:i+7,Home:row*7,End:row*7+6}[e.key];
    const t=all[Math.max(0,Math.min(all.length-1,j))];day.tabIndex=-1;t.tabIndex=0;t.focus();return}
  if($('ov').hidden&&S.tab==='cal'&&!day&&!/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName)){if(e.key==='ArrowLeft')document.querySelector('[data-act=prev]').click();if(e.key==='ArrowRight')document.querySelector('[data-act=next]').click()}});
let rt;new ResizeObserver(()=>{clearTimeout(rt);rt=setTimeout(()=>S.tab==='cal'&&render(),120)}).observe(document.body);

/* ---------- perfis ---------- */
function saveProfiles(){try{KV.set('gf-profiles',JSON.stringify({list:P.list}));KV.set('gf-active',P.active)}catch{}
  if(db&&baseP)db.doc(baseP+'/_profiles').set({kind:'profiles',list:P.list}).catch(()=>toast('Não foi possível guardar os perfis na conta'))}
function loadLocal(id){S.items=new Map();S.settings=null;try{const c=JSON.parse(KV.get(dataKey(id))||'null');if(c){S.settings=c.settings||null;for(const it of c.items||[])S.items.set(it.id,it)}}catch{}}
function subscribe(){
  if(typeof unsub==='function')unsub();unsub=null;if(!db||!baseP)return;
  const id=P.active;colPath=pathOf(id);col=db.collection(colPath);
  const to=setTimeout(()=>{if(S.mode!=='db'){S.mode='local';renderNote()}},10000);
  unsub=col.onSnapshot(snap=>{
    if(id!==P.active)return;
    if(!snap.docs.length&&snap.metadata?.fromCache)return;
    clearTimeout(to);const items=new Map();let st=null;
    for(const d of snap.docs){const o={...d.data()};if(d.id==='_profiles'){continue}if(d.id==='_settings'){delete o.kind;st=o}else if(o&&o.kind&&o.kind!=='profiles')items.set(d.id,{...o,id:d.id})}
    S.items=items;S.settings=st;S.mode='db';cacheLocal();checkDemo();render();
  },()=>{clearTimeout(to);col=null;S.mode='local';renderNote()});
}
function switchProfile(id){if(id===P.active){closeSheet();return}
  P.active=id;saveProfiles();S.sel=null;loadLocal(id);checkDemo();closeSheet();render();subscribe();toast('Perfil: '+pName())}
async function deleteProfileData(id){
  try{KV.remove(dataKey(id))}catch{}
  if(db&&baseP){try{const snap=await db.collection(pathOf(id)).get();for(const d of snap.docs)await db.doc(pathOf(id)+'/'+d.id).delete()}catch{toast('Alguns dados do perfil não foram apagados da conta')}}
}
function profilesSheet(){
  openSheet('Perfis',`<p class="mut" style="font-size:.9375rem;margin-bottom:12px">Cada perfil tem os seus movimentos, dívidas, saldo e definições.</p>
    <div class="plist">${P.list.map(x=>`<div class="prow"><button class="btn" data-psel="${esc(x.id)}" aria-current="${x.id===P.active}">${x.id===P.active?'✓ ':''}${esc(x.name)}</button><button class="ib" data-pedit="${esc(x.id)}" aria-label="Renomear ou apagar ${esc(x.name)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 20h4L19 9l-4-4L4 16v4z"/></svg></button></div>`).join('')}</div>
    <form id="fProf" novalidate><label>Novo perfil<input id="pNew" maxlength="30" placeholder="Ex.: Trabalho, Casa, Férias" autocomplete="off" enterkeyhint="done"></label><p class="err" id="pErr" role="alert"></p><button class="btn pri wide">Criar e abrir</button></form>`,()=>{
    $('fProf').onsubmit=e=>{e.preventDefault();const n=$('pNew').value.trim();
      if(!check('pErr',[['pNew',!!n&&!P.list.some(x=>x.name.toLowerCase()===n.toLowerCase())]])){$('pErr').textContent=n?'Já existe um perfil com esse nome.':'Escreve um nome.';return}
      leaveDemo();const id='p'+uid();P.list.push({id,name:n});switchProfile(id)};
    $('sheet').querySelectorAll('[data-psel]').forEach(b=>b.onclick=()=>switchProfile(b.dataset.psel));
    $('sheet').querySelectorAll('[data-pedit]').forEach(b=>b.onclick=()=>profileEdit(b.dataset.pedit));
  });
}
function profileEdit(id){
  const pr=P.list.find(x=>x.id===id);if(!pr)return;
  openSheet('Editar perfil',`<form id="fPE" novalidate><label>Nome<input id="peName" maxlength="30" value="${esc(pr.name)}" autocomplete="off"></label><p class="err" id="peErr" role="alert"></p>
    <button class="btn pri wide">Guardar</button>
    ${id==='main'?'<p class="mut" style="font-size:.875rem">O perfil principal não pode ser apagado.</p>':'<button type="button" class="btn danger wide" id="peDel">Apagar perfil e todos os seus dados</button>'}
    <button type="button" class="btn wide" id="peBack">Voltar</button></form>`,()=>{
    $('fPE').onsubmit=e=>{e.preventDefault();const n=$('peName').value.trim();
      if(!check('peErr',[['peName',!!n&&!P.list.some(x=>x.id!==id&&x.name.toLowerCase()===n.toLowerCase())]])){$('peErr').textContent=n?'Já existe um perfil com esse nome.':'Escreve um nome.';return}
      pr.name=n;saveProfiles();render();profilesSheet();toast('Perfil renomeado')};
    $('peBack').onclick=profilesSheet;
    const d=$('peDel');if(d)d.onclick=async()=>{if(!d.dataset.c){d.dataset.c=1;d.textContent='Toca de novo: apaga tudo deste perfil, sem anular';return}
      P.list=P.list.filter(x=>x.id!==id);if(P.active===id){P.active='main';loadLocal('main');checkDemo();subscribe()}saveProfiles();await deleteProfileData(id);render();profilesSheet();toast('Perfil apagado')};
  });
}

/* testes automáticos: expõe o motor de cálculo só com #test no endereço */
if(location.hash==='#test')self.GF={occ,sched,windows,events,balances,monthStats,S,P,TODAY};

/* ---------- calendário: deslizar para mudar de mês ---------- */
{const sec=document.querySelector('section[data-v=cal]');let x0=null,y0=0,t0=0,lock=null;
  sec.addEventListener('touchstart',e=>{if(e.touches.length!==1||e.target.closest('#spark,details,input,select'))return;x0=e.touches[0].clientX;y0=e.touches[0].clientY;t0=Date.now();lock=null},{passive:true});
  sec.addEventListener('touchmove',e=>{if(x0==null)return;const dx=e.touches[0].clientX-x0,dy=e.touches[0].clientY-y0;
    if(!lock&&(Math.abs(dx)>10||Math.abs(dy)>10))lock=Math.abs(dx)>Math.abs(dy)*1.3?'x':'y';
    if(lock==='x'){e.preventDefault();$('grid').style.transform=`translateX(${dx*.35}px)`;$('grid').style.opacity=String(1-Math.min(.5,Math.abs(dx)/600))}},{passive:false});
  sec.addEventListener('touchend',e=>{if(x0==null)return;const dx=e.changedTouches[0].clientX-x0,g=$('grid');x0=null;g.style.transform='';g.style.opacity='';
    if(lock!=='x')return;const fast=Math.abs(dx)>30&&Date.now()-t0<300;
    if(Math.abs(dx)>70||fast){const dir=dx<0?'next':'prev';document.querySelector(`[data-act=${dir}]`).click();
      if(!matchMedia('(prefers-reduced-motion: reduce)').matches)g.animate([{transform:`translateX(${dx<0?40:-40}px)`,opacity:.3},{transform:'none',opacity:1}],{duration:220,easing:'ease-out'})}});
  sec.addEventListener('touchcancel',()=>{x0=null;$('grid').style.transform='';$('grid').style.opacity=''});
}

/* ---------- iPhone: teclado e gestos ---------- */
const vv=window.visualViewport;
function fitOv(){const o=$('ov');if(!vv){o.style.height='100%';return}
  o.style.top=vv.offsetTop+'px';o.style.height=vv.height+'px';
  document.documentElement.classList.toggle('kb',window.innerHeight-vv.height>120||(document.activeElement?.matches?.('input,textarea')&&matchMedia('(pointer:coarse)').matches&&window.innerHeight-vv.height>60))}
if(vv){vv.addEventListener('resize',fitOv);vv.addEventListener('scroll',fitOv)}
document.addEventListener('focusin',e=>{if(e.target.matches('input,textarea,select')&&$('sheet').contains(e.target))setTimeout(()=>{fitOv();e.target.scrollIntoView({block:'nearest'})},320)});
document.addEventListener('focusout',()=>setTimeout(fitOv,120));
$('ndRange').addEventListener('change',e=>{S.ndm=+e.target.value;try{KV.set('gf-ndm',S.ndm)}catch{}render()});
{let y0=null,dy=0;const sh=$('sheet');
  const top=()=>matchMedia('(max-width:600px)').matches;
  sh.addEventListener('touchstart',e=>{const atEdge=top()?sh.scrollTop+sh.clientHeight>=sh.scrollHeight-2&&e.target.closest('.sgrab,.sh'):sh.scrollTop<=0&&e.target.closest('.sh');if(atEdge&&!e.target.closest('button,input,select,textarea')){y0=e.touches[0].clientY;dy=0;sh.style.transition='none'}},{passive:true});
  sh.addEventListener('touchmove',e=>{if(y0==null)return;const d=e.touches[0].clientY-y0;dy=top()?Math.min(0,d):Math.max(0,d);sh.style.transform=`translateY(${dy}px)`},{passive:true});
  sh.addEventListener('touchend',()=>{if(y0==null)return;sh.style.transition='';if(Math.abs(dy)>80)closeSheet();else sh.style.transform='';y0=null})}

/* ---------- arranque ---------- */
try{if(KV.get('gf-solid')==='1')document.documentElement.classList.add('solid')}catch{}
loadLocal(P.active);
checkDemo();render();
S.mode='pwa';renderNote();
try{navigator.storage?.persist?.()}catch{}
/* atualizações: o service worker novo espera até tocares em "Atualizar" */
if('serviceWorker' in navigator&&(location.protocol==='https:'||location.hostname==='localhost')){
  const offer=w=>{const u=$('upd');u.hidden=false;$('updGo').onclick=()=>{$('updGo').disabled=true;w.postMessage('skip')}};
  navigator.serviceWorker.register('sw.js').then(reg=>{
    if(reg.waiting&&navigator.serviceWorker.controller)offer(reg.waiting);
    reg.addEventListener('updatefound',()=>{const w=reg.installing;w&&w.addEventListener('statechange',()=>{if(w.state==='installed'&&navigator.serviceWorker.controller)offer(w)})});
    document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')reg.update().catch(()=>{})});
  }).catch(()=>{});
  let rl=!navigator.serviceWorker.controller;navigator.serviceWorker.addEventListener('controllerchange',()=>{if(!rl){rl=true;location.reload()}});
}
});
