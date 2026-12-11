import assert from 'node:assert/strict';
import test from 'node:test';
import {
  GAMES, GAME_IDS, LIMITE_REAL, bacValue, bancoPede, basicStrategy, bjValue, isBlackjack,
  armaDe, bananaFromChat, dynamicsCommand, dynamicsSnapshot, META, ordemPorPosicao,
  playBacaraCoup, rng, seatLayout, seatPlan, simulateLeg,
  settleDynamics, simulateClimb, simulateMines, simulatePenalties, simulateRace,
} from '../docs/dynamics.js';

const admin = { id: 'hestia', name: 'Hestia', login: 'hestiafps_', admin: true };

function baseState(quantidade = 8) {
  return {
    round: {
      id: 'r1', phase: 'closed', skipped: [],
      people: Array.from({ length: quantidade }, (_, i) => ({ id: 'v' + i, name: 'Pessoa ' + (i + 1) })),
    },
    prizes: [], history: [], dynamics: null,
  };
}

const act = (state, type, extra = {}, actor = admin, now = Date.now()) =>
  dynamicsCommand(state, { type: 'dyn:' + type, ...extra }, actor, now);

// O site consulta /state a cada poucos segundos. O teste imita isso para que
// os prazos vençam como venceriam na live, em vez de pular o relógio de uma vez.
function pollUntil(state, inicio, condicao, limiteSegundos = 900) {
  for (let s = 0; s <= limiteSegundos; s += 3) {
    settleDynamics(state, inicio + s * 1000);
    if (condicao(state)) return inicio + s * 1000;
  }
  throw new Error('a mesa não fechou dentro do tempo esperado');
}
const maosFechadas = (state) => state.dynamics.tables.every(t => t.etapa === 'resultado');

test('valor da mão no blackjack trata o ás como 11 e cai para 1 ao estourar', () => {
  assert.deepEqual(bjValue(['A♠', 'K♥']), { total: 21, soft: true, estourou: false });
  assert.equal(isBlackjack(['A♠', 'K♥']), true);
  assert.equal(isBlackjack(['A♠', '9♥', 'A♦']), false);
  assert.equal(bjValue(['A♠', 'A♥', '9♦']).total, 21);
  assert.equal(bjValue(['A♠', '6♥']).soft, true);
  assert.equal(bjValue(['10♠', '7♥']).soft, false);
  assert.equal(bjValue(['K♠', 'Q♥', '5♦']).estourou, true);
  assert.equal(bjValue(['A♠', 'A♥', 'A♦', 'A♣', '7♠']).total, 21);
});

test('valor no bacará conta só a unidade e figuras valem zero', () => {
  assert.equal(bacValue(['K♠', 'Q♥']), 0);
  assert.equal(bacValue(['9♠', '7♥']), 6);
  assert.equal(bacValue(['A♠', '2♥', '3♦']), 6);
  assert.equal(bacValue(['10♠', '8♥']), 8);
});

test('tabela da terceira carta do banco segue o Punto Banco oficial', () => {
  // Punto parou: banco pede com 0 a 5 e para com 6 ou 7.
  for (let total = 0; total <= 5; total++) assert.equal(bancoPede(total, null), true, 'banco ' + total);
  assert.equal(bancoPede(6, null), false);
  assert.equal(bancoPede(7, null), false);
  // Punto pediu: a decisão depende da carta que ele tirou.
  for (let carta = 0; carta <= 9; carta++) {
    assert.equal(bancoPede(2, carta), true);
    assert.equal(bancoPede(7, carta), false);
  }
  assert.equal(bancoPede(3, 8), false);
  assert.equal(bancoPede(3, 7), true);
  assert.deepEqual([0, 1, 8, 9].map(c => bancoPede(4, c)), [false, false, false, false]);
  assert.deepEqual([2, 3, 4, 5, 6, 7].map(c => bancoPede(4, c)), [true, true, true, true, true, true]);
  assert.deepEqual([4, 5, 6, 7].map(c => bancoPede(5, c)), [true, true, true, true]);
  assert.deepEqual([0, 1, 2, 3, 8, 9].map(c => bancoPede(5, c)), [false, false, false, false, false, false]);
  assert.deepEqual([6, 7].map(c => bancoPede(6, c)), [true, true]);
  assert.deepEqual([0, 1, 2, 3, 4, 5, 8, 9].map(c => bancoPede(6, c)), Array(8).fill(false));
});

