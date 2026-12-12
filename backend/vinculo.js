// Vínculo entre a conta da Twitch e a do Discord.
//
// O problema: o site conhece a pessoa pela Twitch, o bot conhece pelo
// Discord, e nada liga as duas. Sem isso não existe cargo automático nem
// prêmio que ache o dono no servidor.
//
// O caminho é a pessoa provar as duas pontas, em qualquer ordem:
//
//   no Discord, /vincular  →  o bot dá um código de uso único
//   no site, já logada com a Twitch, ela digita o código
//
// Quem digita o código está com a sessão da Twitch aberta, e quem pediu o
// código está logado no Discord. As duas pontas se provam sozinhas, então
// não passa senha nem token por aqui em momento nenhum.
//
// O código vale 10 minutos, serve uma vez só e não diz nada sobre quem o
// pediu: quem achar um código solto no chat não descobre de quem é.

export const VALIDADE = 10 * 60 * 1000;
export const TAMANHO = 6;
// Sem 0/O e 1/I/L: o código é ditado em voz alta na live, e esses trocam.
const ALFABETO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function vinculosVazio() {
  return { porTwitch: {}, porDiscord: {}, pendentes: {}, cargoGanhador: '' };
}

function garantir(state) {
  state.vinculos ||= vinculosVazio();
  const v = state.vinculos;
  v.porTwitch ||= {};
  v.porDiscord ||= {};
  v.pendentes ||= {};
  return v;
}

function sortearCodigo() {
  const bytes = new Uint8Array(TAMANHO);
  crypto.getRandomValues(bytes);
  let saida = '';
  // Byte cru em 31 letras daria viés para as primeiras. Com 256 não dividindo
  // por 31, o byte alto é descartado e sorteado de novo.
  for (let i = 0; i < TAMANHO; i++) {
    let b = bytes[i];
    while (b >= 248) {
      const extra = new Uint8Array(1);
      crypto.getRandomValues(extra);
      b = extra[0];
    }
    saida += ALFABETO[b % ALFABETO.length];
  }
  return saida;
}

// Tira os códigos vencidos. Sem isso a lista cresce para sempre, e um código
// velho continuaria valendo.
export function limparPendentes(state, agora = Date.now()) {
  const v = garantir(state);
  for (const [codigo, p] of Object.entries(v.pendentes)) {
    if (agora - (p.em || 0) > VALIDADE) delete v.pendentes[codigo];
  }
  return v.pendentes;
}

// ------------------------------------------------------------------ leitura

export const discordDe = (state, twitchId) =>
  state.vinculos?.porTwitch?.[String(twitchId)]?.discordId || '';

export const twitchDe = (state, discordId) =>
  state.vinculos?.porDiscord?.[String(discordId)]?.twitchId || '';

export const vinculoDaTwitch = (state, twitchId) =>
  state.vinculos?.porTwitch?.[String(twitchId)] || null;

// ------------------------------------------------------------------ código

// Pedido feito no Discord. Um código por pessoa: pedir de novo troca o
// anterior, para ninguém acumular códigos válidos espalhados.
export function gerarCodigo(state, { discordId, nome }, agora = Date.now()) {
  const v = garantir(state);
  limparPendentes(state, agora);
  const id = String(discordId || '');
  if (!id) return { erro: 'Não consegui ver quem é você no Discord.' };

  const jaTem = twitchDe(state, id);
  if (jaTem) {
    const quem = v.porDiscord[id];
    return { erro: `Sua conta já está vinculada à Twitch **${quem.login || jaTem}**. Use /desvincular primeiro.` };
  }
  for (const [codigo, p] of Object.entries(v.pendentes)) {
    if (p.discordId === id) delete v.pendentes[codigo];
  }
  let codigo = sortearCodigo();
  let guarda = 0;
  while (v.pendentes[codigo] && guarda++ < 20) codigo = sortearCodigo();
  v.pendentes[codigo] = { discordId: id, nome: String(nome || '').slice(0, 60), em: agora };
  return { codigo, expira: agora + VALIDADE };
}

// Confirmação feita no site, com a sessão da Twitch aberta. O actor vem da
// sessão selada do Worker, nunca do corpo do pedido.
export function confirmarCodigo(state, codigo, actor, agora = Date.now()) {
  const v = garantir(state);
  limparPendentes(state, agora);
  if (!actor?.id) return { erro: 'Entre com a Twitch para vincular.' };

  const limpo = String(codigo || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const pendente = v.pendentes[limpo];
  if (!pendente) return { erro: 'Código inválido ou vencido. Peça outro com /vincular no Discord.' };

  const twitchId = String(actor.id);
  const jaDesteDiscord = twitchDe(state, pendente.discordId);
  if (jaDesteDiscord && jaDesteDiscord !== twitchId) {
    delete v.pendentes[limpo];
    return { erro: 'Esse Discord já está vinculado a outra conta da Twitch.' };
  }
  const jaDestaTwitch = discordDe(state, twitchId);
  if (jaDestaTwitch && jaDestaTwitch !== pendente.discordId) {
    return { erro: 'Sua conta da Twitch já está vinculada a outro Discord. Desvincule primeiro.' };
  }

  // Uso único: o código sai da lista mesmo quando o vínculo já existia.
  delete v.pendentes[limpo];
  const registro = {
    twitchId, login: String(actor.login || '').toLowerCase(), nome: String(actor.name || '').slice(0, 60),
    discordId: pendente.discordId, discordNome: pendente.nome, em: agora,
  };
  v.porTwitch[twitchId] = registro;
  v.porDiscord[pendente.discordId] = registro;
  return { vinculo: registro };
}

// Desfaz pelos dois lados, venha o pedido do site ou do Discord.
export function desvincular(state, { twitchId, discordId } = {}) {
  const v = garantir(state);
  const tw = String(twitchId || (discordId ? twitchDe(state, discordId) : '') || '');
  const dc = String(discordId || (tw ? discordDe(state, tw) : '') || '');
  if (!tw && !dc) return { erro: 'Não há vínculo nessa conta.' };
  const tinha = v.porTwitch[tw] || v.porDiscord[dc] || null;
  if (!tinha) return { erro: 'Não há vínculo nessa conta.' };
  delete v.porTwitch[tinha.twitchId];
  delete v.porDiscord[tinha.discordId];
  for (const [codigo, p] of Object.entries(v.pendentes)) {
    if (p.discordId === tinha.discordId) delete v.pendentes[codigo];
  }
  return { vinculo: tinha };
}
