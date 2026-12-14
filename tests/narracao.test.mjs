import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_NARRACAO, fatosDaCorrida, limpar, narracaoSemIA, narrar, pedidoParaIA, textoConfere,
} from '../backend/narracao.js';
import { dynamicsCommand, jogarBanana, settleDynamics, simulateLeg } from '../docs/dynamics.js';

const HESTIA = { id: 'hestia', name: 'Hestia', login: 'hestiafps_', admin: true };

// Corre uma dinâmica de verdade do sorteio ao pódio, empurrando o relógio.
// Narração em cima de corrida inventada na mão não prova nada: o que importa
// é ela ler os campos que a simulação realmente deixa para trás.
function corridaCompleta(game, quantos, { seed = 7, jogadas = [] } = {}) {
  const state = {
    siteUrl: 'https://hestiafps.fun/',
    round: {
      id: 'r1', phase: 'closed', skipped: [],
      people: Array.from({ length: quantos }, (_, i) => ({
        id: 'p' + i, name: 'Pessoa ' + (i + 1), avatar: '',
      })),
    },
    prizes: [], history: [], dynamics: null,
  };
  let agora = 1_000_000;
  const act = (tipo, extra = {}) =>
    dynamicsCommand(state, { type: 'dyn:' + tipo, ...extra }, HESTIA, agora);
  act('criar', { game, lanes: quantos });
  act('sortear');
  act('comecar');
  const dyn = state.dynamics;
  assert.ok(dyn, 'a dinâmica não começou');
  assert.equal(dyn.players.length, quantos);
  // comecar sorteia a semente sozinho. O teste precisa dela fixa, senão cada
  // rodada do CI conta outra corrida e a falha vira loteria. Refaz a primeira
  // volta pelo mesmo caminho da produção, só com a semente escolhida.
  dyn.seed = seed;
  const volta = simulateLeg(seed, 1, quantos, dyn.players.map(() => 0), [], dyn.config);
  dyn.corrida.posicao = volta.fim;
  dyn.corrida.chegada = volta.chegada;

  let guarda = 0;
  while (dyn.phase !== 'done' && guarda++ < 400) {
    agora += 1000;
    settleDynamics(state, agora);
    // Joga a arma conforme o roteiro do teste. Sem pausa entre as voltas, que
    // é o padrão agora, isso acontece durante a corrida.
    if (dyn.corrida?.fase === 'janela' || dyn.corrida?.fase === 'correndo') {
      for (const [de, alvo] of jogadas) {
        const numero = dyn.players[alvo]?.numero;
        try { jogarBanana(dyn, de, numero, agora); } catch { /* janela cheia ou alvo fora */ }
      }
    }
  }
  assert.equal(dyn.phase, 'done', 'a corrida não terminou');
  return { state, dyn };
}

test('os fatos saem da corrida de verdade, não de chute', () => {
  const { dyn } = corridaCompleta('corrida', 12, { jogadas: [[0, 1], [0, 2], [0, 1]] });
  const f = fatosDaCorrida(dyn);

  assert.equal(f.jogo, 'Corrida de Cavalos');
  assert.equal(f.quantos, 12);
  assert.equal(f.arma, 'lama');
  // O ganhador dos fatos é o mesmo que o pódio: narração não pode discordar
  // do resultado que o site mostrou.
  assert.equal(f.ganhador, dyn.players[dyn.ordem[0]].name);
  assert.equal(f.segundo, dyn.players[dyn.ordem[1]].name);
  assert.equal(f.numero, dyn.players[dyn.ordem[0]].numero);
  // Quem jogou foi só o índice 0.
  assert.equal(f.maisJogou, dyn.players[0].name);
  assert.ok(f.quantoJogou >= 1);
  assert.ok(f.quantoLevou >= 1);
});

