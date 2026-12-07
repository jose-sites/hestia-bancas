import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { dynamicsRequest, prepareDynamics } from '../backend/dynamics.js';
import { sha256, simulateGame } from '../docs/dynamics-engine.js';

const admin = { id:'1', name:'Hestia', login:'hestiafps_', admin:true };
const viewer = { id:'2', name:'Pessoa', login:'pessoa', avatar:'', admin:false };
const other = { id:'3', name:'Outro', login:'outro', avatar:'', admin:false };
function database() {
  const db = new DatabaseSync(':memory:');
  const sql = { exec(query,...params) {
    const statement = db.prepare(query);
    if (/^SELECT\b/i.test(query)) return { toArray:()=>statement.all(...params) };
    statement.run(...params);
    return { toArray:()=>[] };
  } };
  prepareDynamics(sql);
  return { db, sql };
}
const options = { type:'open',gameId:'corrida-tigres',minutes:5,duration:15,maxPeople:100,winCount:1,
  prize:{ type:'none',description:'',amountCents:0 } };

test('inscrição gratuita pelo site é única por conta e resultados ficam ocultos durante a partida', async () => {
  const { db,sql } = database();
  try {
    await assert.rejects(dynamicsRequest(sql, options, viewer), /administradora/);
    const opened = await dynamicsRequest(sql, options, admin);
    assert.match(opened.current.commitment, /^[a-f\d]{64}$/);
    assert.equal(opened.current.serverSeed, null);
    await assert.rejects(dynamicsRequest(sql, { type:'join' }, null), /Twitch/);
    await dynamicsRequest(sql, { type:'join' }, viewer);
    const joined = await dynamicsRequest(sql, { type:'join' }, viewer);
    assert.equal(joined.current.participants.length, 1);
    assert.equal(joined.current.joined, true);
    const starting = dynamicsRequest(sql, { type:'start' }, admin);
    await assert.rejects(dynamicsRequest(sql, { type:'join' }, other), /encerradas/);
    const running = await starting;
    assert.equal(running.current.phase, 'running');
    assert.deepEqual(running.current.winners, []);
    assert.equal(running.current.serverSeed, null);
    assert.equal(running.current.frames.length <= 1, true);
    assert.notEqual(running.current.participants[0].id, viewer.id);
    const finished = await dynamicsRequest(sql, null, null, Date.now() + 16000);
    assert.equal(finished.current.phase, 'finished');
    assert.equal(finished.current.commitment, await sha256(finished.current.serverSeed));
    assert.equal(finished.current.winners[0].name, viewer.name);
    const replay = await simulateGame('corrida-tigres', finished.current.participants,
      finished.current.serverSeed, finished.current.clientSeed);
    assert.deepEqual(replay.frames.slice(-2), finished.current.frames);
    assert.equal(replay.ranking[0], finished.current.winners[0].id);
  } finally { db.close(); }
});

test('não abre duas dinâmicas ao mesmo tempo; cancelamento registra motivo e permite próxima', async () => {
  const { db,sql } = database();
  try {
    await dynamicsRequest(sql, options, admin);
    await assert.rejects(dynamicsRequest(sql, options, admin), /Encerre/);
    await assert.rejects(dynamicsRequest(sql, { type:'cancel',reason:'' }, admin), /motivo/);
    const cancelled = await dynamicsRequest(sql, { type:'cancel',reason:'Falha técnica' }, admin);
    assert.equal(cancelled.current.phase, 'cancelled');
    assert.equal(cancelled.current.cancelReason, 'Falha técnica');
    assert.equal(cancelled.current.commitment, await sha256(cancelled.current.serverSeed));
    const next = await dynamicsRequest(sql, options, admin);
    assert.notEqual(next.current.commitment, cancelled.current.commitment);
  } finally { db.close(); }
});

