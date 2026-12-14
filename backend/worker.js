import { captureEmailFromChat, clearHistory, command, confirmFromChat, emptyState, snapshot } from '../docs/engine.js';
import { parseReferralPhrase, validReferral } from '../docs/referrals.js';
import { bananaFromChat, dynamicsCommand, dynamicsSnapshot, settleDynamics } from '../docs/dynamics.js';
import { IA_PADRAO, MAX_CHAVES, PROVEDORES, estadoDasChaves, salvarChaves, salvarProvedores } from './ia.js';
import { assinaturaConfere, registrarComandos } from './discord.js';
import { listaDeComandos, responderInteracao } from './bot.js';
import { avisosPendentes } from './avisos.js';
import { narrar } from './narracao.js';
import { premiarNoDiscord } from './premiado.js';
import { COMPASSO, atualizarAoVivo, proximaEdicao } from './aovivo.js';
import {
  adicionarLuta, campeoes, criarBolao, estatisticas, fechar, marcarResultado,
  cartaoDoPalpite, editarBolao, palpitar, palpiteDe, placar as placarBolao, removerLuta, trocarCard,
} from './bolao.js';
import { confirmarCodigo, desvincular, discordDe, limparPendentes } from './vinculo.js';
import { mandarNoCanal } from './discord.js';
import { depoisDoResultado } from './faxina.js';
import { contarMensagem, perfilDe, ranking } from './perfil.js';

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

async function readRaw(request, limit) {
  const reader = request.body?.getReader();
  if (!reader) throw new RequestError(400, 'Evento inválido.');
  const buffer = new Uint8Array(limit);
  let length = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (length + value.byteLength > limit) { await reader.cancel(); throw new RequestError(413, 'Evento muito grande.'); }
    buffer.set(value, length);
    length += value.byteLength;
  }
  return decoder.decode(buffer.subarray(0, length));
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
    scope: url.searchParams.get('chat') === '1' ? 'user:read:chat user:bot' : '',
    state: await seal('oauth-v2', { challenge, chat: url.searchParams.get('chat') === '1', id: crypto.randomUUID(), exp: Date.now() + 600000 }, env),
  });
  return redirect(authorize.href);
}

async function webhookSecret(env) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(env.SESSION_SECRET + ':eventsub-v1')));
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
}

async function appToken(env, timeout = 10000) {
  const credentials = await fetch('https://id.twitch.tv/oauth2/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.TWITCH_CLIENT_ID, client_secret: env.TWITCH_CLIENT_SECRET, grant_type: 'client_credentials' }),
    signal: AbortSignal.timeout(timeout),
  });
  if (!credentials.ok) throw new Error('Não foi possível conectar o chat da Twitch.');
  const { access_token } = await credentials.json();
  return access_token;
}

async function subscribeChat(env) {
  const access_token = await appToken(env);
  const callback = new URL('/eventsub', env.TWITCH_REDIRECT_URI).href;
  const subscription = await fetch('https://api.twitch.tv/helix/eventsub/subscriptions', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'Client-Id': env.TWITCH_CLIENT_ID, Authorization: `Bearer ${access_token}` },
    body: JSON.stringify({ type: 'channel.chat.message', version: '1', condition: { broadcaster_user_id: env.TWITCH_OWNER_ID, user_id: env.TWITCH_OWNER_ID }, transport: { method: 'webhook', callback, secret: await webhookSecret(env) } }),
    signal: AbortSignal.timeout(10000),
  });
  if (!subscription.ok && subscription.status !== 409) throw new Error('A Twitch recusou a assinatura do chat.');
  return subscription.status;
}

