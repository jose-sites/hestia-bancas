import assert from 'node:assert/strict';
import test from 'node:test';
import { COR, avisadoVazio, avisosPendentes } from '../backend/avisos.js';

const AGORA = Date.now();

function sala() {
  return {
    siteUrl: 'https://hestiafps.fun/',
    round: {
      id: 'r1', title: 'Sorteio das 18h', phase: 'open',
      endAt: AGORA + 600000, claimAt: 0, people: [], result: null,
    },
    prizes: [{ id: 'p1', name: 'VIP', stock: 2, weight: 1 }, { id: 'p2', name: 'Fora', stock: 0, weight: 1 }],
    history: [],
    avisado: avisadoVazio(),
  };
}

const titulos = (lista) => lista.map(a => a.embeds[0].title);

test('a abertura vira convite com o nome do sorteio e o link', () => {
  const s = sala();
  const avisos = avisosPendentes(s);
  assert.equal(avisos.length, 1);
  assert.match(avisos[0].embeds[0].title, /Inscrições abertas — Sorteio das 18h/);
  assert.match(avisos[0].embeds[0].description, /hestiafps\.fun/);
  assert.equal(avisos[0].embeds[0].color, COR.verde);
  // Só conta uma vez: o /state seguinte não repete.
  assert.deepEqual(avisosPendentes(s), []);
});

test('cada fase da rodada tem o seu aviso, na ordem', () => {
  const s = sala();
  avisosPendentes(s);
  s.round.phase = 'closed';
  s.round.people = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  assert.match(titulos(avisosPendentes(s))[0], /Inscrições fechadas/);
  s.round.phase = 'peopleSpin';
  assert.match(titulos(avisosPendentes(s))[0], /roleta está girando/);
  s.round.phase = 'claim';
  s.round.claimAt = AGORA + 25000;
  assert.match(titulos(avisosPendentes(s))[0], /alguém sorteado/);
});

test('o aviso do giro não entrega quem foi sorteado', () => {
  const s = sala();
  avisosPendentes(s);
  s.round.phase = 'peopleSpin';
  s.round.winner = { id: 'v1', name: 'Bia' };
  const texto = JSON.stringify(avisosPendentes(s));
  assert.equal(texto.includes('Bia'), false);
});

test('o ganhador só é anunciado depois da hora de revelar', () => {
  const s = sala();
  avisosPendentes(s);
  s.round.phase = 'prizeSpin';
  s.round.result = {
    id: 'res1', person: { name: 'Kauê', avatar: 'https://img/k.png' },
    prize: 'VIP no Minecraft', platform: 'Minecraft',
    cancelled: false, revealAt: AGORA + 5000,
  };
  // Ainda girando a roleta de prêmios: nada de anunciar.
  assert.equal(JSON.stringify(avisosPendentes(s)).includes('Kauê'), false);
  s.round.result.revealAt = AGORA - 1;
  const avisos = avisosPendentes(s);
  const e = avisos.find(a => a.embeds[0].title.includes('Ganhador'))?.embeds[0];
  assert.ok(e);
  assert.match(e.title, /Ganhador de Sorteio das 18h/);
  assert.match(e.description, /Kauê/);
  assert.match(e.description, /VIP no Minecraft/);
  assert.equal(e.thumbnail.url, 'https://img/k.png');
  assert.equal(e.color, COR.ouro);
});

test('ganhador é anunciado uma vez só', () => {
  const s = sala();
  avisosPendentes(s);
  s.round.phase = 'done';
  s.round.result = { id: 'res1', person: { name: 'Bia' }, prize: 'VIP', cancelled: false, revealAt: AGORA - 1 };
  // A fase "done" não tem aviso próprio: o anúncio do ganhador já é ele.
  const avisos = avisosPendentes(s);
  assert.equal(avisos.length, 1);
  assert.match(avisos[0].embeds[0].title, /Ganhador/);
  assert.deepEqual(avisosPendentes(s), []);
});

test('prêmio cancelado não vira aviso de ganhador', () => {
  const s = sala();
  avisosPendentes(s);
  s.round.phase = 'done';
  s.round.result = { id: 'res1', person: { name: 'Bia' }, prize: 'VIP', cancelled: true, revealAt: AGORA - 1 };
  assert.equal(JSON.stringify(avisosPendentes(s)).includes('Ganhador'), false);
});

test('rodada nova conta a própria história desde o começo', () => {
  const s = sala();
  avisosPendentes(s);
  s.round = { ...s.round, id: 'r2', title: 'Sorteio das 21h', phase: 'open' };
  const avisos = avisosPendentes(s);
  assert.match(avisos[0].embeds[0].title, /Sorteio das 21h/);
});

test('sorteio sem título ainda sai com frase que faz sentido', () => {
  const s = sala();
  s.round.title = '';
  assert.match(avisosPendentes(s)[0].embeds[0].title, /Inscrições abertas — o sorteio/);
});

test('dinâmica começando e pódio viram avisos separados', () => {
  const s = sala();
  avisosPendentes(s);
  s.dynamics = {
    id: 'd1', game: 'corrida', phase: 'running',
    players: Array.from({ length: 15 }, (_, i) => ({ name: 'J' + i })),
    config: { voltas: 3 }, winners: [],
  };
  const inicio = avisosPendentes(s);
  assert.match(inicio[0].embeds[0].title, /Corrida de Cavalos começou/);
  assert.equal(inicio[0].embeds[0].fields.find(f => f.name === 'Na pista').value, '15');
  assert.equal(inicio[0].embeds[0].fields.find(f => f.name === 'Arma').value, 'lama');
  assert.deepEqual(avisosPendentes(s), []);

  s.dynamics.phase = 'done';
  s.dynamics.winners = [{ name: 'Um' }, { name: 'Dois' }, { name: 'Tres' }, { name: 'Quatro' }];
  const fim = avisosPendentes(s);
  assert.match(fim[0].embeds[0].title, /Pódio · Corrida de Cavalos/);
  assert.match(fim[0].embeds[0].description, /🥇 \*\*Um\*\*/);
  // Só o pódio, não a lista inteira.
  assert.equal(fim[0].embeds[0].description.includes('Quatro'), false);
  assert.deepEqual(avisosPendentes(s), []);
});

test('dá para desligar um tipo de aviso sem desligar o outro', () => {
  const s = sala();
  s.dynamics = { id: 'd1', game: 'escalada', phase: 'running', players: [], config: {}, winners: [] };
  const soDinamica = avisosPendentes(s, { avisarRodada: false });
  assert.equal(soDinamica.length, 1);
  assert.match(soDinamica[0].embeds[0].title, /Escalada/);
  const soRodada = avisosPendentes(s, { avisarDinamica: false });
  assert.match(soRodada[0].embeds[0].title, /Inscrições abertas/);
});

test('sala sem rodada e sem dinâmica não gera aviso nenhum', () => {
  assert.deepEqual(avisosPendentes({ round: null }), []);
});
