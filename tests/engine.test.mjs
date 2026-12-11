import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SPIN_MS, ajustaRelogio, captureEmailFromChat, command, confirmFromChat, demoState, emptyState, snapshot, spinAngle, spinProgress, wheelTarget,
} from '../docs/engine.js';
import { parseContactEmail } from '../docs/contact.js';

const admin = { id: 'owner', name: 'Hestia', admin: true };
const users = ['vini', 'bia', 'gui'].map(id => ({ id, name: id }));
const act = (state, type, actor, now, fields = {}) => command(state, { type, ...fields }, actor, now);

test('vários vencedores na mesma lista, sem repetição e com IDs de resultado únicos', () => {
  const state = emptyState();
  let now = 1000000;
  act(state, 'addPrize', admin, now, { name: 'VIP', stock: 5, weight: 1 });
  act(state, 'open', admin, now, { name: 'Live', minutes: 5, claimSeconds: 25, cooldown: 2 });
  for (const user of users) act(state, 'join', user, now + 1);
  act(state, 'join', users[0], now + 1);
  assert.equal(state.round.pending.length, 3);
  act(state, 'approveAll', admin, now + 1);
  assert.equal(state.round.people.length, 3);
  act(state, 'close', admin, now + 2);
  act(state, 'spinPeople', admin, now + 3);
  const first = state.round.winner;
  now += 3 + SPIN_MS;
  act(state, 'claim', first, now + 1);
  act(state, 'spinPrize', admin, now + 2);
  now += 2 + SPIN_MS;
  assert.equal(snapshot(state, admin, now).round.phase, 'done');
  const firstResult = state.history[0].id;
  act(state, 'spinPeople', admin, now + 1);
  assert.notEqual(state.round.winner.id, first.id);
  assert.equal(snapshot(state, admin, now + 1).round.result, null);
  now += 1 + SPIN_MS;
  act(state, 'claim', state.round.winner, now + 1);
  act(state, 'spinPrize', admin, now + 2);
  now += 2 + SPIN_MS;
  assert.equal(state.history.length, 2);
  assert.notEqual(state.history[0].id, firstResult);
  act(state, 'finish', admin, now);
  assert.equal(snapshot(state, admin, now).round.phase, 'finished');
  assert.equal(snapshot(state, admin, now).history.length, 2);
  act(state, 'open', admin, now + 1, { name: 'Outra live', minutes: 5, claimSeconds: 25, cooldown: 2 });
  assert.throws(() => act(state, 'join', first, now + 2), /intervalo/);
});

test('cancelamento preserva histórico e repõe estoque, com bloqueio de ações indevidas', () => {
  const state = emptyState();
  let now = 1000000;
  act(state, 'addPrize', admin, now, { name: 'VIP', stock: 2, weight: 1 });
  act(state, 'open', admin, now, { name: 'Live', minutes: 5, claimSeconds: 25, cooldown: 2 });
  act(state, 'join', users[0], now);
  act(state, 'approvePerson', admin, now, { id: users[0].id });
  act(state, 'close', admin, now + 1);
  act(state, 'spinPeople', admin, now + 2);
  now += 2 + SPIN_MS;
  act(state, 'claim', users[0], now + 1);
  act(state, 'spinPrize', admin, now + 2);
  now += 2 + SPIN_MS;
  const id = state.history[0].id;
  assert.equal(state.prizes[0].stock, 1);
  act(state, 'deliver', admin, now, { id });
  act(state, 'reopenDelivery', admin, now, { id });
  act(state, 'cancelDelivery', admin, now, { id, reason: 'Vencedor desistiu' });
  assert.equal(state.prizes[0].stock, 2);
  assert.equal(snapshot(state, null, now).history.length, 0);
  assert.equal(snapshot(state, admin, now).history[0].cancelled, true);
  assert.equal(snapshot(state, admin, now).history[0].reason, 'Vencedor desistiu');
  assert.equal(snapshot(state, admin, now).history[0].prizeId, undefined);
  assert.throws(() => act(state, 'deliver', admin, now, { id }), /indisponível/);
  assert.throws(() => act(state, 'cancelDelivery', users[0], now, { id }), /exclusiva/);
});

