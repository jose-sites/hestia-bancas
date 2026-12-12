import assert from 'node:assert/strict';
import test from 'node:test';
import {
  TAMANHO, VALIDADE, confirmarCodigo, desvincular, discordDe, gerarCodigo,
  limparPendentes, twitchDe, vinculosVazio,
} from '../backend/vinculo.js';
import { CARGO_PADRAO, premiarNoDiscord } from '../backend/premiado.js';

const ZECA_TWITCH = { id: '55501', login: 'ZeCa_FPS', name: 'Zeca' };
const ZECA_DISCORD = { discordId: 'd-901', nome: 'Zeca#0001' };
const BRUNA_TWITCH = { id: '55502', login: 'bruna', name: 'Bruna' };

const sala = () => ({ siteUrl: 'https://hestiafps.fun/', vinculos: vinculosVazio() });

function liga(state, twitch = ZECA_TWITCH, discord = ZECA_DISCORD, agora = Date.now()) {
  const { codigo } = gerarCodigo(state, discord, agora);
  const r = confirmarCodigo(state, codigo, twitch, agora);
  assert.ok(r.vinculo, r.erro);
  return { codigo, vinculo: r.vinculo };
}

test('o código tem o tamanho certo e só letras que não se confundem', () => {
  const state = sala();
  for (let i = 0; i < 300; i++) {
    const s = sala();
    const { codigo } = gerarCodigo(s, { discordId: 'd' + i, nome: 'x' });
    assert.equal(codigo.length, TAMANHO);
    // Sem 0/O e 1/I/L: o código é ditado em voz alta na live.
    assert.match(codigo, /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]+$/);
  }
  // E não sai o mesmo código duas vezes seguidas.
  const vistos = new Set();
  for (let i = 0; i < 200; i++) {
    vistos.add(gerarCodigo(sala(), { discordId: 'd', nome: 'x' }).codigo);
  }
  assert.ok(vistos.size > 150, 'código repetindo demais: ' + vistos.size);
  assert.equal(Object.keys(state.vinculos.pendentes).length, 0);
});

test('o código liga as duas pontas e serve uma vez só', () => {
  const state = sala();
  const { codigo } = gerarCodigo(state, ZECA_DISCORD);
  const r = confirmarCodigo(state, codigo, ZECA_TWITCH);
  assert.equal(r.vinculo.twitchId, '55501');
  assert.equal(r.vinculo.discordId, 'd-901');
  assert.equal(r.vinculo.login, 'zeca_fps', 'o login é guardado em minúscula');
  assert.equal(discordDe(state, '55501'), 'd-901');
  assert.equal(twitchDe(state, 'd-901'), '55501');
  // Segundo uso não vale: o código sai da lista no primeiro.
  assert.match(confirmarCodigo(state, codigo, BRUNA_TWITCH).erro, /inválido ou vencido/);
});

test('o código é aceito em minúscula e com espaço, como o celular manda', () => {
  const state = sala();
  const { codigo } = gerarCodigo(state, ZECA_DISCORD);
  const r = confirmarCodigo(state, ' ' + codigo.toLowerCase() + ' ', ZECA_TWITCH);
  assert.ok(r.vinculo, r.erro);
});

test('código vencido não vale mais', () => {
  const state = sala();
  const t0 = 1_000_000;
  const { codigo } = gerarCodigo(state, ZECA_DISCORD, t0);
  const r = confirmarCodigo(state, codigo, ZECA_TWITCH, t0 + VALIDADE + 1);
  assert.match(r.erro, /inválido ou vencido/);
  assert.equal(discordDe(state, '55501'), '');
});

test('pedir de novo troca o código anterior', () => {
  const state = sala();
  const a = gerarCodigo(state, ZECA_DISCORD).codigo;
  const b = gerarCodigo(state, ZECA_DISCORD).codigo;
  assert.notEqual(a, b);
  // Um código por pessoa: o velho não pode continuar valendo espalhado.
  assert.equal(Object.keys(state.vinculos.pendentes).length, 1);
  assert.match(confirmarCodigo(state, a, ZECA_TWITCH).erro, /inválido ou vencido/);
  assert.ok(confirmarCodigo(state, b, ZECA_TWITCH).vinculo);
});