test('mão de bacará para no natural e nunca passa de três cartas', () => {
  for (let i = 0; i < 400; i++) {
    const shoe = [];
    const naipes = ['♠', '♥', '♦', '♣'];
    const figuras = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
    for (let d = 0; d < 2; d++) for (const n of naipes) for (const f of figuras) shoe.push(f + n);
    for (let k = shoe.length - 1; k > 0; k--) {
      const j = Math.floor(Math.random() * (k + 1));
      [shoe[k], shoe[j]] = [shoe[j], shoe[k]];
    }
    const coup = playBacaraCoup(shoe);
    assert.ok(coup.punto.length <= 3 && coup.banco.length <= 3);
    if (coup.natural) assert.ok(coup.punto.length === 2 && coup.banco.length === 2);
    assert.ok(['punto', 'banco', 'empate'].includes(coup.vencedor));
    assert.equal(coup.totalPunto, bacValue(coup.punto));
    assert.equal(coup.totalBanco, bacValue(coup.banco));
  }
});

test('estratégia básica responde o esperado nas mãos clássicas', () => {
  assert.equal(basicStrategy(['10♠', '6♥'], '7♦', false, false), 'pedir');
  assert.equal(basicStrategy(['10♠', '6♥'], '5♦', false, false), 'parar');
  assert.equal(basicStrategy(['10♠', '9♥'], 'A♦', false, false), 'parar');
  assert.equal(basicStrategy(['5♠', '6♥'], '9♦', true, false), 'dobrar');
  assert.equal(basicStrategy(['8♠', '8♥'], '10♦', true, true), 'dividir');
  assert.equal(basicStrategy(['A♠', 'A♥'], '6♦', true, true), 'dividir');
  assert.equal(basicStrategy(['10♠', '10♥'], '6♦', true, true), 'parar');
});

test('mesa única monta exatamente o número de lugares, de 3 a 30', () => {
  for (let n = 3; n <= 30; n++) {
    assert.deepEqual(seatPlan('blackjack', n, 'unica'), [n], 'blackjack ' + n);
    assert.equal(seatLayout(n).length, n, 'layout ' + n);
    for (const lugar of seatLayout(n)) {
      assert.ok(lugar.x >= 0 && lugar.x <= 1 && lugar.y >= 0 && lugar.y <= 1, `lugar fora da mesa em ${n}`);
    }
  }
});

test('modo cassino respeita o limite real da mesa e equilibra as mesas', () => {
  assert.equal(LIMITE_REAL.blackjack, 7);
  assert.equal(LIMITE_REAL.bacara, 14);
  assert.deepEqual(seatPlan('blackjack', 7, 'cassino'), [7]);
  assert.deepEqual(seatPlan('blackjack', 10, 'cassino'), [5, 5]);
  assert.deepEqual(seatPlan('blackjack', 15, 'cassino'), [5, 5, 5]);
  assert.deepEqual(seatPlan('blackjack', 25, 'cassino'), [7, 6, 6, 6]);
  assert.deepEqual(seatPlan('blackjack', 30, 'cassino'), [6, 6, 6, 6, 6]);
  assert.deepEqual(seatPlan('bacara', 30, 'cassino'), [10, 10, 10]);
  assert.deepEqual(seatPlan('bacara', 14, 'cassino'), [14]);
  for (let n = 1; n <= 30; n++) {
    const plano = seatPlan('blackjack', n, 'cassino');
    assert.equal(plano.reduce((a, b) => a + b, 0), n, 'soma ' + n);
    assert.ok(Math.max(...plano) <= Math.max(7, n <= 7 ? n : 7), 'limite ' + n);
  }
});

test('mesma semente reproduz a mesma corrida nos dois lados', () => {
  const a = simulateRace(12345, 15);
  const b = simulateRace(12345, 15);
  assert.deepEqual(a.ordem, b.ordem);
  assert.deepEqual(a.pista[0], b.pista[0]);
  assert.notDeepEqual(simulateRace(999, 15).ordem, a.ordem);
  const gerador = rng(7);
  assert.equal(gerador(), rng(7)());
});

test('todas as simulações classificam cada participante uma única vez', () => {
  for (const [nome, fn] of [['corrida', simulateRace], ['escalada', simulateClimb],
    ['penaltis', simulatePenalties], ['mina', simulateMines]]) {
    for (const count of [3, 5, 8, 15, 20, 30]) {
      const resultado = fn(count * 31 + 7, count, { podium: 3 });
      assert.equal(resultado.ordem.length, count, `${nome} com ${count}`);
      assert.equal(new Set(resultado.ordem).size, count, `${nome} repetiu alguém com ${count}`);
      for (const i of resultado.ordem) assert.ok(i >= 0 && i < count, `${nome} índice inválido`);
    }
  }
});

test('corrida chega ao fim e o primeiro colocado alcança a linha', () => {
  const corrida = simulateRace(2024, 15);
  const vencedor = corrida.ordem[0];
  assert.equal(corrida.pista[vencedor].at(-1), corrida.meta);
  assert.equal(corrida.pista.length, 15);
});

