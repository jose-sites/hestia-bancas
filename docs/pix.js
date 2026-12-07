// BR Code Pix estático, sem transmissão a terceiros. Formato conforme manual do Banco Central.
const clean = input => String(input ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-zA-Z0-9 .-]/g, '').trim();
const field = (id, value) => {
  if (!/^\d{2}$/.test(id) || value.length > 99) throw new Error('Campo BR Code inválido.');
  return id + String(value.length).padStart(2, '0') + value;
};
function documentDigits(key) {
  if (/^(\d)\1+$/.test(key)) return false;
  if (key.length === 11) {
    for (const size of [9, 10]) {
      const sum = [...key.slice(0, size)].reduce((total, digit, i) => total + Number(digit) * (size + 1 - i), 0);
      if (Number(key[size]) !== (sum * 10) % 11 % 10) return false;
    }
    return true;
  }
  if (key.length === 14) {
    for (const size of [12, 13]) {
      const weights = size === 12 ? [5,4,3,2,9,8,7,6,5,4,3,2] : [6,5,4,3,2,9,8,7,6,5,4,3,2];
      const sum = weights.reduce((total, weight, i) => total + Number(key[i]) * weight, 0);
      if (Number(key[size]) !== (sum % 11 < 2 ? 0 : 11 - sum % 11)) return false;
    }
    return true;
  }
  return false;
}

export function pixKeyKind(value) {
  const key = String(value ?? '').trim();
  if (/^\d{11}$/.test(key)) return documentDigits(key) ? 'cpf' : null;
  if (/^\d{14}$/.test(key)) return documentDigits(key) ? 'cnpj' : null;
  if (/^\+[1-9]\d{6,14}$/.test(key)) return 'telefone';
  if (/^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,253}$/.test(key)) return 'email';
  if (/^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i.test(key)) return 'aleatoria';
  return null;
}

export function crc16(text) {
  let crc = 0xffff;
  for (const byte of new TextEncoder().encode(text)) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = ((crc << 1) ^ (crc & 0x8000 ? 0x1021 : 0)) & 0xffff;
  }
  return crc.toString(16).padStart(4, '0').toUpperCase();
}

export function pixPayload({ key, recipient, city, amount = null, txid = '***' }) {
  key = String(key ?? '').trim();
  if (!pixKeyKind(key) || key.length > 77) throw new Error('Chave Pix inválida.');
  recipient = clean(recipient);
  city = clean(city);
  if (recipient.length < 1 || recipient.length > 25 || city.length < 1 || city.length > 15)
    throw new Error('Informe nome e cidade do recebedor (25 e 15 caracteres no máximo).');
  if (!/^(?:\*{3}|[a-zA-Z0-9]{1,25})$/.test(txid)) throw new Error('Identificador Pix inválido.');
  let value = '';
  if (amount !== null && amount !== '') {
    if (!/^(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?$/.test(String(amount)) || Number(amount) <= 0)
      throw new Error('Valor Pix inválido.');
    value = field('54', Number(amount).toFixed(2));
  }
  const merchant = field('00', 'br.gov.bcb.pix') + field('01', key);
  const body = field('00', '01') + field('26', merchant) + field('52', '0000') +
    field('53', '986') + value + field('58', 'BR') + field('59', recipient) +
    field('60', city) + field('62', field('05', txid)) + '6304';
  return body + crc16(body);
}

export function validatePixPayload(value) {
  if (typeof value !== 'string' || value.length < 70 || value.length > 512 ||
      !/^[\x20-\x7e]+$/.test(value) || !/6304[0-9a-fA-F]{4}$/.test(value)) return false;
  const body = value.slice(0, -4);
  if (crc16(body) !== value.slice(-4).toUpperCase()) return false;
  const parse = text => {
    const fields = new Map();
    for (let i = 0; i < text.length;) {
      if (!/^\d{4}$/.test(text.slice(i,i+4))) return null;
      const id=text.slice(i,i+2),size=Number(text.slice(i+2,i+4));
      i+=4;
      if (i+size>text.length || fields.has(id)) return null;
      fields.set(id,text.slice(i,i+size));i+=size;
    }
    return fields;
  };
  const outer=parse(value),merchant=outer && parse(outer.get('26') || ''),extra=outer && parse(outer.get('62') || '');
  return Boolean(outer && merchant && extra && outer.get('00')==='01' &&
    outer.get('53')==='986' && outer.get('58')==='BR' && /^\d{4}$/.test(outer.get('52') || '') &&
    outer.get('59') && outer.get('60') && outer.get('63')?.toUpperCase()===value.slice(-4).toUpperCase() &&
    merchant.get('00')==='br.gov.bcb.pix' && pixKeyKind(merchant.get('01')) && extra.get('05') &&
    (!outer.has('54') || /^\d+\.\d{2}$/.test(outer.get('54'))));
}
