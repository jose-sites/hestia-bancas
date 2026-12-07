import test from 'node:test';
import assert from 'node:assert/strict';
import { pixKeyKind, pixPayload, validatePixPayload } from '../docs/pix.js';
import qrcode from '../docs/vendor/qrcode.mjs';

test('BR Code bate com o exemplo oficial do Banco Central, inclusive CRC16', () => {
  const code = pixPayload({ key: '123e4567-e12b-12d1-a456-426655440000', recipient: 'Fulano de Tal', city: 'BRASILIA' });
  assert.equal(code, '00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***63041D3D');
  assert.equal(validatePixPayload(code), true);
  assert.equal(validatePixPayload(code.slice(0, -1) + 'A'), false);
});

test('valida tipos de chave e nunca aceita um valor negativo ou sem recebedor', () => {
  assert.equal(pixKeyKind('contato@dominio.com'), 'email');
  assert.equal(pixKeyKind('+5511999999999'), 'telefone');
  assert.equal(pixKeyKind('11111111111'), null);
  assert.equal(pixKeyKind('52998224725'), 'cpf');
  assert.equal(pixKeyKind('foo'), null);
  assert.throws(() => pixPayload({ key: 'foo', recipient: 'Pessoa', city: 'SP' }), /Chave/);
  assert.throws(() => pixPayload({ key: 'contato@dominio.com', recipient: '', city: 'SP' }), /nome/);
  assert.throws(() => pixPayload({ key: 'contato@dominio.com', recipient: 'Pessoa', city: 'SP', amount: -1 }), /Valor/);
});

test('o BR Code com valor do prêmio vira QR com matriz escaneável', () => {
  const payload=pixPayload({key:'123e4567-e12b-12d1-a456-426655440000',recipient:'Fulano de Tal',city:'BRASILIA',amount:'20.00'});
  assert.equal(validatePixPayload(payload),true);
  assert.ok(payload.includes('540520.00'));
  const qr=qrcode(0,'M');qr.addData(payload);qr.make();
  assert.ok(qr.getModuleCount()>20);
  assert.equal(typeof qr.isDark(0,0),'boolean');
});
