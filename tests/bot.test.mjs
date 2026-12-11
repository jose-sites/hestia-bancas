import assert from 'node:assert/strict';
import test from 'node:test';
import { listaDeComandos, responderInteracao } from '../backend/bot.js';
import { TIPO, RESPOSTA } from '../backend/discord.js';

const AGORA = Date.now();
const corpoDe = (resposta) => resposta.json();

function salaComRodada(extra = {}) {
  return {
    round: {
      id: 'r1', title: 'Hestia Bancas ao vivo', phase: 'open', endAt: AGORA + 600000,
      people: [{ id: 'v1', name: 'Bia' }, { id: 'v2', name: 'Kauê' }],
      result: null,
    },
    prizes: [
      { id: 'p1', name: 'VIP no Minecraft', stock: 3, weight: 3 },
      { id: 'p2', name: 'Kit surpresa', stock: 1, weight: 1, mystery: true },
      { id: 'p3', name: 'Esgotado', stock: 0, weight: 5 },
    ],
    history: [],
    ...extra,
  };
}

const comando = (nome, resto = {}) => ({ type: TIPO.COMANDO, data: { name: nome }, ...resto });

test('o ping do Discord é respondido com pong', async () => {
  const r = await responderInteracao({}, { type: TIPO.PING });
  assert.deepEqual(await corpoDe(r), { type: RESPOSTA.PONG });
});

test('/roleta conta como está a rodada e onde entrar', async () => {
  const corpo = await corpoDe(await responderInteracao(salaComRodada(), comando('roleta')));
  assert.match(corpo.data.content, /inscrições abertas/);
  assert.match(corpo.data.content, /2 pessoas/);
  assert.match(corpo.data.content, /hestiafps\.fun/);
  // Resposta pública: a graça é o servidor inteiro ver.
  assert.equal(corpo.data.flags, 0);
});

test('/roleta não inventa rodada quando não tem nenhuma', async () => {
  const corpo = await corpoDe(await responderInteracao({ round: null }, comando('roleta')));
  assert.match(corpo.data.content, /Não tem rodada aberta/);
});

test('/roleta não entrega o vencedor enquanto a roleta gira', async () => {
  const sala = salaComRodada();
  sala.round.phase = 'peopleSpin';
  sala.round.winner = { id: 'v1', name: 'Bia' };
  const corpo = await corpoDe(await responderInteracao(sala, comando('roleta')));
  assert.equal(corpo.data.content.includes('Bia'), false);
});

test('/premios mostra estoque e chance, e esconde o misterioso', async () => {
  const corpo = await corpoDe(await responderInteracao(salaComRodada(), comando('premios')));
  assert.match(corpo.data.content, /VIP no Minecraft/);
  assert.match(corpo.data.content, /75%/);
  assert.match(corpo.data.content, /Prêmio misterioso/);
  // Nome do misterioso não vaza, e o esgotado não aparece.
  assert.equal(corpo.data.content.includes('Kit surpresa'), false);
  assert.equal(corpo.data.content.includes('Esgotado'), false);
});

test('/corrida descreve a pista que está rolando', async () => {
  const sala = salaComRodada({
    dynamics: {
      phase: 'running', game: 'corrida',
      players: Array.from({ length: 12 }, (_, i) => ({ name: 'J' + i })),
      corrida: { volta: 2, voltas: 3, fase: 'janela' },
      config: { voltas: 3 },
    },
  });
  const corpo = await corpoDe(await responderInteracao(sala, comando('corrida')));
  assert.match(corpo.data.content, /Corrida de Cavalos/);
  assert.match(corpo.data.content, /12 na pista/);
  assert.match(corpo.data.content, /volta 2\/3/);
  assert.match(corpo.data.content, /janela de lama/);
});

test('/ganhadores mostra só o que foi publicado e não cancelado', async () => {
  const sala = salaComRodada({
    history: [
      { person: { name: 'Bia' }, prize: 'VIP', published: true, cancelled: false, revealAt: AGORA - 1000 },
      { person: { name: 'Oculto' }, prize: 'X', published: false, cancelled: false, revealAt: AGORA - 1000 },
      { person: { name: 'Cancelado' }, prize: 'Y', published: true, cancelled: true, revealAt: AGORA - 1000 },
      { person: { name: 'Futuro' }, prize: 'Z', published: true, cancelled: false, revealAt: AGORA + 90000 },
    ],
  });
  const corpo = await corpoDe(await responderInteracao(sala, comando('ganhadores')));
  assert.match(corpo.data.content, /Bia/);
  for (const fora of ['Oculto', 'Cancelado', 'Futuro']) {
    assert.equal(corpo.data.content.includes(fora), false);
  }
});

