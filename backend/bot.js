// Comandos do bot do Discord.
//
// Tudo responde na mesma requisição, sem IA e sem esperar rede demais, porque
// o Discord corta a interação em três segundos.
//
// Toda resposta sai em embed, não em texto solto: é o que faz o bot parecer
// parte da marca em vez de um robô genérico cuspindo linha.
//
// O que o bot sabe é o que o site sabe — quem está na rodada, o que está
// valendo, qual corrida está rolando, quem ganhou. É isso que nenhum bot de
// prateleira tem.

import { GAMES, PISTAS, armaDe } from '../docs/dynamics.js';
import { COR } from './avisos.js';
import {
  TIPO, RESPOSTA, SO_PARA_VOCE, darCargo, ehAdminDoServidor, garantirCargo,
  lerComando, mandarDM, mandarNoCanal, respostaJson,
} from './discord.js';
import { fatosDaCorrida, narracaoSemIA } from './narracao.js';
import { CARGO_PADRAO } from './premiado.js';
import { abrirAoVivo } from './aovivo.js';
import { estatisticas, palpiteDe } from './bolao.js';
import { desvincular, gerarCodigo, twitchDe } from './vinculo.js';
import {
  TIPOS, lerEscolha, painelDeTickets, abrirTicket, atualizarMensagem, cartaoDoTicket, decidirTicket,
  formulario, lerBotao, lerFormulario, recado, recadoParaPessoa, ticketsVazio,
} from './tickets.js';

const OPCAO = { SUB: 1, TEXTO: 3, NUMERO: 4, PESSOA: 6, CANAL: 7 };

export function listaDeComandos() {
  return [
    // ----------------------------------------------------------- para todos
    { name: 'roleta', description: 'Como está a rodada agora e onde entrar', type: 1 },
    { name: 'premios', description: 'O que está valendo na segunda roleta', type: 1 },
    { name: 'corrida', description: 'A dinâmica que está rolando na sala', type: 1 },
    { name: 'ganhadores', description: 'Os últimos prêmios entregues', type: 1 },
    { name: 'pistas', description: 'As dinâmicas que existem na sala', type: 1 },
    { name: 'proximo', description: 'Quando é o próximo sorteio', type: 1 },
    { name: 'participantes', description: 'Quem já está na roleta desta rodada', type: 1 },
    { name: 'ajuda', description: 'Tudo que o bot sabe fazer', type: 1 },
    {
      name: 'feedback', description: 'Manda uma ideia, um problema ou um pedido para a Hestia', type: 1,
      options: [{
        name: 'tipo', description: 'Do que se trata', type: OPCAO.TEXTO, required: false,
        choices: [
          { name: 'Feedback', value: 'feedback' },
          { name: 'Problema no site', value: 'bug' },
          { name: 'Suporte', value: 'suporte' },
          { name: 'Parceria', value: 'parceria' },
        ],
      }],
    },
    { name: 'meustickets', description: 'Os tickets que você abriu e como estão', type: 1 },
    { name: 'narrar', description: 'Como foi a última corrida, contado em duas frases', type: 1 },
    { name: 'bolao', description: 'O card da luta, o prêmio e onde palpitar', type: 1 },
    { name: 'vincular', description: 'Liga sua conta do Discord com a da Twitch', type: 1 },
    { name: 'desvincular', description: 'Desfaz o vínculo com a sua conta da Twitch', type: 1 },
    { name: 'live', description: 'A live está no ar? Link da Twitch', type: 1 },
    { name: 'sorteador', description: 'Como o sorteio é feito, por dentro', type: 1 },
    { name: 'top', description: 'Quem mais ganhou prêmio na live', type: 1 },
    { name: 'entrar', description: 'Pede para entrar na roleta desta rodada', type: 1 },
    { name: 'sair', description: 'Sai da roleta desta rodada', type: 1 },
    {
      name: 'perfil', description: 'Quantos prêmios alguém já levou', type: 1,
      options: [{ name: 'pessoa', description: 'Deixe vazio para ver o seu', type: OPCAO.PESSOA, required: false }],
    },
    {
      name: 'sorteio', description: 'Sorteio rápido aqui no Discord', type: 1,
      options: [
        { name: 'entre', description: 'Nomes separados por vírgula', type: OPCAO.TEXTO, required: true },
        { name: 'quantos', description: 'Quantos sortear (padrão 1)', type: OPCAO.NUMERO, required: false },
      ],
    },
    {
      name: 'numero', description: 'Sorteia um número de 1 até o que você pedir', type: 1,
      options: [{ name: 'ate', description: 'Número máximo', type: OPCAO.NUMERO, required: true }],
    },
    // ------------------------------------------------- administração da live
    {
      name: 'cargo', description: 'Criar e dar cargos', type: 1,
      options: [
        {
          name: 'criar', description: 'Cria um cargo se ainda não existir', type: OPCAO.SUB,
          options: [{ name: 'nome', description: 'Nome do cargo', type: OPCAO.TEXTO, required: true }],
        },
        {
          name: 'dar', description: 'Dá um cargo a alguém, criando se precisar', type: OPCAO.SUB,
          options: [
            { name: 'pessoa', description: 'Quem recebe', type: OPCAO.PESSOA, required: true },
            { name: 'nome', description: 'Nome do cargo', type: OPCAO.TEXTO, required: true },
          ],
        },
      ],
    },
    {
      name: 'abrir', description: 'Abre uma rodada nova', type: 1,
      options: [
        { name: 'titulo', description: 'Ex: Sorteio das 18h', type: OPCAO.TEXTO, required: true },
        { name: 'minutos', description: 'Quanto tempo de inscrição', type: OPCAO.NUMERO, required: false },
      ],
    },
    { name: 'fechar', description: 'Fecha as inscrições da rodada', type: 1 },
    { name: 'cancelar', description: 'Cancela a rodada aberta', type: 1 },
    { name: 'pendentes', description: 'Prêmios esperando entrega', type: 1 },
    {
      name: 'agendar', description: 'Marca o próximo sorteio e avisa o servidor', type: 1,
      options: [
        { name: 'titulo', description: 'Ex: Sorteio das 18h', type: OPCAO.TEXTO, required: true },
        { name: 'quando', description: 'Ex: 12/06 18:00', type: OPCAO.TEXTO, required: true },
      ],
    },
    {
      name: 'anunciar', description: 'Manda um aviso bonito no canal', type: 1,
      options: [
        { name: 'texto', description: 'O que escrever', type: OPCAO.TEXTO, required: true },
        { name: 'titulo', description: 'Título do aviso', type: OPCAO.TEXTO, required: false },
      ],
    },
    {
      name: 'canal', description: 'Define aqui o canal dos avisos automáticos', type: 1,
      options: [{ name: 'onde', description: 'Canal', type: OPCAO.CANAL, required: false }],
    },
    { name: 'obs', description: 'Link da tela do OBS', type: 1 },
    {
      name: 'cargopremio', description: 'Nome do cargo dado quando o prêmio é entregue', type: 1,
      options: [{
        name: 'nome', description: 'Ex.: Premiado', type: OPCAO.TEXTO, required: true,
      }],
    },
    {
      name: 'narracao', description: 'Liga ou desliga a IA na narração das corridas', type: 1,
      options: [{
        name: 'ia', description: 'Com IA fica mais solto; sem IA sai na hora e de graça', type: OPCAO.TEXTO, required: true,
        choices: [{ name: 'com IA', value: 'sim' }, { name: 'sem IA', value: 'nao' }],
      }],
    },
    { name: 'painel', description: 'Põe neste canal o botão de abrir ticket', type: 1 },
    { name: 'aquiosbolao', description: 'Os palpites do bolão passam a cair neste canal', type: 1 },
    { name: 'aquiosavisos', description: 'Os avisos da live passam a cair neste canal', type: 1 },
    {
      name: 'tickets', description: 'Define os canais de análise e de aprovados', type: 1,
      options: [
        { name: 'analise', description: 'Onde os tickets caem para você ver', type: OPCAO.CANAL, required: true },
        { name: 'aprovados', description: 'Onde vão os aprovados', type: OPCAO.CANAL, required: false },
      ],
    },
  ];
}

