import { API_URL } from './config.js';
import { COLORS, DEMO_USER, SPIN_MS, ajustaRelogio, command, demoState, emptyState, snapshot, spinAngle, spinProgress, wheelTarget } from './engine.js?v=aviso-1';
import { dynamicsCommand, dynamicsSnapshot, settleDynamics } from './dynamics.js?v=aviso-1';
import { mountDynamics } from './dynamics-ui.js?v=aviso-1';

const $ = (id) => document.getElementById(id);
const api = API_URL.trim().replace(/\/+$/, '');
const params = new URLSearchParams(location.search);
const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
const demo = local && params.get('demo') === '1';
const obs = params.get('obs') === '1';
const chaveObs = (params.get('chave') || '').slice(0, 64);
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
let offset = null;
let panelVersion;
let panelCategory = 'rodada';
let windowError;
let demoProfile = demo && sessionStorage.getItem(demoProfileKey) === 'yes';
let session = api ? sessionStorage.getItem(sessionKey) : null;
let requestVersion = 0;
let mutating = false;
let wheelVersion;
let wheelFrame = 0;
let revealTimer;
let celebrated;
let audio;
let sound = !demo && obs && new URLSearchParams(location.search).get('som') === '1';
let toastTimer;
let currentRoute;
let wheelRevealUntil = 0;
let giroLivre = '';
let revealSpinKey;
let historyQuery = '';
let historyLimit = 20;

document.body.classList.toggle('obs', obs);
$('mode-label').textContent = demo ? 'Demonstração · Dados de exemplo' : 'Participação gratuita';
$('demo-link').hidden = !local || demo;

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

// Visão da demonstração local: as roletas e as dinâmicas no mesmo navegador.
function demoSnapshot(state = loadDemo()) {
  const actor = demoActor();
  settleDynamics(state, Date.now());
  localStorage.setItem(demoKey, JSON.stringify(state));
  const view = snapshot(state, actor);
  view.dynamics = dynamicsSnapshot(state, actor, Date.now(), chaveObs);
  if (actor?.admin) {
    view.bot = { appId: '', guildId: '', canalAvisos: '', comandosEm: 0, temChavePublica: false, temToken: false, pronto: false };
  }
  // No teste a aba da IA mostra um exemplo, só para dar para ver o formato.
  // As chaves de verdade moram no Worker e nunca passam pelo navegador.
  if (actor?.admin) {
    view.ia = {
      max: 5, ultimoErro: '', demo: true,
      config: { endpoint: 'https://api.groq.com/openai/v1/chat/completions', modelo: 'llama-3.3-70b-versatile' },
      provedores: [
        { id: 'groq', nome: 'Groq' }, { id: 'gemini', nome: 'Google Gemini' },
        { id: 'openai', nome: 'OpenAI' }, { id: 'outro', nome: 'Outro (endereço livre)' },
      ],
      chaves: [
        { posicao: 1, fim: '••••a1b2', provedor: 'groq', provedorNome: 'Groq', livre: true, descansaAte: 0, motivo: '', usos: 48 },
        { posicao: 2, fim: '••••c3d4', provedor: 'gemini', provedorNome: 'Google Gemini', livre: false, descansaAte: Date.now() + 42000, motivo: 'limite', usos: 51 },
        { posicao: 3, fim: '••••e5f6', provedor: 'groq', provedorNome: 'Groq', livre: true, descansaAte: 0, motivo: '', usos: 12 },
        { posicao: 4, fim: '••••', provedor: 'groq', provedorNome: 'Groq', livre: true, descansaAte: 0, motivo: '', usos: 0 },
        { posicao: 5, fim: '••••', provedor: 'groq', provedorNome: 'Groq', livre: true, descansaAte: 0, motivo: '', usos: 0 },
      ],
    };
  }
  return view;
}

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
  offset = ajustaRelogio(offset, next.serverTime);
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
    const next = demo ? demoSnapshot()
      : api ? await call('/state' + (obs && chaveObs ? '?chave=' + encodeURIComponent(chaveObs) : ''))
      : snapshot(emptyState(), null);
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
      // A IA vive só no Worker, então no teste não há o que salvar.
      if (action.type.startsWith('ia:') || action.type.startsWith('bot:')
        || action.type.startsWith('vinculo:') || action.type.startsWith('bolao:')) {
        toast('No perfil de teste nada disso é salvo.');
        mutating = false;
        if (trigger) trigger.disabled = false;
        return;
      }
      if (action.type.startsWith('dyn:')) dynamicsCommand(state, action, demoActor() || DEMO_USER, Date.now());
      else command(state, action, mockAdmin);
      localStorage.setItem(demoKey, JSON.stringify(state));
      next = demoSnapshot(state);
    } else {
      next = await call('/action', action);
    }
    if (version === requestVersion) update(next);
    if (action.type === 'spinPeople' || action.type === 'spinPrize') {
      location.hash = 'inicio';
      renderRoute();
      $('stage').scrollIntoView({ behavior: reduced.matches ? 'auto' : 'smooth', block: 'nearest' });
    }
    if (action.type === 'join') toast('Inscrição enviada para análise. Aguarde a aprovação da Hestia.');
    if (action.type === 'claim') toast('Presença confirmada. Aguarde a roleta dos prêmios!');
    if (action.type === 'saveContact') toast('E-mail recebido. A Hestia já pode preparar sua entrega.');
    if (action.type === 'setDeliveryContact') toast('Dados da entrega atualizados.');
    if (action.type === 'bot:comandos') toast('Comandos registrados no Discord. Fecha e abre o Discord para eles aparecerem.');
    if (action.type === 'bot:config') toast('Dados do bot salvos.');
    if (action.type === 'ia:chaves') toast('Chaves da IA salvas.');
    if (action.type === 'ia:config') toast('Provedor da IA salvo.');
    if (action.type === 'vinculo:confirmar') toast('Discord vinculado! Agora o cargo do prêmio chega sozinho.');
    if (action.type === 'vinculo:remover') toast('Vínculo desfeito.');
    if (action.type === 'bolao:palpitar') toast('Palpite enviado! Agora é esperar as lutas.');
    if (action.type === 'bolao:editar') toast('Bolão renomeado.');
    if (action.type === 'bolao:apagar') toast('Bolão apagado.');
  } catch (error) {
    // A linha de erro fica no topo do painel, e o painel é comprido: no
    // celular, quem está lá embaixo não vê nada acontecer. O aviso flutuante
    // aparece onde a pessoa estiver olhando, então vai sempre, junto.
    if (!$('private-panel').hidden) $('panel-error').textContent = error.message;
    toast(error.message);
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
    if (hash.get('chat') === 'pending') toast('Conexão com o chat solicitada. Aguarde a confirmação da Twitch no painel.');
    if (hash.get('chat') === 'error') toast('O login funcionou, mas o chat não foi conectado. Tente novamente no painel.');
  } catch {
    toast('O login não foi concluído. Tente entrar com a Twitch novamente.');
  }
}

