import { parseContactEmail } from './contact.js';

export const SPIN_MS = 5500;
export const COLORS = ['#bd91ff', '#88efdb', '#ff9dd5', '#ffd58b', '#a2b5ff', '#e1a6ff'];
export function wheelTarget(entries, index) {
  const total = entries.reduce((sum, entry) => sum + (entry.weight || 1), 0);
  if (!total || index < 0 || index >= entries.length) return 0;
  const before = entries.slice(0, index).reduce((sum, entry) => sum + (entry.weight || 1), 0);
  const center = (before + (entries[index].weight || 1) / 2) / total * Math.PI * 2;
  return (Math.PI * 2 - center) % (Math.PI * 2);
}
export function spinProgress(elapsed, duration = SPIN_MS) {
  const progress = Math.min(1, Math.max(0, elapsed / duration));
  return 1 - (1 - progress) ** 4;
}
export function spinAngle(entries, index, startAngle, elapsed, turns = 5) {
  const target = wheelTarget(entries, index);
  const distance = ((target - startAngle) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
  return startAngle + (Math.PI * 2 * turns + distance) * spinProgress(elapsed);
}
export const DEMO_USER = { id: 'demo', name: 'Você', login: 'demo' };

// O horário do servidor chega com o atraso da rede somado, e esse atraso muda
// a cada resposta. Aceitar cada medição de cara faz a animação saltar para
// frente e para trás a cada meio segundo, que é a "cravada" que aparece na
// corrida. A primeira medição entra inteira, uma mudança grande também (o
// relógio do aparelho mudou), e o resto entra de pouco em pouco.
export function ajustaRelogio(atual, servidor, agora = Date.now(), passo = 25) {
  const medido = servidor - agora;
  if (!Number.isFinite(medido)) return atual ?? 0;
  if (atual === null || atual === undefined || Math.abs(medido - atual) > 5000) return medido;
  return atual + Math.max(-passo, Math.min(passo, medido - atual));
}
const MAX_PEOPLE = 1500;
const MAX_PRIZES = 12;
const MAX_WAITING = 300;

export function emptyState() {
  return { round: null, prizes: [], history: [], chatStatus: 'off', referralsEnabled: true };
}

export function clearHistory(state, now = Date.now()) {
  settle(state.round, now);
  require(state.round?.phase !== 'prizeSpin', 'Aguarde o fim do giro antes de limpar o histórico.');
  state.history = [];
  if (state.round?.result) {
    state.round.result = null;
    if (state.round.phase === 'done' || state.round.phase === 'finished') {
      state.round.phase = 'finished';
      state.round.spin = null;
      state.round.winner = null;
      state.round.confirmation = '';
    }
  }
}

export function demoState(now = Date.now()) {
  const state = emptyState();
  state.prizes = [
    { id: 'vip', name: 'VIP no Minecraft', stock: 4, weight: 4 },
    { id: 'gift', name: 'Gift card', stock: 2, weight: 2 },
    { id: 'cargo', name: 'Cargo no Discord', stock: 6, weight: 5 },
    { id: 'especial', name: 'Kit surpresa', stock: 1, weight: 1, mystery: true },
  ];
  state.round = newRound('Hestia Bancas ao vivo', now, 10, 20, 2);
  state.round.people = ['BiaCraft', 'Kauê', 'Nyx', 'Luna', 'GuiGG', 'Rafa', 'Mika', 'Jota'].map((name, i) => ({ id: 'viewer-' + i, name }));
  return state;
}

function newRound(title, now, minutes, claimSeconds, cooldown) {
  return { id: crypto.randomUUID(), title, minutes, endAt: now + minutes * 60000, claimSeconds, cooldown, phase: 'open', people: [], pending: [], rejected: [], waiting: [], skipped: [], winner: null, spin: null, claimAt: 0, result: null };
}

function require(condition, message) {
  if (!condition) throw new Error(message);
}

function integer(value, min, max, label) {
  const number = Number(value);
  require(Number.isInteger(number) && number >= min && number <= max, `${label}: escolha de ${min} a ${max}.`);
  return number;
}

function randomIndex(max) {
  const sample = new Uint32Array(1);
  const cutoff = 2 ** 32 - (2 ** 32 % max);
  do crypto.getRandomValues(sample); while (sample[0] >= cutoff);
  return sample[0] % max;
}

function available(state) {
  return state.prizes.filter(p => p.stock > 0);
}

function blockingPrizeChanges(round) {
  return round && !['done', 'cancelled', 'finished'].includes(round.phase);
}

function labelPrize(prize) {
  return { id: prize.id, name: prize.mystery ? 'Prêmio misterioso' : prize.name, stock: prize.stock, weight: prize.weight };
}

function settle(round, now) {
  if (!round) return;
  if (round.phase === 'open' && now >= round.endAt) round.phase = 'closed';
  if (round.phase === 'peopleSpin' && now >= round.spin.start + SPIN_MS) round.phase = 'claim';
  if (round.phase === 'prizeSpin' && now >= round.spin.start + SPIN_MS) round.phase = 'done';
}

function personView(person) {
  return person ? { id: person.id, name: person.name, avatar: person.avatar || '' } : null;
}

function publicPerson(person) {
  return person ? { name: person.name, avatar: person.avatar || '' } : null;
}

export function snapshot(raw, actor, now = Date.now()) {
  const { round, history, prizes } = structuredClone(raw);
  settle(round, now);
  const admin = Boolean(actor?.admin);
  const joined = Boolean(round?.people.some(p => p.id === actor?.id));
  const waiting = round?.waiting || [];
  const pending = round?.pending || [];
  const rejected = round?.rejected || [];
  const queuePosition = waiting.findIndex(p => p.id === actor?.id);
  const participantStatus = joined ? 'approved' : queuePosition >= 0 ? 'waiting' : pending.some(p => p.id === actor?.id) ? 'pending' : rejected.some(p => p.id === actor?.id) ? 'rejected' : 'none';
  const displayRoster = round?.people.filter(p => !(round.skipped || []).includes(p.id)) || [];
  const storedSpin = round?.spin;
  let spin = null;
  if (storedSpin) {
    const entries = storedSpin.stage === 'people'
      ? storedSpin.entries.map(publicPerson)
      : storedSpin.entries.map(({ name, weight }) => ({ name, weight }));
    // O índice é o resultado. Mandá-lo no começo do giro entrega o vencedor
    // cinco segundos e meio antes da roleta parar, para quem abrir a resposta
    // da rede. Quem assiste só recebe quando a roda já parou; a apresentadora
    // recebe na hora, porque é a tela dela que o OBS captura e é ela que
    // precisa da animação inteira, com desaceleração, para a transmissão.
    const parouDeGirar = now >= storedSpin.start + SPIN_MS;
    spin = { stage: storedSpin.stage, start: storedSpin.start, entries };
    if (admin || parouDeGirar) spin.index = storedSpin.index;
  }
  if (round?.phase === 'prizeSpin') {
    const stockBeforeSpin = new Map(storedSpin.entries.map(prize => [prize.id, prize.stock]));
    for (const prize of prizes) prize.stock = stockBeforeSpin.get(prize.id) ?? prize.stock;
  }
  const result = (entry) => ({ id: entry.id, person: publicPerson(entry.person), prize: entry.prize,
    delivered: admin ? Boolean(entry.delivered) : undefined, cancelled: Boolean(entry.cancelled),
    published: admin ? Boolean(entry.published) : undefined,
    reason: admin && entry.cancelled ? entry.reason || '' : undefined,
    platform: entry.platform || '',
    contactEmail: admin || actor?.id === entry.person.id ? entry.contactEmail || '' : undefined,
    contactProvider: admin || actor?.id === entry.person.id ? entry.contactProvider || '' : undefined,
    revealAt: entry.revealAt });
  const visibleRound = round && {
    id: round.id, title: round.title, phase: round.phase, endAt: round.endAt,
    minutes: admin ? round.minutes || 5 : undefined, claimSeconds: admin ? round.claimSeconds : undefined,
    cooldown: admin ? round.cooldown : undefined,
    remaining: admin ? displayRoster.filter(p => p.id !== round.winner?.id).length : undefined,
    claimAt: round.phase === 'claim' ? round.claimAt : 0, count: round.people.length,
    joined, participantStatus, queuePosition: queuePosition < 0 ? 0 : queuePosition + 1, waitingCount: waiting.length,
    pendingCount: admin ? pending.length : undefined,
    pending: admin ? pending.map(personView) : undefined,
    rejected: admin ? rejected.map(personView) : undefined,
    canClaim: round.phase === 'claim' && round.winner?.id === actor?.id && now < round.claimAt,
    confirmation: ['prizeReady', 'prizeSpin', 'done'].includes(round.phase) ? round.confirmation || '' : '',
    winner: ['open', 'closed', 'cancelled', 'peopleSpin'].includes(round.phase) ? null : publicPerson(round.winner),
    result: ['done', 'finished'].includes(round.phase) && round.result ? result(round.result) : null,
    spin, roster: displayRoster.slice(0, MAX_PEOPLE).map(admin ? personView : publicPerson),
  };
  return {
    serverTime: now, round: visibleRound,
    prizes: admin ? prizes : prizes.filter(prize => prize.stock > 0).map(labelPrize),
    history: history.filter(h => h.revealAt <= now && (admin || h.published === true && !h.cancelled)).map(result),
    myDeliveries: actor ? history.filter(h => h.person.id === actor.id && h.revealAt <= now && !h.cancelled && !h.delivered)
      .slice(0, 20).map(result) : [],
    settings: { theme: ['neon', 'aurora', 'gold'].includes(raw.settings?.theme) ? raw.settings.theme : 'neon', goal: raw.settings?.goal || 0 },
    chatEnabled: raw.chatStatus === 'enabled',
    chatStatus: admin ? raw.chatStatus || 'off' : undefined,
    viewer: actor ? { ...publicPerson(actor), login: actor.login, admin } : null,
  };
}

export function command(state, action, actor, now = Date.now()) {
  const round = state.round;
  settle(round, now);
  require(actor?.id, 'Entre com sua conta para continuar.');
  if (action.type === 'join') {
    require(round?.phase === 'open', 'As inscrições estão fechadas.');
    if (round.people.some(p => p.id === actor.id) || (round.waiting || []).some(p => p.id === actor.id) || (round.pending || []).some(p => p.id === actor.id)) return;
    require(!(round.rejected || []).some(p => p.id === actor.id), 'Sua inscrição foi recusada nesta rodada.');
    require(!state.history.filter(h => !h.cancelled).slice(0, round.cooldown).some(h => h.person.id === actor.id), 'Seu intervalo entre vitórias ainda está ativo.');
    round.pending ||= [];
    require(round.pending.length < MAX_PEOPLE + MAX_WAITING, 'A lista de análise está cheia.');
    round.pending.push(personView(actor));
    return;
  }
  if (action.type === 'leave') {
    require(round?.phase === 'open', 'Só é possível sair enquanto as inscrições estão abertas.');
    const before = round.people.length;
    round.people = round.people.filter(p => p.id !== actor.id);
    round.waiting = (round.waiting || []).filter(p => p.id !== actor.id);
    round.pending = (round.pending || []).filter(p => p.id !== actor.id);
    if (round.people.length < before && round.waiting.length) round.people.push(round.waiting.shift());
    return;
  }
  if (action.type === 'claim') {
    require(round?.phase === 'claim' && round.winner.id === actor.id && now < round.claimAt, 'Confirmação indisponível.');
    round.phase = 'prizeReady';
    round.confirmation = 'site';
    return;
  }
  if (action.type === 'saveContact') {
    const entry = state.history.find(h => h.id === action.id && h.revealAt <= now);
    require(entry && !entry.cancelled && !entry.delivered && entry.person.id === actor.id,
      'Este prêmio não está disponível para sua conta.');
    require(entry.platform, 'A Hestia ainda precisa informar a plataforma deste prêmio.');
    const contact = parseContactEmail(action.email);
    entry.contactEmail = contact.email;
    entry.contactProvider = contact.provider;
    if (round?.result?.id === entry.id) {
      round.result.contactEmail = contact.email;
      round.result.contactProvider = contact.provider;
    }
    return;
  }

  require(actor.admin, 'Esta ação é exclusiva do apresentador.');
  switch (action.type) {
    case 'clearHistory':
      clearHistory(state, now);
      return;
    case 'setReferralsEnabled':
      require(typeof action.enabled === 'boolean', 'Escolha ativar ou pausar as indicações.');
      state.referralsEnabled = action.enabled;
      return;
    case 'removeReferral':
      require(/^\d{1,24}$/.test(action.viewerId || ''), 'Indicação inválida.');
      return; // O registro fica na tabela privada do Worker.
    case 'approvePerson':
    case 'approveAll': {
      require(round && ['open', 'closed'].includes(round.phase), 'A lista já entrou em sorteio.');
      round.pending ||= [];
      round.waiting ||= [];
      const index = action.type === 'approveAll' ? 0 : round.pending.findIndex(p => p.id === action.id);
      require(index >= 0 && round.pending.length, 'Inscrição não encontrada.');
      const approved = action.type === 'approveAll' ? [...round.pending] : [round.pending[index]];
      require(round.people.length + round.waiting.length + approved.length <= MAX_PEOPLE + MAX_WAITING, 'A fila de participantes está cheia.');
      if (action.type === 'approveAll') round.pending = [];
      else round.pending.splice(index, 1);
      for (const person of approved) {
        if (round.people.length < MAX_PEOPLE) round.people.push(person);
        else round.waiting.push(person);
      }
      return;
    }
    case 'rejectPerson': {
      require(round && ['open', 'closed'].includes(round.phase), 'A lista já entrou em sorteio.');
      round.pending ||= [];
      round.rejected ||= [];
      const index = round.pending.findIndex(p => p.id === action.id);
      require(index >= 0, 'Inscrição não encontrada.');
      round.rejected.push(round.pending.splice(index, 1)[0]);
      return;
    }
    case 'reconsiderPerson': {
      require(round && ['open', 'closed'].includes(round.phase), 'A lista já entrou em sorteio.');
      round.pending ||= [];
      round.rejected ||= [];
      const index = round.rejected.findIndex(p => p.id === action.id);
      require(index >= 0, 'Inscrição não encontrada.');
      round.pending.push(round.rejected.splice(index, 1)[0]);
      return;
    }
    case 'clearParticipants': {
      require(round && ['open', 'closed', 'cancelled'].includes(round.phase), 'Encerre o sorteio atual antes de limpar a lista.');
      round.people = []; round.pending = []; round.waiting = []; round.rejected = []; round.skipped = [];
      round.winner = null; round.spin = null; round.claimAt = 0;
      return;
    }
    case 'settings': {
      const theme = String(action.theme || 'neon');
      require(['neon', 'aurora', 'gold'].includes(theme), 'Tema inválido.');
      state.settings = { theme, goal: integer(action.goal, 0, 1500, 'Meta') };
      return;
    }
    case 'removePerson': {
      require(round?.phase === 'open' || round?.phase === 'closed', 'A roleta já começou a girar.');
      require(typeof action.id === 'string', 'Participante inválido.');
      const before = round.people.length;
      const person = round.people.find(p => p.id === action.id) || (round.waiting || []).find(p => p.id === action.id);
      round.people = round.people.filter(p => p.id !== action.id);
      round.waiting = (round.waiting || []).filter(p => p.id !== action.id);
      if (person) { round.rejected ||= []; round.rejected.push(person); }
      if (round.people.length < before && round.waiting.length) round.people.push(round.waiting.shift());
      return;
    }
    case 'addPrize': {
      require(!blockingPrizeChanges(round), 'Cadastre os prêmios antes de abrir a próxima rodada.');
      require(state.prizes.length < MAX_PRIZES, 'Use até 12 prêmios.');
      const name = String(action.name ?? '').trim();
      require(name.length > 0 && name.length <= 60, 'Escreva um nome de até 60 caracteres.');
      const platform = String(action.platform ?? '').trim();
      require(platform.length <= 60, 'A plataforma deve ter até 60 caracteres.');
      state.prizes.push({ id: crypto.randomUUID(), name, platform, stock: integer(action.stock, 1, 99, 'Estoque'), weight: integer(action.weight, 1, 100, 'Peso'), mystery: action.mystery === true });
      return;
    }
    case 'removePrize':
      require(!blockingPrizeChanges(round), 'Encerre a rodada antes de remover um prêmio.');
      state.prizes = state.prizes.filter(p => p.id !== action.id);
      return;
    case 'open': {
      require(!blockingPrizeChanges(round), 'Encerre a rodada atual primeiro.');
      require(available(state).length > 0, 'Cadastre pelo menos um prêmio com estoque.');
      const name = String(action.name ?? '').trim();
      require(name.length > 0 && name.length <= 60, 'Escreva um título de até 60 caracteres.');
      state.round = newRound(name, now, integer(action.minutes, 1, 120, 'Duração'), integer(action.claimSeconds, 10, 180, 'Prazo'), integer(action.cooldown, 0, 10, 'Intervalo'));
      return;
    }
    case 'close':
      require(round?.phase === 'open', 'As inscrições já estão fechadas.');
      round.phase = 'closed';
      return;
    case 'cancel':
      require(round && ['open', 'closed', 'claim', 'prizeReady'].includes(round.phase), 'A rodada já terminou ou está girando.');
      round.phase = 'cancelled';
      round.spin = null;
      round.people = []; round.pending = []; round.waiting = []; round.rejected = []; round.skipped = [];
      round.winner = null; round.claimAt = 0;
      return;
    case 'finish':
      require(round?.phase === 'done', 'Aguarde o fim do sorteio para encerrar a lista.');
      round.phase = 'finished';
      round.spin = null;
      return;
    case 'spinPeople': {
      require(available(state).length > 0, 'Cadastre um prêmio em estoque antes de sortear outra pessoa.');
      require(round && (round.phase === 'closed' || round.phase === 'done' || (round.phase === 'claim' && now >= round.claimAt)), 'Feche as inscrições e aguarde o prazo de confirmação.');
      const skipped = ['claim', 'done'].includes(round.phase) ? [...round.skipped, round.winner.id] : round.skipped;
      const pool = round.people.filter(p => !skipped.includes(p.id));
      require(pool.length > 0, 'Não há outros participantes nesta rodada.');
      round.skipped = skipped;
      round.result = null;
      round.confirmation = '';
      const winner = pool[randomIndex(pool.length)];
      round.winner = winner;
      round.spin = { stage: 'people', start: now, entries: pool, index: pool.findIndex(p => p.id === winner.id) };
      round.claimAt = now + SPIN_MS + round.claimSeconds * 1000;
      round.phase = 'peopleSpin';
      return;
    }
    case 'confirmDemo':
      require(actor.demo && round?.phase === 'claim' && now < round.claimAt, 'Confirmação indisponível.');
      round.phase = 'prizeReady';
      round.confirmation = 'demo';
      return;
    case 'spinPrize': {
      require(round?.phase === 'prizeReady', 'Aguarde a confirmação do vencedor.');
      const pool = available(state);
      require(pool.length > 0, 'Não há prêmios em estoque.');
      let roll = randomIndex(pool.reduce((total, p) => total + p.weight, 0));
      const index = pool.findIndex(p => (roll -= p.weight) < 0);
      const prize = pool[index];
      round.spin = { stage: 'prize', start: now, entries: pool.map(labelPrize), index };
      prize.stock -= 1;
      round.result = { id: crypto.randomUUID(), roundId: round.id, person: personView(round.winner), prize: prize.name, prizeId: prize.id,
        platform: prize.platform || '', contactEmail: '', contactProvider: '',
        delivered: false, cancelled: false, published: false, revealAt: now + SPIN_MS };
      state.history.unshift(round.result);
      state.history = state.history.slice(0, 200);
      round.phase = 'prizeSpin';
      return;
    }
    case 'deliver': {
      const entry = state.history.find(h => h.id === action.id && h.revealAt <= now);
      require(entry && !entry.cancelled, 'Entrega indisponível.');
      // O e-mail é opcional: se a pessoa mandar, fica salvo; se não, a entrega
      // pode ser combinada por outro caminho e marcada normalmente.
      entry.delivered = true;
      if (round?.result?.id === entry.id) round.result.delivered = true;
      return;
    }
    case 'reopenDelivery': {
      const entry = state.history.find(h => h.id === action.id && h.revealAt <= now);
      require(entry && entry.delivered && !entry.cancelled, 'Entrega indisponível.');
      entry.delivered = false;
      if (round?.result?.id === entry.id) round.result.delivered = false;
      return;
    }
    case 'setDeliveryContact': {
      const entry = state.history.find(h => h.id === action.id && h.revealAt <= now);
      require(entry && !entry.cancelled, 'Resultado indisponível.');
      const platform = String(action.platform ?? entry.platform ?? '').trim();
      require(platform.length <= 60, 'A plataforma deve ter até 60 caracteres.');
      const contact = String(action.email ?? '').trim() ? parseContactEmail(action.email) : null;
      entry.platform = platform;
      entry.contactEmail = contact?.email || '';
      entry.contactProvider = contact?.provider || '';
      if (round?.result?.id === entry.id) {
        round.result.platform = entry.platform;
        round.result.contactEmail = entry.contactEmail;
        round.result.contactProvider = entry.contactProvider;
      }
      return;
    }
    case 'cancelDelivery': {
      const entry = state.history.find(h => h.id === action.id && h.revealAt <= now);
      require(entry && !entry.delivered && !entry.cancelled, 'Só é possível cancelar uma entrega pendente.');
      const reason = String(action.reason ?? '').trim();
      require(reason.length > 0 && reason.length <= 120, 'Informe um motivo de até 120 caracteres.');
      entry.cancelled = true;
      entry.published = false;
      entry.reason = reason;
      entry.contactEmail = '';
      entry.contactProvider = '';
      const prize = state.prizes.find(p => p.id === entry.prizeId);
      if (prize) prize.stock = Math.min(99, prize.stock + 1);
      if (round?.result?.id === entry.id) {
        round.result.cancelled = true;
        round.result.contactEmail = '';
        round.result.contactProvider = '';
      }
      return;
    }
    case 'publishResult':
    case 'unpublishResult': {
      const entry = state.history.find(h => h.id === action.id && h.revealAt <= now);
      require(entry && !entry.cancelled, 'Resultado indisponível.');
      entry.published = action.type === 'publishResult';
      if (round?.result?.id === entry.id) round.result.published = entry.published;
      return;
    }
    default: throw new Error('Ação desconhecida.');
  }
}

// Chamado somente pelo webhook autenticado da Twitch, nunca por /action.
export function confirmFromChat(state, chatterId, channelId, sentAt, ownerId, now = Date.now()) {
  const round = state.round;
  settle(round, now);
  if (state.chatStatus !== 'enabled' || channelId !== ownerId ||
      round?.phase !== 'claim' || round.winner?.id !== chatterId ||
      !Number.isFinite(sentAt) || sentAt < round.claimAt - round.claimSeconds * 1000 ||
      sentAt >= round.claimAt || now > round.claimAt + 10000) return false;
  round.phase = 'prizeReady';
  round.confirmation = 'chat';
  return true;
}

// Somente a conta sorteada pode fornecer o e-mail pelo chat após o prêmio.
// Se houver mais de um prêmio pendente, usa o resultado mais recente sem e-mail.
export function captureEmailFromChat(state, chatterId, channelId, text, ownerId, now = Date.now()) {
  if (state.chatStatus !== 'enabled' || channelId !== ownerId ||
      typeof text !== 'string' || text.length > 500) return false;
  const candidates = text.match(/[\p{L}\p{N}!#$%&'*+/=?^_`{|}~.-]+@[\p{L}\p{N}.-]+/gu) || [];
  if (candidates.length !== 1) return false;
  let contact;
  try { contact = parseContactEmail(candidates[0].replace(/[.,!?;:]+$/u, '')); }
  catch { return false; }
  const entry = state.history.find(h => h.person.id === chatterId && !h.cancelled && !h.delivered &&
    h.platform && !h.contactEmail && h.revealAt <= now && now - h.revealAt <= 30 * 60000);
  if (!entry) return false;
  entry.contactEmail = contact.email;
  entry.contactProvider = contact.provider;
  if (state.round?.result?.id === entry.id) {
    state.round.result.contactEmail = contact.email;
    state.round.result.contactProvider = contact.provider;
  }
  return true;
}
