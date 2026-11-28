import { API_URL } from './config.js';
import { COLORS, DEMO_USER, SPIN_MS, command, demoState, emptyState, snapshot } from './engine.js';

const $ = (id) => document.getElementById(id);
const api = API_URL.trim().replace(/\/+$/, '');
const params = new URLSearchParams(location.search);
const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
const demo = !api && local && params.get('demo') === '1';
const obs = params.get('obs') === '1';
const demoKey = 'hestia-bancas-demo-v1';
const demoProfileKey = 'hestia-bancas-demo-profile';
const sessionKey = 'hestia-bancas-session-v2';
const verifierKey = 'hestia-bancas-verifier';
const initializedAt = Date.now();
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const canvas = $('disc');
const context = canvas.getContext('2d');
const TAU = 2 * Math.PI;
let data;
let offset = 0;
let panelVersion;
let windowError;
let demoProfile = demo && sessionStorage.getItem(demoProfileKey) === 'yes';
let session = api ? sessionStorage.getItem(sessionKey) : null;
let requestVersion = 0;
let mutating = false;
let wheelVersion;
let previousSpinStart;
let wheelFrame = 0;
let revealTimer;
let celebrated;
let audio;
let sound = !demo && obs && new URLSearchParams(location.search).get('som') === '1';
let toastTimer;
let currentRoute;

document.body.classList.toggle('obs', obs);
$('mode-label').textContent = demo ? 'Demonstração · Dados de exemplo' : 'Participação gratuita';
$('demo-link').hidden = !local || demo || Boolean(api);

function create(tag, text, className) {
  const item = document.createElement(tag);
  if (text !== undefined) item.textContent = text;
  if (className) item.className = className;
  return item;
}

function button(label, onClick, className = '') {
  const item = create('button', label, 'button ' + className);
  item.type = 'button';
  item.addEventListener('click', onClick);
  return item;
}

function toast(text) {
  clearTimeout(toastTimer);
  $('toast').textContent = text;
  $('toast').hidden = false;
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3700);
}

function loadDemo() {
  const existing = localStorage.getItem(demoKey);
  if (existing) {
    try { return JSON.parse(existing); } catch { /* Replace invalid local demo data. */ }
  }
  const state = demoState();
  localStorage.setItem(demoKey, JSON.stringify(state));
  return state;
}

const mockAdmin = { ...DEMO_USER, admin: true, demo: true };
const demoActor = () => !obs && demoProfile ? mockAdmin : null;

function panelAllowed() {
  return !obs && (demo ? demoProfile : data?.viewer?.admin === true);
}

async function call(path, action) {
  const headers = {};
  if (session && !obs && path !== '/session') headers.Authorization = `Bearer ${session}`;
  if (action) headers['Content-Type'] = 'application/json';
  const response = await fetch(api + path, { method: action ? 'POST' : 'GET', body: action ? JSON.stringify(action) : undefined, headers, cache: 'no-store' });
  if (response.status === 401 && path !== '/session') {
    sessionStorage.removeItem(sessionKey);
    session = null;
    if (!action) return call(path);
  }
  const value = await response.json();
  if (!response.ok) throw new Error(value.error || 'O sorteio está indisponível.');
  return value;
}

function update(next) {
  offset = next.serverTime - Date.now();
  data = next;
  windowError = '';
  clearTimeout(revealTimer);
  const spin = next.round?.spin;
  if (spin && spin.index === undefined) {
    revealTimer = setTimeout(refresh, Math.max(90, spin.start + SPIN_MS - next.serverTime + 50));
  }
  render();
}

async function refresh() {
  if (mutating) return;
  const version = ++requestVersion;
  try {
    const next = demo ? snapshot(loadDemo(), demoActor()) : api ? await call('/state') : snapshot(emptyState(), null);
    if (version === requestVersion) update(next);
  } catch {
    if (version !== requestVersion) return;
    windowError = 'Conexão indisponível. Tentando reconectar…';
    render();
  }
}

