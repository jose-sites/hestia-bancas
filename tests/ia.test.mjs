import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_CHAVES, estadoDasChaves, fimDaChave, iaVazia, perguntarIA, salvarChaves, salvarProvedores,
} from '../backend/ia.js';

const AGORA = 1_700_000_000_000;

function baseState(chaves = ['k-um', 'k-dois', 'k-tres']) {
  return { iaChaves: chaves, ia: iaVazia(), iaConfig: { endpoint: 'https://exemplo/v1', modelo: 'teste' } };
}

// Um fetch de mentira: recebe uma função que decide a resposta por chave, e
// anota quais chaves foram tentadas e em que ordem.
function fingeFetch(responder) {
  const tentadas = [];
  const fn = async (url, init) => {
    const chave = String(init.headers.authorization).replace('Bearer ', '');
    tentadas.push(chave);
    return responder(chave, JSON.parse(init.body));
  };
  fn.tentadas = tentadas;
  return fn;
}

const respostaOk = (texto) => ({
  ok: true, status: 200,
  json: async () => ({ choices: [{ message: { content: texto } }] }),
  headers: new Map(),
});
const respostaErro = (status, cabecalhos = {}) => ({
  ok: false, status,
  json: async () => ({}),
  headers: { get: (nome) => cabecalhos[nome] ?? null },
});

test('a chave nunca aparece inteira, só os quatro últimos', () => {
  assert.equal(fimDaChave('xai-abcdefgh1234'), '••••1234');
  assert.equal(fimDaChave('abc'), '••••');
  assert.equal(fimDaChave(''), '••••');
  // O estado para o painel não pode carregar a chave em campo nenhum.
  const estado = estadoDasChaves({ ia: iaVazia(), iaChaves: ['xai-segredo-total-9999'] }, AGORA);
  assert.equal(JSON.stringify(estado).includes('segredo'), false);
  assert.equal(estado[0].fim, '••••9999');
});

test('a primeira chave responde e a vez passa para a seguinte', async () => {
  const state = baseState();
  const buscar = fingeFetch(() => respostaOk('  narração pronta  '));
  const r1 = await perguntarIA(state, { mensagens: [{ role: 'user', content: 'oi' }] },
    { agora: AGORA, fetch: buscar });
  assert.deepEqual(r1, { texto: 'narração pronta', chave: 0 });
  assert.equal(state.ia.proxima, 1);
  // A próxima pergunta começa pela segunda chave: a carga se espalha em vez
  // de martelar a primeira até ela cair.
  const r2 = await perguntarIA(state, { mensagens: [] }, { agora: AGORA, fetch: buscar });
  assert.equal(r2.chave, 1);
  assert.deepEqual(buscar.tentadas, ['k-um', 'k-dois']);
});

test('chave que estoura o limite sai de cena e a próxima assume na hora', async () => {
  const state = baseState();
  const buscar = fingeFetch((chave) => chave === 'k-um' ? respostaErro(429) : respostaOk('seguiu'));
  const r = await perguntarIA(state, { mensagens: [] }, { agora: AGORA, fetch: buscar });
  assert.equal(r.texto, 'seguiu');
  assert.equal(r.chave, 1);
  assert.deepEqual(buscar.tentadas, ['k-um', 'k-dois']);
  // A que estourou fica de castigo e nem é tentada na pergunta seguinte.
  assert.ok(state.ia.castigo[0] > AGORA);
  const estado = estadoDasChaves(state, AGORA);
  assert.equal(estado[0].livre, false);
  assert.equal(estado[0].motivo, 'limite');
  assert.equal(estado[1].livre, true);
});

test('o Retry-After manda no tamanho do castigo', async () => {
  const state = baseState();
  const buscar = fingeFetch((chave) =>
    chave === 'k-um' ? respostaErro(429, { 'retry-after': '30' }) : respostaOk('ok'));
  await perguntarIA(state, { mensagens: [] }, { agora: AGORA, fetch: buscar });
  assert.equal(state.ia.castigo[0], AGORA + 30000);
});

