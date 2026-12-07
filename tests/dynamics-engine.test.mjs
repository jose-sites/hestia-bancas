import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_CATALOG } from '../docs/dynamics-catalog.js';
import { READY_GAMES, sha256, simulateGame } from '../docs/dynamics-engine.js';

const entrants = Array.from({ length: 12 }, (_, i) => ({ id: String(i + 100), name: `tigre${i}` }));
const seed = '1'.repeat(64);

test('catálogo tem 75 nomes e IDs estáveis sem duplicatas', () => {
  assert.equal(GAME_CATALOG.length, 75);
  assert.equal(new Set(GAME_CATALOG.map(g => g.id)).size, 75);
  assert.equal(GAME_CATALOG[0].name, 'Corrida dos Tigres');
  assert.equal(GAME_CATALOG.at(-1).name, 'Caos da Hestia');
  assert.equal(READY_GAMES.size, 35);
  assert.ok([...READY_GAMES].every(id => GAME_CATALOG.some(game => game.id === id)));
});

test('partidas de 1000 pessoas em modalidades adicionais não perdem inscritos', async () => {
  const crowd = Array.from({ length: 1000 }, (_, i) => ({ id: String(i+1), name: `Pessoa ${i+1}` }));
  for (const gameId of ['corrida-foguetes','tsunami','arena-tigres','pescaria-maluca','labirinto-tigres']) {
    const match = await simulateGame(gameId, crowd, seed);
    assert.equal(match.ranking.length, crowd.length, gameId);
    assert.ok(match.frames.every(item => item.people.length <= 40), gameId);
  }
});

for (const gameId of READY_GAMES) {
  test(`${gameId} tem trajetória própria, vencedor e replay reproduzível`, async () => {
    const first = await simulateGame(gameId, entrants, seed);
    const second = await simulateGame(gameId, entrants, seed);
    assert.deepEqual(first, second);
    assert.ok(first.frames.length > 8);
    assert.equal(first.ranking.length, entrants.length);
    assert.equal(new Set(first.ranking).size, entrants.length);
    assert.ok(first.frames.some((frame, i) => i && JSON.stringify(frame.people) !== JSON.stringify(first.frames[i-1].people)));
    assert.notDeepEqual((await simulateGame(gameId, entrants, '2'.repeat(64))).frames, first.frames);
    assert.equal(first.digest, await sha256(`${seed}:hestia:${gameId}:${JSON.stringify(entrants.map(p => p.id))}`));
  });
}

test('nenhum participante, participante adulterado e jogo sem regras são rejeitados', async () => {
  await assert.rejects(simulateGame('corrida-tigres', [], seed), /Participantes/);
  await assert.rejects(simulateGame('corrida-tigres', [{ id: '<script>', name: 'a' }], seed), /Participantes/);
  await assert.rejects(simulateGame('quiz-hestia', entrants, seed), /não disponível/);
});

test('1000 participantes são computados, renderizando apenas um grupo legível', async () => {
  const crowd = Array.from({ length: 1000 }, (_, i) => ({ id: String(i+1), name: `Pessoa ${i+1}` }));
  const result = await simulateGame('corrida-tigres', crowd, seed);
  assert.equal(result.ranking.length, 1000);
  assert.ok(result.frames.every(frame => frame.people.length <= 40));
  const chairs=await simulateGame('danca-cadeiras',crowd,seed);
  assert.equal(chairs.ranking.length,1000);
  assert.ok(chairs.frames.length<500);
});
