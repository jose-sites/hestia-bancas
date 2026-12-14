// Tickets: feedback, suporte e qualquer coisa que precise passar pela sua
// análise antes de virar oficial.
//
// O caminho é sempre o mesmo:
//
//   a pessoa manda /feedback  →  abre um formulário
//   ela preenche              →  cai no canal de análise, com botões
//   você toca em aprovar      →  vai para o canal de aprovados
//   ou em recusar             →  fecha, e ela é avisada na DM
//
// Nada aqui usa IA. É formulário e botão, que o Discord já dá prontos.

import { COR } from './avisos.js';
import { RESPOSTA, SO_PARA_VOCE, respostaJson } from './discord.js';

export const TIPOS = {
  feedback: { nome: 'Feedback', emoji: '💬', cor: COR.roxo },
  bug: { nome: 'Problema no site', emoji: '🐞', cor: COR.lava },
  suporte: { nome: 'Suporte', emoji: '🛟', cor: COR.verde },
  parceria: { nome: 'Parceria', emoji: '🤝', cor: COR.rosa },
};

export const MAX_GUARDADOS = 200;

export function ticketsVazio() {
  return { canalAnalise: '', canalAprovados: '', lista: [], proximo: 1 };
}

const limpo = (texto) => String(texto || '').trim();

// ------------------------------------------------------------- formulário

// O formulário que o Discord abre por cima da conversa. O custom_id carrega o
// tipo, porque é a única coisa que volta junto quando a pessoa envia.
export function formulario(tipo) {
  const t = TIPOS[tipo] || TIPOS.feedback;
  return respostaJson({
    type: RESPOSTA.MODAL,
    data: {
      custom_id: 'tk:novo:' + tipo,
      title: `${t.emoji} ${t.nome}`.slice(0, 45),
      components: [
        {
          type: 1,
          components: [{
            type: 4, custom_id: 'assunto', label: 'Assunto',
            style: 1, min_length: 3, max_length: 90, required: true,
            placeholder: 'Em poucas palavras',
          }],
        },
        {
          type: 1,
          components: [{
            type: 4, custom_id: 'texto', label: 'Conta com detalhe',
            style: 2, min_length: 10, max_length: 1500, required: true,
            placeholder: 'Quanto mais detalhe, mais rápido a Hestia resolve',
          }],
        },
      ],
    },
  });
}

// Lê o que a pessoa escreveu no formulário.
export function lerFormulario(interacao) {
  const campos = {};
  for (const linha of interacao?.data?.components || []) {
    for (const campo of linha.components || []) {
      campos[campo.custom_id] = limpo(campo.value);
    }
  }
  const partes = String(interacao?.data?.custom_id || '').split(':');
  return { tipo: TIPOS[partes[2]] ? partes[2] : 'feedback', campos };
}

// ---------------------------------------------------------------- cartões

function botoes(id) {
  return [{
    type: 1,
    components: [
      { type: 2, style: 3, label: 'Aprovar', custom_id: `tk:aprovar:${id}`, emoji: { name: '✅' } },
      { type: 2, style: 4, label: 'Recusar', custom_id: `tk:recusar:${id}`, emoji: { name: '✖️' } },
    ],
  }];
}

export function cartaoDoTicket(ticket, { comBotoes = false, estado } = {}) {
  const t = TIPOS[ticket.tipo] || TIPOS.feedback;
  const situacao = estado || ticket.estado;
  const cor = situacao === 'aprovado' ? COR.verde
    : situacao === 'recusado' ? COR.lava : t.cor;
  const selo = situacao === 'aprovado' ? '✅ aprovado'
    : situacao === 'recusado' ? '✖️ recusado' : '⏳ esperando análise';
  return {
    embeds: [{
      author: { name: `${t.emoji} ${t.nome} #${ticket.numero}` },
      title: ticket.assunto,
      description: ticket.texto,
      color: cor,
      fields: [
        { name: 'De', value: `<@${ticket.usuario}>`, inline: true },
        { name: 'Situação', value: selo, inline: true },
      ],
      footer: { text: 'hestiafps.fun' },
      timestamp: new Date(ticket.em).toISOString(),
    }],
    components: comBotoes ? botoes(ticket.id) : [],
    allowed_mentions: { parse: [] },
  };
}

// ------------------------------------------------------- painel de botão

// A mensagem fixa que mora no canal. Em vez de a pessoa ter que lembrar de um
// comando, ela abre a lista e escolhe. É uma mensagem só, que fica lá.
export function painelDeTickets(state, { titulo, texto } = {}) {
  return {
    embeds: [{
      author: { name: 'Hestia Bancas', url: state?.siteUrl || 'https://hestiafps.fun/' },
      title: titulo || '🎫 Precisa falar com a Hestia?',
      description: texto || 'Escolhe abaixo do que se trata. Abre um formulário, '
        + 'você escreve, e vai direto para ela.',
      color: COR.roxo,
      footer: { text: 'hestiafps.fun' },
    }],
    components: [{
      type: 1,
      components: [{
        type: 3, custom_id: 'tk:escolher', placeholder: 'Do que se trata?',
        min_values: 1, max_values: 1,
        options: Object.entries(TIPOS).map(([valor, t]) => ({
          label: t.nome, value: valor, emoji: { name: t.emoji },
          description: DESCRICAO[valor],
        })),
      }],
    }],
    allowed_mentions: { parse: [] },
  };
}

