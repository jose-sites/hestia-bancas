import { GAME_BY_ID, GAME_CATALOG } from '../docs/dynamics-catalog.js';
import { READY_GAMES, sha256, simulateGame } from '../docs/dynamics-engine.js';

const fail = (message, status = 409) => Object.assign(new Error(message), { status });
const selectOne = (sql, query, ...args) => sql.exec(query, ...args).toArray()[0] || null;
const rows = (sql, query, ...args) => sql.exec(query, ...args).toArray();
const secret = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
const integer = (value, min, max, name) => {
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) throw fail(`${name}: escolha entre ${min} e ${max}.`, 400);
  return number;
};

export function prepareDynamics(sql) {
  sql.exec(`CREATE TABLE IF NOT EXISTS dynamic_rounds (
    id TEXT PRIMARY KEY, game_id TEXT NOT NULL, phase TEXT NOT NULL, created_at INTEGER NOT NULL,
    closes_at INTEGER NOT NULL, starts_at INTEGER, ends_at INTEGER, duration INTEGER NOT NULL,
    max_people INTEGER NOT NULL, win_count INTEGER NOT NULL, prize_json TEXT NOT NULL,
    seed TEXT NOT NULL, commitment TEXT NOT NULL, client_seed TEXT,
    snapshot_json TEXT, replay_json TEXT, outcome_json TEXT, cancel_reason TEXT)`);
  sql.exec(`CREATE TABLE IF NOT EXISTS dynamic_participants (
    round_id TEXT NOT NULL, user_id TEXT NOT NULL, pid TEXT NOT NULL,
    name TEXT NOT NULL, avatar TEXT NOT NULL, joined_at INTEGER NOT NULL,
    PRIMARY KEY (round_id,user_id), UNIQUE (round_id,pid))`);
  sql.exec('CREATE INDEX IF NOT EXISTS dynamic_participants_round ON dynamic_participants(round_id,joined_at)');
  sql.exec(`CREATE TABLE IF NOT EXISTS dynamic_claims (
    id TEXT PRIMARY KEY, round_id TEXT NOT NULL, user_id TEXT NOT NULL, pid TEXT NOT NULL,
    prize_json TEXT NOT NULL, deadline_at INTEGER NOT NULL, status TEXT NOT NULL,
    private_cipher TEXT, submitted_at INTEGER, paid_at INTEGER, admin_note TEXT,
    UNIQUE(round_id,user_id))`);
  sql.exec('CREATE INDEX IF NOT EXISTS dynamic_claims_user ON dynamic_claims(user_id,deadline_at)');
  sql.exec(`CREATE TABLE IF NOT EXISTS dynamic_audit (
    id TEXT PRIMARY KEY, round_id TEXT NOT NULL, claim_id TEXT, actor_id TEXT NOT NULL,
    action TEXT NOT NULL, reason TEXT, created_at INTEGER NOT NULL)`);
  sql.exec(`CREATE TABLE IF NOT EXISTS dynamic_analytics (
    id TEXT PRIMARY KEY, event TEXT NOT NULL, visit_id TEXT NOT NULL, source TEXT NOT NULL,
    page TEXT NOT NULL, round_id TEXT, created_at INTEGER NOT NULL)`);
  sql.exec('CREATE INDEX IF NOT EXISTS dynamic_analytics_date ON dynamic_analytics(created_at,event)');
}

function current(sql) {
  return selectOne(sql, 'SELECT * FROM dynamic_rounds ORDER BY created_at DESC LIMIT 1');
}

function roster(sql, roundId) {
  return rows(sql, 'SELECT pid AS id, name, avatar, user_id AS userId FROM dynamic_participants WHERE round_id = ? ORDER BY joined_at, pid', roundId);
}