test('fila de reserva assume vaga, configurações são validadas e dados privados ficam no painel', () => {
  const state = emptyState();
  const now = 1000000;
  act(state, 'addPrize', admin, now, { name: 'VIP', stock: 2, weight: 1 });
  act(state, 'settings', admin, now, { theme: 'aurora', goal: 250 });
  act(state, 'open', admin, now, { name: 'Live', minutes: 5, claimSeconds: 25, cooldown: 2 });
  state.round.people = Array.from({ length: 1500 }, (_, n) => ({ id: `viewer-${n}`, name: `Pessoa ${n}` }));
  act(state, 'join', users[0], now + 1);
  act(state, 'join', users[1], now + 1);
  assert.equal(snapshot(state, users[0], now + 1).round.participantStatus, 'pending');
  assert.equal(snapshot(state, null, now + 1).round.pending, undefined);
  act(state, 'approveAll', admin, now + 1);
  assert.equal(snapshot(state, users[0], now + 1).round.queuePosition, 1);
  assert.equal(snapshot(state, null, now + 1).round.roster[0].id, undefined);
  assert.equal(snapshot(state, admin, now + 1).round.roster[0].id, 'viewer-0');
  act(state, 'leave', { id: 'viewer-0' }, now + 2);
  assert.equal(state.round.people.at(-1).id, users[0].id);
  assert.equal(snapshot(state, users[1], now + 2).round.queuePosition, 1);
  act(state, 'removePerson', admin, now + 3, { id: 'viewer-1' });
  assert.equal(state.round.people.at(-1).id, users[1].id);
  assert.deepEqual(snapshot(state, null, now + 3).settings, { theme: 'aurora', goal: 250 });
  assert.throws(() => act(state, 'settings', users[0], now, { theme: 'gold', goal: 10 }), /exclusiva/);
  assert.throws(() => act(state, 'settings', admin, now, { theme: 'bad', goal: 10 }), /Tema/);
});

test('ponteiro termina no centro do prêmio com pesos diferentes e nomes repetidos', () => {
  const entries = [{ name: 'nada', weight: 1 }, { name: '5', weight: 4 }, { name: '5', weight: 2 }];
  const total = 7;
  for (let index = 0; index < entries.length; index++) {
    const start = entries.slice(0, index).reduce((sum, e) => sum + e.weight, 0) / total * 2 * Math.PI;
    const end = start + entries[index].weight / total * 2 * Math.PI;
    const pointer = (2 * Math.PI - wheelTarget(entries, index)) % (2 * Math.PI);
    assert.ok(pointer > start && pointer < end, `O ponteiro deve cair no segmento ${index}`);
  }
  assert.notEqual(wheelTarget(entries, 1), wheelTarget(entries, 2));
});

test('todos os aprovados ficam na roleta e os segmentos não mudam no fim do giro', () => {
  const state = emptyState();
  const now = 1000000;
  act(state, 'addPrize', admin, now, { name: 'VIP', stock: 2, weight: 1 });
  act(state, 'open', admin, now, { name: 'Live', minutes: 5, claimSeconds: 25, cooldown: 2 });
  const people = Array.from({ length: 32 }, (_, index) => ({ id: `id-${index}`, name: `Pessoa ${index}` }));
  state.round.people = people;
  act(state, 'close', admin, now + 1);
  act(state, 'spinPeople', admin, now + 2);
  const during = snapshot(state, null, now + 100);
  const after = snapshot(state, null, now + 2 + SPIN_MS);
  assert.equal(during.round.roster.length, 32);
  assert.equal(during.round.spin.entries.length, 32);
  assert.deepEqual(during.round.spin.entries, after.round.spin.entries);
  // Durante o giro quem assiste não recebe o índice: ele é o resultado.
  assert.equal(during.round.spin.index, undefined);
  assert.equal(snapshot(state, admin, now + 100).round.spin.index, state.round.spin.index);
  assert.equal(after.round.spin.entries[after.round.spin.index].name, state.round.winner.name);
});

