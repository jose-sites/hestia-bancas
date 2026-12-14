// Testes da sala (o Durable Object) rodando em Node, com um armazenamento de
// mentira no lugar do SQLite da Cloudflare.
//
// Existem por causa de um bug bobo que chegou ao ar: o tratador das interações
// do Discord lia `body.interacao`, e `body` não existia naquele escopo. Todo
// comando do bot estourava um ReferenceError, e o Discord mostrava isso como
// "o aplicativo não respondeu" — sem nenhuma pista do motivo.
//
// Os testes de unidade não pegaram porque testavam a função de resposta
// isolada, que está certa. O que faltava era alguém chamar a sala de fora,
// como o Worker chama.

import assert from 'node:assert/strict';
import test from 'node:test';
import { Giro } from '../backend/worker.js';
import { dynamicsCommand } from '../docs/dynamics.js';

const DONA = { id: 'a1', name: 'Hestia', login: 'hestiafps_', admin: true };
const dynamicsCommandReal = (state, action, agora) =>
  dynamicsCommand(state, action, DONA, agora);

// SQLite de mentira, só com o que a sala usa: uma tabela chave-valor para o
// estado e uma lista de marcas de sessão.
function armazenamentoFalso() {
  const sala = new Map();
  const marcas = new Map();
  return {
    sql: {
      exec(query, ...params) {
        const q = query.trim().toUpperCase();
        if (q.startsWith('CREATE')) return { toArray: () => [] };
        if (q.startsWith('SELECT VALUE FROM ROOM')) {
          const valor = sala.get(1);
          return { toArray: () => (valor === undefined ? [] : [{ value: valor }]) };
        }
        if (q.startsWith('INSERT OR REPLACE INTO ROOM')) {
          sala.set(1, params[0]);
          return { toArray: () => [] };
        }
        if (q.startsWith('SELECT ID FROM SESSION_MARKS')) {
          return { toArray: () => (marcas.has(params[0]) ? [{ id: params[0] }] : []) };
        }
        // Vale para 'INSERT INTO' e para 'INSERT OR IGNORE INTO': o Worker usa
        // as duas formas, e guardar só uma delas deixava a trava de evento
        // repetido passar batida no teste.
        if (q.startsWith('INSERT INTO SESSION_MARKS') || q.startsWith('INSERT OR IGNORE INTO SESSION_MARKS')) {
          if (!marcas.has(params[0])) marcas.set(params[0], params[1]);
          return { toArray: () => [] };
        }
        if (q.startsWith('DELETE') || q.startsWith('SELECT')) return { toArray: () => [] };
        return { toArray: () => [] };
      },
    },
    // Para o teste espiar o que ficou gravado.
    leEstado: () => (sala.has(1) ? JSON.parse(sala.get(1)) : null),
    gravaEstado: (estado) => sala.set(1, JSON.stringify(estado)),
  };
}

function novaSala(estadoInicial) {
  const storage = armazenamentoFalso();
  const sala = new Giro({ storage });
  if (estadoInicial) storage.gravaEstado(estadoInicial);
  const chamar = (caminho, corpo = {}) => sala.fetch(new Request('https://internal' + caminho, {
    method: 'POST', body: JSON.stringify(corpo),
  }));
  return { sala, storage, chamar };
}

const ADMIN = { id: 'a1', login: 'hestiafps_', admin: true, sessionId: 's1', expires: Date.now() + 3600000 };

test('a sala responde o ping do Discord sem estourar', async () => {
  const { chamar } = novaSala();
  const resposta = await chamar('/discord-interacao', { interacao: { type: 1 } });
  assert.equal(resposta.status, 200);
  assert.deepEqual(await resposta.json(), { type: 1 });
});

test('a sala responde um comando de verdade do Discord', async () => {
  const { chamar } = novaSala();
  const resposta = await chamar('/discord-interacao', {
    interacao: {
      type: 2, guild_id: 'g1', channel_id: 'c1',
      data: { name: 'pistas' },
      member: { user: { id: 'u1', username: 'zeca' }, permissions: '0' },
    },
  });
  assert.equal(resposta.status, 200);
  const corpo = await resposta.json();
  assert.equal(corpo.type, 4);
  assert.ok(corpo.data.embeds[0].title.includes('pistas'));
});

