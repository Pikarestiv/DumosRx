function wire(root){
  if(!root||root.__wired)return;root.__wired=true;
  const $=s=>root.querySelector(s),all=s=>[...root.querySelectorAll(s)];
  const T=(k,v)=>{const e=$('[data-t="'+k+'"]');if(e)e.textContent=v};
  const N=n=>'₦'+n.toLocaleString('en-NG'),show=(e,on)=>e&&e.classList.toggle('off',!on);
  const price=all('.tile').map(t=>+t.dataset.c);
  let qty=[1,5,2,0,0,0],net=false,wait=[1250,600],no=412,timer=0,done=null;
  const many=n=>n+(n===1?' sale':' sales');
  function draw(){
    let total=0,items=0;
    qty.forEach((q,i)=>{total+=q*price[i];items+=q;show($('[data-l="'+i+'"]'),q>0);
      $('[data-q="'+i+'"]').textContent=q+' × '+N(price[i]);$('[data-a="'+i+'"]').textContent=N(q*price[i])});
    T('count',items+(items===1?' item':' items'));T('total',N(total));
    const c=$('.charge');c.disabled=!total;c.textContent='Charge '+N(total);
    show($('[data-note]'),!total);T('noteh',done||'No items yet');
    const last=wait.slice(-3),first=no+wait.length-last.length;
    all('.slip').forEach((s,i)=>{s.classList.remove('sent');show(s,i<last.length);
      if(i<last.length){s.firstChild.textContent='Sale 0'+(first+i);T('s'+i,N(last[i]))}});
  }
  function say(){
    root.dataset.net=net?'on':'off';$('.net').setAttribute('aria-checked',String(net));
    T('nett',net?'The network is on':'The network is off');
    T('nets',net?'Switch it off and sell again.':'Sell something, then switch it back on.');
    T('pill',net?(wait.length?'Sending '+many(wait.length):'Up to date'):'Waiting for internet');
    T('msg',net?(wait.length?'Network is back. Sending what you sold.':'Everything is backed up.')
      :wait.length?many(wait.length)+(wait.length===1?' is':' are')+' safe on this device. '+(wait.length===1?'It backs up':'They back up')+' when the network returns.'
      :'Nothing waiting. Make a sale.');
  }
  function send(){
    clearTimeout(timer);if(!net||!wait.length)return;
    timer=setTimeout(()=>{if(!net)return;all('.slip').forEach(s=>s.classList.add('sent'));
      timer=setTimeout(()=>{if(!net)return;no+=wait.length;wait=[];draw();say()},520)},900);
  }
  root.addEventListener('click',e=>{
    const p=e.target.closest('.tile'),d=e.target.closest('[data-do]');
    if(p){qty[+p.dataset.p]++;done=null;draw();return}
    if(e.target.closest('.nav a')){root.dataset.menu='shut';return}
    if(!d)return;const a=d.dataset.do;
    if(a==='net'){net=!net;draw();say();send()}
    else if(a==='charge'){const t=qty.reduce((s,q,i)=>s+q*price[i],0);if(!t)return;
      wait.push(t);qty=qty.map(()=>0);done=net?'Sale made':'Sale saved, no network needed';draw();say();send()}
    else if(a==='menu'){const o=root.dataset.menu!=='open';root.dataset.menu=o?'open':'shut';d.setAttribute('aria-expanded',String(o))}
    else if(a==='q'){const x=d.closest('h3').parentElement;x.dataset.open=x.dataset.open==='yes'?'no':'yes'}
    else if(a==='plan'){root.dataset.plan=d.dataset.v;all('.tabs button').forEach(b=>b.setAttribute('aria-pressed',String(b===d)))}
    else{root.dataset.bill=a;all('.seg button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.do===a)))}
  });
}

wire(document.querySelector('.lp'));