test('a margem e a foto vêm do instante de chegada', () => {
  const { dyn } = corridaCompleta('escalada', 10);
  const f = fatosDaCorrida(dyn);
  const c = dyn.corrida;
  const [a, b] = dyn.ordem;
  if (c.chegada[a] >= 0 && c.chegada[b] >= 0) {
    assert.equal(f.margem, Math.abs(c.chegada[a] - c.chegada[b]));
    assert.equal(f.foto, f.margem <= dyn.config.fotoMargem);
  } else {
    assert.equal(f.margem, null, 'sem os dois cruzando a linha não existe margem');
    assert.equal(f.foto, false);
  }
});

test('na lava os fatos contam quem foi engolido', () => {
  const { dyn } = corridaCompleta('lava', 12);
  const f = fatosDaCorrida(dyn);
  assert.equal(f.eliminaUltimo, true);
  assert.equal(f.engolidos, dyn.corrida.eliminados.length);
  if (f.engolidos) {
    assert.equal(f.primeiroEngolido, dyn.players[dyn.corrida.eliminados[0]].name);
    // Quem a lava pegou não pode sair como ganhador.
    assert.notEqual(f.ganhador, f.primeiroEngolido);
  }
});

test('a narração da casa cita o ganhador e caberia num embed', () => {
  for (const game of ['corrida', 'espacial', 'escalada', 'lava']) {
    for (const seed of [1, 2, 3, 99]) {
      const { dyn } = corridaCompleta(game, game === 'lava' ? 12 : 10, { seed });
      const f = fatosDaCorrida(dyn);
      const texto = narracaoSemIA(f, seed);
      assert.ok(texto.length > 20, `${game}/${seed}: narração curta demais`);
      assert.ok(texto.length <= MAX_NARRACAO, `${game}/${seed}: passou de ${MAX_NARRACAO}`);
      assert.ok(texto.includes(f.ganhador), `${game}/${seed}: sem o ganhador`);
      // Campo de embed morre em 1024; a narração entra como campo.
      assert.ok(texto.length <= 1024);
    }
  }
});

test('a mesma corrida dá sempre a mesma narração da casa', () => {
  const { dyn } = corridaCompleta('corrida', 10, { seed: 42 });
  const f = fatosDaCorrida(dyn);
  const a = narracaoSemIA(f, 42);
  const b = narracaoSemIA(f, 42);
  assert.equal(a, b);
  // E sementes diferentes variam o texto, senão todo aviso sai igual.
  const variou = [1, 2, 3, 4, 5, 6].map(s => narracaoSemIA(f, s));
  assert.ok(new Set(variou).size > 1, 'a narração não varia nunca');
});

test('corrida sem ganhador não inventa narração', () => {
  assert.equal(narracaoSemIA(null), '');
  assert.equal(narracaoSemIA({ ganhador: '' }), '');
  assert.equal(fatosDaCorrida(null), null);
  assert.equal(fatosDaCorrida({ game: 'nao-existe' }), null);
});

test('limpar tira menção, link e título', () => {
  assert.equal(limpar('oi <@123> tudo bem'), 'oi tudo bem');
  assert.equal(limpar('vem @everyone agora'), 'vem agora');
  assert.equal(limpar('olha https://golpe.example/x aqui'), 'olha aqui');
  assert.equal(limpar('## Título\nTexto'), 'Título Texto');
  assert.equal(limpar('a   b\n\nc'), 'a b c');
  assert.ok(limpar('x'.repeat(2000)).length <= MAX_NARRACAO);
});

test('texto que inventa gente é recusado', () => {
  const jogadores = [{ name: 'Zeca' }, { name: 'Bruna' }];
  const fatos = { ganhador: 'Zeca' };
  assert.equal(textoConfere('**Zeca** cruzou primeiro, com Bruna atrás dele.', fatos, jogadores), true);
  // Nome em negrito que não correu: é o erro que vira discussão no chat.
  assert.equal(textoConfere('**Cristiano Ronaldo** ganhou de longe nessa corrida.', fatos, jogadores), false);
  // Sem o ganhador não serve.
  assert.equal(textoConfere('Que corrida boa, muito disputada do começo ao fim.', fatos, jogadores), false);
  assert.equal(textoConfere('', fatos, jogadores), false);
  assert.equal(textoConfere('Zeca', fatos, jogadores), false, 'curto demais');
});