test('interação sem corpo nenhum não derruba a sala', async () => {
  const { chamar } = novaSala();
  const resposta = await chamar('/discord-interacao', {});
  assert.equal(resposta.status, 200);
  const corpo = await resposta.json();
  assert.ok(corpo.data?.embeds?.length, 'tinha que responder alguma coisa');
});

test('o que o comando do Discord muda fica gravado', async () => {
  const { chamar, storage } = novaSala({
    round: {
      id: 'r1', title: 'Sorteio das 18h', phase: 'open', endAt: Date.now() + 600000,
      people: [], pending: [], waiting: [], rejected: [], skipped: [], result: null,
    },
    prizes: [], history: [], discord: { guildId: 'g1' },
  });
  await chamar('/discord-interacao', {
    interacao: {
      type: 2, guild_id: 'g1', channel_id: 'c1', data: { name: 'entrar' },
      member: { user: { id: 'u9', username: 'novato', global_name: 'Novato' }, permissions: '0' },
    },
  });
  const estado = storage.leEstado();
  assert.equal(estado.round.pending.length, 1);
  assert.equal(estado.round.pending[0].id, 'discord:u9');
});

test('a chave pública sai da sala para o Worker conferir a assinatura', async () => {
  const semBot = novaSala();
  assert.deepEqual(await (await semBot.chamar('/discord-chave')).json(), { publicKey: '' });

  const comBot = novaSala({ discord: { publicKey: 'ab'.repeat(32) }, prizes: [], history: [] });
  const r = await (await comBot.chamar('/discord-chave')).json();
  assert.equal(r.publicKey, 'ab'.repeat(32));
});

test('a chave pública é a única coisa do bot que sai da sala', async () => {
  const { chamar } = novaSala({
    discord: { publicKey: 'cd'.repeat(32), token: 'TOKEN-SECRETO-DO-BOT', appId: '123' },
    prizes: [], history: [],
  });
  const texto = await (await chamar('/discord-chave')).text();
  assert.equal(texto.includes('TOKEN-SECRETO-DO-BOT'), false);
  assert.deepEqual(Object.keys(JSON.parse(texto)), ['publicKey']);
});

test('o painel grava as credenciais do bot e recebe de volta só o estado', async () => {
  const { chamar, storage } = novaSala({ prizes: [], history: [], round: null });
  const resposta = await chamar('/action', {
    actor: ADMIN,
    action: {
      type: 'bot:config', appId: '123456789012345678',
      publicKey: 'ef'.repeat(32), token: 'segredo-do-bot', guildId: '987654321098765432',
    },
  });
  assert.equal(resposta.status, 200);
  const view = await resposta.json();
  // O token não pode aparecer em lugar nenhum da resposta.
  assert.equal(JSON.stringify(view).includes('segredo-do-bot'), false);
  assert.equal(view.bot.temToken, true);
  assert.equal(view.bot.pronto, true);
  // E ficou gravado de verdade.
  assert.equal(storage.leEstado().discord.token, 'segredo-do-bot');
});

test('quem não é a apresentadora não mexe nas credenciais do bot', async () => {
  const { chamar, storage } = novaSala({ prizes: [], history: [], round: null });
  const resposta = await chamar('/action', {
    actor: { id: 'v1', login: 'alguem', admin: false, sessionId: 's2' },
    action: { type: 'bot:config', token: 'invasor' },
  });
  assert.equal(resposta.status, 409);
  assert.equal(storage.leEstado()?.discord, undefined);
});

test('as chaves de IA entram pelo painel e não saem', async () => {
  const { chamar, storage } = novaSala({ prizes: [], history: [], round: null });
  const resposta = await chamar('/action', {
    actor: ADMIN,
    action: { type: 'ia:chaves', chaves: ['chave-secreta-1111', null, 'chave-secreta-3333'], provedores: ['groq', 'groq', 'gemini'] },
  });
  const view = await resposta.json();
  assert.equal(JSON.stringify(view).includes('chave-secreta'), false);
  assert.equal(view.ia.chaves[0].fim, '••••1111');
  assert.equal(view.ia.chaves[2].provedorNome, 'Google Gemini');
  assert.equal(storage.leEstado().iaChaves[0], 'chave-secreta-1111');
});

