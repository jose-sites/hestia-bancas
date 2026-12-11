// Desenhos das dinâmicas em SVG. Nada de emoji: emoji muda de cara em cada
// sistema, some em fonte velha e fica borrado quando o OBS redimensiona.
// Aqui o traço é vetor, então fica nítido em qualquer tamanho e aceita a cor
// de cada participante.

// Cada peça devolve o conteúdo interno do SVG, já com a cor pedida.
// viewBox padrão: 0 0 64 64, exceto onde indicado.

const escuro = '#1b0f2b';

export const PECAS = {
  // Cavalo de corrida visto de lado, correndo para a direita, com jóquei.
  cavalo: (cor) => `
    <g stroke="${cor}" stroke-width="4.5" stroke-linecap="round" fill="none">
      <path d="M22 36 L14 44 L10 53"/><path d="M27 37 L25 46 L20 54"/>
      <path d="M40 36 L46 45 L52 51"/><path d="M44 35 L52 41 L58 44"/>
    </g>
    <g fill="${escuro}">
      <circle cx="10" cy="54" r="2.4"/><circle cx="20" cy="55" r="2.4"/>
      <circle cx="53" cy="52" r="2.4"/><circle cx="59" cy="45" r="2.4"/>
    </g>
    <path d="M18 24 C9 22 5 16 4 10 C10 14 13 20 20 21 Z" fill="${cor}"/>
    <ellipse cx="31" cy="32" rx="16" ry="9" fill="${cor}"/>
    <circle cx="20" cy="30" r="8.5" fill="${cor}"/>
    <circle cx="41" cy="31" r="7.5" fill="${cor}"/>
    <path d="M39 29 L49 12 L56 15 L46 32 Z" fill="${cor}"/>
    <path d="M48 9 L62 13 L61 20 L46 17 Z" fill="${cor}"/>
    <path d="M49 8 L51 2 L55 9 Z" fill="${cor}"/>
    <path d="M44 13 C48 9 51 7 54 6 C50 10 48 15 47 20 Z" fill="${escuro}" opacity=".45"/>
    <circle cx="57" cy="15" r="1.7" fill="${escuro}"/>
    <path d="M60 19 L62 19" stroke="${escuro}" stroke-width="1.6" stroke-linecap="round"/>
    <path d="M24 26 C24 19 28 16 32 16 C37 16 40 20 39 27 Z" fill="#f3eaff"/>
    <circle cx="30" cy="13" r="5" fill="#f3eaff"/>
    <path d="M26 10 L35 10" stroke="${escuro}" stroke-width="2" stroke-linecap="round"/>
  `,
  // Macaco de frente, subindo o cipó, braços para cima.
  macaco: (cor) => `
    <path d="M22 34 C14 30 11 20 14 14" fill="none" stroke="${cor}" stroke-width="5" stroke-linecap="round"/>
    <path d="M42 34 C50 30 53 20 50 14" fill="none" stroke="${cor}" stroke-width="5" stroke-linecap="round"/>
    <path d="M44 46 C56 46 58 36 52 32" fill="none" stroke="${cor}" stroke-width="4" stroke-linecap="round"/>
    <ellipse cx="32" cy="42" rx="13" ry="14" fill="${cor}"/>
    <ellipse cx="32" cy="46" rx="8" ry="9" fill="#ffffff" opacity=".82"/>
    <circle cx="17" cy="21" r="6" fill="${cor}"/><circle cx="47" cy="21" r="6" fill="${cor}"/>
    <circle cx="32" cy="22" r="13" fill="${cor}"/>
    <ellipse cx="32" cy="27" rx="8" ry="6" fill="#ffffff" opacity=".82"/>
    <circle cx="27" cy="19" r="2.3" fill="${escuro}"/><circle cx="37" cy="19" r="2.3" fill="${escuro}"/>
    <circle cx="29.5" cy="26" r="1.1" fill="${escuro}"/><circle cx="34.5" cy="26" r="1.1" fill="${escuro}"/>
    <path d="M28 30 Q32 33 36 30" fill="none" stroke="${escuro}" stroke-width="1.6" stroke-linecap="round"/>
  `,
  // Banana: a arma da corrida. Precisa ler como banana num selo de 16px, onde
  // um detalhe de 2px some. Por isso o corpo é grosso, a curva é suave e o cabo
  // escuro é grande: sem ele, uma banana fina vira lua minguante.
  banana: () => `
    <path d="M13 8 C13 36 27 54 52 56 C61 56 63 48 57 45
             C38 41 29 28 27 8 Z" fill="#e8a904"/>
    <path d="M17 9 C18 33 30 47 52 50 C56 50 57 53 54 54
             C29 51 16 34 15 9 Z" fill="#ffd93b"/>
    <path d="M20 11 C22 30 31 41 46 45 C34 44 23 34 20 11 Z" fill="#fff07a"/>
    <path d="M52 56 C61 56 63 48 57 45 C61 49 58 53 52 52 Z" fill="#6b4f1d"/>
    <path d="M10 4 L30 4 L29 14 L12 14 Z" fill="#7a5c22"/>
    <path d="M14 1 L26 1 L28 6 L12 6 Z" fill="#4a3614"/>
  `,
  // Lama: o que o cavalo leva na cara. Respingo irregular, para não virar
  // uma bolota lisa, com pingos soltos que dão a ideia de ter sido atirada.
  lama: () => `
    <path d="M20 14 C30 8 44 11 48 20 C57 22 60 33 54 40 C56 50 47 57 38 54
             C30 60 18 56 16 47 C7 44 6 32 13 27 C12 20 15 15 20 14 Z" fill="#6b4a24"/>
    <path d="M24 19 C32 14 42 17 45 24 C52 26 54 34 49 39 C50 47 43 52 36 49
             C29 53 21 50 20 43 C13 40 13 31 18 28 C17 23 20 20 24 19 Z" fill="#8a6134"/>
    <path d="M28 25 C34 21 41 24 42 29 C38 27 32 27 28 31 C26 29 26 26 28 25 Z" fill="#a87d4a"/>
    <circle cx="57" cy="14" r="4" fill="#6b4a24"/>
    <circle cx="9" cy="53" r="3.4" fill="#6b4a24"/>
    <circle cx="50" cy="58" r="2.6" fill="#8a6134"/>
    <circle cx="6" cy="18" r="2.2" fill="#8a6134"/>
  `,
  // Meteoro: pedra em chamas com rastro. O rastro é o que faz ler como
  // meteoro e não como pedra solta, mesmo pequeno.
  meteoro: () => `
    <path d="M6 58 C16 46 26 36 38 26 L50 38 C40 48 28 54 6 58 Z" fill="#ff8a2b" opacity=".85"/>
    <path d="M12 54 C20 45 28 38 38 30 L45 37 C36 45 26 50 12 54 Z" fill="#ffd34a"/>
    <circle cx="46" cy="22" r="15" fill="#5c4030"/>
    <path d="M38 14 C44 10 52 11 56 16 C50 13 43 13 38 14 Z" fill="#7d5a44"/>
    <circle cx="41" cy="18" r="3.4" fill="#3d2a1e"/>
    <circle cx="51" cy="26" r="2.6" fill="#3d2a1e"/>
    <circle cx="50" cy="16" r="2" fill="#3d2a1e"/>
    <path d="M31 25 C34 19 40 14 47 12 C40 16 35 20 31 25 Z" fill="#ffb648"/>
  `,
  // Bola de futebol.
  bola: () => `
    <circle cx="32" cy="32" r="26" fill="#ffffff" stroke="${escuro}" stroke-width="2"/>
    <path d="M32 16 L44 25 L39 39 L25 39 L20 25 Z" fill="${escuro}"/>
    <path d="M32 6 L32 16 M58 25 L44 25 M48 54 L39 39 M16 54 L25 39 M6 25 L20 25"
      stroke="${escuro}" stroke-width="3" fill="none"/>
  `,
  // Gol com rede e goleiro, para a tela de pênaltis.
  gol: (cor) => `
    <g stroke="#cbbade" stroke-width="1" opacity=".5">
      ${Array.from({ length: 9 }, (_, i) => `<path d="M${6 + i * 6.5} 14 L${6 + i * 6.5} 46"/>`).join('')}
      ${Array.from({ length: 5 }, (_, i) => `<path d="M6 ${14 + i * 8} L58 ${14 + i * 8}"/>`).join('')}
    </g>
    <path d="M4 12 L60 12 L60 48 L4 48 Z" fill="none" stroke="#f3eaff" stroke-width="3"/>
    <circle cx="32" cy="24" r="5" fill="${cor}"/>
    <path d="M27 30 L37 30 L40 42 L24 42 Z" fill="${cor}"/>
    <path d="M27 31 L17 26 M37 31 L47 26" stroke="${cor}" stroke-width="4" stroke-linecap="round"/>
  `,
  // Diamante da mina.
  diamante: () => `
    <path d="M16 10 L48 10 L60 26 L32 58 L4 26 Z" fill="#8fe8ff"/>
    <path d="M16 10 L24 26 L32 58 L4 26 Z" fill="#5ec9ee"/>
    <path d="M48 10 L40 26 L32 58 L60 26 Z" fill="#b9f2ff"/>
    <path d="M16 10 L24 26 L40 26 L48 10 Z" fill="#d9f8ff"/>
    <path d="M4 26 L60 26" stroke="#2b8fb5" stroke-width="1.5"/>
  `,
  // Bomba da mina.
  bomba: () => `
    <circle cx="28" cy="38" r="24" fill="#241633"/>
    <circle cx="20" cy="30" r="8" fill="#ffffff" opacity=".2"/>
    <path d="M38 18 L46 11" stroke="#8a6a3f" stroke-width="7" stroke-linecap="round"/>
    <path d="M46 11 C53 5 57 10 52 3" fill="none" stroke="#c89a52" stroke-width="4" stroke-linecap="round"/>
    <path d="M50 8 L55 -1 L58 8 L64 5 L58 13 L63 18 L53 16 Z" fill="#ffb648"/>
    <path d="M52 8 L56 2 L57 9 L60 8 L56 13 Z" fill="#fff0a8"/>
  `,
  // Pedra fechada da mina.
  pedra: () => `
    <path d="M14 22 L26 10 L44 12 L54 26 L48 48 L22 52 L10 38 Z" fill="#473159"/>
    <path d="M26 10 L30 26 L22 52 L10 38 L14 22 Z" fill="#573d6d"/>
    <path d="M44 12 L30 26 L48 48 L54 26 Z" fill="#3b2849"/>
  `,
  // Naipes das cartas.
  espadas: (cor) => `<path d="M32 4 C32 4 8 22 8 36 A12 12 0 0 0 28 44 L24 60 L40 60 L36 44 A12 12 0 0 0 56 36 C56 22 32 4 32 4 Z" fill="${cor || escuro}"/>`,
  copas: (cor) => `<path d="M32 58 C32 58 4 38 4 22 A14 14 0 0 1 32 16 A14 14 0 0 1 60 22 C60 38 32 58 32 58 Z" fill="${cor || '#c62252'}"/>`,
  ouros: (cor) => `<path d="M32 3 L55 32 L32 61 L9 32 Z" fill="${cor || '#c62252'}"/>`,
  paus: (cor) => `
    <circle cx="32" cy="18" r="12" fill="${cor || escuro}"/><circle cx="16" cy="38" r="12" fill="${cor || escuro}"/>
    <circle cx="48" cy="38" r="12" fill="${cor || escuro}"/>
    <path d="M27 40 L24 60 L40 60 L37 40 Z" fill="${cor || escuro}"/>`,
  // Ficha de aposta, usada na mesa.
  ficha: (cor) => `
    <circle cx="32" cy="32" r="26" fill="${cor}"/>
    <circle cx="32" cy="32" r="26" fill="none" stroke="${escuro}" stroke-width="3" stroke-dasharray="9 7"/>
    <circle cx="32" cy="32" r="16" fill="none" stroke="${escuro}" stroke-width="3" opacity=".55"/>
  `,
  // Troféu do pódio.
  trofeu: (cor) => `
    <path d="M20 8 L44 8 L43 26 A11 11 0 0 1 21 26 Z" fill="${cor}"/>
    <path d="M20 12 L12 12 A9 9 0 0 0 21 24" fill="none" stroke="${cor}" stroke-width="3.5"/>
    <path d="M44 12 L52 12 A9 9 0 0 1 43 24" fill="none" stroke="${cor}" stroke-width="3.5"/>
    <path d="M28 36 L36 36 L37 46 L27 46 Z" fill="${cor}"/>
    <path d="M18 48 L46 48 L48 56 L16 56 Z" fill="${cor}"/>
  `,
  // Bandeira de chegada da corrida.
  bandeira: () => `
    <path d="M12 6 L12 58" stroke="#cbbade" stroke-width="4" stroke-linecap="round"/>
    <path d="M16 8 L56 8 L56 34 L16 34 Z" fill="#f3eaff"/>
    ${[0, 1, 2, 3].map(l => [0, 1, 2, 3, 4].map(c =>
      (l + c) % 2 ? `<rect x="${16 + c * 8}" y="${8 + l * 6.5}" width="8" height="6.5" fill="${escuro}"/>` : '').join('')).join('')}
  `,
};

