const providers = new Map([
  ['gmail.com', 'Gmail'], ['googlemail.com', 'Gmail'],
  ['outlook.com', 'Outlook'], ['hotmail.com', 'Outlook'], ['hotmail.com.br', 'Outlook'],
  ['live.com', 'Outlook'], ['msn.com', 'Outlook'],
  ['yahoo.com', 'Yahoo'], ['yahoo.com.br', 'Yahoo'], ['ymail.com', 'Yahoo'],
  ['icloud.com', 'iCloud'], ['me.com', 'iCloud'], ['mac.com', 'iCloud'],
  ['proton.me', 'Proton Mail'], ['protonmail.com', 'Proton Mail'],
  ['aol.com', 'AOL'], ['uol.com.br', 'UOL'], ['bol.com.br', 'BOL'],
  ['terra.com.br', 'Terra'], ['gmx.com', 'GMX'], ['mail.com', 'Mail.com'],
  ['yandex.com', 'Yandex'], ['zoho.com', 'Zoho'], ['fastmail.com', 'Fastmail'],
]);

export function parseContactEmail(input) {
  const value = String(input ?? '').trim().normalize('NFC');
  if (value.length > 254 || /[\s\u0000-\u001f\u007f<>(),;:\\[\]]/u.test(value))
    throw new Error('Informe um e-mail válido, sem espaços.');
  const at = value.lastIndexOf('@');
  if (at < 1 || at !== value.indexOf('@')) throw new Error('Informe um e-mail válido.');
  const local = value.slice(0, at);
  const rawDomain = value.slice(at + 1);
  if (local.length > 64 || local.startsWith('.') || local.endsWith('.') || local.includes('..') ||
      !/^[\p{L}\p{N}!#$%&'*+/=?^_`{|}~.-]+$/u.test(local) ||
      !rawDomain || /[/%?#@:]/u.test(rawDomain)) throw new Error('Informe um e-mail válido.');
  let domain;
  try { domain = new URL('https://' + rawDomain).hostname.toLowerCase(); }
  catch { throw new Error('O domínio do e-mail é inválido.'); }
  const labels = domain.split('.');
  if (labels.length < 2 || labels.some(label => label.length < 1 || label.length > 63 ||
      !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/u.test(label)) ||
      labels.at(-1).length < 2 || domain.length > 253) throw new Error('O domínio do e-mail é inválido.');
  return { email: local + '@' + domain, provider: providers.get(domain) || 'Outro provedor', domain };
}