test('espera longa é tratada como cota do dia, não do minuto', async () => {
  const state = baseState();
  const buscar = fingeFetch((chave) =>
    chave === 'k-um' ? respostaErro(429, { 'retry-after': '1800' }) : respostaOk('ok'));
  await perguntarIA(state, { mensagens: [] }, { agora: AGORA, fetch: buscar });
  assert.equal(state.ia.erros[0], 'limiteDia');
  assert.equal(state.ia.castigo[0], AGORA + 1800000);
});

test('chave errada fica fora do dia inteiro, em vez de ser tentada sem parar', async () => {
  const state = baseState();
  const buscar = fingeFetch((chave) => chave === 'k-um' ? respostaErro(401) : respostaOk('ok'));
  await perguntarIA(state, { mensagens: [] }, { agora: AGORA, fetch: buscar });
  assert.equal(state.ia.erros[0], 'invalida');
  assert.ok(state.ia.castigo[0] - AGORA >= 86400000);
});

test('rede caindo em todas devolve nulo, e o site segue sem a IA', async () => {
  const state = baseState();
  const buscar = fingeFetch(() => { throw new Error('rede caiu'); });
  const r = await perguntarIA(state, { mensagens: [] }, { agora: AGORA, fetch: buscar });
  assert.equal(r, null);
  assert.equal(state.ia.ultimoErro, 'nenhuma chave respondeu');
  assert.deepEqual(buscar.tentadas, ['k-um', 'k-dois', 'k-tres']);
  // Com todas de castigo, a próxima pergunta nem chega a tentar a rede.
  buscar.tentadas.length = 0;
  assert.equal(await perguntarIA(state, { mensagens: [] }, { agora: AGORA + 1, fetch: buscar }), null);
  assert.deepEqual(buscar.tentadas, []);
  assert.equal(state.ia.ultimoErro, 'todas as chaves de castigo');
});

test('passado o castigo, a chave volta a ser usada sozinha', async () => {
  const state = baseState(['k-um', 'k-dois']);
  const buscar = fingeFetch((chave) => chave === 'k-um' ? respostaErro(429) : respostaOk('ok'));
  await perguntarIA(state, { mensagens: [] }, { agora: AGORA, fetch: buscar });
  const volta = state.ia.castigo[0] + 1;
  const bom = fingeFetch(() => respostaOk('voltou'));
  const r = await perguntarIA(state, { mensagens: [] }, { agora: volta, fetch: bom });
  assert.equal(r.texto, 'voltou');
  assert.deepEqual(bom.tentadas, ['k-um']);
});

test('resposta vazia ou sem texto conta como falha e vai para a próxima', async () => {
  const state = baseState();
  const buscar = fingeFetch((chave) => chave === 'k-um'
    ? { ok: true, status: 200, json: async () => ({ choices: [] }), headers: new Map() }
    : respostaOk('deu certo'));
  const r = await perguntarIA(state, { mensagens: [] }, { agora: AGORA, fetch: buscar });
  assert.equal(r.texto, 'deu certo');
  assert.equal(state.ia.erros[0], 'falha');
});

test('sem chave cadastrada não tenta rede nenhuma', async () => {
  const state = baseState([]);
  const buscar = fingeFetch(() => respostaOk('nunca'));
  assert.equal(await perguntarIA(state, { mensagens: [] }, { agora: AGORA, fetch: buscar }), null);
  assert.deepEqual(buscar.tentadas, []);
  assert.equal(state.ia.ultimoErro, 'sem chave cadastrada');
});

test('o sistema e as mensagens vão no corpo, na ordem certa', async () => {
  // Posição marcada como "outro": aí valem o endereço e o modelo gerais.
  const state = baseState(['k-um']);
  state.iaProvedores = ['outro'];
  let corpo;
  const buscar = fingeFetch((_, enviado) => { corpo = enviado; return respostaOk('ok'); });
  await perguntarIA(state, {
    sistema: 'Você narra corridas.',
    mensagens: [{ role: 'user', content: 'volta 2' }],
    maxTokens: 120, temperatura: 0.2,
  }, { agora: AGORA, fetch: buscar });
  assert.equal(corpo.model, 'teste');
  assert.equal(corpo.max_tokens, 120);
  assert.equal(corpo.temperature, 0.2);
  assert.deepEqual(corpo.messages, [
    { role: 'system', content: 'Você narra corridas.' },
    { role: 'user', content: 'volta 2' },
  ]);
});

