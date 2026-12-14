// Limpeza do canal do bolão a cada resultado.
//
// Quando uma luta sai, quem errou está fora. O cartão dessa pessoa continuar
// no canal só confunde quem chega depois, então ele é apagado e, no lugar,
// entra um cartão dizendo quem ainda está vivo.
//
// Os cartões são achados pelo nome que está escrito neles, não por um id
// guardado. É de propósito: assim funciona também para os cartões que já
// estavam no canal antes disto existir.
//
// Nada aqui pode derrubar o resultado da luta, que é o que importa. O
// resultado já está gravado quando esta parte roda.

import { chamarDiscord, mandarNoCanal } from './discord.js';
import { placar } from './bolao.js';

export const MAX_VARRIDAS = 100;
// O Discord recusa apagar em lote mensagem com mais de 14 dias.
const QUATORZE_DIAS = 14 * 24 * 3600 * 1000;

const sufixo = ' palpitou';

// Lê os cartões de palpite que estão no canal e diz de quem é cada um.
export async function cartoesNoCanal(canal, tituloDoBolao, opcoes = {}) {
  const r = await chamarDiscord(`/channels/${canal}/messages?limit=${MAX_VARRIDAS}`, {
    token: opcoes.token, buscar: opcoes.fetch,
  });
  if (!r.ok || !Array.isArray(r.dados)) return { erro: r.erro || ('status ' + r.status), lista: [] };
  const lista = [];
  for (const msg of r.dados) {
    const e = msg.embeds?.[0];
    const nome = e?.author?.name || '';
    // Só cartão de palpite deste bolão. Sem as duas conferências dá para
    // apagar mensagem de outra gente, que é o erro caro aqui.
    if (!nome.endsWith(sufixo)) continue;
    if (tituloDoBolao && !String(e.title || '').includes(tituloDoBolao)) continue;
    lista.push({ id: msg.id, nome: nome.slice(0, -sufixo.length).trim() });
  }
  return { lista };
}

// Apaga os cartões de quem já errou alguma. Devolve quantos saíram.
export async function limparEliminados(state, opcoes = {}) {
  const b = state.bolao;
  if (!b?.canal || !state.discord?.token) return { feito: false, motivo: 'sem canal ou sem bot' };

  const caidos = new Set(placar(b).filter(e => !e.vivo).map(e => e.nome));
  if (!caidos.size) return { feito: true, apagados: 0 };

  const { lista, erro } = await cartoesNoCanal(b.canal, b.titulo, {
    token: state.discord.token, fetch: opcoes.fetch,
  });
  if (erro) return { feito: false, motivo: 'não consegui ler o canal: ' + erro };

  const agora = opcoes.agora ?? Date.now();
  const alvos = lista.filter(c => caidos.has(c.nome))
    // Mensagem velha demais o Discord não apaga em lote; deixa quieta.
    .filter(c => agora - Number((BigInt(c.id) >> 22n) + 1420070400000n) < QUATORZE_DIAS)
    .map(c => c.id);
  if (!alvos.length) return { feito: true, apagados: 0 };

  // Em lote quando dá, porque uma chamada por mensagem bate no limite do
  // Discord rápido. O lote precisa de pelo menos duas.
  if (alvos.length >= 2) {
    const r = await chamarDiscord(`/channels/${b.canal}/messages/bulk-delete`, {
      token: state.discord.token, buscar: opcoes.fetch,
      metodo: 'POST', corpo: { messages: alvos.slice(0, 100) },
    });
    if (r.ok) return { feito: true, apagados: Math.min(alvos.length, 100) };
    // Lote recusado: tenta uma a uma antes de desistir.
  }
  let apagados = 0;
  for (const id of alvos.slice(0, 20)) {
    const r = await chamarDiscord(`/channels/${b.canal}/messages/${id}`, {
      token: state.discord.token, buscar: opcoes.fetch, metodo: 'DELETE',
    });
    if (r.ok) apagados++;
  }
  return { feito: true, apagados };
}

// O cartão de quem sobrou, que entra no lugar dos que saíram.
export function cartaoDosVivos(b, luta) {
  const linhas = placar(b);
  const vivos = linhas.filter(e => e.vivo && e.completo);
  const decididas = b.lutas.filter(l => l.resultado).length;
  const vencedor = luta ? (luta.resultado === 1 ? luta.a : luta.c) : '';
  const perdedor = luta ? (luta.resultado === 1 ? luta.c : luta.a) : '';

  const nomes = vivos.map(e => e.nome);
  const cabe = [];
  let tamanho = 0;
  for (const n of nomes) {
    if (tamanho + n.length + 2 > 3800) break;
    cabe.push(n);
    tamanho += n.length + 2;
  }
  const sobrando = nomes.length - cabe.length;

  return {
    embeds: [{
      title: luta ? `✅ ${vencedor} venceu` : '📋 Como está o bolão',
      description: vivos.length
        ? cabe.join(' · ') + (sobrando > 0 ? ` e mais ${sobrando}` : '')
        : 'Ninguém está mais com o card limpo.',
      color: vivos.length ? 0x88efdb : 0xe03a0c,
      fields: [
        { name: 'Ainda vivos', value: String(vivos.length), inline: true },
        { name: 'Lutas decididas', value: `${decididas}/${b.lutas.length}`, inline: true },
      ].concat(perdedor ? [{ name: 'Caiu', value: `quem apostou em ${perdedor}`, inline: true }] : []),
      footer: { text: 'hestiafps.fun' },
      timestamp: new Date().toISOString(),
    }],
    allowed_mentions: { parse: [] },
  };
}

// Tudo junto: apaga quem caiu e anuncia quem sobrou.
export async function depoisDoResultado(state, luta, opcoes = {}) {
  const b = state.bolao;
  if (!b?.canal || !state.discord?.token) return { feito: false };
  const saiu = await limparEliminados(state, opcoes).catch(() => ({ apagados: 0 }));
  const anuncio = await mandarNoCanal(b.canal, '', {
    token: state.discord.token, buscar: opcoes.fetch, extra: cartaoDosVivos(b, luta),
  }).catch(() => ({ ok: false }));
  return { feito: true, apagados: saiu.apagados || 0, anunciou: Boolean(anuncio.ok) };
}
