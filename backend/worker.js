import { command, emptyState, snapshot } from '../docs/engine.js';

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const VERIFIER = /^[a-f0-9]{64}$/;
const OWNER_LOGIN = 'hestiafps_';
const SECURITY_HEADERS = {
  'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
};
const json = (value, status = 200) => Response.json(value, { status, headers: SECURITY_HEADERS });

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function readJson(request, limit) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type') || '')) {
    throw new RequestError(415, 'Envie os dados em formato JSON.');
  }
  if (Number(request.headers.get('Content-Length')) > limit) throw new RequestError(413, 'A solicitação é muito grande.');
  const reader = request.body?.getReader();
  if (!reader) throw new RequestError(400, 'Solicitação inválida.');
  const buffer = new Uint8Array(limit);
  let length = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (length + value.byteLength > limit) {
        await reader.cancel();
        throw new RequestError(413, 'A solicitação é muito grande.');
      }
      buffer.set(value, length);
      length += value.byteLength;
    }
    return JSON.parse(decoder.decode(buffer.subarray(0, length)));
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw new RequestError(400, 'Solicitação inválida.');
  }
}

function base64(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

function unbase64(text) {
  return Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
}

async function key(env) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(env.SESSION_SECRET));
  return crypto.subtle.importKey('raw', digest, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

async function challengeFor(verifier) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(verifier)));
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
}

async function seal(type, value, env) {
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, additionalData: encoder.encode(type) }, await key(env), encoder.encode(JSON.stringify(value)));
  return `${base64(nonce)}.${base64(new Uint8Array(ciphertext))}`;
}

async function unseal(type, token, env) {
  if (!token || token.length > 2400) return null;
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [nonce, cipher] = parts.map(unbase64);
    const bytes = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce, additionalData: encoder.encode(type) }, await key(env), cipher);
    const data = JSON.parse(decoder.decode(bytes));
    return data.exp > Date.now() ? data : null;
  } catch {
    return null;
  }
}

function redirect(url) {
  return new Response(null, { status: 302, headers: { ...SECURITY_HEADERS, Location: url } });
}

async function login(url, env) {
  const challenge = url.searchParams.get('challenge');
  if (!VERIFIER.test(challenge ?? '')) return json({ error: 'Sessão de login inválida.' }, 400);
  const authorize = new URL('https://id.twitch.tv/oauth2/authorize');
  authorize.search = new URLSearchParams({
    response_type: 'code', client_id: env.TWITCH_CLIENT_ID, redirect_uri: env.TWITCH_REDIRECT_URI,
    scope: '', state: await seal('oauth-v2', { challenge, id: crypto.randomUUID(), exp: Date.now() + 600000 }, env),
  });
  return redirect(authorize.href);
}

async function callback(url, env) {
  const oauth = await unseal('oauth-v2', url.searchParams.get('state'), env);
  const destination = new URL(env.SITE_URL);
  try {
    const code = url.searchParams.get('code');
    if (!code || !oauth) throw new Error();
    const exchange = await fetch('https://id.twitch.tv/oauth2/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: env.TWITCH_CLIENT_ID, client_secret: env.TWITCH_CLIENT_SECRET, code, grant_type: 'authorization_code', redirect_uri: env.TWITCH_REDIRECT_URI }),
    });
    if (!exchange.ok) throw new Error();
    const token = await exchange.json();
    const response = await fetch('https://api.twitch.tv/helix/users', { headers: { 'Client-ID': env.TWITCH_CLIENT_ID, Authorization: `Bearer ${token.access_token}` } });
    if (!response.ok) throw new Error();
    const [{ id, display_name, login, profile_image_url }] = (await response.json()).data;
    if (!/^\d{1,24}$/.test(id) || typeof login !== 'string' || !/^[a-z0-9_]{1,30}$/i.test(login) || typeof display_name !== 'string' || !display_name) throw new Error();
    const avatar = typeof profile_image_url === 'string' && /^https:\/\/[a-z0-9.-]+\.(?:jtvnw\.net|twitchcdn\.net)\//i.test(profile_image_url) ? profile_image_url.slice(0, 500) : '';
    const profile = { id, name: display_name.slice(0, 64), login, avatar };
    const ticket = await seal('login-ticket', { profile, challenge: oauth.challenge, id: oauth.id, exp: Date.now() + 90000 }, env);
    destination.hash = new URLSearchParams({ ticket }).toString();
  } catch {
    destination.hash = 'erro=login';
  }
  return redirect(destination.href);
}

function roomRequest(env, path, body) {
  const room = env.GIRO.get(env.GIRO.idFromName('giro-live'));
  return room.fetch('https://internal/' + path, { method: 'POST', body: JSON.stringify(body) });
}