async function perform(action, trigger) {
  if (mutating) return;
  mutating = true;
  if (trigger) trigger.disabled = true;
  $('panel-error').textContent = '';
  const version = ++requestVersion;
  try {
    let next;
    if (demo) {
      const state = loadDemo();
      command(state, action, mockAdmin);
      localStorage.setItem(demoKey, JSON.stringify(state));
      next = snapshot(state, demoActor());
    } else {
      next = await call('/action', action);
    }
    if (version === requestVersion) update(next);
    if (action.type === 'spinPeople' || action.type === 'spinPrize') {
      location.hash = 'inicio';
      renderRoute();
      $('stage').scrollIntoView({ behavior: reduced.matches ? 'auto' : 'smooth', block: 'nearest' });
    }
    if (action.type === 'join') toast('Seu nome entrou na rodada!');
    if (action.type === 'claim') toast('Presença confirmada. Aguarde a roleta dos prêmios!');
  } catch (error) {
    if (!$('private-panel').hidden) $('panel-error').textContent = error.message;
    else toast(error.message);
  } finally {
    mutating = false;
    if (trigger) trigger.disabled = false;
    // Render again because a completed request may have invalidated the clicked button.
    renderRound();
  }
}

async function authReturn() {
  const hash = new URLSearchParams(location.hash.slice(1));
  if (!hash.has('ticket') && !hash.has('erro') && !hash.has('session')) return;
  history.replaceState(null, '', location.pathname + location.search);
  const verifier = sessionStorage.getItem(verifierKey);
  sessionStorage.removeItem(verifierKey);
  try {
    if (!api || obs || !verifier || !hash.has('ticket')) throw new Error();
    const result = await call('/session', { ticket: hash.get('ticket'), verifier });
    if (!result?.session) throw new Error();
    session = result.session;
    sessionStorage.setItem(sessionKey, session);
  } catch {
    toast('O login não foi concluído. Tente entrar com a Twitch novamente.');
  }
}

async function login() {
  if (demo) {
    demoProfile = true;
    sessionStorage.setItem(demoProfileKey, 'yes');
    refresh();
    toast('Você entrou com o perfil de teste.');
    return;
  }
  if (!api) {
    toast('O acesso pela Twitch ainda está sendo configurado.');
    return;
  }
  try {
    const toHex = bytes => Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('');
    const verifier = toHex(crypto.getRandomValues(new Uint8Array(32)));
    const hashed = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    sessionStorage.setItem(verifierKey, verifier);
    location.assign(api + '/login?' + new URLSearchParams({ challenge: toHex(new Uint8Array(hashed)) }));
  } catch { toast('Não foi possível iniciar o login. Abra o site pelo HTTPS.'); }
}

async function logout() {
  if (!demo && session) {
    try { await call('/logout', {}); }
    catch { if (session) toast('A conexão falhou ao encerrar a sessão.'); }
  }
  demoProfile = false;
  session = null;
  sessionStorage.removeItem(demoProfileKey);
  sessionStorage.removeItem(sessionKey);
  if (!demo && data) data.viewer = null;
  if (location.hash === '#painel') location.hash = 'inicio';
  render();
  refresh();
}

