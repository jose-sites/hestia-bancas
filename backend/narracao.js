// Narração das corridas.
//
// Duas camadas, nessa ordem:
//
//   1. os fatos, tirados da própria corrida — quem ganhou, por quanto, quem
//      jogou mais arma, quem virou a liderança, quem a lava pegou;
//   2. o texto.
//
// O texto sai sem IA por padrão: os fatos já contam a história, e frase
// montada na mão sai na hora, não custa cota e nunca falha. A IA entra só
// como enfeite, quando tem chave sobrando, e sempre por cima dos mesmos
// fatos — ela escolhe as palavras, nunca o resultado.
//
// Se a IA não responder, demorar ou vier com bobagem, cai na frase da mão
// sem ninguém perceber. Narração é extra: nunca derruba o aviso do pódio.

import { GAMES, armaDe } from '../docs/dynamics.js';
import { perguntarIA } from './ia.js';

export const MAX_NARRACAO = 600;
export const SEGUNDOS_ESPERA = 6;

const nome = (p) => String(p?.name || 'alguém').trim() || 'alguém';

// ------------------------------------------------------------------ fatos

// Só leitura: não mexe em nada da corrida. Devolve o que der para afirmar,
// e deixa de fora o que a corrida não guardou.
export function fatosDaCorrida(dyn) {
  const c = dyn?.corrida;
  const jogo = GAMES[dyn?.game];
  if (!dyn || !jogo) return null;
  const ordem = dyn.ordem || [];
  const jogadores = dyn.players || [];
  const pos = (i) => jogadores[i];

  const fatos = {
    jogo: jogo.nome,
    cenario: dyn.game,
    arma: armaDe(dyn.game).nome,
    quantos: jogadores.length,
    voltas: c?.volta || dyn.config?.voltas || 0,
    eliminaUltimo: dyn.config?.eliminaUltimo === true,
    ganhador: ordem[0] !== undefined ? nome(pos(ordem[0])) : '',
    numero: ordem[0] !== undefined ? pos(ordem[0])?.numero : null,
    segundo: ordem[1] !== undefined ? nome(pos(ordem[1])) : '',
    terceiro: ordem[2] !== undefined ? nome(pos(ordem[2])) : '',
    foto: false, margem: null,
    maisJogou: '', quantoJogou: 0,
    maisLevou: '', quantoLevou: 0,
    virada: '', liderPerdido: '',
    primeiroEngolido: '', engolidos: 0,
  };

  if (!c) return fatos;

  // Chegada: a distância entre o primeiro e o segundo, em passos de corrida.
  // Vale só quando os dois cruzaram mesmo a linha.
  const a = ordem[0], b = ordem[1];
  if (a !== undefined && b !== undefined && c.chegada?.[a] >= 0 && c.chegada?.[b] >= 0) {
    fatos.margem = Math.abs(c.chegada[a] - c.chegada[b]);
    fatos.foto = fatos.margem <= (dyn.config?.fotoMargem ?? 0.9);
  }

  const maior = (lista) => {
    let melhor = -1, valor = 0;
    for (let i = 0; i < (lista || []).length; i++) {
      if ((lista[i] || 0) > valor) { valor = lista[i]; melhor = i; }
    }
    return { i: melhor, valor };
  };
  const jogou = maior(c.totalJogadas);
  if (jogou.i >= 0) { fatos.maisJogou = nome(pos(jogou.i)); fatos.quantoJogou = jogou.valor; }
  const levou = maior(c.totalLevadas);
  if (levou.i >= 0) { fatos.maisLevou = nome(pos(levou.i)); fatos.quantoLevou = levou.valor; }

  // Virada: liderava no fim de alguma volta e não ganhou.
  const lideres = (c.liderancas || []).filter(i => i >= 0);
  const ultimoLider = lideres[lideres.length - 1];
  if (ultimoLider !== undefined && a !== undefined && ultimoLider !== a) {
    fatos.virada = fatos.ganhador;
    fatos.liderPerdido = nome(pos(ultimoLider));
  }

  if (fatos.eliminaUltimo) {
    const engolidos = c.eliminados || [];
    fatos.engolidos = engolidos.length;
    if (engolidos.length) fatos.primeiroEngolido = nome(pos(engolidos[0]));
  }
  return fatos;
}