// Ícone de cada dinâmica, para os selos e o cabeçalho.
export const ICONES = {
  corrida: 'cavalo', escalada: 'macaco', espacial: 'meteoro', lava: 'pedra',
};

// Qual folha de sprite cada pista usa. A lava reaproveita o macaco.
export const SPRITES = {
  corrida: 'cavalo', escalada: 'macaco', espacial: 'astronauta', lava: 'macaco',
};

export function svgMarkup(peca, cor = '#bd91ff', tamanho = 64) {
  const desenho = PECAS[peca];
  if (!desenho) return '';
  return `<svg viewBox="0 0 64 64" width="${tamanho}" height="${tamanho}" fill="none" ` +
    `xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">${desenho(cor)}</svg>`;
}

// Elemento pronto para colocar na página.
export function svgEl(peca, cor, tamanho = 24, classe = '') {
  const span = document.createElement('span');
  span.className = ('dyn-art ' + classe).trim();
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = svgMarkup(peca, cor, tamanho);
  return span;
}

// Imagem para desenhar no canvas. Guarda em cache por peça e cor.
const cacheImagens = new Map();
export function svgImage(peca, cor = '#bd91ff') {
  const chave = peca + ':' + cor;
  if (cacheImagens.has(chave)) return cacheImagens.get(chave);
  const imagem = new Image();
  imagem.decoding = 'sync';
  imagem.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgMarkup(peca, cor, 64));
  cacheImagens.set(chave, imagem);
  return imagem;
}

