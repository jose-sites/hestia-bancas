import assert from 'node:assert/strict';
import test from 'node:test';
import { lerQuando, listaDeComandos, responderInteracao } from '../backend/bot.js';
import { TIPO, RESPOSTA, SO_PARA_VOCE } from '../backend/discord.js';

const AGORA = Date.now();
const GUILDA = 'g-da-live';

// Toda resposta é um embed, então os testes leem o embed e não texto solto.
async function cartaoDe(resposta) {
  const corpo = await resposta.json();
  return { corpo, embed: corpo.data?.embeds?.[0] || {} };
}

const tudo = (embed) => JSON.stringify(embed);

function sala(extra = {}) {
  return {
    siteUrl: 'https://hestiafps.fun/',
    discord: { guildId: GUILDA, token: 'tok' },
    round: {
      id: 'r1', title: 'Sorteio das 18h', phase: 'open', endAt: AGORA + 600000,
      people: [{ id: 'v1', name: 'Bia' }, { id: 'v2', name: 'Kauê' }],
      pending: [], waiting: [], rejected: [], skipped: [], result: null,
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

const comum = (nome, opcoes = [], extra = {}) => ({
  type: TIPO.COMANDO, guild_id: GUILDA, channel_id: 'c1',
  data: { name: nome, options: opcoes },
  member: { user: { id: 'u1', username: 'zeca', global_name: 'Zeca' }, permissions: '0' },
  ...extra,
});

const daLive = (nome, opcoes = [], extra = {}) => ({
  ...comum(nome, opcoes, extra),
  member: { user: { id: 'u0', username: 'hestia' }, permissions: '8' },
});

test('toda resposta sai em embed, nunca em texto solto', async () => {
  for (const nome of ['roleta', 'premios', 'corrida', 'ganhadores', 'pistas', 'ajuda',
    'proximo', 'participantes', 'live', 'sorteador', 'top', 'perfil']) {
    const { corpo } = await cartaoDe(await responderInteracao(sala(), comum(nome)));
    assert.equal(corpo.type, RESPOSTA.MENSAGEM, nome);
    assert.ok(corpo.data.embeds?.length, nome + ' sem embed');
    assert.equal(corpo.data.content, undefined, nome + ' mandou texto solto');
    assert.deepEqual(corpo.data.allowed_mentions, { parse: [] }, nome);
  }
});

test('todo embed tem título, cor e hora', async () => {
  for (const nome of ['roleta', 'premios', 'pistas', 'sorteador']) {
    const { embed } = await cartaoDe(await responderInteracao(sala(), comum(nome)));
    assert.ok(embed.title, nome + ' sem título');
    assert.equal(typeof embed.color, 'number', nome + ' sem cor');
    assert.ok(embed.timestamp, nome + ' sem hora');
  }
});

test('/roleta mostra a rodada com os números em campos', async () => {
  const { embed, corpo } = await cartaoDe(await responderInteracao(sala(), comum('roleta')));
  assert.match(embed.title, /Sorteio das 18h/);
  assert.equal(embed.fields.find(f => f.name === 'Na roleta').value, '2');
  // Pública: a graça é o servidor inteiro ver.
  assert.equal(corpo.data.flags, 0);
});

test('/roleta não entrega o vencedor enquanto a roda gira', async () => {
  const s = sala();
  s.round.phase = 'peopleSpin';
  s.round.winner = { id: 'v1', name: 'Bia' };
  const { embed } = await cartaoDe(await responderInteracao(s, comum('roleta')));
  assert.equal(tudo(embed).includes('Bia'), false);
});

test('/premios esconde o nome do misterioso e o que está esgotado', async () => {
  const { embed } = await cartaoDe(await responderInteracao(sala(), comum('premios')));
  const texto = tudo(embed);
  assert.ok(texto.includes('VIP no Minecraft'));
  assert.ok(texto.includes('Prêmio misterioso'));
  assert.equal(texto.includes('Kit surpresa'), false);
  assert.equal(texto.includes('Esgotado'), false);
});

test('/corrida descreve a pista que está rolando', async () => {
  const s = sala({
    dynamics: {
      id: 'd1', phase: 'running', game: 'corrida',
      players: Array.from({ length: 12 }, (_, i) => ({ name: 'J' + i })),
      corrida: { volta: 2, voltas: 3, fase: 'janela' }, config: { voltas: 3 },
    },
  });
  // Sem bot configurado não há transmissão para abrir, então vem o cartão
  // informativo — e ele diz o motivo em vez de ficar calado.
  const { embed } = await cartaoDe(await responderInteracao(s, comum('corrida')));
  assert.match(embed.title, /Corrida de Cavalos/);
  assert.match(embed.description, /não consegui abrir a transmissão/);
  assert.equal(embed.fields.find(f => f.name === 'Na pista').value, '12');
  assert.equal(embed.fields.find(f => f.name === 'Volta').value, '2/3');
  assert.match(embed.fields.find(f => f.name === 'Agora').value, /janela de lama/);
});

test('/ganhadores mostra só o publicado, não cancelado e já revelado', async () => {
  const s = sala({
    history: [
      { person: { name: 'Bia' }, prize: 'VIP', published: true, cancelled: false, revealAt: AGORA - 1 },
      { person: { name: 'Oculto' }, prize: 'X', published: false, cancelled: false, revealAt: AGORA - 1 },
      { person: { name: 'Cancelado' }, prize: 'Y', published: true, cancelled: true, revealAt: AGORA - 1 },
      { person: { name: 'Futuro' }, prize: 'Z', published: true, cancelled: false, revealAt: AGORA + 90000 },
    ],
  });
  const { embed } = await cartaoDe(await responderInteracao(s, comum('ganhadores')));
  assert.ok(tudo(embed).includes('Bia'));
  for (const fora of ['Oculto', 'Cancelado', 'Futuro']) {
    assert.equal(tudo(embed).includes(fora), false, fora + ' vazou');
  }
});

test('/pistas lista as quatro com a arma de cada uma', async () => {
  const { embed } = await cartaoDe(await responderInteracao(sala(), comum('pistas')));
  const texto = tudo(embed);
  for (const nome of ['Corrida de Cavalos', 'Corrida Espacial', 'Escalada do Macaco', 'Fuga da Lava']) {
    assert.ok(texto.includes(nome), 'falta ' + nome);
  }
  // A arma de cada pista aparece no campo dela.
  for (const arma of ['lama', 'meteoro', 'banana', 'pedra']) {
    assert.ok(texto.includes(arma), 'falta a arma ' + arma);
  }
});

test('/ajuda esconde os comandos da live de quem não manda nela', async () => {
  // Conta de campo não é o contrato: a lista é quebrada em quantos campos
  // precisar para não estourar o limite do Discord. O que vale é quem vê o quê.
  const qualquer = await cartaoDe(await responderInteracao(sala(), comum('ajuda')));
  const paraQualquer = tudo(qualquer.embed);
  assert.equal(paraQualquer.includes('Só para a administração'), false);
  for (const nome of ['abrir', 'fechar', 'cancelar', 'tickets', 'cargopremio']) {
    assert.equal(paraQualquer.includes('/' + nome), false, `/${nome} apareceu para qualquer um`);
  }
  assert.ok(paraQualquer.includes('/entrar'), 'os comandos abertos têm que aparecer');

  const dono = await cartaoDe(await responderInteracao(sala(), daLive('ajuda')));
  const paraDono = tudo(dono.embed);
  assert.ok(paraDono.includes('Só para a administração'));
  assert.ok(paraDono.includes('/abrir'));
  assert.ok(paraDono.includes('/entrar'), 'a Hestia vê os dois grupos');
});

test('/ajuda lista todos os comandos que existem de verdade', async () => {
  const { embed } = await cartaoDe(await responderInteracao(sala(), daLive('ajuda')));
  const texto = tudo(embed);
  for (const c of listaDeComandos()) assert.ok(texto.includes('/' + c.name), 'falta /' + c.name);
});

test('/participantes lista quem está na roleta, sem os pulados', async () => {
  const s = sala();
  s.round.people.push({ id: 'v3', name: 'Pulado' });
  s.round.skipped = ['v3'];
  const { embed } = await cartaoDe(await responderInteracao(s, comum('participantes')));
  assert.match(embed.title, /2 na roleta/);
  assert.equal(tudo(embed).includes('Pulado'), false);
});

test('/top conta as vitórias e ordena', async () => {
  const s = sala({
    history: [
      { person: { name: 'Bia' }, prize: 'A', cancelled: false },
      { person: { name: 'Bia' }, prize: 'B', cancelled: false },
      { person: { name: 'Kauê' }, prize: 'C', cancelled: false },
      { person: { name: 'Bia' }, prize: 'D', cancelled: true },
    ],
  });
  const { embed } = await cartaoDe(await responderInteracao(s, comum('top')));
  assert.match(embed.description, /🥇 \*\*Bia\*\* — 2/);
  assert.match(embed.description, /🥈 \*\*Kauê\*\* — 1/);
});

test('/perfil conta os prêmios de quem chamou', async () => {
  const s = sala({
    history: [
      { person: { name: 'Zeca' }, prize: 'VIP', cancelled: false },
      { person: { name: 'Zeca' }, prize: 'Gift', cancelled: false },
      { person: { name: 'Zeca' }, prize: 'Cancelado', cancelled: true },
    ],
  });
  const { embed } = await cartaoDe(await responderInteracao(s, comum('perfil')));
  assert.match(embed.description, /\*\*2\*\* prêmios/);
  assert.equal(tudo(embed).includes('Cancelado'), false);
});

test('/perfil de quem nunca ganhou convida em vez de deixar no vácuo', async () => {
  const { embed } = await cartaoDe(await responderInteracao(sala(), comum('perfil')));
  assert.match(embed.description, /Ainda não levou nada/);
});

// ------------------------------------------------------------- participação

test('/entrar coloca a pessoa na fila de análise, uma vez só', async () => {
  const s = sala();
  const primeira = await cartaoDe(await responderInteracao(s, comum('entrar')));
  assert.match(primeira.embed.title, /Inscrição enviada/);
  assert.equal(s.round.pending.length, 1);
  assert.equal(s.round.pending[0].name, 'Zeca');
  assert.equal(s.round.pending[0].id, 'discord:u1');
  // Resposta só para quem mandou: ninguém precisa ver inscrição alheia.
  assert.equal(primeira.corpo.data.flags, SO_PARA_VOCE);

  const segunda = await cartaoDe(await responderInteracao(s, comum('entrar')));
  assert.match(segunda.embed.title, /já está/);
  assert.equal(s.round.pending.length, 1);
});

test('/entrar é recusado fora das inscrições e para quem já foi recusado', async () => {
  const fechada = sala();
  fechada.round.phase = 'closed';
  const r1 = await cartaoDe(await responderInteracao(fechada, comum('entrar')));
  assert.match(r1.embed.title, /Não deu/);

  const recusado = sala();
  recusado.round.rejected = [{ id: 'discord:u1', name: 'Zeca' }];
  const r2 = await cartaoDe(await responderInteracao(recusado, comum('entrar')));
  assert.match(r2.embed.description, /recusada/);
});

test('/sair tira de qualquer uma das listas, e avisa quem não estava', async () => {
  const s = sala();
  await responderInteracao(s, comum('entrar'));
  const saiu = await cartaoDe(await responderInteracao(s, comum('sair')));
  assert.match(saiu.embed.title, /Fora da roleta/);
  assert.equal(s.round.pending.length, 0);
  const denovo = await cartaoDe(await responderInteracao(s, comum('sair')));
  assert.match(denovo.embed.description, /não estava/);
});

// ---------------------------------------------------------------- sorteios

test('/sorteio tira nomes sem repetir ninguém', async () => {
  const i = comum('sorteio', [{ name: 'entre', value: 'ana, bia, caio, duda' }, { name: 'quantos', value: 3 }]);
  const { embed } = await cartaoDe(await responderInteracao({}, i));
  const escolhidos = ['ana', 'bia', 'caio', 'duda'].filter(n => embed.description.includes(n));
  assert.equal(escolhidos.length, 3);
  for (const n of escolhidos) assert.equal(embed.description.split(n).length - 1, 1);
});

test('/sorteio com um nome só explica em vez de sortear', async () => {
  const { embed } = await cartaoDe(await responderInteracao({}, comum('sorteio', [{ name: 'entre', value: 'ana' }])));
  assert.match(embed.description, /pelo menos dois nomes/);
});

test('/numero fica dentro da faixa pedida', async () => {
  for (const ate of [1, 6, 100]) {
    const { embed } = await cartaoDe(await responderInteracao({}, comum('numero', [{ name: 'ate', value: ate }])));
    const valor = Number(embed.description.match(/\*\*(\d+)\*\*/)[1]);
    assert.ok(valor >= 1 && valor <= ate, `${valor} fora de 1..${ate}`);
  }
});

// -------------------------------------------------------- comandos da live

test('os comandos da live são recusados fora do servidor configurado', async () => {
  const deOutroServidor = { ...daLive('abrir', [{ name: 'titulo', value: 'X' }]), guild_id: 'outro' };
  const { embed } = await cartaoDe(await responderInteracao(sala(), deOutroServidor));
  assert.match(embed.description, /administração do servidor da live/);
});

test('os comandos da live são recusados para quem não é administração', async () => {
  for (const nome of ['abrir', 'fechar', 'cancelar', 'pendentes', 'anunciar', 'canal', 'obs', 'cargo']) {
    const { embed } = await cartaoDe(await responderInteracao(sala(), comum(nome)));
    assert.match(embed.description, /administração do servidor da live/, nome);
  }
});

test('/abrir cria a rodada com título e tempo', async () => {
  const s = sala({ round: null });
  const { embed } = await cartaoDe(await responderInteracao(s, daLive('abrir', [
    { name: 'titulo', value: 'Sorteio das 21h' }, { name: 'minutos', value: 15 },
  ])));
  assert.match(embed.title, /Rodada aberta/);
  assert.equal(s.round.title, 'Sorteio das 21h');
  assert.equal(s.round.phase, 'open');
  assert.ok(s.round.endAt > Date.now() + 14 * 60000);
});

test('/abrir não atropela uma rodada que está em andamento', async () => {
  const s = sala();
  const idAntes = s.round.id;
  const { embed } = await cartaoDe(await responderInteracao(s, daLive('abrir', [{ name: 'titulo', value: 'Outra' }])));
  assert.match(embed.description, /j[áa] tem uma rodada em andamento/i);
  assert.equal(s.round.id, idAntes);
});

test('/fechar e /cancelar mexem na rodada certa', async () => {
  const s = sala();
  await responderInteracao(s, daLive('fechar'));
  assert.equal(s.round.phase, 'closed');
  const denovo = await cartaoDe(await responderInteracao(s, daLive('fechar')));
  assert.match(denovo.embed.description, /já não estão abertas/);

  await responderInteracao(s, daLive('cancelar'));
  assert.equal(s.round.phase, 'cancelled');
  assert.deepEqual(s.round.people, []);
});

test('/pendentes marca quem está sem e-mail, e não mostra o e-mail', async () => {
  const s = sala({
    history: [
      { person: { name: 'Bia' }, prize: 'VIP', cancelled: false, delivered: false, contactEmail: '' },
      { person: { name: 'Kauê' }, prize: 'Gift', cancelled: false, delivered: false, contactEmail: 'k@x.com' },
      { person: { name: 'Pronto' }, prize: 'Z', cancelled: false, delivered: true },
    ],
  });
  const { embed } = await cartaoDe(await responderInteracao(s, daLive('pendentes')));
  assert.match(embed.title, /2 entregas pendentes/);
  assert.match(embed.description, /\*\*sem e-mail\*\*/);
  assert.equal(embed.description.includes('Pronto'), false);
  assert.equal(tudo(embed).includes('k@x.com'), false);
});

test('/agendar guarda a data e /proximo passa a mostrar ela', async () => {
  const s = sala({ round: null });
  const { embed } = await cartaoDe(await responderInteracao(s, daLive('agendar', [
    { name: 'titulo', value: 'Sorteio das 18h' }, { name: 'quando', value: '25/12/2035 18:00' },
  ])));
  assert.match(embed.title, /Sorteio marcado/);
  assert.equal(s.agendado.titulo, 'Sorteio das 18h');
  const prox = await cartaoDe(await responderInteracao(s, comum('proximo')));
  assert.match(prox.embed.title, /Sorteio das 18h/);
});

test('/agendar recusa data que não dá para entender ou que já passou', async () => {
  const s = sala({ round: null });
  const ruim = await cartaoDe(await responderInteracao(s, daLive('agendar', [
    { name: 'titulo', value: 'X' }, { name: 'quando', value: 'amanhã de tarde' },
  ])));
  assert.match(ruim.embed.description, /Não entendi a data/);
  const passado = await cartaoDe(await responderInteracao(s, daLive('agendar', [
    { name: 'titulo', value: 'X' }, { name: 'quando', value: '01/01/2020 10:00' },
  ])));
  assert.match(passado.embed.description, /já passou/);
});

test('/canal guarda o canal onde o comando foi dado', async () => {
  const s = sala();
  await responderInteracao(s, daLive('canal'));
  assert.equal(s.discord.canalAvisos, 'c1');
  await responderInteracao(s, daLive('canal', [{ name: 'onde', value: 'c99' }]));
  assert.equal(s.discord.canalAvisos, 'c99');
});

test('/anunciar sai público e não marca o servidor', async () => {
  const { corpo, embed } = await cartaoDe(await responderInteracao(sala(), daLive('anunciar', [
    { name: 'texto', value: '@everyone olha isso' }, { name: 'titulo', value: 'Atenção' },
  ])));
  assert.equal(corpo.data.flags, 0);
  assert.deepEqual(corpo.data.allowed_mentions, { parse: [] });
  assert.match(embed.title, /Atenção/);
});

test('/cargo dar garante o cargo e entrega', async () => {
  const passos = [];
  const buscar = async (url, init) => {
    passos.push(init.method + ' ' + url.split('/v10')[1]);
    if (init.method === 'GET') return { ok: true, status: 200, json: async () => ([]) };
    if (init.method === 'POST') return { ok: true, status: 200, json: async () => ({ id: '77' }) };
    return { ok: true, status: 204 };
  };
  const i = daLive('cargo', [{ name: 'dar', options: [
    { name: 'pessoa', value: 'u9' }, { name: 'nome', value: 'Campeão' },
  ] }]);
  const { embed } = await cartaoDe(await responderInteracao(sala(), i, { fetch: buscar }));
  assert.deepEqual(passos, [
    'GET /guilds/g-da-live/roles', 'POST /guilds/g-da-live/roles',
    'PUT /guilds/g-da-live/members/u9/roles/77',
  ]);
  assert.match(embed.description, /<@u9>/);
});

test('/cargo explica o erro mais comum quando o Discord recusa', async () => {
  const buscar = async (url, init) => (init.method === 'GET'
    ? { ok: true, status: 200, json: async () => ([{ id: '5', name: 'VIP' }]) }
    : { ok: false, status: 403, json: async () => ({ message: 'Missing Permissions' }) });
  const i = daLive('cargo', [{ name: 'dar', options: [
    { name: 'pessoa', value: 'u9' }, { name: 'nome', value: 'VIP' },
  ] }]);
  const { embed } = await cartaoDe(await responderInteracao(sala(), i, { fetch: buscar }));
  assert.match(embed.description, /Missing Permissions/);
  assert.match(embed.description, /abaixo/);
});

// ------------------------------------------------------------------- datas

test('lerQuando entende data com hora e só hora', () => {
  // 18:00 em Brasília é 21:00 UTC.
  const comData = lerQuando('25/12/2030 18:00');
  assert.equal(new Date(comData).toISOString(), '2030-12-25T21:00:00.000Z');
  assert.equal(lerQuando('25-12-2030 18:00'), comData);
  // Só a hora e ela ainda vem hoje: é hoje mesmo.
  const manha = Date.UTC(2030, 5, 10, 12, 0); // 09:00 em Brasília
  assert.equal(new Date(lerQuando('18:00', manha)).toISOString(), '2030-06-10T21:00:00.000Z');
  // Só a hora e ela já passou: é amanhã.
  const noite = Date.UTC(2030, 5, 10, 23, 0); // 20:00 em Brasília
  assert.equal(new Date(lerQuando('18:00', noite)).toISOString(), '2030-06-11T21:00:00.000Z');
});

test('lerQuando recusa o que não é data', () => {
  for (const ruim of ['', 'amanhã', '99/99 10:00', '12/06 99:99', 'ontem 10:00', '12/06']) {
    assert.equal(lerQuando(ruim), null, ruim);
  }
});

test('o ping do Discord é respondido com pong', async () => {
  const r = await responderInteracao({}, { type: TIPO.PING });
  assert.deepEqual(await r.json(), { type: RESPOSTA.PONG });
});

test('comando desconhecido não derruba o bot', async () => {
  const { embed } = await cartaoDe(await responderInteracao({}, comum('inventado')));
  assert.match(embed.description, /Não conheço/);
});

test('a lista de comandos está bem formada para o Discord', () => {
  const lista = listaDeComandos();
  assert.ok(lista.length >= 25);
  const nomes = new Set();
  for (const c of lista) {
    assert.match(c.name, /^[a-z-]{1,32}$/, c.name);
    assert.ok(c.description.length > 0 && c.description.length <= 100, c.name);
    assert.equal(nomes.has(c.name), false, 'repetido: ' + c.name);
    nomes.add(c.name);
    for (const o of c.options || []) {
      assert.match(o.name, /^[a-z-]{1,32}$/, c.name + '.' + o.name);
      assert.ok(o.description.length <= 100, c.name + '.' + o.name);
    }
  }
});

test('data que não existe é recusada em vez de virar outro dia', () => {
  // Date.UTC transborda calado: 31/02 virava 3 de março, e o sorteio ia para
  // outra data sem ninguém ver.
  const agora = Date.UTC(2026, 11, 14, 15, 0);
  for (const entrada of ['31/02 10:00', '30/02 10:00', '31/04 10:00', '31/06 10:00', '32/01 10:00']) {
    assert.equal(lerQuando(entrada, agora), null, entrada + ' devia ser recusada');
  }
  // E as que existem continuam passando.
  assert.ok(lerQuando('28/02 10:00', agora));
  assert.ok(lerQuando('31/01 10:00', agora));
  assert.ok(lerQuando('29/02 10:00', Date.UTC(2027, 11, 1)), '2028 é bissexto');
});

test('dia e mês sem ano que já passaram vão para o ano que vem', () => {
  // Em dezembro, "01/01 10:00" é o Ano-Novo que vem. Antes nascia vencido.
  const agora = Date.UTC(2026, 11, 14, 15, 0);
  const anoNovo = lerQuando('01/01 10:00', agora);
  assert.ok(anoNovo > agora, 'não pode agendar para trás');
  assert.equal(new Date(anoNovo).getUTCFullYear(), 2027);

  // Data ainda por vir neste ano fica neste ano.
  const natal = lerQuando('25/12 20:00', agora);
  assert.equal(new Date(natal).getUTCFullYear(), 2026);

  // Ano escrito à mão manda, mesmo no passado: quem escreveu sabe o que quis.
  const comAno = lerQuando('01/01/2026 10:00', agora);
  assert.equal(new Date(comAno).getUTCFullYear(), 2026);
});

test('só a hora continua indo para amanhã quando já passou', () => {
  const agora = Date.UTC(2026, 11, 14, 15, 0);  // 12:00 em Brasília
  const maisTarde = lerQuando('18:00', agora);
  const jaPassou = lerQuando('09:00', agora);
  assert.ok(maisTarde > agora && maisTarde - agora < 86400000, 'hoje mais tarde');
  assert.ok(jaPassou > agora && jaPassou - agora < 86400000, 'amanhã de manhã');
});
