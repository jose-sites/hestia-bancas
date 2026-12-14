import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_PESSOAS, NIVEIS, contarMensagem, mensagensDe, nivelDe, perfilDe, ranking,
} from '../backend/perfil.js';

const ZECA = { id: '999', name: 'Zeca', login: 'ZeCa', avatar: 'foto.png' };

test('os três degraus que a Hestia pediu batem', () => {
  // Primeira mensagem já é nível 1, quinze é nível 2, mil é nível 10.
  assert.equal(nivelDe(1).nivel, 1);
  assert.equal(nivelDe(15).nivel, 2);
  assert.equal(nivelDe(1000).nivel, 10);
  assert.equal(nivelDe(99999).nivel, 10, 'não passa do dez');
});

test('quem nunca falou não tem nível, e sabe quanto falta', () => {
  const n = nivelDe(0);
  assert.equal(n.nivel, 0);
  assert.equal(n.falta, 1);
  assert.equal(n.progresso, 0);
  assert.match(n.titulo, /Ainda não falou/);
});

test('a barra anda entre um degrau e o seguinte', () => {
  // Nível 1 começa em 1, nível 2 em 15. Na metade do caminho, metade da barra.
  const meio = nivelDe(8);
  assert.equal(meio.nivel, 1);
  assert.equal(meio.falta, 7);
  assert.ok(meio.progresso > 40 && meio.progresso < 60, 'progresso: ' + meio.progresso);
  // Em cima do degrau, a barra zera para o próximo trecho.
  assert.equal(nivelDe(15).progresso, 0);
  // No último, não há próximo e a barra fica cheia.
  const topo = nivelDe(1500);
  assert.equal(topo.progresso, 100);
  assert.equal(topo.proximo, null);
  assert.equal(topo.falta, 0);
});

test('os degraus sobem sempre, sem buraco nem repetição', () => {
  for (let i = 1; i < NIVEIS.length; i++) {
    assert.ok(NIVEIS[i].de > NIVEIS[i - 1].de, 'degrau ' + i);
    assert.equal(NIVEIS[i].nivel, NIVEIS[i - 1].nivel + 1);
    // Cada contagem tem que cair no degrau certo, dos dois lados da borda.
    assert.equal(nivelDe(NIVEIS[i].de).nivel, NIVEIS[i].nivel);
    assert.equal(nivelDe(NIVEIS[i].de - 1).nivel, NIVEIS[i - 1].nivel);
  }
});

test('contar mensagem guarda nome e login de quem falou', () => {
  const state = {};
  contarMensagem(state, { id: '999', login: 'ZeCa', name: 'Zeca' }, 1000);
  contarMensagem(state, { id: '999', login: 'ZeCa', name: 'Zeca' }, 2000);
  assert.equal(mensagensDe(state, '999'), 2);
  const p = state.pontos.pessoas['999'];
  assert.equal(p.login, 'zeca', 'login guardado em minúscula');
  assert.equal(p.nome, 'Zeca');
  assert.equal(p.primeiro, 1000);
  assert.equal(p.ultimo, 2000);
  assert.equal(state.pontos.total, 2);
});

test('mensagem sem quem falou não conta nada', () => {
  const state = {};
  assert.equal(contarMensagem(state, null), null);
  assert.equal(contarMensagem(state, {}), null);
  assert.equal(state.pontos, undefined);
});

test('a lista de pessoas não cresce sem fim', () => {
  const state = {};
  // Quem fala muito tem que sobreviver à poda, e quem falou uma vez sai.
  for (let i = 0; i < 3; i++) {
    for (let n = 0; n < 50; n++) contarMensagem(state, { id: 'fiel' + i, name: 'Fiel' }, 1000 + n);
  }
  for (let i = 0; i < MAX_PESSOAS + 50; i++) {
    contarMensagem(state, { id: 'passante' + i, name: 'P' }, 2000 + i);
  }
  assert.ok(Object.keys(state.pontos.pessoas).length <= MAX_PESSOAS);
  for (let i = 0; i < 3; i++) {
    assert.equal(mensagensDe(state, 'fiel' + i), 50, 'quem está sempre na live não pode sumir');
  }
});

