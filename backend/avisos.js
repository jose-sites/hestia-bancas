// Avisos automáticos no Discord.
//
// Ninguém precisa mandar comando: quando a rodada abre, quando sai o
// ganhador, quando uma corrida termina, o bot posta sozinho no canal.
//
// Nada aqui usa IA. É o site falando o que aconteceu, com o texto montado na
// mão, que sai na hora e não custa cota nenhuma.
//
// O jeito de saber o que mudou é guardar em state.avisado o que já foi
// contado. Comparar com uma cópia anterior do estado sairia caro e daria
// aviso repetido quando o Worker reiniciasse no meio.

import { GAMES, PISTAS, armaDe } from '../docs/dynamics.js';

export const COR = {
  roxo: 0xbd91ff,
  verde: 0x88efdb,
  ouro: 0xffd58b,
  rosa: 0xff9dd5,
  lava: 0xe03a0c,
};

export function avisadoVazio() {
  return { roundId: '', fase: '', resultId: '', dynId: '', dynFase: '', dynVolta: 0 };
}

const naoVazio = (texto) => String(texto || '').trim();

// "Sorteio das 18h" vira parte da frase; sem título vira só "o sorteio".
function comoChamar(round) {
  const titulo = naoVazio(round?.title);
  return titulo || 'o sorteio';
}

function horaDe(ms) {
  // Horário de Brasília, que é onde a live acontece.
  return new Date(ms).toLocaleTimeString('pt-BR', {
    hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo',
  });
}

function embed(campos) {
  return { ...campos, timestamp: new Date().toISOString() };
}

// Aberta: o aviso que mais importa, porque é o convite.
function avisoAbriu(state) {
  const r = state.round;
  const minutos = Math.max(1, Math.round((r.endAt - Date.now()) / 60000));
  return {
    chave: 'abriu',
    conteudo: '',
    embeds: [embed({
      title: '🎟️ Inscrições abertas — ' + comoChamar(r),
      description: `Entra agora em ${state.siteUrl || 'https://hestiafps.fun/'}`,
      color: COR.verde,
      fields: [
        { name: 'Fecha em', value: `~${minutos} min`, inline: true },
        { name: 'Prêmios em jogo', value: String((state.prizes || []).filter(p => p.stock > 0).length), inline: true },
      ],
    })],
  };
}

function avisoFechou(state) {
  const r = state.round;
  const quantos = (r.people || []).length;
  return {
    chave: 'fechou',
    embeds: [embed({
      title: '🔒 Inscrições fechadas',
      description: `${quantos} ${quantos === 1 ? 'pessoa está' : 'pessoas estão'} na roleta de ${comoChamar(r)}. O giro vem já.`,
      color: COR.roxo,
    })],
  };
}

// Durante o giro o vencedor não é contado: o site inteiro segura isso, e o
// Discord não pode ser o furo.
function avisoGirando() {
  return {
    chave: 'girando',
    embeds: [embed({
      title: '🎡 A roleta está girando',
      description: 'Ninguém sabe ainda. Corre para o site para ver parar.',
      color: COR.roxo,
    })],
  };
}

function avisoConfirmar(state) {
  const r = state.round;
  const segundos = Math.max(0, Math.round((r.claimAt - Date.now()) / 1000));
  return {
    chave: 'confirmar',
    embeds: [embed({
      title: '⏳ Temos alguém sorteado',
      description: segundos
        ? `A pessoa tem ${segundos} segundos para confirmar no site ou no chat.`
        : 'Esperando a confirmação.',
      color: COR.ouro,
    })],
  };
}

// O aviso grande: quem ganhou o quê, com o nome do sorteio junto.
function avisoGanhador(state) {
  const r = state.round;
  const res = r.result;
  const campos = [
    { name: 'Prêmio', value: naoVazio(res.prize) || '—', inline: true },
  ];
  if (naoVazio(res.platform)) campos.push({ name: 'Plataforma', value: naoVazio(res.platform), inline: true });
  return {
    chave: 'ganhador:' + res.id,
    conteudo: '',
    embeds: [embed({
      title: '🏆 Ganhador de ' + comoChamar(r),
      description: `**${naoVazio(res.person?.name) || 'Alguém'}** levou **${naoVazio(res.prize)}**`,
      color: COR.ouro,
      fields: campos,
      thumbnail: res.person?.avatar ? { url: res.person.avatar } : undefined,
      footer: { text: 'Sorteado às ' + horaDe(Date.now()) },
    })],
  };
}

function avisoDinamicaComecou(state) {
  const d = state.dynamics;
  const jogo = GAMES[d.game];
  return {
    chave: 'dyn:' + d.id,
    embeds: [embed({
      title: (jogo.emoji || '🏁') + ' ' + jogo.nome + ' começou',
      description: jogo.resumo,
      color: d.game === 'lava' ? COR.lava : COR.rosa,
      fields: [
        { name: 'Na pista', value: String((d.players || []).length), inline: true },
        { name: 'Voltas', value: String(d.config?.voltas || 3), inline: true },
        { name: 'Arma', value: armaDe(d.game).nome, inline: true },
      ],
    })],
  };
}

function avisoPodio(state) {
  const d = state.dynamics;
  const jogo = GAMES[d.game];
  const medalha = ['🥇', '🥈', '🥉'];
  const lista = (d.winners || []).slice(0, 3)
    .map((w, i) => `${medalha[i] || '•'} **${naoVazio(w.name)}**`).join('\n');
  return {
    chave: 'podio:' + d.id,
    // Quem solta o aviso enche isso com a narração. Aqui não, porque narrar
    // pode esperar rede e este arquivo é todo síncrono e de graça.
    narraCorrida: true,
    embeds: [embed({
      title: '🏁 Pódio · ' + jogo.nome,
      description: lista || 'Sem pódio.',
      color: COR.ouro,
    })],
  };
}

// O que mudou desde o último aviso. Devolve a lista a postar e já marca o
// que foi contado, para não repetir no próximo /state.
export function avisosPendentes(state, { avisarRodada = true, avisarDinamica = true } = {}) {
  state.avisado ||= avisadoVazio();
  const marca = state.avisado;
  const saida = [];
  const r = state.round;

  if (avisarRodada && r) {
    // Rodada nova zera a marca: cada rodada conta a própria história.
    if (marca.roundId !== r.id) {
      marca.roundId = r.id;
      marca.fase = '';
      marca.resultId = '';
    }
    if (marca.fase !== r.phase) {
      marca.fase = r.phase;
      if (r.phase === 'open') saida.push(avisoAbriu(state));
      else if (r.phase === 'closed') saida.push(avisoFechou(state));
      else if (r.phase === 'peopleSpin') saida.push(avisoGirando());
      else if (r.phase === 'claim') saida.push(avisoConfirmar(state));
    }
    // O resultado só é contado depois da hora de revelar, que é quando a
    // roleta de prêmios para. Antes disso seria entregar o final.
    const res = r.result;
    if (res && res.id !== marca.resultId && res.revealAt <= Date.now() && !res.cancelled) {
      marca.resultId = res.id;
      saida.push(avisoGanhador(state));
    }
  }

  const d = state.dynamics;
  if (avisarDinamica && d && PISTAS.includes(d.game)) {
    if (d.phase === 'running' && marca.dynId !== d.id) {
      marca.dynId = d.id;
      marca.dynFase = 'running';
      saida.push(avisoDinamicaComecou(state));
    }
    if (d.phase === 'done' && marca.dynFase !== 'done:' + d.id) {
      marca.dynFase = 'done:' + d.id;
      saida.push(avisoPodio(state));
    }
  }
  return saida;
}
