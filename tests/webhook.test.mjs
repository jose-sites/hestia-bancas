import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../backend/worker.js';

const enc = new TextEncoder();
const env = {
  SITE_URL: 'https://hestiafps.fun/',
  SESSION_SECRET: 'a-test-secret-of-at-least-32-characters',
  TWITCH_CLIENT_SECRET: 'test',
  TWITCH_CLIENT_ID: 'test',
  TWITCH_REDIRECT_URI: 'https://example.workers.dev/oauth/callback',
  TWITCH_OWNER_ID: '12345',
};
const received = [];
env.GIRO = { idFromName: () => 'room', get: () => ({ fetch: async (_url, init) => {
  received.push(JSON.parse(init.body));
  return Response.json({ ok: true });
} }) };

async function signed(payload, type = 'notification', tamper = false, date = new Date()) {
  const body = JSON.stringify(payload);
  const id = crypto.randomUUID();
  const timestamp = date.toISOString();
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(env.SESSION_SECRET + ':eventsub-v1'));
  const secret = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = Array.from(new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(id + timestamp + body))), b => b.toString(16).padStart(2, '0')).join('');
  return new Request('https://example.workers.dev/eventsub', { method: 'POST', headers: {
    'Twitch-Eventsub-Message-Id': id,
    'Twitch-Eventsub-Message-Timestamp': timestamp,
    'Twitch-Eventsub-Message-Type': type,
    'Twitch-Eventsub-Message-Signature': 'sha256=' + signature,
  }, body: tamper ? body + ' ' : body });
}

const subscription = { type: 'channel.chat.message', version: '1', condition: { broadcaster_user_id: '12345', user_id: '12345' } };
test('webhook exige HMAC válido, timestamp recente e canal correto', async () => {
  const payload = { subscription, event: { chatter_user_id: '54321', broadcaster_user_id: '12345', message_id: 'msg-1', message: { text: 'oi' } } };
  assert.equal((await worker.fetch(await signed(payload, 'notification', true), env)).status, 403);
  assert.equal((await worker.fetch(await signed(payload, 'notification', false, new Date(Date.now() - 700000)), env)).status, 403);
  assert.equal((await worker.fetch(await signed({ ...payload, event: { ...payload.event, broadcaster_user_id: '99999' } }), env)).status, 400);
  assert.equal((await worker.fetch(await signed(payload), env)).status, 204);
  assert.deepEqual(received.at(-1).chatterId, '54321');
  assert.equal(received.at(-1).text, 'oi');
  assert.equal(received.at(-1).ownerId, '12345');
  assert.equal(received.at(-1).action, undefined);
});

test('desafio da Twitch é devolvido somente depois de verificar assinatura', async () => {
  const payload = { subscription, challenge: 'desafio-unico' };
  const response = await worker.fetch(await signed(payload, 'webhook_callback_verification'), env);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), 'desafio-unico');
  assert.equal(received.at(-1).status, 'enabled');
});

test('login comum não pede acesso ao chat, ativação pede somente as duas permissões necessárias', async () => {
  const challenge = 'a'.repeat(64);
  const regular = await worker.fetch(new Request(`https://example.workers.dev/login?challenge=${challenge}`), env);
  const chat = await worker.fetch(new Request(`https://example.workers.dev/login?challenge=${challenge}&chat=1`), env);
  assert.equal(new URL(regular.headers.get('Location')).searchParams.get('scope'), '');
  assert.equal(new URL(chat.headers.get('Location')).searchParams.get('scope'), 'user:read:chat user:bot');
});

test('marcação real identifica o indicador sem nova consulta e ignora chat compartilhado', async () => {
  const event = { chatter_user_id: '54321', chatter_user_login: 'chegou', chatter_user_name: 'Chegou',
    broadcaster_user_id: '12345', message_id: 'msg-ref-1', message: { text: 'vim pelo @wesha',
      fragments: [{ type: 'mention', text: '@wesha', mention: { user_id: '67890', user_login: 'wesha', user_name: 'Wesha' } }] } };
  assert.equal((await worker.fetch(await signed({ subscription, event }), env)).status, 204);
  assert.deepEqual(received.at(-1).referrer, { id: '67890', login: 'wesha', name: 'Wesha' });
  assert.deepEqual(received.at(-1).viewer, { id: '54321', login: 'chegou', name: 'Chegou' });
  assert.equal((await worker.fetch(await signed({ subscription, event: { ...event, source_broadcaster_user_id: '99999' } }), env)).status, 204);
  assert.equal(received.at(-1).referrer, undefined);
});

test('frase sem arroba consulta a conta real na Twitch', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async url => {
    calls.push(String(url));
    if (String(url).includes('oauth2/token')) return Response.json({ access_token: 'app-token' });
    return Response.json({ data: [{ id: '67890', login: 'wesha', display_name: 'Wesha' }] });
  };
  try {
    const event = { chatter_user_id: '54321', chatter_user_login: 'chegou', chatter_user_name: 'Chegou',
      broadcaster_user_id: '12345', message_id: 'msg-ref-2', message: { text: 'vim pelo Wesha' } };
    assert.equal((await worker.fetch(await signed({ subscription, event }), env)).status, 204);
    assert.deepEqual(received.at(-1).referrer, { id: '67890', login: 'wesha', name: 'Wesha' });
    assert.equal(calls.length, 2);
    assert.ok(calls[1].includes('login=wesha'));
  } finally { globalThis.fetch = originalFetch; }
});

test('resgate Pix é validado e enviado ao banco apenas cifrado, nunca em texto puro', async () => {
  const secretKey=new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(env.SESSION_SECRET)));
  const key=await crypto.subtle.importKey('raw',secretKey,'AES-GCM',false,['encrypt']);
  const nonce=crypto.getRandomValues(new Uint8Array(12));
  const profile={ id:'54321',login:'pessoa',name:'Pessoa',sid:crypto.randomUUID(),exp:Date.now()+3600000 };
  const cipher=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv:nonce,
    additionalData:enc.encode('session-v2')},key,enc.encode(JSON.stringify(profile))));
  const url64=bytes=>Buffer.from(bytes).toString('base64url');
  const token=url64(nonce)+'.'+url64(cipher);
  const body={type:'submitClaim',id:'abc',details:{type:'pix',key:'123e4567-e12b-12d1-a456-426655440000',recipient:'Fulano de Tal',city:'BRASILIA'}};
  const request=()=>new Request('https://example.workers.dev/dynamics/action',{method:'POST',
    headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',Origin:'https://hestiafps.fun'},body:JSON.stringify(body)});
  assert.equal((await worker.fetch(request(),env)).status,200);
  const forwarded=received.at(-1);
  assert.equal(forwarded.dynamicAction.kind,'pix');
  assert.ok(forwarded.dynamicAction.encryptedDetails.length>40);
  assert.equal(forwarded.dynamicAction.details,undefined);
  assert.ok(!JSON.stringify(forwarded).includes('Fulano'));
  assert.ok(!JSON.stringify(forwarded).includes('123e4567'));
  body.details.key='chave-incorreta';
  assert.equal((await worker.fetch(request(),env)).status,400);
});
