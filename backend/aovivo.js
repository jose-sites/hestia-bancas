// A corrida ao vivo dentro do Discord.
//
// O Discord não transmite vídeo por bot, mas deixa editar uma mensagem. Então
// a corrida ao vivo é uma mensagem só, reescrita a cada poucos segundos com o
// placar de agora: volta, fase e quem está na frente.
//
// A posição não é a do fim da volta: ela é interpolada entre onde a pessoa
// partiu e onde vai chegar, pela mesma conta que o navegador usa para animar.
// Assim o que está no Discord é o mesmo que está na tela da live, e não um
// resumo que só mexe quando a volta vira.
//
// Editar custa uma chamada. Por isso o compasso é de 4 segundos: dá para ver
// as posições mexendo e fica longe do limite do Discord, que é 5 edições em
// 5 segundos por canal.

import { GAMES, META, armaDe } from '../docs/dynamics.js';
import { chamarDiscord, mandarNoCanal } from './discord.js';
import { COR } from './avisos.js';

export const COMPASSO = 4000;
export const QUANTOS_NO_PLACAR = 6;

export function aoVivoVazio() {
  return { canal: '', mensagem: '', dynId: '', em: 0, proximo: 0 };
}

// Onde cada um está agora. Durante a volta, entre a partida e a chegada; na
// janela e na foto, parados onde a volta terminou.
export function posicoesAgora(dyn, agora = Date.now()) {
  const c = dyn?.corrida;
  if (!c) return [];
  const partidas = c.partidas || [];
  const fim = c.posicao || [];
  if (c.fase !== 'correndo') return fim.map(p => p);
  const total = Math.max(1, (c.fim || 0) - (c.inicio || 0));
  const t = Math.min(1, Math.max(0, (agora - (c.inicio || 0)) / total));
  return fim.map((destino, i) => {
    const partida = partidas[i] ?? 0;
    return partida + (destino - partida) * t;
  });
}

const barra = (fracao) => {
  const cheios = Math.max(0, Math.min(10, Math.round(fracao * 10)));
  return '█'.repeat(cheios) + '░'.repeat(10 - cheios);
};

// O placar. Eliminado da lava aparece no fim, riscado, porque sumir da lista
// no meio da corrida confunde quem está acompanhando.
export function placar(state, dyn, agora = Date.now()) {
  const jogo = GAMES[dyn.game];
  const c = dyn.corrida || {};
  const pos = posicoesAgora(dyn, agora);
  const eliminados = c.eliminados || [];
  const vivos = dyn.players
    .map((p, i) => ({ p, i, x: pos[i] ?? 0, fora: eliminados.includes(i) }))
    .sort((a, b) => (a.fora - b.fora) || (b.x - a.x));

  const medalha = ['🥇', '🥈', '🥉'];
  const linhas = vivos.slice(0, QUANTOS_NO_PLACAR).map((e, ordem) => {
    const nome = String(e.p.name || '').slice(0, 18);
    if (e.fora) return `~~${e.p.numero}. ${nome}~~ 🌋`;
    const marca = medalha[ordem] || `${ordem + 1}.`;
    return `${marca} \`${barra(e.x / META)}\` **${nome}**`;
  });
  const sobrando = dyn.players.length - Math.min(dyn.players.length, QUANTOS_NO_PLACAR);

  const terminou = dyn.phase === 'done';
  const fase = terminou ? 'terminou'
    : c.fase === 'janela' ? 'janela de ' + armaDe(dyn.game).nome
    : c.fase === 'foto' ? 'foto na linha'
    : 'correndo';

  return {
    embeds: [{
      author: { name: 'Hestia Bancas', url: state.siteUrl || 'https://hestiafps.fun/' },
      title: (terminou ? '🏁 ' : '🔴 AO VIVO · ') + jogo.nome,
      url: (state.siteUrl || 'https://hestiafps.fun/').replace(/\/+$/, '') + '/#dinamicas',
      description: linhas.join('\n') + (sobrando > 0 ? `\n*e mais ${sobrando}*` : ''),
      color: terminou ? COR.ouro : dyn.game === 'lava' ? COR.lava : COR.rosa,
      fields: [
        { name: 'Volta', value: `${c.volta || 1}/${dyn.config?.voltas || 3}`, inline: true },
        { name: 'Agora', value: fase, inline: true },
        { name: 'Na pista', value: String(dyn.players.length), inline: true },
      ],
      footer: { text: terminou ? 'hestiafps.fun' : 'atualiza a cada 4s · hestiafps.fun' },
      timestamp: new Date(agora).toISOString(),
    }],
    allowed_mentions: { parse: [] },
  };
}

