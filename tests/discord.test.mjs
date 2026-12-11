import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SO_PARA_VOCE, acharCargo, assinaturaConfere, chamarDiscord, darCargo, ehAdminDoServidor,
  garantirCargo, lerComando, mandarDM, mandarNoCanal, mensagem,
} from '../backend/discord.js';

const hex = (bytes) => [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('');
const texto = new TextEncoder();

// Par de chaves Ed25519 de verdade, para a assinatura ser conferida de
// verdade e não contra um dublê.
async function parDeChaves() {
  const par = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
  const publica = hex(await crypto.subtle.exportKey('raw', par.publicKey));
  const assinar = async (corpo, carimbo) =>
    hex(await crypto.subtle.sign('Ed25519', par.privateKey, texto.encode(String(carimbo) + corpo)));
  return { publica, assinar };
}

const agoraEmSegundos = () => Math.floor(Date.now() / 1000);

test('assinatura boa do Discord passa', async () => {
  const { publica, assinar } = await parDeChaves();
  const corpo = JSON.stringify({ type: 1 });
  const carimbo = agoraEmSegundos();
  assert.equal(await assinaturaConfere(corpo, await assinar(corpo, carimbo), carimbo, publica), true);
});

test('corpo trocado depois de assinado é recusado', async () => {
  const { publica, assinar } = await parDeChaves();
  const carimbo = agoraEmSegundos();
  const assinatura = await assinar(JSON.stringify({ type: 1 }), carimbo);
  // Alguém interceptou e trocou o conteúdo mantendo a assinatura.
  const adulterado = JSON.stringify({ type: 2, data: { name: 'dar-cargo' } });
  assert.equal(await assinaturaConfere(adulterado, assinatura, carimbo, publica), false);
});

test('assinatura de outra chave é recusada', async () => {
  const bom = await parDeChaves();
  const intruso = await parDeChaves();
  const corpo = '{"type":1}';
  const carimbo = agoraEmSegundos();
  const assinatura = await intruso.assinar(corpo, carimbo);
  assert.equal(await assinaturaConfere(corpo, assinatura, carimbo, bom.publica), false);
});

test('requisição antiga repetida é recusada pelo carimbo', async () => {
  const { publica, assinar } = await parDeChaves();
  const corpo = '{"type":1}';
  // Dez minutos atrás: assinatura válida, mas é repetição de algo antigo.
  const velho = agoraEmSegundos() - 600;
  assert.equal(await assinaturaConfere(corpo, await assinar(corpo, velho), velho, publica), false);
});

test('lixo no lugar da assinatura não derruba nada, só recusa', async () => {
  const { publica } = await parDeChaves();
  for (const ruim of ['', 'nao-e-hex', 'ab', null, undefined, 'zz'.repeat(64)]) {
    assert.equal(await assinaturaConfere('{}', ruim, agoraEmSegundos(), publica), false);
  }
  assert.equal(await assinaturaConfere('{}', 'ab'.repeat(64), agoraEmSegundos(), 'chave-ruim'), false);
});

test('a resposta do bot nunca marca ninguém, nem se o texto pedir', async () => {
  const r = mensagem('@everyone ganhou!', { soParaVoce: false });
  const corpo = await r.json();
  assert.deepEqual(corpo.data.allowed_mentions, { parse: [] });
  assert.equal(corpo.data.flags, 0);
  assert.equal(mensagem('oi').status, 200);
  const privada = await mensagem('oi').json();
  assert.equal(privada.data.flags, SO_PARA_VOCE);
});

test('chamada sem token não tenta a rede e avisa o motivo', async () => {
  let tentou = false;
  const r = await chamarDiscord('/guilds/1/roles', { buscar: async () => { tentou = true; } });
  assert.equal(r.ok, false);
  assert.equal(r.erro, 'sem token do bot');
  assert.equal(tentou, false);
});

test('o token vai no cabeçalho como Bot, e o motivo vai para a auditoria', async () => {
  let visto;
  await darCargo('g1', 'm1', 'c1', {
    token: 'tok', motivo: 'Prêmio VIP',
    buscar: async (url, init) => { visto = { url, init }; return { ok: true, status: 204 }; },
  });
  assert.ok(visto.url.endsWith('/guilds/g1/members/m1/roles/c1'));
  assert.equal(visto.init.method, 'PUT');
  assert.equal(visto.init.headers.authorization, 'Bot tok');
  assert.equal(visto.init.headers['x-audit-log-reason'], encodeURIComponent('Prêmio VIP'));
});

test('erro do Discord vira resultado, não exceção', async () => {
  const r = await chamarDiscord('/x', {
    token: 't',
    buscar: async () => ({ ok: false, status: 403, json: async () => ({ message: 'Missing Permissions' }) }),
  });
  assert.equal(r.ok, false);
  assert.equal(r.erro, 'Missing Permissions');
  const caiu = await chamarDiscord('/x', { token: 't', buscar: async () => { throw new Error('rede'); } });
  assert.equal(caiu.ok, false);
  assert.equal(caiu.status, 0);
});

test('cargo é achado sem diferenciar maiúscula', () => {
  const cargos = [{ id: '1', name: 'VIP' }, { id: '2', name: 'Apoiador' }];
  assert.equal(acharCargo(cargos, 'vip').id, '1');
  assert.equal(acharCargo(cargos, '  VIP  ').id, '1');
  assert.equal(acharCargo(cargos, 'nao existe'), null);
});

test('garantir cargo reaproveita o que já existe em vez de criar outro igual', async () => {
  const chamadas = [];
  const buscar = async (url, init) => {
    chamadas.push(init.method + ' ' + url);
    return { ok: true, status: 200, json: async () => ([{ id: '9', name: 'vip' }]) };
  };
  const r = await garantirCargo('g1', 'VIP', { token: 't', buscar });
  assert.equal(r.ok, true);
  assert.equal(r.criado, false);
  assert.equal(r.cargo.id, '9');
  // Só listou; não criou nada.
  assert.equal(chamadas.length, 1);
  assert.ok(chamadas[0].startsWith('GET'));
});

test('garantir cargo cria quando não existe', async () => {
  const chamadas = [];
  const buscar = async (url, init) => {
    chamadas.push(init.method);
    if (init.method === 'GET') return { ok: true, status: 200, json: async () => ([]) };
    return { ok: true, status: 200, json: async () => ({ id: '77', name: 'Campeão' }) };
  };
  const r = await garantirCargo('g1', 'Campeão', { token: 't', buscar });
  assert.equal(r.criado, true);
  assert.equal(r.cargo.id, '77');
  assert.deepEqual(chamadas, ['GET', 'POST']);
});

test('DM abre o canal antes de escrever, e avisa quando a pessoa não aceita', async () => {
  const passos = [];
  const bom = async (url, init) => {
    passos.push(url);
    if (url.endsWith('/users/@me/channels')) return { ok: true, status: 200, json: async () => ({ id: 'dm1' }) };
    return { ok: true, status: 200, json: async () => ({ id: 'msg1' }) };
  };
  const r = await mandarDM('u1', 'parabéns', { token: 't', buscar: bom });
  assert.equal(r.ok, true);
  assert.ok(passos[0].endsWith('/users/@me/channels'));
  assert.ok(passos[1].endsWith('/channels/dm1/messages'));

  const fechado = async () => ({ ok: false, status: 403, json: async () => ({ message: 'Cannot send messages to this user' }) });
  const bloqueado = await mandarDM('u1', 'oi', { token: 't', buscar: fechado });
  assert.equal(bloqueado.ok, false);
});

test('mensagem no canal é cortada em 2000 e não marca ninguém', async () => {
  let corpo;
  await mandarNoCanal('c1', 'x'.repeat(2500), {
    token: 't',
    buscar: async (url, init) => { corpo = JSON.parse(init.body); return { ok: true, status: 200, json: async () => ({}) }; },
  });
  assert.equal(corpo.content.length, 2000);
  assert.deepEqual(corpo.allowed_mentions, { parse: [] });
  const semCanal = await mandarNoCanal('', 'oi', { token: 't' });
  assert.equal(semCanal.ok, false);
});

test('ler comando entende servidor e DM', () => {
  const noServidor = lerComando({
    data: { name: 'entrar', options: [{ name: 'numero', value: 7 }] },
    guild_id: 'g1', channel_id: 'c1',
    member: { user: { id: 'u1', username: 'jose' }, roles: ['r1'], permissions: '8' },
  });
  assert.equal(noServidor.nome, 'entrar');
  assert.deepEqual(noServidor.opcoes, { numero: 7 });
  assert.equal(noServidor.usuario.id, 'u1');
  const naDm = lerComando({ data: { name: 'premios' }, user: { id: 'u2' } });
  assert.equal(naDm.usuario.id, 'u2');
  assert.equal(naDm.guilda, '');
});

test('só quem é administrador do servidor passa na checagem', () => {
  assert.equal(ehAdminDoServidor({ member: { permissions: '8' } }), true);
  assert.equal(ehAdminDoServidor({ member: { permissions: '2147483647' } }), true);
  assert.equal(ehAdminDoServidor({ member: { permissions: '1024' } }), false);
  assert.equal(ehAdminDoServidor({}), false);
});