test('resgate Pix pertence ao vencedor, expira em 24h e não permite marcar pago duas vezes', async () => {
  const { db, sql } = database();
  try {
    await dynamicsRequest(sql,{ ...options, prize:{ type:'pix',description:'Banca R$20',amountCents:2000 } },admin);
    await dynamicsRequest(sql,{ type:'join' },viewer);
    await dynamicsRequest(sql,{ type:'start' },admin);
    const future = Date.now()+16000;
    const publicState = await dynamicsRequest(sql,null,null,future);
    assert.equal(publicState.claims.length,0);
    const otherState = await dynamicsRequest(sql,null,other,future);
    assert.equal(otherState.claims.length,0);
    const winner = await dynamicsRequest(sql,null,viewer,future);
    const [claim] = winner.claims;
    assert.equal(claim.status,'awaiting_data');
    assert.equal(claim.prize.amountCents,2000);
    assert.equal(claim.deadlineAt,publicState.current.endsAt+24*3600000);
    await assert.rejects(dynamicsRequest(sql,{type:'submitClaim',id:claim.id,kind:'pix',encryptedDetails:'encrypted'},other,future),/não pertence/);
    const sent = await dynamicsRequest(sql,{type:'submitClaim',id:claim.id,kind:'pix',encryptedDetails:'encrypted'},viewer,future);
    assert.equal(sent.claims[0].status,'pending');
    assert.equal((await dynamicsRequest(sql,null,viewer,future+25*3600000)).claims[0].status,'pending');
    await assert.rejects(dynamicsRequest(sql,{type:'markPaid',id:claim.id},viewer),/administradora/);
    const paid = await dynamicsRequest(sql,{type:'markPaid',id:claim.id},admin);
    assert.equal(paid.claims[0].status,'paid');
    await assert.rejects(dynamicsRequest(sql,{type:'markPaid',id:claim.id},admin),/Aguardando dados/);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM dynamic_audit WHERE claim_id=?').get(claim.id).n,2);
  } finally { db.close(); }
});

test('sem dados após 24 horas, expira e só admin pode reabrir com justificativa', async () => {
  const { db,sql } = database();
  try {
    await dynamicsRequest(sql,{ ...options, prize:{ type:'pix',description:'Banca',amountCents:1000 } },admin);
    await dynamicsRequest(sql,{type:'join'},viewer);
    await dynamicsRequest(sql,{type:'start'},admin);
    const after = Date.now()+25*3600000;
    const expired = await dynamicsRequest(sql,null,viewer,after);
    const claim = expired.claims[0];
    assert.equal(claim.status,'expired');
    await assert.rejects(dynamicsRequest(sql,{type:'submitClaim',id:claim.id,kind:'pix',encryptedDetails:'encrypted'},viewer,after),/já foi/);
    await assert.rejects(dynamicsRequest(sql,{type:'reopenClaim',id:claim.id},admin),/justificativa/);
    const opened = await dynamicsRequest(sql,{type:'reopenClaim',id:claim.id,reason:'Falha no acesso'},admin,after);
    assert.equal(opened.claims[0].status,'awaiting_data');
    assert.equal(opened.claims[0].deadlineAt,after+24*3600000);
  } finally { db.close(); }
});

test('Analytics separa visualizações e sessões estimadas sem expor visitas ao público', async () => {
  const {db,sql}=database();
  try {
    const visitId=crypto.randomUUID(),eventId=crypto.randomUUID();
    const track={type:'track',event:'page_view',page:'inicio',visitId,eventId,source:'twitch'};
    await dynamicsRequest(sql,track,null);
    await dynamicsRequest(sql,track,null); // entrega repetida do mesmo evento
    await dynamicsRequest(sql,{...track,eventId:crypto.randomUUID()},null);
    const publicView=await dynamicsRequest(sql,null,null);
    assert.equal(publicView.analytics,undefined);
    const adminView=await dynamicsRequest(sql,null,admin);
    assert.equal(adminView.analytics.pageViews,2);
    assert.equal(adminView.analytics.estimatedVisits,1);
    assert.equal(adminView.analytics.uniqueParticipants,0);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM dynamic_analytics WHERE source=?').get('twitch').n,2);
  } finally {db.close();}
});
