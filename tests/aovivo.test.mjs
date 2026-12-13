import assert from 'node:assert/strict';
import test from 'node:test';
import {
  COMPASSO, abrirAoVivo, atualizarAoVivo, aoVivoVazio, placar, posicoesAgora, proximaEdicao,
} from '../backend/aovivo.js';
import { responderInteracao } from '../backend/bot.js';
import { META, dynamicsCommand, settleDynamics } from '../docs/dynamics.js';
import { TIPO } from '../backend/discord.js';

const HESTIA = { id: 'hestia', name: 'Hestia', login: 'hestiafps_', admin: true };

// Monta uma corrida de verdade, rodando, para o placar ler o que a simulação
// deixa e não um objeto inventado à mão.
function corridaRodando(game = 'corrida', quantos = 12, agora = 1_000_000) {
  const state = {
    siteUrl: 'https://hestiafps.fun/',
    discord: { guildId: 'g1', token: 'tok', canalAvisos: '' },
    round: {
      id: 'r1', phase: 'closed', skipped: [],
      people: Array.from({ length: quantos }, (_, i) => ({ id: 'p' + i, name: 'Pessoa ' + (i + 1) })),
    },
    prizes: [], history: [], dynamics: null,
  };
  const act = (t, e = {}) => dynamicsCommand(state, { type: 'dyn:' + t, ...e }, HESTIA, agora);
  act('criar', { game, lanes: quantos });
  act('sortear');
  act('comecar');
  return state;
}

// Rede de mentira que anota cada POST e PATCH.
function rede({ falhar = 0 } = {}) {
  const chamadas = [];
  const fn = async (url, init = {}) => {
    const metodo = init.method || 'GET';
    chamadas.push({ url, metodo, corpo: init.body ? JSON.parse(init.body) : null });
    if (falhar) return { ok: false, status: falhar, json: async () => ({ message: 'nope' }) };
    return { ok: true, status: 200, json: async () => ({ id: 'msg-1' }) };
  };
  fn.chamadas = chamadas;
  fn.posts = () => chamadas.filter(c => c.metodo === 'POST');
  fn.patches = () => chamadas.filter(c => c.metodo === 'PATCH');
  return fn;
}

test('a posição no meio da volta fica entre a partida e a chegada', () => {
  const state = corridaRodando();
  const c = state.dynamics.corrida;
  c.inicio = 1000; c.fim = 9000;
  c.partidas = [0, 0, 0]; c.posicao = [800, 400, 0];
  state.dynamics.players = state.dynamics.players.slice(0, 3);

  assert.deepEqual(posicoesAgora(state.dynamics, 1000), [0, 0, 0], 'no começo, nas partidas');
  assert.deepEqual(posicoesAgora(state.dynamics, 5000), [400, 200, 0], 'na metade, na metade');
  assert.deepEqual(posicoesAgora(state.dynamics, 9000), [800, 400, 0], 'no fim, nas chegadas');
  // Fora do intervalo não extrapola: o placar não pode passar da meta.
  assert.deepEqual(posicoesAgora(state.dynamics, 50_000), [800, 400, 0]);
  assert.deepEqual(posicoesAgora(state.dynamics, 0), [0, 0, 0]);
});

test('na janela e na foto ninguém anda', () => {
  const state = corridaRodando();
  const c = state.dynamics.corrida;
  c.partidas = [0, 0]; c.posicao = [500, 250];
  state.dynamics.players = state.dynamics.players.slice(0, 2);
  for (const fase of ['janela', 'foto']) {
    c.fase = fase;
    assert.deepEqual(posicoesAgora(state.dynamics, Date.now()), [500, 250], 'fase ' + fase);
  }
});