// --------------------------------------------------------- texto sem IA

// Escolhe sempre a mesma frase para a mesma corrida: a semente manda, então
// a narração não muda se o aviso for montado duas vezes.
function escolher(lista, semente) {
  if (!lista.length) return '';
  return lista[Math.abs(semente) % lista.length];
}

export function narracaoSemIA(fatos, semente = 0) {
  if (!fatos || !fatos.ganhador) return '';
  const partes = [];

  // Abertura: como foi a chegada.
  if (fatos.eliminaUltimo && !fatos.foto) {
    partes.push(escolher([
      `A lava subiu e **${fatos.ganhador}** foi o único que não olhou para trás.`,
      `**${fatos.ganhador}** escapou. A lava ficou com o resto.`,
      `De ${fatos.quantos} na parede, **${fatos.ganhador}** foi quem a lava não alcançou.`,
    ], semente));
  } else if (fatos.foto) {
    partes.push(escolher([
      `Foto na linha. **${fatos.ganhador}** passou por um fio na frente de ${fatos.segundo}.`,
      `Decidido na foto: **${fatos.ganhador}** e ${fatos.segundo} cruzaram quase juntos.`,
      `Não deu para ver a olho nu. Na foto, **${fatos.ganhador}** na frente de ${fatos.segundo}.`,
    ], semente));
  } else if (fatos.margem !== null && fatos.margem > 8) {
    partes.push(escolher([
      `**${fatos.ganhador}** abriu e não deu chance a ninguém.`,
      `Sobra de **${fatos.ganhador}**, que cruzou com folga sobre ${fatos.segundo}.`,
      `**${fatos.ganhador}** resolveu cedo e passeou até o fim.`,
    ], semente));
  } else {
    partes.push(escolher([
      `**${fatos.ganhador}** levou, com ${fatos.segundo} logo atrás.`,
      `Briga boa até o fim, e **${fatos.ganhador}** ficou com ela.`,
      `**${fatos.ganhador}** cruzou primeiro, ${fatos.segundo} no cangote.`,
    ], semente));
  }

  // Meio: a virada, que é o que mais rende quando acontece.
  if (fatos.virada && fatos.liderPerdido) {
    partes.push(escolher([
      `${fatos.liderPerdido} liderava na última volta e perdeu na reta final.`,
      `Virada em cima da hora: ${fatos.liderPerdido} vinha na frente.`,
      `${fatos.liderPerdido} segurou a ponta até a última volta e deixou escapar.`,
    ], semente + 1));
  } else if (fatos.primeiroEngolido) {
    partes.push(`A lava pegou ${fatos.primeiroEngolido} primeiro`
      + (fatos.engolidos > 1 ? `, e mais ${fatos.engolidos - 1} pelo caminho.` : '.'));
  }

  // Fecho: a arma, que é a parte que o chat causou.
  if (fatos.quantoJogou >= 2) {
    partes.push(escolher([
      `${fatos.maisJogou} não economizou ${fatos.arma}: ${fatos.quantoJogou} no total.`,
      `Quem mais jogou ${fatos.arma} foi ${fatos.maisJogou}, ${fatos.quantoJogou} vezes.`,
    ], semente + 2));
  }
  if (fatos.quantoLevou >= 3 && fatos.maisLevou !== fatos.maisJogou) {
    partes.push(`${fatos.maisLevou} levou ${fatos.quantoLevou} e seguiu correndo.`);
  }
  return partes.join(' ').slice(0, MAX_NARRACAO);
}

// ------------------------------------------------------------- texto com IA

