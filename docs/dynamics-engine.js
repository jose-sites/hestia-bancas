import { GAME_BY_ID } from './dynamics-catalog.js';
import { EXTRA_GAMES } from './dynamics-more.js';

// Somente modalidades com simulação, visualização e testes reais entram em produção.
export const READY_GAMES = new Set(['corrida-tigres', 'piso-lava', 'cabo-guerra', 'caca-tesouro', 'danca-cadeiras', ...EXTRA_GAMES.keys()]);

const utf8 = new TextEncoder();
export async function sha256(text) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', utf8.encode(text)));
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

async function randomStream(hex) {
  const keyBytes = Uint8Array.from(hex.match(/../g), byte => parseInt(byte, 16));
  const key = await crypto.subtle.importKey('raw', keyBytes, 'AES-CTR', false, ['encrypt']);
  const output = await crypto.subtle.encrypt({ name: 'AES-CTR', counter: new Uint8Array(16), length: 128 },
    key, new Uint8Array(2 * 1024 * 1024));
  const numbers = new DataView(output);
  let offset = 0;
  return () => {
    if (offset + 4 > numbers.byteLength) throw new Error('Limite de aleatoriedade da partida atingido.');
    const value = numbers.getUint32(offset, false) / 4294967296;
    offset += 4;
    return value;
  };
}
const unit = (random, low = 0, high = 1) => low + (high - low) * random();
const round = value => Math.round(value * 100) / 100;
const frame = (tick, people, extra = {}) => ({ tick, people: (people.length > 40 ? [...people].sort((a,b) => b.score - a.score).slice(0,40) : people).map(p => ({ id: p.id, x: round(p.x ?? 0), y: round(p.y ?? 0),
  score: round(p.score ?? 0), alive: p.alive !== false, team: p.team ?? null })), ...extra });
const rank = people => [...people].sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));

function race(people, random) {
  const obstacles = [14, 30, 48, 70, 87].map((position, i) => ({ position, height: unit(random, .3, 1), phase: i }));
  const frames = [];
  for (let tick = 0; tick <= 70; tick++) {
    for (const p of people) {
      if (!tick) { p.speed = unit(random, 1.08, 1.28); p.energy = unit(random, .8, 1.2); p.lastObstacle = -1; }
      const previous = p.x;
      p.speed = Math.max(.5, Math.min(1.7, p.speed + unit(random, -.07, .07) + (p.energy - 1) * .01));
      p.x = Math.min(100, p.x + p.speed);
      for (let i = 0; i < obstacles.length; i++) {
        const obstacle = obstacles[i];
        if (previous < obstacle.position && p.x >= obstacle.position && p.lastObstacle < i) {
          p.lastObstacle = i;
          if (random() < obstacle.height * .72) p.x = Math.max(previous, p.x - unit(random, .8, 3));
          else p.speed = Math.min(1.7, p.speed + .12);
        }
      }
      p.score = p.x;
    }
    if (tick % 2 === 0) frames.push(frame(tick, people, { obstacles }));
  }
  return { frames, ranking: rank(people).map(p => p.id), rule: 'Distância após 70 instantes, com velocidade e obstáculos visíveis.' };
}

function lava(people, random) {
  let tiles = Array.from({ length: 16 }, (_, i) => i);
  const frames = [];
  for (let tick = 0; tick < 16; tick++) {
    if (tick && tiles.length > 1) {
      const removed = tiles.splice(Math.floor(random() * tiles.length), 1)[0];
      for (const p of people) {
        if (!p.alive) continue;
        if (p.tile === removed) p.alive = false;
        else if (random() < .4) p.tile = tiles[Math.floor(random() * tiles.length)];
      }
    }
    for (const p of people) {
      if (!tick) { p.tile = Math.floor(random() * 16); p.alive = true; }
      if (p.alive) p.score = tick + 1;
      p.x = p.tile % 4 * 25 + 12.5;
      p.y = Math.floor(p.tile / 4) * 25 + 12.5;
    }
    frames.push(frame(tick, people, { tiles: [...tiles] }));
  }
  return { frames, ranking: rank(people).map(p => p.id), rule: 'Último tigre sobre as plataformas; empate por tempo sobrevivido e ID.' };
}