// Desenha a peça centrada no canvas, só depois que a imagem carregou.
export function drawArt(ctx, peca, cor, x, y, tamanho) {
  const imagem = svgImage(peca, cor);
  if (!imagem.complete || !imagem.naturalWidth) return false;
  ctx.drawImage(imagem, x - tamanho / 2, y - tamanho / 2, tamanho, tamanho);
  return true;
}

// Aquece o cache antes da animação começar, para não piscar no primeiro quadro.
export function preloadArt(pecas, cores = ['#bd91ff']) {
  for (const peca of pecas) for (const cor of cores) svgImage(peca, cor);
}

// --------------------------------------------------------------- sprites
// A corrida e a escalada preferem uma folha de sprite, quando existir em
// docs/art/. Sem folha, caem no desenho vetorial acima sem reclamar.

let manifesto = null;        // null = ainda não procurei; {} = procurei e não achei
let carregando = null;
const folhas = new Map();

export function spritesProntos() {
  return manifesto !== null;
}

// Lê docs/art/sprites.json uma única vez. Falha é silenciosa, de propósito:
// a pasta vazia é um estado normal, não um erro.
export function loadSprites() {
  if (manifesto !== null) return Promise.resolve(manifesto);
  if (carregando) return carregando;
  carregando = fetch('./art/sprites.json', { cache: 'no-cache' })
    .then(resposta => (resposta.ok ? resposta.json() : null))
    .then(dados => {
      manifesto = {};
      for (const [nome, config] of Object.entries(dados?.sprites || {})) {
        if (!config || !config.arquivo || !config.quadros || !config.largura || !config.altura) continue;
        manifesto[nome] = {
          quadros: Math.max(1, Math.floor(config.quadros)),
          largura: Math.max(1, Math.floor(config.largura)),
          altura: Math.max(1, Math.floor(config.altura)),
          fps: Math.max(1, Number(config.fps) || 12),
          linha: Math.max(0, Math.floor(config.linha || 0)),
          espelhar: config.espelhar === true,
          mancha: Array.isArray(config.mancha) && config.mancha.length === 4
            ? config.mancha.map(n => Math.round(Number(n) || 0)) : null,
          arquivo: String(config.arquivo),
        };
        const imagem = new Image();
        imagem.src = './art/' + manifesto[nome].arquivo;
        folhas.set(nome, imagem);
      }
      return manifesto;
    })
    .catch(() => {
      manifesto = {};
      return manifesto;
    });
  return carregando;
}