// -------------------------------------------------------------- utilidades

const limpo = (texto) => String(texto || '').trim();
const SITE_PADRAO = 'https://hestiafps.fun/';
const linkDoSite = (state) => state?.siteUrl || SITE_PADRAO;
// As imagens vêm do próprio site, que já as serve. O selo da marca tem 27 KB
// e os dos bichos têm cerca de 1 KB: o logo original tem 1,2 MB e viraria um
// ícone de 24 pixels, o que não faz sentido mandar a cada mensagem.
const arte = (state, nome) => linkDoSite(state).replace(/\/+$/, '') + '/art/' + nome;
// Miniatura de cada pista, para o embed não ser só uma barra colorida.
const SELO = {
  corrida: 'selo-cavalo.png', espacial: 'selo-astronauta.png',
  escalada: 'selo-macaco.png', lava: 'selo-lava.png',
};
// Avatar de quem chamou, quando o Discord manda. Serve de miniatura no perfil.
function avatarDe(usuario) {
  if (!usuario?.id || !usuario?.avatar) return '';
  return `https://cdn.discordapp.com/avatars/${usuario.id}/${usuario.avatar}.png?size=160`;
}

const DATA_CURTA = {
  day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
  timeZone: 'America/Sao_Paulo',
};

// Toda resposta passa por aqui. allowed_mentions vazio sempre: nenhum texto,
// venha de onde vier, consegue fazer o bot marcar o servidor inteiro.
export function cartao({
  titulo, texto, cor = COR.roxo, campos, rodape, miniatura, publico = false,
  state, link, semMarca = false,
}) {
  const site = linkDoSite(state);
  return respostaJson({
    type: RESPOSTA.MENSAGEM,
    data: {
      embeds: [{
        // A linha de autor é o que dá identidade: sem ela o embed é uma
        // barra colorida com texto, igual à de qualquer bot.
        author: semMarca ? undefined : {
          name: 'Hestia Bancas',
          url: site,
          icon_url: arte(state, 'selo-marca.png'),
        },
        title: titulo,
        url: link || undefined,
        description: texto,
        color: cor,
        fields: campos?.length ? campos : undefined,
        footer: { text: rodape ? rodape + ' · hestiafps.fun' : 'hestiafps.fun' },
        thumbnail: miniatura ? { url: miniatura } : undefined,
        timestamp: new Date().toISOString(),
      }],
      flags: publico ? 0 : SO_PARA_VOCE,
      allowed_mentions: { parse: [] },
    },
  });
}

const aviso = (texto) => cartao({ titulo: '⚠️ Não deu', texto, cor: COR.lava, semMarca: true });
const feito = (titulo, texto) => cartao({ titulo: '✅ ' + titulo, texto, cor: COR.verde, semMarca: true });

const SO_DA_LIVE = new Set([
  'cargo', 'abrir', 'fechar', 'cancelar', 'pendentes', 'agendar', 'anunciar',
  'canal', 'obs', 'tickets', 'narracao', 'cargopremio',
  'painel', 'aquiosbolao', 'aquiosavisos',
]);

// Quem manda na live: tem que estar dentro do servidor configurado e ser
// administração dele. O servidor é dela, então a lista de admin de lá é a
// mesma confiança.
function mandaNaLive(state, interacao) {
  const guilda = state.discord?.guildId;
  if (!guilda || interacao.guild_id !== guilda) return false;
  return ehAdminDoServidor(interacao);
}

function sorteiaIndice(tamanho) {
  const bytes = new Uint32Array(1);
  const corte = 2 ** 32 - (2 ** 32 % tamanho);
  do { crypto.getRandomValues(bytes); } while (bytes[0] >= corte);
  return bytes[0] % tamanho;
}

