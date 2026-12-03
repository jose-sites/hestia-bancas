// Só declarações explícitas contam. Mensagens casuais com @ não viram indicações.
export function parseReferralPhrase(text) {
  if (typeof text !== 'string' || text.length > 150) return null;
  const match = /^\s*vim\s+(?:pelo|pela|por|do|da)\s+@?([a-z0-9_]{1,25})\s*[.!?]?\s*$/iu.exec(text);
  return match ? match[1].toLowerCase() : null;
}

export function validReferral(viewer, referrer) {
  return Boolean(viewer && referrer && /^\d{1,24}$/.test(viewer.id) &&
    /^\d{1,24}$/.test(referrer.id) && viewer.id !== referrer.id &&
    /^[a-z0-9_]{1,25}$/i.test(viewer.login) &&
    /^[a-z0-9_]{1,25}$/i.test(referrer.login) &&
    typeof viewer.name === 'string' && viewer.name.length > 0 && viewer.name.length <= 64 &&
    typeof referrer.name === 'string' && referrer.name.length > 0 && referrer.name.length <= 64);
}
