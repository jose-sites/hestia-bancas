import { API_URL } from './config.js';
import { sha256, simulateGame } from './dynamics-engine.js';

const root = document.getElementById('dynamics-root');
const api = API_URL.trim().replace(/\/+$/, '');
const tokenKey = 'hestia-bancas-session-v2';
let state = null;
let busy = false;
let timer = null;
let canvas = null;
let displayed = new Map();
let visualId = '';
let renderKey = '';
let visibleRoute = '';
let drawGeneration = 0;
const visitKey = 'hestia-dynamics-visit';
const now = () => Date.now() + (state?.serverTime || Date.now()) - (state?.receivedAt || Date.now());

function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function action(label, fn, cls = '') {
  const button = el('button', label, `button ${cls}`);
  button.type = 'button';
  button.onclick = fn;
  return button;
}
function link(label, href) {
  const item = el('a', label, 'button quiet');
  item.href = href;
  return item;
}
function message(text) {
  const note = root.querySelector('.dyn-message');
  if (note) note.textContent = text;
}
function remaining(until) {
  const seconds = Math.max(0, Math.ceil((until - now()) / 1000));
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}
async function call(path, body) {
  const session = sessionStorage.getItem(tokenKey);
  const response = await fetch(api + '/dynamics/' + path, { method: body ? 'POST' : 'GET',
    headers: { ...(session ? { Authorization: 'Bearer ' + session } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
  const value = await response.json();
  if (!response.ok) throw new Error(value.error || 'Não foi possível acessar as dinâmicas.');
  return value;
}
async function refresh() {
  if (!location.hash.startsWith('#dinamicas') || busy || !api) return;
  busy = true;
  try {
    state = await call('state');
    state.receivedAt = Date.now();
    render();
  } catch (error) { message(error.message); }
  finally { busy = false; }
}
async function mutate(body) {
  if (busy) return;
  busy = true;
  try {
    state = await call('action', body);
    state.receivedAt = Date.now();
    renderKey = '';
    render();
  } catch (error) { message(error.message); }
  finally { busy = false; }
}

function adminForm() {
  const form = el('form', undefined, 'dyn-form');
  const heading = el('h2', 'Abrir uma dinâmica');
  const search = el('input'); search.type = 'search'; search.placeholder = 'Buscar modalidade'; search.setAttribute('aria-label', 'Buscar modalidade');
  const select = el('select'); select.name = 'gameId'; select.setAttribute('aria-label', 'Modalidade');
  for (const game of state.readyGames) { const option = el('option', `${game.number.toString().padStart(2,'0')} · ${game.name}`); option.value = game.id; select.append(option); }
  search.oninput = () => { for (const option of select.options) option.hidden = !option.textContent.toLowerCase().includes(search.value.toLowerCase()); };
  const fields = [['Inscrições (minutos)','minutes','5',1,120],['Partida (segundos)','duration','45',15,180],
    ['Máximo de participantes','maxPeople','100',1,1000],['Vencedores','winCount','1',1,5]];
  form.append(heading, search, select);
  for (const [label,name,value,min,max] of fields) {
    const wrapper = el('label', label), input = el('input');
    Object.assign(input, { name, type:'number', value, min, max, required:true });
    wrapper.append(input); form.append(wrapper);
  }
  const prize = el('label','Tipo de prêmio'), type = el('select'); type.name = 'prizeType';
  for (const [value,text] of [['none','Sem prêmio'],['pix','Pix'],['platform','Plataforma'],['custom','Outro prêmio']]) {
    const option = el('option',text); option.value = value; type.append(option);
  }
  prize.append(type); form.append(prize);
  const description = el('label','Descrição do prêmio'), descInput = el('input');
  Object.assign(descInput, { name:'description',maxLength:100,placeholder:'Ex.: Banca de R$20' });
  description.append(descInput); form.append(description);
  const amount = el('label','Valor em reais (se houver)'), amountInput = el('input');
  Object.assign(amountInput, { name:'amount', type:'number', min:'0', max:'10000', step:'.01', value:'0' });
  amount.append(amountInput); form.append(amount);
  const platform = el('label','Plataforma, se houver'), platformInput = el('input');
  Object.assign(platformInput, { name:'platform',maxLength:60,placeholder:'Ex.: Lucro Play' });
  platform.append(platformInput); form.append(platform);
  const submit = el('button','Abrir inscrições','button primary'); submit.type = 'submit'; form.append(submit);
  form.onsubmit = event => {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(form));
    const cents = Math.round(Number(fields.amount) * 100);
    mutate({ type:'open',gameId:fields.gameId,minutes:Number(fields.minutes),duration:Number(fields.duration),
      maxPeople:Number(fields.maxPeople),winCount:Number(fields.winCount),
      prize:{ type:fields.prizeType,description:fields.description,amountCents:cents,platform:fields.platform } });
  };
  return form;
}

function render() {
  if (!state || !location.hash.startsWith('#dinamicas')) return;
  const page = location.hash.slice('#dinamicas'.length).replace(/^\//, '') || 'inicio';
  const r = state.current;
  const key = JSON.stringify([page,r?.id,r?.phase,r?.participants?.length,r?.frames?.length,state.viewer?.login,
    page === 'premios' ? (state.claims || []).map(claim => [claim.id,claim.status,claim.note,claim.deadlineAt]) : null,
    page === 'inicio' && state.viewer?.admin ? state.analytics : null]);
  if (key === renderKey) return;
  renderKey = key;
  drawGeneration++;
  root.replaceChildren();
  const nav = el('nav',undefined,'dyn-nav');
  nav.append(link('Dinâmica','#dinamicas'),link('Partida','#dinamicas/jogo'),link('Meus prêmios','#dinamicas/premios'),link('Verificação','#dinamicas/verificar'));
  if (page !== 'overlay') root.append(nav);
  const title = el('h1',r?.game.name || 'A próxima dinâmica vem aí','dyn-title');
  const lead = el('p',r ? `${r.participants.length} participantes · ${r.winCount} vencedor${r.winCount === 1 ? '' : 'es'}` : 'A Hestia ainda não abriu inscrições. Volte em breve.','dyn-lead');
  root.append(title,lead);
  if (state.viewer?.admin && page === 'inicio' && state.analytics) {
    const stats=el('div',undefined,'dyn-metrics');
    for(const [label,count] of [['Visualizações',state.analytics.pageViews],['Sessões estimadas',state.analytics.estimatedVisits],
      ['Participantes únicos',state.analytics.uniqueParticipants],['Participações',state.analytics.participations]])
      stats.append(el('span',`${label}: ${count}`));
    root.append(stats);
  }
  if (page === 'inicio' && !r) {
    const mascot=el('img');mascot.src='./hestia-tigre-poses.png';mascot.alt='Mascote tigre roxo da Hestia em seis poses';
    mascot.className='dyn-mascot';mascot.loading='lazy';root.append(mascot);
  }
  const status = el('p',undefined,'dyn-status'); root.append(status);
  const error = el('p','', 'dyn-message'); error.setAttribute('role','alert'); root.append(error);
  if (page === 'premios') {
    renderClaims();
    return;
  }
  if (page === 'verificar') { renderVerification(r); return; }
  if (!r) {
    if (state.viewer?.admin && page !== 'overlay') root.append(adminForm());
    return;
  }
  if (r.prize.type !== 'none' && page !== 'overlay') root.append(el('p', `Prêmio: ${r.prize.description}`, 'dyn-prize'));
  if (page !== 'overlay') {
    if (r.phase === 'open') {
      if (!state.viewer) root.append(el('p','Entre com a Twitch no botão acima para participar.'));
      else if (r.joined) root.append(el('p','Sua inscrição está confirmada.','dyn-confirmed'));
      else root.append(action('Participar gratuitamente',()=>mutate({ type:'join' }), 'primary'));
    }
    if (state.viewer?.admin) {
      const controls = el('div',undefined,'dyn-actions');
      if (r.phase === 'open') controls.append(action('Encerrar inscrições',()=>mutate({ type:'close' })));
      if (r.phase === 'open' || r.phase === 'closed') controls.append(action('Iniciar partida',()=>mutate({ type:'start' }), 'primary'));
      if (!['finished','cancelled'].includes(r.phase)) controls.append(action('Cancelar',()=>{
        const reason = prompt('Motivo do cancelamento (fica registrado):');
        if (reason) mutate({ type:'cancel',reason });
      }, 'danger'));
      if (['finished','cancelled'].includes(r.phase)) controls.append(adminForm());
      root.append(controls);
    }
    root.append(link('Abrir overlay do OBS','#dinamicas/overlay'));
  }
  if (r.phase === 'cancelled') root.append(el('p',`Partida cancelada: ${r.cancelReason}`));
  if (r.phase === 'finished') root.append(el('h2',`Venceu: ${r.winners.map(p=>p.name).join(', ') || 'ninguém'}`,'dyn-winner'));
  if (r.phase === 'running' || r.phase === 'finished') {
    canvas = el('canvas'); canvas.width = 960; canvas.height = 540; canvas.className = 'dyn-canvas';
    canvas.setAttribute('aria-label',`Animação da modalidade ${r.game.name}`); root.append(canvas);
    if (visualId !== r.id) { displayed = new Map(); visualId = r.id; }
    draw(drawGeneration);
  } else canvas = null;
  if (page !== 'overlay') {
    root.append(el('p',`Compromisso SHA-256 publicado: ${r.commitment}`, 'dyn-hash'));
    const people = el('div',undefined,'dyn-roster');
    people.append(el('h2','Participantes'));
    people.append(el('p',r.participants.length ? r.participants.map(p=>p.name).join(' · ') : 'Aguardando participantes.'));
    root.append(people);
  }
  updateClock();
}

function claimStatus(claim) {
  return { awaiting_data:'Aguardando dados', pending:'Aguardando pagamento', correction:'Correção solicitada',
    paid:'Pago', expired:'Prazo expirado', cancelled:'Cancelado' }[claim.status] || claim.status;
}

function renderClaims() {
  root.append(el('h2',state.viewer?.admin ? 'Pagamentos e resgates' : 'Seus prêmios'));
  if (!state.viewer) { root.append(el('p','Entre com a Twitch no topo para ver seus prêmios.')); return; }
  const claims = state.claims || [];
  if (!claims.length) { root.append(el('p','Nenhum prêmio de dinâmica registrado para esta conta.')); return; }
  for (const claim of claims) {
    const card = el('article',undefined,'dyn-claim');
    const prize = claim.prize;
    card.append(el('h3',`${prize.description} · ${claim.person}`), el('strong',claimStatus(claim)));
    if (prize.amountCents) card.append(el('p',`Valor do prêmio: ${(prize.amountCents/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}`));
    if (claim.status === 'awaiting_data') card.append(el('p',`Envie os dados até ${new Date(claim.deadlineAt).toLocaleString('pt-BR')}.`));
    if (claim.note) card.append(el('p',`Recado da Hestia: ${claim.note}`));
    if (!state.viewer.admin && ['awaiting_data','correction'].includes(claim.status)) card.append(claimForm(claim));
    if (claim.details) {
      const details = claim.details;
      if (details.type === 'pix') {
        card.append(el('p',`Chave Pix (${details.keyType}): ${details.key}`),el('p',`Recebedor: ${details.recipient} · ${details.city}`));
        card.append(action('Copiar chave',()=>navigator.clipboard.writeText(details.key)));
        card.append(action('Copiar Pix Copia e Cola',()=>navigator.clipboard.writeText(details.code)));
        const qrCanvas = el('canvas');qrCanvas.className='dyn-pix-qr';qrCanvas.setAttribute('aria-label','QR Code Pix do vencedor');
        card.append(qrCanvas);
        import('./vendor/qrcode.mjs').then(({default:qrcode})=>{
          if (!qrCanvas.isConnected) return;
          const qr = qrcode(0,'M');qr.addData(details.code);qr.make();
          const n=qr.getModuleCount(),size=6,margin=4;
          qrCanvas.width=qrCanvas.height=(n+margin*2)*size;
          const ctx=qrCanvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,qrCanvas.width,qrCanvas.height);
          ctx.fillStyle='#000';for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(qr.isDark(y,x))ctx.fillRect((x+margin)*size,(y+margin)*size,size,size);
        }).catch(()=>{qrCanvas.replaceWith(el('p','QR indisponível; copie o código Pix.'));});
        card.append(el('p','Confira nome e valor no aplicativo do banco antes de pagar.','muted note'));
      } else if (details.type === 'platform') card.append(el('p',`${prize.platform} · ${details.method}: ${details.value}`));
      else card.append(el('p',details.text));
    }
    if (state.viewer.admin) {
      const controls = el('div',undefined,'dyn-actions');
      if (claim.status === 'pending') {
        controls.append(action('Marcar como pago',()=>{
          if(confirm(`Você confirmou o pagamento de ${claim.person} no aplicativo do banco/plataforma?`))mutate({type:'markPaid',id:claim.id});
        },'primary'));
        controls.append(action('Solicitar correção',()=>{
          const reason=prompt('O que precisa ser corrigido?');if(reason)mutate({type:'requestCorrection',id:claim.id,reason});
        }));
      }
      if (['expired','cancelled'].includes(claim.status)) controls.append(action('Reabrir 24h',()=>{
        const reason=prompt('Justificativa para reabrir:');if(reason)mutate({type:'reopenClaim',id:claim.id,reason});
      }));
      if (!['paid','cancelled'].includes(claim.status)) controls.append(action('Cancelar resgate',()=>{
        const reason=prompt('Motivo do cancelamento:');if(reason)mutate({type:'cancelClaim',id:claim.id,reason});
      },'danger'));
      card.append(controls);
    }
    root.append(card);
  }
}

function claimForm(claim) {
  const form=el('form',undefined,'dyn-form');
  form.append(el('h3','Enviar dados em particular'));
  const add=(label,name,attributes={})=>{
    const wrapper=el('label',label), input=el('input');
    Object.assign(input,{name,required:true,...attributes});
    wrapper.append(input);form.append(wrapper);
    return input;
  };
  const prize=claim.prize;
  let method;
  if (prize.type === 'pix') {
    add('Sua chave Pix','key',{maxLength:77,placeholder:'CPF, CNPJ, e-mail, telefone ou chave aleatória'});
    add('Nome do recebedor na conta Pix','recipient',{maxLength:25});
    add('Cidade do recebedor','city',{maxLength:15});
  } else if (prize.type === 'platform') {
    const wrapper=el('label','Como identificar sua conta'),select=el('select');select.name='method';
    for(const [key,label] of [['email','E-mail'],['phone','Telefone'],['accountId','ID da conta'],
      ['username','Nome de usuário'],['code','Código de identificação'],['pixCode','Pix Copia e Cola']]){
      const option=el('option',label);option.value=key;select.append(option);
    }
    wrapper.append(select);form.append(wrapper);method=select;
    add('Identificação na plataforma','value',{maxLength:400});
  } else add('Dados necessários para a entrega','text',{maxLength:400});
  const submit=el('button','Enviar para a Hestia','button primary');submit.type='submit';form.append(submit);
  form.onsubmit=event=>{
    event.preventDefault();
    const input=Object.fromEntries(new FormData(form));
    mutate({type:'submitClaim',id:claim.id,details:{type:prize.type,...input,method:method?.value}});
  };
  return form;
}

function updateClock() {
  const status = root.querySelector('.dyn-status');
  const r = state?.current;
  if (!status || !r) return;
  status.textContent = r.phase === 'open' ? `Inscrições encerram em ${remaining(r.closesAt)}` :
    r.phase === 'running' ? `Partida em andamento · ${remaining(r.endsAt)} restantes` :
    { closed:'Inscrições encerradas',finished:'Partida concluída',cancelled:'Partida cancelada' }[r.phase] || '';
}

async function renderVerification(r) {
  if (!r) { root.append(el('p','Ainda não existe uma partida para verificar.')); return; }
  const block = el('section',undefined,'dyn-verification');
  block.append(el('h2','Verificar o resultado'),el('p',`Compromisso publicado antes das inscrições: ${r.commitment}`,'dyn-hash'));
  if (!r.serverSeed || r.phase !== 'finished') {
    block.append(el('p','A semente e a lista final só serão exibidas depois que a partida terminar.'));
  } else {
    block.append(el('p',`Semente revelada: ${r.serverSeed}`,'dyn-hash'),
      el('p',`Semente da lista: ${r.clientSeed}`,'dyn-hash'));
    const verify = action('Recalcular o resultado neste navegador',async () => {
      try {
        if (await sha256(r.serverSeed) !== r.commitment) throw new Error('O compromisso não confere.');
        const replay = await simulateGame(r.game.id,r.participants,r.serverSeed,r.clientSeed);
        const got = replay.ranking.slice(0,r.winners.length);
        if (JSON.stringify(got) !== JSON.stringify(r.winners.map(p=>p.id))) throw new Error('O vencedor recalculado não confere.');
        message('Verificação concluída: compromisso e vencedores coincidem com o replay.');
      } catch (error) { message(error.message); }
    },'primary');
    block.append(verify);
  }
  root.append(block);
}

function tiger(ctx,x,y,size = 16,color = '#b18aff') {
  ctx.save(); ctx.translate(x,y);
  ctx.fillStyle = '#211033'; ctx.beginPath(); ctx.arc(-size*.55,-size*.6,size*.42,0,7); ctx.arc(size*.55,-size*.6,size*.42,0,7); ctx.fill();
  ctx.fillStyle=color; ctx.beginPath(); ctx.arc(-size*.55,-size*.6,size*.27,0,7); ctx.arc(size*.55,-size*.6,size*.27,0,7); ctx.arc(0,0,size,0,7); ctx.fill();
  ctx.fillStyle='#221132'; for(const dx of [-.48,0,.48]){ctx.beginPath();ctx.ellipse(dx*size,-.58*size,size*.12,size*.24,dx*.4,0,7);ctx.fill();}
  ctx.fillStyle='#fff'; for(const dx of [-.38,.38]){ctx.beginPath();ctx.arc(dx*size,-.08*size,size*.25,0,7);ctx.fill();}
  ctx.fillStyle='#130820'; for(const dx of [-.38,.38]){ctx.beginPath();ctx.arc(dx*size,-.08*size,size*.12,0,7);ctx.fill();}
  ctx.fillStyle='#f8c7e8';ctx.beginPath();ctx.arc(0,size*.45,size*.22,0,7);ctx.fill();ctx.restore();
}

function draw(generation) {
  if (generation !== drawGeneration || !canvas || !state?.current || !location.hash.startsWith('#dinamicas')) return;
  const r = state.current, frame = r.frames.at(-1);
  const ctx = canvas.getContext('2d'), w = canvas.width, h = canvas.height;
  const bg = ctx.createLinearGradient(0,0,w,h);bg.addColorStop(0,'#140b2a');bg.addColorStop(1,'#351554');
  ctx.fillStyle = bg;ctx.fillRect(0,0,w,h);
  if (!frame) return;
  const list = frame.people.slice(0,12);
  ctx.strokeStyle='#b18aff66';ctx.lineWidth=2;
  if (r.game.id === 'piso-lava') {
    for(let i=0;i<16;i++){
      ctx.fillStyle=frame.tiles?.includes(i)?'#56337c':'#f25e73';
      ctx.fillRect(135+(i%4)*180,40+Math.floor(i/4)*120,170,110);
    }
  } else if (r.game.id === 'caca-tesouro') {
    for(let i=0;i<7;i++)for(let j=0;j<7;j++){
      ctx.fillStyle=(i+j)%2?'#262448':'#3a3561';ctx.fillRect(80+i*113,30+j*70,108,66);
    }
  } else if (r.game.id === 'cabo-guerra') {
    ctx.beginPath();ctx.moveTo(130,h/2);ctx.lineTo(w-130,h/2);ctx.stroke();
    ctx.fillStyle='#e9c6ff';ctx.fillRect(w/2+(frame.rope||0)*2-5,h/2-28,10,56);
  } else if (r.game.id === 'danca-cadeiras') {
    ctx.fillStyle='#f1c991';for(let i=0;i<(frame.seats||1);i++){
      const angle=i*2*Math.PI/frame.seats;ctx.fillRect(w/2+Math.cos(angle)*155-12,h/2+Math.sin(angle)*155-12,24,24);
    }
  } else {
    ctx.strokeStyle='#ad8de988';for(let i=0;i<12;i++){const y=40+i*40;ctx.beginPath();ctx.moveTo(70,y+22);ctx.lineTo(w-65,y+22);ctx.stroke();}
    ctx.fillStyle='#8df6d4';ctx.fillRect(w-65,30,4,h-65);
  }
  list.forEach((p,index)=>{
    let x,y;
    if(r.game.id==='piso-lava'){x=135+p.x/100*720;y=40+p.y/100*480;}
    else if(r.game.id==='caca-tesouro'){x=130+p.x*113;y=70+p.y*70;}
    else if(r.game.id==='cabo-guerra'){x=320+(p.team?290:0)+(frame.rope||0)*2;y=90+index*37;}
    else if(r.game.id==='danca-cadeiras'){x=w/2+Math.cos(p.x/100*2*Math.PI)*225;y=h/2+Math.sin(p.x/100*2*Math.PI)*180;}
    else {x=65+p.x/100*(w-130);y=62+index*40;}
    const previous=displayed.get(p.id);
    if(previous){x=previous.x+(x-previous.x)*.14;y=previous.y+(y-previous.y)*.14;}
    displayed.set(p.id,{x,y});
    ctx.globalAlpha=p.alive?.8:.25;tiger(ctx,x,y,15,p.team===1?'#91e1ef':'#b18aff');ctx.globalAlpha=1;
    const name=r.participants.find(person=>person.id===p.id)?.name||'Tigre';
    ctx.fillStyle='#fff';ctx.font='600 13px system-ui';ctx.fillText(name.slice(0,13),Math.max(0,x-25),Math.max(16,y-19),115);
  });
  ctx.fillStyle='#e7ddf4';ctx.font='600 16px system-ui';
  if(r.participants.length>12)ctx.fillText(`Exibindo 12 de ${r.participants.length} tigres. Todos competem.`,24,h-18);
  requestAnimationFrame(()=>draw(generation));
}

export function show() {
  if (!api) { root.replaceChildren(el('p','Dinâmicas aguardando a configuração do serviço.')); return; }
  const routeChanged = visibleRoute !== location.hash;
  visibleRoute = location.hash;
  if (!timer) {
    timer = setInterval(()=>{if(location.hash.startsWith('#dinamicas'))refresh();},2000);
    setInterval(()=>{if(location.hash.startsWith('#dinamicas'))updateClock();},500);
  }
  if (routeChanged) {
    const page=location.hash.slice('#dinamicas'.length).replace(/^\//,'') || 'inicio';
    if (page !== 'overlay') {
      let visit=sessionStorage.getItem(visitKey);
      if (!visit) { visit=crypto.randomUUID();sessionStorage.setItem(visitKey,visit); }
      const source=(()=>{try{return new URL(document.referrer).hostname.endsWith('twitch.tv')?'twitch':'other';}catch{return 'direct';}})();
      fetch(api+'/dynamics/track',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({event:page==='premios'?'prize_open':'page_view',eventId:crypto.randomUUID(),visitId:visit,source,
          page:['inicio','jogo','premios','verificar'].includes(page)?page:'inicio'})}).catch(()=>{});
    }
    renderKey = '';
    if (state) render();
    refresh();
  }
}
