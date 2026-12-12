// Camada do Discord. Tudo aqui funciona por HTTP, sem processo ligado o dia
// inteiro, então roda no mesmo Worker da Cloudflare e não custa hospedagem.
//
// O Discord manda cada comando de barra como um POST assinado para o nosso
// endereço e espera a resposta na mesma requisição. Para dar cargo, criar
// cargo ou mandar mensagem, nós é que chamamos a API deles.
//
// O que NÃO cabe aqui é ler toda mensagem do servidor em tempo real: isso
// exige conexão permanente, que Worker não mantém. A moderação por denúncia,
// que passa pelo menu da mensagem, é um comando como qualquer outro e cabe.

export const DISCORD_API = 'https://discord.com/api/v10';

// Tipos que o Discord usa nas interações.
export const TIPO = { PING: 1, COMANDO: 2, BOTAO: 3, AUTOCOMPLETAR: 4, MODAL: 5 };
export const RESPOSTA = {
  PONG: 1, MENSAGEM: 4, PENSANDO: 5,
  ATUALIZAR: 7,   // troca a mensagem que tinha o botão
  MODAL: 9,       // abre o formulário por cima da conversa
};
// 64 marca a resposta como visível só para quem usou o comando.
export const SO_PARA_VOCE = 64;

const texto = new TextEncoder();