test('salvar chaves aceita cinco, apaga as vazias e guarda só o que veio', () => {
  const state = { iaChaves: [], ia: iaVazia() };
  const estado = salvarChaves(state, ['a1', 'b2', '', 'd4', 'e5', 'f6-sobra']);
  assert.equal(state.iaChaves.length, MAX_CHAVES);
  assert.deepEqual(state.iaChaves, ['a1', 'b2', '', 'd4', 'e5']);
  assert.equal(estado.length, MAX_CHAVES);
});

test('campo deixado com a máscara mantém a chave que já estava lá', () => {
  const state = { iaChaves: ['antiga-1111', 'antiga-2222'], ia: iaVazia() };
  salvarChaves(state, ['••••1111', 'nova-3333']);
  // Quem abre o painel vê a máscara; salvar sem reescrever não pode apagar.
  assert.equal(state.iaChaves[0], 'antiga-1111');
  assert.equal(state.iaChaves[1], 'nova-3333');
});

test('trocar uma chave limpa o castigo dela, mas não o das outras', () => {
  const state = { iaChaves: ['a', 'b'], ia: iaVazia() };
  state.ia.castigo = { 0: AGORA + 50000, 1: AGORA + 50000 };
  state.ia.erros = { 0: 'limite', 1: 'invalida' };
  salvarChaves(state, ['a', 'nova']);
  assert.equal(state.ia.castigo[0], AGORA + 50000);
  assert.equal(state.ia.castigo[1], undefined);
});

test('chave com espaço ou gigante é recusada antes de ser guardada', () => {
  const state = { iaChaves: [], ia: iaVazia() };
  assert.throws(() => salvarChaves(state, ['com espaço']), /Chave 1/);
  assert.throws(() => salvarChaves(state, ['ok', 'x'.repeat(401)]), /Chave 2/);
});

test('o padrão é a Groq, com Q, e não a Grok da xAI', async () => {
  // Nomes quase iguais, empresas diferentes. Este teste existe para o padrão
  // não escorregar de volta para o endereço errado numa edição distraída.
  const state = { iaChaves: ['k'], ia: iaVazia() };
  let endereco;
  const buscar = async (url) => {
    endereco = url;
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'ok' } }] }), headers: new Map() };
  };
  await perguntarIA(state, { mensagens: [] }, { agora: AGORA, fetch: buscar });
  assert.equal(endereco, 'https://api.groq.com/openai/v1/chat/completions');
  assert.equal(endereco.includes('x.ai'), false);
});

test('cada posição pode ter provedor próprio, com cota separada', async () => {
  const state = { iaChaves: ['k-groq', 'k-gemini'], ia: iaVazia() };
  salvarProvedores(state, ['groq', 'gemini']);
  const enderecos = [];
  const buscar = async (url, init) => {
    enderecos.push(url);
    // O primeiro provedor está no teto; o segundo responde.
    if (url.includes('groq')) return { ok: false, status: 429, json: async () => ({}), headers: { get: () => null } };
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'veio do segundo' } }] }), headers: new Map() };
  };
  const r = await perguntarIA(state, { mensagens: [] }, { agora: AGORA, fetch: buscar });
  assert.equal(r.texto, 'veio do segundo');
  assert.equal(r.chave, 1);
  assert.ok(enderecos[0].includes('api.groq.com'));
  assert.ok(enderecos[1].includes('generativelanguage.googleapis.com'));
});

test('o modelo certo vai junto com o provedor de cada posição', async () => {
  const state = { iaChaves: ['', 'k'], ia: iaVazia() };
  salvarProvedores(state, ['groq', 'gemini']);
  let corpo;
  const buscar = async (url, init) => {
    corpo = JSON.parse(init.body);
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'ok' } }] }), headers: new Map() };
  };
  state.ia.proxima = 1;
  await perguntarIA(state, { mensagens: [] }, { agora: AGORA, fetch: buscar });
  assert.ok(corpo.model.startsWith('gemini'));
});