async function referrerFromEvent(event, login, env) {
  // A marcação reconhecida pela Twitch já contém o ID real da conta.
  const mentions = Array.isArray(event.message?.fragments) ? event.message.fragments : [];
  const matched = mentions.find(f => f?.type === 'mention' && f.mention?.user_login?.toLowerCase() === login);
  if (matched && /^\d{1,24}$/.test(matched.mention.user_id || '')) {
    return { id: matched.mention.user_id, login, name: matched.mention.user_name || login };
  }
  // Quando a pessoa não usa @, confirma que o login existe antes de contar.
  try {
    const token = await appToken(env, 3000);
    const url = new URL('https://api.twitch.tv/helix/users');
    url.searchParams.set('login', login);
    const response = await fetch(url, { headers: { 'Client-ID': env.TWITCH_CLIENT_ID, Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(3000) });
    if (!response.ok) return null;
    const user = (await response.json()).data?.[0];
    if (user?.login?.toLowerCase() !== login) return null;
    return { id: user.id, login: user.login, name: user.display_name };
  } catch { return null; }
}

async function eventsub(request, env) {
  const id = request.headers.get('Twitch-Eventsub-Message-Id');
  const timestamp = request.headers.get('Twitch-Eventsub-Message-Timestamp');
  const signature = request.headers.get('Twitch-Eventsub-Message-Signature');
  const type = request.headers.get('Twitch-Eventsub-Message-Type');
  const sentAt = Date.parse(timestamp || '');
  if (!id || id.length > 200 || !Number.isFinite(sentAt) || Math.abs(Date.now() - sentAt) > 600000 ||
      !/^sha256=[a-f0-9]{64}$/i.test(signature || '') || Number(request.headers.get('Content-Length')) > 65536) {
    return json({ error: 'Evento inválido.' }, 403);
  }
  const body = await readRaw(request, 65536);
  const key = await crypto.subtle.importKey('raw', encoder.encode(await webhookSecret(env)), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  const received = Uint8Array.from(signature.slice(7).match(/../g), byte => parseInt(byte, 16));
  if (!await crypto.subtle.verify('HMAC', key, received, encoder.encode(id + timestamp + body))) return json({ error: 'Assinatura inválida.' }, 403);
  let payload;
  try { payload = JSON.parse(body); } catch { return json({ error: 'Evento inválido.' }, 400); }
  if (payload.subscription?.type !== 'channel.chat.message' || payload.subscription?.version !== '1' ||
      payload.subscription?.condition?.broadcaster_user_id !== env.TWITCH_OWNER_ID ||
      payload.subscription?.condition?.user_id !== env.TWITCH_OWNER_ID) return json({ error: 'Canal inválido.' }, 403);
  if (type === 'webhook_callback_verification') {
    if (typeof payload.challenge !== 'string' || payload.challenge.length > 500) return json({ error: 'Desafio inválido.' }, 400);
    await roomRequest(env, 'chat-status', { status: 'enabled' });
    return new Response(payload.challenge, { status: 200, headers: { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' } });
  }
  if (type === 'revocation') {
    await roomRequest(env, 'chat-status', { status: 'off' });
    return new Response(null, { status: 204 });
  }
  if (type !== 'notification' || !/^\d{1,24}$/.test(payload.event?.chatter_user_id || '') ||
      payload.event?.broadcaster_user_id !== env.TWITCH_OWNER_ID ||
      typeof payload.event?.message_id !== 'string') return json({ error: 'Mensagem inválida.' }, 400);
  const event = payload.event;
  const text = typeof event.message?.text === 'string' ? event.message.text.slice(0, 501) : '';
  const login = parseReferralPhrase(text);
  let viewer;
  let referrer;
  // Não atribui mensagens retransmitidas de outro canal no chat compartilhado.
  if (login && (!event.source_broadcaster_user_id || event.source_broadcaster_user_id === env.TWITCH_OWNER_ID)) {
    viewer = { id: event.chatter_user_id, login: event.chatter_user_login, name: event.chatter_user_name };
    referrer = await referrerFromEvent(event, login, env);
  }
  const response = await roomRequest(env, 'chat-message', { eventId: id, chatterId: payload.event.chatter_user_id,
    channelId: payload.event.broadcaster_user_id, sentAt, ownerId: env.TWITCH_OWNER_ID,
    text, viewer, referrer,
    // Vai em toda mensagem, não só quando tem indicação: é com isto que o
    // nível de quem acompanha é contado.
    quemFalou: {
      id: event.chatter_user_id,
      login: event.chatter_user_login,
      name: event.chatter_user_name,
    } });
  return response.ok ? new Response(null, { status: 204 }) : response;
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
    let chat = '';
    if (oauth.chat) {
      if (id !== env.TWITCH_OWNER_ID || login.toLowerCase() !== OWNER_LOGIN ||
          !token.scope?.includes('user:read:chat') || !token.scope?.includes('user:bot')) throw new Error();
      try {
        await roomRequest(env, 'chat-status', { status: 'pending' });
        const status = await subscribeChat(env);
        if (status === 409) await roomRequest(env, 'chat-status', { status: 'enabled' });
        chat = 'pending';
      } catch { await roomRequest(env, 'chat-status', { status: 'off' }); chat = 'error'; }
    }
    const ticket = await seal('login-ticket', { profile, challenge: oauth.challenge, id: oauth.id, exp: Date.now() + 90000 }, env);
    destination.hash = new URLSearchParams({ ticket, ...(chat ? { chat } : {}) }).toString();
  } catch {
    destination.hash = 'erro=login';
  }
  return redirect(destination.href);
}

// Posta no canal o que mudou desde a última vez. Falha de rede aqui não pode
// atrapalhar a resposta do site: o aviso é extra, a roleta é o principal.
async function soltarAvisos(state) {
  const canal = state.discord?.canalAvisos;
  const token = state.discord?.token;
  if (!canal || !token) return false;
  const lista = avisosPendentes(state).slice(0, 4);
  if (!lista.length) return false;
  for (const aviso of lista) {
    // Narração entra como campo do pódio. Falhar aqui não pode custar o
    // aviso, que é a parte que importa.
    if (aviso.narraCorrida && state.dynamics) {
      try {
        const { texto, fonte } = await narrar(state, state.dynamics);
        if (texto) {
          state.dynamics.narracao = { texto, fonte, em: Date.now() };
          aviso.embeds[0].fields = [
            ...(aviso.embeds[0].fields || []),
            { name: 'Como foi', value: texto },
          ];
        }
      } catch { /* pódio sai sem narração */ }
    }
    try {
      await mandarNoCanal(canal, aviso.conteudo || '', {
        token, extra: { embeds: aviso.embeds },
      });
    } catch { /* o aviso é extra; a rodada segue sem ele */ }
  }
  return true;
}

// Ações ia:* do painel. Só a apresentadora mexe nisto, e a chave em si nunca
// sai deste Worker: o painel manda a chave nova e recebe de volta só a máscara.
async function comandoBolao(state, action, actor, now) {
  // Palpitar é para qualquer um que entrou. O resto é só da Hestia.
  if (action.type === 'bolao:palpitar') {
    const { erro, palpite, completo } = palpitar(state.bolao, actor, action.escolhas, now);
    if (erro) throw new Error(erro);
    // O cartão vai para o canal na hora. Falhar aqui não pode custar o
    // palpite, que já está gravado.
    const canal = state.bolao.canal;
    if (canal && state.discord?.token) {
      try {
        await mandarNoCanal(canal, '', {
          token: state.discord.token,
          extra: cartaoDoPalpite(state.bolao, palpite, {
            site: state.siteUrl,
            discordId: discordDe(state, actor.id),
          }),
        });
      } catch { /* o palpite vale mesmo sem o cartão */ }
    }
    return { palpite, completo };
  }
  if (!actor?.admin) throw new Error('Só a Hestia mexe no bolão.');

  if (action.type === 'bolao:criar') {
    state.bolao = criarBolao(action, now);
    return state.bolao;
  }
  if (action.type === 'bolao:apagar') { state.bolao = null; return true; }

  const b = state.bolao;
  if (!b) throw new Error('Não há bolão aberto.');
  const passos = {
    'bolao:luta': () => adicionarLuta(b, action),
    'bolao:card': () => trocarCard(b, action.texto),
    'bolao:editar': () => editarBolao(b, action),
    'bolao:canal': () => { b.canal = String(action.canal || '').replace(/\D/g, '').slice(0, 25); return { ok: true }; },
    'bolao:tirarluta': () => removerLuta(b, action.lutaId),
    'bolao:resultado': () => marcarResultado(b, action.lutaId, action.resultado),
    'bolao:fechar': () => fechar(b, action.fechado !== false),
  };
  const passo = passos[action.type];
  if (!passo) throw new Error('Ação de bolão desconhecida.');
  const r = passo();
  if (r?.erro) throw new Error(r.erro);

  // Luta decidida: apaga do canal o cartão de quem caiu e anuncia quem
  // sobrou. Falhar aqui não pode desfazer o resultado, que já está gravado.
  if (action.type === 'bolao:resultado' && r?.luta?.resultado) {
    try { await depoisDoResultado(state, r.luta); }
    catch { /* o resultado vale mesmo sem a faxina */ }
  }
  return r;
}

function comandoVinculo(state, action, actor, now) {
  if (!actor?.id) throw new Error('Entre com a Twitch para continuar.');
  if (action.type === 'vinculo:confirmar') {
    const { erro, vinculo } = confirmarCodigo(state, action.codigo, actor, now);
    if (erro) throw new Error(erro);
    return vinculo;
  }
  if (action.type === 'vinculo:remover') {
    // A pessoa só desfaz o próprio vínculo. A Hestia pode desfazer de outra
    // conta, que é o caminho de quando alguém perde o acesso ao Discord.
    const alvo = actor.admin && action.twitchId ? String(action.twitchId) : actor.id;
    const { erro } = desvincular(state, { twitchId: alvo });
    if (erro) throw new Error(erro);
    return true;
  }
  throw new Error('Ação de vínculo desconhecida.');
}

function comandoIA(state, action, actor) {
  if (!actor?.admin) throw new Error('Esta ação é exclusiva do apresentador.');
  if (action.type === 'ia:chaves') {
    if (!Array.isArray(action.chaves)) throw new Error('Envie a lista de chaves.');
    if (Array.isArray(action.provedores)) salvarProvedores(state, action.provedores);
    return salvarChaves(state, action.chaves);
  }
  if (action.type === 'ia:config') {
    const endpoint = String(action.endpoint ?? IA_PADRAO.endpoint).trim();
    // Precisa ser https: a chave viaja no cabeçalho da chamada.
    if (!/^https:\/\/\S+$/.test(endpoint) || endpoint.length > 300) {
      throw new Error('O endereço da API precisa começar com https://.');
    }
    const modelo = String(action.modelo ?? IA_PADRAO.modelo).trim();
    if (!modelo || modelo.length > 80) throw new Error('Informe o nome do modelo.');
    state.iaConfig = { ...(state.iaConfig || {}), endpoint, modelo };
    return state.iaConfig;
  }
  throw new Error('Ação de IA desconhecida.');
}

// Credenciais do bot. Mesma regra das chaves de IA: entram, não saem. O
// painel recebe de volta só se está preenchido ou não.
async function comandoBot(state, action, actor) {
  if (!actor?.admin) throw new Error('Esta ação é exclusiva do apresentador.');
  // Manda a lista de comandos para o Discord. Ele troca tudo pelo que for
  // enviado, então o que está no código é o que passa a existir lá.
  if (action.type === 'bot:comandos') {
    const d = state.discord || {};
    if (!d.appId || !d.token) throw new Error('Preencha o ID do aplicativo e o token primeiro.');
    const r = await registrarComandos(d.appId, listaDeComandos(), { token: d.token });
    if (!r.ok) throw new Error('O Discord recusou: ' + r.erro);
    state.discord.comandosEm = Date.now();
    return estadoDoBot(state);
  }
  if (action.type !== 'bot:config') throw new Error('Ação do bot desconhecida.');
  const atual = state.discord || {};
  const limpa = (valor, antigo, nome, formato) => {
    if (valor === undefined || valor === null) return antigo || '';
    const texto = String(valor).trim();
    if (!texto || texto.startsWith('••••')) return antigo || '';
    if (texto === '-') return '';
    if (texto.length > 200 || /\s/.test(texto)) throw new Error(nome + ': formato inválido.');
    if (formato && !formato.test(texto)) throw new Error(nome + ': formato inválido.');
    return texto;
  };
  state.discord = {
    appId: limpa(action.appId, atual.appId, 'ID do aplicativo', /^\d{5,25}$/),
    publicKey: limpa(action.publicKey, atual.publicKey, 'Chave pública', /^[0-9a-fA-F]{64}$/),
    token: limpa(action.token, atual.token, 'Token do bot'),
    guildId: limpa(action.guildId, atual.guildId, 'ID do servidor', /^\d{5,25}$/),
    canalAvisos: limpa(action.canalAvisos, atual.canalAvisos, 'Canal de avisos', /^\d{5,25}$/),
  };
  return estadoDoBot(state);
}

// O que o painel vê: se cada campo está preenchido, nunca o valor.
function estadoDoBot(state) {
  const d = state.discord || {};
  return {
    appId: d.appId || '',
    guildId: d.guildId || '',
    canalAvisos: d.canalAvisos || '',
    comandosEm: d.comandosEm || 0,
    temChavePublica: Boolean(d.publicKey),
    temToken: Boolean(d.token),
    pronto: Boolean(d.appId && d.publicKey && d.token),
  };
}

// Interações do Discord. A assinatura é conferida antes de qualquer coisa:
// sem isso, quem descobrisse o endereço poderia fingir ser o Discord e mandar
// o bot dar cargo a quem quisesse.
async function discord(request, env) {
  const cru = await request.text();
  if (cru.length > 100000) return json({ error: 'Corpo grande demais.' }, 413);
  const chave = await roomRequest(env, 'discord-chave', {}).then(r => r.json()).catch(() => null);
  const publica = chave?.publicKey || '';
  if (!publica) return new Response('bot sem configuração', { status: 503 });
  const confere = await assinaturaConfere(
    cru,
    request.headers.get('x-signature-ed25519'),
    request.headers.get('x-signature-timestamp'),
    publica,
  );
  if (!confere) {
    // Marca para o diagnóstico: "o Discord chegou aqui mas a chave não bate"
    // é um problema bem diferente de "o Discord nunca chegou".
    await roomRequest(env, 'discord-marcar', { ruim: true }).catch(() => {});
    return new Response('assinatura inválida', { status: 401 });
  }
  let interacao;
  try { interacao = JSON.parse(cru); } catch { return new Response('corpo inválido', { status: 400 }); }
  await roomRequest(env, 'discord-marcar', {
    ruim: false,
    // O nome do comando é a pista que mais falta quando algo não acontece:
    // separa "o /corrida nunca chegou" de "chegou e não fez nada".
    comando: interacao?.data?.name || ('tipo ' + interacao?.type),
  }).catch(() => {});
  return roomRequest(env, 'discord-interacao', { interacao });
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
  if (request.method === 'GET' && url.pathname === '/discord/saude') {
    // Diagnóstico sem segredo: diz o que está preenchido e se o Discord já
    // conseguiu chegar até aqui. Sem isto, um bot que não responde não dá
    // nenhuma pista de onde está o problema.
    return roomRequest(env, 'discord-saude', {});
  }
  if (request.method === 'POST' && url.pathname === '/discord') return discord(request, env);
  if (request.method === 'POST' && url.pathname === '/eventsub') return eventsub(request, env);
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
  // A tela do OBS manda a chave da dinâmica para poder assistir sem sessão.
  const chaveObs = (url.searchParams.get('chave') || '').slice(0, 64);
  if (!mutation) return roomRequest(env, 'state', { actor, chaveObs });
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

// Quando a sala precisa acordar sozinha. Pega o prazo mais perto entre o fim
// da fase da corrida e a próxima edição da mensagem ao vivo. Zero quer dizer
// que não há nada a fazer e o despertador pode ficar desligado.
function quandoAcordar(state, now) {
  const prazos = [];
  const dyn = state.dynamics;
  if (dyn?.phase === 'running' && dyn.corrida?.fim) prazos.push(dyn.corrida.fim);
  const edicao = proximaEdicao(state);
  if (edicao) prazos.push(edicao);
  if (!prazos.length) return 0;
  // Nunca antes de meio segundo: alarme no passado vira laço apertado.
  return Math.max(now + 500, Math.min(...prazos));
}

export class Giro {
  constructor(ctx) {
    this.storage = ctx.storage;
    this.storage.sql.exec('CREATE TABLE IF NOT EXISTS room (id INTEGER PRIMARY KEY, value TEXT NOT NULL)');
    this.storage.sql.exec('CREATE TABLE IF NOT EXISTS session_marks (id TEXT PRIMARY KEY, expires INTEGER NOT NULL)');
    this.storage.sql.exec('CREATE INDEX IF NOT EXISTS session_marks_exp ON session_marks(expires)');
    this.storage.sql.exec('CREATE TABLE IF NOT EXISTS referrals (viewer_id TEXT PRIMARY KEY, viewer_login TEXT NOT NULL, viewer_name TEXT NOT NULL, referrer_id TEXT NOT NULL, referrer_login TEXT NOT NULL, referrer_name TEXT NOT NULL, created_at INTEGER NOT NULL)');
    this.storage.sql.exec('CREATE INDEX IF NOT EXISTS referrals_referrer ON referrals(referrer_id)');
  }

  // Marca o despertador para o próximo prazo. setAlarm troca o anterior, então
  // chamar isto a cada gravação mantém sempre um só alarme pendente.
  async agendar(state, now = Date.now()) {
    if (!this.storage.setAlarm) return 0;
    const quando = quandoAcordar(state, now);
    try {
      if (!quando) {
        const atual = await this.storage.getAlarm?.();
        if (atual) await this.storage.deleteAlarm?.();
        return 0;
      }
      await this.storage.setAlarm(quando);
      return quando;
    } catch {
      // Sem despertador a sala volta a andar só quando alguém a procura, que
      // é como era antes. Não é motivo para derrubar o pedido em curso.
      return 0;
    }
  }

  // A sala acordando sozinha: avança a corrida, solta os avisos, reescreve a
  // mensagem ao vivo e remarca o próximo toque.
  async alarm() {
    const sql = this.storage.sql;
    const now = Date.now();
    const guardado = sql.exec('SELECT value FROM room WHERE id = 1').toArray()[0]?.value;
    if (!guardado) return;
    let state;
    try { state = JSON.parse(guardado); } catch { return; }

    const andou = settleDynamics(state, now);
    let avisou = false;
    try { avisou = await soltarAvisos(state); } catch { /* aviso é extra */ }
    let editou = false;
    try { editou = (await atualizarAoVivo(state, { agora: now })).feito === true; }
    catch { /* a transmissão é extra; a corrida andou de qualquer jeito */ }

    if (andou || avisou || editou) {
      sql.exec('INSERT OR REPLACE INTO room (id, value) VALUES (1, ?)', JSON.stringify(state));
    }
    await this.agendar(state, now);
  }

  async fetch(request) {
    const corpo = await request.json();
    const { action, actor, chaveObs, id, exp, status, eventId, chatterId, channelId, sentAt, ownerId, text, viewer, referrer } = corpo;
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
    // Limpeza única dos resultados anteriores, solicitada pela administradora.
    if (state.historyResetVersion !== 1) {
      try {
        clearHistory(state, now);
        state.historyResetVersion = 1;
        sql.exec('INSERT OR REPLACE INTO room (id, value) VALUES (1, ?)', JSON.stringify(state));
      } catch (error) {
        if (state.round?.phase !== 'prizeSpin') throw error;
      }
    }
    // A chave pública do bot, para o Worker conferir a assinatura. É pública
    // por definição: serve só para verificar, nunca para assinar.
    if (path === '/discord-chave') {
      return json({ publicKey: state.discord?.publicKey || '' });
    }
    if (path === '/discord-saude') {
      const d = state.discord || {};
      return json({
        temAppId: Boolean(d.appId),
        temChavePublica: Boolean(d.publicKey),
        temToken: Boolean(d.token),
        temServidor: Boolean(d.guildId),
        canalAvisos: Boolean(d.canalAvisos),
        comandosRegistradosEm: d.comandosEm || 0,
        ultimaInteracao: d.ultimaInteracao || 0,
        ultimaAssinaturaRuim: d.assinaturaRuimEm || 0,
        interacoes: d.contaInteracoes || 0,
        // Daqui para baixo é para responder de longe "a corrida está passando
        // no Discord?". Sem isto só dá para saber abrindo o Discord dele.
        ultimoComando: d.ultimoComando || '',
        corrida: (() => {
          const dyn = state.dynamics;
          if (!dyn) return { existe: false };
          return {
            existe: true, jogo: dyn.game, fase: dyn.phase,
            volta: dyn.corrida?.volta || 0,
            faseDaVolta: dyn.corrida?.fase || '',
            naPista: (dyn.players || []).length,
            fimDaFase: dyn.corrida?.fim || 0,
          };
        })(),
        aoVivo: {
          aberta: Boolean(state.aoVivo?.mensagem),
          canal: state.aoVivo?.canal || '',
          proximaEdicao: state.aoVivo?.proximo || 0,
        },
        despertador: await (this.storage.getAlarm?.() ?? Promise.resolve(null)) || 0,
        agora: now,
      });
    }
    if (path === '/discord-marcar') {
      state.discord ||= {};
      if (corpo.comando) state.discord.ultimoComando = String(corpo.comando).slice(0, 40);
      if (corpo.ruim) state.discord.assinaturaRuimEm = now;
      else {
        state.discord.ultimaInteracao = now;
        state.discord.contaInteracoes = (state.discord.contaInteracoes || 0) + 1;
      }
      sql.exec('INSERT OR REPLACE INTO room (id, value) VALUES (1, ?)', JSON.stringify(state));
      return json({ ok: true });
    }
    if (path === '/discord-interacao') {
      settleDynamics(state, now);
      const resposta = await responderInteracao(state, corpo.interacao || {});
      sql.exec('INSERT OR REPLACE INTO room (id, value) VALUES (1, ?)', JSON.stringify(state));
      return resposta;
    }
    if (path === '/chat-status') {
      if (!['off', 'pending', 'enabled'].includes(status)) return json({ error: 'Estado inválido.' }, 400);
      state.chatStatus = status;
      sql.exec('INSERT OR REPLACE INTO room (id, value) VALUES (1, ?)', JSON.stringify(state));
      return json({ ok: true });
    }
    if (path === '/chat-message') {
      if (!eventId || eventId.length > 200 || !/^\d{1,24}$/.test(chatterId || '') ||
          !/^\d{1,24}$/.test(channelId || '') || !Number.isFinite(sentAt) ||
          channelId !== ownerId) return json({ error: 'Evento inválido.' }, 400);
      sql.exec('DELETE FROM session_marks WHERE expires <= ?', now);
      const key = 'event:' + eventId;
      if (sql.exec('SELECT id FROM session_marks WHERE id = ?', key).toArray().length) return json({ ok: true, duplicate: true });
      sql.exec('INSERT INTO session_marks (id, expires) VALUES (?, ?)', key, now + 600000);
      // Depois da trava de evento repetido: a Twitch reenvia o mesmo evento
      // quando não recebe o 204, e isso contaria mensagem a mais.
      const contou = corpo.quemFalou?.id === chatterId
        ? Boolean(contarMensagem(state, corpo.quemFalou, now)) : false;
      const confirmed = confirmFromChat(state, chatterId, channelId, sentAt, ownerId, now);
      const captured = captureEmailFromChat(state, chatterId, channelId, text, ownerId, now);
      // "!banana 7" no chat vale o mesmo que o botão do site. O resultado do
      // settle conta para gravar: ele pode ter fechado uma volta ou eliminado
      // alguém, e essa mudança se perdia quando a mensagem não fazia mais nada.
      const avancou = settleDynamics(state, now);
      const banana = bananaFromChat(state, chatterId, text, now);
      if (state.chatStatus === 'enabled' && state.referralsEnabled !== false &&
          viewer?.id === chatterId && validReferral(viewer, referrer)) {
        sql.exec('INSERT OR IGNORE INTO referrals (viewer_id, viewer_login, viewer_name, referrer_id, referrer_login, referrer_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
          viewer.id, viewer.login.toLowerCase(), viewer.name, referrer.id, referrer.login.toLowerCase(), referrer.name, now);
      }
      if (confirmed || captured || banana || avancou || contou) sql.exec('INSERT OR REPLACE INTO room (id, value) VALUES (1, ?)', JSON.stringify(state));
      return json({ ok: true, confirmed, captured, banana });
    }
    // Ações das dinâmicas usam o prefixo dyn: e vão para o motor próprio.
    const dinamica = action && typeof action.type === 'string' && action.type.startsWith('dyn:');
    // As da IA usam ia: e ficam só aqui no Worker. Elas mexem em chave de API,
    // que não pode nem passar perto do motor compartilhado com o navegador.
    const daIA = action && typeof action.type === 'string' && action.type.startsWith('ia:');
    const doBot = action && typeof action.type === 'string' && action.type.startsWith('bot:');
    const doVinculo = action && typeof action.type === 'string' && action.type.startsWith('vinculo:');
    const doBolao = action && typeof action.type === 'string' && action.type.startsWith('bolao:');
    if (action) {
      try {
        if (doBot) await comandoBot(state, action, actor);
        else if (doVinculo) comandoVinculo(state, action, actor, now);
        else if (doBolao) await comandoBolao(state, action, actor, now);
        else if (daIA) comandoIA(state, action, actor);
        else if (dinamica) dynamicsCommand(state, action, actor, now);
        else command(state, action, actor, now);
      } catch (error) { return json({ error: error.message }, 409); }
      if (action.type === 'removeReferral') sql.exec('DELETE FROM referrals WHERE viewer_id = ?', action.viewerId);
      if (action.type === 'deliver') {
        const entrada = state.history.find(h => h.id === action.id);
        if (entrada?.delivered) {
          try { await premiarNoDiscord(state, entrada); }
          catch { /* a entrega já valeu; o cargo é extra */ }
        }
      }
      await soltarAvisos(state);
      sql.exec('INSERT OR REPLACE INTO room (id, value) VALUES (1, ?)', JSON.stringify(state));
    } else {
      // Prazos vencidos das mesas avançam na própria consulta, como o settle
      // das roletas. Os avisos saem junto, para o Discord acompanhar o que
      // muda sozinho, como o fim de uma corrida.
      const andou = settleDynamics(state, now);
      const avisou = await soltarAvisos(state);
      // Código de vínculo vencido sai aqui: senão ficaria valendo até alguém
      // tocar em /vincular, e a lista só cresceria.
      const antesDePendentes = Object.keys(state.vinculos?.pendentes || {}).length;
      limparPendentes(state, now);
      const limpou = antesDePendentes !== Object.keys(state.vinculos?.pendentes || {}).length;
      if (andou || avisou || limpou) sql.exec('INSERT OR REPLACE INTO room (id, value) VALUES (1, ?)', JSON.stringify(state));
    }
    await this.agendar(state, now);
    const view = snapshot(state, actor, now);
    view.dynamics = dynamicsSnapshot(state, actor, now, chaveObs || '');
    view.referralsEnabled = state.chatStatus === 'enabled' && state.referralsEnabled !== false;
    if (actor) {
      view.myReferralCount = sql.exec('SELECT COUNT(*) AS total FROM referrals WHERE referrer_id = ?', actor.id).toArray()[0]?.total || 0;
      const source = sql.exec('SELECT referrer_name, referrer_login FROM referrals WHERE viewer_id = ?', actor.id).toArray()[0];
      view.myReferrer = source ? { name: source.referrer_name, login: source.referrer_login } : null;
      if (state.bolao) {
        view.bolao = {
          id: state.bolao.id, titulo: state.bolao.titulo, quando: state.bolao.quando,
          premio: state.bolao.premio, aberto: state.bolao.aberto, canal: actor.admin ? (state.bolao.canal || '') : '',
          lutas: state.bolao.lutas.map(l => ({ id: l.id, n: l.n, a: l.a, c: l.c, resultado: l.resultado })),
          participantes: Object.keys(state.bolao.palpites).length,
          meuPalpite: palpiteDe(state.bolao, actor.id)?.escolhas || null,
        };
        if (actor.admin) {
          view.bolaoEstatisticas = estatisticas(state.bolao);
          view.bolaoPlacar = placarBolao(state.bolao).slice(0, 50);
          view.bolaoCampeoes = campeoes(state.bolao);
        }
      }
      view.perfil = perfilDe(state, actor);
      view.ranking = ranking(state, 10);
      const meuDiscord = discordDe(state, actor.id);
      view.meuVinculo = meuDiscord
        ? { ligado: true, nome: state.vinculos?.porTwitch?.[actor.id]?.discordNome || '' }
        : { ligado: false };
    }
    if (actor?.admin) {
      // Só a apresentadora vê o estado das chaves, e mesmo ela vê apenas os
      // quatro últimos caracteres: a chave inteira não sai do Worker.
      view.ia = {
        chaves: estadoDasChaves(state, now),
        config: { ...IA_PADRAO, ...(state.iaConfig || {}) },
        provedores: Object.entries(PROVEDORES).map(([id, p]) => ({ id, nome: p.nome, onde: p.onde })),
        ultimoErro: state.ia?.ultimoErro || '',
        max: MAX_CHAVES,
      };
      view.bot = estadoDoBot(state);
      view.referralsPaused = state.referralsEnabled === false;
      view.referralTotal = sql.exec('SELECT COUNT(*) AS total FROM referrals').toArray()[0]?.total || 0;
      view.referralRanking = sql.exec('SELECT referrer_id AS id, referrer_login AS login, referrer_name AS name, COUNT(*) AS total FROM referrals GROUP BY referrer_id ORDER BY total DESC LIMIT 100').toArray();
      view.referralRecords = sql.exec('SELECT viewer_id AS id, viewer_login AS login, viewer_name AS name, referrer_login AS referrerLogin, referrer_name AS referrerName, created_at AS at FROM referrals ORDER BY created_at DESC LIMIT 50').toArray();
    }
    return json(view);
  }
}