// "12/06 18:00" ou só "18:00". Sem biblioteca de data: o formato é curto e o
// horário é sempre o de Brasília, que é onde a live acontece.
export function lerQuando(texto, agora = Date.now()) {
  const bruto = limpo(texto);
  const comData = bruto.match(/^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\s+(\d{1,2}):(\d{2})$/);
  const soHora = bruto.match(/^(\d{1,2}):(\d{2})$/);
  if (!comData && !soHora) return null;
  // Hoje em Brasília, que é UTC menos três horas.
  const hojeLa = new Date(agora - 3 * 3600000);
  const dia = comData ? Number(comData[1]) : hojeLa.getUTCDate();
  const mes = comData ? Number(comData[2]) : hojeLa.getUTCMonth() + 1;
  const anoBruto = comData?.[3] ? Number(comData[3]) : hojeLa.getUTCFullYear();
  const ano = anoBruto < 100 ? 2000 + anoBruto : anoBruto;
  const hora = Number(comData ? comData[4] : soHora[1]);
  const minuto = Number(comData ? comData[5] : soHora[2]);
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31 || hora > 23 || minuto > 59) return null;
  // 31/02 não existe, e Date.UTC transborda calado para 3 de março. Monta a
  // data e confere que o dia que saiu é o dia que entrou — senão o sorteio ia
  // para outra data sem ninguém ver.
  const montar = (y) => {
    const t = Date.UTC(y, mes - 1, dia, hora + 3, minuto);
    if (!Number.isFinite(t)) return null;
    const conferindo = new Date(t - 3 * 3600000);
    const bate = conferindo.getUTCDate() === dia && conferindo.getUTCMonth() === mes - 1;
    return bate ? t : null;
  };

  if (soHora) {
    const t = montar(ano);
    if (t === null) return null;
    // A hora já passou hoje: é para amanhã.
    return t <= agora ? t + 86400000 : t;
  }

  const esteAno = montar(ano);
  // Ano escrito à mão manda, mesmo no passado: quem escreveu sabe o que quis.
  if (comData[3]) return esteAno;

  // Sem ano: vale a próxima vez que essa data acontece. Sem isto, "01/01
  // 10:00" em dezembro agenda para o janeiro que passou e o sorteio nasce
  // vencido. E 29/02 digitado em ano comum cai no próximo bissexto, em vez
  // de ser recusado.
  if (esteAno !== null && esteAno > agora) return esteAno;
  for (let adiante = 1; adiante <= 8; adiante++) {
    const t = montar(ano + adiante);
    if (t !== null && t > agora) return t;
  }
  return esteAno;
}

// ------------------------------------------------------- cartões de leitura

function cartaoRodada(state) {
  const r = state.round;
  if (!r || r.phase === 'cancelled') {
    return cartao({
      titulo: '😴 Nenhuma rodada aberta', publico: true, state,
      texto: 'Manda **/proximo** para ver quando vem a próxima.',
    });
  }
  const quantos = (r.people || []).length;
  const nome = limpo(r.title) || 'Sorteio';
  if (r.phase === 'open') {
    const faltam = Math.max(0, Math.round((r.endAt - Date.now()) / 60000));
    return cartao({
      titulo: '🎟️ ' + nome, cor: COR.verde, publico: true, state, link: linkDoSite(state),
      texto: `Inscrições **abertas**. [Entra no site](${linkDoSite(state)}) ou manda **/entrar** aqui.`,
      rodape: 'Sorteio da Hestia',
      campos: [
        { name: 'Na roleta', value: String(quantos), inline: true },
        { name: 'Fecha em', value: faltam ? `~${faltam} min` : 'já já', inline: true },
      ],
    });
  }
  const mapa = {
    closed: ['🔒 Inscrições fechadas', `${quantos} na roleta de **${nome}**. O giro vem já.`, COR.roxo],
    peopleSpin: ['🎡 A roleta está girando', 'Ninguém sabe ainda. Corre pro site!', COR.roxo],
    claim: ['⏳ Temos alguém sorteado', 'Esperando a confirmação da pessoa.', COR.ouro],
    prizeReady: ['🎁 Confirmado', 'Girando a roleta de prêmios agora.', COR.ouro],
    prizeSpin: ['🎁 Girando os prêmios', 'Daqui a pouco sai.', COR.ouro],
  };
  if (mapa[r.phase]) {
    const [titulo, texto, cor] = mapa[r.phase];
    return cartao({ titulo, texto, cor, publico: true, state, link: linkDoSite(state) });
  }
  const res = r.result;
  return cartao({
    titulo: '🏆 ' + nome + ' terminou', cor: COR.ouro, publico: true, state, link: linkDoSite(state),
    texto: res ? `**${limpo(res.person?.name)}** levou **${limpo(res.prize)}**.` : 'A rodada terminou.',
  });
}

function cartaoPremios(state) {
  const lista = (state.prizes || []).filter(p => p.stock > 0);
  if (!lista.length) {
    return cartao({ titulo: '📦 Sem prêmios', texto: 'Nada em estoque no momento.', publico: true, state });
  }
  const total = lista.reduce((soma, p) => soma + (p.weight || 1), 0);
  return cartao({
    titulo: '🎁 O que está valendo', cor: COR.rosa, publico: true, state, link: linkDoSite(state),
    campos: lista.slice(0, 20).map(p => ({
      name: p.mystery ? '✨ Prêmio misterioso' : limpo(p.name),
      value: `${p.stock} em estoque · ${Math.round(((p.weight || 1) / total) * 1000) / 10}% de chance`,
      inline: true,
    })),
    rodape: 'A chance muda conforme o estoque acaba',
  });
}

