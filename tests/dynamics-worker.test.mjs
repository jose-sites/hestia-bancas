import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import worker,{ Giro } from '../backend/worker.js';
import { validatePixPayload } from '../docs/pix.js';

async function token(env,id,login,name) {
  const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(env.SESSION_SECRET)));
  const key=await crypto.subtle.importKey('raw',bytes,'AES-GCM',false,['encrypt']);
  const nonce=crypto.getRandomValues(new Uint8Array(12));
  const plain={id,login,name,sid:crypto.randomUUID(),exp:Date.now()+3600000};
  const cipher=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv:nonce,additionalData:new TextEncoder().encode('session-v2')},key,new TextEncoder().encode(JSON.stringify(plain))));
  return Buffer.from(nonce).toString('base64url')+'.'+Buffer.from(cipher).toString('base64url');
}

test('API completa mantém Pix cifrado e devolve detalhes apenas a vencedor e admin',async()=>{
  const db=new DatabaseSync(':memory:');
  const sql={exec(query,...params){const s=db.prepare(query);if(/^SELECT\b/i.test(query))return{toArray:()=>s.all(...params)};s.run(...params);return{toArray:()=>[]};}};
  const room=new Giro({storage:{sql}});
  const env={SITE_URL:'https://hestiafps.fun/',SESSION_SECRET:'only-test-secret-32-characters-long',
    TWITCH_CLIENT_SECRET:'test',TWITCH_CLIENT_ID:'test',TWITCH_REDIRECT_URI:'https://example.workers.dev/oauth/callback',TWITCH_OWNER_ID:'12345',
    GIRO:{idFromName:()=> 'room',get:()=>({fetch:(url,init)=>room.fetch(new Request(url,init))})}};
  const admin=await token(env,'12345','hestiafps_','Hestia');
  const winner=await token(env,'54321','pessoa','Pessoa');
  const other=await token(env,'45678','outra','Outra');
  const call=async(t,action)=>{
    const response=await worker.fetch(new Request('https://example.workers.dev/dynamics/'+(action?'action':'state'),{
      method:action?'POST':'GET',headers:{Origin:'https://hestiafps.fun',...(t?{Authorization:'Bearer '+t}:{}),...(action?{'Content-Type':'application/json'}:{})},
      body:action?JSON.stringify(action):undefined}),env);
    return {status:response.status,data:await response.json()};
  };
  try {
    let result=await call(admin,{type:'open',gameId:'corrida-tigres',minutes:5,duration:15,maxPeople:30,winCount:1,
      prize:{type:'pix',description:'R$20',amountCents:2000}});
    assert.equal(result.status,200);
    result=await call(winner,{type:'join'});assert.equal(result.status,200);
    result=await call(admin,{type:'start'});assert.equal(result.status,200);
    db.prepare('UPDATE dynamic_rounds SET ends_at=?').run(Date.now()-10);
    const publicState=await call(null);
    assert.equal(publicState.data.claims.length,0);
    assert.equal((await call(other)).data.claims.length,0);
    const earned=await call(winner);
    const claim=earned.data.claims[0];
    assert.equal(claim.details,undefined);
    const key='123e4567-e12b-12d1-a456-426655440000';
    const submitted=await call(winner,{type:'submitClaim',id:claim.id,details:{type:'pix',key,recipient:'Fulano de Tal',city:'BRASILIA'}});
    assert.equal(submitted.status,200);
    const persisted=db.prepare('SELECT private_cipher FROM dynamic_claims WHERE id=?').get(claim.id).private_cipher;
    assert.ok(!persisted.includes(key));
    assert.ok(!persisted.includes('Fulano'));
    const victimView=await call(other);
    assert.equal(victimView.data.claims.length,0);
    const adminView=await call(admin);
    assert.equal(adminView.data.claims[0].details.key,key);
    assert.equal(adminView.data.claims[0].details.code.includes('540520.00'),true);
    assert.equal(validatePixPayload(adminView.data.claims[0].details.code),true);
    assert.equal(adminView.data.claims[0].encryptedDetails,undefined);
    assert.equal((await call(admin,{type:'markPaid',id:claim.id})).data.claims[0].status,'paid');
    assert.equal((await call(admin,{type:'markPaid',id:claim.id})).status,409);
  } finally { db.close(); }
});