test('o placar põe quem está na frente em primeiro', () => {
  const state = corridaRodando();
  const dyn = state.dynamics;
  dyn.players = dyn.players.slice(0, 4);
  // Nomes sem prefixo comum: "Pessoa 1" casaria dentro de "Pessoa 10" e o
  // indexOf apontaria para a linha errada dependendo do sorteio.
  const nomes = ['Zeca', 'Bruna', 'Kamila', 'Nando'];
  dyn.players.forEach((p, i) => { p.name = nomes[i]; });
  dyn.corrida.fase = 'janela';
  dyn.corrida.posicao = [100, 900, 500, 300];
  const texto = placar(state, dyn).embeds[0].description;
  const ordem = [0, 1, 2, 3]
    .map(i => ({ nome: dyn.players[i].name, pos: texto.indexOf(dyn.players[i].name) }))
    .sort((a, b) => a.pos - b.pos).map(e => e.nome);
  assert.deepEqual(ordem, [dyn.players[1], dyn.players[2], dyn.players[3], dyn.players[0]].map(p => p.name));
  assert.match(texto, /🥇/);
});

test('eliminado da lava fica no fim, riscado, em vez de desaparecer', () => {
  const state = corridaRodando('lava', 12);
  const dyn = state.dynamics;
  dyn.players = dyn.players.slice(0, 4);
  ['Zeca', 'Bruna', 'Kamila', 'Nando'].forEach((n, i) => { dyn.players[i].name = n; });
  dyn.corrida.fase = 'janela';
  dyn.corrida.posicao = [900, 800, 700, 600];
  dyn.corrida.eliminados = [0];
  const texto = placar(state, dyn).embeds[0].description;
  // Quem a lava pegou estava na frente, mas vai para o fim da lista.
  assert.ok(texto.indexOf(dyn.players[0].name) > texto.indexOf(dyn.players[1].name));
  assert.ok(texto.includes('~~' + dyn.players[0].numero + '. ' + dyn.players[0].name + '~~'));
  assert.match(texto, /🌋/);
});

test('o placar cabe no embed, mesmo com a pista cheia', () => {
  const state = corridaRodando('corrida', 30);
  const e = placar(state, state.dynamics).embeds[0];
  assert.ok(e.description.length <= 4096);
  assert.ok(e.title.length <= 256);
  assert.ok((e.footer?.text || '').length <= 2048);
  // Com 30 na pista a lista é cortada, e diz quantos ficaram de fora.
  assert.match(e.description, /e mais 24/);
});

test('/corrida abre a transmissão e guarda a mensagem', async () => {
  const state = corridaRodando();
  const buscar = rede();
  const corpo = await (await responderInteracao(state, {
    type: TIPO.COMANDO, guild_id: 'g1', channel_id: 'c-live',
    data: { name: 'corrida' }, member: { user: { id: 'u1', username: 'zeca' }, permissions: '0' },
  }, { fetch: buscar })).json();

  assert.match(corpo.data.embeds[0].title, /Transmissão aberta/);
  assert.equal(buscar.posts().length, 1);
  assert.match(buscar.posts()[0].url, /\/channels\/c-live\/messages$/);
  assert.match(buscar.posts()[0].corpo.embeds[0].title, /AO VIVO/);
  assert.equal(state.aoVivo.canal, 'c-live');
  assert.equal(state.aoVivo.mensagem, 'msg-1');
  assert.equal(state.aoVivo.dynId, state.dynamics.id);
});

test('/corrida de novo no mesmo canal não abre uma segunda transmissão', async () => {
  const state = corridaRodando();
  const buscar = rede();
  const chamar = () => responderInteracao(state, {
    type: TIPO.COMANDO, guild_id: 'g1', channel_id: 'c-live',
    data: { name: 'corrida' }, member: { user: { id: 'u1', username: 'zeca' }, permissions: '0' },
  }, { fetch: buscar });
  await chamar();
  const corpo = await (await chamar()).json();
  assert.match(corpo.data.embeds[0].title, /Já está passando/);
  assert.match(corpo.data.embeds[0].description, /discord\.com\/channels\/g1\/c-live\/msg-1/);
  assert.equal(buscar.posts().length, 1, 'uma mensagem só');
});

test('a atualização reescreve a mesma mensagem, sem postar outra', async () => {
  const state = corridaRodando();
  const buscar = rede();
  await abrirAoVivo(state, 'c-live', { fetch: buscar, agora: 1_000_000 });
  const r = await atualizarAoVivo(state, { fetch: buscar, agora: 1_000_000 + COMPASSO });
  assert.equal(r.feito, true);
  assert.equal(buscar.patches().length, 1);
  assert.match(buscar.patches()[0].url, /\/channels\/c-live\/messages\/msg-1$/);
  assert.equal(buscar.posts().length, 1, 'não posta de novo');
});