async function redeem(request, env) {
  const input = await readJson(request, 4096);
  const { ticket, verifier } = input || {};
  const data = typeof ticket === 'string' ? await unseal('login-ticket', ticket, env) : null;
  if (!data || typeof verifier !== 'string' || !VERIFIER.test(verifier) || await challengeFor(verifier) !== data.challenge) {
    return json({ error: 'Login inválido ou expirado.' }, 401);
  }
  const used = await roomRequest(env, 'redeem', { id: data.id, exp: data.exp });
  if (!used.ok) return used;
  const session = await seal('session-v2', { ...data.profile, sid: crypto.randomUUID(), exp: Date.now() + 8 * 3600000 }, env);
  return json({ session });
}

async function handle(request, env, url) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
  if (request.method === 'GET' && url.pathname === '/login') return login(url, env);
  if (request.method === 'GET' && url.pathname === '/oauth/callback') return callback(url, env);
  if (request.method === 'POST' && url.pathname === '/session') return redeem(request, env);
  const mutation = url.pathname === '/action' && request.method === 'POST';
  const logout = url.pathname === '/logout' && request.method === 'POST';
  if (!mutation && !logout && !(url.pathname === '/state' && request.method === 'GET')) return json({ error: 'Endpoint indisponível.' }, 404);
  const token = request.headers.get('Authorization')?.match(/^Bearer (\S+)$/i)?.[1];
  const user = await unseal('session-v2', token, env);
  if ((token || mutation || logout) && !user) return json({ error: 'Entre com a Twitch para continuar.' }, 401);
  const actor = user ? {
    id: user.id, name: user.name, login: user.login, avatar: user.avatar,
    admin: user.id === env.TWITCH_OWNER_ID && user.login.toLowerCase() === OWNER_LOGIN,
    sessionId: user.sid, expires: user.exp,
  } : null;
  if (logout) return roomRequest(env, 'logout', { actor });
  if (!mutation) return roomRequest(env, 'state', { actor });
  const action = await readJson(request, 2048);
  if (!action || typeof action.type !== 'string') return json({ error: 'Ação inválida.' }, 400);
  return roomRequest(env, 'action', { action, actor });
}

export default {
  async fetch(request, env) {
    if (!env.SITE_URL || !env.SESSION_SECRET || env.SESSION_SECRET.length < 32 || !env.TWITCH_CLIENT_SECRET || !env.TWITCH_CLIENT_ID || !env.TWITCH_REDIRECT_URI || !/^\d+$/.test(env.TWITCH_OWNER_ID)) {
      return json({ error: 'O sorteio ao vivo ainda está sendo configurado.' }, 503);
    }
    const allowed = new URL(env.SITE_URL).origin;
    const origin = request.headers.get('Origin');
    if (origin && origin !== allowed) return json({ error: 'Origem não autorizada.' }, 403);
    let response;
    try { response = await handle(request, env, new URL(request.url)); }
    catch (error) {
      response = error instanceof RequestError ? json({ error: error.message }, error.status) : json({ error: 'Serviço indisponível. Tente novamente.' }, 500);
    }
    if (!origin) return response;
    const headers = new Headers(response.headers);
    headers.set('Access-Control-Allow-Origin', allowed);
    headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    headers.set('Vary', 'Origin');
    return new Response(response.body, { status: response.status, headers });
  },
};

export class Giro {
  constructor(ctx) {
    this.storage = ctx.storage;
    this.storage.sql.exec('CREATE TABLE IF NOT EXISTS room (id INTEGER PRIMARY KEY, value TEXT NOT NULL)');
    this.storage.sql.exec('CREATE TABLE IF NOT EXISTS session_marks (id TEXT PRIMARY KEY, expires INTEGER NOT NULL)');
    this.storage.sql.exec('CREATE INDEX IF NOT EXISTS session_marks_exp ON session_marks(expires)');
  }

  async fetch(request) {
    const { action, actor, id, exp } = await request.json();
    const path = new URL(request.url).pathname;
    const now = Date.now();
    const sql = this.storage.sql;
    if (path === '/redeem' || path === '/logout') {
      sql.exec('DELETE FROM session_marks WHERE expires <= ?', now);
      const key = path === '/redeem' ? 'ticket:' + id : 'session:' + actor.sessionId;
      if (path === '/redeem' && (exp <= now || sql.exec('SELECT id FROM session_marks WHERE id = ?', key).toArray().length)) {
        return json({ error: 'Login inválido ou expirado.' }, 401);
      }
      sql.exec('INSERT OR IGNORE INTO session_marks (id, expires) VALUES (?, ?)', key, path === '/redeem' ? exp : actor.expires);
      return json({ ok: true });
    }
    if (actor && sql.exec('SELECT id FROM session_marks WHERE id = ?', 'session:' + actor.sessionId).toArray().length) {
      return json({ error: 'Sua sessão terminou. Entre novamente.' }, 401);
    }
    const data = sql.exec('SELECT value FROM room WHERE id = 1').toArray()[0];
    const state = data ? JSON.parse(data.value) : emptyState();
    if (action) {
      try { command(state, action, actor, now); }
      catch (error) { return json({ error: error.message }, 409); }
      sql.exec('INSERT OR REPLACE INTO room (id, value) VALUES (1, ?)', JSON.stringify(state));
    }
    return json(snapshot(state, actor, now));
  }
}