test('nenhuma resposta do bot marca o servidor inteiro', async () => {
  const sala = salaComRodada();
  sala.round.title = '@everyone corre';
  for (const nome of ['roleta', 'premios', 'corrida', 'ganhadores', 'indicacoes']) {
    const corpo = await corpoDe(await responderInteracao(sala, comando(nome)));
    assert.deepEqual(corpo.data.allowed_mentions, { parse: [] });
  }
});

test('/cargo é recusado para quem não é administração do servidor', async () => {
  const interacao = {
    type: TIPO.COMANDO, guild_id: 'g1',
    data: { name: 'cargo', options: [{ name: 'criar', options: [{ name: 'nome', value: 'VIP' }] }] },
    member: { permissions: '1024', user: { id: 'u1' } },
  };
  const corpo = await corpoDe(await responderInteracao({ discord: { token: 't' } }, interacao));
  assert.match(corpo.data.content, /administração do servidor/);
  assert.equal(corpo.data.flags, 64);
});

test('/cargo avisa quando o bot ainda não foi configurado', async () => {
  const interacao = {
    type: TIPO.COMANDO, guild_id: 'g1',
    data: { name: 'cargo', options: [{ name: 'criar', options: [{ name: 'nome', value: 'VIP' }] }] },
    member: { permissions: '8', user: { id: 'u1' } },
  };
  const corpo = await corpoDe(await responderInteracao({}, interacao));
  assert.match(corpo.data.content, /não foi configurado/);
});

test('/cargo criar aproveita o cargo que já existe', async () => {
  const interacao = {
    type: TIPO.COMANDO, guild_id: 'g1',
    data: { name: 'cargo', options: [{ name: 'criar', options: [{ name: 'nome', value: 'VIP' }] }] },
    member: { permissions: '8', user: { id: 'u1' } },
  };
  const buscar = async () => ({ ok: true, status: 200, json: async () => ([{ id: '9', name: 'vip' }]) });
  const corpo = await corpoDe(await responderInteracao({ discord: { token: 't' } }, interacao, { fetch: buscar }));
  assert.match(corpo.data.content, /já existia/);
});

test('/cargo dar garante o cargo e entrega, marcando só a pessoa', async () => {
  const passos = [];
  const buscar = async (url, init) => {
    passos.push(init.method + ' ' + url.split('/v10')[1]);
    if (init.method === 'GET') return { ok: true, status: 200, json: async () => ([]) };
    if (init.method === 'POST') return { ok: true, status: 200, json: async () => ({ id: '77', name: 'Campeão' }) };
    return { ok: true, status: 204 };
  };
  const interacao = {
    type: TIPO.COMANDO, guild_id: 'g1',
    data: { name: 'cargo', options: [{ name: 'dar', options: [
      { name: 'pessoa', value: 'u9' }, { name: 'nome', value: 'Campeão' },
    ] }] },
    member: { permissions: '8', user: { id: 'u1' } },
  };
  const corpo = await corpoDe(await responderInteracao({ discord: { token: 't' } }, interacao, { fetch: buscar }));
  assert.deepEqual(passos, ['GET /guilds/g1/roles', 'POST /guilds/g1/roles', 'PUT /guilds/g1/members/u9/roles/77']);
  assert.match(corpo.data.content, /<@u9>/);
  assert.deepEqual(corpo.data.allowed_mentions, { parse: [] });
});

test('/cargo dar explica o erro mais comum quando o Discord recusa', async () => {
  const buscar = async (url, init) => {
    if (init.method === 'GET') return { ok: true, status: 200, json: async () => ([{ id: '5', name: 'VIP' }]) };
    return { ok: false, status: 403, json: async () => ({ message: 'Missing Permissions' }) };
  };
  const interacao = {
    type: TIPO.COMANDO, guild_id: 'g1',
    data: { name: 'cargo', options: [{ name: 'dar', options: [
      { name: 'pessoa', value: 'u9' }, { name: 'nome', value: 'VIP' },
    ] }] },
    member: { permissions: '8', user: { id: 'u1' } },
  };
  const corpo = await corpoDe(await responderInteracao({ discord: { token: 't' } }, interacao, { fetch: buscar }));
  assert.match(corpo.data.content, /Missing Permissions/);
  assert.match(corpo.data.content, /abaixo do cargo/);
});

test('a lista de comandos está bem formada para o Discord', () => {
  const lista = listaDeComandos();
  assert.ok(lista.length >= 6);
  for (const c of lista) {
    assert.match(c.name, /^[a-z-]{1,32}$/);
    assert.ok(c.description.length > 0 && c.description.length <= 100);
  }
  const cargo = lista.find(c => c.name === 'cargo');
  assert.deepEqual(cargo.options.map(o => o.name), ['criar', 'dar']);
});

test('comando desconhecido não derruba o bot', async () => {
  const corpo = await corpoDe(await responderInteracao({}, comando('inventado')));
  assert.match(corpo.data.content, /Não conheço/);
  const outro = await responderInteracao({}, { type: 99 });
  assert.match((await corpoDe(outro)).data.content, /Não sei lidar/);
});