function settle(sql, round, now) {
  if (!round) return;
  if (round.phase === 'open' && now >= round.closes_at) {
    sql.exec("UPDATE dynamic_rounds SET phase = 'closed' WHERE id = ? AND phase = 'open'", round.id);
    round.phase = 'closed';
  }
  if (round.phase === 'running' && now >= round.ends_at) {
    const result = JSON.parse(round.outcome_json || '{}');
    const prize = JSON.parse(round.prize_json);
    if (prize.type !== 'none') for (const winner of result.winners || []) {
      const person = selectOne(sql, 'SELECT user_id AS id FROM dynamic_participants WHERE round_id = ? AND pid = ?', round.id, winner.id);
      if (person) sql.exec("INSERT OR IGNORE INTO dynamic_claims (id,round_id,user_id,pid,prize_json,deadline_at,status) VALUES (?,?,?,?,?,?,'awaiting_data')",
        crypto.randomUUID(), round.id, person.id, winner.id, round.prize_json, round.ends_at + 24 * 3600000);
    }
    sql.exec("UPDATE dynamic_rounds SET phase = 'finished' WHERE id = ? AND phase = 'running'", round.id);
    round.phase = 'finished';
  }
}

function claimView(sql, actor, now) {
  if (!actor) return [];
  const records = actor.admin
    ? rows(sql, 'SELECT * FROM dynamic_claims ORDER BY deadline_at DESC LIMIT 100')
    : rows(sql, 'SELECT * FROM dynamic_claims WHERE user_id = ? ORDER BY deadline_at DESC LIMIT 20', actor.id);
  return records.map(row => {
    const expired = row.status === 'awaiting_data' && now >= row.deadline_at;
    if (expired) sql.exec("UPDATE dynamic_claims SET status='expired' WHERE id=? AND status='awaiting_data'", row.id);
    const person = selectOne(sql, 'SELECT name FROM dynamic_participants WHERE round_id=? AND user_id=?',row.round_id,row.user_id);
    return { id:row.id, roundId:row.round_id, person:person?.name || 'Participante',
      prize:JSON.parse(row.prize_json), deadlineAt:row.deadline_at,
      status:expired ? 'expired' : row.status, submittedAt:row.submitted_at,
      paidAt:row.paid_at, note:row.admin_note || '',
      encryptedDetails:row.private_cipher || null };
  });
}

function publicRound(sql, round, actor, now) {
  if (!round) return null;
  const participants = roster(sql, round.id);
  const result = round.outcome_json ? JSON.parse(round.outcome_json) : null;
  const replay = round.replay_json ? JSON.parse(round.replay_json) : null;
  const reveal = ['finished', 'cancelled'].includes(round.phase);
  const elapsed = round.starts_at ? Math.max(0, Math.min(1, (now - round.starts_at) / (round.duration * 1000))) : 0;
  const framesUntilNow = replay && round.phase === 'running' ? Math.max(1, Math.floor(elapsed * replay.frames.length)) : 0;
  const visibleFrames = replay && round.phase === 'running'
    ? replay.frames.slice(Math.max(0, framesUntilNow - 2), framesUntilNow)
    : reveal ? replay?.frames.slice(-2) || [] : [];
  return { id: round.id, game: GAME_BY_ID.get(round.game_id), phase: round.phase,
    createdAt: round.created_at, closesAt: round.closes_at, startsAt: round.starts_at,
    endsAt: round.ends_at, duration: round.duration, maxPeople: round.max_people,
    winCount: round.win_count, commitment: round.commitment,
    clientSeed: reveal ? round.client_seed : null, serverSeed: reveal ? round.seed : null,
    participants: participants.map(({ id, name, avatar }) => ({ id, name, avatar })),
    joined: Boolean(actor && participants.some(p => p.userId === actor.id)),
    prize: JSON.parse(round.prize_json), frames: visibleFrames,
    winners: reveal && result ? result.winners : [],
    ranking: reveal && result ? result.ranking : [],
    rules: reveal && result ? result.rules : null,
    cancelReason: reveal ? round.cancel_reason : null,
  };
}