function time(end) {
  const seconds = Math.max(0, Math.ceil((end - Date.now() - offset) / 1000));
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

function renderRound() {
  const r = data?.round;
  const viewer = demo ? demoProfile : Boolean(data?.viewer);
  const labels = { open: 'Inscrições abertas', closed: 'Inscrições encerradas', peopleSpin: 'Sorteando participante', claim: 'Confirmação de presença', prizeReady: 'Vencedor confirmado', prizeSpin: 'Sorteando prêmio', done: 'Prêmio sorteado', finished: 'Lista encerrada', cancelled: 'Rodada cancelada' };
  $('round-status').textContent = windowError || (r ? labels[r.phase] : 'Aguardando a próxima rodada');
  $('round-title').textContent = r?.title || 'Sorteio da live';
  $('round-meta').textContent = r ? `${r.count} ${r.count === 1 ? 'participante' : 'participantes'}` : 'Inscrições liberadas pelo apresentador.';
  $('countdown').textContent = r?.phase === 'open' ? time(r.endAt) : r?.phase === 'claim' ? time(r.claimAt) : '';
  const canClaim = r?.canClaim && time(r.claimAt) !== '00:00';
  $('join').textContent = canClaim ? 'Estou aqui!' : r?.joined ? 'Participação confirmada' : 'Participar da rodada';
  $('join').hidden = !viewer;
  $('join-note').hidden = !viewer;
  $('join').disabled = Boolean(windowError || (!canClaim && (r?.phase !== 'open' || r.joined || time(r.endAt) === '00:00')));
  $('join-note').textContent = canClaim ? 'Confirme sua presença para liberar a roleta dos prêmios.' : 'Uma participação gratuita por conta.';
  $('auth').textContent = viewer ? (demo ? 'Sair do teste' : 'Sair da Twitch') : (demo ? 'Usar perfil de teste' : 'Entrar com Twitch');
  $('welcome').hidden = viewer;
  $('hero-auth-label').textContent = demo ? 'Usar perfil de teste' : 'Entrar com Twitch';
  $('welcome-note').textContent = demo ? 'Use um perfil fictício para testar a rodada localmente.' : 'Use sua conta da Twitch para colocar seu nome na rodada.';
  $('panel-toggle').hidden = !panelAllowed();
}

function avatar(person) {
  if (person.avatar && /^https:\/\//.test(person.avatar)) {
    const img = create('img', undefined, 'avatar');
    img.alt = '';
    img.referrerPolicy = 'no-referrer';
    img.src = person.avatar;
    return img;
  }
  return create('span', Array.from(person.name)[0]?.toUpperCase() || '?', 'avatar');
}

function draw(segments) {
  const size = canvas.width;
  const radius = size / 2;
  const width = segments.reduce((sum, p) => sum + (p.weight || 1), 0);
  let angle = -Math.PI / 2;
  const angles = [];
  context.clearRect(0, 0, size, size);
  segments.forEach((entry, index) => {
    const arc = TAU * (entry.weight || 1) / width;
    const mid = angle + arc / 2;
    angles.push(mid);
    context.beginPath();
    context.moveTo(radius, radius);
    context.arc(radius, radius, radius, angle, angle + arc);
    context.closePath();
    context.fillStyle = COLORS[index % COLORS.length];
    context.fill();
    context.lineWidth = 5;
    context.strokeStyle = '#312045';
    context.stroke();
    if (entry.name && arc > 0.085) {
      const fontSize = Math.max(16, Math.min(34, arc * 115));
      const reverse = Math.cos(mid) < -.025;
      context.save();
      context.translate(radius + Math.cos(mid) * radius * .61, radius + Math.sin(mid) * radius * .61);
      context.rotate(mid + (reverse ? Math.PI : 0));
      context.fillStyle = '#261638';
      context.font = `700 ${fontSize}px system-ui, sans-serif`;
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      const chars = Array.from(entry.name);
      context.fillText(chars.length > 21 ? chars.slice(0, 19).join('') + '…' : entry.name, 0, 0, radius * .67);
      context.restore();
    }
    angle += arc;
  });
  return angles;
}

function tickSound() {
  if (!sound) return;
  try {
    audio ||= new AudioContext();
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.frequency.setValueAtTime(550, audio.currentTime);
    oscillator.frequency.exponentialRampToValueAtTime(220, audio.currentTime + .055);
    gain.gain.setValueAtTime(.07, audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(.001, audio.currentTime + .06);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start();
    oscillator.stop(audio.currentTime + .065);
  } catch { /* Audio is optional. */ }
}

function wheel(segments, spin) {
  const key = JSON.stringify([segments, spin?.start, spin?.index]);
  if (key === wheelVersion) return;
  wheelVersion = key;
  cancelAnimationFrame(wheelFrame);
  const entries = segments.length ? segments : Array.from({ length: 8 }, () => ({}));
  const angles = draw(entries);
  const target = spin?.index !== undefined ? ((-Math.PI / 2 - angles[spin.index]) % TAU + TAU) % TAU : .22;
  if (!spin) {
    canvas.style.transform = `rotate(${target}rad)`;
    canvas.dataset.angle = String(target);
    previousSpinStart = undefined;
    return;
  }
  const finishing = spin.index !== undefined;
  const wasSpinning = previousSpinStart === spin.start;
  const replayOnObs = finishing && obs && !wasSpinning && Date.now() - (spin.start - offset) < 12000;
  previousSpinStart = spin.start;
  const starting = wasSpinning ? Number(canvas.dataset.angle) || 0 : .22;
  const clock = finishing ? Date.now() : spin.start - offset;
  const duration = finishing ? (replayOnObs ? SPIN_MS : wasSpinning ? 600 : 0) : SPIN_MS;
  const distance = ((target - starting) % TAU + TAU) % TAU;
  const travel = finishing && !replayOnObs ? distance : TAU * 5 + distance;
  const animateWheel = obs || !reduced.matches;
  let lastTick = -1;
  function animate() {
    const progress = duration ? Math.min(1, Math.max(0, (Date.now() - clock) / duration)) : 1;
    const angle = (starting + travel * (1 - (1 - progress) ** 3)) % TAU;
    const visible = animateWheel ? angle : target;
    canvas.style.transform = `rotate(${visible}rad)`;
    canvas.dataset.angle = String(visible);
    const tick = Math.floor((starting + travel * (1 - (1 - progress) ** 3)) * entries.length / TAU);
    if (lastTick >= 0 && tick !== lastTick && progress > .05) tickSound();
    lastTick = tick;
    if (progress < 1 && animateWheel) wheelFrame = requestAnimationFrame(animate);
  }
  animate();
}

function celebrate(result) {
  if (celebrated === result.id) return;
  celebrated = result.id;
  if (reduced.matches || result.revealAt < initializedAt - 500) return;
  const confetti = $('confetti');
  confetti.replaceChildren(...Array.from({ length: 30 }, (_, i) => {
    const piece = create('i');
    piece.style.cssText = `--x:${i * 3.33}%;--c:${COLORS[i % COLORS.length]};--d:${i % 7 * .058}s;--dx:${(i % 2 ? 1 : -1) * (i % 9 + 2) * 6}px`;
    return piece;
  }));
  setTimeout(() => confetti.replaceChildren(), 2300);
}

function renderStage() {
  const round = data?.round;
  const phase = round?.phase;
  const showPrizes = ['prizeReady', 'prizeSpin', 'done'].includes(phase);
  const spin = (!showPrizes && round?.spin?.stage === 'people') || (showPrizes && round?.spin?.stage === 'prize') ? round.spin : null;
  const publicPrizes = data?.prizes.filter(p => p.stock > 0).map(p => ({ id: p.id, name: p.mystery ? 'Prêmio misterioso' : p.name, weight: p.weight })) || [];
  wheel(spin?.entries || (showPrizes ? publicPrizes : round?.roster.slice(0, 10)) || [], spin);
  $('wheel').setAttribute('aria-label', showPrizes ? 'Roleta dos prêmios' : 'Roleta dos participantes');
  $('people-step').classList.toggle('current', !showPrizes);
  $('prize-step').classList.toggle('current', showPrizes);
  const stageStatus = {
    open: ['As inscrições estão abertas', 'Participe para colocar seu nome na roleta.'],
    closed: ['Tudo pronto para girar', 'O sorteio inclui todos os inscritos.'],
    peopleSpin: ['Quem vai ganhar?', 'Sorteando um participante…'],
    claim: [round?.winner?.name, 'Aguardando a confirmação de presença.'],
    prizeReady: [round?.winner?.name, 'Presença confirmada. É hora de girar os prêmios!'],
    prizeSpin: [round?.winner?.name, 'Qual prêmio vai levar?'],
    done: round?.result?.cancelled ? ['Prêmio cancelado', 'O resultado permanece no histórico.'] : [round?.result?.prize, `${round?.winner?.name} ganhou!`],
    finished: ['Lista encerrada', 'Abra uma nova rodada para receber participantes.'],
    cancelled: ['Rodada cancelada', 'Aguarde a próxima rodada.'],
  };
  const [title, note] = stageStatus[phase] || ['Aguardando o sorteio', 'Os nomes aparecem aqui antes do giro.'];
  const label = $('stage-label');
  const labelKey = JSON.stringify([title, phase, round?.winner?.name]);
  if (label.dataset.key !== labelKey) {
    label.dataset.key = labelKey;
    label.replaceChildren(document.createTextNode(title || ''));
    if (round?.winner && ['claim', 'prizeReady', 'prizeSpin', 'done'].includes(phase)) {
      label.prepend(avatar(round.winner));
    }
  }
  $('stage-note').textContent = note;
  if (round?.result) celebrate(round.result);
}

let publicVersion;
function renderPublic() {
  const key = JSON.stringify([data?.prizes, data?.history]);
  if (key === publicVersion) return;
  publicVersion = key;
  const prizes = data?.prizes.filter(p => p.stock > 0) || [];
  const total = prizes.reduce((sum, p) => sum + p.weight, 0);
  $('prize-list').replaceChildren(...(prizes.length ? prizes.map((prize, i) => {
    const card = create('article', undefined, 'prize');
    card.style.setProperty('--tint', COLORS[i % COLORS.length]);
    const title = create('strong', prize.mystery ? 'Prêmio misterioso' : prize.name);
    title.prepend(create('span', '✦', 'swatch'));
    const chance = (prize.weight / total).toLocaleString('pt-BR', { style: 'percent', maximumFractionDigits: 2 });
    card.append(title, create('span', `${prize.stock} em estoque · ${chance}`, 'muted'));
    return card;
  }) : [create('div', 'Os prêmios da próxima rodada aparecem aqui.', 'empty muted')]));
  const winners = data?.history.slice(0, 12) || [];
  $('history-list').replaceChildren(...(winners.length ? winners.map(entry => {
    const row = create('article', undefined, 'history-row');
    const person = create('div', undefined, 'person');
    const info = create('div');
    info.append(create('strong', entry.person.name), create('span', entry.prize, 'muted'));
    person.append(avatar(entry.person), info);
    row.append(person, create('span', entry.cancelled ? 'Cancelado' : entry.delivered ? 'Entregue' : 'Entrega pendente', 'delivery' + (entry.delivered ? ' done' : '')));
    return row;
  }) : [create('div', 'Os vencedores aparecem aqui depois do primeiro sorteio.', 'empty muted')]));
}

function controlBox(title) {
  const box = create('section', undefined, 'control-box');
  box.append(create('h3', title));
  return box;
}

function field(form, label, key, attributes = {}) {
  const wrapper = create('label', label, attributes.type === 'text' ? 'wide' : '');
  const input = create('input');
  Object.assign(input, { name: key, required: attributes.type !== 'checkbox', ...attributes });
  if (input.type === 'checkbox') wrapper.classList.add('check');
  wrapper.append(input);
  form.append(wrapper);
}

function bindForm(form, action, label) {
  const submit = create('button', label, 'button primary');
  submit.type = 'submit';
  form.append(submit);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(form));
    perform({ ...fields, type: action, mystery: fields.mystery === 'on' }, submit);
  });
}