// A IA recebe os fatos já apurados e a ordem de não inventar. Mesmo assim o
// texto é conferido na volta: se citar nome que não correu, é descartado.
export function pedidoParaIA(fatos) {
  const linhas = [
    `jogo: ${fatos.jogo}`,
    `participantes: ${fatos.quantos}`,
    `voltas: ${fatos.voltas}`,
    `arma da pista: ${fatos.arma}`,
    `1º lugar: ${fatos.ganhador}`,
  ];
  if (fatos.segundo) linhas.push(`2º lugar: ${fatos.segundo}`);
  if (fatos.terceiro) linhas.push(`3º lugar: ${fatos.terceiro}`);
  if (fatos.foto) linhas.push('chegada: decidida na foto, diferença mínima');
  else if (fatos.margem !== null) linhas.push(`diferença para o 2º: ${fatos.margem.toFixed(1)} passos`);
  if (fatos.virada) linhas.push(`virada: ${fatos.liderPerdido} liderava na última volta e perdeu`);
  if (fatos.quantoJogou) linhas.push(`jogou mais ${fatos.arma}: ${fatos.maisJogou} (${fatos.quantoJogou})`);
  if (fatos.quantoLevou) linhas.push(`levou mais ${fatos.arma}: ${fatos.maisLevou} (${fatos.quantoLevou})`);
  if (fatos.primeiroEngolido) linhas.push(`primeiro engolido pela lava: ${fatos.primeiroEngolido}`);

  return {
    sistema: 'Você narra corridas de uma live brasileira na Twitch. '
      + 'Escreva 2 ou 3 frases curtas, em português do Brasil, animado mas sem gritar. '
      + 'Use SOMENTE os fatos da lista: não invente nome, posição, tempo nem acontecimento. '
      + 'Não use hashtag, emoji, link, nem @. Negrito só no nome de quem ganhou. '
      + 'Máximo de 400 caracteres. Responda apenas a narração, sem título.',
    mensagens: [{ role: 'user', content: 'Fatos da corrida:\n' + linhas.join('\n') }],
    maxTokens: 220,
    temperatura: 0.8,
  };
}

// Tira o que quebraria o embed ou marcaria gente sem querer.
export function limpar(texto) {
  return String(texto || '')
    .replace(/<@!?\d+>|<@&\d+>/g, '')      // menção de gente e de cargo
    .replace(/@(everyone|here)/gi, '')
    .replace(/https?:\/\/\S+/g, '')         // link inventado
    .replace(/^#{1,6}\s*/gm, '')            // título, que no embed fica enorme
    .replace(/[`>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_NARRACAO);
}

// Confere se a IA ficou nos fatos. Nome de gente que não correu é o erro que
// mais importa pegar: narração errada vira discussão no chat.
export function textoConfere(texto, fatos, jogadores = []) {
  if (!texto || texto.length < 20) return false;
  const nomes = jogadores.map(p => nome(p).toLowerCase()).filter(n => n.length >= 4);
  const citados = texto.toLowerCase().match(/\*\*([^*]+)\*\*/g) || [];
  for (const bruto of citados) {
    const citado = bruto.replace(/\*/g, '').trim().toLowerCase();
    if (citado.length < 4) continue;
    if (!nomes.some(n => n.includes(citado) || citado.includes(n))) return false;
  }
  // Quem ganhou tem que aparecer. Narração sem o ganhador não serve.
  return texto.toLowerCase().includes(fatos.ganhador.toLowerCase());
}

// ------------------------------------------------------------------ porta

export async function narrar(state, dyn, opcoes = {}) {
  const fatos = fatosDaCorrida(dyn);
  if (!fatos || !fatos.ganhador) return { texto: '', fonte: 'nada' };
  const semIA = narracaoSemIA(fatos, (dyn.seed || 0) >>> 0);
  const querIA = opcoes.comIA ?? state?.narracao?.comIA ?? true;
  if (!querIA) return { texto: semIA, fonte: 'mao' };

  // A corrida não espera: passado o prazo, vai a frase da mão.
  const corta = AbortSignal.timeout?.((opcoes.segundos ?? SEGUNDOS_ESPERA) * 1000);
  let resposta = null;
  try {
    resposta = await perguntarIA(state, pedidoParaIA(fatos), { ...opcoes, signal: corta });
  } catch {
    resposta = null;
  }
  if (!resposta) return { texto: semIA, fonte: 'mao' };

  const limpo = limpar(resposta.texto);
  if (!textoConfere(limpo, fatos, dyn.players)) {
    return { texto: semIA, fonte: 'mao', descartado: limpo.slice(0, 120) };
  }
  return { texto: limpo, fonte: 'ia', chave: resposta.chave };
}