test('giro começa rápido, desacelera continuamente e termina sem salto', () => {
  const entries = Array.from({ length: 18 }, (_, n) => ({ name: `Pessoa ${n}` }));
  const start = .22;
  const angles = Array.from({ length: 21 }, (_, i) => spinAngle(entries, 14, start, i * SPIN_MS / 20));
  const steps = angles.slice(1).map((angle, i) => angle - angles[i]);
  assert.equal(spinProgress(0), 0);
  assert.equal(spinProgress(SPIN_MS), 1);
  assert.ok(steps.every((step, i) => step > 0 && (i === 0 || step < steps[i - 1])));
  assert.ok(steps.at(-1) < steps[0] / 1000);
  const normalized = ((angles.at(-1) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  assert.ok(Math.abs(normalized - wheelTarget(entries, 14)) < 1e-9);
});

test('mensagem da conta sorteada no chat confirma apenas dentro do prazo e canal certo', () => {
  const state = emptyState();
  let now = 1000000;
  act(state, 'addPrize', admin, now, { name: 'VIP', stock: 2, weight: 1 });
  act(state, 'open', admin, now, { name: 'Live', minutes: 5, claimSeconds: 25, cooldown: 2 });
  for (const user of users) act(state, 'join', user, now + 1);
  act(state, 'approveAll', admin, now + 1);
  act(state, 'close', admin, now + 2);
  act(state, 'spinPeople', admin, now + 3);
  const winner = state.round.winner.id;
  const claimStart = state.round.claimAt - 25000;
  now = claimStart + 1000;
  state.chatStatus = 'enabled';
  assert.equal(confirmFromChat(state, winner, 'outro-canal', now, 'hestia-id', now), false);
  assert.equal(confirmFromChat(state, 'outra-pessoa', 'hestia-id', now, 'hestia-id', now), false);
  assert.equal(confirmFromChat(state, winner, 'hestia-id', claimStart - 1, 'hestia-id', now), false);
  assert.equal(confirmFromChat(state, winner, 'hestia-id', now, 'hestia-id', now), true);
  assert.equal(state.round.confirmation, 'chat');
  assert.equal(state.round.phase, 'prizeReady');
  assert.equal(confirmFromChat(state, winner, 'hestia-id', now, 'hestia-id', now), false);
});

test('admin aprova ou recusa; limpar e cancelar removem todos os inscritos', () => {
  const state = emptyState();
  const now = 1000000;
  act(state, 'addPrize', admin, now, { name: 'VIP', stock: 2, weight: 1 });
  act(state, 'open', admin, now, { name: 'Live', minutes: 5, claimSeconds: 25, cooldown: 2 });
  for (const user of users) act(state, 'join', user, now + 1);
  assert.equal(state.round.people.length, 0);
  assert.equal(state.round.pending.length, 3);
  assert.throws(() => act(state, 'spinPeople', admin, now + 1), /Feche|participantes/);
  assert.throws(() => act(state, 'approvePerson', users[0], now + 1, { id: users[1].id }), /exclusiva/);
  act(state, 'rejectPerson', admin, now + 2, { id: users[0].id });
  assert.equal(snapshot(state, users[0], now + 2).round.participantStatus, 'rejected');
  assert.throws(() => act(state, 'join', users[0], now + 3), /recusada/);
  act(state, 'reconsiderPerson', admin, now + 3, { id: users[0].id });
  act(state, 'approveAll', admin, now + 4);
  assert.equal(state.round.people.length, 3);
  act(state, 'removePerson', admin, now + 5, { id: users[1].id });
  assert.equal(snapshot(state, users[1], now + 5).round.participantStatus, 'rejected');
  act(state, 'clearParticipants', admin, now + 6);
  assert.equal(state.round.people.length, 0);
  assert.equal(state.round.rejected.length, 0);
  act(state, 'join', users[0], now + 7);
  act(state, 'cancel', admin, now + 8);
  assert.equal(state.round.pending.length, 0);
  assert.equal(snapshot(state, admin, now + 8).round.count, 0);
});

test('resultado aparece no histórico público apenas depois da publicação pelo admin', () => {
  const state = emptyState();
  let now = 1000000;
  act(state, 'addPrize', admin, now, { name: 'VIP', stock: 2, weight: 1 });
  act(state, 'open', admin, now, { name: 'Live', minutes: 5, claimSeconds: 25, cooldown: 2 });
  act(state, 'join', users[0], now);
  act(state, 'approveAll', admin, now);
  act(state, 'close', admin, now + 1);
  act(state, 'spinPeople', admin, now + 2);
  now += 2 + SPIN_MS;
  act(state, 'claim', users[0], now + 1);
  act(state, 'spinPrize', admin, now + 2);
  now += 2 + SPIN_MS;
  const id = state.history[0].id;
  assert.equal(snapshot(state, null, now).history.length, 0);
  assert.equal(snapshot(state, admin, now).history.length, 1);
  act(state, 'publishResult', admin, now, { id });
  assert.equal(snapshot(state, null, now).history.length, 1);
  assert.equal(snapshot(state, null, now).history[0].delivered, undefined);
  act(state, 'unpublishResult', admin, now, { id });
  assert.equal(snapshot(state, null, now).history.length, 0);
  act(state, 'publishResult', admin, now, { id });
  act(state, 'cancelDelivery', admin, now, { id, reason: 'Cancelado pela live' });
  assert.equal(snapshot(state, null, now).history.length, 0);
});

test('limpeza de histórico exige admin, remove resultados e não interrompe giro', () => {
  const state = emptyState();
  const now = 1000000;
  state.history = [{ id: 'antigo', person: users[0], prize: 'VIP', revealAt: now - 100, published: true }];
  state.round = { id: 'live', phase: 'done', result: state.history[0], spin: { stage: 'prize' }, winner: users[0], people: [users[0]], skipped: [], pending: [], rejected: [], waiting: [] };
  assert.throws(() => act(state, 'clearHistory', users[0], now), /exclusiva/);
  act(state, 'clearHistory', admin, now);
  assert.equal(snapshot(state, admin, now).history.length, 0);
  assert.equal(snapshot(state, null, now).round.result, null);
  assert.equal(state.round.phase, 'finished');
  assert.equal(state.round.winner, null);
  state.round.phase = 'prizeSpin';
  state.round.spin = { stage: 'prize', start: now };
  state.history.push({ id: 'novo', person: users[1], prize: 'VIP', revealAt: now + SPIN_MS });
  assert.throws(() => act(state, 'clearHistory', admin, now + 1), /Aguarde/);
  assert.equal(state.history.length, 1);
  act(state, 'clearHistory', admin, now + SPIN_MS);
  assert.equal(state.history.length, 0);
});

test('aceita provedores comuns e domínios personalizados sem lista fechada', () => {
  assert.equal(parseContactEmail(' Pessoa@iCloud.com ').provider, 'iCloud');
  assert.equal(parseContactEmail('nome+live@yahoo.com.br').provider, 'Yahoo');
  assert.equal(parseContactEmail('viewer@minhaempresa.com').provider, 'Outro provedor');
  assert.throws(() => parseContactEmail('viewer@sem-dominio'), /domínio/);
  assert.throws(() => parseContactEmail('viewer@@gmail.com'), /válido/);
});

test('só vencedor ou admin salva e-mail; público e OBS não recebem contato', () => {
  const state = emptyState();
  let now = 1000000;
  act(state, 'addPrize', admin, now, { name: 'Banca R$20', platform: 'Lucro Play', stock: 1, weight: 1 });
  act(state, 'open', admin, now, { name: 'Live', minutes: 5, claimSeconds: 25, cooldown: 2 });
  act(state, 'join', users[0], now);
  act(state, 'approveAll', admin, now);
  act(state, 'close', admin, now + 1);
  act(state, 'spinPeople', admin, now + 2);
  now += SPIN_MS + 2;
  act(state, 'claim', users[0], now);
  act(state, 'spinPrize', admin, now + 1);
  now += SPIN_MS + 1;
  const id = state.history[0].id;
  assert.throws(() => act(state, 'saveContact', users[1], now, { id, email: 'intruso@gmail.com' }), /conta/);
  // O e-mail é opcional: a entrega pode ser marcada sem endereço salvo.
  act(state, 'deliver', admin, now, { id });
  act(state, 'reopenDelivery', admin, now, { id });
  act(state, 'saveContact', users[0], now, { id, email: 'vini@icloud.com' });
  assert.equal(snapshot(state, admin, now).history[0].contactEmail, 'vini@icloud.com');
  assert.equal(snapshot(state, users[0], now).myDeliveries[0].contactProvider, 'iCloud');
  act(state, 'publishResult', admin, now, { id });
  assert.equal(snapshot(state, null, now).history[0].contactEmail, undefined);
  assert.equal(snapshot(state, users[1], now).history[0].contactEmail, undefined);
  assert.equal(snapshot(state, null, now).round.result.contactEmail, undefined);
  act(state, 'setDeliveryContact', admin, now, { id, platform: 'Lucro Play', email: 'vini@minhaempresa.com' });
  assert.equal(snapshot(state, admin, now).history[0].contactProvider, 'Outro provedor');
  act(state, 'deliver', admin, now, { id });
  assert.equal(snapshot(state, users[0], now).myDeliveries.length, 0);
});

test('chat captura apenas e-mail do vencedor após resultado e não sobrescreve o site', () => {
  const state = emptyState();
  const now = 2000000;
  state.chatStatus = 'enabled';
  state.history = [{ id: 'resultado', person: users[0], prize: 'Banca', platform: 'Lucro Play',
    revealAt: now - 5000, delivered: false, cancelled: false, contactEmail: '' }];
  assert.equal(captureEmailFromChat(state, users[1].id, 'canal', 'meu e-mail: outro@gmail.com', 'canal', now), false);
  assert.equal(captureEmailFromChat(state, users[0].id, 'outro', 'vini@gmail.com', 'canal', now), false);
  assert.equal(captureEmailFromChat(state, users[0].id, 'canal', 'meu e-mail: vini@yahoo.com', 'canal', now), true);
  assert.equal(state.history[0].contactEmail, 'vini@yahoo.com');
  assert.equal(captureEmailFromChat(state, users[0].id, 'canal', 'novo@gmail.com', 'canal', now), false);
  state.history[0].contactEmail = '';
  assert.equal(captureEmailFromChat(state, users[0].id, 'canal', 'tardio@gmail.com', 'canal', now + 31 * 60000), false);
});

test('rodada antiga sem a lista de retirados não quebra a visão', () => {
  const state = emptyState();
  state.round = { id: 'r', title: 'Antiga', phase: 'closed', endAt: Date.now() + 60000,
    minutes: 5, claimSeconds: 25, cooldown: 0, people: [{ id: 'a', name: 'Ana' }],
    pending: [], rejected: [], waiting: [], winner: null, spin: null, claimAt: 0, result: null };
  delete state.round.skipped;
  const view = snapshot(state, null);
  assert.equal(view.round.roster.length, 1);
  assert.equal(view.round.roster[0].name, 'Ana');
});

test('sortear outra pessoa limpa a confirmação da anterior', () => {
  const now = Date.now();
  const state = demoState(now);
  act(state, 'close', admin, now);
  act(state, 'spinPeople', admin, now);
  const depoisDoGiro = now + SPIN_MS + 10;
  act(state, 'claim', { id: state.round.winner.id, name: state.round.winner.name }, depoisDoGiro);
  assert.equal(state.round.confirmation, 'site');
  act(state, 'spinPrize', admin, depoisDoGiro);
  const fim = depoisDoGiro + SPIN_MS + 10;
  act(state, 'spinPeople', admin, fim);
  assert.equal(state.round.confirmation, '', 'a confirmação anterior ficou guardada');
});

test('o relógio do servidor entra suavizado, senão a animação dá solavanco', () => {
  // A primeira medição entra inteira: não há nada com que comparar.
  assert.equal(ajustaRelogio(null, 10_000, 9_000), 1000);
  // Latência variando de resposta para resposta: a correção entra devagar.
  assert.equal(ajustaRelogio(1000, 10_000, 9_200), 975);
  assert.equal(ajustaRelogio(1000, 10_000, 8_800), 1025);
  // Mesmo um salto grande de rede move no máximo um passo por medição.
  assert.equal(ajustaRelogio(1000, 10_000, 9_700), 975);
  // Relógio do aparelho mudou de verdade: aí vale corrigir de uma vez.
  assert.equal(ajustaRelogio(1000, 100_000, 9_000), 91_000);
  // Resposta sem horário não derruba o que já estava medido.
  assert.equal(ajustaRelogio(1000, undefined, 9_000), 1000);
  assert.equal(ajustaRelogio(null, undefined, 9_000), 0);
});

test('a suavização converge para a medição quando ela para de variar', () => {
  let offset = ajustaRelogio(null, 10_000, 9_000);
  for (let i = 0; i < 100; i++) offset = ajustaRelogio(offset, 10_500, 9_000);
  assert.equal(offset, 1500);
});

test('a roleta não entrega o vencedor antes de parar de girar', () => {
  const state = emptyState();
  const admin = { id: 'a1', login: 'hestiafps_', admin: true };
  const gente = { id: 'v2', name: 'Pessoa 2' };
  command(state, { type: 'addPrize', name: 'Brinde', stock: 3, weight: 1 }, admin);
  command(state, { type: 'open', name: 'Rodada', minutes: 10, claimSeconds: 30, cooldown: 0 }, admin);
  for (const p of [{ id: 'v1', name: 'Pessoa 1' }, gente, { id: 'v3', name: 'Pessoa 3' }]) {
    command(state, { type: 'join' }, p);
    command(state, { type: 'approvePerson', id: p.id }, admin);
  }
  const t = Date.now();
  command(state, { type: 'close' }, admin, t);
  command(state, { type: 'spinPeople' }, admin, t);

  const girando = snapshot(state, gente, t + 1000);
  assert.equal(girando.round.phase, 'peopleSpin');
  // Sem o índice não dá para saber em quem a roda vai parar.
  assert.equal(girando.round.spin.index, undefined);
  assert.equal(girando.round.winner, null);
  assert.equal(girando.round.result, null);
  assert.equal(girando.history.length, 0);

  // A apresentadora recebe na hora: é a tela dela que o OBS captura.
  assert.equal(typeof snapshot(state, admin, t + 1000).round.spin.index, 'number');
  // Parou de girar: aí sim o resultado sai para todo mundo.
  const parada = snapshot(state, gente, t + SPIN_MS + 10);
  assert.equal(typeof parada.round.spin.index, 'number');
  assert.equal(parada.round.spin.index, snapshot(state, admin, t).round.spin.index);
});

test('o giro do prêmio também não vaza qual prêmio saiu', () => {
  const state = emptyState();
  const admin = { id: 'a1', login: 'hestiafps_', admin: true };
  const gente = { id: 'v1', name: 'Pessoa 1' };
  for (const nome of ['Brinde A', 'Brinde B', 'Brinde C']) {
    command(state, { type: 'addPrize', name: nome, stock: 2, weight: 1 }, admin);
  }
  command(state, { type: 'open', name: 'Rodada', minutes: 10, claimSeconds: 30, cooldown: 0 }, admin);
  command(state, { type: 'join' }, gente);
  command(state, { type: 'approvePerson', id: gente.id }, admin);
  const t = Date.now();
  command(state, { type: 'close' }, admin, t);
  command(state, { type: 'spinPeople' }, admin, t);
  command(state, { type: 'claim' }, gente, t + SPIN_MS + 1);
  command(state, { type: 'spinPrize' }, admin, t + SPIN_MS + 2);

  const girando = snapshot(state, gente, t + SPIN_MS + 1000);
  assert.equal(girando.round.phase, 'prizeSpin');
  assert.equal(girando.round.spin.index, undefined);
  assert.equal(girando.round.result, null);
  assert.equal(girando.history.length, 0);
  assert.equal(typeof snapshot(state, gente, t + SPIN_MS * 2 + 10).round.spin.index, 'number');
});