test('/pistas lista as quatro com a arma de cada uma', async () => {
  const corpo = await corpoDe(await responderInteracao(salaComRodada(), comando('pistas')));
  for (const esperado of ['Corrida de Cavalos', 'Corrida Espacial', 'Escalada do Macaco', 'Fuga da Lava']) {
    assert.ok(corpo.data.content.includes(esperado), 'falta ' + esperado);
  }
  assert.match(corpo.data.content, /joga lama/);
  assert.match(corpo.data.content, /joga pedra/);
});

test('/ajuda lista todos os comandos que existem de verdade', async () => {
  const corpo = await corpoDe(await responderInteracao({}, comando('ajuda')));
  for (const c of listaDeComandos()) {
    assert.ok(corpo.data.content.includes('/' + c.name), 'falta /' + c.name);
  }
});

test('/proximo diz quando é, e avisa quando já tem sorteio aberto', async () => {
  const aberta = await corpoDe(await responderInteracao(salaComRodada(), comando('proximo')));
  assert.match(aberta.data.content, /agora/);

  const marcado = { round: null, agendado: { titulo: 'Sorteio das 18h', quando: AGORA + 86400000 } };
  const corpo = await corpoDe(await responderInteracao(marcado, comando('proximo')));
  assert.match(corpo.data.content, /Sorteio das 18h/);

  const vazio = await corpoDe(await responderInteracao({ round: null }, comando('proximo')));
  assert.match(vazio.data.content, /Nenhum sorteio marcado/);
});

test('/perfil conta as vitórias de quem chamou', async () => {
  const sala = salaComRodada({
    history: [
      { person: { name: 'Bia' }, prize: 'VIP', cancelled: false, revealAt: AGORA - 1 },
      { person: { name: 'Bia' }, prize: 'Gift', cancelled: false, revealAt: AGORA - 1 },
      { person: { name: 'Bia' }, prize: 'Cancelado', cancelled: true, revealAt: AGORA - 1 },
    ],
  });
  const interacao = {
    type: TIPO.COMANDO, data: { name: 'perfil' },
    member: { user: { id: 'u1', username: 'bia', global_name: 'Bia' }, permissions: '0' },
  };
  const corpo = await corpoDe(await responderInteracao(sala, interacao));
  assert.match(corpo.data.content, /2 prêmios/);
  assert.match(corpo.data.content, /VIP/);
  assert.equal(corpo.data.content.includes('Cancelado'), false);
});

test('/perfil de quem nunca ganhou convida em vez de deixar no vácuo', async () => {
  const interacao = {
    type: TIPO.COMANDO, data: { name: 'perfil' },
    member: { user: { id: 'u9', username: 'novato' }, permissions: '0' },
  };
  const corpo = await corpoDe(await responderInteracao(salaComRodada(), interacao));
  assert.match(corpo.data.content, /ainda não ganhou/);
});

test('/sorteio tira nomes sem repetir ninguém', async () => {
  const interacao = {
    type: TIPO.COMANDO,
    data: { name: 'sorteio', options: [{ name: 'entre', value: 'ana, bia, caio, duda' }, { name: 'quantos', value: 3 }] },
    member: { user: { id: 'u1' }, permissions: '0' },
  };
  const corpo = await corpoDe(await responderInteracao({}, interacao));
  const nomes = corpo.data.content.match(/\*\*([^*]+)\*\*/g).join('|');
  const escolhidos = ['ana', 'bia', 'caio', 'duda'].filter(n => nomes.includes(n));
  assert.equal(escolhidos.length, 3);
  // Ninguém sai duas vezes.
  for (const n of escolhidos) {
    assert.equal(nomes.split(n).length - 1, 1);
  }
});

test('/sorteio com um nome só explica em vez de sortear', async () => {
  const interacao = {
    type: TIPO.COMANDO, data: { name: 'sorteio', options: [{ name: 'entre', value: 'ana' }] },
    member: { user: { id: 'u1' }, permissions: '0' },
  };
  const corpo = await corpoDe(await responderInteracao({}, interacao));
  assert.match(corpo.data.content, /pelo menos dois nomes/);
});

test('/numero fica dentro da faixa pedida', async () => {
  for (const ate of [1, 6, 100]) {
    const interacao = {
      type: TIPO.COMANDO, data: { name: 'numero', options: [{ name: 'ate', value: ate }] },
      member: { user: { id: 'u1' }, permissions: '0' },
    };
    const corpo = await corpoDe(await responderInteracao({}, interacao));
    const valor = Number(corpo.data.content.match(/\*\*(\d+)\*\*/)[1]);
    assert.ok(valor >= 1 && valor <= ate, `${valor} fora de 1..${ate}`);
  }
});