test('um Discord por Twitch, e uma Twitch por Discord', () => {
  const state = sala();
  liga(state);
  // O mesmo Discord tentando uma segunda Twitch: /vincular já barra.
  assert.match(gerarCodigo(state, ZECA_DISCORD).erro, /já está vinculada/);
  // E a mesma Twitch tentando um segundo Discord.
  const { codigo } = gerarCodigo(state, { discordId: 'd-999', nome: 'Outro' });
  assert.match(confirmarCodigo(state, codigo, ZECA_TWITCH).erro, /já está vinculada a outro Discord/);
  assert.equal(discordDe(state, '55501'), 'd-901', 'o vínculo que existia continua de pé');
});

test('desvincular desfaz pelos dois lados e some com o código pendente', () => {
  const state = sala();
  liga(state);
  gerarCodigo(state, { discordId: 'd-901b', nome: 'x' });
  assert.ok(desvincular(state, { twitchId: '55501' }).vinculo);
  assert.equal(discordDe(state, '55501'), '');
  assert.equal(twitchDe(state, 'd-901'), '');
  assert.match(desvincular(state, { twitchId: '55501' }).erro, /Não há vínculo/);
  // Depois de desfeito, dá para ligar de novo.
  liga(state);
  assert.equal(discordDe(state, '55501'), 'd-901');
});

test('desvincular pelo lado do Discord também funciona', () => {
  const state = sala();
  liga(state);
  assert.ok(desvincular(state, { discordId: 'd-901' }).vinculo);
  assert.equal(discordDe(state, '55501'), '');
});

test('sem sessão da Twitch não vincula nada', () => {
  const state = sala();
  const { codigo } = gerarCodigo(state, ZECA_DISCORD);
  assert.match(confirmarCodigo(state, codigo, null).erro, /Entre com a Twitch/);
  assert.match(confirmarCodigo(state, codigo, { login: 'x' }).erro, /Entre com a Twitch/);
  // O código continua valendo: a sessão faltando não é culpa dele.
  assert.ok(confirmarCodigo(state, codigo, ZECA_TWITCH).vinculo);
});

test('código inventado não vincula', () => {
  const state = sala();
  gerarCodigo(state, ZECA_DISCORD);
  for (const chute of ['', 'AAAAAA', '123456', 'abc', null, undefined, 'ZZZZZZZZZZ']) {
    assert.ok(confirmarCodigo(state, chute, ZECA_TWITCH).erro, 'aceitou ' + chute);
  }
  assert.equal(discordDe(state, '55501'), '');
});

test('limparPendentes tira só o que venceu', () => {
  const state = sala();
  const t0 = 1_000_000;
  gerarCodigo(state, { discordId: 'd-1', nome: 'a' }, t0);
  gerarCodigo(state, { discordId: 'd-2', nome: 'b' }, t0 + VALIDADE);
  limparPendentes(state, t0 + VALIDADE + 1);
  const restam = Object.values(state.vinculos.pendentes).map(p => p.discordId);
  assert.deepEqual(restam, ['d-2']);
});

// ------------------------------------------------------------ cargo do prêmio

// Rede de mentira que responde como o Discord e anota tudo que foi chamado.
function redeDiscord({ cargos = [], falharCargo = false, falharDM = false } = {}) {
  const chamadas = [];
  const fn = async (url, init = {}) => {
    chamadas.push({ url, metodo: init.method || 'GET', corpo: init.body ? JSON.parse(init.body) : null });
    if (url.includes('/roles') && (init.method || 'GET') === 'GET') {
      return { ok: true, status: 200, json: async () => cargos };
    }
    if (url.includes('/roles') && init.method === 'POST') {
      if (falharCargo) return { ok: false, status: 403, json: async () => ({ message: 'Missing Permissions' }) };
      return { ok: true, status: 200, json: async () => ({ id: 'cargo-novo', name: JSON.parse(init.body).name }) };
    }
    if (init.method === 'PUT') {
      if (falharCargo) return { ok: false, status: 403, json: async () => ({ message: 'Missing Permissions' }) };
      return { ok: true, status: 204, json: async () => ({}) };
    }
    if (url.endsWith('/users/@me/channels')) {
      if (falharDM) return { ok: false, status: 403, json: async () => ({ message: 'Cannot send messages to this user' }) };
      return { ok: true, status: 200, json: async () => ({ id: 'dm-1' }) };
    }
    return { ok: true, status: 200, json: async () => ({ id: 'msg-1' }) };
  };
  fn.chamadas = chamadas;
  fn.deuCargo = () => chamadas.some(c => c.metodo === 'PUT' && c.url.includes('/roles/'));
  fn.mandouDM = () => chamadas.some(c => c.url.includes('/channels/dm-1/messages'));
  return fn;
}