// Pinta só um pedaço do sprite com a cor do participante: a manta nas costas
// do cavalo, a camisa no peito do macaco. O bicho inteiro colorido ficava
// artificial, e a mancha pequena identifica a pessoa sem estragar o desenho.
// A área vem do manifesto em pixels do quadro: mancha: [x, y, largura, altura].
const cacheTingido = new Map();
function comMancha(imagem, cor, config) {
  const chave = imagem.src + ':' + cor;
  if (cacheTingido.has(chave)) return cacheTingido.get(chave);
  if (!imagem.complete || !imagem.naturalWidth) return imagem;
  const tela = document.createElement('canvas');
  tela.width = imagem.naturalWidth;
  tela.height = imagem.naturalHeight;
  const ctx = tela.getContext('2d');
  ctx.drawImage(imagem, 0, 0);
  const [mx, my, ml, ma] = config.mancha;
  // source-atop recorta a tinta no contorno do bicho, então a mancha não
  // vaza para fora do desenho nem aparece no fundo transparente.
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = cor;
  ctx.globalAlpha = 0.95;
  for (let quadro = 0; quadro < config.quadros; quadro++) {
    ctx.fillRect(quadro * config.largura + mx, config.linha * config.altura + my, ml, ma);
  }
  cacheTingido.set(chave, tela);
  if (cacheTingido.size > 64) cacheTingido.delete(cacheTingido.keys().next().value);
  return tela;
}