function parsePrize(raw) {
  if (!raw || !['none', 'pix', 'platform', 'custom'].includes(raw.type)) throw fail('Tipo de prêmio inválido.', 400);
  const description = String(raw.description ?? '').trim();
  if (description.length > 100 || (raw.type !== 'none' && !description)) throw fail('Descreva o prêmio em até 100 caracteres.', 400);
  const amountCents = integer(raw.amountCents ?? 0, 0, 1000000, 'Valor em centavos');
  if (raw.type === 'pix' && !amountCents) throw fail('Informe o valor do Pix.', 400);
  const platform = String(raw.platform ?? '').trim();
  if (platform.length > 60 || (raw.type === 'platform' && !platform)) throw fail('Informe a plataforma.', 400);
  return { type: raw.type, description, amountCents, platform };
}

function state(sql, actor, now) {
  const round = current(sql);
  settle(sql, round, now);
  const analytics = actor?.admin ? {
    pageViews:selectOne(sql,"SELECT COUNT(*) AS total FROM dynamic_analytics WHERE event='page_view'")?.total || 0,
    estimatedVisits:selectOne(sql,'SELECT COUNT(DISTINCT visit_id) AS total FROM dynamic_analytics')?.total || 0,
    uniqueParticipants:selectOne(sql,'SELECT COUNT(DISTINCT user_id) AS total FROM dynamic_participants')?.total || 0,
    participations:selectOne(sql,'SELECT COUNT(*) AS total FROM dynamic_participants')?.total || 0,
  } : undefined;
  return { serverTime: now, viewer: actor ? { name: actor.name, login: actor.login, admin: Boolean(actor.admin) } : null,
    current: publicRound(sql, round, actor, now),
    readyGames: GAME_CATALOG.filter(g => READY_GAMES.has(g.id)),
    claims: claimView(sql, actor, now),
    analytics,
    // Os demais títulos ficam no catálogo do código para expansão, sem oferecer jogos incompletos.
  };
}