test('o diagnóstico diz o que falta sem entregar segredo nenhum', async () => {
  const vazio = novaSala({ prizes: [], history: [] });
  const antes = await (await vazio.chamar('/discord-saude')).json();
  assert.equal(antes.temToken, false);
  assert.equal(antes.ultimaInteracao, 0);

  const cheio = novaSala({
    prizes: [], history: [],
    discord: {
      appId: '123', publicKey: 'ab'.repeat(32), token: 'TOKEN-SECRETO',
      guildId: '456', comandosEm: 111, ultimaInteracao: 222, contaInteracoes: 7,
    },
  });
  const texto = await (await cheio.chamar('/discord-saude')).text();
  assert.equal(texto.includes('TOKEN-SECRETO'), false);
  assert.equal(texto.includes('ab'.repeat(32)), false);
  const saude = JSON.parse(texto);
  assert.equal(saude.temToken, true);
  assert.equal(saude.temChavePublica, true);
  assert.equal(saude.interacoes, 7);
});

test('a marca separa "o Discord nunca chegou" de "chegou e foi recusado"', async () => {
  const { chamar, storage } = novaSala({ prizes: [], history: [] });
  await chamar('/discord-marcar', { ruim: true });
  assert.ok(storage.leEstado().discord.assinaturaRuimEm > 0);
  assert.equal(storage.leEstado().discord.ultimaInteracao, undefined);

  await chamar('/discord-marcar', { ruim: false });
  assert.ok(storage.leEstado().discord.ultimaInteracao > 0);
  assert.equal(storage.leEstado().discord.contaInteracoes, 1);
});

// ------------------------------------------- vínculo e cargo pela sala

test('vincular pela ação do site liga as duas pontas e fica gravado', async () => {
  const { chamar, storage } = novaSala({
    round: null, prizes: [], history: [],
    vinculos: { porTwitch: {}, porDiscord: {}, pendentes: {
      ABC234: { discordId: 'd-77', nome: 'Zeca#1', em: Date.now() },
    }, cargoGanhador: '' },
  });
  const zeca = { id: '999', login: 'zeca', name: 'Zeca', sessionId: 's9', expires: Date.now() + 3600000 };
  const r = await chamar('/action', { action: { type: 'vinculo:confirmar', codigo: 'abc234' }, actor: zeca });
  assert.equal(r.status, 200);
  const estado = storage.leEstado();
  assert.equal(estado.vinculos.porTwitch['999'].discordId, 'd-77');
  assert.equal(estado.vinculos.pendentes.ABC234, undefined, 'o código foi queimado');
});

test('código errado volta erro e não grava vínculo', async () => {
  const { chamar, storage } = novaSala({ round: null, prizes: [], history: [] });
  const zeca = { id: '999', login: 'zeca', name: 'Zeca', sessionId: 's9', expires: Date.now() + 3600000 };
  const r = await chamar('/action', { action: { type: 'vinculo:confirmar', codigo: 'XXXXXX' }, actor: zeca });
  assert.equal(r.status, 409);
  assert.match((await r.json()).error, /inválido ou vencido/);
  assert.equal(storage.leEstado()?.vinculos?.porTwitch?.['999'], undefined);
});

test('ninguém desvincula a conta de outra pessoa', async () => {
  const vinculo = { twitchId: '999', login: 'zeca', nome: 'Zeca', discordId: 'd-77', discordNome: 'Zeca#1', em: Date.now() };
  const inicial = () => ({
    round: null, prizes: [], history: [],
    vinculos: { porTwitch: { 999: vinculo }, porDiscord: { 'd-77': vinculo }, pendentes: {}, cargoGanhador: '' },
  });
  // A Bruna mandando remover o vínculo do Zeca: cai no dela, que não existe.
  const { chamar, storage } = novaSala(inicial());
  const bruna = { id: '888', login: 'bruna', name: 'Bruna', sessionId: 's8', expires: Date.now() + 3600000 };
  const r = await chamar('/action', { action: { type: 'vinculo:remover', twitchId: '999' }, actor: bruna });
  assert.equal(r.status, 409);
  assert.ok(storage.leEstado().vinculos.porTwitch['999'], 'o vínculo do Zeca continua de pé');

  // A Hestia pode, que é o caminho de quando alguém perde o Discord.
  const dela = novaSala(inicial());
  const r2 = await dela.chamar('/action', { action: { type: 'vinculo:remover', twitchId: '999' }, actor: ADMIN });
  assert.equal(r2.status, 200);
  assert.equal(dela.storage.leEstado().vinculos.porTwitch['999'], undefined);
});

