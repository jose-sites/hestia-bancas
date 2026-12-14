import assert from 'node:assert/strict';
import test from 'node:test';
import { responderInteracao } from '../backend/bot.js';
import { TIPO, RESPOSTA } from '../backend/discord.js';
import { MAX_GUARDADOS, abrirTicket, decidirTicket, lerBotao, lerFormulario } from '../backend/tickets.js';

const GUILDA = 'g1';

function sala(extra = {}) {
  return {
    siteUrl: 'https://hestiafps.fun/',
    discord: { guildId: GUILDA, token: 'tok' },
    tickets: { canalAnalise: 'canal-analise', canalAprovados: 'canal-aprovados', lista: [], proximo: 1 },
    round: null, prizes: [], history: [],
    ...extra,
  };
}

const PESSOA = { id: 'u1', username: 'zeca', global_name: 'Zeca' };
const HESTIA = { id: 'u0', username: 'hestia' };

const comando = (nome, opcoes = [], user = PESSOA, perms = '0') => ({
  type: TIPO.COMANDO, guild_id: GUILDA, channel_id: 'c1',
  data: { name: nome, options: opcoes },
  member: { user, permissions: perms },
});

const envioDoFormulario = (tipo, assunto, texto, user = PESSOA) => ({
  type: TIPO.MODAL, guild_id: GUILDA, channel_id: 'c1',
  data: {
    custom_id: 'tk:novo:' + tipo,
    components: [
      { type: 1, components: [{ type: 4, custom_id: 'assunto', value: assunto }] },
      { type: 1, components: [{ type: 4, custom_id: 'texto', value: texto }] },
    ],
  },
  member: { user, permissions: '0' },
});

const toqueNoBotao = (id, acao, perms = '8') => ({
  type: TIPO.BOTAO, guild_id: GUILDA, channel_id: 'canal-analise',
  data: { custom_id: `tk:${acao}:${id}`, component_type: 2 },
  member: { user: HESTIA, permissions: perms },
});

// Rede de mentira que anota cada mensagem enviada e para onde foi.
function rede({ falhar = false } = {}) {
  const enviados = [];
  const fn = async (url, init) => {
    const corpo = init.body ? JSON.parse(init.body) : {};
    enviados.push({ url, corpo });
    if (falhar) return { ok: false, status: 403, json: async () => ({ message: 'Missing Access' }) };
    if (url.endsWith('/users/@me/channels')) {
      return { ok: true, status: 200, json: async () => ({ id: 'dm-1' }) };
    }
    return { ok: true, status: 200, json: async () => ({ id: 'msg-1' }) };
  };
  fn.enviados = enviados;
  fn.paraCanal = (canal) => enviados.filter(e => e.url.includes(`/channels/${canal}/messages`));
  return fn;
}

const corpoDe = (r) => r.json();

test('/feedback abre o formulário com os dois campos', async () => {
  const r = await responderInteracao(sala(), comando('feedback'));
  const corpo = await corpoDe(r);
  assert.equal(corpo.type, RESPOSTA.MODAL);
  assert.equal(corpo.data.custom_id, 'tk:novo:feedback');
  const campos = corpo.data.components.flatMap(l => l.components).map(c => c.custom_id);
  assert.deepEqual(campos, ['assunto', 'texto']);
  // O Discord corta o título do formulário em 45; passar disso é recusa.
  assert.ok(corpo.data.title.length <= 45);
});

test('/feedback respeita o tipo escolhido', async () => {
  const r = await responderInteracao(sala(), comando('feedback', [{ name: 'tipo', value: 'bug' }]));
  const corpo = await corpoDe(r);
  assert.equal(corpo.data.custom_id, 'tk:novo:bug');
  assert.match(corpo.data.title, /Problema no site/);
});

test('/feedback avisa quando os tickets ainda não foram ligados', async () => {
  const semCanal = sala({ tickets: { canalAnalise: '', canalAprovados: '', lista: [], proximo: 1 } });
  const corpo = await corpoDe(await responderInteracao(semCanal, comando('feedback')));
  assert.equal(corpo.type, RESPOSTA.MENSAGEM);
  assert.match(corpo.data.embeds[0].description, /ainda não ligou/);
});