const DESCRICAO = {
  feedback: 'uma ideia ou uma opinião sobre a live',
  bug: 'algo quebrado no site ou no bot',
  suporte: 'prêmio não chegou, dúvida, problema',
  parceria: 'proposta de parceria ou divulgação',
};

// Lê a escolha da lista. Devolve o tipo escolhido, ou null se não for daqui.
export function lerEscolha(interacao) {
  if (interacao?.data?.custom_id !== 'tk:escolher') return null;
  const valor = interacao?.data?.values?.[0];
  return TIPOS[valor] ? valor : null;
}

// ------------------------------------------------------------------ fluxo

// Guarda o ticket e devolve o que precisa ir para o canal de análise.
export function abrirTicket(state, { tipo, assunto, texto, usuario, nome }, agora = Date.now()) {
  state.tickets ||= ticketsVazio();
  const t = state.tickets;
  // Uma pessoa não pode entupir o canal: um ticket aberto por vez, por tipo.
  const jaAberto = t.lista.find(x => x.usuario === usuario && x.tipo === tipo && x.estado === 'aberto');
  if (jaAberto) return { erro: `Você já tem um ${TIPOS[tipo]?.nome || 'ticket'} em análise (#${jaAberto.numero}).` };

  const ticket = {
    id: `${agora.toString(36)}-${t.proximo}`,
    numero: t.proximo,
    tipo, assunto: limpo(assunto).slice(0, 90), texto: limpo(texto).slice(0, 1500),
    usuario, nome: limpo(nome).slice(0, 60),
    em: agora, estado: 'aberto', decididoEm: 0, decididoPor: '',
  };
  t.proximo += 1;
  t.lista.unshift(ticket);
  // A lista é só para achar o ticket pelo botão; não precisa crescer sem fim.
  if (t.lista.length > MAX_GUARDADOS) t.lista.length = MAX_GUARDADOS;
  return { ticket };
}

export function acharTicket(state, id) {
  return (state.tickets?.lista || []).find(t => t.id === id) || null;
}

export function decidirTicket(state, id, decisao, quem, agora = Date.now()) {
  const ticket = acharTicket(state, id);
  if (!ticket) return { erro: 'Esse ticket não existe mais. A lista guarda os últimos ' + MAX_GUARDADOS + '.' };
  if (ticket.estado !== 'aberto') {
    return { erro: `Esse ticket já foi ${ticket.estado}.` };
  }
  ticket.estado = decisao;
  ticket.decididoEm = agora;
  ticket.decididoPor = quem || '';
  return { ticket };
}

// Lê o que o botão carrega: tk:aprovar:<id> ou tk:recusar:<id>.
export function lerBotao(interacao) {
  const partes = String(interacao?.data?.custom_id || '').split(':');
  if (partes[0] !== 'tk') return null;
  if (partes[1] !== 'aprovar' && partes[1] !== 'recusar') return null;
  return { acao: partes[1], id: partes.slice(2).join(':') };
}

// Resposta curta e só para quem tocou, para o canal não encher de confirmação.
export function recado(texto, cor = COR.verde) {
  return respostaJson({
    type: RESPOSTA.MENSAGEM,
    data: {
      embeds: [{ description: texto, color: cor }],
      flags: SO_PARA_VOCE,
      allowed_mentions: { parse: [] },
    },
  });
}

// Troca a mensagem do canal de análise pela versão já decidida, tirando os
// botões. Assim o canal mostra o que já foi resolvido sem precisar apagar.
export function atualizarMensagem(ticket) {
  return respostaJson({
    type: RESPOSTA.ATUALIZAR,
    data: cartaoDoTicket(ticket, { comBotoes: false }),
  });
}

// O aviso que a pessoa recebe na DM quando o ticket é decidido.
export function recadoParaPessoa(ticket, site = 'https://hestiafps.fun/') {
  const t = TIPOS[ticket.tipo] || TIPOS.feedback;
  const aprovado = ticket.estado === 'aprovado';
  return {
    embeds: [{
      author: { name: 'Hestia Bancas', url: site },
      title: aprovado ? '✅ Seu ticket foi aprovado' : '✖️ Seu ticket foi fechado',
      description: `**${t.nome} #${ticket.numero}** — ${ticket.assunto}`,
      color: aprovado ? COR.verde : COR.lava,
      footer: { text: 'hestiafps.fun' },
      timestamp: new Date().toISOString(),
    }],
    allowed_mentions: { parse: [] },
  };
}