const run = (label, action, style) => button(label, event => perform(action, event.currentTarget), style);

function renderPanel() {
  if ($('private-panel').hidden || !panelAllowed()) return;
  const round = data?.round;
  const prizes = data?.prizes || [];
  const afterClaim = round?.phase === 'claim' && time(round.claimAt) === '00:00';
  const key = JSON.stringify([round?.phase, round?.id, round?.roster, round?.remaining, afterClaim, prizes, data?.history]);
  if (key === panelVersion) return;
  panelVersion = key;
  const roundBox = controlBox('Rodada');
  const actions = create('div', undefined, 'controls');
  const editable = !round || ['done', 'cancelled', 'finished'].includes(round.phase);
  if (editable) {
    const form = create('form', undefined, 'controls');
    field(form, 'Título', 'name', { type: 'text', maxLength: 60, value: round?.title || 'Hestia Bancas ao vivo' });
    field(form, 'Minutos', 'minutes', { type: 'number', min: 1, max: 120, value: round?.minutes || 5 });
    field(form, 'Prazo (s)', 'claimSeconds', { type: 'number', min: 10, max: 180, value: round?.claimSeconds || 25 });
    field(form, 'Vitórias de pausa', 'cooldown', { type: 'number', min: 0, max: 10, value: round?.cooldown || 2 });
    bindForm(form, 'open', 'Abrir rodada');
    roundBox.append(form, create('p', 'Exemplo: com pausa 2, quem ganhou fica fora dos próximos dois prêmios. Cada conta participa uma vez por rodada.', 'muted note'));
    if (round?.phase === 'done' && round.remaining > 0 && prizes.some(p => p.stock > 0)) {
      roundBox.append(run(`Sortear outra pessoa (${round.remaining} restantes)`, { type: 'spinPeople' }, 'primary'));
      roundBox.append(create('p', 'Usa os mesmos inscritos. Quem já ganhou nesta rodada sai da lista; o próximo prêmio será girado depois da confirmação.', 'muted note'));
    }
    if (round?.phase === 'done') roundBox.append(run('Encerrar lista desta rodada', { type: 'finish' }, 'quiet'));
  } else {
    roundBox.append(create('p', `${round.title} · ${round.count} inscritos`, 'muted'));
    if (round.phase === 'open') actions.append(run('Fechar inscrições', { type: 'close' }, 'primary'));
    if (round.phase === 'closed' || afterClaim) actions.append(run(afterClaim ? 'Sortear outra pessoa' : 'Girar participantes', { type: 'spinPeople' }, 'primary'));
    if (round.phase === 'claim' && !afterClaim) {
      if (demo) actions.append(run('Simular confirmação', { type: 'confirmDemo' }, 'primary'));
      else roundBox.append(create('p', 'Aguardando o vencedor clicar em “Estou aqui!”.', 'muted note'));
    }
    if (round.phase === 'prizeReady') actions.append(run('Girar prêmios', { type: 'spinPrize' }, 'primary'));
    if (['open', 'closed', 'claim', 'prizeReady'].includes(round.phase)) actions.append(run('Cancelar rodada', { type: 'cancel' }, 'quiet danger'));
    roundBox.append(actions);
    if (round.roster.length) {
      const details = create('details');
      details.append(create('summary', 'Ver participantes'));
      const list = create('ul', undefined, 'roster');
      list.append(...round.roster.map(p => create('li', p.name)));
      details.append(list);
      roundBox.append(details);
    }
  }

  const prizeBox = controlBox('Prêmios');
  if (editable) {
    const form = create('form', undefined, 'controls');
    field(form, 'Nome', 'name', { type: 'text', maxLength: 60, placeholder: 'Ex.: VIP no Minecraft' });
    field(form, 'Estoque', 'stock', { type: 'number', min: 1, max: 99, value: 1 });
    field(form, 'Peso', 'weight', { type: 'number', min: 1, max: 100, value: 1 });
    field(form, 'Mistério', 'mystery', { type: 'checkbox' });
    bindForm(form, 'addPrize', 'Adicionar');
    prizeBox.append(form, create('p', 'Quanto maior o peso, maior a chance. Você pode ocultar o nome até o resultado.', 'muted note'));
  }
  const prizeList = create('div', undefined, 'panel-prizes');
  for (const p of prizes) {
    const row = create('div', undefined, 'manage-row');
    row.append(create('span', `${p.name} · ${p.stock} em estoque${p.mystery ? ' · mistério' : ''}`));
    if (editable) row.append(run('Remover', { type: 'removePrize', id: p.id }, 'quiet danger'));
    prizeList.append(row);
  }
  if (prizes.length) prizeBox.append(prizeList);

  const obsBox = controlBox('Tela para o OBS');
  const overlay = new URL(location.pathname, location.origin);
  overlay.searchParams.set('obs', '1');
  if (demo) overlay.searchParams.set('demo', '1');
  const openOverlay = create('a', 'Abrir tela do OBS', 'button');
  openOverlay.href = overlay.href;
  openOverlay.target = '_blank';
  openOverlay.rel = 'noopener';
  const copy = button('Copiar link', async () => {
    try { await navigator.clipboard.writeText(overlay.href); toast('Link do OBS copiado.'); }
    catch { $('panel-error').textContent = overlay.href; }
  });
  const obsActions = create('div', undefined, 'controls');
  obsActions.append(openOverlay, copy);
  obsBox.append(obsActions, create('p', demo ? 'No teste, use outra aba deste navegador. Ao vivo, a tela do OBS usa a lista compartilhada.' : 'Cole o link em uma fonte Navegador do OBS.', 'muted note'));

  const sections = [roundBox, prizeBox, obsBox];
  const deliveries = data?.history.slice(0, 20) || [];
  if (deliveries.length) {
    const deliveryBox = controlBox('Entregas e resultados');
    for (const h of deliveries) {
      const row = create('div', undefined, 'manage-row');
      row.append(create('span', `${h.person.name} · ${h.prize} · ${h.cancelled ? 'Cancelado' : h.delivered ? 'Entregue' : 'Pendente'}`));
      const controls = create('div', undefined, 'delivery-actions');
      if (h.delivered && !h.cancelled) controls.append(run('Reabrir entrega', { type: 'reopenDelivery', id: h.id }, 'quiet'));
      if (!h.delivered && !h.cancelled) {
        controls.append(run('Marcar entregue', { type: 'deliver', id: h.id }, 'quiet'));
        controls.append(button('Cancelar prêmio', event => {
          if (confirm(`Cancelar o prêmio de ${h.person.name}? O histórico mostrará o cancelamento.`)) perform({ type: 'cancelDelivery', id: h.id }, event.currentTarget);
        }, 'quiet danger'));
      }
      row.append(controls);
      deliveryBox.append(row);
    }
    sections.push(deliveryBox);
  }
  if (demo) sections.push(button('Reiniciar demonstração', () => {
    localStorage.setItem(demoKey, JSON.stringify(demoState()));
    refresh();
  }, 'quiet'));
  $('panel-content').replaceChildren(...sections);
}