test('o painel diz se a pessoa está vinculada, sem contar o id do Discord', async () => {
  const vinculo = { twitchId: '999', login: 'zeca', nome: 'Zeca', discordId: 'd-77', discordNome: 'Zeca#1', em: Date.now() };
  const { chamar } = novaSala({
    round: null, prizes: [], history: [],
    vinculos: { porTwitch: { 999: vinculo }, porDiscord: { 'd-77': vinculo }, pendentes: {}, cargoGanhador: '' },
  });
  const zeca = { id: '999', login: 'zeca', name: 'Zeca', sessionId: 's9', expires: Date.now() + 3600000 };
  const view = await (await chamar('/state', { actor: zeca })).json();
  assert.equal(view.meuVinculo.ligado, true);
  assert.equal(view.meuVinculo.nome, 'Zeca#1');
  // O id do Discord não precisa sair do Worker para a tela funcionar.
  assert.equal(JSON.stringify(view).includes('d-77'), false);
});

// ------------------------------------------- despertador da sala

// O motivo de existirem: a corrida parava na janela entre as voltas até
// alguém abrir o site de novo. O Durable Object não tem relógio próprio — ele
// só anda quando recebe um pedido. Com o celular da Hestia em outro app, nada
// batia na sala e a corrida ficava congelada, como se precisasse ser liberada
// à mão.

function salaComDespertador(estadoInicial) {
  const storage = armazenamentoFalso();
  let alarme = null;
  storage.setAlarm = async (quando) => { alarme = quando; };
  storage.getAlarm = async () => alarme;
  storage.deleteAlarm = async () => { alarme = null; };
  const sala = new Giro({ storage });
  if (estadoInicial) storage.gravaEstado(estadoInicial);
  return {
    sala, storage,
    alarme: () => alarme,
    chamar: (caminho, corpo = {}) => sala.fetch(new Request('https://internal' + caminho, {
      method: 'POST', body: JSON.stringify(corpo),
    })),
  };
}

function corridaNoEstado(quantos = 12) {
  const base = { round: { id: 'r1', phase: 'closed', skipped: [],
    people: Array.from({ length: quantos }, (_, i) => ({ id: 'p' + i, name: 'Pessoa ' + (i + 1) })) },
    prizes: [], history: [], dynamics: null };
  const agora = Date.now();
  for (const t of [{ type: 'dyn:criar', game: 'corrida', lanes: quantos }, { type: 'dyn:sortear' }, { type: 'dyn:comecar' }]) {
    dynamicsCommandReal(base, t, agora);
  }
  return base;
}

test('com corrida rolando a sala marca o despertador', async () => {
  const { chamar, alarme, storage } = salaComDespertador(corridaNoEstado());
  await chamar('/state', {});
  const fim = storage.leEstado().dynamics.corrida.fim;
  assert.ok(alarme(), 'nenhum despertador marcado: a corrida ia congelar');
  assert.ok(alarme() <= fim + 1000, 'o despertador tem que tocar no fim da fase');
});

test('o despertador faz a volta virar sem ninguém pedir', async () => {
  const inicial = corridaNoEstado();
  const { sala, storage, alarme } = salaComDespertador(inicial);
  await sala.fetch(new Request('https://internal/state', { method: 'POST', body: '{}' }));
  const antes = storage.leEstado().dynamics.corrida;
  assert.equal(antes.fase, 'correndo');

  // Ninguém abre o site, ninguém manda comando. Só o despertador toca.
  // Sem pausa entre as voltas a fase continua 'correndo', então o que prova
  // que andou é a volta virar, não a fase mudar.
  const voltaAntes = antes.volta;
  let guarda = 0;
  while (storage.leEstado().dynamics.corrida?.volta === voltaAntes
    && storage.leEstado().dynamics.phase === 'running' && guarda++ < 50) {
    const estado = storage.leEstado();
    estado.dynamics.corrida.fim = Date.now() - 1;
    storage.gravaEstado(estado);
    await sala.alarm();
  }
  const depois = storage.leEstado().dynamics;
  assert.ok(depois.corrida?.volta > voltaAntes || depois.phase === 'done',
    'a volta não virou sozinha');
  assert.ok(alarme() || depois.phase === 'done', 'e remarca para a fase seguinte');
});