test('o compasso segura edição antes da hora', async () => {
  const state = corridaRodando();
  const buscar = rede();
  await abrirAoVivo(state, 'c-live', { fetch: buscar, agora: 1_000_000 });
  // Dentro dos 4 s não edita: é o que mantém o bot longe do limite do Discord.
  const r = await atualizarAoVivo(state, { fetch: buscar, agora: 1_000_000 + 1 });
  assert.equal(r.feito, false);
  assert.match(r.motivo, /compasso/);
  assert.equal(buscar.patches().length, 0);
});

test('mensagem apagada fecha a transmissão em vez de insistir', async () => {
  for (const status of [404, 403]) {
    const state = corridaRodando();
    await abrirAoVivo(state, 'c-live', { fetch: rede(), agora: 1_000_000 });
    const r = await atualizarAoVivo(state, { fetch: rede({ falhar: status }), agora: 1_000_000 + COMPASSO });
    assert.equal(r.feito, false);
    assert.match(r.motivo, /sumiu/);
    assert.equal(state.aoVivo.mensagem, '', 'status ' + status);
    assert.equal(proximaEdicao(state), 0, 'e o despertador para de marcar por isso');
  }
});

test('corrida trocada por outra abandona a mensagem velha', async () => {
  const state = corridaRodando();
  await abrirAoVivo(state, 'c-live', { fetch: rede(), agora: 1_000_000 });
  state.dynamics.id = 'outra-corrida';
  const buscar = rede();
  const r = await atualizarAoVivo(state, { fetch: buscar, agora: 1_000_000 + COMPASSO });
  assert.equal(r.feito, false);
  assert.equal(buscar.patches().length, 0);
  assert.equal(state.aoVivo.mensagem, '');
});

test('terminada a corrida, sai a edição final e a transmissão fecha', async () => {
  const state = corridaRodando();
  const buscar = rede();
  await abrirAoVivo(state, 'c-live', { fetch: buscar, agora: 1_000_000 });
  // Empurra o relógio até o pódio.
  let agora = 1_000_000, guarda = 0;
  while (state.dynamics.phase !== 'done' && guarda++ < 400) {
    agora += 1000;
    settleDynamics(state, agora);
  }
  assert.equal(state.dynamics.phase, 'done');

  const r = await atualizarAoVivo(state, { fetch: buscar, agora });
  assert.equal(r.encerrou, true);
  const final = buscar.patches().at(-1).corpo.embeds[0];
  assert.equal(final.title.includes('AO VIVO'), false, 'a última não diz ao vivo');
  assert.match(final.fields.find(f => f.name === 'Agora').value, /terminou/);
  assert.equal(state.aoVivo.mensagem, '', 'fechou');
  // E não edita mais nada depois de fechada.
  const quantas = buscar.patches().length;
  await atualizarAoVivo(state, { fetch: buscar, agora: agora + COMPASSO });
  assert.equal(buscar.patches().length, quantas);
});

test('sem transmissão aberta não há nada a atualizar', async () => {
  const state = corridaRodando();
  state.aoVivo = aoVivoVazio();
  const buscar = rede();
  assert.equal((await atualizarAoVivo(state, { fetch: buscar })).feito, false);
  assert.equal(buscar.chamadas.length, 0);
  assert.equal(proximaEdicao(state), 0);
});

test('abrir sem corrida rolando não posta nada', async () => {
  const state = corridaRodando();
  state.dynamics.phase = 'done';
  const buscar = rede();
  const r = await abrirAoVivo(state, 'c-live', { fetch: buscar });
  assert.match(r.erro, /Nenhuma corrida rolando/);
  assert.equal(buscar.chamadas.length, 0);
});

test('sem token do bot não tenta postar', async () => {
  const state = corridaRodando();
  state.discord.token = '';
  const buscar = rede();
  const r = await abrirAoVivo(state, 'c-live', { fetch: buscar });
  assert.match(r.erro, /não está configurado/);
  assert.equal(buscar.chamadas.length, 0);
});