// --------------------------------------------------------------- mensagem

// Abre a transmissão num canal. Devolve o que o /corrida precisa responder.
export async function abrirAoVivo(state, canal, opcoes = {}) {
  const dyn = state.dynamics;
  const agora = opcoes.agora ?? Date.now();
  if (!dyn || dyn.phase !== 'running') return { erro: 'Nenhuma corrida rolando agora.' };
  if (!state.discord?.token) return { erro: 'O bot ainda não está configurado.' };

  const atual = state.aoVivo;
  if (atual?.mensagem && atual.dynId === dyn.id && atual.canal === canal) {
    return { jaAberta: true, canal: atual.canal, mensagem: atual.mensagem };
  }
  const r = await mandarNoCanal(canal, '', {
    token: state.discord.token, buscar: opcoes.fetch, extra: placar(state, dyn, agora),
  });
  if (!r.ok) return { erro: 'Não consegui postar no canal: ' + (r.erro || r.status) };
  state.aoVivo = {
    canal, mensagem: r.dados?.id || '', dynId: dyn.id,
    em: agora, proximo: agora + COMPASSO,
  };
  return { aberta: true, canal, mensagem: state.aoVivo.mensagem };
}

// Reescreve a mensagem. Chamado pelo despertador, não por comando: ninguém
// fica tocando no bot para a corrida andar.
export async function atualizarAoVivo(state, opcoes = {}) {
  const v = state.aoVivo;
  const dyn = state.dynamics;
  const agora = opcoes.agora ?? Date.now();
  if (!v?.mensagem || !v.canal) return { feito: false, motivo: 'sem transmissão aberta' };
  if (!state.discord?.token) return { feito: false, motivo: 'sem token' };

  // Corrida trocada por outra: a mensagem velha não serve mais.
  if (!dyn || dyn.id !== v.dynId) {
    state.aoVivo = aoVivoVazio();
    return { feito: false, motivo: 'a corrida mudou' };
  }
  if (agora < (v.proximo || 0) && dyn.phase === 'running') {
    return { feito: false, motivo: 'ainda no compasso' };
  }

  const r = await chamarDiscord(`/channels/${v.canal}/messages/${v.mensagem}`, {
    token: state.discord.token, buscar: opcoes.fetch,
    metodo: 'PATCH', corpo: placar(state, dyn, agora),
  });
  // Mensagem apagada, canal sumido ou bot sem acesso: fecha e para de tentar.
  if (!r.ok && (r.status === 404 || r.status === 403)) {
    state.aoVivo = aoVivoVazio();
    return { feito: false, motivo: 'mensagem sumiu (' + r.status + ')' };
  }
  v.proximo = agora + COMPASSO;
  // Acabou: a última edição já saiu com o placar final, então fecha aqui.
  if (dyn.phase !== 'running') {
    state.aoVivo = aoVivoVazio();
    return { feito: r.ok, encerrou: true };
  }
  return { feito: r.ok, status: r.status };
}

// Quando a próxima edição é devida. O despertador soma isso ao resto.
export function proximaEdicao(state) {
  const v = state.aoVivo;
  if (!v?.mensagem || !state.dynamics || state.dynamics.id !== v.dynId) return 0;
  return v.proximo || 0;
}