test('o despertador leva a corrida até o pódio sozinho', async () => {
  const { sala, storage } = salaComDespertador(corridaNoEstado());
  await sala.fetch(new Request('https://internal/state', { method: 'POST', body: '{}' }));
  let guarda = 0;
  while (storage.leEstado().dynamics.phase === 'running' && guarda++ < 200) {
    const estado = storage.leEstado();
    if (estado.dynamics.corrida) estado.dynamics.corrida.fim = Date.now() - 1;
    storage.gravaEstado(estado);
    await sala.alarm();
  }
  const dyn = storage.leEstado().dynamics;
  assert.equal(dyn.phase, 'done', 'a corrida não chegou ao fim sozinha');
  assert.ok(dyn.winners.length, 'e com pódio');
});

test('sem corrida rolando o despertador fica desligado', async () => {
  const { chamar, alarme } = salaComDespertador({ round: null, prizes: [], history: [], dynamics: null });
  await chamar('/state', {});
  assert.equal(alarme(), null, 'alarme marcado sem nada a fazer gasta à toa');
});

test('despertador tocando sem nada gravado não derruba a sala', async () => {
  const { sala } = salaComDespertador();
  await sala.alarm();
  const { sala: outra, storage } = salaComDespertador();
  storage.gravaEstado('{isso nao e json');
  await outra.alarm();
});

test('sala sem suporte a despertador continua funcionando', async () => {
  // Armazenamento velho, sem setAlarm: a sala volta a andar quando alguém a
  // procura, como antes, em vez de estourar.
  const { chamar } = novaSala(corridaNoEstado());
  const r = await chamar('/state', {});
  assert.equal(r.status, 200);
});

test('o diagnóstico conta se a corrida está passando no Discord', async () => {
  const { chamar, storage } = salaComDespertador(corridaNoEstado(12));
  const estado = storage.leEstado();
  estado.discord = { appId: 'a', publicKey: 'p', token: 't', guildId: 'g', canalAvisos: 'c' };
  estado.aoVivo = { canal: 'c-live', mensagem: 'msg-1', dynId: estado.dynamics.id, em: 1, proximo: 2 };
  storage.gravaEstado(estado);

  const saude = await (await chamar('/discord-saude', {})).json();
  assert.equal(saude.corrida.existe, true);
  assert.equal(saude.corrida.fase, 'running');
  assert.equal(saude.corrida.jogo, 'corrida');
  assert.equal(saude.corrida.naPista, 12);
  assert.equal(saude.aoVivo.aberta, true);
  assert.equal(saude.aoVivo.canal, 'c-live');
  assert.ok(saude.agora > 0);
});

test('o diagnóstico diz quando não tem corrida nem transmissão', async () => {
  const { chamar } = salaComDespertador({ round: null, prizes: [], history: [], dynamics: null });
  const saude = await (await chamar('/discord-saude', {})).json();
  assert.equal(saude.corrida.existe, false);
  assert.equal(saude.aoVivo.aberta, false);
});

test('o diagnóstico guarda qual foi o último comando', async () => {
  const { chamar, storage } = salaComDespertador({ round: null, prizes: [], history: [] });
  await chamar('/discord-marcar', { ruim: false, comando: 'corrida' });
  assert.equal(storage.leEstado().discord.ultimoComando, 'corrida');
  const saude = await (await chamar('/discord-saude', {})).json();
  assert.equal(saude.ultimoComando, 'corrida');
});

// ------------------------------------------- bolão pela sala

test('palpitar pela ação do site grava, e só a Hestia monta o card', async () => {
  const { chamar, storage } = salaComDespertador({ round: null, prizes: [], history: [] });
  const zeca = { id: '999', login: 'zeca', name: 'Zeca', sessionId: 's9', expires: Date.now() + 3600000 };

  // Quem não é a Hestia não cria bolão nem mexe no card.
  const negado = await chamar('/action', { action: { type: 'bolao:criar', titulo: 'UFC 322' }, actor: zeca });
  assert.equal(negado.status, 409);
  assert.match((await negado.json()).error, /Só a Hestia/);

  await chamar('/action', { action: { type: 'bolao:criar', titulo: 'UFC 322', premio: 'Banca de R$ 30' }, actor: ADMIN });
  await chamar('/action', { action: { type: 'bolao:luta', a: 'Ellen', c: 'Claire' }, actor: ADMIN });
  await chamar('/action', { action: { type: 'bolao:luta', a: 'Yuri', c: 'Diego' }, actor: ADMIN });

  const r = await chamar('/action', { action: { type: 'bolao:palpitar', escolhas: { l1: 1, l2: 2 } }, actor: zeca });
  assert.equal(r.status, 200);
  assert.deepEqual(storage.leEstado().bolao.palpites['999'].escolhas, { l1: 1, l2: 2 });
});