test('enviar o formulário manda o ticket para o canal de análise, com botões', async () => {
  const s = sala();
  const buscar = rede();
  const corpo = await corpoDe(await responderInteracao(s,
    envioDoFormulario('feedback', 'A roleta trava no celular', 'Quando abro pelo Safari a roda não gira.'),
    { fetch: buscar }));

  assert.match(corpo.data.embeds[0].title, /Ticket aberto/);
  const naAnalise = buscar.paraCanal('canal-analise');
  assert.equal(naAnalise.length, 1);
  const enviado = naAnalise[0].corpo;
  assert.equal(enviado.embeds[0].title, 'A roleta trava no celular');
  assert.match(enviado.embeds[0].author.name, /Feedback #1/);
  assert.match(enviado.embeds[0].fields.find(f => f.name === 'De').value, /<@u1>/);
  // Os dois botões, com o id do ticket dentro.
  const ids = enviado.components[0].components.map(b => b.custom_id);
  assert.equal(ids.length, 2);
  assert.ok(ids[0].startsWith('tk:aprovar:'));
  assert.ok(ids[1].startsWith('tk:recusar:'));
  assert.equal(s.tickets.lista.length, 1);
  assert.equal(s.tickets.lista[0].estado, 'aberto');
});

test('a mesma pessoa não abre dois tickets do mesmo tipo', async () => {
  const s = sala();
  const buscar = rede();
  await responderInteracao(s, envioDoFormulario('feedback', 'Primeiro', 'texto do primeiro'), { fetch: buscar });
  const segundo = await corpoDe(await responderInteracao(s,
    envioDoFormulario('feedback', 'Segundo', 'texto do segundo'), { fetch: buscar }));
  assert.match(segundo.data.embeds[0].description, /já tem um Feedback em análise \(#1\)/);
  assert.equal(s.tickets.lista.length, 1);
  // Mas de outro tipo pode.
  await responderInteracao(s, envioDoFormulario('bug', 'Outro assunto', 'texto do bug'), { fetch: buscar });
  assert.equal(s.tickets.lista.length, 2);
});

test('se o canal de análise recusar, o ticket não fica pendurado', async () => {
  const s = sala();
  const corpo = await corpoDe(await responderInteracao(s,
    envioDoFormulario('feedback', 'Assunto', 'texto bem detalhado'), { fetch: rede({ falhar: true }) }));
  assert.match(corpo.data.embeds[0].description, /Missing Access/);
  // Sem isto a pessoa ficaria travada: o ticket existiria sem ninguém ver.
  assert.equal(s.tickets.lista.length, 0);
});

test('aprovar manda para o canal de aprovados, avisa na DM e tira os botões', async () => {
  const s = sala();
  const buscar = rede();
  await responderInteracao(s, envioDoFormulario('suporte', 'Não recebi meu prêmio', 'Ganhei ontem e não chegou.'), { fetch: buscar });
  const id = s.tickets.lista[0].id;
  buscar.enviados.length = 0;

  const corpo = await corpoDe(await responderInteracao(s, toqueNoBotao(id, 'aprovar'), { fetch: buscar }));
  assert.equal(corpo.type, RESPOSTA.ATUALIZAR, 'troca a mensagem que tinha o botão');
  assert.deepEqual(corpo.data.components, [], 'os botões somem depois de decidido');
  assert.match(corpo.data.embeds[0].fields.find(f => f.name === 'Situação').value, /aprovado/);

  assert.equal(buscar.paraCanal('canal-aprovados').length, 1);
  // DM: primeiro abre o canal com a pessoa, depois escreve.
  assert.ok(buscar.enviados.some(e => e.url.endsWith('/users/@me/channels')));
  assert.ok(buscar.paraCanal('dm-1')[0].corpo.embeds[0].title.includes('aprovado'));
  assert.equal(s.tickets.lista[0].estado, 'aprovado');
});

test('recusar não vai para o canal de aprovados, mas avisa a pessoa', async () => {
  const s = sala();
  const buscar = rede();
  await responderInteracao(s, envioDoFormulario('feedback', 'Assunto', 'texto detalhado'), { fetch: buscar });
  const id = s.tickets.lista[0].id;
  buscar.enviados.length = 0;

  await responderInteracao(s, toqueNoBotao(id, 'recusar'), { fetch: buscar });
  assert.equal(buscar.paraCanal('canal-aprovados').length, 0);
  assert.ok(buscar.paraCanal('dm-1')[0].corpo.embeds[0].title.includes('fechado'));
  assert.equal(s.tickets.lista[0].estado, 'recusado');
});

test('quem não é da administração não decide ticket', async () => {
  const s = sala();
  const buscar = rede();
  await responderInteracao(s, envioDoFormulario('feedback', 'Assunto', 'texto detalhado'), { fetch: buscar });
  const id = s.tickets.lista[0].id;
  const corpo = await corpoDe(await responderInteracao(s, toqueNoBotao(id, 'aprovar', '1024'), { fetch: buscar }));
  assert.match(corpo.data.embeds[0].description, /administração/);
  assert.equal(s.tickets.lista[0].estado, 'aberto');
});

test('ticket já decidido não é decidido de novo', async () => {
  const s = sala();
  const buscar = rede();
  await responderInteracao(s, envioDoFormulario('feedback', 'Assunto', 'texto detalhado'), { fetch: buscar });
  const id = s.tickets.lista[0].id;
  await responderInteracao(s, toqueNoBotao(id, 'aprovar'), { fetch: buscar });
  const denovo = await corpoDe(await responderInteracao(s, toqueNoBotao(id, 'recusar'), { fetch: buscar }));
  assert.match(denovo.data.embeds[0].description, /já foi aprovado/);
});

test('botão de ticket que sumiu da lista avisa em vez de quebrar', async () => {
  const corpo = await corpoDe(await responderInteracao(sala(), toqueNoBotao('nao-existe', 'aprovar'), { fetch: rede() }));
  assert.match(corpo.data.embeds[0].description, /não existe mais/);
});

test('/meustickets mostra só os da própria pessoa, com a situação', async () => {
  const s = sala();
  const buscar = rede();
  await responderInteracao(s, envioDoFormulario('feedback', 'Meu assunto', 'texto detalhado'), { fetch: buscar });
  await responderInteracao(s, envioDoFormulario('bug', 'Bug de outro', 'texto detalhado',
    { id: 'u2', username: 'outro' }), { fetch: buscar });

  const corpo = await corpoDe(await responderInteracao(s, comando('meustickets')));
  assert.match(corpo.data.embeds[0].description, /Meu assunto/);
  assert.equal(corpo.data.embeds[0].description.includes('Bug de outro'), false);
});

test('/tickets é só da administração e grava os dois canais', async () => {
  const s = sala({ tickets: { canalAnalise: '', canalAprovados: '', lista: [], proximo: 1 } });
  const negado = await corpoDe(await responderInteracao(s,
    comando('tickets', [{ name: 'analise', value: 'c9' }])));
  assert.match(negado.data.embeds[0].description, /administração do servidor da live/);
  assert.equal(s.tickets.canalAnalise, '');

  await responderInteracao(s, comando('tickets',
    [{ name: 'analise', value: 'c9' }, { name: 'aprovados', value: 'c10' }], HESTIA, '8'));
  assert.equal(s.tickets.canalAnalise, 'c9');
  assert.equal(s.tickets.canalAprovados, 'c10');
});

test('a lista guardada não cresce sem fim', () => {
  const s = { tickets: { canalAnalise: 'c', canalAprovados: '', lista: [], proximo: 1 } };
  for (let i = 0; i < MAX_GUARDADOS + 30; i++) {
    abrirTicket(s, { tipo: 'feedback', assunto: 'a', texto: 'b', usuario: 'u' + i, nome: 'n' });
  }
  assert.equal(s.tickets.lista.length, MAX_GUARDADOS);
  // O mais novo fica na frente.
  assert.equal(s.tickets.lista[0].numero, MAX_GUARDADOS + 30);
});

test('o formulário e o botão são lidos sem truque', () => {
  const lido = lerFormulario(envioDoFormulario('parceria', 'Assunto', 'Texto'));
  assert.equal(lido.tipo, 'parceria');
  assert.deepEqual(lido.campos, { assunto: 'Assunto', texto: 'Texto' });
  // Tipo inventado cai no padrão em vez de quebrar.
  assert.equal(lerFormulario({ data: { custom_id: 'tk:novo:inventado', components: [] } }).tipo, 'feedback');

  assert.deepEqual(lerBotao({ data: { custom_id: 'tk:aprovar:abc-1' } }), { acao: 'aprovar', id: 'abc-1' });
  assert.equal(lerBotao({ data: { custom_id: 'outra:coisa:1' } }), null);
  assert.equal(lerBotao({ data: { custom_id: 'tk:apagar:1' } }), null);
});

test('decidir um ticket que não existe não derruba nada', () => {
  const s = { tickets: { lista: [], proximo: 1 } };
  assert.match(decidirTicket(s, 'x', 'aprovado', 'u').erro, /não existe mais/);
});

// --------------------------------------------- painel de botão no canal

const comandoAdmin = (nome) => ({
  type: TIPO.COMANDO, guild_id: GUILDA, channel_id: 'c-tickets',
  data: { name: nome }, member: { user: HESTIA, permissions: '8' },
});

test('/painel posta a lista de opções no canal', async () => {
  const s = sala();
  const buscar = rede();
  const corpo = await corpoDe(await responderInteracao(s, comandoAdmin('painel'), { fetch: buscar }));
  assert.match(corpo.data.embeds[0].title, /Painel posto/);

  const posto = buscar.paraCanal('c-tickets')[0].corpo;
  const lista = posto.components[0].components[0];
  assert.equal(lista.type, 3, 'é uma lista de escolha, não um botão só');
  assert.equal(lista.custom_id, 'tk:escolher');
  assert.deepEqual(lista.options.map(o => o.value), ['feedback', 'bug', 'suporte', 'parceria']);
  // Limites do Discord para lista: 25 opções, rótulo de 100, descrição de 100.
  assert.ok(lista.options.length <= 25);
  for (const o of lista.options) {
    assert.ok(o.label.length <= 100 && (o.description || '').length <= 100);
  }
});

test('escolher na lista abre o formulário daquele tipo', async () => {
  const s = sala();
  const corpo = await corpoDe(await responderInteracao(s, {
    type: TIPO.BOTAO, guild_id: GUILDA, channel_id: 'c-tickets',
    data: { custom_id: 'tk:escolher', component_type: 3, values: ['bug'] },
    member: { user: PESSOA, permissions: '0' },
  }, { fetch: rede() }));
  assert.equal(corpo.type, RESPOSTA.MODAL);
  assert.equal(corpo.data.custom_id, 'tk:novo:bug');
});

test('escolha inventada não vira formulário', async () => {
  const s = sala();
  const corpo = await corpoDe(await responderInteracao(s, {
    type: TIPO.BOTAO, guild_id: GUILDA, channel_id: 'c1',
    data: { custom_id: 'tk:escolher', component_type: 3, values: ['sei-la'] },
    member: { user: PESSOA, permissions: '0' },
  }, { fetch: rede() }));
  assert.notEqual(corpo.type, RESPOSTA.MODAL);
});

test('/painel é só da administração', async () => {
  const s = sala();
  const buscar = rede();
  const corpo = await corpoDe(await responderInteracao(s, {
    type: TIPO.COMANDO, guild_id: GUILDA, channel_id: 'c-tickets',
    data: { name: 'painel' }, member: { user: PESSOA, permissions: '0' },
  }, { fetch: buscar }));
  assert.match(corpo.data.embeds[0].description, /administração/);
  assert.equal(buscar.paraCanal('c-tickets').length, 0);
});

test('os canais são ligados pelo canal onde o comando foi mandado', async () => {
  // Sem digitar id: pegar id de canal no celular é copiar 19 dígitos na mão.
  const s = sala();
  s.bolao = { id: 'b1', titulo: 'B', lutas: [], palpites: {}, canal: '', aberto: true };
  await responderInteracao(s, comandoAdmin('aquiosbolao'), { fetch: rede() });
  assert.equal(s.bolao.canal, 'c-tickets');

  await responderInteracao(s, comandoAdmin('aquiosavisos'), { fetch: rede() });
  assert.equal(s.discord.canalAvisos, 'c-tickets');
});

test('ligar o canal do bolão sem bolão criado avisa em vez de gravar', async () => {
  const s = sala();
  s.bolao = null;
  const corpo = await corpoDe(await responderInteracao(s, comandoAdmin('aquiosbolao'), { fetch: rede() }));
  assert.match(corpo.data.embeds[0].description, /Não há bolão/);
});
