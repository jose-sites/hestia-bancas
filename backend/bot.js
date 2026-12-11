// Comandos do bot do Discord.
//
// Tudo aqui responde na mesma requisição, sem IA e sem esperar rede, porque o
// Discord corta a interação em três segundos. Os comandos que dependem da IA
// entram depois, com resposta adiada.
//
// O que o bot sabe é o que o site sabe: quem está na rodada, o que está
// valendo, quem ganhou, qual corrida está rolando. Nenhum bot genérico tem
// isso, e é o que faz valer a pena ser um bot próprio.

import { GAMES, PISTAS, armaDe } from '../docs/dynamics.js';
import { COR } from './avisos.js';
import {
  TIPO, RESPOSTA, acharCargo, ehAdminDoServidor, garantirCargo, darCargo,
  lerComando, mensagem, respostaJson,
} from './discord.js';

// A lista que vai para o Discord. Ele troca tudo pelo que for mandado aqui,
// então esta lista é a verdade sobre quais comandos existem.
export function listaDeComandos() {
  return [
    { name: 'roleta', description: 'Como está a rodada agora e onde entrar', type: 1 },
    { name: 'premios', description: 'O que está valendo na segunda roleta', type: 1 },
    { name: 'corrida', description: 'A dinâmica que está rolando na sala', type: 1 },
    { name: 'ganhadores', description: 'Os últimos prêmios entregues', type: 1 },
    { name: 'indicacoes', description: 'Quem mais trouxe gente para a live', type: 1 },
    { name: 'pistas', description: 'As dinâmicas que existem na sala', type: 1 },
    { name: 'ajuda', description: 'Tudo que o bot sabe fazer', type: 1 },
    { name: 'proximo', description: 'Quando é o próximo sorteio', type: 1 },
    {
      name: 'perfil', description: 'Quantas vezes alguém participou e ganhou', type: 1,
      options: [{ name: 'pessoa', description: 'Deixe vazio para ver o seu', type: 6, required: false }],
    },
    { name: 'sorteio', description: 'Um sorteio rápido aqui no Discord, sem passar pelo site', type: 1,
      options: [
        { name: 'entre', description: 'Nomes separados por vírgula', type: 3, required: true },
        { name: 'quantos', description: 'Quantos sortear (padrão 1)', type: 4, required: false },
      ] },
    { name: 'numero', description: 'Sorteia um número de 1 até o que você pedir', type: 1,
      options: [{ name: 'ate', description: 'Número máximo', type: 4, required: true }] },
    {
      name: 'cargo', description: 'Criar e dar cargos (só administração do servidor)', type: 1,
      options: [
        {
          name: 'criar', description: 'Cria um cargo se ele ainda não existir', type: 1,
          options: [{ name: 'nome', description: 'Nome do cargo', type: 3, required: true }],
        },
        {
          name: 'dar', description: 'Dá um cargo a alguém, criando se precisar', type: 1,
          options: [
            { name: 'pessoa', description: 'Quem recebe', type: 6, required: true },
            { name: 'nome', description: 'Nome do cargo', type: 3, required: true },
          ],
        },
      ],
    },
  ];
}

const semAcento = (texto) => String(texto || '');

function linkDoSite(state) {
  return state.siteUrl || 'https://hestiafps.fun/';
}

function textoDaRodada(state) {
  const r = state.round;
  if (!r || r.phase === 'cancelled') return 'Não tem rodada aberta agora.';
  const quantos = (r.people || []).length;
  if (r.phase === 'open') {
    const faltam = Math.max(0, Math.round((r.endAt - Date.now()) / 60000));
    return `**${semAcento(r.title)}** · inscrições abertas, ${quantos} ${quantos === 1 ? 'pessoa' : 'pessoas'}`
      + (faltam ? ` · fecha em ~${faltam} min` : '')
      + `\nEntra em ${linkDoSite(state)}`;
  }
  if (r.phase === 'closed') return `**${semAcento(r.title)}** · inscrições fechadas, ${quantos} na roleta. O sorteio vem já.`;
  if (r.phase === 'peopleSpin') return 'A roleta está girando agora. Corre para o site!';
  if (r.phase === 'claim') return 'Já temos alguém sorteado, esperando a confirmação.';
  if (r.phase === 'prizeReady' || r.phase === 'prizeSpin') return 'Confirmado! Girando a roleta de prêmios.';
  if (r.phase === 'done' || r.phase === 'finished') {
    const res = r.result;
    return res ? `Última rodada: **${semAcento(res.person?.name)}** levou **${semAcento(res.prize)}**.`
      : 'A rodada terminou.';
  }
  return 'Não tem rodada aberta agora.';
}