export async function dynamicsRequest(sql, action, actor, now = Date.now()) {
  if (!action) return state(sql, actor, now);
  if (action.type === 'track') {
    if (!['page_view','prize_open'].includes(action.event) || !['inicio','jogo','premios','verificar'].includes(action.page) ||
        !/^[a-f\d-]{36}$/i.test(action.visitId || '') || !/^[a-f\d-]{36}$/i.test(action.eventId || '') ||
        !['twitch','direct','other'].includes(action.source))
      throw fail('Evento inválido.',400);
    if ((selectOne(sql,'SELECT COUNT(*) AS total FROM dynamic_analytics WHERE visit_id=? AND created_at>=?',
      action.visitId,now-24*3600000)?.total || 0) >= 100) return {ok:true,limited:true};
    const currentRound = current(sql);
    sql.exec('INSERT OR IGNORE INTO dynamic_analytics (id,event,visit_id,source,page,round_id,created_at) VALUES (?,?,?,?,?,?,?)',
      action.eventId,action.event,action.visitId,action.source,action.page,currentRound?.id || null,now);
    return { ok:true };
  }
  if (action.type === 'submitClaim') {
    if (!actor?.id) throw fail('Entre com a Twitch para resgatar.', 401);
    const claim = selectOne(sql, 'SELECT * FROM dynamic_claims WHERE id=? AND user_id=?',action.id,actor.id);
    if (!claim) throw fail('Este resgate não pertence à sua conta.', 403);
    if (JSON.parse(claim.prize_json).type !== action.kind) throw fail('Tipo de resgate não corresponde ao prêmio.',400);
    if (claim.status === 'awaiting_data' && now >= claim.deadline_at) {
      sql.exec("UPDATE dynamic_claims SET status='expired' WHERE id=?",claim.id);
      throw fail('O prazo para enviar os dados terminou.');
    }
    if (!['awaiting_data','correction'].includes(claim.status)) throw fail('Este resgate já foi enviado ou encerrado.');
    if (typeof action.encryptedDetails !== 'string' || action.encryptedDetails.length > 6000) throw fail('Dados de resgate inválidos.',400);
    sql.exec("UPDATE dynamic_claims SET status='pending',private_cipher=?,submitted_at=?,admin_note=NULL WHERE id=? AND status IN ('awaiting_data','correction')",
      action.encryptedDetails,now,claim.id);
    sql.exec('INSERT INTO dynamic_audit (id,round_id,claim_id,actor_id,action,reason,created_at) VALUES (?,?,?,?,?,?,?)',
      crypto.randomUUID(),claim.round_id,claim.id,actor.id,'submit',null,now);
    return state(sql,actor,now);
  }
  if (action.type === 'join') {
    if (!actor?.id) throw fail('Entre com a Twitch para participar.', 401);
    const round = current(sql);
    settle(sql, round, now);
    if (!round || round.phase !== 'open' || now >= round.closes_at) throw fail('Inscrições encerradas.');
    if (selectOne(sql, 'SELECT pid FROM dynamic_participants WHERE round_id = ? AND user_id = ?', round.id, actor.id)) return state(sql, actor, now);
    const count = selectOne(sql, 'SELECT COUNT(*) AS total FROM dynamic_participants WHERE round_id = ?', round.id).total;
    if (count >= round.max_people) throw fail('Todas as vagas foram preenchidas.');
    const name = String(actor.name || actor.login || '').trim().slice(0, 64);
    const avatar = /^https:\/\/[a-z0-9.-]+\.(?:jtvnw\.net|twitchcdn\.net)\//i.test(actor.avatar || '') ? actor.avatar.slice(0, 500) : '';
    if (!name) throw fail('Conta Twitch inválida.', 400);
    sql.exec('INSERT INTO dynamic_participants (round_id,user_id,pid,name,avatar,joined_at) VALUES (?,?,?,?,?,?)',
      round.id, actor.id, crypto.randomUUID(), name, avatar, now);
    return state(sql, actor, now);
  }
  if (!actor?.admin) throw fail('Ação exclusiva da administradora.', 403);
  if (['markPaid','requestCorrection','reopenClaim','cancelClaim'].includes(action.type)) {
    const claim = selectOne(sql,'SELECT * FROM dynamic_claims WHERE id=?',action.id);
    if (!claim) throw fail('Resgate não encontrado.',404);
    const reason = String(action.reason || '').trim();
    const nextStatus = { markPaid:'paid', requestCorrection:'correction',reopenClaim:'awaiting_data',cancelClaim:'cancelled' }[action.type];
    if (action.type === 'markPaid' && claim.status !== 'pending') throw fail('Aguardando dados antes de marcar pago.');
    if (action.type === 'requestCorrection' && claim.status !== 'pending') throw fail('Só é possível pedir correção de dados recebidos.');
    if (action.type === 'reopenClaim' && !['expired','cancelled'].includes(claim.status)) throw fail('Só resgates expirados ou cancelados podem ser reabertos.');
    if (action.type === 'cancelClaim' && claim.status === 'paid') throw fail('Um pagamento registrado não pode ser cancelado.');
    if (action.type !== 'markPaid' && (!reason || reason.length > 120)) throw fail('Informe uma justificativa de até 120 caracteres.',400);
    sql.exec('UPDATE dynamic_claims SET status=?,admin_note=?,paid_at=?,deadline_at=? WHERE id=?',
      nextStatus, reason || null,action.type === 'markPaid' ? now : claim.paid_at,
      action.type === 'reopenClaim' ? now + 24 * 3600000 : claim.deadline_at,claim.id);
    sql.exec('INSERT INTO dynamic_audit (id,round_id,claim_id,actor_id,action,reason,created_at) VALUES (?,?,?,?,?,?,?)',
      crypto.randomUUID(),claim.round_id,claim.id,actor.id,action.type,reason||null,now);
    return state(sql,actor,now);
  }
  if (action.type === 'open') {
    // Compromisso publicado antes de receber a primeira inscrição.
    const game = GAME_BY_ID.get(action.gameId);
    if (!game || !READY_GAMES.has(game.id)) throw fail('Esta modalidade ainda não está pronta.', 400);
    const minutes = integer(action.minutes, 1, 120, 'Inscrições em minutos');
    const duration = integer(action.duration, 15, 180, 'Duração da partida');
    const maxPeople = integer(action.maxPeople, 1, 1000, 'Máximo de participantes');
    const winCount = integer(action.winCount, 1, 5, 'Quantidade de vencedores');
    const prize = parsePrize(action.prize);
    const seed = secret();
    const commitment = await sha256(seed);
    const existing = current(sql);
    now = Date.now();
    settle(sql, existing, now);
    if (existing && ['open', 'closed', 'running'].includes(existing.phase)) throw fail('Encerre a dinâmica anterior antes de abrir outra.');
    sql.exec('INSERT INTO dynamic_rounds (id,game_id,phase,created_at,closes_at,duration,max_people,win_count,prize_json,seed,commitment) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      crypto.randomUUID(), game.id, 'open', now, now + minutes * 60000, duration, maxPeople, winCount, JSON.stringify(prize), seed, commitment);
    return state(sql, actor, now);
  }
  const round = current(sql);
  settle(sql, round, now);
  if (!round) throw fail('Nenhuma dinâmica aberta.');
  if (action.type === 'close') {
    if (round.phase !== 'open') throw fail('Inscrições não estão abertas.');
    sql.exec("UPDATE dynamic_rounds SET phase = 'closed' WHERE id = ?", round.id);
  } else if (action.type === 'start') {
    if (!['open', 'closed'].includes(round.phase)) throw fail('A partida não pode começar agora.');
    // Fixa a lista antes da primeira operação assíncrona (hash e simulação).
    if (round.phase === 'open') sql.exec("UPDATE dynamic_rounds SET phase='closed' WHERE id=? AND phase='open'", round.id);
    const participants = roster(sql, round.id);
    if (!participants.length) throw fail('Aguarde pelo menos um participante.');
    const clientSeed = await sha256(JSON.stringify(participants.map(p => p.id)));
    const replay = await simulateGame(round.game_id, participants, round.seed, clientSeed);
    const ranking = replay.ranking.map(pid => {
      const person = participants.find(p => p.id === pid);
      return { id: pid, name: person.name };
    });
    const fresh = current(sql);
    settle(sql, fresh, Date.now());
    if (fresh?.id !== round.id || !['open', 'closed'].includes(fresh.phase)) throw fail('A partida mudou durante a preparação.');
    const startsAt = Date.now();
    sql.exec("UPDATE dynamic_rounds SET phase='running', starts_at=?, ends_at=?, client_seed=?, snapshot_json=?, replay_json=?, outcome_json=? WHERE id=? AND phase IN ('open','closed')",
      startsAt, startsAt + round.duration * 1000, clientSeed,
      JSON.stringify(participants.map(({ id, name }) => ({ id, name }))), JSON.stringify(replay),
      JSON.stringify({ winners: ranking.slice(0, Math.min(ranking.length, round.win_count)), ranking, rules: replay.rule }), round.id);
  } else if (action.type === 'cancel') {
    const reason = String(action.reason || '').trim();
    if (!reason || reason.length > 120) throw fail('Informe um motivo de até 120 caracteres.', 400);
    if (['finished', 'cancelled'].includes(round.phase)) throw fail('Resultado já encerrado.');
    sql.exec("UPDATE dynamic_rounds SET phase = 'cancelled', cancel_reason = ? WHERE id = ?", reason, round.id);
  } else throw fail('Ação desconhecida.', 400);
  return state(sql, actor, Date.now());
}