// ------------------------------------------------------------------ perfil

function salaCom(extra = {}) {
  return {
    round: { id: 'r1', phase: 'open', people: [{ id: '999', name: 'Zeca' }] },
    history: [
      { id: 'h1', prize: 'Banca de R$ 30', delivered: true, at: 10, person: { id: '999', name: 'Zeca' } },
      { id: 'h2', prize: 'Banca de R$ 50', delivered: false, at: 20, person: { id: '999', name: 'Zeca' } },
      { id: 'h3', prize: 'Banca de R$ 10', delivered: true, at: 30, person: { id: '888', name: 'Bruna' } },
    ],
    ...extra,
  };
}

test('o perfil conta só as bancas entregues da própria pessoa', () => {
  const state = salaCom();
  const p = perfilDe(state, ZECA);
  assert.equal(p.bancas, 1, 'a que não foi entregue ainda não conta');
  assert.equal(p.premios.length, 2, 'mas as duas aparecem na lista');
  assert.equal(p.premios.some(x => x.prize.includes('R$ 10')), false, 'prêmio de outra pessoa não entra');
  assert.equal(p.naRodada, true);
  assert.equal(p.discordLigado, false);
});

test('sem sessão não existe perfil', () => {
  assert.equal(perfilDe(salaCom(), null), null);
  assert.equal(perfilDe(salaCom(), { name: 'sem id' }), null);
});

test('o perfil mostra como vai o bolão da pessoa', () => {
  const state = salaCom({
    bolao: {
      titulo: 'Palmeiras x Flamengo', aberto: false,
      lutas: [
        { id: 'l1', n: 1, a: 'Palmeiras', c: 'Flamengo', resultado: 1 },
        { id: 'l2', n: 2, a: 'Santos', c: 'Corinthians', resultado: 2 },
        { id: 'l3', n: 3, a: 'Grêmio', c: 'Inter', resultado: 0 },
      ],
      palpites: { 999: { nome: 'Zeca', escolhas: { l1: 1, l2: 2, l3: 1 }, em: 1 } },
    },
  });
  const p = perfilDe(state, ZECA);
  assert.equal(p.bolao.acertos, 2);
  assert.equal(p.bolao.erros, 0);
  assert.equal(p.bolao.decididas, 2);
  assert.equal(p.bolao.vivo, true, 'card inteiro e sem erro');

  // Errando uma, sai do páreo.
  state.bolao.lutas[0].resultado = 2;
  assert.equal(perfilDe(state, ZECA).bolao.vivo, false);
});

test('quem não palpitou não ganha seção de bolão', () => {
  const state = salaCom({ bolao: { titulo: 'B', lutas: [], palpites: {} } });
  assert.equal(perfilDe(state, ZECA).bolao, null);
});

test('o nível do perfil vem das mensagens contadas', () => {
  const state = salaCom();
  for (let i = 0; i < 15; i++) contarMensagem(state, { id: '999', name: 'Zeca' }, 1000 + i);
  const p = perfilDe(state, ZECA);
  assert.equal(p.nivel.nivel, 2);
  assert.equal(p.nivel.mensagens, 15);
});

test('o ranking ordena por quem mais fala e não expõe a contagem', () => {
  const state = {};
  for (let i = 0; i < 30; i++) contarMensagem(state, { id: 'a', name: 'Ana' }, i);
  for (let i = 0; i < 10; i++) contarMensagem(state, { id: 'b', name: 'Bia' }, i);
  for (let i = 0; i < 50; i++) contarMensagem(state, { id: 'c', name: 'Caio' }, i);

  const r = ranking(state, 10);
  assert.deepEqual(r.map(e => e.nome), ['Caio', 'Ana', 'Bia']);
  assert.deepEqual(r.map(e => e.posicao), [1, 2, 3]);
  // Quantas mensagens cada um mandou não precisa virar competição pública.
  assert.equal('msgs' in r[0], false);
  assert.ok(r[0].nivel >= 1 && r[0].titulo);
});

test('ranking de sala vazia não quebra', () => {
  assert.deepEqual(ranking({}), []);
  assert.deepEqual(ranking({ pontos: { pessoas: {} } }), []);
});
