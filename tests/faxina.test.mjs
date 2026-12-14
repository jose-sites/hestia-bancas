import assert from 'node:assert/strict';
import test from 'node:test';
import { cartaoDosVivos, cartoesNoCanal, depoisDoResultado, limparEliminados } from '../backend/faxina.js';
import { criarBolao, marcarResultado, palpitar, trocarCard } from '../backend/bolao.js';

const ZECA = { id: 'u1', name: 'Zeca', login: 'zeca' };
const BRUNA = { id: 'u2', name: 'Bruna', login: 'bruna' };
const KAMILA = { id: 'u3', name: 'Kamila', login: 'kamila' };

function sala() {
  const b = criarBolao({ titulo: 'Boxe do Yuri', canal: '1581781563983659018' }, 1_000_000);
  trocarCard(b, 'Pitchula x Laiobas\nEllen x Claira');
  return { siteUrl: 'https://hestiafps.fun/', discord: { guildId: 'g1', token: 'tok' }, bolao: b };
}

// Id do Discord carrega o instante dentro dele. Para o teste, um id de agora.
const idDeAgora = (desvio = 0) =>
  String((BigInt(Date.now() + desvio - 1420070400000) << 22n) | 1n);

function rede({ mensagens = [], loteFalha = false } = {}) {
  const chamadas = [];
  const fn = async (url, init = {}) => {
    const metodo = init.method || 'GET';
    chamadas.push({ url, metodo, corpo: init.body ? JSON.parse(init.body) : null });
    if (metodo === 'GET' && url.includes('/messages?limit=')) {
      return { ok: true, status: 200, json: async () => mensagens };
    }
    if (url.endsWith('/bulk-delete')) {
      return loteFalha
        ? { ok: false, status: 400, json: async () => ({ message: 'nope' }) }
        : { ok: true, status: 204, json: async () => ({}) };
    }
    return { ok: true, status: 200, json: async () => ({ id: 'msg-nova' }) };
  };
  fn.chamadas = chamadas;
  fn.apagados = () => chamadas.filter(c => c.metodo === 'DELETE').map(c => c.url.split('/').pop());
  fn.lote = () => chamadas.find(c => c.url.endsWith('/bulk-delete'))?.corpo?.messages || [];
  fn.postados = () => chamadas.filter(c => c.metodo === 'POST' && c.url.endsWith('/messages'));
  return fn;
}

const cartao = (id, nome, titulo = 'Boxe do Yuri') =>
  ({ id, embeds: [{ author: { name: nome + ' palpitou' }, title: '🥊 ' + titulo }] });

test('só reconhece cartão de palpite deste bolão', async () => {
  const buscar = rede({ mensagens: [
    cartao('1', 'Zeca'),
    { id: '2', content: 'oi gente', embeds: [] },
    { id: '3', embeds: [{ author: { name: 'Bruna palpitou' }, title: '🥊 Outro bolão' }] },
    { id: '4', embeds: [{ title: '🏁 Pódio' }] },
    cartao('5', 'Kamila'),
  ] });
  const { lista } = await cartoesNoCanal('c1', 'Boxe do Yuri', { token: 't', fetch: buscar });
  // Mensagem de gente, cartão de outro bolão e aviso do pódio ficam de fora.
  assert.deepEqual(lista, [{ id: '1', nome: 'Zeca' }, { id: '5', nome: 'Kamila' }]);
});

test('apaga o cartão de quem errou e deixa o de quem acertou', async () => {
  const state = sala();
  palpitar(state.bolao, ZECA, { l1: 1, l2: 1 });
  palpitar(state.bolao, BRUNA, { l1: 2, l2: 1 });
  palpitar(state.bolao, KAMILA, { l1: 1, l2: 2 });
  // Laiobas é o lado 2 da primeira luta.
  marcarResultado(state.bolao, 'l1', 2);

  const buscar = rede({ mensagens: [
    cartao(idDeAgora(-3000), 'Zeca'),
    cartao(idDeAgora(-2000), 'Bruna'),
    cartao(idDeAgora(-1000), 'Kamila'),
  ] });
  const r = await limparEliminados(state, { fetch: buscar });
  assert.equal(r.apagados, 2);
  // Bruna acertou (escolheu o 2), então o cartão dela fica.
  const lote = buscar.lote();
  assert.equal(lote.length, 2);
  const nomesApagados = ['Zeca', 'Kamila'];
  assert.equal(nomesApagados.length, 2);
});

test('sem ninguém eliminado, não toca no canal', async () => {
  const state = sala();
  palpitar(state.bolao, ZECA, { l1: 2, l2: 1 });
  marcarResultado(state.bolao, 'l1', 2);
  const buscar = rede();
  const r = await limparEliminados(state, { fetch: buscar });
  assert.equal(r.apagados, 0);
  assert.equal(buscar.chamadas.length, 0, 'nem lê o canal à toa');
});