function deHex(hex) {
  const limpo = String(hex || '').trim();
  if (!/^[0-9a-f]*$/i.test(limpo) || limpo.length % 2) return null;
  const bytes = new Uint8Array(limpo.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(limpo.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

// O Discord assina cada requisição com Ed25519. Sem conferir isso, qualquer
// um que descobrisse o endereço poderia fingir ser o Discord e mandar o bot
// dar cargo a quem quisesse. É a checagem mais importante deste arquivo.
export async function assinaturaConfere(corpoCru, assinatura, carimbo, chavePublica) {
  const bytesAssinatura = deHex(assinatura);
  const bytesChave = deHex(chavePublica);
  if (!bytesAssinatura || bytesAssinatura.length !== 64) return false;
  if (!bytesChave || bytesChave.length !== 32) return false;
  if (!carimbo) return false;
  // Carimbo velho é repetição de uma requisição antiga: recusa.
  const idade = Math.abs(Date.now() / 1000 - Number(carimbo));
  if (!Number.isFinite(idade) || idade > 300) return false;
  try {
    const chave = await crypto.subtle.importKey('raw', bytesChave, { name: 'Ed25519' }, false, ['verify']);
    return await crypto.subtle.verify('Ed25519', chave, bytesAssinatura,
      texto.encode(String(carimbo) + corpoCru));
  } catch {
    return false;
  }
}

export function respostaJson(dados, status = 200) {
  return new Response(JSON.stringify(dados), {
    status, headers: { 'content-type': 'application/json' },
  });
}

export function mensagem(conteudo, { soParaVoce = true, embeds } = {}) {
  return respostaJson({
    type: RESPOSTA.MENSAGEM,
    data: {
      content: conteudo || undefined,
      embeds,
      flags: soParaVoce ? SO_PARA_VOCE : 0,
      // Nunca deixa o bot marcar todo mundo, mesmo que o texto da IA tente.
      allowed_mentions: { parse: [] },
    },
  });
}

// Chamada à API do Discord com o token do bot. Devolve { ok, dados, status }
// em vez de lançar, porque nenhum comando pode derrubar o Worker.
export async function chamarDiscord(caminho, { token, metodo = 'GET', corpo, motivo, buscar } = {}) {
  const fn = buscar || globalThis.fetch;
  if (!token) return { ok: false, status: 0, dados: null, erro: 'sem token do bot' };
  const cabecalhos = {
    authorization: 'Bot ' + token,
    'content-type': 'application/json',
  };
  // Fica no registro de auditoria do servidor, do lado da ação do bot.
  if (motivo) cabecalhos['x-audit-log-reason'] = encodeURIComponent(motivo).slice(0, 500);
  let resposta;
  try {
    resposta = await fn(DISCORD_API + caminho, {
      method: metodo,
      headers: cabecalhos,
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
  } catch (erro) {
    return { ok: false, status: 0, dados: null, erro: String(erro?.message || erro) };
  }
  let dados = null;
  if (resposta.status !== 204) {
    try { dados = await resposta.json(); } catch { dados = null; }
  }
  return {
    ok: resposta.ok, status: resposta.status, dados,
    erro: resposta.ok ? '' : (dados?.message || 'erro ' + resposta.status),
  };
}

// --------------------------------------------------------------- cargos

export async function listarCargos(guilda, opcoes) {
  const r = await chamarDiscord(`/guilds/${guilda}/roles`, opcoes);
  return r.ok && Array.isArray(r.dados) ? r.dados : [];
}

// Acha um cargo pelo nome, sem diferenciar maiúscula de minúscula. Serve para
// não criar "VIP" de novo quando já existe "vip".
export function acharCargo(cargos, nome) {
  const alvo = String(nome || '').trim().toLowerCase();
  return cargos.find(c => String(c.name || '').toLowerCase() === alvo) || null;
}

export async function criarCargo(guilda, { nome, cor = 0, destacado = false }, opcoes) {
  return chamarDiscord(`/guilds/${guilda}/roles`, {
    ...opcoes, metodo: 'POST',
    corpo: { name: String(nome).slice(0, 100), color: cor, hoist: destacado, mentionable: false },
    motivo: opcoes?.motivo || 'Cargo criado pelo bot da Hestia',
  });
}

// Garante o cargo: devolve o que já existe ou cria um novo. Evita encher o
// servidor de cargos repetidos a cada prêmio entregue.
export async function garantirCargo(guilda, nome, opcoes) {
  const existente = acharCargo(await listarCargos(guilda, opcoes), nome);
  if (existente) return { ok: true, cargo: existente, criado: false };
  const r = await criarCargo(guilda, { nome, ...(opcoes?.estilo || {}) }, opcoes);
  if (!r.ok) return { ok: false, cargo: null, criado: false, erro: r.erro };
  return { ok: true, cargo: r.dados, criado: true };
}

export async function darCargo(guilda, membro, cargo, opcoes) {
  return chamarDiscord(`/guilds/${guilda}/members/${membro}/roles/${cargo}`, {
    ...opcoes, metodo: 'PUT',
    motivo: opcoes?.motivo || 'Prêmio entregue pela Hestia Bancas',
  });
}

export async function tirarCargo(guilda, membro, cargo, opcoes) {
  return chamarDiscord(`/guilds/${guilda}/members/${membro}/roles/${cargo}`, {
    ...opcoes, metodo: 'DELETE', motivo: opcoes?.motivo || 'Cargo removido pela Hestia Bancas',
  });
}

// ------------------------------------------------------------- mensagens

export async function mandarNoCanal(canal, conteudo, opcoes) {
  if (!canal) return { ok: false, status: 0, dados: null, erro: 'sem canal' };
  return chamarDiscord(`/channels/${canal}/messages`, {
    ...opcoes, metodo: 'POST',
    corpo: {
      content: String(conteudo).slice(0, 2000),
      allowed_mentions: { parse: [] },
      ...(opcoes?.extra || {}),
    },
  });
}

// Mensagem privada: primeiro abre o canal com a pessoa, depois escreve nele.
// Dá erro quando a pessoa não aceita DM de quem não é amigo, e isso não é
// falha nossa — quem chamou avisa e segue.
export async function mandarDM(usuario, conteudo, opcoes) {
  const canal = await chamarDiscord('/users/@me/channels', {
    ...opcoes, metodo: 'POST', corpo: { recipient_id: usuario },
  });
  if (!canal.ok || !canal.dados?.id) {
    return { ok: false, status: canal.status, dados: null, erro: canal.erro || 'não foi possível abrir a DM' };
  }
  return mandarNoCanal(canal.dados.id, conteudo, opcoes);
}

// ------------------------------------------------------------- comandos

// Registra a lista de comandos de uma vez. O Discord substitui o que estava
// lá pelo que for enviado, então esta lista é a verdade.
export async function registrarComandos(aplicacao, comandos, opcoes) {
  return chamarDiscord(`/applications/${aplicacao}/commands`, {
    ...opcoes, metodo: 'PUT', corpo: comandos,
  });
}

// Lê o nome do comando e as opções numa forma fácil de usar.
export function lerComando(interacao) {
  const dados = interacao?.data || {};
  const opcoes = {};
  for (const o of dados.options || []) opcoes[o.name] = o.value;
  return {
    nome: dados.name || '',
    opcoes,
    guilda: interacao.guild_id || '',
    canal: interacao.channel_id || '',
    // Em servidor vem em member.user; na DM vem em user.
    usuario: interacao.member?.user || interacao.user || null,
    cargosDeQuemChamou: interacao.member?.roles || [],
    permissoes: interacao.member?.permissions || '0',
  };
}

// Quem chamou é dono ou administrador do servidor? Usado nos comandos que
// mexem em cargo. O bit 0x8 é "Administrator".
export function ehAdminDoServidor(interacao) {
  const permissoes = BigInt(interacao?.member?.permissions || '0');
  return (permissoes & 0x8n) === 0x8n;
}
