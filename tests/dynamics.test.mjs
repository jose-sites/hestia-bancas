import assert from 'node:assert/strict';
import test from 'node:test';
import {
  GAMES, GAME_IDS, META, armaDe, bananaFromChat, dynamicsCommand, dynamicsSnapshot,
  ordemPorPosicao, PENALTI_MS, rng, settleDynamics, simulateClimb, simulateLeg, simulateMines,
  simulatePenalties, simulateRace,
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
    act(state, 'criar', { game, lanes: GAMES[game].defaultSeats }, admin, now);
    act(state, 'sortear', {}, admin, now);
    act(state, 'comecar', {}, admin, now);
    // As pistas rodam por voltas; pênaltis e mina de uma vez só.
    for (let passo = 0; passo < 14 && state.dynamics.phase === 'running'; passo++) {
      settleDynamics(state, now + (passo + 1) * 25000);
    }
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
  act(state, 'criar', { game: 'corrida', lanes: 5 });
  act(state, 'sortear');
  act(state, 'comecar');
  act(state, 'cancelar');
  assert.equal(state.dynamics.phase, 'cancelled');
  assert.equal(state.dynamics.corrida, null);
  act(state, 'limpar');
  assert.equal(state.dynamics, null);
  assert.equal(dynamicsSnapshot(state, admin), null);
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

test('o pênalti elimina até sobrar o pódio e todo chute tem um desfecho', () => {
  for (const count of [4, 8, 15, 30]) {
    const sim = simulatePenalties(count * 97 + 5, count, { podium: 3 });
    const saiu = sim.rodadas.flatMap(r => r.saiu);
    assert.equal(count - saiu.length, 3, `sobraram diferente de 3 com ${count}`);
    assert.equal(new Set(saiu).size, saiu.length, 'alguém foi eliminado duas vezes');
    assert.equal(sim.ordem.length, count);
    assert.equal(new Set(sim.ordem).size, count);
    let total = 0;
    for (const rodada of sim.rodadas) {
      total += rodada.chutes.length;
      for (const chute of rodada.chutes) {
        assert.ok(chute.canto >= 0 && chute.canto <= 2, 'canto fora da faixa');
        assert.ok(chute.pulo >= 0 && chute.pulo <= 2, 'pulo do goleiro fora da faixa');
        assert.ok([0, 1].includes(chute.altura));
        // Gol, defesa ou fora: nunca os três falsos nem dois verdadeiros.
        assert.equal([chute.gol, chute.defendeu, chute.fora].filter(Boolean).length, 1,
          'cobrança sem desfecho claro');
      }
      // Quem saiu na rodada tinha que ter perdido a cobrança dela.
      for (const i of rodada.saiu) {
        assert.equal(rodada.chutes.find(c => c.i === i).gol, false, 'eliminou quem fez gol');
      }
    }
    assert.equal(sim.totalChutes, total);
  }
});

test('o goleiro aperta a cada rodada, senão a disputa não acabaria', () => {
  const sim = simulatePenalties(777, 24, { podium: 3 });
  for (let r = 1; r < sim.rodadas.length; r++) {
    assert.ok(sim.rodadas[r].defesa >= sim.rodadas[r - 1].defesa, 'o goleiro piorou');
  }
  assert.ok(sim.rodadas.length <= 12, 'disputa longa demais: ' + sim.rodadas.length);
});

test('a animação do pênalti cabe num tempo de live', () => {
  for (const [count, limite] of [[8, 30], [15, 60], [30, 130]]) {
    const sim = simulatePenalties(count * 11, count, { podium: 3 });
    const segundos = (2500 + sim.totalChutes * PENALTI_MS) / 1000;
    assert.ok(segundos <= limite, `${count} pessoas levariam ${segundos.toFixed(0)}s`);
  }
});