test('o pedido à IA leva só fatos, e manda não inventar', () => {
  const { dyn } = corridaCompleta('corrida', 12, { jogadas: [[0, 1]] });
  const pedido = pedidoParaIA(fatosDaCorrida(dyn));
  assert.match(pedido.sistema, /SOMENTE os fatos/);
  assert.match(pedido.sistema, /não invente/i);
  const texto = pedido.mensagens[0].content;
  assert.match(texto, /1º lugar: /);
  assert.match(texto, /arma da pista: lama/);
  assert.ok(pedido.maxTokens <= 300, 'narração longa custa cota sem precisar');
});

test('sem chave de IA sai a narração da casa, sem erro', async () => {
  const { state, dyn } = corridaCompleta('corrida', 10);
  const r = await narrar(state, dyn);
  assert.equal(r.fonte, 'mao');
  assert.ok(r.texto.includes(fatosDaCorrida(dyn).ganhador));
});

test('com IA respondendo bem, o texto dela é usado', async () => {
  const { state, dyn } = corridaCompleta('corrida', 10);
  const vencedor = fatosDaCorrida(dyn).ganhador;
  state.iaChaves = ['chave-1'];
  const buscar = async () => ({
    ok: true, status: 200,
    json: async () => ({ choices: [{ message: { content: `**${vencedor}** cruzou na frente depois de uma volta final apertada.` } }] }),
  });
  const r = await narrar(state, dyn, { fetch: buscar });
  assert.equal(r.fonte, 'ia');
  assert.ok(r.texto.includes(vencedor));
});

test('IA que inventa nome é descartada e a casa assume', async () => {
  const { state, dyn } = corridaCompleta('corrida', 10);
  state.iaChaves = ['chave-1'];
  const buscar = async () => ({
    ok: true, status: 200,
    json: async () => ({ choices: [{ message: { content: '**Ayrton Senna** ganhou essa de lavada, sem nem suar.' } }] }),
  });
  const r = await narrar(state, dyn, { fetch: buscar });
  assert.equal(r.fonte, 'mao', 'nome inventado não pode ir ao ar');
  assert.ok(r.descartado);
  assert.ok(r.texto.includes(fatosDaCorrida(dyn).ganhador));
});

test('IA fora do ar não derruba a narração', async () => {
  const { state, dyn } = corridaCompleta('espacial', 10);
  state.iaChaves = ['chave-1'];
  for (const buscar of [
    async () => { throw new Error('rede caiu'); },
    async () => ({ ok: false, status: 500, json: async () => ({}) }),
    async () => ({ ok: true, status: 200, json: async () => ({ choices: [] }) }),
  ]) {
    const r = await narrar(state, dyn, { fetch: buscar });
    assert.equal(r.fonte, 'mao');
    assert.ok(r.texto.length > 20);
  }
});

test('com a IA desligada ninguém chega a chamar a rede', async () => {
  const { state, dyn } = corridaCompleta('corrida', 10);
  state.iaChaves = ['chave-1'];
  state.narracao = { comIA: false };
  let chamou = false;
  const r = await narrar(state, dyn, { fetch: async () => { chamou = true; throw new Error('x'); } });
  assert.equal(chamou, false, 'desligada é desligada: nem tenta');
  assert.equal(r.fonte, 'mao');
});

test('a narração da IA também é cortada no limite do campo', async () => {
  const { state, dyn } = corridaCompleta('corrida', 10);
  const vencedor = fatosDaCorrida(dyn).ganhador;
  state.iaChaves = ['chave-1'];
  const buscar = async () => ({
    ok: true, status: 200,
    json: async () => ({ choices: [{ message: { content: `**${vencedor}** ganhou. ` + 'blá '.repeat(900) } }] }),
  });
  const r = await narrar(state, dyn, { fetch: buscar });
  assert.ok(r.texto.length <= MAX_NARRACAO);
  assert.ok(r.texto.length <= 1024, 'campo de embed morre em 1024');
});