async function cartaoCorrida(state, interacao, opcoes = {}) {
  const d = state.dynamics;
  if (!d || d.phase !== 'running' || !PISTAS.includes(d.game)) {
    return cartao({
      titulo: '🏁 Nenhuma dinâmica rolando', publico: true, state,
      texto: 'Manda **/pistas** para ver as que existem.',
    });
  }
  const jogo = GAMES[d.game];
  const c = d.corrida || {};

  // Com corrida rolando, abre a transmissão no canal: uma mensagem só, que o
  // despertador reescreve a cada 4 s com o placar de agora.
  const canal = interacao?.channel_id;
  if (canal) {
    const r = await abrirAoVivo(state, canal, { fetch: opcoes.fetch });
    if (r.aberta) {
      return cartao({
        titulo: '🔴 Transmissão aberta', state, cor: COR.verde,
        texto: 'O placar está logo acima e se atualiza sozinho até a corrida acabar.',
      });
    }
    if (r.jaAberta) {
      return cartao({
        titulo: '🔴 Já está passando aqui', state, cor: COR.verde,
        texto: `O placar ao vivo está [nesta mensagem](https://discord.com/channels/${interacao.guild_id}/${r.canal}/${r.mensagem}).`,
      });
    }
    // Não deu para postar: cai no cartão de sempre, que pelo menos informa.
    if (r.erro) {
      return cartao({
        titulo: '🏁 ' + jogo.nome, publico: true, state,
        link: linkDoSite(state) + '#dinamicas',
        miniatura: arte(state, SELO[d.game] || 'selo-cavalo.png'),
        cor: d.game === 'lava' ? COR.lava : COR.rosa,
        texto: `${jogo.resumo}\n\n*não consegui abrir a transmissão aqui: ${r.erro}*`,
        campos: [
          { name: 'Na pista', value: String((d.players || []).length), inline: true },
          { name: 'Volta', value: `${c.volta || 1}/${c.voltas || d.config?.voltas || 3}`, inline: true },
          { name: 'Agora', value: c.fase === 'janela' ? 'janela de ' + armaDe(d.game).nome : 'correndo', inline: true },
        ],
      });
    }
  }
  return cartao({
    titulo: '🏁 ' + jogo.nome, texto: jogo.resumo, publico: true, state,
    link: linkDoSite(state) + '#dinamicas',
    miniatura: arte(state, SELO[d.game] || 'selo-cavalo.png'),
    cor: d.game === 'lava' ? COR.lava : COR.rosa,
    campos: [
      { name: 'Na pista', value: String((d.players || []).length), inline: true },
      { name: 'Volta', value: `${c.volta || 1}/${c.voltas || d.config?.voltas || 3}`, inline: true },
      { name: 'Agora', value: c.fase === 'janela' ? 'janela de ' + armaDe(d.game).nome : 'correndo', inline: true },
    ],
  });
}

function cartaoGanhadores(state) {
  const lista = (state.history || [])
    .filter(h => h.published === true && !h.cancelled && h.revealAt <= Date.now())
    .slice(0, 10);
  if (!lista.length) {
    return cartao({ titulo: '🏆 Ganhadores', texto: 'Nenhum resultado publicado ainda.', publico: true, state });
  }
  return cartao({
    titulo: '🏆 Últimos ganhadores', cor: COR.ouro, publico: true, state,
    link: linkDoSite(state) + '#historico',
    texto: lista.map(h => `• **${limpo(h.person?.name)}** — ${limpo(h.prize)}`).join('\n'),
  });
}

function cartaoPistas(state) {
  return cartao({
    titulo: '🕹️ As pistas da sala', cor: COR.rosa, publico: true, state,
    link: linkDoSite(state) + '#dinamicas',
    miniatura: arte(state, 'selo-cavalo.png'),
    texto: 'Quem entra na roleta entra nas pistas. Entre uma volta e outra, dá para jogar coisa nos outros.',
    campos: PISTAS.map(id => ({
      name: GAMES[id].nome,
      value: `${GAMES[id].resumo}\n*arma:* **${armaDe(id).nome}**`,
      inline: true,
    })),
    rodape: 'As corridas aparecem na live',
  });
}

// Campo de embed morre em 1024 caracteres, e a lista de comandos só cresce.
// Em vez de cortar o texto, quebra em quantos campos precisar: o segundo em
// diante vem sem título, para a lista parecer uma só na tela.
function emPedacos(nome, linhas, limite = 1000) {
  const campos = [];
  let atual = [];
  let tamanho = 0;
  for (const linha of linhas) {
    if (tamanho + linha.length + 1 > limite && atual.length) {
      campos.push(atual.join('\n'));
      atual = []; tamanho = 0;
    }
    atual.push(linha);
    tamanho += linha.length + 1;
  }
  if (atual.length) campos.push(atual.join('\n'));
  return campos.map((value, i) => ({ name: i === 0 ? nome : '\u200b', value }));
}

function cartaoAjuda(state, interacao) {
  const lista = listaDeComandos();
  const linha = (c) => `**/${c.name}** — ${c.description}`;
  const campos = [
    ...emPedacos('Para todo mundo', lista.filter(c => !SO_DA_LIVE.has(c.name)).map(linha)),
  ];
  if (mandaNaLive(state, interacao)) {
    campos.push(...emPedacos('Só para a administração',
      lista.filter(c => SO_DA_LIVE.has(c.name)).map(linha)));
  }
  return cartao({ titulo: '📖 O que eu sei fazer', campos, state });
}

function cartaoProximo(state) {
  if (state.round?.phase === 'open') {
    return cartao({
      titulo: '🎟️ Tem sorteio agora', cor: COR.verde, publico: true, state, link: linkDoSite(state),
      texto: `[Entra no site](${linkDoSite(state)}) ou manda **/entrar** aqui.`,
    });
  }
  const a = state.agendado;
  if (a?.quando && a.quando > Date.now()) {
    return cartao({
      titulo: '📅 ' + (limpo(a.titulo) || 'Próximo sorteio'), cor: COR.verde, publico: true, state,
      texto: `Marcado para **${new Date(a.quando).toLocaleString('pt-BR', DATA_CURTA)}**`,
    });
  }
  return cartao({ titulo: '📅 Nada marcado', texto: 'Fica de olho na live.', publico: true, state });
}

function cartaoParticipantes(state) {
  const r = state.round;
  const gente = (r?.people || []).filter(p => !(r.skipped || []).includes(p.id));
  if (!gente.length) {
    return cartao({ titulo: '👥 Roleta vazia', texto: 'Ninguém aprovado ainda.', publico: true, state });
  }
  return cartao({
    titulo: `👥 ${gente.length} na roleta`, cor: COR.verde, publico: true, state,
    texto: gente.slice(0, 40).map(p => limpo(p.name)).join(' · '),
    rodape: gente.length > 40 ? `e mais ${gente.length - 40}` : undefined,
  });
}