async function login(chat = false) {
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
    location.assign(api + '/login?' + new URLSearchParams({ challenge: toHex(new Uint8Array(hashed)), ...(chat === true ? { chat: '1' } : {}) }));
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
  const seconds = Math.max(0, Math.ceil((end - Date.now() - (offset || 0)) / 1000));
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

function renderRound() {
  const r = data?.round;
  const viewer = demo ? demoProfile : Boolean(data?.viewer);
  const labels = { open: 'Inscrições abertas', closed: 'Inscrições encerradas', peopleSpin: 'Sorteando participante', claim: 'Confirmação de presença', prizeReady: 'Vencedor confirmado', prizeSpin: 'Sorteando prêmio', done: 'Prêmio sorteado', finished: 'Lista encerrada', cancelled: 'Rodada cancelada' };
  $('round-status').textContent = windowError || (r ? labels[r.phase] : 'Aguardando a próxima rodada');
  $('round-title').textContent = r?.title || 'Sorteio da live';
  $('round-meta').textContent = r ? `${r.count} ${r.count === 1 ? 'participante' : 'participantes'}` : 'Inscrições liberadas pelo apresentador.';
  const goal = data?.settings?.goal || 0;
  $('goal').hidden = !goal;
  $('goal-progress').hidden = !goal;
  if (goal) {
    $('goal').textContent = `Meta da live: ${r?.count || 0} / ${goal} participantes`;
    $('goal-progress').value = Math.min(r?.count || 0, goal);
    $('goal-progress').max = goal;
  }
  $('countdown').textContent = r?.phase === 'open' ? time(r.endAt) : r?.phase === 'claim' ? time(r.claimAt) : '';
  const canClaim = r?.canClaim && time(r.claimAt) !== '00:00';
  $('join').textContent = canClaim ? 'Estou aqui!' : r?.participantStatus === 'pending' ? 'Inscrição em análise' : r?.participantStatus === 'rejected' ? 'Inscrição não aprovada' : r?.queuePosition ? `Fila de reserva · posição ${r.queuePosition}` : r?.joined ? 'Participação aprovada' : 'Solicitar participação';
  $('join').hidden = !viewer;
  $('join-note').hidden = !viewer;
  $('join').disabled = Boolean(windowError || (!canClaim && (r?.phase !== 'open' || r?.participantStatus !== 'none' || time(r.endAt) === '00:00')));
  $('leave').hidden = !viewer || r?.phase !== 'open' || !['pending', 'approved', 'waiting'].includes(r?.participantStatus);
  $('join-note').textContent = canClaim ? (data?.chatEnabled ? 'Escreva qualquer mensagem no chat da hestiafps_ ou clique em “Estou aqui!”.' : 'Confirme sua presença para liberar a roleta dos prêmios.') : 'Uma solicitação por conta. A apresentadora analisa antes do sorteio.';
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
  context.clearRect(0, 0, size, size);
  segments.forEach((entry, index) => {
    const arc = TAU * (entry.weight || 1) / width;
    const mid = angle + arc / 2;
    context.beginPath();
    context.moveTo(radius, radius);
    context.arc(radius, radius, radius, angle, angle + arc);
    context.closePath();
    context.fillStyle = COLORS[index % COLORS.length];
    context.fill();
    context.lineWidth = segments.length > 100 ? .7 : segments.length > 30 ? 2 : 5;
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

function victorySound() {
  if (!sound) return;
  try {
    audio ||= new AudioContext();
    for (const [delay, frequency] of [[0, 523], [.14, 659], [.29, 784]]) {
      const voice = audio.createOscillator();
      const volume = audio.createGain();
      voice.frequency.value = frequency;
      volume.gain.setValueAtTime(.045, audio.currentTime + delay);
      volume.gain.exponentialRampToValueAtTime(.001, audio.currentTime + delay + .24);
      voice.connect(volume).connect(audio.destination);
      voice.start(audio.currentTime + delay);
      voice.stop(audio.currentTime + delay + .25);
    }
  } catch { /* Som opcional. */ }
}

function wheel(segments, spin) {
  const key = JSON.stringify([segments, spin?.start, spin?.index]);
  if (key === wheelVersion) return Date.now() < wheelRevealUntil;
  wheelVersion = key;
  cancelAnimationFrame(wheelFrame);
  const entries = segments.length ? segments : Array.from({ length: 8 }, () => ({}));
  draw(entries);
  const target = spin?.index !== undefined ? wheelTarget(entries, spin.index) : .22;
  if (!spin) {
    canvas.style.transform = `rotate(${target}rad)`;
    canvas.dataset.angle = String(target);
    wheelRevealUntil = 0;
    return false;
  }
  const hasTarget = Number.isInteger(spin.index) && spin.index >= 0 && spin.index < entries.length;
  const clock = Date.now();
  const elapsed = clock - (spin.start - (offset || 0));
  const playSpin = hasTarget && (elapsed < SPIN_MS || obs && elapsed < 12000);
  const starting = Number(canvas.dataset.angle) || .22;
  const startClock = playSpin ? clock : clock - SPIN_MS;
  const animateWheel = obs || !reduced.matches;
  if (!hasTarget) giroLivre = String(spin.start);

  // Quem assiste só recebe o resultado quando a roda já parou, então até aqui
  // ela girava solta. Sem este trecho a chegada do índice teleporta a roda
  // para o vencedor num quadro só; com ele a roda encosta no lugar.
  if (hasTarget && !playSpin && animateWheel && giroLivre === String(spin.start)) {
    giroLivre = '';
    const comeco = Date.now();
    let volta = ((target - starting) % TAU + TAU) % TAU;
    // Distância curta demais vira um tranco seco: dá uma volta inteira antes.
    if (volta < 1.2) volta += TAU;
    const duracao = Math.round(Math.min(1300, Math.max(620, volta / 0.0042)));
    wheelRevealUntil = comeco + duracao;
    revealSpinKey = String(spin.start);
    setTimeout(() => { if (revealSpinKey === String(spin.start)) renderStage(); }, duracao + 50);
    const encosta = () => {
      const t = Math.min(1, (Date.now() - comeco) / duracao);
      const suave = 1 - (1 - t) ** 2;
      const visivel = starting + volta * suave;
      canvas.style.transform = `rotate(${visivel}rad)`;
      canvas.dataset.angle = String(((visivel % TAU) + TAU) % TAU);
      if (t < 1) wheelFrame = requestAnimationFrame(encosta);
    };
    encosta();
    return true;
  }
  if (playSpin && animateWheel) {
    wheelRevealUntil = startClock + SPIN_MS;
    revealSpinKey = String(spin.start);
    setTimeout(() => { if (revealSpinKey === String(spin.start)) renderStage(); }, wheelRevealUntil - clock + 50);
  } else wheelRevealUntil = 0;
  let lastTick = -1;
  function animate() {
    const elapsed = Date.now() - startClock;
    const progress = spinProgress(elapsed);
    const angle = hasTarget ? spinAngle(entries, spin.index, starting, elapsed) :
      starting + Math.max(0, elapsed) * TAU * 3 / SPIN_MS;
    const visible = animateWheel && hasTarget ? angle : hasTarget ? target : angle;
    canvas.style.transform = `rotate(${visible}rad)`;
    canvas.dataset.angle = String(((visible % TAU) + TAU) % TAU);
    const tick = Math.floor(visible * Math.min(entries.length, 24) / TAU);
    if (lastTick >= 0 && tick !== lastTick && progress > .05 && progress < .95) tickSound();
    lastTick = tick;
    if ((!hasTarget || progress < 1) && animateWheel) wheelFrame = requestAnimationFrame(animate);
  }
  animate();
  return Date.now() < wheelRevealUntil;
}

function celebrate(result) {
  if (celebrated === result.id) return;
  celebrated = result.id;
  if (reduced.matches || result.revealAt < initializedAt - 500) return;
  victorySound();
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
  const revealing = wheel(spin?.entries || (showPrizes ? publicPrizes : round?.roster) || [], spin);
  $('wheel').setAttribute('aria-label', showPrizes ? 'Roleta dos prêmios' : 'Roleta dos participantes');
  $('people-step').classList.toggle('current', !showPrizes);
  $('prize-step').classList.toggle('current', showPrizes);
  const stageStatus = {
    open: ['As inscrições estão abertas', 'Participe para colocar seu nome na roleta.'],
    closed: ['Tudo pronto para girar', 'O sorteio inclui todos os inscritos.'],
    peopleSpin: ['Quem vai ganhar?', 'Sorteando um participante…'],
    claim: revealing ? ['Quem vai ganhar?', 'A roleta está desacelerando.'] : [round?.winner?.name, `${data?.chatEnabled ? 'Mande qualquer mensagem no chat da hestiafps_ ou confirme no site. ' : ''}Tempo: ${time(round?.claimAt)}.`],
    prizeReady: [round?.winner?.name, round?.confirmation === 'chat' ? 'Presença confirmada pelo chat! É hora de girar os prêmios.' : 'Presença confirmada. É hora de girar os prêmios!'],
    prizeSpin: [round?.winner?.name, 'Qual prêmio vai levar?'],
    done: revealing ? [round?.winner?.name, 'Finalizando a roleta dos prêmios…'] : round?.result?.cancelled ? ['Prêmio cancelado', 'O resultado permanece no histórico.'] : [round?.result?.prize, `${round?.winner?.name} ganhou!`],
    finished: ['Lista encerrada', 'Abra uma nova rodada para receber participantes.'],
    cancelled: ['Rodada cancelada', 'Aguarde a próxima rodada.'],
  };
  const [title, note] = stageStatus[phase] || ['Aguardando o sorteio', 'Os nomes aparecem aqui antes do giro.'];
  const label = $('stage-label');
  const labelKey = JSON.stringify([title, phase, round?.winner?.name]);
  if (label.dataset.key !== labelKey) {
    label.dataset.key = labelKey;
    label.replaceChildren(document.createTextNode(title || ''));
    if (round?.winner && !(phase === 'claim' && revealing) && ['claim', 'prizeReady', 'prizeSpin', 'done'].includes(phase)) {
      label.prepend(avatar(round.winner));
    }
  }
  const contactNeeded = data?.myDeliveries?.some(entry => entry.id === round?.result?.id && entry.platform && !entry.contactEmail);
  $('stage-note').textContent = contactNeeded
    ? `Prêmio confirmado! Envie o e-mail da plataforma pelo formulário abaixo${data?.chatEnabled ? ' ou no chat da Twitch' : ''}.`
    : note;
  if (round?.result && !revealing) celebrate(round.result);
}

let rosterVersion;
function renderRoster() {
  const round = data?.round;
  const names = round?.roster || [];
  const key = JSON.stringify([round?.id, names]);
  if (key === rosterVersion) return;
  rosterVersion = key;
  $('participant-details').hidden = !names.length;
  $('participants-summary').textContent = `Ver todos os ${names.length} participantes aprovados`;
  $('participant-list').replaceChildren(...names.map(person => create('span', person.name)));
}

let publicVersion;
function renderPublic() {
  document.body.dataset.theme = data?.settings?.theme || 'neon';
  const key = JSON.stringify([data?.prizes, data?.history, historyQuery, historyLimit]);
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
  const matching = (data?.history || []).filter(entry =>
    `${entry.person.name} ${entry.prize}`.toLocaleLowerCase('pt-BR').includes(historyQuery.toLocaleLowerCase('pt-BR')));
  const winners = matching.slice(0, historyLimit);
  $('history-more').hidden = matching.length <= historyLimit;
  $('history-list').replaceChildren(...(winners.length ? winners.map(entry => {
    const row = create('article', undefined, 'history-row');
    const person = create('div', undefined, 'person');
    const info = create('div');
    info.append(create('strong', entry.person.name), create('span', entry.prize, 'muted'));
    person.append(avatar(entry.person), info);
    row.append(person);
    return row;
  }) : [create('div', historyQuery ? 'Nenhum vencedor corresponde à busca.' : 'A Hestia ainda não publicou vencedores no histórico.', 'empty muted')]));
}

// As escolhas em curso vivem aqui até a pessoa salvar, para ela poder tocar
// nas lutas na ordem que quiser sem mandar um pedido por toque.
let perfilVersion;
function renderPerfil() {
  const p = data?.perfil;
  const chave = JSON.stringify([p, data?.ranking]);
  if (chave === perfilVersion) return;
  perfilVersion = chave;
  const corpo = $('perfil-corpo');
  if (!p) { corpo.replaceChildren(); return; }

  const n = p.nivel;
  $('perfil-resumo').textContent = n.nivel
    ? `Nível ${n.nivel} · ${n.titulo}`
    : 'Fala no chat da live que o seu nível começa a contar.';

  // Topo: quem é, que nível e quanto falta para o próximo.
  const topo = create('div', undefined, 'perfil-topo');
  if (p.avatar) {
    const foto = create('img');
    foto.src = p.avatar;
    foto.alt = '';
    topo.append(foto);
  }
  const lado = create('div', undefined, 'perfil-nivel');
  lado.append(create('strong', p.nome || p.login || 'você'));
  const barra = create('div', undefined, 'perfil-barra');
  const cheio = create('span');
  cheio.style.width = n.progresso + '%';
  barra.append(cheio);
  lado.append(barra);
  lado.append(create('span', n.proximo
    ? `${n.mensagens} mensagens no chat · faltam ${n.falta} para o nível ${n.proximo.nivel}`
    : `${n.mensagens} mensagens no chat · nível máximo`, 'muted note'));
  topo.append(lado);

  // Números grandes: é o que a pessoa abre o perfil para ver.
  const numeros = create('div', undefined, 'perfil-numeros');
  const num = (valor, rotulo) => {
    const cx = create('div', undefined, 'perfil-num');
    cx.append(create('b', String(valor)), create('span', rotulo));
    return cx;
  };
  numeros.append(num(p.bancas, p.bancas === 1 ? 'banca ganha' : 'bancas ganhas'));
  numeros.append(num(n.nivel, 'nível'));
  if (p.bolao) numeros.append(num(`${p.bolao.acertos}/${p.bolao.decididas}`, 'acertos no bolão'));

  corpo.replaceChildren(topo, numeros);

  // Situação de agora, que muda durante a live.
  const avisos = [];
  if (p.naRodada) avisos.push('Você está na rodada de agora.');
  if (p.bolao) {
    avisos.push(p.bolao.vivo
      ? `No ${p.bolao.titulo}, você ainda não errou nenhuma.`
      : `No ${p.bolao.titulo}: ${p.bolao.acertos} certas, ${p.bolao.erros} erradas.`);
  }
  if (!p.discordLigado) avisos.push('Discord não vinculado. Manda /vincular no servidor para receber cargo quando ganhar.');
  for (const texto of avisos) corpo.append(create('p', texto, 'muted note'));

  if (p.premios.length) {
    const lista = create('div', undefined, 'perfil-lista');
    lista.append(create('h3', 'Seus prêmios'));
    for (const premio of p.premios) {
      const linha = create('div', undefined, 'manage-row');
      linha.append(create('span', premio.prize || 'prêmio'),
        create('span', premio.entregue ? 'entregue' : 'a caminho',
          premio.entregue ? 'muted' : 'delivery'));
      lista.append(linha);
    }
    corpo.append(lista);
  }

  const rank = data?.ranking || [];
  if (rank.length) {
    const lista = create('div', undefined, 'perfil-lista');
    lista.append(create('h3', 'Quem mais aparece na live'));
    for (const r of rank) {
      const linha = create('div', undefined, 'manage-row');
      const nome = create('span', `${r.posicao}. ${r.nome}`);
      if (data?.viewer && String(r.id) === String(data.viewer.id)) nome.className = 'rank-eu';
      linha.append(nome, create('span', `nível ${r.nivel} · ${r.titulo}`, 'muted'));
      lista.append(linha);
    }
    corpo.append(lista);
  }
}

let bolaoEscolhas = null;
let bolaoVersion;

function renderBolao() {
  const b = data?.bolao;
  const chave = JSON.stringify([b, bolaoEscolhas]);
  if (chave === bolaoVersion) return;
  bolaoVersion = chave;
  const caixa = $('bolao-card');
  if (!b) { caixa.replaceChildren(); return; }

  // Já palpitou: a tela vira só leitura. É um envio por pessoa.
  const jaPalpitou = Boolean(b.meuPalpite);
  if (!bolaoEscolhas) bolaoEscolhas = { ...(b.meuPalpite || {}) };
  const travado = jaPalpitou || !b.aberto;
  const decidido = b.lutas.some(l => l.resultado);
  const quando = b.quando ? new Date(b.quando).toLocaleString('pt-BR',
    { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
  $('bolao-resumo').textContent = [
    b.titulo,
    quando && ('começa ' + quando),
    b.premio && ('vale ' + b.premio),
    b.aberto ? 'palpites abertos' : 'palpites fechados',
    `${b.participantes} ${b.participantes === 1 ? 'palpite' : 'palpites'}`,
  ].filter(Boolean).join(' · ');

  const lista = create('div', undefined, 'bolao-lista');
  for (const luta of b.lutas) {
    const linha = create('div', undefined, 'bolao-luta');
    linha.append(create('span', String(luta.n), 'bolao-n'));
    for (const [valor, nome] of [[1, luta.a], [2, luta.c]]) {
      const alvo = create('button', nome, 'bolao-escolha');
      alvo.type = 'button';
      const escolhido = bolaoEscolhas[luta.id] === valor;
      alvo.setAttribute('aria-pressed', escolhido ? 'true' : 'false');
      alvo.setAttribute('aria-label', `Luta ${luta.n}: ${nome}`);
      if (luta.resultado) {
        alvo.classList.add(luta.resultado === valor ? 'ganhou' : 'perdeu');
      }
      if (travado) alvo.disabled = true;
      alvo.addEventListener('click', () => {
        // Tocar de novo no mesmo tira a escolha, que é como a pessoa conserta
        // sem ter que recarregar a página.
        bolaoEscolhas[luta.id] = escolhido ? undefined : valor;
        if (!bolaoEscolhas[luta.id]) delete bolaoEscolhas[luta.id];
        bolaoVersion = undefined;
        renderBolao();
      });
      linha.append(alvo);
    }
    lista.append(linha);
  }

  const rodape = create('div', undefined, 'bolao-rodape');
  const quantas = Object.keys(bolaoEscolhas).length;
  if (jaPalpitou) {
    rodape.append(create('span',
      decidido ? 'seu palpite está marcado · em verde, quem ganhou'
        : 'palpite enviado. É um só por pessoa, não dá para trocar.', 'muted note'));
  } else if (b.aberto) {
    const salvar = button(
      quantas === b.lutas.length ? 'Enviar palpite' : `Enviar (${quantas} de ${b.lutas.length})`,
      (e) => {
        // Não dá para desfazer: avisa antes, não depois.
        const faltando = b.lutas.length - quantas;
        const recado = faltando
          ? `Faltam ${faltando} luta(s). Enviando assim, você não concorre ao prêmio, e não dá para trocar depois. Enviar?`
          : 'O palpite é um só e não dá para trocar depois. Enviar?';
        if (!confirm(recado)) return;
        perform({ type: 'bolao:palpitar', escolhas: bolaoEscolhas }, e.currentTarget);
      },
      'primary');
    salvar.disabled = quantas === 0;
    rodape.append(salvar);
    rodape.append(create('span',
      'um envio por pessoa · só quem acerta todas leva o prêmio', 'muted note'));
  } else if (decidido) {
    rodape.append(create('span', 'em verde, quem ganhou', 'muted note'));
  } else {
    rodape.append(create('span', 'os palpites fecharam, agora é esperar', 'muted note'));
  }
  caixa.replaceChildren(lista, rodape);
}

let deliveryContactVersion;
function renderDeliveryContacts() {
  const items = data?.myDeliveries || [];
  const key = JSON.stringify(items);
  if (key === deliveryContactVersion) return;
  deliveryContactVersion = key;
  $('my-deliveries-list').replaceChildren(...items.map(entry => {
    const card = create('article', undefined, 'contact-card');
    card.append(create('strong', entry.prize), create('span',
      entry.platform ? `Plataforma: ${entry.platform}` : 'Aguarde a Hestia informar a plataforma.', 'muted'));
    if (entry.contactEmail) card.append(create('p', `E-mail salvo: ${entry.contactEmail} · ${entry.contactProvider || 'Outro provedor'}`, 'contact-saved'));
    if (entry.platform) {
      const form = create('form', undefined, 'contact-form');
      const label = create('label', `E-mail da conta na ${entry.platform}`);
      const input = create('input');
      Object.assign(input, { type: 'text', inputMode: 'email', name: 'email', required: true, maxLength: 254,
        autocomplete: 'email', spellcheck: false, placeholder: 'voce@exemplo.com', value: entry.contactEmail || '' });
      label.append(input);
      const submit = create('button', entry.contactEmail ? 'Atualizar e-mail' : 'Enviar e-mail', 'button primary');
      submit.type = 'submit';
      form.append(label, submit);
      form.addEventListener('submit', event => {
        event.preventDefault();
        perform({ type: 'saveContact', id: entry.id, email: input.value }, submit);
      });
      card.append(form, create('p', data?.chatEnabled
        ? 'Você também pode mandar o e-mail no chat da Twitch até 30 minutos depois do resultado. Use a mesma conta que ganhou.'
        : 'A confirmação automática pelo chat está desligada. Envie pelo formulário ou fale com a Hestia.', 'muted note'));
    }
    return card;
  }));
}

function controlBox(title) {
  const box = create('section', undefined, 'control-box');
  box.append(create('h3', title));
  return box;
}

function renderMyReferrals() {
  $('my-referrals').hidden = obs || currentRoute !== 'inicio' || !data?.viewer;
  if (!data?.viewer || obs) return;
  const total = data.myReferralCount || 0;
  $('my-referrals-count').textContent = `${total} ${total === 1 ? 'pessoa indicada' : 'pessoas indicadas'}`;
  $('my-referrals-note').textContent = data.myReferrer
    ? `Você disse que veio por @${data.myReferrer.login}. ${data.referralsEnabled ? 'Para indicar alguém, peça que ela escreva no chat: vim pelo @seu_login.' : 'Novas indicações estão pausadas.'}`
    : data.referralsEnabled
      ? 'Para indicar alguém, peça que ela escreva no chat da hestiafps_: vim pelo @seu_login. Cada conta conta uma vez.'
      : 'Novas indicações estão pausadas. Seu total anterior continua salvo.';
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
  const key = JSON.stringify([round?.phase, round?.id, round?.roster, round?.pending, round?.rejected, round?.remaining, round?.waitingCount, afterClaim, prizes, data?.history, data?.settings, data?.chatStatus, data?.referralsPaused, data?.referralTotal, data?.referralRanking, data?.referralRecords, dynamics.adminKey(data)]);
  if (key === panelVersion) return;
  panelVersion = key;
  const roundBox = controlBox('Rodada');
  const participantBox = controlBox('Participantes');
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
    roundBox.append(create('p', `${round.title} · ${round.count} aprovados · ${round.pendingCount || 0} em análise`, 'muted'));
    if (round.phase === 'open') actions.append(run('Fechar inscrições', { type: 'close' }, 'primary'));
    if (round.phase === 'closed' || afterClaim) actions.append(run(afterClaim ? 'Sortear outra pessoa' : 'Girar participantes', { type: 'spinPeople' }, 'primary'));
    if (round.phase === 'claim' && !afterClaim) {
      if (demo) actions.append(run('Simular confirmação', { type: 'confirmDemo' }, 'primary'));
      else roundBox.append(create('p', 'Aguardando o vencedor clicar em “Estou aqui!”.', 'muted note'));
    }
    if (round.phase === 'prizeReady') actions.append(run('Girar prêmios', { type: 'spinPrize' }, 'primary'));
    if (['open', 'closed', 'claim', 'prizeReady'].includes(round.phase)) actions.append(run('Cancelar rodada', { type: 'cancel' }, 'quiet danger'));
    roundBox.append(actions);
    if (['open', 'closed'].includes(round.phase)) participantBox.append(button('Limpar todos os inscritos', event => {
      if (confirm('Retirar todas as pessoas aprovadas, em análise e na fila desta rodada?')) perform({ type: 'clearParticipants' }, event.currentTarget);
    }, 'quiet danger'));
    if (['open', 'closed'].includes(round.phase) && round.pending?.length) {
      const review = controlBox(`Solicitações em análise (${round.pending.length})`);
      review.append(run('Aprovar todos', { type: 'approveAll' }, 'primary'));
      for (const person of round.pending) {
        const row = create('div', undefined, 'manage-row');
        row.append(create('span', person.name), run('Aprovar', { type: 'approvePerson', id: person.id }, 'quiet'), run('Recusar', { type: 'rejectPerson', id: person.id }, 'quiet danger'));
        review.append(row);
      }
      participantBox.append(review);
    }
    if (['open', 'closed'].includes(round.phase) && round.rejected?.length) {
      const details = create('details'); details.append(create('summary', `${round.rejected.length} inscrições recusadas`));
      for (const person of round.rejected) {
        const row = create('div', undefined, 'manage-row');
        row.append(create('span', person.name), run('Reconsiderar', { type: 'reconsiderPerson', id: person.id }, 'quiet'));
        details.append(row);
      }
      participantBox.append(details);
    }
    if (round.roster.length) {
      const details = create('details');
      details.append(create('summary', 'Ver participantes'));
      const list = create('ul', undefined, 'roster');
      list.append(...round.roster.map(p => {
        const row = create('li', p.name);
        if (['open', 'closed'].includes(round.phase) && p.id) row.append(run('Desaprovar', { type: 'removePerson', id: p.id }, 'quiet danger'));
        return row;
      }));
      details.append(list);
      participantBox.append(details);
    }
    if (round.waitingCount) participantBox.append(create('p', `${round.waitingCount} conta(s) na fila de reserva. Uma vaga liberada durante as inscrições chama a próxima conta.`, 'muted note'));
  }
  if (!round) participantBox.append(create('p', 'Abra uma rodada para receber inscrições.', 'muted note'));
  else participantBox.append(create('p', `${round.count} aprovados · ${round.pendingCount || 0} em análise`, 'muted note'));

  const prizeBox = controlBox('Prêmios');
  if (editable) {
    const form = create('form', undefined, 'controls');
    field(form, 'Nome', 'name', { type: 'text', maxLength: 60, placeholder: 'Ex.: VIP no Minecraft' });
    field(form, 'Plataforma para entrega por e-mail (opcional)', 'platform', { type: 'text', maxLength: 60, placeholder: 'Ex.: Lucro Play' });
    field(form, 'Estoque', 'stock', { type: 'number', min: 1, max: 99, value: 1 });
    field(form, 'Peso', 'weight', { type: 'number', min: 1, max: 100, value: 1 });
    field(form, 'Mistério', 'mystery', { type: 'checkbox' });
    bindForm(form, 'addPrize', 'Adicionar');
    prizeBox.append(form, create('p', 'Quanto maior o peso, maior a chance. Você pode ocultar o nome até o resultado.', 'muted note'));
  }
  const prizeList = create('div', undefined, 'panel-prizes');
  for (const p of prizes) {
    const row = create('div', undefined, 'manage-row');
    row.append(create('span', `${p.name}${p.platform ? ' · ' + p.platform : ''} · ${p.stock} em estoque${p.mystery ? ' · mistério' : ''}`));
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

  const chatBox = controlBox('Confirmação pelo chat');
  if (demo) chatBox.append(create('p', 'A integração com o chat da Twitch funciona somente no site ao vivo. Use “Simular confirmação” neste teste.', 'muted note'));
  else {
    const status = data?.chatStatus || 'off';
    chatBox.append(create('p', status === 'enabled' ? 'Conectado. Qualquer mensagem da conta sorteada no chat de hestiafps_ durante o prazo confirma sua presença.' : status === 'pending' ? 'Aguardando a Twitch verificar o recebimento das mensagens.' : 'Ative com a conta hestiafps_ para reconhecer as mensagens do chat.', 'muted note'));
    if (status !== 'enabled') chatBox.append(button(status === 'pending' ? 'Tentar conectar novamente' : 'Ativar confirmação pelo chat', () => login(true), 'primary'));
    chatBox.append(create('p', 'A Twitch pedirá autorização para ler o chat. O botão “Estou aqui!” continua disponível para o vencedor.', 'muted note'));
  }

  const referralsBox = controlBox('Indicações pelo chat');
  referralsBox.append(create('p', 'A pessoa escreve "vim pelo @wesha" ou "vim pelo wesha" no chat da hestiafps_. O nome é conferido na Twitch. Cada conta pode indicar sua origem uma vez; mensagens repetidas não somam.', 'muted note'));
  if (demo) referralsBox.append(create('p', 'A contagem automática funciona no site ao vivo com o chat conectado.', 'muted note'));
  else {
    referralsBox.append(create('strong', `${data?.referralTotal || 0} pessoas registradas`, 'stats'));
    referralsBox.append(run(data?.referralsPaused ? 'Ativar indicações' : 'Pausar indicações',
      { type: 'setReferralsEnabled', enabled: Boolean(data?.referralsPaused) }, 'quiet'));
    if (data?.chatStatus !== 'enabled') referralsBox.append(create('p', 'Conecte o chat na categoria OBS e chat para receber indicações.', 'muted note'));
    const ranking = data?.referralRanking || [];
    referralsBox.append(create('h3', 'Quem trouxe mais pessoas'));
    if (!ranking.length) referralsBox.append(create('p', 'Nenhuma indicação registrada ainda.', 'muted note'));
    for (const item of ranking) {
      const row = create('div', undefined, 'manage-row');
      row.append(create('span', `@${item.login} · ${item.total} ${item.total === 1 ? 'pessoa' : 'pessoas'}`));
      referralsBox.append(row);
    }
    referralsBox.append(create('h3', 'Últimas 50 indicações'));
    for (const item of data?.referralRecords || []) {
      const row = create('div', undefined, 'manage-row');
      row.append(create('span', `@${item.login} veio por @${item.referrerLogin} · ${new Date(item.at).toLocaleString('pt-BR')}`));
      row.append(button('Excluir', event => {
        if (confirm(`Excluir a indicação de @${item.login}?`)) perform({ type: 'removeReferral', viewerId: item.id }, event.currentTarget);
      }, 'quiet danger'));
      referralsBox.append(row);
    }
  }

  const settingsBox = controlBox('Aparência');
  const settingsForm = create('form', undefined, 'controls');
  const currentGoal = create('input'); currentGoal.type = 'hidden'; currentGoal.name = 'goal'; currentGoal.value = data?.settings?.goal || 0;
  settingsForm.append(currentGoal);
  const themeLabel = create('label', 'Tema da live');
  const themeSelect = create('select');
  themeSelect.name = 'theme';
  for (const [value, label] of [['neon', 'Neon roxo'], ['aurora', 'Aurora ciano'], ['gold', 'Noite dourada']]) {
    const option = create('option', label); option.value = value; themeSelect.append(option);
  }
  themeSelect.value = data?.settings?.theme || 'neon';
  themeLabel.append(themeSelect); settingsForm.append(themeLabel);
  bindForm(settingsForm, 'settings', 'Salvar aparência');
  settingsBox.append(settingsForm);
  const entries = data?.history || [];
  const stats = controlBox('Números da live');
  const goalForm = create('form', undefined, 'controls');
  field(goalForm, 'Meta de participantes (0 desliga)', 'goal', { type: 'number', min: 0, max: 1500, value: data?.settings?.goal || 0 });
  const currentTheme = create('input'); currentTheme.type = 'hidden'; currentTheme.name = 'theme'; currentTheme.value = data?.settings?.theme || 'neon';
  goalForm.append(currentTheme);
  bindForm(goalForm, 'settings', 'Salvar meta');
  stats.append(goalForm);
  const valid = entries.filter(h => !h.cancelled);
  const pending = valid.filter(h => !h.delivered);
  const unique = new Set(valid.map(h => h.person.name.toLocaleLowerCase('pt-BR'))).size;
  stats.append(create('div', `${entries.length} sorteios · ${unique} vencedores · ${pending.length} entregas pendentes · ${entries.length - valid.length} cancelados`, 'stats'));
  stats.append(create('p', 'Os números consideram os últimos 200 resultados salvos.', 'muted note'));
  stats.append(button('Baixar histórico CSV', () => {
    const safe = value => `"${String(value ?? '').replaceAll('"', '""').replace(/^[=+@\-\t\r]/, "'$&")}"`;
    const rows = [['Data', 'Vencedor', 'Prêmio', 'Situação', 'Motivo'], ...entries.map(h => [new Date(h.revealAt).toLocaleString('pt-BR'), h.person.name, h.prize, h.cancelled ? 'Cancelado' : h.delivered ? 'Entregue' : 'Pendente', h.reason || ''])];
    const blob = new Blob(['\ufeff' + rows.map(row => row.map(safe).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const link = create('a'); link.href = URL.createObjectURL(blob); link.download = 'hestia-bancas-historico.csv'; link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }, 'quiet'));
  stats.append(button('Apagar todo o histórico', event => {
    if (confirm('Apagar permanentemente todos os resultados antigos, inclusive os publicados? As entregas também serão removidas.')) perform({ type: 'clearHistory' }, event.currentTarget);
  }, 'quiet danger'));
  const deliveries = entries;
  const deliveryBox = controlBox('Entregas e resultados');
  if (deliveries.length) {
    const older = create('details');
    older.append(create('summary', `Ver outros ${Math.max(0, deliveries.length - 20)} resultados`));
    for (const [index, h] of deliveries.entries()) {
      const row = create('div', undefined, 'manage-row');
      row.append(create('span', `${h.person.name} · ${h.prize}${h.platform ? ' · ' + h.platform : ''} · ${h.cancelled ? 'Cancelado' : h.delivered ? 'Entregue' : 'Pendente'}${h.contactEmail ? ' · E-mail: ' + h.contactEmail + ' (' + (h.contactProvider || 'Outro provedor') + ')' : ''}`));
      const controls = create('div', undefined, 'delivery-actions');
      if (!h.cancelled) controls.append(button('E-mail / plataforma', event => {
        const platform = prompt(`Plataforma do prêmio de ${h.person.name} (deixe vazio se não exige e-mail):`, h.platform || '');
        if (platform === null) return;
        const email = prompt(`E-mail de ${h.person.name} nessa plataforma (vazio para aguardar):`, h.contactEmail || '');
        if (email !== null) perform({ type: 'setDeliveryContact', id: h.id, platform, email }, event.currentTarget);
      }, 'quiet'));
      if (!h.cancelled) controls.append(run(h.published ? 'Retirar do histórico' : 'Publicar no histórico', { type: h.published ? 'unpublishResult' : 'publishResult', id: h.id }, 'quiet'));
      if (h.delivered && !h.cancelled) controls.append(run('Reabrir entrega', { type: 'reopenDelivery', id: h.id }, 'quiet'));
      if (!h.delivered && !h.cancelled) {
        controls.append(run('Marcar entregue', { type: 'deliver', id: h.id }, 'quiet'));
        controls.append(button('Cancelar prêmio', event => {
          const reason = prompt(`Motivo para cancelar o prêmio de ${h.person.name}:`);
          if (reason !== null) perform({ type: 'cancelDelivery', id: h.id, reason }, event.currentTarget);
        }, 'quiet danger'));
      }
      row.append(controls);
      (index < 20 ? deliveryBox : older).append(row);
    }
    if (deliveries.length > 20) deliveryBox.append(older);
  } else deliveryBox.append(create('p', 'Nenhuma entrega pendente ou resultado salvo.', 'muted note'));
  // Controle das dinâmicas: só existe aqui dentro, para a página pública não mostrá-lo.
  const dynamicsBox = controlBox('Controle das dinâmicas');
  const dynamicsParts = dynamics.adminParts(data);
  if (dynamicsParts.length) dynamicsBox.append(...dynamicsParts);
  else dynamicsBox.append(create('p', 'Entre com a conta hestiafps_ para montar dinâmicas.', 'muted note'));

  // ----------------------------------------------------------- bot do Discord
  const botBox = controlBox('Bot do Discord');
  {
    const bot = data?.bot;
    if (!bot) {
      botBox.append(create('p', 'Esta parte precisa do Worker atualizado.', 'muted note'));
    } else {
      botBox.append(create('p', bot.pronto
        ? 'Bot configurado. O endereço das interações é o seu Worker com /discord no fim.'
        : 'Falta configurar. Crie o aplicativo em discord.com/developers e cole os dados abaixo.',
        bot.pronto ? 'muted note' : 'warn note'));
      const situacao = create('div', undefined, 'ia-chaves');
      for (const [rotulo, ok] of [
        ['ID do aplicativo', Boolean(bot.appId)],
        ['Chave pública', bot.temChavePublica],
        ['Token do bot', bot.temToken],
        ['ID do servidor', Boolean(bot.guildId)],
      ]) {
        const linha = create('div', undefined, 'manage-row');
        linha.append(create('span', rotulo), create('span', ok ? 'preenchido' : 'faltando', ok ? 'muted' : 'warn'));
        situacao.append(linha);
      }
      botBox.append(situacao);
      const form = create('form', undefined, 'panel-form ia-form');
      field(form, 'ID do aplicativo', 'appId', { required: false, placeholder: bot.appId || 'vazio' });
      field(form, 'Chave pública', 'publicKey', {
        type: 'password', required: false, autocomplete: 'off',
        placeholder: bot.temChavePublica ? '••••' : 'vazia',
      });
      field(form, 'Token do bot', 'token', {
        type: 'password', required: false, autocomplete: 'off',
        placeholder: bot.temToken ? '••••' : 'vazio',
      });
      field(form, 'ID do servidor', 'guildId', { required: false, placeholder: bot.guildId || 'vazio' });
      field(form, 'Canal de avisos', 'canalAvisos', { required: false, placeholder: bot.canalAvisos || 'vazio' });
      const enviarBot = create('button', 'Salvar bot', 'button primary');
      enviarBot.type = 'submit';
      form.append(enviarBot);
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        const d = new FormData(form);
        const pega = (nome) => {
          const valor = String(d.get(nome) ?? '').trim();
          return valor || null;
        };
        perform({
          type: 'bot:config', appId: pega('appId'), publicKey: pega('publicKey'),
          token: pega('token'), guildId: pega('guildId'), canalAvisos: pega('canalAvisos'),
        }, enviarBot);
        form.reset();
      });
      botBox.append(form);
      const sinc = create('div', undefined, 'panel-actions');
      sinc.append(button('Registrar comandos no Discord',
        (e) => perform({ type: 'bot:comandos' }, e.currentTarget), 'button'));
      if (bot.comandosEm) {
        sinc.append(create('span',
          'último envio: ' + new Date(bot.comandosEm).toLocaleString('pt-BR'), 'muted'));
      }
      botBox.append(sinc);
      botBox.append(create('p',
        'Campo em branco mantém o que já está salvo. Para apagar, escreva um traço. '
        + 'O token e a chave pública entram e não saem: o painel só mostra se estão preenchidos.',
        'muted note'));
    }
  }

  // ------------------------------------------------------------------ bolão
  const bolaoBox = controlBox('Bolão da luta');
  {
    const b = data?.bolao;
    const est = data?.bolaoEstatisticas;
    if (!b) {
      bolaoBox.append(create('p', 'Nenhum bolão criado. Monte o card abaixo e a tela de palpite aparece para quem entrou.', 'muted note'));
      const form = create('form', undefined, 'panel-form');
      field(form, 'Título', 'titulo', { placeholder: 'UFC 322' });
      field(form, 'Começa em', 'quando', { type: 'datetime-local', required: false });
      field(form, 'Prêmio', 'premio', { required: false, placeholder: 'Banca de R$ 30' });
      field(form, 'Canal do Discord', 'canal', { required: false, placeholder: 'ID do canal onde cai cada palpite' });
      const criar = create('button', 'Criar bolão', 'button primary');
      criar.type = 'submit';
      form.append(criar);
      form.addEventListener('submit', (ev) => {
        ev.preventDefault();
        const d = new FormData(form);
        const quando = String(d.get('quando') || '');
        perform({
          type: 'bolao:criar',
          titulo: String(d.get('titulo') || '').trim(),
          premio: String(d.get('premio') || '').trim(),
          canal: String(d.get('canal') || '').trim(),
          quando: quando ? new Date(quando).getTime() : 0,
        }, criar);
      });
      bolaoBox.append(form);
    } else {
      bolaoBox.append(create('p',
        `${b.titulo} · ${est?.participantes || 0} palpitaram · ${est?.completos || 0} com o card inteiro`,
        'muted note'));

      // Estatísticas da luta: é contagem de palpite, não chance de ganhar.
      // O aviso fica aqui para o número não ser lido como odds.
      if (est?.lutas?.length) {
        bolaoBox.append(create('p', 'Isto é como o chat palpitou, não a chance real de cada um ganhar.', 'muted note'));
        for (const l of est.lutas) {
          const bloco = create('div', undefined, 'manage-row');
          const titulo = create('span', `${l.n}. ${l.a} ${l.fatiaA}% × ${l.fatiaC}% ${l.c}`);
          if (l.resultado) titulo.append(create('strong', '  ✓ ' + (l.resultado === 1 ? l.a : l.c)));
          const barra = create('div', undefined, 'bolao-barra');
          const cheio = create('span');
          cheio.style.width = l.fatiaA + '%';
          barra.append(cheio);
          const fatia = create('div', undefined, 'bolao-fatia');
          fatia.append(create('span', `${l.total} voto${l.total === 1 ? '' : 's'}`), barra);
          bloco.append(titulo, fatia);
          for (const [valor, nome] of [[1, l.a], [2, l.c]]) {
            bloco.append(button(nome + ' ganhou',
              (e) => perform({ type: 'bolao:resultado', lutaId: l.id, resultado: valor }, e.currentTarget),
              l.resultado === valor ? 'primary' : 'ghost'));
          }
          if (l.resultado) {
            bloco.append(button('limpar',
              (e) => perform({ type: 'bolao:resultado', lutaId: l.id, resultado: 0 }, e.currentTarget), 'ghost'));
          }
          bloco.append(button('tirar',
            (e) => perform({ type: 'bolao:tirarluta', lutaId: l.id }, e.currentTarget), 'ghost danger'));
          bolaoBox.append(bloco);
        }
      }

      // Trocar o nome sem refazer o bolão, que levaria os palpites junto.
      const editar = create('form', undefined, 'panel-form');
      field(editar, 'Título', 'titulo', { value: b.titulo, placeholder: 'Palmeiras x Flamengo' });
      field(editar, 'Prêmio', 'premio', { required: false, value: b.premio || '' });
      const editarBtn = create('button', 'Salvar título e prêmio', 'button');
      editarBtn.type = 'submit';
      editar.append(editarBtn);
      editar.addEventListener('submit', (ev) => {
        ev.preventDefault();
        const d = new FormData(editar);
        perform({ type: 'bolao:editar',
          titulo: String(d.get('titulo') || ''), premio: String(d.get('premio') || '') }, editarBtn);
      });
      bolaoBox.append(editar);

      // Colar o card inteiro: é o caminho rápido quando o card sai num post e
      // a luta começa em minutos.
      const colar = create('form', undefined, 'panel-form');
      const area = create('textarea');
      area.name = 'texto';
      area.rows = 7;
      area.placeholder = 'Uma luta por linha:\nEllen x Clara\nShark x Thimagro';
      area.setAttribute('aria-label', 'Card inteiro, uma luta por linha');
      colar.append(create('label', 'Colar o card inteiro'), area);
      const colarBtn = create('button', 'Trocar o card', 'button primary');
      colarBtn.type = 'submit';
      colar.append(colarBtn);
      colar.addEventListener('submit', (ev) => {
        ev.preventDefault();
        const texto = String(new FormData(colar).get('texto') || '');
        if (data?.bolaoEstatisticas?.participantes && !confirm(
          `Trocar o card apaga os ${data.bolaoEstatisticas.participantes} palpites que já entraram. Continuar?`)) return;
        perform({ type: 'bolao:card', texto }, colarBtn);
        area.value = '';
      });
      bolaoBox.append(colar);

      const addForm = create('form', undefined, 'panel-form');
      field(addForm, 'Lutador 1', 'a', { placeholder: 'quem fica no lado 1' });
      field(addForm, 'Lutador 2', 'c', { placeholder: 'quem fica no lado 2' });
      const addBtn = create('button', 'Adicionar luta', 'button');
      addBtn.type = 'submit';
      addForm.append(addBtn);
      addForm.addEventListener('submit', (ev) => {
        ev.preventDefault();
        const d = new FormData(addForm);
        perform({ type: 'bolao:luta', a: String(d.get('a') || ''), c: String(d.get('c') || '') }, addBtn);
        addForm.reset();
      });
      bolaoBox.append(addForm);

      const canalForm = create('form', undefined, 'panel-form');
      field(canalForm, 'Canal do Discord', 'canal', {
        required: false,
        placeholder: b.canal || 'ID do canal onde cai cada palpite',
      });
      const canalBtn = create('button', b.canal ? 'Trocar o canal' : 'Ligar o canal', 'button');
      canalBtn.type = 'submit';
      canalForm.append(canalBtn);
      canalForm.addEventListener('submit', (ev) => {
        ev.preventDefault();
        perform({ type: 'bolao:canal', canal: String(new FormData(canalForm).get('canal') || '') }, canalBtn);
      });
      bolaoBox.append(canalForm);
      if (b.canal) {
        bolaoBox.append(create('p', 'Cada palpite salvo cai nesse canal na hora.', 'muted note'));
      }

      const acoes = create('div', undefined, 'manage-row');
      acoes.append(button(b.aberto ? 'Fechar palpites' : 'Reabrir palpites',
        (e) => perform({ type: 'bolao:fechar', fechado: b.aberto }, e.currentTarget),
        b.aberto ? 'primary' : 'ghost'));
      acoes.append(button('Apagar bolão',
        (e) => perform({ type: 'bolao:apagar' }, e.currentTarget), 'ghost danger'));
      bolaoBox.append(acoes);

      const camp = data?.bolaoCampeoes;
      if (camp?.fechado) {
        bolaoBox.append(create('p', camp.lista.length
          ? 'Acertou tudo: ' + camp.lista.map(e => e.nome).join(', ')
          : 'Ninguém acertou o card inteiro.', 'muted note'));
      } else if (camp?.faltam) {
        bolaoBox.append(create('p', `Faltam ${camp.faltam} resultado(s) para sair o campeão.`, 'muted note'));
      }
      for (const e of (data?.bolaoPlacar || []).slice(0, 12)) {
        const linha = create('div', undefined, 'manage-row');
        linha.append(create('span', e.nome),
          create('span', `${e.acertos} certo(s), ${e.erros} erro(s)`, e.vivo ? 'muted' : 'warn'));
        bolaoBox.append(linha);
      }
    }
  }

  // --------------------------------------------------------------- IA do bot
  const iaBox = controlBox('IA do bot');
  {
    const ia = data?.ia;
    if (!ia) {
      iaBox.append(create('p', 'Esta parte precisa do Worker atualizado. Rode o deploy do backend.', 'muted note'));
    } else {
      if (ia.demo) iaBox.append(create('p', 'Exemplo do perfil de teste. As chaves de verdade ficam no Worker.', 'muted note'));
      iaBox.append(create('p',
        'Até ' + ia.max + ' chaves, cada uma com seu provedor. O limite dessas contas é por '
        + 'provedor, então misturar Groq, Gemini e outros é o que realmente soma cota: quando um '
        + 'bate no teto, o próximo assume com cota separada.', 'muted note'));
      const estado = create('div', undefined, 'ia-chaves');
      for (const chave of ia.chaves) {
        const linha = create('div', undefined, 'manage-row');
        const quando = chave.descansaAte
          ? new Date(chave.descansaAte).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
          : '';
        linha.append(create('span', `${chave.posicao}. ${chave.fim} · ${chave.provedorNome}`));
        linha.append(create('span',
          chave.livre
            ? (chave.usos ? `pronta · ${chave.usos} usos` : 'pronta')
            : `${chave.motivo === 'invalida' ? 'chave recusada' : 'no limite'} · volta ${quando}`,
          chave.livre ? 'muted' : 'warn'));
        estado.append(linha);
      }
      if (ia.chaves.length) iaBox.append(estado);
      else iaBox.append(create('p', 'Nenhuma chave cadastrada.', 'muted note'));
      if (ia.ultimoErro) iaBox.append(create('p', 'Última falha: ' + ia.ultimoErro, 'warn note'));

      const formChaves = create('form', undefined, 'panel-form ia-form');
      const lista = ia.provedores || [{ id: 'groq', nome: 'Groq' }];
      for (let i = 0; i < ia.max; i++) {
        const atual = ia.chaves[i] || {};
        const bloco = create('div', undefined, 'ia-slot');
        const rotulo = create('label', `Chave ${i + 1}`);
        const entrada = create('input');
        Object.assign(entrada, {
          name: `chave${i}`, type: 'password', required: false,
          autocomplete: 'off', spellcheck: false, placeholder: atual.fim || 'vazia',
        });
        rotulo.append(entrada);
        const escolha = create('label', 'Provedor');
        const select = create('select');
        select.name = `prov${i}`;
        for (const p of lista) {
          const op = create('option', p.nome);
          op.value = p.id;
          if (p.id === atual.provedor) op.selected = true;
          select.append(op);
        }
        escolha.append(select);
        bloco.append(rotulo, escolha);
        formChaves.append(bloco);
      }
      const enviar = create('button', 'Salvar chaves', 'button primary');
      enviar.type = 'submit';
      formChaves.append(enviar);
      formChaves.addEventListener('submit', (event) => {
        event.preventDefault();
        const dados = new FormData(formChaves);
        // Campo em branco mantém a chave que já estava lá; para apagar, o
        // painel manda um traço. Assim ninguém perde tudo sem querer.
        const chaves = Array.from({ length: ia.max }, (_, i) => {
          const valor = String(dados.get(`chave${i}`) ?? '').trim();
          if (!valor) return null;
          return valor === '-' ? '' : valor;
        });
        const provedores = Array.from({ length: ia.max }, (_, i) => String(dados.get(`prov${i}`) || 'groq'));
        perform({ type: 'ia:chaves', chaves, provedores }, enviar);
        formChaves.reset();
      });
      iaBox.append(formChaves);
      iaBox.append(create('p',
        'Campo em branco mantém a chave atual. Para apagar uma, escreva um traço.', 'muted note'));

      const formConfig = create('form', undefined, 'panel-form ia-form');
      field(formConfig, 'Endereço da API', 'endpoint', { type: 'text', value: ia.config.endpoint });
      field(formConfig, 'Modelo', 'modelo', { value: ia.config.modelo });
      bindForm(formConfig, 'ia:config', 'Salvar provedor');
      iaBox.append(formConfig);
    }
  }

  const categories = [
    ['rodada', 'Rodada', [roundBox]],
    ['participantes', `Participantes${round?.pendingCount ? ` (${round.pendingCount})` : ''}`, [participantBox]],
    ['indicacoes', 'Indicações', [referralsBox]],
    ['premios', 'Prêmios', [prizeBox]],
    ['dinamicas', 'Dinâmicas', [dynamicsBox]],
    ['entregas', 'Entregas', [deliveryBox]],
    ['numeros', 'Números', [stats]],
    ['aparencia', 'Aparência', [settingsBox]],
    ['obs', 'OBS e chat', [obsBox, chatBox]],
    ['bolao', 'Bolão', [bolaoBox]],
    ['bot', 'Bot do Discord', [botBox]],
    ['ia', 'IA do bot', [iaBox]],
  ];
  const nav = $('panel-categories');
  nav.replaceChildren(...categories.map(([id, title]) => {
    const tab = button(title, () => {
      panelCategory = id;
      panelVersion = undefined;
      renderPanel();
    }, id === panelCategory ? 'panel-category active' : 'panel-category');
    tab.setAttribute('aria-current', id === panelCategory ? 'page' : 'false');
    return tab;
  }));
  const sections = categories.find(([id]) => id === panelCategory)?.[2] || [roundBox];
  if (demo && panelCategory === 'numeros') sections.push(button('Reiniciar demonstração', () => {
    localStorage.setItem(demoKey, JSON.stringify(demoState()));
    refresh();
  }, 'quiet'));
  $('panel-content').replaceChildren(...sections);
}

function renderRoute() {
  const requested = location.hash === '#painel';
  const active = requested && panelAllowed();
  const page = active ? 'painel' : ['premios', 'historico', 'dinamicas', 'bolao', 'regras', 'perfil'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'inicio';
  const panel = $('private-panel');
  const entering = active && panel.hidden;
  panel.hidden = !active;
  $('public-view').hidden = active;
  $('inicio').hidden = page !== 'inicio';
  document.querySelector('.flow-strip').hidden = page !== 'inicio';
  $('my-deliveries').hidden = obs || !['inicio', 'premios'].includes(page) || !data?.myDeliveries?.length;
  // O bolão aparece para quem entrou, enquanto existir um. Depois de decidido
  // ele continua à mostra, porque é onde a pessoa confere o que acertou.
  // Página própria. A aba só aparece quando existe bolão, para não ficar um
  // menu morto no ar o ano inteiro.
  const temBolao = Boolean(data?.bolao);
  $('tab-bolao').hidden = obs || !temBolao;
  if (temBolao && data.bolao.titulo) $('tab-bolao').textContent = data.bolao.titulo;
  $('bolao').hidden = obs || page !== 'bolao' || !temBolao;
  renderBolao();
  $('my-referrals').hidden = obs || page !== 'inicio' || !data?.viewer;
  $('premios').hidden = page !== 'premios';
  $('regras').hidden = page !== 'regras';
  // A aba do perfil só existe para quem entrou: sem conta não há perfil.
  $('tab-perfil').hidden = obs || !data?.perfil;
  $('perfil').hidden = obs || page !== 'perfil' || !data?.perfil;
  renderPerfil();
  $('historico').hidden = page !== 'historico';
  $('dinamicas').hidden = page !== 'dinamicas';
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

const dynamics = mountDynamics({ perform, toast,
  refreshPanel: () => { panelVersion = undefined; renderPanel(); } });

let vinculoTentado = false;
function vincularPeloLink() {
  if (vinculoTentado || !data?.viewer) return;
  const achou = /[#&?]vincular=([A-Za-z0-9]{4,10})/.exec(location.hash + location.search);
  if (!achou) return;
  vinculoTentado = true;
  // Tira o código da barra antes de mandar: se a pessoa recarregar, não
  // tenta de novo com um código que já foi queimado.
  history.replaceState(null, '', location.pathname + location.search.replace(/[?&]vincular=[^&]*/, '') + '#inicio');
  perform({ type: 'vinculo:confirmar', codigo: achou[1] });
}

function render() {
  renderRoute();
  vincularPeloLink();
  renderRound();
  renderStage();
  dynamics.render(data, currentRoute, obs);
  if (!obs) {
    renderPublic();
    renderDeliveryContacts();
    renderMyReferrals();
    renderRoster();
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
$('hero-auth').addEventListener('click', () => login());
$('join').addEventListener('click', event => {
  if (!(demo ? demoProfile : data?.viewer)) return login();
  perform({ type: data.round?.canClaim ? 'claim' : 'join' }, event.currentTarget);
});
$('leave').addEventListener('click', event => perform({ type: 'leave' }, event.currentTarget));
$('history-search').addEventListener('input', event => { historyQuery = event.target.value.trim(); historyLimit = 20; renderPublic(); });
$('history-more').addEventListener('click', () => { historyLimit += 20; renderPublic(); });
addEventListener('hashchange', render);
if (demo) addEventListener('storage', event => { if (event.key === demoKey) refresh(); });
updateTab();
authReturn().then(refresh);
if (demo || api) setInterval(refresh, demo ? 500 : obs ? 2000 : 3500);
setInterval(() => {
  if (!data) return;
  renderRound();
  if (data.round?.phase === 'claim') renderStage();
  renderPanel();
  if (currentRoute === 'dinamicas') dynamics.render(data, currentRoute, obs);
}, 500);
