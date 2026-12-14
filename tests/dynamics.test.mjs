import assert from 'node:assert/strict';
import test from 'node:test';
import {
  GAMES, GAME_IDS, META, armaDe, bananaFromChat, dynamicsCommand, dynamicsSnapshot,
  jogarBanana, ordemPorPosicao, rng, settleDynamics, simulateClimb, simulateLeg, simulateRace,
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

test('corrida chega ao fim e o primeiro colocado alcança a linha', () => {
  const corrida = simulateRace(2024, 15);
  const vencedor = corrida.ordem[0];
  assert.equal(corrida.pista[vencedor].at(-1), corrida.meta);
  assert.equal(corrida.pista.length, 15);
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

test('todas as dinâmicas do catálogo rodam de ponta a ponta', () => {
  for (const game of GAME_IDS) {
    const state = baseState(30);
    const now = Date.now();
    act(state, 'criar', { game, lanes: GAMES[game].defaultSeats }, admin, now);
    act(state, 'sortear', {}, admin, now);
    act(state, 'comecar', {}, admin, now);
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
  act(state, 'criar', { game: 'escalada', podium: 3 });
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
  // O padrão agora corre direto; este teste é sobre a janela, então pede uma.
  const now = correr(state, 8, { janelaSegundos: 20 });
  const cfg = state.dynamics.config;
  settleDynamics(state, now + cfg.voltaSegundos * 1000 + 10);
  assert.equal(state.dynamics.corrida.fase, 'janela');
  assert.equal(state.dynamics.corrida.volta, 1, 'a volta não pode avançar durante a janela');
  settleDynamics(state, now + (cfg.voltaSegundos + cfg.janelaSegundos) * 1000 + 10);
  assert.equal(state.dynamics.corrida.fase, 'correndo');
  assert.equal(state.dynamics.corrida.volta, 2);
});

// Leva a corrida até a janela aberta da volta 1. O padrão agora corre direto,
// então quem chama isto está testando a janela e precisa de uma.
function ateAJanela(state, now) {
  const cfg = state.dynamics.config;
  if (!cfg.janelaSegundos) cfg.janelaSegundos = 20;
  settleDynamics(state, now + cfg.voltaSegundos * 1000 + 10);
  assert.equal(state.dynamics.corrida.fase, 'janela');
  return now + cfg.voltaSegundos * 1000 + 10;
}

test('só quem está correndo joga banana, e nunca em si mesmo', () => {
  const state = baseState(10);
  const now = correr(state, 6, { janelaSegundos: 20 });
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
  const now = correr(state, 6, { janelaSegundos: 20 });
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
  // O pódio tem que bater com quem cruzou a linha primeiro.
  const ordem = ordemPorPosicao(dyn.seed, dyn.corrida.posicao, dyn.corrida.chegada);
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

// ------------------------------------------------- pistas novas

test('o catálogo tem as quatro pistas, cada uma com a sua arma', () => {
  assert.deepEqual(GAME_IDS.sort(), ['corrida', 'escalada', 'espacial', 'lava'].sort());
  assert.equal(armaDe('espacial').nome, 'meteoro');
  assert.equal(armaDe('lava').nome, 'pedra');
  assert.equal(armaDe('espacial').comando, '!meteoro');
  for (const game of GAME_IDS) assert.ok(GAMES[game].cenario, game + ' sem cenário');
});

test('o chat aceita a arma de cada pista', () => {
  for (const [game, palavra] of [['espacial', 'meteoro'], ['lava', 'pedra'], ['corrida', 'lama']]) {
    const state = baseState(12);
    const now = Date.now();
    act(state, 'criar', { game, lanes: 8, voltas: 3, bananaMax: 0, janelaSegundos: 20 }, admin, now);
    act(state, 'sortear', {}, admin, now);
    act(state, 'comecar', {}, admin, now);
    const t = now + state.dynamics.config.voltaSegundos * 1000 + 10;
    settleDynamics(state, t);
    assert.equal(state.dynamics.corrida.fase, 'janela', game);
    // Na lava a primeira volta já elimina gente, então escolhe dois sobreviventes.
    const vivos = state.dynamics.corrida.vivos;
    const quem = state.dynamics.players[vivos[0]].id;
    const alvo = state.dynamics.players[vivos[1]].numero;
    assert.equal(bananaFromChat(state, quem, `!${palavra} ${alvo} toma`, t), true, game);
  }
});

// Roda uma pista inteira, volta por volta, e devolve o estado no fim.
function correrTudo(game, pessoas, extra = {}) {
  const state = baseState(pessoas + 6);
  let t = Date.now();
  act(state, 'criar', { game, lanes: pessoas, voltas: 3, podium: 3, ...extra }, admin, t);
  act(state, 'sortear', {}, admin, t);
  act(state, 'comecar', {}, admin, t);
  for (let passo = 0; passo < 20 && state.dynamics.phase === 'running'; passo++) {
    t += 25000;
    settleDynamics(state, t);
  }
  return { state, t };
}

test('a fuga da lava elimina até sobrar o pódio, repartido pelas voltas', () => {
  for (const pessoas of [6, 15, 30]) {
    const { state } = correrTudo('lava', pessoas);
    const dyn = state.dynamics;
    assert.equal(dyn.phase, 'done', `lava com ${pessoas} não terminou`);
    assert.equal(dyn.corrida.vivos.length, 3, `sobraram ${dyn.corrida.vivos.length} com ${pessoas}`);
    assert.equal(dyn.corrida.eliminados.length, pessoas - 3);
    assert.equal(new Set(dyn.corrida.eliminados).size, dyn.corrida.eliminados.length,
      'alguém foi eliminado duas vezes');
    // O pódio é só de sobrevivente.
    for (const vencedor of dyn.winners) {
      const i = dyn.players.findIndex(p => p.name === vencedor.name);
      assert.ok(dyn.corrida.vivos.includes(i), 'pódio com gente que a lava pegou');
    }
  }
});

test('quem a lava pegou para de andar e não pode mais jogar pedra', () => {
  const { state } = (() => {
    const st = baseState(14);
    let t = Date.now();
    act(st, 'criar', { game: 'lava', lanes: 8, voltas: 3, podium: 3, bananaMax: 2, janelaSegundos: 20 }, admin, t);
    act(st, 'sortear', {}, admin, t);
    act(st, 'comecar', {}, admin, t);
    // Fecha a primeira volta: aí já tem gente eliminada.
    t += st.dynamics.config.voltaSegundos * 1000 + 10;
    settleDynamics(st, t);
    return { state: st, t };
  })();
  const dyn = state.dynamics;
  const c = dyn.corrida;
  assert.ok(c.eliminados.length > 0, 'a primeira volta tinha que eliminar alguém');
  const morto = dyn.players[c.eliminados[0]];
  const vivo = dyn.players[c.vivos[0]];
  const agora = c.inicio + 10;
  assert.throws(() => act(state, 'banana', { alvo: vivo.numero },
    { id: morto.id, name: morto.name }, agora), /já saiu desta dinâmica/);
  assert.throws(() => act(state, 'banana', { alvo: morto.numero },
    { id: vivo.id, name: vivo.name }, agora), /já saiu da dinâmica/);
  // Nem aparece como alvo para quem está vivo.
  const view = dynamicsSnapshot(state, { id: vivo.id, name: vivo.name }, agora);
  assert.ok(!view.minhaBanana.alvos.some(a => a.numero === morto.numero));
  // E quem saiu não recebe botão nenhum.
  assert.equal(dynamicsSnapshot(state, { id: morto.id, name: morto.name }, agora).minhaBanana, undefined);
  // A posição dele congela.
  const onde = c.posicao[c.eliminados[0]];
  settleDynamics(state, c.fim + dyn.config.voltaSegundos * 1000 + 10);
  assert.equal(state.dynamics.corrida.posicao[c.eliminados[0]], onde, 'o eliminado continuou subindo');
});

test('as pistas sem eliminação não eliminam ninguém', () => {
  for (const game of ['corrida', 'espacial', 'escalada']) {
    const { state } = correrTudo(game, 10);
    assert.equal(state.dynamics.phase, 'done', game);
    assert.equal(state.dynamics.corrida.eliminados.length, 0, game + ' eliminou alguém');
    assert.equal(state.dynamics.corrida.vivos.length, 10, game);
    assert.equal(state.dynamics.winners.length, 3, game);
  }
});

test('ganha quem cruza a linha primeiro, não quem o sorteio de empate escolher', () => {
  // A semente muda a cada execução. Com poucos na pista existe semente em que
  // quase ninguém cruza, e um teste que exige um número fixo de chegadas
  // quebra o deploy de vez em quando sem nada estar errado. Então o teste
  // trabalha com quantos chegaram, sejam quantos forem.
  const state = baseState(18);
  let t = correr(state, 15, { voltas: 3, podium: 3 });
  const cfg = state.dynamics.config;
  for (let passo = 0; passo < 12 && state.dynamics.phase === 'running'; passo++) {
    t += Math.max(cfg.voltaSegundos, cfg.janelaSegundos) * 1000 + 50;
    settleDynamics(state, t);
  }
  const dyn = state.dynamics;
  const c = dyn.corrida;
  const chegaram = dyn.players.map((_, i) => i).filter(i => c.chegada[i] >= 0);
  assert.ok(chegaram.length >= 1, 'alguém tem que cruzar a linha');
  // Na última volta a posição é grampeada em META, então todos os que chegam
  // empatam nela. É justamente por isso que o desempate não pode ser por
  // posição: seria sorteio entre quem chegou primeiro e quem chegou por último.
  assert.ok(chegaram.every(i => c.posicao[i] === META));
  const porChegada = [...chegaram].sort((a, b) => c.chegada[a] - c.chegada[b]);
  const podio = dyn.winners.map(w => dyn.players.findIndex(p => p.name === w.name));
  // O pódio começa por quem cruzou, na ordem da passagem pela linha. Quem não
  // cruzou vem depois, e aí já não dá para comparar por chegada.
  const quantos = Math.min(podio.length, porChegada.length);
  assert.deepEqual(podio.slice(0, quantos), porChegada.slice(0, quantos));
});

test('quem não cruza a linha fica atrás de todos os que cruzaram', () => {
  const seed = 20260101;
  const posicao = [META, META, 940, META, 870];
  const chegada = [71.2, 57.6, -1, 60.1, -1];
  assert.deepEqual(ordemPorPosicao(seed, posicao, chegada), [1, 3, 0, 2, 4]);
});

test('sem registro de chegada a ordem continua sendo a da posição', () => {
  const seed = 7;
  const posicao = [300, 900, 600];
  assert.deepEqual(ordemPorPosicao(seed, posicao), [1, 2, 0]);
  assert.deepEqual(ordemPorPosicao(seed, posicao, [-1, -1, -1]), [1, 2, 0]);
});

test('o navegador refaz a mesma volta que o servidor, sem desvio nenhum', () => {
  const state = baseState(14);
  const t0 = correr(state, 12, { voltas: 2, podium: 3 });
  const dyn = state.dynamics;
  const view = dynamicsSnapshot(state, admin, t0);
  // Sem a semente na visão, o navegador simula com rng(0) e desenha outra
  // corrida: a pista mostra um vencedor e o pódio premia outro.
  assert.equal(view.seed, dyn.seed);
  const refeita = simulateLeg(view.seed, view.corrida.volta, view.players.length,
    view.corrida.partidas, view.corrida.recebidas || [], view.config);
  assert.deepEqual(refeita.fim, dyn.corrida.posicao);
  assert.deepEqual(refeita.chegada, dyn.corrida.chegada);
});

test('a última volta refeita no navegador dá o mesmo pódio do servidor', () => {
  const state = baseState(14);
  let t = correr(state, 12, { voltas: 2, podium: 3 });
  const cfg = state.dynamics.config;
  for (let passo = 0; passo < 10 && state.dynamics.phase === 'running'; passo++) {
    t += Math.max(cfg.voltaSegundos, cfg.janelaSegundos) * 1000 + 50;
    settleDynamics(state, t);
  }
  const dyn = state.dynamics;
  const view = dynamicsSnapshot(state, admin, t);
  const refeita = simulateLeg(view.seed, view.corrida.volta, view.players.length,
    view.corrida.partidas, view.corrida.recebidas || [], view.config);
  // A numeração que a tela desenha sai desta conta; tem que dar o mesmo pódio.
  const naTela = dyn.players
    .map((p, i) => ({ i, ch: refeita.chegada[i] >= 0 ? refeita.chegada[i] : Infinity, pos: refeita.fim[i] }))
    .sort((a, b) => a.ch - b.ch || b.pos - a.pos)
    .map(e => dyn.players[e.i].name);
  assert.deepEqual(dyn.winners.map(w => w.name), naTela.slice(0, dyn.winners.length));
});

// Leva a corrida até a última volta ainda correndo, para mexer na chegada.
function ateAUltimaVolta(pessoas = 8, extra = {}) {
  const state = baseState(pessoas + 4);
  let t = Date.now();
  act(state, 'criar', { game: 'corrida', lanes: pessoas, voltas: 2, podium: 3, ...extra }, admin, t);
  act(state, 'sortear', {}, admin, t);
  act(state, 'comecar', {}, admin, t);
  const cfg = state.dynamics.config;
  // Anda até o prazo de cada etapa, e não um pulo grande: um pulo grande passa
  // da última volta inteira e a dinâmica termina antes da hora de mexer nela.
  for (let passo = 0; passo < 10; passo++) {
    const c = state.dynamics.corrida;
    if (c.volta >= cfg.voltas && c.fase === 'correndo') break;
    t = c.fim + 50;
    settleDynamics(state, t);
  }
  return { state, t };
}

test('chegada apertada segura o resultado na foto da linha', () => {
  const { state, t } = ateAUltimaVolta();
  const c = state.dynamics.corrida;
  // Dois cruzando com meio passo de diferença: apertado demais para o olho.
  c.chegada = state.dynamics.players.map((_, i) => (i === 3 ? 61.0 : i === 5 ? 61.4 : -1));
  c.posicao = state.dynamics.players.map((_, i) => (i === 3 || i === 5 ? META : 700 - i));
  const depois = t + state.dynamics.config.voltaSegundos * 1000 + 100;
  settleDynamics(state, depois);
  assert.equal(state.dynamics.phase, 'running');
  assert.equal(state.dynamics.corrida.fase, 'foto');
  assert.equal(state.dynamics.winners.length, 0);
});

test('passada a foto, o resultado sai e respeita quem cruzou primeiro', () => {
  const { state, t } = ateAUltimaVolta();
  const dyn = state.dynamics;
  const c = dyn.corrida;
  c.chegada = dyn.players.map((_, i) => (i === 3 ? 61.4 : i === 5 ? 61.0 : -1));
  c.posicao = dyn.players.map((_, i) => (i === 3 || i === 5 ? META : 700 - i));
  let agora = t + dyn.config.voltaSegundos * 1000 + 100;
  settleDynamics(state, agora);
  assert.equal(dyn.corrida.fase, 'foto');
  agora += (dyn.config.fotoSegundos + 1) * 1000;
  settleDynamics(state, agora);
  assert.equal(dyn.phase, 'done');
  // O 5 cruzou antes do 3, mesmo os dois empatando na posição.
  assert.equal(dyn.winners[0].name, dyn.players[5].name);
  assert.equal(dyn.winners[1].name, dyn.players[3].name);
});

test('chegada folgada não tira foto nenhuma', () => {
  const { state, t } = ateAUltimaVolta();
  const dyn = state.dynamics;
  const c = dyn.corrida;
  c.chegada = dyn.players.map((_, i) => (i === 3 ? 48 : i === 5 ? 70 : -1));
  c.posicao = dyn.players.map((_, i) => (i === 3 || i === 5 ? META : 700 - i));
  settleDynamics(state, t + dyn.config.voltaSegundos * 1000 + 100);
  assert.equal(dyn.phase, 'done');
  assert.equal(dyn.winners[0].name, dyn.players[3].name);
});

test('se o segundo nem cruzou a linha, não existe foto para tirar', () => {
  const { state, t } = ateAUltimaVolta();
  const dyn = state.dynamics;
  const c = dyn.corrida;
  c.chegada = dyn.players.map((_, i) => (i === 3 ? 61 : -1));
  c.posicao = dyn.players.map((_, i) => (i === 3 ? META : 700 - i));
  settleDynamics(state, t + dyn.config.voltaSegundos * 1000 + 100);
  assert.equal(dyn.phase, 'done');
  assert.equal(dyn.corrida.fase, 'correndo');
});

test('a visão leva o que a tela precisa para montar a foto', () => {
  const { state, t } = ateAUltimaVolta();
  const view = dynamicsSnapshot(state, admin, t);
  // Sem estes dois a tela não sabe por quanto tempo segurar nem quem cabe no
  // quadro, e a foto dispara no motor sem aparecer para ninguém.
  assert.equal(view.config.fotoSegundos, state.dynamics.config.fotoSegundos);
  assert.equal(view.config.fotoMargem, state.dynamics.config.fotoMargem);
});

function salaCom(quantos, { game, janelaSegundos }) {
  const state = baseState(quantos);
  const agora = 1_000_000;
  const act = (t, e = {}) => dynamicsCommand(state, { type: 'dyn:' + t, ...e }, admin, agora);
  act('criar', { game, lanes: quantos, janelaSegundos });
  act('sortear');
  act('comecar');
  return state;
}

test('sem pausa a corrida emenda as voltas e ninguém precisa clicar', () => {
  // O que custava tempo em toda live: 20 s parados entre cada volta, duas
  // vezes por corrida. Com janela 0 a volta emenda na seguinte.
  for (const game of ['corrida', 'espacial', 'escalada', 'lava']) {
    const state = salaCom(12, { game, janelaSegundos: 0 });
    const dyn = state.dynamics;
    let agora = 1_000_000, parado = 0, guarda = 0;
    while (dyn.phase !== 'done' && guarda++ < 600) {
      agora += 1000;
      settleDynamics(state, agora);
      if (dyn.corrida?.fase === 'janela') parado++;
    }
    assert.equal(dyn.phase, 'done', game + ' não terminou sozinha');
    assert.equal(parado, 0, game + ' parou entre as voltas');
    assert.equal(dyn.winners.length, 3, game + ' sem pódio');
  }
});

test('sem pausa o chat joga durante a corrida, e vale na volta seguinte', () => {
  const state = salaCom(12, { game: 'corrida', janelaSegundos: 0 });
  const dyn = state.dynamics;
  // Correndo: com janela 0 pode jogar.
  assert.equal(dyn.corrida.fase, 'correndo');
  jogarBanana(dyn, 0, dyn.players[1].numero, 1_000_100);
  assert.equal(dyn.corrida.bananas[1], 1);

  // O que foi jogado entra na volta seguinte, em vez de sumir na virada.
  const voltaAntes = dyn.corrida.volta;
  let agora = 1_000_000, guarda = 0;
  while (dyn.corrida.volta === voltaAntes && guarda++ < 60) {
    agora += 1000;
    settleDynamics(state, agora);
  }
  assert.ok(dyn.corrida.volta > voltaAntes, 'a volta virou');
  assert.equal(dyn.corrida.recebidasVolta[1], 1, 'a arma jogada na volta anterior valeu');
});

test('com pausa configurada, o chat só joga na janela, como era', () => {
  const state = salaCom(12, { game: 'corrida', janelaSegundos: 20 });
  const dyn = state.dynamics;
  assert.equal(dyn.corrida.fase, 'correndo');
  assert.throws(() => jogarBanana(dyn, 0, dyn.players[1].numero, 1_000_100), /janela/i);
});