// Desenha o sprite animado centrado em (x, y). Devolve false quando não há
// folha para esse nome, para quem chamou usar o vetor.
// `tempo` em milissegundos escolhe o quadro; `parado` trava no primeiro.
export function drawSprite(ctx, nome, cor, x, y, tamanho, tempo = 0, parado = false, limiteAltura = 0) {
  const config = manifesto?.[nome];
  const imagem = folhas.get(nome);
  if (!config || !imagem || !imagem.complete || !imagem.naturalWidth) return false;
  const quadro = parado ? 0 : Math.floor((tempo / 1000) * config.fps) % config.quadros;
  const origem = config.mancha && cor ? comMancha(imagem, cor, config) : imagem;
  // A caixa é quadrada, mas um sprite alto e magro, como o astronauta, encheria
  // a caixa toda na vertical e invadiria a raia de cima. O limite resolve isso
  // sem precisar de um tamanho diferente para cada folha.
  let escala = tamanho / Math.max(config.largura, config.altura);
  if (limiteAltura > 0 && config.altura * escala > limiteAltura) escala = limiteAltura / config.altura;
  const largura = config.largura * escala;
  const altura = config.altura * escala;
  ctx.save();
  ctx.imageSmoothingEnabled = false; // pixel art não pode ficar borrada
  ctx.translate(x, y);
  if (config.espelhar) ctx.scale(-1, 1);
  ctx.drawImage(origem, quadro * config.largura, config.linha * config.altura,
    config.largura, config.altura, -largura / 2, -altura / 2, largura, altura);
  ctx.restore();
  return true;
}

// Desenha o sprite se houver, senão o vetor. É o que as dinâmicas chamam.
export function drawFigura(ctx, nome, cor, x, y, tamanho, tempo = 0, parado = false, limiteAltura = 0) {
  if (drawSprite(ctx, nome, cor, x, y, tamanho, tempo, parado, limiteAltura)) return 'sprite';
  return drawArt(ctx, nome, cor, x, y, tamanho) ? 'vetor' : 'nada';
}