test('a vista dá o card a todos e as contas só à Hestia', async () => {
  const { chamar } = salaComDespertador({ round: null, prizes: [], history: [] });
  const zeca = { id: '999', login: 'zeca', name: 'Zeca', sessionId: 's9', expires: Date.now() + 3600000 };
  await chamar('/action', { action: { type: 'bolao:criar', titulo: 'UFC 322' }, actor: ADMIN });
  await chamar('/action', { action: { type: 'bolao:luta', a: 'Ellen', c: 'Claire' }, actor: ADMIN });
  await chamar('/action', { action: { type: 'bolao:palpitar', escolhas: { l1: 1 } }, actor: zeca });

  const dele = await (await chamar('/state', { actor: zeca })).json();
  assert.equal(dele.bolao.titulo, 'UFC 322');
  assert.deepEqual(dele.bolao.meuPalpite, { l1: 1 });
  assert.equal(dele.bolao.participantes, 1);
  // As estatísticas e o placar são do painel: não saem para quem palpita.
  assert.equal(dele.bolaoEstatisticas, undefined);
  assert.equal(dele.bolaoPlacar, undefined);
  // E o palpite de um não vaza para o outro.
  assert.equal(JSON.stringify(dele).includes('"999"'), false);

  const dela = await (await chamar('/state', { actor: ADMIN })).json();
  assert.equal(dela.bolaoEstatisticas.participantes, 1);
  assert.equal(dela.bolaoEstatisticas.lutas[0].votosA, 1);
  assert.ok(Array.isArray(dela.bolaoPlacar));
});

test('palpite salvo cai no canal do Discord na hora', async () => {
  const enviados = [];
  const buscarOriginal = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    enviados.push({ url, corpo: init.body ? JSON.parse(init.body) : null });
    return { ok: true, status: 200, json: async () => ({ id: 'msg-1' }) };
  };
  try {
    const { chamar } = salaComDespertador({
      round: null, prizes: [], history: [],
      discord: { guildId: 'g1', token: 'tok' },
    });
    const zeca = { id: '999', login: 'zeca', name: 'Zeca', sessionId: 's9', expires: Date.now() + 3600000 };
    await chamar('/action', { action: { type: 'bolao:criar', titulo: 'Boxe do Yuri', canal: '1581781563983659018' }, actor: ADMIN });
    await chamar('/action', { action: { type: 'bolao:card', texto: 'Ellen x Claira\nShark x GRM' }, actor: ADMIN });
    enviados.length = 0;

    const r = await chamar('/action', { action: { type: 'bolao:palpitar', escolhas: { l1: 1, l2: 2 } }, actor: zeca });
    assert.equal(r.status, 200);
    const noCanal = enviados.filter(e => e.url.includes('/channels/1581781563983659018/messages'));
    assert.equal(noCanal.length, 1, 'tinha que sair um cartão');
    assert.match(noCanal[0].corpo.embeds[0].author.name, /Zeca palpitou/);
    assert.ok(noCanal[0].corpo.embeds[0].description.includes('**Ellen**'));
  } finally {
    globalThis.fetch = buscarOriginal;
  }
});

test('Discord fora do ar não impede o palpite de ser salvo', async () => {
  const buscarOriginal = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('rede caiu'); };
  try {
    const { chamar, storage } = salaComDespertador({
      round: null, prizes: [], history: [],
      discord: { guildId: 'g1', token: 'tok' },
    });
    const zeca = { id: '999', login: 'zeca', name: 'Zeca', sessionId: 's9', expires: Date.now() + 3600000 };
    await chamar('/action', { action: { type: 'bolao:criar', titulo: 'B', canal: '123' }, actor: ADMIN });
    await chamar('/action', { action: { type: 'bolao:card', texto: 'A x B' }, actor: ADMIN });
    const r = await chamar('/action', { action: { type: 'bolao:palpitar', escolhas: { l1: 1 } }, actor: zeca });
    assert.equal(r.status, 200, 'o palpite vale mesmo sem o cartão');
    assert.deepEqual(storage.leEstado().bolao.palpites['999'].escolhas, { l1: 1 });
  } finally {
    globalThis.fetch = buscarOriginal;
  }
});