function cartaoPerfil(state, nome) {
  if (!nome) return aviso('Não consegui ver de quem é o perfil.');
  const alvo = String(nome).toLowerCase();
  const vitorias = (state.history || []).filter(h => !h.cancelled &&
    String(h.person?.name || '').toLowerCase() === alvo);
  if (!vitorias.length) {
    return cartao({
      titulo: '👤 ' + limpo(nome), publico: true,
      texto: 'Ainda não levou nada por aqui. Manda **/entrar** na próxima!',
    });
  }
  return cartao({
    titulo: '👤 ' + limpo(nome), cor: COR.ouro, publico: true,
    texto: `Já levou **${vitorias.length}** ${vitorias.length === 1 ? 'prêmio' : 'prêmios'}`,
    campos: vitorias.slice(0, 6).map(h => ({ name: limpo(h.prize), value: '​', inline: true })),
  });
}

function cartaoTop(state) {
  const conta = new Map();
  for (const h of state.history || []) {
    if (h.cancelled) continue;
    const nome = limpo(h.person?.name);
    if (nome) conta.set(nome, (conta.get(nome) || 0) + 1);
  }
  const ordem = [...conta.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
  if (!ordem.length) return cartao({ titulo: '🥇 Top', texto: 'Ninguém ganhou nada ainda.', publico: true, state });
  const medalha = ['🥇', '🥈', '🥉'];
  return cartao({
    titulo: '🥇 Quem mais levou prêmio', cor: COR.ouro, publico: true, state,
    texto: ordem.map(([nome, n], i) => `${medalha[i] || `${i + 1}.`} **${nome}** — ${n}`).join('\n'),
  });
}

function cartaoLive(state) {
  return cartao({
    titulo: '📺 Hestia na Twitch', publico: true, state, link: 'https://twitch.tv/hestiafps_',
    texto: `**[Assistir na Twitch](https://twitch.tv/hestiafps_)**\nO sorteio fica [no site](${linkDoSite(state)}).`,
  });
}

// Transparência: quem desconfia de sorteio merece poder conferir como é.
function cartaoSorteador(state) {
  return cartao({
    titulo: '🔍 Como o sorteio é feito', publico: true, state,
    rodape: 'Sem truque, sem mão na roda',
    campos: [
      {
        name: 'Quem sorteia',
        value: 'O servidor, não o navegador de ninguém, com o sorteador criptográfico do sistema.',
      },
      {
        name: 'Quando o resultado existe',
        value: 'No instante em que a roleta começa a girar. Ele fica guardado e só é enviado quando a roda para — ninguém vê antes, nem abrindo a aba de rede do navegador.',
      },
      {
        name: 'As corridas',
        value: 'Rodam de uma semente única. O servidor e o seu navegador refazem a mesma corrida a partir dela, então o que aparece na tela é exatamente o resultado que vale.',
      },
    ],
  });
}

// ---------------------------------------------------------- ações da rodada

function entrarNaRodada(state, usuario) {
  const r = state.round;
  if (r?.phase !== 'open') return aviso('As inscrições não estão abertas agora.');
  const id = 'discord:' + usuario.id;
  const nome = limpo(usuario.global_name || usuario.username) || 'Alguém';
  const jaEsta = [...(r.people || []), ...(r.waiting || []), ...(r.pending || [])].some(p => p.id === id);
  if (jaEsta) {
    return cartao({ titulo: '👍 Você já está', texto: 'Sua inscrição já foi feita nesta rodada.', cor: COR.verde });
  }
  if ((r.rejected || []).some(p => p.id === id)) return aviso('Sua inscrição foi recusada nesta rodada.');
  r.pending ||= [];
  if (r.pending.length >= 1800) return aviso('A lista de análise está cheia.');
  r.pending.push({ id, name: nome, avatar: '' });
  return cartao({
    titulo: '📝 Inscrição enviada', cor: COR.verde, state,
    texto: `A Hestia analisa antes do sorteio. Acompanha [no site](${linkDoSite(state)}).`,
  });
}

function sairDaRodada(state, usuario) {
  const r = state.round;
  if (r?.phase !== 'open') return aviso('Só dá para sair enquanto as inscrições estão abertas.');
  const id = 'discord:' + usuario.id;
  const antes = (r.people || []).length + (r.pending || []).length + (r.waiting || []).length;
  r.people = (r.people || []).filter(p => p.id !== id);
  r.pending = (r.pending || []).filter(p => p.id !== id);
  r.waiting = (r.waiting || []).filter(p => p.id !== id);
  if (antes === r.people.length + r.pending.length + r.waiting.length) {
    return aviso('Você não estava nesta rodada.');
  }
  return feito('Fora da roleta', 'Você saiu desta rodada.');
}

// ------------------------------------------------------------------ cargos

async function comandoDeCargo(state, interacao, opcoes) {
  const token = state.discord?.token;
  if (!token) return aviso('O bot ainda não foi configurado no painel da live.');
  const sub = interacao.data?.options?.[0];
  const valores = {};
  for (const o of sub?.options || []) valores[o.name] = o.value;
  const nome = limpo(valores.nome).slice(0, 100);
  if (!nome) return aviso('Diz o nome do cargo.');

  const garantido = await garantirCargo(interacao.guild_id, nome, { token, buscar: opcoes?.fetch });
  if (!garantido.ok) return aviso('Não consegui preparar o cargo: ' + garantido.erro);
  if (sub?.name === 'criar') {
    return feito(garantido.criado ? 'Cargo criado' : 'Cargo já existia',
      `**${nome}** está pronto para usar.`);
  }
  if (sub?.name === 'dar') {
    const pessoa = String(valores.pessoa || '');
    if (!pessoa) return aviso('Diz quem recebe o cargo.');
    const dado = await darCargo(interacao.guild_id, pessoa, garantido.cargo.id, { token, buscar: opcoes?.fetch });
    if (!dado.ok) {
      return aviso(`${dado.erro}\nNormalmente é o cargo do bot estar **abaixo** do cargo que ele tenta dar. `
        + 'Arrasta o cargo do bot para cima na lista do servidor.');
    }
    return feito('Cargo entregue', `<@${pessoa}> agora tem **${nome}**.`);
  }
  return aviso('Não conheço esse subcomando.');
}

// ------------------------------------------------------------------- bolão

function cartaoBolao(state, usuario) {
  const b = state.bolao;
  if (!b || !b.lutas.length) {
    return cartao({
      titulo: '🥊 Nenhum bolão rolando', state,
      texto: 'Quando tiver luta, o card aparece aqui.',
    });
  }
  const est = estatisticas(b);
  const meu = usuario?.id ? palpiteDe(b, twitchDe(state, usuario.id)) : null;

  // O card inteiro, com a escolha da pessoa marcada quando ela já palpitou.
  const linhas = b.lutas.map(l => {
    const escolha = meu?.escolhas?.[l.id];
    const marca = (lado, nome) => {
      if (l.resultado) return l.resultado === lado ? `**${nome}** ✅` : `~~${nome}~~`;
      return escolha === lado ? `**${nome}**` : nome;
    };
    return `\`${String(l.n).padStart(2)}\` ${marca(1, l.a)} × ${marca(2, l.c)}`;
  });

  const campos = [
    { name: 'Palpites', value: String(est.participantes), inline: true },
    { name: 'Card inteiro', value: String(est.completos), inline: true },
  ];
  if (b.premio) campos.push({ name: 'Prêmio', value: b.premio, inline: true });
  if (!meu) {
    campos.push({
      name: 'Como palpitar',
      value: `Entra no [site](${linkDoSite(state)}) com a Twitch e escolhe quem ganha cada luta.`,
    });
  }

  return cartao({
    titulo: '🥊 ' + b.titulo, publico: !meu, state,
    cor: b.aberto ? COR.rosa : COR.ouro,
    link: linkDoSite(state),
    texto: linhas.join('\n'),
    campos,
    rodape: meu
      ? 'seu palpite está em negrito · é um só, já está valendo'
      : (b.aberto ? 'palpites abertos · vale um envio por pessoa' : 'palpites fechados'),
  });
}

// ----------------------------------------------------------------- vínculo

// O código vai só para quem pediu: SO_PARA_VOCE. Código no canal aberto
// qualquer um copia e vincula a conta dele no lugar da pessoa.
function cartaoVincular(state, usuario) {
  if (!usuario?.id) return aviso('Não consegui ver quem é você.');
  const jaTem = twitchDe(state, usuario.id);
  if (jaTem) {
    return cartao({
      titulo: '🔗 Já está vinculada', state, cor: COR.verde,
      texto: `Esse Discord já está ligado à sua conta da Twitch.\n`
        + 'Para trocar, manda **/desvincular** primeiro.',
    });
  }
  const { codigo, erro } = gerarCodigo(state,
    { discordId: usuario.id, nome: usuario.global_name || usuario.username });
  if (erro) return aviso(erro);
  // Um toque só: o link leva o código junto e o site fecha o vínculo sozinho
  // com a sessão que a pessoa já tem aberta. Nada para digitar.
  const link = linkDoSite(state).replace(/\/+$/, '') + '/#vincular=' + codigo;
  return cartao({
    titulo: '🔗 Vincular com a Twitch', state, cor: COR.roxo,
    texto: `**[Toca aqui para vincular](${link})**\n\n`
      + 'Abre o site logado com a Twitch e pronto — não precisa digitar nada.',
    campos: [
      { name: 'Vale por', value: '10 minutos', inline: true },
      { name: 'Serve', value: 'uma vez só', inline: true },
    ],
    rodape: 'esse link é seu, não passa para ninguém',
  });
}

// ---------------------------------------------------------------- narração

// Lê a narração guardada quando a corrida acabou. Se não tiver, monta a da
// casa aqui mesmo: é só conta, não chama rede, então o comando nunca falha e
// ninguém queima cota da IA ficando a tocar nele.
function cartaoNarracao(state) {
  const d = state.dynamics;
  if (!d || d.phase !== 'done') {
    return cartao({
      titulo: '🎙️ Nenhuma corrida terminada', state,
      texto: 'Quando a próxima acabar, eu conto como foi.',
    });
  }
  const guardada = d.narracao?.texto;
  const texto = guardada || narracaoSemIA(fatosDaCorrida(d), (d.seed || 0) >>> 0);
  if (!texto) return aviso('Essa corrida não deu história para contar.');
  const jogo = GAMES[d.game];
  return cartao({
    titulo: '🎙️ Como foi · ' + jogo.nome, cor: COR.ouro, state,
    texto, miniatura: arte(state, SELO[d.game] || 'selo-cavalo.png'),
    rodape: d.narracao?.fonte === 'ia' ? 'narrado pela IA' : 'narração da casa',
  });
}

// ----------------------------------------------------------------- tickets

function cartaoMeusTickets(state, usuario) {
  const meus = (state.tickets?.lista || []).filter(t => t.usuario === usuario?.id).slice(0, 10);
  if (!meus.length) {
    return cartao({
      titulo: '🎫 Nenhum ticket seu', state,
      texto: 'Manda **/feedback** para abrir um.',
    });
  }
  const selo = { aberto: '⏳', aprovado: '✅', recusado: '✖️' };
  return cartao({
    titulo: '🎫 Seus tickets', state, cor: COR.roxo,
    texto: meus.map(t => `${selo[t.estado] || '⏳'} **#${t.numero}** · ${TIPOS[t.tipo]?.nome || t.tipo} — ${t.assunto}`).join('\n'),
  });
}

// A pessoa enviou o formulário: grava e manda para o canal de análise.
async function receberFormulario(state, interacao, opcoes) {
  const { tipo, campos } = lerFormulario(interacao);
  const usuario = interacao.member?.user || interacao.user;
  if (!usuario) return aviso('Não consegui ver quem é você.');
  const canal = state.tickets?.canalAnalise;
  if (!canal) return aviso('A Hestia ainda não definiu o canal de análise dos tickets.');

  const { ticket, erro } = abrirTicket(state, {
    tipo, assunto: campos.assunto, texto: campos.texto,
    usuario: usuario.id, nome: usuario.global_name || usuario.username,
  });
  if (erro) return aviso(erro);

  const enviado = await mandarNoCanal(canal, '', {
    token: state.discord?.token, buscar: opcoes?.fetch,
    extra: cartaoDoTicket(ticket, { comBotoes: true }),
  });
  if (!enviado.ok) {
    // Não deu para avisar a Hestia: o ticket não fica pendurado sem ninguém
    // saber dele, some da lista e a pessoa tenta de novo.
    state.tickets.lista = state.tickets.lista.filter(t => t.id !== ticket.id);
    return aviso('Não consegui mandar para o canal de análise: ' + enviado.erro);
  }
  ticket.mensagem = enviado.dados?.id || '';
  return cartao({
    titulo: '🎫 Ticket aberto', cor: COR.verde, state,
    texto: `Seu **${TIPOS[tipo].nome} #${ticket.numero}** foi para a análise da Hestia.\n`
      + 'Você recebe uma mensagem aqui quando ela decidir. Acompanha com **/meustickets**.',
  });
}

// A Hestia tocou em aprovar ou recusar no canal de análise.
async function decidirPeloBotao(state, interacao, opcoes) {
  // A lista do painel vem como componente também: escolher abre o formulário.
  const escolhido = lerEscolha(interacao);
  if (escolhido) {
    if (!state.tickets?.canalAnalise) return aviso('A Hestia ainda não ligou os tickets por aqui.');
    return formulario(escolhido);
  }
  const botao = lerBotao(interacao);
  if (!botao) return recado('Não conheço esse botão.', COR.lava);
  if (!mandaNaLive(state, interacao)) {
    return recado('Só a administração do servidor decide ticket.', COR.lava);
  }
  const quem = interacao.member?.user?.id || '';
  const { ticket, erro } = decidirTicket(state, botao.id,
    botao.acao === 'aprovar' ? 'aprovado' : 'recusado', quem);
  if (erro) return recado(erro, COR.lava);

  const token = state.discord?.token;
  const aprovados = state.tickets?.canalAprovados;
  if (ticket.estado === 'aprovado' && aprovados) {
    await mandarNoCanal(aprovados, '', {
      token, buscar: opcoes?.fetch, extra: cartaoDoTicket(ticket),
    }).catch(() => {});
  }
  // A pessoa fica sabendo sem precisar vir perguntar. DM fechada não é falha
  // nossa: o ticket já está decidido de qualquer jeito.
  await mandarDM(ticket.usuario, '', {
    token, buscar: opcoes?.fetch, extra: recadoParaPessoa(ticket, linkDoSite(state)),
  }).catch(() => {});
  return atualizarMensagem(ticket);
}

// --------------------------------------------------------- porta de entrada

export async function responderInteracao(state, interacao, opcoes = {}) {
  if (interacao?.type === TIPO.PING) return respostaJson({ type: RESPOSTA.PONG });
  if (interacao?.type === TIPO.MODAL) return receberFormulario(state, interacao, opcoes);
  if (interacao?.type === TIPO.BOTAO) return decidirPeloBotao(state, interacao, opcoes);
  if (interacao?.type !== TIPO.COMANDO) return aviso('Não sei lidar com isso ainda.');

  const { nome, opcoes: args, usuario } = lerComando(interacao);
  // Uma porta só para tudo que mexe na live, em vez de repetir a checagem em
  // cada comando e esquecer em um deles.
  if (SO_DA_LIVE.has(nome) && !mandaNaLive(state, interacao)) {
    return aviso('Esse comando é só para a administração do servidor da live.');
  }

  switch (nome) {
    case 'roleta': return cartaoRodada(state);
    case 'premios': return cartaoPremios(state);
    case 'corrida': return cartaoCorrida(state, interacao, opcoes);
    case 'ganhadores': return cartaoGanhadores(state);
    case 'pistas': return cartaoPistas(state);
    case 'ajuda': return cartaoAjuda(state, interacao);
    case 'proximo': return cartaoProximo(state);
    case 'participantes': return cartaoParticipantes(state);
    case 'live': return cartaoLive(state);
    case 'sorteador': return cartaoSorteador(state);
    case 'top': return cartaoTop(state);

    case 'perfil': {
      const escolhido = args.pessoa ? interacao.data?.resolved?.users?.[args.pessoa] : usuario;
      return cartaoPerfil(state, escolhido?.global_name || escolhido?.username, escolhido);
    }
    case 'entrar': return usuario ? entrarNaRodada(state, usuario) : aviso('Não consegui ver quem é você.');
    case 'sair': return usuario ? sairDaRodada(state, usuario) : aviso('Não consegui ver quem é você.');

    case 'sorteio': {
      const nomes = String(args.entre || '').split(',').map(n => n.trim()).filter(Boolean);
      if (nomes.length < 2) return aviso('Preciso de pelo menos dois nomes, separados por vírgula.');
      const quantos = Math.max(1, Math.min(nomes.length, Number(args.quantos) || 1));
      const resto = [...nomes];
      const saiu = [];
      while (saiu.length < quantos) saiu.push(resto.splice(sorteiaIndice(resto.length), 1)[0]);
      return cartao({
        titulo: '🎲 Sorteio', cor: COR.ouro, publico: true,
        texto: `De ${nomes.length}: **${saiu.join('**, **')}**`,
      });
    }
    case 'numero': {
      const teto = Math.max(1, Math.min(1000000, Number(args.ate) || 1));
      return cartao({
        titulo: '🎲 Número sorteado', cor: COR.ouro, publico: true,
        texto: `De 1 a ${teto}: **${sorteiaIndice(teto) + 1}**`,
      });
    }

    case 'feedback': {
      if (!state.tickets?.canalAnalise) return aviso('A Hestia ainda não ligou os tickets por aqui.');
      return formulario(TIPOS[args.tipo] ? args.tipo : 'feedback');
    }
    case 'meustickets': return cartaoMeusTickets(state, usuario);
    case 'bolao': return cartaoBolao(state, usuario);
    case 'narrar': return cartaoNarracao(state);
    case 'vincular': return cartaoVincular(state, usuario);
    case 'desvincular': {
      if (!usuario?.id) return aviso('Não consegui ver quem é você.');
      const { erro } = desvincular(state, { discordId: usuario.id });
      if (erro) return aviso(erro);
      return feito('Vínculo desfeito', 'Sua conta da Twitch e esse Discord já não estão ligados.');
    }
    case 'painel': {
      const canal = interacao?.channel_id;
      if (!canal) return aviso('Não consegui ver em que canal você está.');
      const r = await mandarNoCanal(canal, '', {
        token: state.discord?.token, buscar: opcoes?.fetch, extra: painelDeTickets(state),
      });
      if (!r.ok) return aviso('Não consegui postar aqui: ' + (r.erro || r.status));
      return feito('Painel posto', 'O botão está acima. Fixa a mensagem que ela fica à mão.');
    }
    // Sem digitar id: vale o canal onde o comando foi mandado. Pegar id de
    // canal no celular é copiar número de dezenove dígitos na mão.
    case 'aquiosbolao': {
      const canal = interacao?.channel_id;
      if (!state.bolao) return aviso('Não há bolão criado.');
      state.bolao.canal = String(canal || '');
      return feito('Pronto', 'Cada palpite enviado cai aqui, na hora.');
    }
    case 'aquiosavisos': {
      state.discord ||= {};
      state.discord.canalAvisos = String(interacao?.channel_id || '');
      return feito('Pronto', 'Sorteio, pódio e resultado passam a cair aqui.');
    }
    case 'cargopremio': {
      state.vinculos ||= { porTwitch: {}, porDiscord: {}, pendentes: {}, cargoGanhador: '' };
      state.vinculos.cargoGanhador = String(args.nome || '').trim().slice(0, 90) || CARGO_PADRAO;
      return feito('Cargo do prêmio',
        `Quem receber prêmio entregue ganha o cargo **${state.vinculos.cargoGanhador}**.\n`
        + 'Só vale para quem tiver o Discord vinculado com /vincular.');
    }
    case 'narracao': {
      state.narracao ||= {};
      state.narracao.comIA = args.ia === 'sim';
      return feito('Narração',
        state.narracao.comIA
          ? 'Com IA. Se nenhuma chave responder em 6 s, sai a versão da casa.'
          : 'Sem IA. Sai na hora, de graça, com os fatos da corrida.');
    }
    case 'tickets': {
      state.tickets ||= ticketsVazio();
      state.tickets.canalAnalise = String(args.analise || '');
      if (args.aprovados) state.tickets.canalAprovados = String(args.aprovados);
      return feito('Tickets ligados',
        `Análise em <#${state.tickets.canalAnalise}>`
        + (state.tickets.canalAprovados ? `\nAprovados em <#${state.tickets.canalAprovados}>` : ''));
    }
    case 'cargo': return comandoDeCargo(state, interacao, opcoes);

    case 'abrir': {
      const titulo = limpo(args.titulo).slice(0, 60);
      if (!titulo) return aviso('Escreve o título do sorteio.');
      if (state.round && !['done', 'finished', 'cancelled'].includes(state.round.phase)) {
        return aviso('Já tem uma rodada em andamento. Usa **/cancelar** ou termina ela primeiro.');
      }
      const minutos = Math.max(1, Math.min(120, Number(args.minutos) || 10));
      state.round = {
        id: crypto.randomUUID(), title: titulo, minutes: minutos,
        endAt: Date.now() + minutos * 60000, claimSeconds: 30, cooldown: 0,
        phase: 'open', people: [], pending: [], rejected: [], waiting: [], skipped: [],
        winner: null, spin: null, claimAt: 0, result: null,
      };
      return feito('Rodada aberta', `**${titulo}** · ${minutos} min de inscrição.`);
    }
    case 'fechar': {
      if (state.round?.phase !== 'open') return aviso('As inscrições já não estão abertas.');
      state.round.phase = 'closed';
      return feito('Inscrições fechadas', `${(state.round.people || []).length} na roleta.`);
    }
    case 'cancelar': {
      if (!state.round || ['done', 'finished', 'cancelled'].includes(state.round.phase)) {
        return aviso('Não tem rodada para cancelar.');
      }
      Object.assign(state.round, {
        phase: 'cancelled', people: [], pending: [], waiting: [], rejected: [], skipped: [],
        winner: null, spin: null, claimAt: 0,
      });
      return feito('Rodada cancelada', 'A lista foi limpa.');
    }
    case 'pendentes': {
      const lista = (state.history || []).filter(h => !h.cancelled && !h.delivered).slice(0, 10);
      if (!lista.length) {
        return cartao({ titulo: '📦 Nada pendente', texto: 'Todas as entregas estão feitas.', cor: COR.verde });
      }
      return cartao({
        titulo: `📦 ${lista.length} ${lista.length === 1 ? 'entrega pendente' : 'entregas pendentes'}`,
        cor: COR.ouro,
        texto: lista.map(h => `• **${limpo(h.person?.name)}** — ${limpo(h.prize)}`
          + (h.contactEmail ? ' · e-mail recebido' : ' · **sem e-mail**')).join('\n'),
      });
    }
    case 'agendar': {
      const quando = lerQuando(args.quando);
      if (!quando) return aviso('Não entendi a data. Usa **12/06 18:00** ou só **18:00**.');
      if (quando <= Date.now()) return aviso('Essa hora já passou.');
      state.agendado = { titulo: limpo(args.titulo).slice(0, 60), quando };
      return cartao({
        titulo: '📅 Sorteio marcado', cor: COR.verde, publico: true,
        texto: `**${state.agendado.titulo}**\n${new Date(quando).toLocaleString('pt-BR', DATA_CURTA)}`,
      });
    }
    case 'anunciar': {
      return cartao({
        titulo: '📣 ' + (limpo(args.titulo) || 'Aviso da live'),
        texto: limpo(args.texto).slice(0, 2000), cor: COR.rosa, publico: true,
      });
    }
    case 'canal': {
      state.discord ||= {};
      state.discord.canalAvisos = String(args.onde || interacao.channel_id || '');
      return feito('Canal definido', `Os avisos automáticos vão para <#${state.discord.canalAvisos}>.`);
    }
    case 'obs': {
      return cartao({
        titulo: '🎬 Tela do OBS',
        texto: linkDoSite(state) + '?obs=1\nO link com a chave da dinâmica sai no painel da live.',
      });
    }
    default: return aviso('Não conheço esse comando. Manda **/ajuda**.');
  }
}
