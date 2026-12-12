// Cargo automático quando o prêmio é entregue.
//
// A Hestia marca a entrega no painel, como sempre. Se aquela pessoa tiver o
// Discord vinculado, o bot dá o cargo e manda uma mensagem direta avisando.
// Ela não precisa pedir nada, e a Hestia não precisa procurar ninguém na
// lista de membros do servidor.
//
// Tudo aqui é extra em cima da entrega. A entrega já aconteceu quando este
// arquivo roda: nada daqui pode desfazê-la nem fazê-la falhar. Por isso cada
// passo é tentado e, se der errado, só fica registrado no state para a
// Hestia ver depois.

import { darCargo, garantirCargo, mandarDM } from './discord.js';
import { discordDe, vinculoDaTwitch } from './vinculo.js';

export const CARGO_PADRAO = 'Premiado';
export const MAX_REGISTROS = 50;

export function premiadoVazio() {
  return { ultimos: [] };
}

function anotar(state, registro) {
  state.premiado ||= premiadoVazio();
  state.premiado.ultimos.unshift({ ...registro, em: Date.now() });
  state.premiado.ultimos = state.premiado.ultimos.slice(0, MAX_REGISTROS);
  return registro;
}

function cartaoDoPremio(entrada, vinculo, site) {
  const premio = String(entrada?.prize || 'seu prêmio').trim();
  return {
    embeds: [{
      author: { name: 'Hestia Bancas', url: site },
      title: '🎁 Prêmio entregue',
      description: `**${premio}** saiu para você.`
        + (vinculo?.nome ? `\nNa Twitch: **${vinculo.nome}**` : ''),
      color: 0xffd58b,
      footer: { text: 'hestiafps.fun' },
      timestamp: new Date().toISOString(),
    }],
    allowed_mentions: { parse: [] },
  };
}

// Chamado depois que a entrega foi gravada. Devolve o que aconteceu, para o
// Worker poder contar no painel sem ter que adivinhar.
export async function premiarNoDiscord(state, entrada, opcoes = {}) {
  const twitchId = entrada?.person?.id;
  if (!twitchId) return { feito: false, motivo: 'entrega sem pessoa' };

  const discordId = discordDe(state, twitchId);
  if (!discordId) return { feito: false, motivo: 'sem Discord vinculado' };

  const token = state.discord?.token;
  const guilda = state.discord?.guildId;
  if (!token || !guilda) return { feito: false, motivo: 'bot não configurado' };

  const buscar = opcoes.fetch;
  const nomeDoCargo = String(state.vinculos?.cargoGanhador || CARGO_PADRAO).trim() || CARGO_PADRAO;
  const vinculo = vinculoDaTwitch(state, twitchId);
  const site = state.siteUrl || 'https://hestiafps.fun/';
  const resultado = { feito: false, discordId, cargo: nomeDoCargo, premio: entrada.prize || '' };

  // O cargo primeiro, que é o que fica. A mensagem é cortesia.
  try {
    const achado = await garantirCargo(guilda, nomeDoCargo, { token, buscar });
    if (!achado?.ok || !achado.cargo?.id) {
      resultado.motivo = 'não consegui criar o cargo: ' + (achado?.erro || 'sem id');
      return anotar(state, resultado);
    }
    const deu = await darCargo(guilda, discordId, achado.cargo.id, { token, buscar });
    if (!deu?.ok) {
      resultado.motivo = 'não consegui dar o cargo: ' + (deu?.erro || 'recusado');
      return anotar(state, resultado);
    }
    resultado.feito = true;
    resultado.cargoId = achado.cargo.id;
    resultado.cargoCriado = achado.criado === true;
  } catch (erro) {
    resultado.motivo = 'erro ao dar o cargo: ' + (erro?.message || 'desconhecido');
    return anotar(state, resultado);
  }

  // DM fechada é escolha da pessoa, não falha nossa: o cargo já está dado.
  try {
    const dm = await mandarDM(discordId, '', {
      token, buscar, extra: cartaoDoPremio(entrada, vinculo, site),
    });
    resultado.avisou = Boolean(dm?.ok);
  } catch {
    resultado.avisou = false;
  }
  return anotar(state, resultado);
}