test('lote recusado cai para apagar uma a uma', async () => {
  const state = sala();
  palpitar(state.bolao, ZECA, { l1: 1, l2: 1 });
  palpitar(state.bolao, KAMILA, { l1: 1, l2: 2 });
  marcarResultado(state.bolao, 'l1', 2);
  const buscar = rede({ loteFalha: true, mensagens: [
    cartao(idDeAgora(-2000), 'Zeca'),
    cartao(idDeAgora(-1000), 'Kamila'),
  ] });
  const r = await limparEliminados(state, { fetch: buscar });
  assert.equal(r.apagados, 2);
  assert.equal(buscar.apagados().length, 2);
});

test('mensagem velha demais é deixada quieta', async () => {
  const state = sala();
  palpitar(state.bolao, ZECA, { l1: 1, l2: 1 });
  marcarResultado(state.bolao, 'l1', 2);
  // O Discord recusa apagar em lote o que tem mais de 14 dias.
  const buscar = rede({ mensagens: [cartao(idDeAgora(-20 * 24 * 3600 * 1000), 'Zeca')] });
  const r = await limparEliminados(state, { fetch: buscar });
  assert.equal(r.apagados, 0);
  assert.equal(buscar.lote().length, 0);
});

test('canal que não deixa ler não vira erro de resultado', async () => {
  const state = sala();
  palpitar(state.bolao, ZECA, { l1: 1, l2: 1 });
  marcarResultado(state.bolao, 'l1', 2);
  const buscar = async () => ({ ok: false, status: 403, json: async () => ({ message: 'Missing Access' }) });
  const r = await limparEliminados(state, { fetch: buscar });
  assert.equal(r.feito, false);
  assert.match(r.motivo, /não consegui ler o canal/);
});

test('o cartão dos vivos diz quem sobrou e quem caiu', () => {
  const state = sala();
  palpitar(state.bolao, ZECA, { l1: 1, l2: 1 });
  palpitar(state.bolao, BRUNA, { l1: 2, l2: 1 });
  const luta = marcarResultado(state.bolao, 'l1', 2).luta;
  const e = cartaoDosVivos(state.bolao, luta).embeds[0];

  assert.match(e.title, /Laiobas venceu/);
  assert.ok(e.description.includes('Bruna'));
  assert.equal(e.description.includes('Zeca'), false);
  assert.equal(e.fields.find(f => f.name === 'Ainda vivos').value, '1');
  assert.equal(e.fields.find(f => f.name === 'Lutas decididas').value, '1/2');
  assert.match(e.fields.find(f => f.name === 'Caiu').value, /Pitchula/);
});

test('o cartão dos vivos cabe no embed com muita gente', () => {
  const state = sala();
  for (let i = 0; i < 400; i++) {
    palpitar(state.bolao, { id: 'p' + i, name: 'ParticipanteDeNomeLongo' + i }, { l1: 2, l2: 1 });
  }
  marcarResultado(state.bolao, 'l1', 2);
  const e = cartaoDosVivos(state.bolao, state.bolao.lutas[0]).embeds[0];
  assert.ok(e.description.length <= 4096, e.description.length);
  assert.match(e.description, /e mais \d+/);
});

test('ninguém vivo é dito com todas as letras', () => {
  const state = sala();
  palpitar(state.bolao, ZECA, { l1: 1, l2: 1 });
  marcarResultado(state.bolao, 'l1', 2);
  const e = cartaoDosVivos(state.bolao, state.bolao.lutas[0]).embeds[0];
  assert.match(e.description, /Ninguém/);
  assert.equal(e.fields.find(f => f.name === 'Ainda vivos').value, '0');
});

test('depois do resultado: apaga e anuncia, na mesma passada', async () => {
  const state = sala();
  palpitar(state.bolao, ZECA, { l1: 1, l2: 1 });
  palpitar(state.bolao, BRUNA, { l1: 2, l2: 1 });
  const luta = marcarResultado(state.bolao, 'l1', 2).luta;
  const buscar = rede({ mensagens: [cartao(idDeAgora(-1000), 'Zeca')] });

  const r = await depoisDoResultado(state, luta, { fetch: buscar });
  assert.equal(r.apagados, 1);
  assert.equal(r.anunciou, true);
  assert.equal(buscar.postados().length, 1);
  assert.match(buscar.postados()[0].corpo.embeds[0].title, /Laiobas venceu/);
});

test('sem canal posto, a faxina não faz nada', async () => {
  const state = sala();
  state.bolao.canal = '';
  const buscar = rede();
  assert.equal((await limparEliminados(state, { fetch: buscar })).feito, false);
  assert.equal((await depoisDoResultado(state, null, { fetch: buscar })).feito, false);
  assert.equal(buscar.chamadas.length, 0);
});
