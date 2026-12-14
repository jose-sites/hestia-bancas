// Perfil e nível de quem acompanha a live.
//
// O nível vem das mensagens no chat da Twitch, que o servidor já recebe por
// EventSub — não custa nada a mais e não precisa de bot ligado 24 h.
//
// Mensagem do Discord ficou de fora de propósito: o bot é de interação
// (webhook), então só enxerga comando. Ver conversa exigiria conexão
// permanente, ou seja, servidor ligado o tempo todo e conta no fim do mês.
// Contar o chat da Twitch também premia melhor: quem está na live.

export const MAX_PESSOAS = 5000;

// Dez degraus. Os dois primeiros e o último são os que a Hestia pediu:
// a primeira mensagem já é nível 1, quinze é nível 2, mil é nível 10.
export const NIVEIS = [
  { nivel: 1, de: 1, titulo: 'Chegou agora' },
  { nivel: 2, de: 15, titulo: 'De casa' },
  { nivel: 3, de: 40, titulo: 'Figurinha' },
  { nivel: 4, de: 80, titulo: 'Presença' },
  { nivel: 5, de: 150, titulo: 'Veterano' },
  { nivel: 6, de: 260, titulo: 'Tropa' },
  { nivel: 7, de: 420, titulo: 'Raiz' },
  { nivel: 8, de: 620, titulo: 'Xerife' },
  { nivel: 9, de: 800, titulo: 'Lenda' },
  { nivel: 10, de: 1000, titulo: 'Hall da fama' },
];

export function pontosVazio() {
  return { pessoas: {}, total: 0 };
}

export function nivelDe(mensagens = 0) {
  const n = Math.max(0, Math.floor(mensagens));
  if (n < NIVEIS[0].de) {
    return { nivel: 0, titulo: 'Ainda não falou', mensagens: n, falta: NIVEIS[0].de - n, progresso: 0, proximo: NIVEIS[0] };
  }
  let atual = NIVEIS[0];
  for (const passo of NIVEIS) if (n >= passo.de) atual = passo;
  const proximo = NIVEIS.find(p => p.nivel === atual.nivel + 1) || null;
  if (!proximo) {
    return { nivel: atual.nivel, titulo: atual.titulo, mensagens: n, falta: 0, progresso: 100, proximo: null };
  }
  const andado = n - atual.de;
  const trecho = proximo.de - atual.de;
  return {
    nivel: atual.nivel, titulo: atual.titulo, mensagens: n,
    falta: proximo.de - n,
    progresso: Math.max(0, Math.min(100, Math.round((andado / trecho) * 100))),
    proximo,
  };
}

// Conta uma mensagem do chat. Chamado de onde o EventSub já cai, então não
// custa chamada nova nem assinatura nova.
export function contarMensagem(state, pessoa, agora = Date.now()) {
  if (!pessoa?.id) return null;
  state.pontos ||= pontosVazio();
  const p = state.pontos;
  p.pessoas ||= {};
  const id = String(pessoa.id);
  const atual = p.pessoas[id] || { msgs: 0, primeiro: agora };
  atual.msgs += 1;
  atual.ultimo = agora;
  atual.login = String(pessoa.login || atual.login || '').toLowerCase().slice(0, 40);
  atual.nome = String(pessoa.name || pessoa.nome || atual.nome || '').slice(0, 60);
  p.pessoas[id] = atual;
  p.total = (p.total || 0) + 1;

  // A lista não pode crescer para sempre. Passando do teto, some quem falou
  // menos e há mais tempo: quem está na live todo dia fica.
  const ids = Object.keys(p.pessoas);
  if (ids.length > MAX_PESSOAS) {
    ids.sort((a, c) => (p.pessoas[a].msgs - p.pessoas[c].msgs)
      || ((p.pessoas[a].ultimo || 0) - (p.pessoas[c].ultimo || 0)));
    for (const fora of ids.slice(0, ids.length - MAX_PESSOAS)) delete p.pessoas[fora];
  }
  return atual;
}

export const mensagensDe = (state, twitchId) =>
  state.pontos?.pessoas?.[String(twitchId)]?.msgs || 0;

// ------------------------------------------------------------------ perfil

// Tudo que o site sabe sobre uma pessoa, montado na hora a partir do que já
// está guardado. Nada aqui é gravado em lugar nenhum.
export function perfilDe(state, actor) {
  if (!actor?.id) return null;
  const id = String(actor.id);
  const historico = (state.history || []).filter(h => String(h.person?.id || '') === id);
  const entregues = historico.filter(h => h.delivered);

  const b = state.bolao;
  const palpite = b?.palpites?.[id] || null;
  let bolao = null;
  if (b && palpite) {
    const decididas = b.lutas.filter(l => l.resultado);
    let acertos = 0, erros = 0;
    for (const luta of decididas) {
      const escolha = palpite.escolhas[luta.id];
      if (!escolha) continue;
      if (escolha === luta.resultado) acertos++; else erros++;
    }
    bolao = {
      titulo: b.titulo, acertos, erros,
      decididas: decididas.length, total: b.lutas.length,
      vivo: erros === 0 && Object.keys(palpite.escolhas).length === b.lutas.length,
    };
  }

  // Está na rodada de agora? É o que a pessoa mais quer saber ao abrir.
  const naRodada = (state.round?.people || []).some(p => String(p.id) === id);

  return {
    nome: actor.name, login: actor.login, avatar: actor.avatar,
    nivel: nivelDe(mensagensDe(state, id)),
    bancas: entregues.length,
    premios: historico.slice(0, 12).map(h => ({
      prize: h.prize, entregue: Boolean(h.delivered), at: h.at || 0,
    })),
    naRodada,
    bolao,
    discordLigado: Boolean(state.vinculos?.porTwitch?.[id]),
  };
}

// O ranking, para a página mostrar quem mais fala. Só nome e nível: a conta
// de mensagens de cada um não precisa virar competição pública.
export function ranking(state, quantos = 10) {
  const pessoas = state.pontos?.pessoas || {};
  return Object.entries(pessoas)
    .sort((a, c) => c[1].msgs - a[1].msgs)
    .slice(0, quantos)
    .map(([id, p], i) => ({
      posicao: i + 1, id, nome: p.nome || p.login || 'alguém',
      nivel: nivelDe(p.msgs).nivel, titulo: nivelDe(p.msgs).titulo,
    }));
}