test('sem canal posto, nada é mandado', async () => {
  const enviados = [];
  const buscarOriginal = globalThis.fetch;
  globalThis.fetch = async (url) => { enviados.push(url); return { ok: true, status: 200, json: async () => ({}) }; };
  try {
    const { chamar } = salaComDespertador({
      round: null, prizes: [], history: [], discord: { guildId: 'g1', token: 'tok' },
    });
    const zeca = { id: '999', login: 'zeca', name: 'Zeca', sessionId: 's9', expires: Date.now() + 3600000 };
    await chamar('/action', { action: { type: 'bolao:criar', titulo: 'B' }, actor: ADMIN });
    await chamar('/action', { action: { type: 'bolao:card', texto: 'A x B' }, actor: ADMIN });
    enviados.length = 0;
    await chamar('/action', { action: { type: 'bolao:palpitar', escolhas: { l1: 1 } }, actor: zeca });
    assert.deepEqual(enviados, []);
  } finally {
    globalThis.fetch = buscarOriginal;
  }
});

test('pela sala, o segundo palpite da mesma pessoa é recusado', async () => {
  const { chamar, storage } = salaComDespertador({ round: null, prizes: [], history: [] });
  const zeca = { id: '999', login: 'zeca', name: 'Zeca', sessionId: 's9', expires: Date.now() + 3600000 };
  await chamar('/action', { action: { type: 'bolao:criar', titulo: 'B' }, actor: ADMIN });
  await chamar('/action', { action: { type: 'bolao:card', texto: 'A x B\nC x D' }, actor: ADMIN });

  assert.equal((await chamar('/action', { action: { type: 'bolao:palpitar', escolhas: { l1: 1, l2: 1 } }, actor: zeca })).status, 200);
  const segundo = await chamar('/action', { action: { type: 'bolao:palpitar', escolhas: { l1: 2, l2: 2 } }, actor: zeca });
  assert.equal(segundo.status, 409);
  assert.match((await segundo.json()).error, /já palpitou/);
  assert.deepEqual(storage.leEstado().bolao.palpites['999'].escolhas, { l1: 1, l2: 1 });
});

test('mensagem do chat conta nível, e evento repetido não conta duas vezes', async () => {
  const { chamar, storage } = salaComDespertador({ round: null, prizes: [], history: [] });
  const base = {
    channelId: '42', ownerId: '42', sentAt: Date.now(), text: 'oi galera',
    chatterId: '999', quemFalou: { id: '999', login: 'zeca', name: 'Zeca' },
  };
  await chamar('/chat-message', { ...base, eventId: 'e1' });
  await chamar('/chat-message', { ...base, eventId: 'e2', text: 'vamo' });
  assert.equal(storage.leEstado().pontos.pessoas['999'].msgs, 2);

  // A Twitch reenvia o mesmo evento quando não recebe o 204.
  await chamar('/chat-message', { ...base, eventId: 'e2', text: 'vamo' });
  assert.equal(storage.leEstado().pontos.pessoas['999'].msgs, 2, 'evento repetido não conta');
});

test('o perfil sai na vista de quem entrou, e não vaza para quem não entrou', async () => {
  const { chamar } = salaComDespertador({ round: null, prizes: [], history: [] });
  const zeca = { id: '999', login: 'zeca', name: 'Zeca', sessionId: 's9', expires: Date.now() + 3600000 };
  await chamar('/chat-message', {
    eventId: 'e1', channelId: '42', ownerId: '42', sentAt: Date.now(), text: 'oi',
    chatterId: '999', quemFalou: { id: '999', login: 'zeca', name: 'Zeca' },
  });

  const dele = await (await chamar('/state', { actor: zeca })).json();
  assert.equal(dele.perfil.nivel.nivel, 1);
  assert.equal(dele.perfil.nivel.mensagens, 1);
  assert.ok(Array.isArray(dele.ranking));

  const deslogado = await (await chamar('/state', {})).json();
  assert.ok(!deslogado.perfil, 'sem sessão não há perfil');
  assert.ok(!deslogado.ranking, 'nem ranking');
});
