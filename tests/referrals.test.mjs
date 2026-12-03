import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { Giro } from '../backend/worker.js';
import { parseReferralPhrase, validReferral } from '../docs/referrals.js';

const admin = { id: '12345', login: 'hestiafps_', name: 'Hestia', admin: true };
const referrer = { id: '400', login: 'wesha', name: 'Wesha' };
const viewer = id => ({ id, login: `pessoa${id}`, name: `Pessoa ${id}` });

function room() {
  const db = new DatabaseSync(':memory:');
  const sql = { exec(query, ...args) {
    const statement = db.prepare(query);
    if (/^SELECT\b/i.test(query)) return { toArray: () => statement.all(...args) };
    statement.run(...args);
    return { toArray: () => [] };
  } };
  const giro = new Giro({ storage: { sql } });
  const send = async (path, data) => giro.fetch(new Request(`https://internal/${path}`, { method: 'POST', body: JSON.stringify(data) }));
  return { send, db };
}

test('reconhece a frase de indicação sem confundir mensagens comuns', () => {
  assert.equal(parseReferralPhrase('vim pelo Wesha'), 'wesha');
  assert.equal(parseReferralPhrase('  Vim pela @Wesha! '), 'wesha');
  assert.equal(parseReferralPhrase('vim por @Wesha.'), 'wesha');
  assert.equal(parseReferralPhrase('olha @Wesha'), null);
  assert.equal(parseReferralPhrase('vim pelo @wesha e @outro'), null);
  assert.equal(parseReferralPhrase('vim pelo endereço@site.com'), null);
  assert.equal(validReferral(viewer('100'), referrer), true);
  assert.equal(validReferral(referrer, referrer), false);
});

test('conta cada conta Twitch uma vez, só no canal e sem autoindicação', async () => {
  const { send, db } = room();
  try {
    await send('chat-status', { status: 'enabled' });
    const chat = (eventId, person, target = referrer, channelId = admin.id) => send('chat-message', {
      eventId, chatterId: person.id, viewer: person, referrer: target,
      channelId, ownerId: admin.id, text: 'vim pelo @wesha', sentAt: Date.now(),
    });
    assert.equal((await chat('a', viewer('101'))).status, 200);
    assert.equal((await chat('b', viewer('101'))).status, 200);
    assert.equal((await chat('c', viewer('102'))).status, 200);
    assert.equal((await chat('d', referrer, referrer)).status, 200);
    assert.equal((await chat('e', viewer('103'), referrer, 'other')).status, 400);
    const publicState = await (await send('state', {})).json();
    assert.equal(publicState.referralRanking, undefined);
    assert.equal(publicState.referralRecords, undefined);
    const supporter = await (await send('state', { actor: referrer })).json();
    assert.equal(supporter.myReferralCount, 2);
    assert.equal(supporter.referralRecords, undefined);
    const adminState = await (await send('state', { actor: admin })).json();
    assert.equal(adminState.referralTotal, 2);
    assert.equal(adminState.referralRanking[0].login, 'wesha');
    assert.equal((await send('action', { action: { type: 'removeReferral', viewerId: '101' }, actor: viewer('101') })).status, 409);
    await send('action', { action: { type: 'removeReferral', viewerId: '101' }, actor: admin });
    assert.equal((await (await send('state', { actor: referrer })).json()).myReferralCount, 1);
    await send('action', { action: { type: 'setReferralsEnabled', enabled: false }, actor: admin });
    await chat('f', viewer('104'));
    assert.equal((await (await send('state', { actor: admin })).json()).referralTotal, 1);
  } finally { db.close(); }
});