function salaComBot() {
  const state = sala();
  state.discord = { guildId: 'g1', token: 'tok' };
  liga(state);
  return state;
}

const ENTREGA = {
  id: 'h1', prize: 'R$ 50 na Blaze', platform: 'Blaze', delivered: true,
  person: { id: '55501', name: 'Zeca' },
};

test('prêmio entregue dá o cargo e avisa na DM', async () => {
  const state = salaComBot();
  const buscar = redeDiscord();
  const r = await premiarNoDiscord(state, ENTREGA, { fetch: buscar });
  assert.equal(r.feito, true, r.motivo);
  assert.equal(r.cargo, CARGO_PADRAO);
  assert.equal(r.avisou, true);
  assert.ok(buscar.deuCargo());
  assert.ok(buscar.mandouDM());
  // Fica registrado para a Hestia ver depois no painel.
  assert.equal(state.premiado.ultimos[0].feito, true);
});

test('o cargo existente é reaproveitado, não duplicado', async () => {
  const state = salaComBot();
  state.vinculos.cargoGanhador = 'Premiado';
  const buscar = redeDiscord({ cargos: [{ id: 'cargo-velho', name: 'Premiado' }] });
  const r = await premiarNoDiscord(state, ENTREGA, { fetch: buscar });
  assert.equal(r.cargoId, 'cargo-velho');
  assert.equal(r.cargoCriado, false);
  assert.equal(buscar.chamadas.filter(c => c.metodo === 'POST' && c.url.endsWith('/roles')).length, 0);
});

test('quem não vinculou não recebe cargo, e isso não é erro', async () => {
  const state = sala();
  state.discord = { guildId: 'g1', token: 'tok' };
  const buscar = redeDiscord();
  const r = await premiarNoDiscord(state, ENTREGA, { fetch: buscar });
  assert.equal(r.feito, false);
  assert.match(r.motivo, /sem Discord vinculado/);
  assert.equal(buscar.chamadas.length, 0, 'nem chega a falar com o Discord');
});

test('sem bot configurado não tenta nada', async () => {
  const state = sala();
  liga(state);
  const buscar = redeDiscord();
  const r = await premiarNoDiscord(state, ENTREGA, { fetch: buscar });
  assert.match(r.motivo, /bot não configurado/);
  assert.equal(buscar.chamadas.length, 0);
});

test('Discord recusando o cargo fica registrado, sem derrubar nada', async () => {
  const state = salaComBot();
  const r = await premiarNoDiscord(state, ENTREGA, { fetch: redeDiscord({ falharCargo: true }) });
  assert.equal(r.feito, false);
  assert.match(r.motivo, /Missing Permissions|cargo/);
  assert.equal(state.premiado.ultimos[0].feito, false, 'a Hestia precisa poder ver que falhou');
});

test('DM fechada não desfaz o cargo', async () => {
  const state = salaComBot();
  const buscar = redeDiscord({ falharDM: true });
  const r = await premiarNoDiscord(state, ENTREGA, { fetch: buscar });
  assert.equal(r.feito, true, 'DM é cortesia; o cargo é o que vale');
  assert.equal(r.avisou, false);
  assert.ok(buscar.deuCargo());
});

test('rede caindo no meio não quebra a entrega', async () => {
  const state = salaComBot();
  const r = await premiarNoDiscord(state, ENTREGA, { fetch: async () => { throw new Error('rede caiu'); } });
  assert.equal(r.feito, false);
  assert.ok(r.motivo);
});

test('entrega sem pessoa não vai ao Discord', async () => {
  const state = salaComBot();
  const buscar = redeDiscord();
  const r = await premiarNoDiscord(state, { id: 'h2', prize: 'x', person: null }, { fetch: buscar });
  assert.equal(r.feito, false);
  assert.equal(buscar.chamadas.length, 0);
});

test('o registro não cresce sem fim', async () => {
  const state = salaComBot();
  const buscar = redeDiscord();
  for (let i = 0; i < 60; i++) {
    await premiarNoDiscord(state, { ...ENTREGA, id: 'h' + i }, { fetch: buscar });
  }
  assert.ok(state.premiado.ultimos.length <= 50, state.premiado.ultimos.length);
});
