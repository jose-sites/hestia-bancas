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
    nome: 'Corrida de Cavalos', publico: false, decide: false, cenario: 'pista', rumo: 'horizontal',
    resumo: 'Cada pessoa recebe um cavalo com número e cor. A corrida tem voltas, e entre elas os jóqueis jogam lama uns nos outros.',
    maxPlayers: 30, minPlayers: 2, defaultSeats: 15,
  },
  espacial: {
    nome: 'Corrida Espacial', publico: false, decide: false, cenario: 'espaco', rumo: 'horizontal',
    resumo: 'Macacos astronautas de jato ligado cruzando o espaço. Entre as voltas, quem está correndo joga meteoro nos outros.',
    maxPlayers: 30, minPlayers: 2, defaultSeats: 15,
  },
  lava: {
    nome: 'Fuga da Lava', publico: false, decide: false, cenario: 'lava', rumo: 'vertical',
    resumo: 'A lava sobe atrás de todo mundo. No fim de cada volta, quem estiver mais embaixo é engolido. Entre as voltas, joga-se pedra.',
    maxPlayers: 30, minPlayers: 4, defaultSeats: 15, eliminaUltimo: true,
  },
  escalada: {
    nome: 'Escalada do Macaco', publico: false, decide: false, cenario: 'cipo', rumo: 'vertical',
    resumo: 'Subida no cipó em voltas. Entre uma volta e outra, quem está subindo joga banana nos outros. Os primeiros no topo levam.',
    maxPlayers: 30, minPlayers: 2, defaultSeats: 15,
  },
};

export const GAME_IDS = Object.keys(GAMES);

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
  // Instante em que cada um cruza a linha, em passos fracionados. Sem isto a
  // última volta grampeia todo mundo em META e o pódio vira sorteio: quem
  // chegou na frente empata com quem chegou depois.
  const chegada = new Array(count).fill(-1);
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
      const avanco = (trecho / passos) * forca[i] * freio[i] * fator * (0.55 + random() * 0.9);
      posicao[i] += avanco;
      if (volta >= total) {
        if (posicao[i] >= META && chegada[i] < 0) {
          // Fração do passo em que a linha foi cruzada. Sem sorteio nenhum,
          // para o servidor e o navegador chegarem no mesmo número.
          const antes = posicao[i] - avanco;
          chegada[i] = passo - 1 + (avanco > 0 ? (META - antes) / avanco : 0);
        }
        posicao[i] = Math.min(posicao[i], META);
      }
      pista[i].push(posicao[i]);
    }
  }
  return { pista, fim: posicao, eventos, passos, chegada };
}

// Ordem final da dinâmica. Sem eliminação, vale a posição na pista. Com
// eliminação, os sobreviventes vêm primeiro e depois os eliminados na ordem
// inversa: quem a lava pegou por último fica melhor colocado.
export function ordemFinal(dyn) {
  const c = dyn.corrida;
  if (!c) return dyn.players.map((_, i) => i);
  if (!dyn.config.eliminaUltimo) return ordemPorPosicao(dyn.seed, c.posicao, c.chegada);
  const vivos = ordemPorPosicao(dyn.seed, c.posicao, c.chegada).filter(i => c.vivos.includes(i));
  return [...vivos, ...[...c.eliminados].reverse()];
}

// Ordem por posição: quem está mais à frente ganha. O empate exato é resolvido pela
// semente, nunca pela ordem em que as pessoas foram sorteadas.
export function ordemPorPosicao(seed, posicao, chegada = null) {
  const desempate = rng((seed >>> 0) + 104729);
  return posicao
    .map((p, i) => ({
      i, p, d: desempate(),
      // Quem cruzou a linha é ordenado pelo instante da chegada. Quem não
      // cruzou fica depois, ordenado por quanto andou.
      c: chegada && chegada[i] >= 0 ? chegada[i] : Infinity,
    }))
    .sort((a, b) => a.c - b.c || b.p - a.p || b.d - a.d)
    .map(e => e.i);
}

// Por enquanto toda dinâmica é uma pista por voltas. Se um dia entrar uma que
// não seja, esta lista deixa de ser igual a GAME_IDS e o resto continua valendo.
export const PISTAS = ['corrida', 'espacial', 'escalada', 'lava'];

// O que cada pista joga. O cavalo leva lama, o macaco leva banana.
export const ARMAS = {
  corrida: { id: 'lama', nome: 'lama', artigo: 'a', plural: 'lamas', comando: '!lama' },
  espacial: { id: 'meteoro', nome: 'meteoro', artigo: 'o', plural: 'meteoros', comando: '!meteoro' },
  lava: { id: 'pedra', nome: 'pedra', artigo: 'a', plural: 'pedras', comando: '!pedra' },
  escalada: { id: 'banana', nome: 'banana', artigo: 'a', plural: 'bananas', comando: '!banana' },
};
export const armaDe = (game) => ARMAS[game] || ARMAS.escalada;

