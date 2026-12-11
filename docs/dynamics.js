// Motor das dinâmicas da Hestia Bancas.
// Arquivo novo: nada aqui altera o comportamento das roletas em engine.js.
// Roda igual no navegador e no Worker (usa só crypto, sem DOM).

export const DYN_VERSION = 1;

// ---------------------------------------------------------------- utilidades

function require(condition, message) {
  if (!condition) throw new Error(message);
}

function integer(value, min, max, label) {
  const number = Number(value);
  require(Number.isInteger(number) && number >= min && number <= max, `${label}: escolha de ${min} a ${max}.`);
  return number;
}

// Sorteio sem viés para listas pequenas e médias.
function randomIndex(max) {
  if (max <= 1) return 0;
  const sample = new Uint32Array(1);
  const cutoff = 2 ** 32 - (2 ** 32 % max);
  do crypto.getRandomValues(sample); while (sample[0] >= cutoff);
  return sample[0] % max;
}

function shuffle(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function randomSeed() {
  const sample = new Uint32Array(1);
  crypto.getRandomValues(sample);
  return sample[0];
}

// Gerador determinístico: o servidor manda só a semente e o navegador
// reproduz exatamente a mesma corrida, escalada, disputa ou mina.
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- catálogo

export const CORES = ['#bd91ff', '#88efdb', '#ff9dd5', '#ffd58b', '#a2b5ff', '#e1a6ff',
  '#7ce0ff', '#ffb38a', '#c0ff9d', '#ff8fa3', '#d9b3ff', '#9affc8',
  '#ffd0f0', '#b0e8ff', '#ffe98a', '#9f9dff', '#ff9d9d', '#8affef',
  '#e8ff9d', '#ffa8d8', '#a8ffd0', '#cdb0ff', '#ffc49d', '#9dd4ff',
  '#f4a8ff', '#aaffb8', '#ffe0a8', '#b8b0ff', '#ff9dc4', '#a8f0ff'];

export const GAMES = {
  corrida: {
    nome: 'Corrida de Cavalos', publico: false, decide: false,
    resumo: 'Cada pessoa recebe um cavalo com número e cor. A corrida tem voltas, e entre elas os jóqueis jogam lama uns nos outros.',
    maxPlayers: 30, minPlayers: 2, defaultSeats: 15,
  },
  blackjack: {
    nome: 'Blackjack', publico: true, decide: true,
    resumo: 'Mesa de 21 com baralho de verdade. Cada pessoa pede, para, dobra ou divide pelo celular. Ganha quem terminar com a maior banca.',
    maxPlayers: 30, minPlayers: 1, defaultSeats: 7,
  },
  bacara: {
    nome: 'Bacará', publico: true, decide: true,
    resumo: 'Punto Banco com a tabela oficial da terceira carta. Cada pessoa aposta em Punto, Banco ou Empate pelo celular.',
    maxPlayers: 30, minPlayers: 1, defaultSeats: 14,
  },
  escalada: {
    nome: 'Escalada do Macaco', publico: false, decide: false,
    resumo: 'Subida no cipó em voltas. Entre uma volta e outra, quem está subindo joga banana nos outros. Os primeiros no topo levam.',
    maxPlayers: 30, minPlayers: 2, defaultSeats: 15,
  },
  futebol: {
    nome: 'Disputa de Pênaltis', publico: false, decide: false,
    resumo: 'Todo mundo bate cinco pênaltis. Os melhores vão para o mata-mata até sobrar o pódio.',
    maxPlayers: 30, minPlayers: 2, defaultSeats: 30,
  },
  mina: {
    nome: 'Mina de Ouro', publico: false, decide: false,
    resumo: 'Cada rodada todo mundo escolhe uma pedra. Quem achar bomba sai. Os últimos de pé ganham.',
    maxPlayers: 30, minPlayers: 3, defaultSeats: 30,
  },
};

export const GAME_IDS = Object.keys(GAMES);

// --------------------------------------------------- distribuição de mesas
// Atende qualquer número de pessoas, não só 3, 5, 10, 15, 25 ou 30:
// "unica" monta uma mesa só com exatamente N lugares (3, 6, 7, 8, 9, 10, 11…).
// "cassino" respeita o limite real da mesa e abre mesas paralelas com
// eliminatórias: os melhores de cada mesa vão para a mesa final.
export const LIMITE_REAL = { blackjack: 7, bacara: 14 };

export function seatPlan(game, total, mesa = 'unica') {
  const limite = LIMITE_REAL[game] || 30;
  if (total <= 0) return [];
  if (mesa === 'unica' || total <= limite) return [total];
  const mesas = Math.ceil(total / limite);
  const base = Math.floor(total / mesas);
  const resto = total % mesas;
  return Array.from({ length: mesas }, (_, i) => base + (i < resto ? 1 : 0));
}

// Posição de cada lugar num arco, para a interface desenhar a mesa.
// Funciona para 1 a 30 lugares sem tabela fixa.
export function seatLayout(count) {
  if (count <= 0) return [];
  if (count <= 9) {
    const span = Math.min(Math.PI * 0.92, 0.34 * Math.max(1, count - 1) + 0.34);
    return Array.from({ length: count }, (_, i) => {
      const t = count === 1 ? 0.5 : i / (count - 1);
      const angle = Math.PI / 2 + span * (t - 0.5);
      return { fila: 0, x: 0.5 + Math.cos(angle) * 0.42 * -1, y: 0.18 + Math.sin(angle) * 0.62, angle };
    });
  }
  // Acima de nove pessoas a mesa cresce em filas, para caber 10 a 30 nomes.
  const filas = count <= 16 ? 2 : count <= 24 ? 3 : 4;
  const porFila = Math.ceil(count / filas);
  return Array.from({ length: count }, (_, i) => {
    const fila = Math.floor(i / porFila);
    const naFila = i % porFila;
    const tamanho = Math.min(porFila, count - fila * porFila);
    const t = tamanho === 1 ? 0.5 : naFila / (tamanho - 1);
    return { fila, x: 0.08 + t * 0.84, y: 0.42 + fila * (0.52 / filas), angle: Math.PI / 2 };
  });
}

// ---------------------------------------------------------------- baralho

const NAIPES = ['♠', '♥', '♦', '♣'];
const FIGURAS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

function newShoe(decks) {
  const cards = [];
  for (let d = 0; d < decks; d++)
    for (const naipe of NAIPES)
      for (const figura of FIGURAS) cards.push(figura + naipe);
  return shuffle(cards);
}

export function cardFace(card) {
  return { figura: card.slice(0, -1), naipe: card.slice(-1), vermelho: '♥♦'.includes(card.slice(-1)) };
}

// Valor no blackjack: ás vale 11 e cai para 1 quando estoura.
export function bjValue(cards) {
  let total = 0;
  let ases = 0;
  for (const card of cards) {
    const figura = card.slice(0, -1);
    if (figura === 'A') { ases++; total += 11; }
    else if (['10', 'J', 'Q', 'K'].includes(figura)) total += 10;
    else total += Number(figura);
  }
  let soft = ases > 0;
  while (total > 21 && ases > 0) { total -= 10; ases--; }
  if (total > 21 || ases === 0) soft = false;
  return { total, soft, estourou: total > 21 };
}

export function isBlackjack(cards) {
  return cards.length === 2 && bjValue(cards).total === 21;
}

// Valor no bacará: dezenas e figuras valem zero, conta só a unidade.
export function bacValue(cards) {
  let total = 0;
  for (const card of cards) {
    const figura = card.slice(0, -1);
    if (figura === 'A') total += 1;
    else if (['10', 'J', 'Q', 'K'].includes(figura)) total += 0;
    else total += Number(figura);
  }
  return total % 10;
}

// Tabela oficial da terceira carta do Punto Banco.
// Punto pede com 0 a 5 e para com 6 ou 7.
// Banco, quando Punto pediu, decide pela carta que Punto tirou.
const TABELA_BANCO = {
  0: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  1: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  2: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  3: [0, 1, 2, 3, 4, 5, 6, 7, 9],
  4: [2, 3, 4, 5, 6, 7],
  5: [4, 5, 6, 7],
  6: [6, 7],
  7: [],
};

export function bancoPede(totalBanco, terceiraPunto) {
  if (totalBanco >= 7) return false;
  if (terceiraPunto === null) return totalBanco <= 5;
  return (TABELA_BANCO[totalBanco] || []).includes(terceiraPunto);
}

// Joga uma mão completa de bacará e devolve o passo a passo para a animação.
export function playBacaraCoup(shoe) {
  const tirar = () => shoe.shift();
  const punto = [tirar(), tirar()];
  const banco = [tirar(), tirar()];
  const passos = [{ tipo: 'inicial', punto: [...punto], banco: [...banco] }];
  const naturalPunto = bacValue(punto) >= 8;
  const naturalBanco = bacValue(banco) >= 8;
  let terceiraPunto = null;
  if (!naturalPunto && !naturalBanco) {
    if (bacValue(punto) <= 5) {
      const card = tirar();
      punto.push(card);
      terceiraPunto = bacValue([card]);
      passos.push({ tipo: 'punto', card });
    }
    if (bancoPede(bacValue(banco), terceiraPunto)) {
      const card = tirar();
      banco.push(card);
      passos.push({ tipo: 'banco', card });
    }
  }
  const totalPunto = bacValue(punto);
  const totalBanco = bacValue(banco);
  const vencedor = totalPunto > totalBanco ? 'punto' : totalBanco > totalPunto ? 'banco' : 'empate';
  return { punto, banco, totalPunto, totalBanco, vencedor, passos, natural: naturalPunto || naturalBanco };
}

// Estratégia básica, usada quando o prazo da pessoa termina sem resposta.
export function basicStrategy(cards, upcard, podeDobrar, podeDividir) {
  const { total, soft } = bjValue(cards);
  const figura = upcard.slice(0, -1);
  const dealer = figura === 'A' ? 11 : ['10', 'J', 'Q', 'K'].includes(figura) ? 10 : Number(figura);
  const par = cards.length === 2 && cards[0].slice(0, -1) === cards[1].slice(0, -1);
  if (podeDividir && par) {
    const f = cards[0].slice(0, -1);
    if (f === 'A' || f === '8') return 'dividir';
    if (f === '9' && dealer !== 7 && dealer < 10) return 'dividir';
    if ((f === '2' || f === '3' || f === '7') && dealer <= 7) return 'dividir';
    if (f === '6' && dealer <= 6) return 'dividir';
    if (f === '4' && (dealer === 5 || dealer === 6)) return 'dividir';
  }
  if (podeDobrar) {
    if (!soft && total === 11) return 'dobrar';
    if (!soft && total === 10 && dealer <= 9) return 'dobrar';
    if (!soft && total === 9 && dealer >= 3 && dealer <= 6) return 'dobrar';
    if (soft && total >= 13 && total <= 18 && dealer >= 3 && dealer <= 6) return 'dobrar';
  }
  if (soft) return total >= 19 ? 'parar' : total === 18 && dealer <= 8 ? 'parar' : 'pedir';
  if (total >= 17) return 'parar';
  if (total >= 13) return dealer <= 6 ? 'parar' : 'pedir';
  if (total === 12) return dealer >= 4 && dealer <= 6 ? 'parar' : 'pedir';
  return 'pedir';
}

// ------------------------------------------------- simulações determinísticas

// Corrida de cavalos: avanço por passo com arrancada e cansaço.
export function simulateRace(seed, count, config = {}) {
  const passos = config.passos || 220;
  const meta = 1000;
  const random = rng(seed);
  const forca = Array.from({ length: count }, () => 0.82 + random() * 0.36);
  const pista = Array.from({ length: count }, () => [0]);
  const posicao = new Array(count).fill(0);
  const chegada = new Array(count).fill(-1);
  for (let passo = 1; passo <= passos; passo++) {
    for (let i = 0; i < count; i++) {
      if (chegada[i] >= 0) { pista[i].push(meta); continue; }
      const arranque = random() < 0.045 ? 1.9 : 1;
      const tropeco = random() < 0.03 ? 0.25 : 1;
      posicao[i] += (meta / passos) * forca[i] * arranque * tropeco * (0.55 + random() * 0.9);
      if (posicao[i] >= meta) { posicao[i] = meta; chegada[i] = passo + random(); }
      pista[i].push(posicao[i]);
    }
    if (chegada.every(c => c >= 0)) break;
  }
  for (let i = 0; i < count; i++) if (chegada[i] < 0) chegada[i] = passos + (meta - posicao[i]);
  const ordem = chegada.map((tempo, i) => ({ i, tempo })).sort((a, b) => a.tempo - b.tempo).map(e => e.i);
  return { pista, ordem, meta, passos };
}

// Escalada: sobe no cipó, banana impulsiona, galho escorrega.
export function simulateClimb(seed, count, config = {}) {
  const passos = config.passos || 200;
  const meta = 1000;
  const random = rng(seed);
  const agilidade = Array.from({ length: count }, () => 0.8 + random() * 0.4);
  const pista = Array.from({ length: count }, () => [0]);
  const eventos = Array.from({ length: count }, () => []);
  const posicao = new Array(count).fill(0);
  const chegada = new Array(count).fill(-1);
  for (let passo = 1; passo <= passos; passo++) {
    for (let i = 0; i < count; i++) {
      if (chegada[i] >= 0) { pista[i].push(meta); continue; }
      let avanco = (meta / passos) * agilidade[i] * (0.5 + random());
      const sorte = random();
      if (sorte < 0.035) { avanco *= 3.1; eventos[i].push({ passo, tipo: 'banana' }); }
      else if (sorte < 0.075) { avanco = -(meta / passos) * (1 + random() * 3); eventos[i].push({ passo, tipo: 'galho' }); }
      posicao[i] = Math.max(0, posicao[i] + avanco);
      if (posicao[i] >= meta) { posicao[i] = meta; chegada[i] = passo + random(); }
      pista[i].push(posicao[i]);
    }
    if (chegada.every(c => c >= 0)) break;
  }
  for (let i = 0; i < count; i++) if (chegada[i] < 0) chegada[i] = passos + (meta - posicao[i]);
  const ordem = chegada.map((tempo, i) => ({ i, tempo })).sort((a, b) => a.tempo - b.tempo).map(e => e.i);
  return { pista, eventos, ordem, meta, passos };
}

// Pênaltis: todo mundo bate cinco, os melhores entram no mata-mata.
export function simulatePenalties(seed, count, config = {}) {
  const random = rng(seed);
  const podium = config.podium || 3;
  const cobrancas = config.cobrancas || 5;
  const pontaria = Array.from({ length: count }, () => 0.5 + random() * 0.42);
  const grupo = Array.from({ length: count }, (_, i) => {
    const chutes = Array.from({ length: cobrancas }, () => {
      const gol = random() < pontaria[i];
      return { gol, canto: Math.floor(random() * 3), altura: Math.floor(random() * 2) };
    });
    return { i, gols: chutes.filter(c => c.gol).length, chutes, desempate: random() };
  });
  const classificados = [...grupo].sort((a, b) => b.gols - a.gols || b.desempate - a.desempate);
  // Mata-mata só quando há gente suficiente para valer a pena.
  const vagas = Math.min(count, Math.max(podium, 2 ** Math.ceil(Math.log2(Math.max(2, podium)))) * 2);
  const chave = classificados.slice(0, vagas).map(e => e.i);
  const fases = [];
  let atual = chave;
  while (atual.length > podium && atual.length > 1) {
    const confrontos = [];
    const proxima = [];
    for (let k = 0; k < atual.length; k += 2) {
      const a = atual[k];
      const b = atual[k + 1];
      if (b === undefined) { confrontos.push({ a, b: null, golsA: 0, golsB: 0, vencedor: a }); proxima.push(a); continue; }
      let golsA = 0;
      let golsB = 0;
      for (let t = 0; t < 3; t++) { if (random() < pontaria[a]) golsA++; if (random() < pontaria[b]) golsB++; }
      while (golsA === golsB) { if (random() < pontaria[a]) golsA++; if (random() < pontaria[b]) golsB++; }
      const vencedor = golsA > golsB ? a : b;
      confrontos.push({ a, b, golsA, golsB, vencedor });
      proxima.push(vencedor);
    }
    fases.push(confrontos);
    atual = proxima;
  }
  const resto = classificados.map(e => e.i).filter(i => !atual.includes(i));
  return { grupo, chave, fases, ordem: [...atual, ...resto] };
}

// Mina de ouro: cada rodada sai quem achar bomba, até sobrar o pódio.
export function simulateMines(seed, count, config = {}) {
  const random = rng(seed);
  const podium = Math.min(config.podium || 3, Math.max(1, count - 1));
  const vivos = Array.from({ length: count }, (_, i) => i);
  const rodadas = [];
  const eliminados = [];
  let guarda = 0;
  while (vivos.length > podium && guarda++ < 200) {
    const casas = Math.max(4, Math.min(12, vivos.length + 2));
    const alvo = Math.max(1, Math.min(vivos.length - podium, Math.ceil(vivos.length * 0.28)));
    const bombas = new Set();
    while (bombas.size < Math.min(alvo + 1, casas - 1)) bombas.add(Math.floor(random() * casas));
    const escolhas = vivos.map(i => ({ i, casa: Math.floor(random() * casas) }));
    const perdeu = escolhas.filter(e => bombas.has(e.casa)).slice(0, vivos.length - podium);
    rodadas.push({ casas, bombas: [...bombas], escolhas, perdeu: perdeu.map(e => e.i) });
    for (const e of perdeu) {
      vivos.splice(vivos.indexOf(e.i), 1);
      eliminados.unshift(e.i);
    }
    if (!perdeu.length && rodadas.length > 60) break;
  }
  return { rodadas, ordem: [...vivos, ...eliminados] };
}


// ------------------------------------------------- corrida e escalada por voltas
// A corrida roda em voltas, com uma janela entre elas para os participantes
// jogarem banana. Por isso ela não pode mais ser calculada de uma vez só no
// começo: cada volta é calculada quando começa, já com as bananas da janela
// anterior dentro da conta.

export const META = 1000;

// Força de cada participante, estável do começo ao fim da dinâmica.
function forcas(seed, count) {
  const random = rng(seed);
  return Array.from({ length: count }, () => 0.85 + random() * 0.3);
}

// Calcula uma volta. Determinística: o servidor e o navegador chegam no mesmo
// caminho a partir da semente, da volta e de onde cada um estava.
export function simulateLeg(seed, volta, count, partidas, bananas, config = {}) {
  const total = Math.max(1, config.voltas || 3);
  const passos = config.passosVolta || 90;
  const random = rng((seed >>> 0) + volta * 7919);
  const forca = forcas(seed, count);
  const efeito = config.bananaEfeito ?? 0.11;
  const trecho = META / total;
  const pista = Array.from({ length: count }, (_, i) => [partidas[i] ?? 0]);
  const posicao = partidas.map(p => p ?? 0);
  const eventos = Array.from({ length: count }, () => []);
  // Cada banana recebida tira um pedaço do avanço desta volta, com piso para
  // ninguém ficar completamente parado por mais que levem nele.
  const freio = Array.from({ length: count },
    (_, i) => Math.max(0.3, 1 - (bananas?.[i] || 0) * efeito));
  for (let passo = 1; passo <= passos; passo++) {
    for (let i = 0; i < count; i++) {
      const sorte = random();
      let fator = 1;
      if (sorte < 0.04) { fator = 1.9; eventos[i].push({ passo, tipo: 'arranque' }); }
      else if (sorte < 0.07) { fator = 0.25; eventos[i].push({ passo, tipo: 'tropeco' }); }
      posicao[i] += (trecho / passos) * forca[i] * freio[i] * fator * (0.55 + random() * 0.9);
      if (volta >= total) posicao[i] = Math.min(posicao[i], META);
      pista[i].push(posicao[i]);
    }
  }
  return { pista, fim: posicao, eventos, passos };
}

// Ordem final: quem está mais à frente ganha. O empate exato é resolvido pela
// semente, nunca pela ordem em que as pessoas foram sorteadas.
export function ordemPorPosicao(seed, posicao) {
  const desempate = rng((seed >>> 0) + 104729);
  return posicao
    .map((p, i) => ({ i, p, d: desempate() }))
    .sort((a, b) => b.p - a.p || b.d - a.d)
    .map(e => e.i);
}

export const PISTAS = ['corrida', 'escalada'];

// O que cada pista joga. O cavalo leva lama, o macaco leva banana.
export const ARMAS = {
  corrida: { id: 'lama', nome: 'lama', artigo: 'a', plural: 'lamas', comando: '!lama' },
  escalada: { id: 'banana', nome: 'banana', artigo: 'a', plural: 'bananas', comando: '!banana' },
};
export const armaDe = (game) => ARMAS[game] || ARMAS.escalada;

export function simulate(game, seed, count, config) {
  if (game === 'corrida') return simulateRace(seed, count, config);
  if (game === 'escalada') return simulateClimb(seed, count, config);
  if (game === 'futebol') return simulatePenalties(seed, count, config);
  if (game === 'mina') return simulateMines(seed, count, config);
  return null;
}

// ---------------------------------------------------------------- blackjack

function bjNewTable(id, seats, players, config) {
  return {
    id, seats, shoe: newShoe(config.decks), descarte: 0,
    dealer: [], dealerAberto: false, maos: [], turno: -1, prazo: 0,
    etapa: 'apostas', coup: 0, ultimo: null,
  };
}

function bjDeal(table, players, config, now) {
  if (table.shoe.length < table.seats.length * 8 + 20) table.shoe = newShoe(config.decks);
  table.coup += 1;
  table.dealer = [table.shoe.shift(), table.shoe.shift()];
  table.dealerAberto = false;
  table.maos = table.seats.map((playerIndex, lugar) => {
    const player = players[playerIndex];
    const aposta = Math.min(config.bet, player?.banca ?? 0);
    if (!player || aposta <= 0) return { lugar, playerIndex, cards: [], aposta: 0, estado: 'fora', ganho: 0 };
    player.banca -= aposta;
    return { lugar, playerIndex, cards: [table.shoe.shift(), table.shoe.shift()], aposta,
      estado: 'jogando', ganho: 0, dobrou: false, dividida: false };
  });
  for (const mao of table.maos) {
    if (mao.estado === 'jogando' && isBlackjack(mao.cards)) mao.estado = 'blackjack';
  }
  table.etapa = 'jogadores';
  // Teto da mão inteira: nenhuma mão passa disso, mesmo com a mesa cheia de gente ausente.
  table.limite = now + config.turnSeconds * 1000 + Math.min(table.seats.length, 12) * 4000;
  bjAdvance(table, players, config, -1, now);
}

function bjNextTurn(table, from) {
  for (let i = from + 1; i < table.maos.length; i++) {
    if (table.maos[i].estado === 'jogando') return i;
  }
  return -1;
}

// Define de quem é a vez. Quem já perdeu um prazo fica marcado como ausente
// e passa a jogar automático na hora, para a mesa não parar na live.
function bjAdvance(table, players, config, from, now) {
  table.turno = bjNextTurn(table, from);
  let guarda = 0;
  while (table.turno >= 0 && guarda++ < 200) {
    const mao = table.maos[table.turno];
    const player = players[mao.playerIndex];
    if (!player?.ausente) break;
    bjAuto(table, players, config, mao, now);
  }
  table.prazo = table.turno >= 0 ? now + config.turnSeconds * 1000 : 0;
  if (table.turno < 0) bjDealerPlay(table, players, config);
}

// Joga uma mão pela estratégia básica, sem nunca deixar a mão presa.
function bjAuto(table, players, config, mao, now) {
  const player = players[mao.playerIndex];
  const podeDobrar = mao.cards.length === 2 && (player?.banca ?? 0) >= mao.aposta;
  const par = mao.cards.length === 2 && bjValue([mao.cards[0]]).total === bjValue([mao.cards[1]]).total;
  const podeDividir = par && !mao.dividida && (player?.banca ?? 0) >= mao.aposta;
  const acao = basicStrategy(mao.cards, table.dealer[0], podeDobrar, podeDividir);
  const indice = table.maos.indexOf(mao);
  try { bjApply(table, players, config, mao, acao); }
  catch { bjApply(table, players, config, mao, 'parar'); }
  table.turno = mao.estado === 'jogando' ? indice : bjNextTurn(table, indice);
  if (now) table.prazo = table.turno >= 0 ? now + config.turnSeconds * 1000 : 0;
}

function bjSettleHand(table, players, mao, config) {
  const player = players[mao.playerIndex];
  if (!player || !mao.aposta) return;
  const dealer = bjValue(table.dealer);
  const dealerBJ = isBlackjack(table.dealer);
  const propria = bjValue(mao.cards);
  if (mao.estado === 'blackjack') {
    // Blackjack paga 3:2; se o dealer também tiver, a aposta volta.
    mao.ganho = dealerBJ ? mao.aposta : Math.round(mao.aposta * 2.5);
    mao.resultado = dealerBJ ? 'empate' : 'blackjack';
  } else if (mao.estado === 'estourou' || propria.estourou) {
    mao.ganho = 0;
    mao.resultado = 'estourou';
  } else if (dealerBJ) {
    mao.ganho = 0;
    mao.resultado = 'perdeu';
  } else if (dealer.estourou || propria.total > dealer.total) {
    mao.ganho = mao.aposta * 2;
    mao.resultado = 'ganhou';
  } else if (propria.total === dealer.total) {
    mao.ganho = mao.aposta;
    mao.resultado = 'empate';
  } else {
    mao.ganho = 0;
    mao.resultado = 'perdeu';
  }
  player.banca += mao.ganho;
}

function bjDealerPlay(table, players, config) {
  table.dealerAberto = true;
  const alguemVivo = table.maos.some(m => ['parou', 'jogando'].includes(m.estado));
  if (alguemVivo) {
    let valor = bjValue(table.dealer);
    while (valor.total < 17 || (config.hitSoft17 && valor.total === 17 && valor.soft)) {
      table.dealer.push(table.shoe.shift());
      valor = bjValue(table.dealer);
    }
  }
  for (const mao of table.maos) bjSettleHand(table, players, mao, config);
  table.etapa = 'resultado';
  table.turno = -1;
  table.prazo = 0;
  table.ultimo = {
    dealer: bjValue(table.dealer).total,
    maos: table.maos.map(m => ({ lugar: m.lugar, resultado: m.resultado || 'fora', ganho: m.ganho })),
  };
}

function bjApply(table, players, config, mao, acao) {
  const player = players[mao.playerIndex];
  if (acao === 'dividir') {
    const par = mao.cards.length === 2 && bjValue([mao.cards[0]]).total === bjValue([mao.cards[1]]).total;
    require(par && !mao.dividida && player.banca >= mao.aposta, 'Não é possível dividir esta mão.');
    player.banca -= mao.aposta;
    const nova = { lugar: mao.lugar, playerIndex: mao.playerIndex, cards: [mao.cards.pop(), table.shoe.shift()],
      aposta: mao.aposta, estado: 'jogando', ganho: 0, dobrou: false, dividida: true };
    mao.cards.push(table.shoe.shift());
    mao.dividida = true;
    table.maos.splice(table.maos.indexOf(mao) + 1, 0, nova);
  } else if (acao === 'dobrar') {
    require(mao.cards.length === 2 && player.banca >= mao.aposta, 'Não é possível dobrar agora.');
    player.banca -= mao.aposta;
    mao.aposta *= 2;
    mao.dobrou = true;
    mao.cards.push(table.shoe.shift());
    mao.estado = bjValue(mao.cards).estourou ? 'estourou' : 'parou';
  } else if (acao === 'pedir') {
    mao.cards.push(table.shoe.shift());
    if (bjValue(mao.cards).estourou) mao.estado = 'estourou';
    else if (bjValue(mao.cards).total === 21) mao.estado = 'parou';
  } else if (acao === 'parar') {
    mao.estado = 'parou';
  } else throw new Error('Jogada inválida.');
}

// Jogada feita pela própria pessoa: tira a marca de ausente e passa a vez.
function bjAct(table, players, config, mao, acao, now) {
  const indice = table.maos.indexOf(mao);
  bjApply(table, players, config, mao, acao);
  const player = players[mao.playerIndex];
  if (player) player.ausente = false;
  if (mao.estado === 'jogando') {
    table.turno = indice;
    table.prazo = now + config.turnSeconds * 1000;
  } else bjAdvance(table, players, config, indice, now);
}

// ---------------------------------------------------------------- bacará

function bacNewTable(id, seats) {
  return { id, seats, shoe: newShoe(8), apostas: {}, etapa: 'apostas', prazo: 0, coup: 0, ultimo: null };
}

function bacSettle(table, players, config) {
  const coup = playBacaraCoup(table.shoe);
  const detalhes = [];
  for (const playerIndex of table.seats) {
    const player = players[playerIndex];
    if (!player) continue;
    const aposta = table.apostas[playerIndex];
    if (!aposta || !aposta.valor) { detalhes.push({ playerIndex, aposta: null, ganho: 0 }); continue; }
    const valor = Math.min(aposta.valor, player.banca + aposta.valor);
    let ganho = 0;
    if (aposta.lado === coup.vencedor) {
      // Banco paga 1:1 com comissão de 5%; empate paga 8:1.
      if (aposta.lado === 'banco') ganho = valor + Math.round(valor * 0.95);
      else if (aposta.lado === 'empate') ganho = valor * 9;
      else ganho = valor * 2;
    } else if (coup.vencedor === 'empate') {
      ganho = valor; // Punto e Banco voltam para a pessoa no empate.
    }
    player.banca += ganho;
    detalhes.push({ playerIndex, aposta: aposta.lado, valor, ganho });
  }
  table.apostas = {};
  table.etapa = 'resultado';
  table.prazo = 0;
  table.coup += 1;
  table.ultimo = { ...coup, detalhes };
  if (table.shoe.length < 40) table.shoe = newShoe(8);
}

// ---------------------------------------------------------------- sessão

function defaultConfig(game) {
  return {
    podium: 3, rounds: 3, mesa: 'unica',
    decks: 6, hitSoft17: false, bet: 100, banca: 1000, turnSeconds: 25,
    lanes: GAMES[game]?.defaultSeats || 15, passos: game === 'escalada' ? 200 : 220, cobrancas: 5,
    // Corrida e escalada: voltas, janela de banana entre elas e teto por janela.
    voltas: 3, voltaSegundos: 8, janelaSegundos: 20, bananaMax: 3, bananaEfeito: 0.11,
  };
}

export function dynamicsEmpty() {
  return null;
}

function alivePlayers(dyn) {
  return dyn.players.filter(p => p.alive);
}

// Avança prazos vencidos. Chamado em todo /state e /action, como o settle das roletas.
export function settleDynamics(state, now = Date.now()) {
  const dyn = state.dynamics;
  if (!dyn || dyn.phase !== 'running') return false;
  const antes = dyn.marcaDeMudanca || 0;
  const game = dyn.game;
  if (game === 'blackjack') {
    for (const table of dyn.tables) {
      // Estourou o teto da mão: todo mundo que falta entra no automático de uma vez.
      if (table.etapa === 'jogadores' && table.limite && now >= table.limite) {
        let fecha = 0;
        while (table.etapa === 'jogadores' && table.turno >= 0 && fecha++ < 400) {
          const mao = table.maos[table.turno];
          const player = dyn.players[mao.playerIndex];
          if (player && !player.ausente) {
            player.ausente = true;
            dyn.log.unshift({ at: now, text: `${player.name} não jogou no tempo da mesa.` });
          }
          dyn.marcaDeMudanca = now;
          bjAuto(table, dyn.players, dyn.config, mao, 0);
          if (table.turno < 0) bjDealerPlay(table, dyn.players, dyn.config);
        }
      }
      let guarda = 0;
      while (table.etapa === 'jogadores' && table.turno >= 0 && table.prazo && now >= table.prazo && guarda++ < 200) {
        const mao = table.maos[table.turno];
        const player = dyn.players[mao.playerIndex];
        if (player && !player.ausente) {
          player.ausente = true;
          dyn.log.unshift({ at: now, text: `${player.name} perdeu o prazo e entrou no automático.` });
        }
        dyn.marcaDeMudanca = now;
        const indice = table.maos.indexOf(mao);
        bjAuto(table, dyn.players, dyn.config, mao, now);
        if (table.turno >= 0) bjAdvance(table, dyn.players, dyn.config, table.turno - 1 === indice ? indice : table.turno - 1, now);
        else bjDealerPlay(table, dyn.players, dyn.config);
      }
    }
  }
  if (PISTAS.includes(game)) {
    const c = dyn.corrida;
    let guarda = 0;
    while (c && guarda++ < 40) {
      // Acabou a volta: abre a janela de banana, ou fecha a dinâmica na última.
      if (c.fase === 'correndo' && now >= c.fim) {
        if (c.volta >= dyn.config.voltas) {
          finishDynamic(dyn, ordemPorPosicao(dyn.seed, c.posicao), now);
          dyn.marcaDeMudanca = now;
          break;
        }
        c.fase = 'janela';
        c.inicio = c.fim;
        c.fim = c.inicio + dyn.config.janelaSegundos * 1000;
        c.bananas = dyn.players.map(() => 0);
        c.jogadas = dyn.players.map(() => 0);
        dyn.log.unshift({ at: now,
          text: `Fim da volta ${c.volta}. Janela de ${armaDe(game).nome} aberta.` });
        dyn.marcaDeMudanca = now;
        continue;
      }
      // Fechou a janela: calcula a volta seguinte já com as bananas dentro.
      if (c.fase === 'janela' && now >= c.fim) {
        const levaram = c.bananas.map((n, i) => ({ n, i })).filter(e => e.n > 0);
        c.volta += 1;
        c.partidas = [...c.posicao];
        c.recebidasVolta = [...c.bananas];
        c.posicao = simulateLeg(dyn.seed, c.volta, dyn.players.length,
          c.partidas, c.recebidasVolta, dyn.config).fim;
        c.fase = 'correndo';
        c.inicio = c.fim;
        c.fim = c.inicio + dyn.config.voltaSegundos * 1000;
        c.bananas = dyn.players.map(() => 0);
        c.jogadas = dyn.players.map(() => 0);
        if (levaram.length) {
          dyn.log.unshift({ at: now, text: `Levaram ${armaDe(game).nome}: ` +
            levaram.map(e => `${dyn.players[e.i]?.name} (${e.n})`).join(', ') });
        }
        dyn.marcaDeMudanca = now;
        continue;
      }
      break;
    }
    dyn.log = dyn.log.slice(0, 40);
    return (dyn.marcaDeMudanca || 0) !== antes;
  }
  if (['futebol', 'mina'].includes(game)) {
    if (dyn.revealAt && now >= dyn.revealAt && dyn.pendente) {
      finishDynamic(dyn, dyn.pendente, now);
      dyn.log.unshift({ at: now, text: 'Pódio definido na linha de chegada.' });
      dyn.log = dyn.log.slice(0, 40);
      dyn.marcaDeMudanca = now;
    }
    return (dyn.marcaDeMudanca || 0) !== antes;
  }
  if (game === 'bacara') {
    for (const table of dyn.tables) {
      if (table.etapa === 'apostas' && table.prazo && now >= table.prazo) {
        for (const playerIndex of table.seats) {
          if (!table.apostas[playerIndex] && dyn.players[playerIndex]?.banca > 0) {
            // Sem aposta no prazo, entra o mínimo no Banco, que é a aposta de menor vantagem da casa.
            table.apostas[playerIndex] = { lado: 'banco', valor: Math.min(dyn.config.bet, dyn.players[playerIndex].banca), automatica: true };
            dyn.players[playerIndex].banca -= table.apostas[playerIndex].valor;
          }
        }
        bacSettle(table, dyn.players, dyn.config);
        dyn.marcaDeMudanca = now;
      }
    }
  }
  dyn.log = dyn.log.slice(0, 40);
  return (dyn.marcaDeMudanca || 0) !== antes;
}

function rankByBanca(dyn) {
  return [...dyn.players]
    .map((p, i) => ({ ...p, i }))
    .sort((a, b) => b.banca - a.banca || a.name.localeCompare(b.name, 'pt-BR'));
}

function finishDynamic(dyn, ordem, now) {
  dyn.phase = 'done';
  dyn.finishedAt = now;
  dyn.winners = ordem.slice(0, dyn.config.podium).map((playerIndex, posicao) => {
    const player = dyn.players[playerIndex];
    return { id: player.id, name: player.name, avatar: player.avatar || '',
      rank: posicao + 1, banca: player.banca, premio: dyn.config.premios?.[posicao] || '' };
  });
  dyn.ordem = ordem;
  for (const [posicao, playerIndex] of ordem.entries()) dyn.players[playerIndex].rank = posicao + 1;
}

// Joga uma banana. Usado pelo botão do site e pelo comando do chat da Twitch,
// para a regra ser exatamente a mesma nos dois caminhos.
export function jogarBanana(dyn, de, alvoNumero, now = Date.now()) {
  const c = dyn.corrida;
  require(c?.fase === 'janela', 'A janela de banana está fechada.');
  const numero = Number(alvoNumero);
  const para = dyn.players.findIndex(p => p.numero === numero);
  require(para >= 0, 'Esse número não está na corrida.');
  require(para !== de, 'Não dá para jogar banana em você mesmo.');
  const arma = armaDe(dyn.game);
  const teto = dyn.config.bananaMax || 0;
  require(teto === 0 || c.jogadas[de] < teto,
    `Você já jogou ${teto === 1 ? `${arma.artigo} ${arma.nome}` : `as suas ${teto} ${arma.plural}`} desta janela.`);
  c.jogadas[de] += 1;
  c.bananas[para] += 1;
  c.historico.unshift({ de: dyn.players[de]?.name, para: dyn.players[para]?.name,
    numero, volta: c.volta, at: now });
  c.historico = c.historico.slice(0, 30);
  dyn.log.unshift({ at: now,
    text: `${dyn.players[de]?.name} jogou ${arma.nome} no ${numero} (${dyn.players[para]?.name}).` });
  dyn.log = dyn.log.slice(0, 40);
  dyn.marcaDeMudanca = now;
}

// Lê "!banana 7" do chat da Twitch. Aceita qualquer coisa depois do número,
// porque a Twitch recusa duas mensagens iguais do mesmo usuário em 30 segundos:
// quem quiser jogar várias precisa variar o texto, e isso tem que valer.
export function bananaFromChat(state, chatterId, text, now = Date.now()) {
  const dyn = state.dynamics;
  if (!dyn || dyn.phase !== 'running' || !PISTAS.includes(dyn.game)) return false;
  if (dyn.corrida?.fase !== 'janela') return false;
  const achado = String(text || '').trim().match(/^!?(?:banana|lama|bosta)\s+#?(\d{1,2})\b/i);
  if (!achado) return false;
  const de = dyn.players.findIndex(p => p.id === chatterId);
  if (de < 0) return false;
  try {
    jogarBanana(dyn, de, achado[1], now);
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- comandos

export function dynamicsCommand(state, action, actor, now = Date.now()) {
  settleDynamics(state, now);
  const tipo = action.type.slice(4); // tira o prefixo "dyn:"
  require(actor?.id, 'Entre com sua conta para continuar.');

  // ---- banana: só quem está na pista joga, e só na janela entre as voltas
  if (tipo === 'banana') {
    const dyn = state.dynamics;
    require(dyn?.phase === 'running' && PISTAS.includes(dyn.game), 'Nenhuma corrida em andamento.');
    const de = dyn.players.findIndex(p => p.id === actor.id);
    require(de >= 0, 'Só quem está correndo pode jogar banana.');
    jogarBanana(dyn, de, action.alvo, now);
    return;
  }

  // ---- jogadas do público, feitas pelo celular
  if (tipo === 'jogar') {
    const dyn = state.dynamics;
    require(dyn?.phase === 'running', 'Nenhuma dinâmica está em andamento.');
    const playerIndex = dyn.players.findIndex(p => p.id === actor.id);
    require(playerIndex >= 0, 'Você não está nesta dinâmica.');
    if (dyn.game === 'blackjack') {
      const table = dyn.tables.find(t => t.maos.some((m, i) => i === t.turno && m.playerIndex === playerIndex));
      require(table, 'Não é a sua vez.');
      require(table.etapa === 'jogadores', 'A mesa não está recebendo jogadas.');
      const mao = table.maos[table.turno];
      bjAct(table, dyn.players, dyn.config, mao, String(action.acao || ''), now);
      dyn.log.unshift({ at: now, text: `${actor.name} ${action.acao === 'parar' ? 'parou' : action.acao === 'pedir' ? 'pediu carta' : action.acao === 'dobrar' ? 'dobrou' : 'dividiu'}.` });
      dyn.log = dyn.log.slice(0, 40);
      return;
    }
    if (dyn.game === 'bacara') {
      const table = dyn.tables.find(t => t.seats.includes(playerIndex));
      require(table && table.etapa === 'apostas', 'A mesa não está recebendo apostas.');
      require(!table.apostas[playerIndex], 'Sua aposta desta mão já está na mesa.');
      const lado = String(action.acao || '');
      require(['punto', 'banco', 'empate'].includes(lado), 'Aposte em Punto, Banco ou Empate.');
      const player = dyn.players[playerIndex];
      const valor = Math.min(dyn.config.bet, player.banca);
      require(valor > 0, 'Sua banca acabou nesta dinâmica.');
      player.banca -= valor;
      table.apostas[playerIndex] = { lado, valor };
      dyn.log.unshift({ at: now, text: `${actor.name} apostou em ${lado}.` });
      dyn.log = dyn.log.slice(0, 40);
      return;
    }
    throw new Error('Esta dinâmica não recebe jogadas.');
  }

  // ---- daqui para baixo, só a apresentadora
  require(actor.admin, 'Esta ação é exclusiva do apresentador.');

  if (tipo === 'criar') {
    const game = String(action.game || '');
    require(GAME_IDS.includes(game), 'Escolha uma dinâmica da lista.');
    const config = { ...defaultConfig(game) };
    if (action.podium !== undefined) config.podium = integer(action.podium, 1, 10, 'Pódio');
    if (action.rounds !== undefined) config.rounds = integer(action.rounds, 1, 20, 'Rodadas');
    if (action.lanes !== undefined) config.lanes = integer(action.lanes, 2, 30, 'Participantes');
    if (action.bet !== undefined) config.bet = integer(action.bet, 10, 1000, 'Aposta');
    if (action.banca !== undefined) config.banca = integer(action.banca, 100, 100000, 'Banca inicial');
    if (action.turnSeconds !== undefined) config.turnSeconds = integer(action.turnSeconds, 8, 120, 'Prazo da jogada');
    if (action.decks !== undefined) config.decks = integer(action.decks, 1, 8, 'Baralhos');
    if (action.voltas !== undefined) config.voltas = integer(action.voltas, 1, 10, 'Voltas');
    if (action.voltaSegundos !== undefined) config.voltaSegundos = integer(action.voltaSegundos, 3, 60, 'Duração da volta');
    if (action.janelaSegundos !== undefined) config.janelaSegundos = integer(action.janelaSegundos, 5, 120, 'Janela de banana');
    if (action.bananaMax !== undefined) config.bananaMax = integer(action.bananaMax, 0, 50, 'Bananas por janela');
    if (action.mesa !== undefined) {
      require(['unica', 'cassino'].includes(action.mesa), 'Formato de mesa inválido.');
      config.mesa = action.mesa;
    }
    config.hitSoft17 = action.hitSoft17 === true || action.hitSoft17 === 'on';
    config.premios = Array.isArray(action.premios)
      ? action.premios.slice(0, 10).map(p => String(p ?? '').trim().slice(0, 60))
      : [];
    const visibility = action.visibility === 'public' || (action.visibility === undefined && GAMES[game].publico) ? 'public' : 'admin';
    // A tela do OBS entra sem sessão, então recebe uma chave própria para poder
    // ver as dinâmicas restritas sem abrir nada para o público.
    const chaveObs = state.dynamics?.chaveObs || crypto.randomUUID().replaceAll('-', '');
    state.dynamics = {
      id: crypto.randomUUID(), game, phase: 'lobby', visibility, createdAt: now, chaveObs,
      config, players: [], tables: [], log: [], winners: [], seed: 0, startedAt: 0, roundNo: 0,
    };
    return;
  }

  const dyn = state.dynamics;
  require(dyn, 'Crie uma dinâmica antes.');

  if (tipo === 'visibilidade') {
    require(['public', 'admin'].includes(action.visibility), 'Visibilidade inválida.');
    dyn.visibility = action.visibility;
    return;
  }

  if (tipo === 'sortear') {
    require(dyn.phase === 'lobby', 'A dinâmica já começou. Cancele para sortear de novo.');
    const limite = Math.min(GAMES[dyn.game].maxPlayers,
      ['corrida', 'escalada'].includes(dyn.game) ? dyn.config.lanes : dyn.config.lanes || 30);
    const pool = (state.round?.people || []).filter(p => !(state.round.skipped || []).includes(p.id));
    require(pool.length > 0, 'Aprove participantes na rodada antes de sortear a dinâmica.');
    const sorteados = shuffle(pool).slice(0, limite);
    require(sorteados.length >= GAMES[dyn.game].minPlayers, `Esta dinâmica precisa de pelo menos ${GAMES[dyn.game].minPlayers} pessoas.`);
    dyn.players = sorteados.map((p, i) => ({ id: p.id, name: p.name, avatar: p.avatar || '',
      banca: dyn.config.banca, alive: true, rank: 0, cor: CORES[i % CORES.length], numero: i + 1 }));
    dyn.log.unshift({ at: now, text: `${dyn.players.length} pessoas sorteadas para ${GAMES[dyn.game].nome}.` });
    return;
  }

  if (tipo === 'adicionar') {
    require(dyn.phase === 'lobby', 'A dinâmica já começou.');
    const nomes = String(action.nomes || '').split('\n').map(n => n.trim()).filter(Boolean).slice(0, 30);
    require(nomes.length > 0, 'Escreva pelo menos um nome.');
    for (const nome of nomes) {
      if (dyn.players.length >= GAMES[dyn.game].maxPlayers) break;
      require(nome.length <= 40, 'Use nomes de até 40 caracteres.');
      dyn.players.push({ id: 'teste-' + crypto.randomUUID().slice(0, 8), name: nome, avatar: '',
        banca: dyn.config.banca, alive: true, rank: 0, cor: CORES[dyn.players.length % CORES.length],
        numero: dyn.players.length + 1, teste: true });
    }
    return;
  }

  if (tipo === 'remover') {
    require(dyn.phase === 'lobby', 'A dinâmica já começou.');
    dyn.players = dyn.players.filter(p => p.id !== action.id)
      .map((p, i) => ({ ...p, numero: i + 1, cor: CORES[i % CORES.length] }));
    return;
  }

  if (tipo === 'comecar') {
    require(dyn.phase === 'lobby', 'A dinâmica já começou.');
    require(dyn.players.length >= GAMES[dyn.game].minPlayers, `Sorteie pelo menos ${GAMES[dyn.game].minPlayers} pessoas.`);
    dyn.phase = 'running';
    dyn.startedAt = now;
    dyn.roundNo = 1;
    if (PISTAS.includes(dyn.game)) {
      // Pista por voltas: só a primeira é calculada agora; as outras esperam
      // a janela de banana, que pode mudar o resultado.
      dyn.seed = randomSeed();
      const volta = simulateLeg(dyn.seed, 1, dyn.players.length,
        dyn.players.map(() => 0), [], dyn.config);
      dyn.corrida = {
        volta: 1, fase: 'correndo',
        inicio: now, fim: now + dyn.config.voltaSegundos * 1000,
        posicao: volta.fim, partidas: dyn.players.map(() => 0),
        bananas: dyn.players.map(() => 0), jogadas: dyn.players.map(() => 0),
        recebidasVolta: dyn.players.map(() => 0), historico: [],
      };
      return;
    }
    if (['futebol', 'mina'].includes(dyn.game)) {
      dyn.seed = randomSeed();
      const resultado = simulate(dyn.game, dyn.seed, dyn.players.length, dyn.config);
      dyn.revealAt = now + (dyn.game === 'futebol' ? 16000 : 14000);
      dyn.pendente = resultado.ordem;
      return;
    }
    const plano = seatPlan(dyn.game, dyn.players.length, dyn.config.mesa);
    let cursor = 0;
    dyn.tables = plano.map((quantidade, i) => {
      const seats = Array.from({ length: quantidade }, () => cursor++);
      return dyn.game === 'blackjack'
        ? bjNewTable('mesa-' + (i + 1), seats, dyn.players, dyn.config)
        : bacNewTable('mesa-' + (i + 1), seats);
    });
    if (dyn.game === 'blackjack') for (const table of dyn.tables) bjDeal(table, dyn.players, dyn.config, now);
    else for (const table of dyn.tables) { table.etapa = 'apostas'; table.prazo = now + dyn.config.turnSeconds * 1000; }
    return;
  }

  if (tipo === 'proxima') {
    require(dyn.phase === 'running', 'A dinâmica não está em andamento.');
    require(['blackjack', 'bacara'].includes(dyn.game), 'Esta dinâmica roda de uma vez.');
    require(dyn.tables.every(t => t.etapa === 'resultado'), 'Aguarde todas as mesas terminarem a mão.');
    if (dyn.roundNo >= dyn.config.rounds) {
      finishDynamic(dyn, rankByBanca(dyn).map(p => p.i), now);
      return;
    }
    dyn.roundNo += 1;
    if (dyn.game === 'blackjack') for (const table of dyn.tables) bjDeal(table, dyn.players, dyn.config, now);
    else for (const table of dyn.tables) { table.etapa = 'apostas'; table.prazo = now + dyn.config.turnSeconds * 1000; }
    return;
  }

  if (tipo === 'forcar') {
    require(dyn.phase === 'running', 'A dinâmica não está em andamento.');
    if (dyn.game === 'blackjack') {
      for (const table of dyn.tables) { table.prazo = 1; }
      settleDynamics(state, now);
      return;
    }
    if (dyn.game === 'bacara') {
      for (const table of dyn.tables) if (table.etapa === 'apostas') table.prazo = 1;
      settleDynamics(state, now);
      return;
    }
    if (PISTAS.includes(dyn.game) && dyn.corrida) {
      // Pula o que estiver rolando: corta a volta ou fecha a janela na hora.
      dyn.corrida.fim = now;
      settleDynamics(state, now);
      return;
    }
    dyn.revealAt = now;
    return;
  }

  if (tipo === 'encerrar') {
    require(dyn.phase === 'running', 'A dinâmica não está em andamento.');
    const ordem = ['blackjack', 'bacara'].includes(dyn.game)
      ? rankByBanca(dyn).map(p => p.i)
      : PISTAS.includes(dyn.game) && dyn.corrida
        ? ordemPorPosicao(dyn.seed, dyn.corrida.posicao)
        : dyn.pendente || dyn.players.map((_, i) => i);
    finishDynamic(dyn, ordem, now);
    return;
  }

  if (tipo === 'cancelar') {
    dyn.phase = 'cancelled';
    dyn.tables = [];
    return;
  }

  if (tipo === 'limpar') {
    state.dynamics = null;
    return;
  }

  throw new Error('Ação de dinâmica desconhecida.');
}

// ---------------------------------------------------------------- visão

// Esconde o que não pode aparecer: a carta tapada do dealer antes da hora,
// o resto do baralho e as apostas que ainda estão fechadas.
export function dynamicsSnapshot(state, actor, now = Date.now(), chaveObs = '') {
  const dyn = state.dynamics;
  if (!dyn) return null;
  const admin = Boolean(actor?.admin);
  // A chave do OBS só libera assistir, nunca controlar.
  const telaObs = Boolean(dyn.chaveObs) && typeof chaveObs === 'string' &&
    chaveObs.length === dyn.chaveObs.length && chaveObs === dyn.chaveObs;
  const meuIndice = actor ? dyn.players.findIndex(p => p.id === actor.id) : -1;
  // As dinâmicas de tela (corrida, escalada, pênaltis, mina) só aparecem para a apresentadora
  // e para a janela do OBS; as de mesa aparecem para todo mundo. Quem está dentro da
  // dinâmica sempre vê a própria dinâmica, senão não teria como jogar banana do celular.
  if (!admin && !telaObs && meuIndice < 0 && dyn.visibility !== 'public') {
    return { visivel: false, game: dyn.game, phase: dyn.phase };
  }
  const view = {
    visivel: true, id: dyn.id, game: dyn.game, phase: dyn.phase, visibility: dyn.visibility,
    nome: GAMES[dyn.game].nome, resumo: GAMES[dyn.game].resumo,
    config: { podium: dyn.config.podium, rounds: dyn.config.rounds, bet: dyn.config.bet,
      banca: dyn.config.banca, turnSeconds: dyn.config.turnSeconds, mesa: dyn.config.mesa,
      hitSoft17: dyn.config.hitSoft17, decks: dyn.config.decks, premios: dyn.config.premios || [],
      voltas: dyn.config.voltas, voltaSegundos: dyn.config.voltaSegundos,
      janelaSegundos: dyn.config.janelaSegundos, bananaMax: dyn.config.bananaMax,
      bananaEfeito: dyn.config.bananaEfeito, passosVolta: dyn.config.passosVolta || 90 },
    roundNo: dyn.roundNo, startedAt: dyn.startedAt, serverTime: now,
    players: dyn.players.map(p => ({ id: admin ? p.id : undefined, name: p.name, avatar: p.avatar || '',
      banca: p.banca, numero: p.numero, cor: p.cor, rank: p.rank, teste: p.teste === true })),
    winners: dyn.winners || [],
    log: (dyn.log || []).slice(0, 12),
    me: meuIndice >= 0 ? { lugar: meuIndice, banca: dyn.players[meuIndice].banca,
      numero: dyn.players[meuIndice].numero } : null,
  };
  // Simulações: só a semente viaja, o navegador reproduz a animação igual.
  if (['corrida', 'escalada', 'futebol', 'mina'].includes(dyn.game)) {
    view.seed = dyn.phase === 'running' || dyn.phase === 'done' ? dyn.seed : 0;
    view.revealAt = dyn.revealAt || 0;
    view.ordem = dyn.phase === 'done' ? dyn.ordem : undefined;
  }
  if (PISTAS.includes(dyn.game) && dyn.corrida) {
    const c = dyn.corrida;
    view.corrida = {
      volta: c.volta, voltas: dyn.config.voltas, fase: c.fase,
      inicio: c.inicio, fim: c.fim, meta: META,
      // Com partidas e as bananas da volta, o navegador refaz o mesmo caminho.
      partidas: c.partidas, posicao: c.posicao, recebidas: c.recebidasVolta,
      // Quantas bananas cada um está levando na janela aberta agora.
      naJanela: c.fase === 'janela' ? c.bananas : dyn.players.map(() => 0),
      historico: (c.historico || []).slice(0, 8),
      arma: armaDe(dyn.game),
    };
    // O que a pessoa pode fazer na janela, decidido no servidor.
    if (meuIndice >= 0 && c.fase === 'janela') {
      const teto = dyn.config.bananaMax || 0;
      view.minhaBanana = {
        fim: c.fim,
        arma: armaDe(dyn.game),
        restantes: teto === 0 ? null : Math.max(0, teto - c.jogadas[meuIndice]),
        alvos: dyn.players
          .map((p, i) => ({ numero: p.numero, name: p.name, cor: p.cor, i }))
          .filter(a => a.i !== meuIndice)
          .map(({ numero, name, cor }) => ({ numero, name, cor })),
      };
    }
  }
  if (['blackjack', 'bacara'].includes(dyn.game)) {
    view.tables = (dyn.tables || []).map(table => {
      const base = { id: table.id, etapa: table.etapa, prazo: table.prazo, limite: table.limite || 0, coup: table.coup,
        seats: table.seats.map(i => ({ numero: dyn.players[i]?.numero, name: dyn.players[i]?.name || '',
          avatar: dyn.players[i]?.avatar || '', banca: dyn.players[i]?.banca ?? 0,
          cor: dyn.players[i]?.cor, eu: i === meuIndice })),
        ultimo: table.ultimo || null, cartasRestantes: table.shoe.length };
      if (dyn.game === 'blackjack') {
        return { ...base,
          dealer: table.dealerAberto ? table.dealer : table.dealer.slice(0, 1),
          dealerAberto: table.dealerAberto,
          dealerTotal: table.dealerAberto ? bjValue(table.dealer).total : bjValue(table.dealer.slice(0, 1)).total,
          turno: table.turno,
          maos: table.maos.map((m, i) => ({ indice: i, lugar: m.lugar,
            name: dyn.players[m.playerIndex]?.name || '', cards: m.cards, total: bjValue(m.cards).total,
            soft: bjValue(m.cards).soft, aposta: m.aposta, estado: m.estado, dobrou: Boolean(m.dobrou),
            dividida: Boolean(m.dividida), resultado: m.resultado || '', ganho: m.ganho || 0,
            eu: m.playerIndex === meuIndice, suaVez: i === table.turno && m.playerIndex === meuIndice })),
        };
      }
      return { ...base,
        apostasFeitas: table.seats.filter(i => table.apostas[i]).length,
        minhaAposta: meuIndice >= 0 && table.apostas[meuIndice] ? table.apostas[meuIndice].lado : '',
        apostasAbertas: table.etapa === 'apostas' };
    });
    // Opções da pessoa na sua vez, calculadas no servidor para a interface não decidir sozinha.
    const minhaMesa = (dyn.tables || []).find(t => t.seats.includes(meuIndice));
    if (dyn.game === 'blackjack' && minhaMesa && minhaMesa.etapa === 'jogadores' && minhaMesa.turno >= 0) {
      const mao = minhaMesa.maos[minhaMesa.turno];
      if (mao && mao.playerIndex === meuIndice) {
        const player = dyn.players[meuIndice];
        const par = mao.cards.length === 2 && bjValue([mao.cards[0]]).total === bjValue([mao.cards[1]]).total;
        view.minhaVez = { prazo: minhaMesa.prazo, total: bjValue(mao.cards).total,
          opcoes: ['pedir', 'parar',
            ...(mao.cards.length === 2 && player.banca >= mao.aposta ? ['dobrar'] : []),
            ...(par && !mao.dividida && player.banca >= mao.aposta ? ['dividir'] : [])] };
      }
    }
    if (dyn.game === 'bacara' && minhaMesa && minhaMesa.etapa === 'apostas' && !minhaMesa.apostas[meuIndice]) {
      view.minhaVez = { prazo: minhaMesa.prazo, opcoes: ['punto', 'banco', 'empate'] };
    }
  }
  if (admin) {
    view.admin = { plano: seatPlan(dyn.game, dyn.players.length, dyn.config.mesa),
      limiteReal: LIMITE_REAL[dyn.game] || null, pendente: dyn.pendente || null,
      chaveObs: dyn.chaveObs || '' };
  }
  return view;
}