function textoDosPremios(state) {
  const lista = (state.prizes || []).filter(p => p.stock > 0);
  if (!lista.length) return 'Nenhum prêmio em estoque no momento.';
  const total = lista.reduce((soma, p) => soma + (p.weight || 1), 0);
  return lista.map(p => {
    const nome = p.mystery ? 'Prêmio misterioso' : semAcento(p.name);
    const chance = Math.round(((p.weight || 1) / total) * 1000) / 10;
    return `• **${nome}** — ${p.stock} em estoque · ${chance}% de chance`;
  }).join('\n');
}

function textoDaCorrida(state) {
  const d = state.dynamics;
  if (!d || d.phase !== 'running' || !PISTAS.includes(d.game)) {
    return 'Nenhuma dinâmica rolando agora. As pistas ficam em ' + linkDoSite(state);
  }
  const jogo = GAMES[d.game];
  const c = d.corrida || {};
  const quantos = (d.players || []).length;
  const fase = c.fase === 'janela'
    ? `janela de ${armaDe(d.game).nome} aberta — quem está na pista joga agora`
    : 'correndo';
  return `**${jogo.nome}** · ${quantos} na pista · volta ${c.volta || 1}/${c.voltas || d.config?.voltas || 3} · ${fase}`
    + `\n${jogo.resumo}`;
}

function textoDosGanhadores(state) {
  const lista = (state.history || [])
    .filter(h => h.published === true && !h.cancelled && h.revealAt <= Date.now())
    .slice(0, 8);
  if (!lista.length) return 'Nenhum resultado publicado ainda.';
  return lista.map(h => `• **${semAcento(h.person?.name)}** — ${semAcento(h.prize)}`).join('\n');
}

function textoDasPistas() {
  return PISTAS.map(id => {
    const j = GAMES[id];
    return `• **${j.nome}** — joga ${armaDe(id).nome}\n  ${j.resumo}`;
  }).join('\n');
}

function textoDaAjuda() {
  return listaDeComandos().map(c => `• **/${c.name}** — ${c.description}`).join('\n');
}

function textoDoProximo(state) {
  const r = state.round;
  if (r?.phase === 'open') return 'Tem sorteio aberto **agora**: ' + linkDoSite(state);
  const agendado = state.agendado;
  if (agendado?.quando && agendado.quando > Date.now()) {
    const data = new Date(agendado.quando).toLocaleString('pt-BR', {
      day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
      timeZone: 'America/Sao_Paulo',
    });
    return `Próximo: **${semAcento(agendado.titulo) || 'sorteio'}** em **${data}**.`;
  }
  return 'Nenhum sorteio marcado ainda. Fica de olho na live.';
}

// Perfil: conta o que o site já sabe. Sem IA, sem banco novo.
function textoDoPerfil(state, nome) {
  const historico = state.history || [];
  const vitorias = historico.filter(h => !h.cancelled &&
    String(h.person?.name || '').toLowerCase() === String(nome || '').toLowerCase());
  if (!nome) return 'Não consegui ver quem é você.';
  if (!vitorias.length) return `**${semAcento(nome)}** ainda não ganhou nada por aqui. Tem que entrar na roleta!`;
  const lista = vitorias.slice(0, 5).map(h => `• ${semAcento(h.prize)}`).join('\n');
  return `**${semAcento(nome)}** já levou ${vitorias.length} ${vitorias.length === 1 ? 'prêmio' : 'prêmios'}:\n${lista}`;
}

// Sorteio rápido, sem passar pelo site. Usa o sorteador do navegador, que é
// o mesmo criptográfico usado na roleta.
function sorteioRapido(entrada, quantos) {
  const nomes = String(entrada || '').split(',').map(n => n.trim()).filter(Boolean);
  if (nomes.length < 2) return 'Preciso de pelo menos dois nomes, separados por vírgula.';
  const quantidade = Math.max(1, Math.min(nomes.length, Number(quantos) || 1));
  const resto = [...nomes];
  const sorteados = [];
  while (sorteados.length < quantidade) {
    const bytes = new Uint32Array(1);
    crypto.getRandomValues(bytes);
    sorteados.push(resto.splice(bytes[0] % resto.length, 1)[0]);
  }
  return `🎲 De ${nomes.length}: **${sorteados.join('**, **')}**`;
}