test('mina elimina até sobrar exatamente o pódio', () => {
  for (const count of [5, 12, 30]) {
    const mina = simulateMines(count * 13, count, { podium: 3 });
    const eliminados = new Set(mina.rodadas.flatMap(r => r.perdeu));
    assert.equal(count - eliminados.size, 3, 'sobraram diferente de 3 com ' + count);
  }
});

test('sorteio usa os aprovados da rodada e respeita o limite de vagas', () => {
  const state = baseState(20);
  act(state, 'criar', { game: 'corrida', lanes: 15 });
  act(state, 'sortear');
  assert.equal(state.dynamics.players.length, 15);
  assert.equal(new Set(state.dynamics.players.map(p => p.id)).size, 15);
  for (const player of state.dynamics.players) {
    assert.ok(state.round.people.some(p => p.id === player.id), 'sorteou alguém de fora da rodada');
    assert.ok(player.numero >= 1 && player.numero <= 15);
    assert.match(player.cor, /^#[0-9a-f]{6}$/i);
  }
});

test('sorteio ignora quem já foi retirado e exige rodada com gente', () => {
  const state = baseState(4);
  state.round.skipped = ['v0', 'v1'];
  act(state, 'criar', { game: 'corrida', lanes: 15 });
  act(state, 'sortear');
  assert.deepEqual(state.dynamics.players.map(p => p.id).sort(), ['v2', 'v3']);
  const vazio = baseState(0);
  act(vazio, 'criar', { game: 'corrida' });
  assert.throws(() => act(vazio, 'sortear'), /Aprove participantes/);
});

test('público não vê dinâmica de tela, mas vê a mesa de cartas', () => {
  const state = baseState(6);
  act(state, 'criar', { game: 'corrida', lanes: 4 });
  act(state, 'sortear');
  const dentro = state.dynamics.players[0];
  const fora = state.round.people.find(p => !state.dynamics.players.some(j => j.id === p.id));
  // Quem está fora da corrida e não é a apresentadora não vê nada.
  assert.equal(dynamicsSnapshot(state, { id: fora.id, name: fora.name }).visivel, false);
  assert.equal(dynamicsSnapshot(state, null).visivel, false);
  // Quem está correndo vê, senão não teria como jogar banana do celular.
  assert.equal(dynamicsSnapshot(state, { id: dentro.id, name: dentro.name }).visivel, true);
  assert.equal(dynamicsSnapshot(state, admin).visivel, true);
  const mesa = baseState(6);
  act(mesa, 'criar', { game: 'blackjack' });
  act(mesa, 'sortear');
  assert.equal(dynamicsSnapshot(mesa, { id: 'v0', name: 'Pessoa 1' }).visivel, true);
});

test('blackjack de 20 pessoas em mesa única distribui mão para todo mundo', () => {
  const state = baseState(25);
  const now = Date.now();
  act(state, 'criar', { game: 'blackjack', lanes: 20, mesa: 'unica', rounds: 2, bet: 100, banca: 1000 }, admin, now);
  act(state, 'sortear', {}, admin, now);
  assert.equal(state.dynamics.players.length, 20);
  act(state, 'comecar', {}, admin, now);
  const dyn = state.dynamics;
  assert.equal(dyn.tables.length, 1);
  assert.equal(dyn.tables[0].seats.length, 20);
  assert.equal(dyn.tables[0].maos.length, 20);
  assert.equal(dyn.tables[0].dealer.length, 2);
  for (const mao of dyn.tables[0].maos) {
    assert.equal(mao.cards.length, 2);
    assert.equal(mao.aposta, 100);
  }
  for (const player of dyn.players) assert.equal(player.banca, 900);
  // Carta tapada do dealer não aparece antes da hora.
  const publico = dynamicsSnapshot(state, { id: dyn.players[0].id, name: dyn.players[0].name }, now);
  assert.equal(publico.tables[0].dealer.length, 1);
  assert.equal(publico.tables[0].dealerAberto, false);
  assert.equal(publico.tables[0].cartasRestantes > 0, true);
  assert.equal(JSON.stringify(publico).includes('"shoe"'), false, 'o baralho não pode vazar');
});

test('prazo vencido joga pela estratégia básica e a mesa chega ao resultado', () => {
  const state = baseState(10);
  const now = Date.now();
  act(state, 'criar', { game: 'blackjack', lanes: 8, rounds: 2, turnSeconds: 20 }, admin, now);
  act(state, 'sortear', {}, admin, now);
  act(state, 'comecar', {}, admin, now);
  const fim = pollUntil(state, now, maosFechadas);
  // Com oito pessoas ausentes, a mão não pode passar de dois minutos de live.
  assert.ok(fim - now <= 120000, 'a mão demorou ' + Math.round((fim - now) / 1000) + 's');
  const table = state.dynamics.tables[0];
  assert.equal(table.etapa, 'resultado');
  assert.equal(table.dealerAberto, true);
  assert.ok(table.ultimo, 'faltou o resumo da mão');
  for (const mao of table.maos) {
    assert.ok(['blackjack', 'ganhou', 'perdeu', 'empate', 'estourou', 'fora'].includes(mao.resultado));
  }
  const dealer = bjValue(table.dealer);
  if (table.maos.some(m => ['parou'].includes(m.estado))) {
    assert.ok(dealer.total >= 17 || dealer.estourou, 'dealer parou abaixo de 17');
  }
});

test('pessoa só joga na sua vez e a jogada move o turno', () => {
  const state = baseState(6);
  const now = Date.now();
  act(state, 'criar', { game: 'blackjack', lanes: 5, rounds: 1 }, admin, now);
  act(state, 'sortear', {}, admin, now);
  act(state, 'comecar', {}, admin, now);
  const dyn = state.dynamics;
  const table = dyn.tables[0];
  if (table.turno >= 0) {
    const daVez = dyn.players[table.maos[table.turno].playerIndex];
    const outro = dyn.players.find(p => p.id !== daVez.id);
    assert.throws(() => act(state, 'jogar', { acao: 'parar' }, { id: outro.id, name: outro.name }, now), /vez/);
    const antes = table.turno;
    act(state, 'jogar', { acao: 'parar' }, { id: daVez.id, name: daVez.name }, now);
    assert.notEqual(table.turno, antes);
  }
  assert.throws(() => act(state, 'jogar', { acao: 'parar' }, { id: 'ninguem', name: 'X' }, now), /não está nesta dinâmica/);
});

test('bacará aceita uma aposta por mão e paga comissão de 5% no banco', () => {
  const state = baseState(6);
  const now = Date.now();
  act(state, 'criar', { game: 'bacara', lanes: 5, rounds: 1, bet: 100, banca: 1000 }, admin, now);
  act(state, 'sortear', {}, admin, now);
  act(state, 'comecar', {}, admin, now);
  const dyn = state.dynamics;
  const pessoa = dyn.players[0];
  act(state, 'jogar', { acao: 'banco' }, { id: pessoa.id, name: pessoa.name }, now);
  assert.equal(pessoa.banca, 900);
  assert.throws(() => act(state, 'jogar', { acao: 'banco' }, { id: pessoa.id, name: pessoa.name }, now), /já está na mesa/);
  assert.throws(() => act(state, 'jogar', { acao: 'dragao' }, { id: dyn.players[1].id, name: 'x' }, now), /Punto, Banco ou Empate/);
  settleDynamics(state, now + 60 * 60000);
  const table = dyn.tables[0];
  assert.equal(table.etapa, 'resultado');
  const detalhe = table.ultimo.detalhes.find(d => d.playerIndex === 0);
  if (table.ultimo.vencedor === 'banco') assert.equal(detalhe.ganho, 195);
  else if (table.ultimo.vencedor === 'empate') assert.equal(detalhe.ganho, 100);
  else assert.equal(detalhe.ganho, 0);
});

test('bacará paga 8:1 no empate e devolve punto e banco', () => {
  const state = baseState(4);
  const now = Date.now();
  act(state, 'criar', { game: 'bacara', lanes: 3, rounds: 1, bet: 100, banca: 1000 }, admin, now);
  act(state, 'sortear', {}, admin, now);
  act(state, 'comecar', {}, admin, now);
  const dyn = state.dynamics;
  // Força um empate colocando um baralho conhecido na mesa.
  dyn.tables[0].shoe = ['5♠', '2♥', '3♦', '4♣', ...dyn.tables[0].shoe];
  act(state, 'jogar', { acao: 'empate' }, { id: dyn.players[0].id, name: 'a' }, now);
  act(state, 'jogar', { acao: 'punto' }, { id: dyn.players[1].id, name: 'b' }, now);
  settleDynamics(state, now + 60 * 60000);
  const ultimo = dyn.tables[0].ultimo;
  assert.equal(ultimo.vencedor, 'empate');
  assert.equal(ultimo.detalhes.find(d => d.playerIndex === 0).ganho, 900);
  assert.equal(ultimo.detalhes.find(d => d.playerIndex === 1).ganho, 100);
});

test('rodadas terminam no pódio ordenado pela banca', () => {
  const state = baseState(8);
  const now = Date.now();
  act(state, 'criar', { game: 'blackjack', lanes: 6, rounds: 2, podium: 3 }, admin, now);
  act(state, 'sortear', {}, admin, now);
  act(state, 'comecar', {}, admin, now);
  let marca = pollUntil(state, now, maosFechadas);
  act(state, 'proxima', {}, admin, marca);
  assert.equal(state.dynamics.roundNo, 2);
  marca = pollUntil(state, marca, maosFechadas);
  act(state, 'proxima', {}, admin, marca);
  const dyn = state.dynamics;
  assert.equal(dyn.phase, 'done');
  assert.equal(dyn.winners.length, 3);
  assert.deepEqual(dyn.winners.map(w => w.rank), [1, 2, 3]);
  for (let i = 1; i < dyn.winners.length; i++) {
    assert.ok(dyn.winners[i - 1].banca >= dyn.winners[i].banca, 'pódio fora de ordem');
  }
});

test('simulação se encerra sozinha quando a animação acaba', () => {
  const state = baseState(10);
  const now = Date.now();
  act(state, 'criar', { game: 'mina', lanes: 10, podium: 3 }, admin, now);
  act(state, 'sortear', {}, admin, now);
  act(state, 'comecar', {}, admin, now);
  assert.equal(state.dynamics.phase, 'running');
  settleDynamics(state, now + 1000);
  assert.equal(state.dynamics.phase, 'running');
  settleDynamics(state, now + 60000);
  assert.equal(state.dynamics.phase, 'done');
  assert.equal(state.dynamics.winners.length, 3);
  assert.deepEqual(state.dynamics.winners.map(w => w.rank), [1, 2, 3]);
});

test('todas as dinâmicas do catálogo rodam de ponta a ponta', () => {
  for (const game of GAME_IDS) {
    const state = baseState(30);
    const now = Date.now();
    act(state, 'criar', { game, rounds: 1, lanes: GAMES[game].defaultSeats }, admin, now);
    act(state, 'sortear', {}, admin, now);
    act(state, 'comecar', {}, admin, now);
    if (['blackjack', 'bacara'].includes(game)) {
      const marca = pollUntil(state, now, maosFechadas);
      act(state, 'proxima', {}, admin, marca);
    } else settleDynamics(state, now + 120000);
    assert.equal(state.dynamics.phase, 'done', game + ' não terminou');
    assert.equal(state.dynamics.winners.length, Math.min(3, state.dynamics.players.length), game + ' pódio errado');
    assert.ok(dynamicsSnapshot(state, admin, now + 7200000).visivel, game + ' sem visão');
  }
});

test('nomes de teste podem ser digitados sem rodada aberta', () => {
  const state = { round: null, prizes: [], history: [], dynamics: null };
  act(state, 'criar', { game: 'mina', podium: 3 });
  act(state, 'adicionar', { nomes: 'Ana\nBruno\nCarla\nDidi\n\n  Elis  ' });
  assert.deepEqual(state.dynamics.players.map(p => p.name), ['Ana', 'Bruno', 'Carla', 'Didi', 'Elis']);
  assert.ok(state.dynamics.players.every(p => p.teste === true));
  act(state, 'remover', { id: state.dynamics.players[1].id });
  assert.deepEqual(state.dynamics.players.map(p => p.numero), [1, 2, 3, 4]);
});

test('só a apresentadora controla a dinâmica', () => {
  const state = baseState(6);
  const viewer = { id: 'v0', name: 'Pessoa 1' };
  assert.throws(() => act(state, 'criar', { game: 'corrida' }, viewer), /exclusiva do apresentador/);
  act(state, 'criar', { game: 'corrida' });
  assert.throws(() => act(state, 'sortear', {}, viewer), /exclusiva do apresentador/);
  assert.throws(() => act(state, 'comecar', {}, viewer), /exclusiva do apresentador/);
  assert.throws(() => act(state, 'cancelar', {}, viewer), /exclusiva do apresentador/);
  assert.throws(() => act(state, 'criar', { game: 'corrida' }, null), /Entre com sua conta/);
  assert.throws(() => act(state, 'inventada', {}), /desconhecida/);
});

test('cancelar e limpar devolvem a sala ao estado vazio', () => {
  const state = baseState(6);
  act(state, 'criar', { game: 'blackjack', lanes: 5 });
  act(state, 'sortear');
  act(state, 'comecar');
  act(state, 'cancelar');
  assert.equal(state.dynamics.phase, 'cancelled');
  assert.deepEqual(state.dynamics.tables, []);
  act(state, 'limpar');
  assert.equal(state.dynamics, null);
  assert.equal(dynamicsSnapshot(state, admin), null);
});

test('a banca nunca fica negativa durante uma dinâmica longa', () => {
  const state = baseState(12);
  let now = Date.now();
  act(state, 'criar', { game: 'blackjack', lanes: 10, rounds: 12, bet: 100, banca: 500 }, admin, now);
  act(state, 'sortear', {}, admin, now);
  act(state, 'comecar', {}, admin, now);
  for (let rodada = 0; rodada < 12; rodada++) {
    now = pollUntil(state, now, maosFechadas);
    for (const player of state.dynamics.players) {
      assert.ok(player.banca >= 0, `banca negativa: ${player.name} ficou com ${player.banca}`);
    }
    act(state, 'proxima', {}, admin, now);
    if (state.dynamics.phase !== 'running') break;
  }
  assert.equal(state.dynamics.phase, 'done');
});

test('chave do OBS libera assistir a dinâmica restrita, mas não controlar', () => {
  const state = baseState(8);
  act(state, 'criar', { game: 'corrida', lanes: 6, visibility: 'admin' });
  act(state, 'sortear');
  const chave = dynamicsSnapshot(state, admin).admin.chaveObs;
  assert.match(chave, /^[0-9a-f]{32}$/);
  const anonimo = dynamicsSnapshot(state, null, Date.now(), '');
  assert.equal(anonimo.visivel, false);
  const tela = dynamicsSnapshot(state, null, Date.now(), chave);
  assert.equal(tela.visivel, true);
  assert.equal(tela.admin, undefined, 'a tela do OBS não pode receber os controles');
  assert.equal(tela.players.every(p => p.id === undefined), true, 'a tela do OBS não precisa dos IDs');
  // Troca o último caractere por outro diferente, seja ele qual for.
  const errada = chave.slice(0, -1) + (chave.at(-1) === '0' ? '1' : '0');
  assert.notEqual(errada, chave);
  assert.equal(dynamicsSnapshot(state, null, Date.now(), errada).visivel, false);
  assert.equal(dynamicsSnapshot(state, null, Date.now(), chave + 'a').visivel, false);
  // Quem tem a chave continua sem poder mexer na dinâmica.
  assert.throws(() => dynamicsCommand(state, { type: 'dyn:comecar', chaveObs: chave },
    { id: 'x', name: 'Tela' }), /exclusiva do apresentador/);
});

test('mesa de cartas pública dispensa chave', () => {
  const state = baseState(8);
  act(state, 'criar', { game: 'blackjack', lanes: 5, visibility: 'public' });
  act(state, 'sortear');
  assert.equal(dynamicsSnapshot(state, null, Date.now(), '').visivel, true);
});

// ----------------------------------------------- corrida por voltas e banana

const correr = (state, n = 8, extra = {}) => {
  const now = Date.now();
  act(state, 'criar', { game: 'corrida', lanes: n, voltas: 3, ...extra }, admin, now);
  act(state, 'sortear', {}, admin, now);
  act(state, 'comecar', {}, admin, now);
  return now;
};

test('a corrida começa correndo a primeira volta, com todo mundo saindo do zero', () => {
  const state = baseState(10);
  const now = correr(state, 8);
  const c = state.dynamics.corrida;
  assert.equal(c.volta, 1);
  assert.equal(c.fase, 'correndo');
  assert.deepEqual(c.partidas, new Array(8).fill(0));
  assert.equal(c.posicao.length, 8);
  assert.ok(c.posicao.every(p => p > 0), 'ninguém saiu do lugar na primeira volta');
  assert.equal(c.fim - now, state.dynamics.config.voltaSegundos * 1000);
});

test('a janela de banana abre entre as voltas e fecha sozinha', () => {
  const state = baseState(10);
  const now = correr(state, 8);
  const cfg = state.dynamics.config;
  settleDynamics(state, now + cfg.voltaSegundos * 1000 + 10);
  assert.equal(state.dynamics.corrida.fase, 'janela');
  assert.equal(state.dynamics.corrida.volta, 1, 'a volta não pode avançar durante a janela');
  settleDynamics(state, now + (cfg.voltaSegundos + cfg.janelaSegundos) * 1000 + 10);
  assert.equal(state.dynamics.corrida.fase, 'correndo');
  assert.equal(state.dynamics.corrida.volta, 2);
});

// Leva a corrida até a janela aberta da volta 1.
function ateAJanela(state, now) {
  const cfg = state.dynamics.config;
  settleDynamics(state, now + cfg.voltaSegundos * 1000 + 10);
  assert.equal(state.dynamics.corrida.fase, 'janela');
  return now + cfg.voltaSegundos * 1000 + 10;
}

test('só quem está correndo joga banana, e nunca em si mesmo', () => {
  const state = baseState(10);
  const now = correr(state, 6);
  const t = ateAJanela(state, now);
  const dyn = state.dynamics;
  const eu = dyn.players[0];
  const alvo = dyn.players[1];
  assert.throws(() => act(state, 'banana', { alvo: alvo.numero }, { id: 'ninguem', name: 'X' }, t),
    /Só quem está correndo/);
  assert.throws(() => act(state, 'banana', { alvo: eu.numero }, { id: eu.id, name: eu.name }, t),
    /em você mesmo/);
  assert.throws(() => act(state, 'banana', { alvo: 99 }, { id: eu.id, name: eu.name }, t),
    /não está na corrida/);
  act(state, 'banana', { alvo: alvo.numero }, { id: eu.id, name: eu.name }, t);
  assert.equal(dyn.corrida.bananas[1], 1);
  assert.equal(dyn.corrida.jogadas[0], 1);
});

test('a banana só vale com a janela aberta', () => {
  const state = baseState(10);
  const now = correr(state, 6);
  const dyn = state.dynamics;
  const eu = dyn.players[0];
  assert.throws(() => act(state, 'banana', { alvo: dyn.players[1].numero },
    { id: eu.id, name: eu.name }, now), /janela de banana está fechada/);
});

test('o teto de bananas por janela é respeitado, e zero libera geral', () => {
  const state = baseState(10);
  const now = correr(state, 6, { bananaMax: 3 });
  const t = ateAJanela(state, now);
  const dyn = state.dynamics;
  const eu = { id: dyn.players[0].id, name: dyn.players[0].name };
  const alvo = dyn.players[1].numero;
  for (let i = 0; i < 3; i++) act(state, 'banana', { alvo }, eu, t);
  assert.throws(() => act(state, 'banana', { alvo }, eu, t), /já jogou as suas 3 lamas/);
  assert.equal(dyn.corrida.bananas[1], 3);

  const livre = baseState(10);
  const now2 = correr(livre, 6, { bananaMax: 0 });
  const t2 = ateAJanela(livre, now2);
  const eu2 = { id: livre.dynamics.players[0].id, name: livre.dynamics.players[0].name };
  for (let i = 0; i < 12; i++) act(livre, 'banana', { alvo: livre.dynamics.players[1].numero }, eu2, t2);
  assert.equal(livre.dynamics.corrida.bananas[1], 12, 'com teto zero não pode haver limite');
});

test('quem leva banana anda menos na volta seguinte', () => {
  const partidas = new Array(6).fill(100);
  const config = { voltas: 3, bananaEfeito: 0.11, passosVolta: 90 };
  const limpa = simulateLeg(4242, 2, 6, partidas, new Array(6).fill(0), config);
  const comBanana = simulateLeg(4242, 2, 6, partidas, [0, 3, 0, 0, 0, 0], config);
  assert.equal(limpa.fim[0], comBanana.fim[0], 'quem não levou banana não pode mudar');
  assert.ok(comBanana.fim[1] < limpa.fim[1], 'três bananas tinham que atrasar');
  const perda = (limpa.fim[1] - comBanana.fim[1]) / (limpa.fim[1] - 100);
  assert.ok(perda > 0.2 && perda < 0.5, `perda fora do esperado: ${(perda * 100).toFixed(0)}%`);
});

test('ninguém anda para trás e a última volta não passa da meta', () => {
  for (const semente of [1, 77, 90210]) {
    let posicao = new Array(10).fill(0);
    for (let volta = 1; volta <= 3; volta++) {
      const r = simulateLeg(semente, volta, 10, posicao, new Array(10).fill(0), { voltas: 3 });
      for (let i = 0; i < 10; i++) {
        assert.ok(r.fim[i] >= posicao[i], 'andou para trás');
        for (let k = 1; k < r.pista[i].length; k++) {
          assert.ok(r.pista[i][k] >= r.pista[i][k - 1] - 1e-9, 'o caminho voltou');
        }
      }
      posicao = r.fim;
    }
    assert.ok(Math.max(...posicao) <= META, 'passou da meta na última volta');
  }
});

test('a mesma volta é reproduzida igual no servidor e no navegador', () => {
  const a = simulateLeg(31337, 2, 9, new Array(9).fill(120), [0,1,0,2,0,0,0,0,0], { voltas: 3 });
  const b = simulateLeg(31337, 2, 9, new Array(9).fill(120), [0,1,0,2,0,0,0,0,0], { voltas: 3 });
  assert.deepEqual(a.fim, b.fim);
  assert.deepEqual(a.pista[3], b.pista[3]);
});

test('a corrida inteira termina no pódio depois da última volta', () => {
  const state = baseState(12);
  let t = correr(state, 10, { voltas: 3, podium: 3 });
  const cfg = state.dynamics.config;
  for (let passo = 0; passo < 12 && state.dynamics.phase === 'running'; passo++) {
    t += Math.max(cfg.voltaSegundos, cfg.janelaSegundos) * 1000 + 50;
    settleDynamics(state, t);
  }
  const dyn = state.dynamics;
  assert.equal(dyn.phase, 'done');
  assert.equal(dyn.corrida.volta, 3);
  assert.equal(dyn.winners.length, 3);
  assert.deepEqual(dyn.winners.map(w => w.rank), [1, 2, 3]);
  // O pódio tem que bater com quem está mais à frente na pista.
  const ordem = ordemPorPosicao(dyn.seed, dyn.corrida.posicao);
  assert.deepEqual(dyn.winners.map(w => w.name), ordem.slice(0, 3).map(i => dyn.players[i].name));
});

test('o comando do chat aceita texto depois do número, que a Twitch exige', () => {
  const state = baseState(10);
  const now = correr(state, 6);
  const t = ateAJanela(state, now);
  const dyn = state.dynamics;
  const quem = dyn.players[0].id;
  const alvo = dyn.players[2].numero;
  assert.equal(bananaFromChat(state, quem, `!banana ${alvo}`, t), true);
  assert.equal(bananaFromChat(state, quem, `!banana ${alvo} toma essa`, t), true);
  assert.equal(bananaFromChat(state, quem, `banana #${alvo} vai`, t), true);
  assert.equal(dyn.corrida.bananas[2], 3);
  // Passou do teto: a mensagem é ignorada em silêncio, sem quebrar o chat.
  assert.equal(bananaFromChat(state, quem, `!banana ${alvo} de novo`, t), false);
  // Quem não está na corrida não joga.
  assert.equal(bananaFromChat(state, 'estranho', `!banana ${alvo}`, t), false);
  // Mensagem comum não vira banana.
  assert.equal(bananaFromChat(state, quem, 'boa sorte pessoal', t), false);
  assert.equal(bananaFromChat(state, quem, 'bananada', t), false);
});

test('o chat não joga banana com a janela fechada', () => {
  const state = baseState(10);
  const now = correr(state, 6);
  assert.equal(bananaFromChat(state, state.dynamics.players[0].id, '!banana 2', now), false);
});

test('a visão mostra a janela e os alvos de quem está correndo', () => {
  const state = baseState(10);
  const now = correr(state, 6, { bananaMax: 3 });
  const t = ateAJanela(state, now);
  const dyn = state.dynamics;
  const eu = { id: dyn.players[0].id, name: dyn.players[0].name };
  const view = dynamicsSnapshot(state, eu, t);
  assert.equal(view.corrida.fase, 'janela');
  assert.equal(view.corrida.volta, 1);
  assert.equal(view.minhaBanana.restantes, 3);
  assert.equal(view.minhaBanana.alvos.length, 5, 'a própria pessoa não pode ser alvo');
  assert.ok(!view.minhaBanana.alvos.some(a => a.numero === dyn.players[0].numero));
  act(state, 'banana', { alvo: dyn.players[1].numero }, eu, t);
  assert.equal(dynamicsSnapshot(state, eu, t).minhaBanana.restantes, 2);
  // Quem está só assistindo não recebe botão de banana.
  assert.equal(dynamicsSnapshot(state, { id: 'fora', name: 'Fora' }, t).minhaBanana, undefined);
});

test('cada pista tem a sua arma: lama no cavalo, banana no macaco', () => {
  assert.equal(armaDe('corrida').nome, 'lama');
  assert.equal(armaDe('escalada').nome, 'banana');
  assert.equal(armaDe('corrida').comando, '!lama');

  const pista = baseState(10);
  const now = correr(pista, 6);
  const t = ateAJanela(pista, now);
  assert.equal(dynamicsSnapshot(pista, admin, t).corrida.arma.nome, 'lama');
  const eu = { id: pista.dynamics.players[0].id, name: pista.dynamics.players[0].name };
  assert.equal(dynamicsSnapshot(pista, eu, t).minhaBanana.arma.nome, 'lama');

  const cipo = baseState(10);
  const now2 = Date.now();
  act(cipo, 'criar', { game: 'escalada', lanes: 6, voltas: 3 }, admin, now2);
  act(cipo, 'sortear', {}, admin, now2);
  act(cipo, 'comecar', {}, admin, now2);
  settleDynamics(cipo, now2 + cipo.dynamics.config.voltaSegundos * 1000 + 10);
  assert.equal(dynamicsSnapshot(cipo, admin).corrida.arma.nome, 'banana');
});

test('o chat aceita banana, lama e bosta em qualquer pista', () => {
  for (const palavra of ['banana', 'lama', 'bosta']) {
    const state = baseState(10);
    const now = correr(state, 6, { bananaMax: 0 });
    const t = ateAJanela(state, now);
    const quem = state.dynamics.players[0].id;
    const alvo = state.dynamics.players[3].numero;
    assert.equal(bananaFromChat(state, quem, `!${palavra} ${alvo}`, t), true, palavra);
    assert.equal(state.dynamics.corrida.bananas[3], 1, palavra);
  }
});

test('as duas pistas sorteiam quinze pessoas por padrão', () => {
  for (const game of ['corrida', 'escalada']) {
    assert.equal(GAMES[game].defaultSeats, 15, game);
    const state = baseState(30);
    act(state, 'criar', { game, lanes: GAMES[game].defaultSeats });
    act(state, 'sortear');
    assert.equal(state.dynamics.players.length, 15, game);
  }
});