function tug(people, random) {
  // Sorteio de equipes antes do início; a força muda por instante com fadiga.
  const shuffled = [...people].sort(() => 0); // embaralhamento Fisher-Yates determinístico
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  shuffled.forEach((p, i) => { p.team = i % 2; p.power = unit(random, .9, 1.1); });
  let rope = 0;
  const frames = [];
  for (let tick = 0; tick <= 50; tick++) {
    const force = [0, 0];
    for (const p of people) {
      const contribution = p.power * unit(random, .8, 1.2) * (1 - tick * .003);
      force[p.team] += contribution;
      p.score += contribution;
      p.x = p.team ? 75 + rope / 6 : 25 + rope / 6;
    }
    rope = Math.max(-100, Math.min(100, rope + (force[1] - force[0]) * 1.7));
    if (tick % 2 === 0) frames.push(frame(tick, people, { rope: round(rope), force: force.map(round) }));
  }
  const victor = rope >= 0 ? 1 : 0;
  return { frames, ranking: [...people].sort((a,b) => (b.team === victor) - (a.team === victor) || b.score - a.score).map(p => p.id),
    rule: 'Equipe que puxar a corda mais longe vence; participantes ranqueados pela força.' };
}

function treasure(people, random) {
  const chest = { x: Math.floor(random() * 7), y: Math.floor(random() * 7) };
  const frames = [];
  for (let tick = 0; tick <= 35; tick++) {
    for (const p of people) {
      if (!tick) { p.x = Math.floor(random() * 7); p.y = Math.floor(random() * 7); p.found = false; }
      if (!p.found) {
        const axis = random() < .5 ? 'x' : 'y';
        const delta = random() < .6 ? Math.sign(chest[axis] - p[axis]) : (random() < .5 ? -1 : 1);
        p[axis] = Math.max(0, Math.min(6, p[axis] + delta));
        if (p.x === chest.x && p.y === chest.y) { p.found = true; p.score = 100 + (35 - tick); }
      }
      if (!p.found) p.score = -Math.abs(p.x - chest.x) - Math.abs(p.y - chest.y);
    }
    frames.push(frame(tick, people, { chest: tick === 35 ? chest : null }));
  }
  return { frames, ranking: rank(people).map(p => p.id), rule: 'Encontrar o tesouro primeiro; depois distância final até ele.' };
}

function chairs(people, random) {
  const active = [...people];
  const frames = [];
  let tick = 0;
  while (active.length > 1) {
    // Com multidões, elimina em baterias até haver 25 tigres; evita replays gigantes.
    const seats = active.length > 25 ? Math.max(25, Math.floor(active.length * .8)) : active.length - 1;
    for (let i = 0; i < 8; i++) {
      for (const p of active) p.x = (p.x + unit(random, 4, 10)) % 100;
      frames.push(frame(tick++, people, { seats, music: i !== 7 }));
    }
    // Distâncias até assentos sorteados: quem ficar mais distante é eliminado.
    const distance = p => {
      const nearest = Math.round(p.x / 100 * seats - .5) + .5;
      return Math.abs(p.x - nearest * 100 / seats);
    };
    const losers = [...active].sort((a,b) => distance(b) - distance(a) || a.id.localeCompare(b.id))
      .slice(0, active.length - seats);
    for (const loser of losers) { loser.alive = false; active.splice(active.indexOf(loser), 1); }
    for (const p of active) p.score++;
    frames.push(frame(tick++, people, { seats, eliminated: losers.map(p=>p.id) }));
  }
  if (active[0]) active[0].score++;
  return { frames, ranking: rank(people).map(p => p.id), rule: 'A cada parada, uma cadeira a menos; fica fora quem estiver mais longe de uma.' };
}

const SIMULATORS = Object.freeze({ 'corrida-tigres': race, 'piso-lava': lava, 'cabo-guerra': tug,
  'caca-tesouro': treasure, 'danca-cadeiras': chairs });

export async function simulateGame(gameId, participants, serverSeed, clientSeed = 'hestia') {
  if (!GAME_BY_ID.has(gameId) || !READY_GAMES.has(gameId)) throw new Error('Modalidade ainda não disponível.');
  if (!Array.isArray(participants) || !participants.length || participants.length > 1000 ||
      participants.some(p => !/^[a-z0-9-]{1,40}$/i.test(p.id) || typeof p.name !== 'string' || p.name.length > 64))
    throw new Error('Participantes inválidos.');
  const people = participants.map(({ id, name }) => ({ id, name, x: 0, y: 0, score: 0, alive: true, team: null }));
  const digest = await sha256(`${serverSeed}:${clientSeed}:${gameId}:${JSON.stringify(people.map(p => p.id))}`);
  const outcome = (SIMULATORS[gameId] || EXTRA_GAMES.get(gameId))(people, await randomStream(digest));
  return { ...outcome, gameId, digest, participants: participants.map(({ id, name }) => ({ id, name })) };
}