function numeroSorteado(ate) {
  const teto = Math.max(1, Math.min(1000000, Number(ate) || 1));
  const bytes = new Uint32Array(1);
  crypto.getRandomValues(bytes);
  return `🎲 De 1 a ${teto}: **${(bytes[0] % teto) + 1}**`;
}

// Cargos. Só a administração do servidor mexe nisto: dar cargo é poder, e o
// comando fica visível para todo mundo na lista do Discord.
async function comandoDeCargo(state, interacao, opcoes) {
  if (!ehAdminDoServidor(interacao)) {
    return mensagem('Esse comando é só para a administração do servidor.');
  }
  const guilda = interacao.guild_id;
  if (!guilda) return mensagem('Esse comando só funciona dentro do servidor.');
  const token = state.discord?.token;
  if (!token) return mensagem('O bot ainda não foi configurado no painel da live.');

  const sub = interacao.data?.options?.[0];
  const valores = {};
  for (const o of sub?.options || []) valores[o.name] = o.value;
  const nome = String(valores.nome || '').trim().slice(0, 100);
  if (!nome) return mensagem('Diz o nome do cargo.');

  if (sub?.name === 'criar') {
    const r = await garantirCargo(guilda, nome, { token, buscar: opcoes?.fetch });
    if (!r.ok) return mensagem('Não consegui criar o cargo: ' + r.erro);
    return mensagem(r.criado ? `Cargo **${nome}** criado.` : `O cargo **${nome}** já existia, aproveitei ele.`);
  }
  if (sub?.name === 'dar') {
    const pessoa = String(valores.pessoa || '');
    if (!pessoa) return mensagem('Diz quem recebe o cargo.');
    const r = await garantirCargo(guilda, nome, { token, buscar: opcoes?.fetch });
    if (!r.ok) return mensagem('Não consegui preparar o cargo: ' + r.erro);
    const dado = await darCargo(guilda, pessoa, r.cargo.id, { token, buscar: opcoes?.fetch });
    if (!dado.ok) {
      return mensagem('Criei o cargo mas não consegui dar: ' + dado.erro
        + '\nNormalmente é o cargo do bot estar abaixo do cargo que ele tenta dar.');
    }
    return mensagem(`Pronto: <@${pessoa}> agora tem **${nome}**.`);
  }
  return mensagem('Não conheço esse subcomando.');
}

// Porta de entrada: recebe a interação já conferida e devolve a resposta.
export async function responderInteracao(state, interacao, opcoes = {}) {
  if (interacao?.type === TIPO.PING) return respostaJson({ type: RESPOSTA.PONG });
  if (interacao?.type !== TIPO.COMANDO) return mensagem('Não sei lidar com isso ainda.');

  const { nome } = lerComando(interacao);
  switch (nome) {
    case 'roleta': return mensagem(textoDaRodada(state), { soParaVoce: false });
    case 'premios': return mensagem(textoDosPremios(state), { soParaVoce: false });
    case 'corrida': return mensagem(textoDaCorrida(state), { soParaVoce: false });
    case 'ganhadores': return mensagem(textoDosGanhadores(state), { soParaVoce: false });
    case 'indicacoes': return mensagem(
      'O ranking de indicações fica em ' + linkDoSite(state), { soParaVoce: false });
    case 'pistas': return mensagem(textoDasPistas(), { soParaVoce: false });
    case 'ajuda': return mensagem(textoDaAjuda());
    case 'proximo': return mensagem(textoDoProximo(state), { soParaVoce: false });
    case 'perfil': {
      const quem = lerComando(interacao);
      const alvo = quem.opcoes.pessoa
        ? (interacao.data?.resolved?.users?.[quem.opcoes.pessoa]?.global_name
          || interacao.data?.resolved?.users?.[quem.opcoes.pessoa]?.username)
        : (quem.usuario?.global_name || quem.usuario?.username);
      return mensagem(textoDoPerfil(state, alvo), { soParaVoce: false });
    }
    case 'sorteio': {
      const { opcoes: o } = lerComando(interacao);
      return mensagem(sorteioRapido(o.entre, o.quantos), { soParaVoce: false });
    }
    case 'numero': {
      const { opcoes: o } = lerComando(interacao);
      return mensagem(numeroSorteado(o.ate), { soParaVoce: false });
    }
    case 'cargo': return comandoDeCargo(state, interacao, opcoes);
    default: return mensagem('Não conheço esse comando.');
  }
}