test('provedor desconhecido é recusado antes de ser guardado', () => {
  const state = { iaChaves: [], ia: iaVazia() };
  assert.throws(() => salvarProvedores(state, ['groq', 'inventado']), /Posição 2/);
});

test('o estado do painel mostra o provedor e nunca a chave', () => {
  const state = { iaChaves: ['segredo-aaaa', 'segredo-bbbb'], ia: iaVazia() };
  salvarProvedores(state, ['gemini', 'groq']);
  const estado = estadoDasChaves(state, AGORA);
  assert.equal(estado[0].provedorNome, 'Google Gemini');
  assert.equal(estado[0].fim, '••••aaaa');
  assert.equal(estado[3].vazia, true);
  assert.equal(JSON.stringify(estado).includes('segredo'), false);
});

test('posição vazia no meio não desloca o provedor das outras', async () => {
  // Compactar a lista faria a chave da posição 3 ser usada com o endereço da
  // posição 1. A posição é o que liga a chave ao provedor dela.
  const state = { iaChaves: ['', '', 'k-gemini'], ia: iaVazia() };
  salvarProvedores(state, ['groq', 'groq', 'gemini']);
  let endereco;
  const buscar = async (url) => {
    endereco = url;
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'ok' } }] }), headers: new Map() };
  };
  const r = await perguntarIA(state, { mensagens: [] }, { agora: AGORA, fetch: buscar });
  assert.equal(r.chave, 2);
  assert.ok(endereco.includes('generativelanguage.googleapis.com'));
});

test('prazo estourado para o pedido inteiro, não queima as outras chaves', async () => {
  // A narração corta em 6 s. Sem esta saída, a primeira chave falha de
  // verdade e as outras quatro estouram na hora, porque o sinal já está
  // cortado — e as cinco ficavam de castigo sem nunca terem sido ouvidas.
  const state = { iaChaves: ['k1', 'k2', 'k3', 'k4', 'k5'] };
  const ctrl = new AbortController();
  let tentativas = 0;
  const buscar = async (url, init) => {
    tentativas++;
    if (init.signal?.aborted) { const e = new Error('abortada'); e.name = 'AbortError'; throw e; }
    ctrl.abort();
    const e = new Error('abortada'); e.name = 'AbortError'; throw e;
  };
  const r = await perguntarIA(state, { mensagens: [{ role: 'user', content: 'oi' }] },
    { fetch: buscar, signal: ctrl.signal });

  assert.equal(r, null);
  assert.equal(tentativas, 1, 'não adianta tentar as outras com o sinal já cortado');
  assert.equal(Object.keys(state.ia.castigo).length, 0, 'nenhuma chave merece castigo por um prazo do pedido');
  assert.match(state.ia.ultimoErro, /tempo esgotado/);
});

test('rede caindo de verdade continua revezando as chaves', async () => {
  // O contrário do teste acima: sem sinal cortado, falha é da chave mesmo.
  const state = { iaChaves: ['k1', 'k2', 'k3'] };
  let tentativas = 0;
  const r = await perguntarIA(state, { mensagens: [] },
    { fetch: async () => { tentativas++; throw new Error('rede caiu'); } });
  assert.equal(r, null);
  assert.equal(tentativas, 3, 'tem que tentar todas antes de desistir');
  assert.equal(Object.keys(state.ia.castigo).length, 3);
});

test('corte no meio da leitura do corpo também não castiga', async () => {
  const state = { iaChaves: ['k1', 'k2'] };
  const ctrl = new AbortController();
  const buscar = async () => ({
    ok: true, status: 200,
    json: async () => { ctrl.abort(); const e = new Error('abortada'); e.name = 'AbortError'; throw e; },
  });
  const r = await perguntarIA(state, { mensagens: [] }, { fetch: buscar, signal: ctrl.signal });
  assert.equal(r, null);
  assert.equal(Object.keys(state.ia.castigo).length, 0);
});