// ---------------------------------------------------------------- sessão

function defaultConfig(game) {
  return {
    podium: 3,
    lanes: GAMES[game]?.defaultSeats || 15, passos: game === 'escalada' ? 200 : 220, cobrancas: 5,
    // Corrida e escalada: voltas, janela de banana entre elas e teto por janela.
    voltas: 3, voltaSegundos: 8, janelaSegundos: 0, bananaMax: 3, bananaEfeito: 0.11,
    // Chegada apertada segura o resultado alguns segundos na foto da linha.
    fotoSegundos: 6, fotoMargem: 0.9,
    eliminaUltimo: GAMES[game]?.eliminaUltimo === true,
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
  if (PISTAS.includes(game)) {
    const c = dyn.corrida;
    let guarda = 0;
    while (c && guarda++ < 40) {
      // Acabou a volta: abre a janela de banana, ou fecha a dinâmica na última.
      if (c.fase === 'correndo' && now >= c.fim) {
        // Fuga da lava: no fim de cada volta a lava engole quem está mais atrás.
        // A conta reparte as eliminações pelas voltas que faltam, para sobrar
        // exatamente o pódio na última, sem precisar de uma volta por pessoa.
        if (dyn.config.eliminaUltimo && c.vivos.length > dyn.config.podium) {
          const faltam = Math.max(1, dyn.config.voltas - c.volta + 1);
          const quantos = Math.max(0, Math.ceil((c.vivos.length - dyn.config.podium) / faltam));
          if (quantos > 0) {
            const porPosicao = [...c.vivos].sort((a, b) => c.posicao[a] - c.posicao[b]);
            const saindo = porPosicao.slice(0, quantos);
            c.eliminados.push(...saindo);
            c.vivos = c.vivos.filter(i => !saindo.includes(i));
            dyn.log.unshift({ at: now, text: 'A lava pegou: ' +
              saindo.map(i => dyn.players[i]?.name).join(', ') });
          }
        }
        if (c.volta >= dyn.config.voltas) {
          // Chegada apertada: o resultado fica na foto por alguns segundos
          // antes de sair. Só vale quando os dois da frente cruzaram mesmo a
          // linha; se o segundo nem chegou, não existe foto para tirar.
          const ordem = ordemFinal(dyn);
          const [a, b] = ordem;
          const margem = dyn.config.fotoMargem ?? 0.9;
          const segundos = dyn.config.fotoSegundos ?? 6;
          const apertada = segundos > 0 && b !== undefined &&
            c.chegada?.[a] >= 0 && c.chegada?.[b] >= 0 &&
            Math.abs(c.chegada[a] - c.chegada[b]) <= margem;
          if (apertada) {
            c.fase = 'foto';
            c.inicio = c.fim;
            c.fim = now + segundos * 1000;
            dyn.log.unshift({ at: now, text: 'Chegada apertada. Foto na linha!' });
            dyn.marcaDeMudanca = now;
            continue;
          }
          finishDynamic(dyn, ordem, now);
          dyn.marcaDeMudanca = now;
          break;
        }
        c.liderancas ||= [];
        c.liderancas.push(ordemPorPosicao(dyn.seed, c.posicao, c.chegada)
          .filter(i => !c.eliminados.includes(i))[0] ?? -1);
        const janela = dyn.config.janelaSegundos || 0;
        c.fase = 'janela';
        c.inicio = c.fim;
        c.fim = c.inicio + janela * 1000;
        if (janela > 0) {
          // Com janela, a corrida para e o chat joga agora. O que foi jogado
          // antes já valeu na volta que acabou.
          c.bananas = dyn.players.map(() => 0);
          c.jogadas = dyn.players.map(() => 0);
          dyn.log.unshift({ at: now,
            text: `Fim da volta ${c.volta}. Janela de ${armaDe(game).nome} aberta.` });
        } else {
          // Sem janela, a volta emenda na seguinte e o que o chat jogou
          // durante a volta entra nela. Zerar aqui perderia tudo.
          dyn.log.unshift({ at: now, text: `Fim da volta ${c.volta}.` });
        }
        dyn.marcaDeMudanca = now;
        continue;
      }
      // Revelada a foto, sai o resultado.
      if (c.fase === 'foto' && now >= c.fim) {
        finishDynamic(dyn, ordemFinal(dyn), now);
        dyn.marcaDeMudanca = now;
        break;
      }
      // Fechou a janela: calcula a volta seguinte já com as bananas dentro.
      if (c.fase === 'janela' && now >= c.fim) {
        const levaram = c.bananas.map((n, i) => ({ n, i })).filter(e => e.n > 0);
        c.volta += 1;
        c.partidas = [...c.posicao];
        c.recebidasVolta = [...c.bananas];
        const andou = simulateLeg(dyn.seed, c.volta, dyn.players.length,
          c.partidas, c.recebidasVolta, dyn.config);
        // Quem a lava pegou fica parado onde foi engolido, e não conta como
        // tendo cruzado a linha.
        c.posicao = andou.fim.map((p, i) => (c.eliminados.includes(i) ? c.partidas[i] : p));
        c.chegada = andou.chegada.map((t, i) => (c.eliminados.includes(i) ? -1 : t));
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
  dyn.log = dyn.log.slice(0, 40);
  return (dyn.marcaDeMudanca || 0) !== antes;
}

function finishDynamic(dyn, ordem, now) {
  dyn.phase = 'done';
  dyn.finishedAt = now;
  dyn.winners = ordem.slice(0, dyn.config.podium).map((playerIndex, posicao) => {
    const player = dyn.players[playerIndex];
    return { id: player.id, name: player.name, avatar: player.avatar || '',
      rank: posicao + 1, premio: dyn.config.premios?.[posicao] || '' };
  });
  dyn.ordem = ordem;
  for (const [posicao, playerIndex] of ordem.entries()) dyn.players[playerIndex].rank = posicao + 1;
}

// Joga uma banana. Usado pelo botão do site e pelo comando do chat da Twitch,
// para a regra ser exatamente a mesma nos dois caminhos.
export function jogarBanana(dyn, de, alvoNumero, now = Date.now()) {
  const c = dyn.corrida;
  const semJanela = (dyn.config?.janelaSegundos || 0) <= 0;
  // Com janela, só na janela. Sem janela, durante a corrida: o que for jogado
  // numa volta entra na volta seguinte.
  require(c?.fase === 'janela' || (semJanela && c?.fase === 'correndo'),
    semJanela ? 'A corrida já acabou.' : 'A janela de banana está fechada.');
  const arma = armaDe(dyn.game);
  const numero = Number(alvoNumero);
  const para = dyn.players.findIndex(p => p.numero === numero);
  require(para >= 0, 'Esse número não está na corrida.');
  require(para !== de, `Não dá para jogar ${arma.nome} em você mesmo.`);
  if (c.vivos) {
    require(c.vivos.includes(de), 'Você já saiu desta dinâmica.');
    require(c.vivos.includes(para), 'Essa pessoa já saiu da dinâmica.');
  }
  const teto = dyn.config.bananaMax || 0;
  require(teto === 0 || c.jogadas[de] < teto,
    `Você já jogou ${teto === 1 ? `${arma.artigo} ${arma.nome}` : `as suas ${teto} ${arma.plural}`} desta volta.`);
  c.jogadas[de] += 1;
  c.bananas[para] += 1;
  c.totalJogadas ||= dyn.players.map(() => 0);
  c.totalLevadas ||= dyn.players.map(() => 0);
  c.totalJogadas[de] = (c.totalJogadas[de] || 0) + 1;
  c.totalLevadas[para] = (c.totalLevadas[para] || 0) + 1;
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
  const achado = String(text || '').trim()
    .match(/^!?(?:banana|lama|bosta|meteoro|pedra)\s+#?(\d{1,2})\b/i);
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

  // ---- daqui para baixo, só a apresentadora
  require(actor.admin, 'Esta ação é exclusiva do apresentador.');

  if (tipo === 'criar') {
    const game = String(action.game || '');
    require(GAME_IDS.includes(game), 'Escolha uma dinâmica da lista.');
    const config = { ...defaultConfig(game) };
    if (action.podium !== undefined) config.podium = integer(action.podium, 1, 10, 'Pódio');
    if (action.lanes !== undefined) config.lanes = integer(action.lanes, 2, 30, 'Participantes');
    if (action.voltas !== undefined) config.voltas = integer(action.voltas, 1, 10, 'Voltas');
    if (action.voltaSegundos !== undefined) config.voltaSegundos = integer(action.voltaSegundos, 3, 60, 'Duração da volta');
    if (action.janelaSegundos !== undefined) config.janelaSegundos = integer(action.janelaSegundos, 0, 120, 'Janela de banana');
    if (action.bananaMax !== undefined) config.bananaMax = integer(action.bananaMax, 0, 50, 'Bananas por janela');
    config.premios = Array.isArray(action.premios)
      ? action.premios.slice(0, 10).map(p => String(p ?? '').trim().slice(0, 60))
      : [];
    const visibility = action.visibility === 'public' || (action.visibility === undefined && GAMES[game].publico) ? 'public' : 'admin';
    // A tela do OBS entra sem sessão, então recebe uma chave própria para poder
    // ver as dinâmicas restritas sem abrir nada para o público.
    const chaveObs = state.dynamics?.chaveObs || crypto.randomUUID().replaceAll('-', '');
    state.dynamics = {
      id: crypto.randomUUID(), game, phase: 'lobby', visibility, createdAt: now, chaveObs,
      config, players: [], log: [], winners: [], seed: 0, startedAt: 0, roundNo: 0,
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
      alive: true, rank: 0, cor: CORES[i % CORES.length], numero: i + 1 }));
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
        alive: true, rank: 0, cor: CORES[dyn.players.length % CORES.length],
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
    {
      // Pista por voltas: só a primeira é calculada agora; as outras esperam
      // a janela de banana, que pode mudar o resultado.
      dyn.seed = randomSeed();
      const volta = simulateLeg(dyn.seed, 1, dyn.players.length,
        dyn.players.map(() => 0), [], dyn.config);
      dyn.corrida = {
        volta: 1, fase: 'correndo',
        vivos: dyn.players.map((_, i) => i), eliminados: [],
        inicio: now, fim: now + dyn.config.voltaSegundos * 1000,
        posicao: volta.fim, chegada: volta.chegada, partidas: dyn.players.map(() => 0),
        bananas: dyn.players.map(() => 0), jogadas: dyn.players.map(() => 0),
        recebidasVolta: dyn.players.map(() => 0), historico: [],
        totalJogadas: dyn.players.map(() => 0), totalLevadas: dyn.players.map(() => 0),
        liderancas: [],
      };
      return;
    }
    return;
  }

  if (tipo === 'forcar') {
    require(dyn.phase === 'running', 'A dinâmica não está em andamento.');
    if (dyn.corrida) {
      // Pula o que estiver rolando: corta a volta ou fecha a janela na hora.
      dyn.corrida.fim = now;
      settleDynamics(state, now);
    }
    return;
  }

  if (tipo === 'encerrar') {
    require(dyn.phase === 'running', 'A dinâmica não está em andamento.');
    const ordem = ordemFinal(dyn);
    finishDynamic(dyn, ordem, now);
    return;
  }

  if (tipo === 'cancelar') {
    dyn.phase = 'cancelled';
    dyn.corrida = null;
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
    config: { podium: dyn.config.podium, premios: dyn.config.premios || [],
      voltas: dyn.config.voltas, voltaSegundos: dyn.config.voltaSegundos,
      janelaSegundos: dyn.config.janelaSegundos, bananaMax: dyn.config.bananaMax,
      bananaEfeito: dyn.config.bananaEfeito, passosVolta: dyn.config.passosVolta || 90,
      fotoSegundos: dyn.config.fotoSegundos ?? 6, fotoMargem: dyn.config.fotoMargem ?? 0.9 },
    // A semente tem que ir junto: é com ela que o navegador refaz exatamente a
    // mesma volta que o servidor calculou. Sem ela o desenho é de outra corrida,
    // e a numeração na pista contradiz o pódio. Não vaza nada, porque a posição
    // final da volta já vai em corrida.posicao.
    seed: dyn.seed,
    roundNo: dyn.roundNo, startedAt: dyn.startedAt, serverTime: now,
    players: dyn.players.map(p => ({ id: admin ? p.id : undefined, name: p.name, avatar: p.avatar || '',
      numero: p.numero, cor: p.cor, rank: p.rank, teste: p.teste === true })),
    winners: dyn.winners || [],
    log: (dyn.log || []).slice(0, 12),
    me: meuIndice >= 0 ? { lugar: meuIndice, numero: dyn.players[meuIndice].numero } : null,
  };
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
      cenario: GAMES[dyn.game].cenario, rumo: GAMES[dyn.game].rumo,
      vivos: c.vivos || dyn.players.map((_, i) => i),
      eliminados: c.eliminados || [],
    };
    // O que a pessoa pode fazer na janela, decidido no servidor.
    if (meuIndice >= 0 && c.fase === 'janela' && (!c.vivos || c.vivos.includes(meuIndice))) {
      const teto = dyn.config.bananaMax || 0;
      view.minhaBanana = {
        fim: c.fim,
        arma: armaDe(dyn.game),
        restantes: teto === 0 ? null : Math.max(0, teto - c.jogadas[meuIndice]),
        alvos: dyn.players
          .map((p, i) => ({ numero: p.numero, name: p.name, cor: p.cor, i }))
          .filter(a => a.i !== meuIndice && (!c.vivos || c.vivos.includes(a.i)))
          .map(({ numero, name, cor }) => ({ numero, name, cor })),
      };
    }
  }
  if (admin) {
    view.admin = { chaveObs: dyn.chaveObs || '' };
  }
  return view;
}