function renderRoute() {
  const requested = location.hash === '#painel';
  const active = requested && panelAllowed();
  const page = active ? 'painel' : ['premios', 'historico'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'inicio';
  const panel = $('private-panel');
  const entering = active && panel.hidden;
  panel.hidden = !active;
  $('public-view').hidden = active;
  $('inicio').hidden = page !== 'inicio';
  document.querySelector('.flow-strip').hidden = page !== 'inicio';
  $('premios').hidden = page !== 'premios';
  $('historico').hidden = page !== 'historico';
  if (page !== currentRoute) {
    currentRoute = page;
    if (page !== 'painel') scrollTo(0, 0);
  }
  if (!active) {
    $('panel-content').replaceChildren();
    panelVersion = undefined;
  }
  if (entering) {
    $('panel-kicker').textContent = demo ? 'DEMONSTRAÇÃO LOCAL' : '@HESTIAFPS_';
    $('panel-error').textContent = '';
    $('panel-title').focus();
  }
  if (requested && !active && data && (!session || data.viewer)) {
    history.replaceState(null, '', location.pathname + location.search + '#inicio');
  }
  updateTab();
}

function render() {
  renderRoute();
  renderRound();
  renderStage();
  if (!obs) {
    renderPublic();
    renderPanel();
  }
}

function updateTab() {
  const active = currentRoute || 'inicio';
  for (const link of document.querySelectorAll('[data-tab]')) {
    if (link.dataset.tab === active) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  }
}

$('sound').addEventListener('click', () => {
  sound = !sound;
  if (sound) {
    try { audio ||= new AudioContext(); audio.resume().catch(() => {}); } catch { sound = false; }
  }
  $('sound').textContent = sound ? 'Som ligado' : 'Som desligado';
  $('sound').setAttribute('aria-pressed', String(sound));
  tickSound();
});
$('auth').addEventListener('click', () => (demo ? demoProfile : data?.viewer) ? logout() : login());
$('hero-auth').addEventListener('click', login);
$('join').addEventListener('click', event => {
  if (!(demo ? demoProfile : data?.viewer)) return login();
  perform({ type: data.round?.canClaim ? 'claim' : 'join' }, event.currentTarget);
});
addEventListener('hashchange', render);
if (demo) addEventListener('storage', event => { if (event.key === demoKey) refresh(); });
updateTab();
authReturn().then(refresh);
if (demo || api) setInterval(refresh, demo ? 500 : obs ? 2000 : 3500);
setInterval(() => { if (data) { renderRound(); renderPanel(); } }, 500);
