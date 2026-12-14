// Interface da sala de dinâmicas. Arquivo novo: não altera app.js nem engine.js.
// Recebe o estado já pronto do servidor e só desenha.
import { CORES, GAMES, GAME_IDS, META, PISTAS, armaDe, simulateLeg } from './dynamics.js?v=aviso-1';
import { ajustaRelogio } from './engine.js?v=aviso-1';
import { ICONES, SPRITES, drawArt, drawFigura, loadSprites, preloadArt, svgEl } from './dynamics-art.js?v=aviso-1';

const iconeDe = (game) => ICONES[game] || 'ficha';

const $ = (id) => document.getElementById(id);

function create(tag, text, className) {
  const item = document.createElement(tag);
  if (text !== undefined) item.textContent = text;
  if (className) item.className = className;
  return item;
}

function button(label, onClick, className = '') {
  const item = create('button', label, 'button ' + className);
  item.type = 'button';
  item.addEventListener('click', onClick);
  return item;
}

function clock(ms) {
  const segundos = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(segundos / 60)).padStart(2, '0')}:${String(segundos % 60).padStart(2, '0')}`;
}


// --------------------------------------------------- animações em canvas

// A volta atual, recalculada igual no navegador a partir do que o servidor manda.
const legCache = new Map();
// Camadas que não mudam de quadro para quadro ficam desenhadas de lado e só
// são copiadas. A arquibancada são 420 retângulos, e redesenhá-la 60 vezes por
// segundo é trabalho jogado fora que sobra para a máquina que está no ar.
const camadas = new Map();
function camadaFixa(chave, largura, altura, pinta) {
  const atual = camadas.get(chave);
  if (atual && atual.width === largura && atual.height === altura) return atual;
  const tela = document.createElement('canvas');
  tela.width = Math.max(1, Math.round(largura));
  tela.height = Math.max(1, Math.round(altura));
  pinta(tela.getContext('2d'), tela.width, tela.height);
  camadas.set(chave, tela);
  if (camadas.size > 8) camadas.delete(camadas.keys().next().value);
  return tela;
}
function getLeg(dyn) {
  const c = dyn.corrida;
  if (!c) return null;
  const chave = `${dyn.seed}:${c.volta}:${c.partidas.join(',')}:${(c.recebidas || []).join(',')}`;
  if (!legCache.has(chave)) {
    legCache.set(chave, simulateLeg(dyn.seed, c.volta, dyn.players.length,
      c.partidas, c.recebidas || [], dyn.config));
    if (legCache.size > 6) legCache.delete(legCache.keys().next().value);
  }
  return legCache.get(chave);
}

// Quanto da volta já passou. Na janela de banana todo mundo fica parado.
let ultimaVolta = { chave: '', valor: 0 };
function legProgress(dyn, offset) {
  const c = dyn.corrida;
  if (!c || c.fase !== 'correndo') return 1;
  const span = Math.max(1, c.fim - c.inicio);
  const bruto = Math.min(1, Math.max(0, (Date.now() + (offset || 0) - c.inicio) / span));
  const chave = `${dyn.seed}:${c.volta}`;
  if (ultimaVolta.chave !== chave) ultimaVolta = { chave, valor: 0 };
  // Trava de segurança: a corrida nunca anda para trás. Se mesmo com o relógio
  // suavizado a medição recuar, o quadro repete o anterior em vez de puxar os
  // cavalos de volta, que é o que dá a impressão de travada.
  ultimaVolta.valor = Math.max(ultimaVolta.valor, bruto);
  return ultimaVolta.valor;
}

function trackValue(linha, progresso) {
  const alvo = progresso * (linha.length - 1);
  const i = Math.floor(alvo);
  const j = Math.min(linha.length - 1, i + 1);
  return linha[i] + (linha[j] - linha[i]) * (alvo - i);
}

function roundRect(ctx, x, y, w, h, r) {
  const raio = Math.min(r, h / 2, Math.max(0, w / 2));
  ctx.beginPath();
  ctx.moveTo(x + raio, y);
  ctx.arcTo(x + w, y, x + w, y + h, raio);
  ctx.arcTo(x + w, y + h, x, y + h, raio);
  ctx.arcTo(x, y + h, x, y, raio);
  ctx.arcTo(x, y, x + w, y, raio);
  ctx.closePath();
  ctx.fill();
}

function drawRace(ctx, dyn, sim, progresso, tempo = 0) {
  const count = dyn.players.length;
  const altura = Math.max(22, Math.min(34, 560 / count));
  const largura = 1000;
  const ceu = 54;                       // arquibancada, ou o alto do espaço
  const mapaH = 24;                     // fita com a pista inteira, no rodapé
  const pistaH = count * altura;
  const total = ceu + pistaH + 14 + mapaH;
  if (ctx.canvas.width !== largura || ctx.canvas.height !== total) {
    ctx.canvas.width = largura;
    ctx.canvas.height = total;
  }
  const pistaX = 150;
  const pistaW = largura - pistaX - 48;
  const baseY = ceu + pistaH;
  const espaco = dyn.corrida?.cenario === 'espaco';

  // A tela mostra só um pedaço da pista e corre atrás do pelotão. É isso que
  // deixa os cavalos grandes: antes a corrida inteira era espremida na largura
  // da tela, então quanto mais longe eles iam, menor ficava tudo.
  const zoom = Math.max(1, dyn.corrida?.zoom ?? 2.8);
  const mundoW = pistaW * zoom;
  const posicao = i => trackValue(sim.pista[i], progresso) / META;
  const todos = dyn.players.map((_, i) => posicao(i));
  const lider = todos.length ? Math.max(...todos) : 0;
  // Sobra um pedaço de pista depois do poste de chegada, senão quem cruza
  // fica cortado pela metade na borda da tela.
  const sobra = 64;
  const cam = Math.max(0, Math.min(mundoW - pistaW + sobra, lider * mundoW - pistaW * 0.58));
  const telaX = p => pistaX + p * mundoW - cam;

  // Profundidade: a raia de cima é a mais longe, a de baixo é a mais perto.
  // Quem está perto é maior e mais claro. É o que dá o volume sem precisar
  // de 3D de verdade, que no canvas sairia caro e pesaria no celular.
  const prof = i => (count > 1 ? i / (count - 1) : 0.6);
  const tom = (a, b, t) => `rgb(${Math.round(a[0] + (b[0] - a[0]) * t)},${Math.round(a[1] + (b[1] - a[1]) * t)},${Math.round(a[2] + (b[2] - a[2]) * t)})`;
  const LONGE = espaco ? [11, 9, 28] : [22, 33, 25];
  const PERTO = espaco ? [23, 19, 50] : [40, 64, 44];

  ctx.clearRect(0, 0, largura, total);
  ctx.fillStyle = espaco ? '#070512' : '#140d21';
  ctx.fillRect(0, 0, largura, total);
  ctx.textBaseline = 'middle';

  if (espaco) {
    // Estrelas em duas camadas desenhadas uma vez e repetidas lado a lado. A
    // parallax vem de deslocar cada camada por uma fração da câmera, e é ela
    // que dá a impressão de que o fundo está longe.
    for (const [n, qtd, taxa, brilho] of [[0, 70, 0.12, 0.45], [1, 46, 0.34, 0.85]]) {
      const faixa = camadaFixa(`estrelas:${dyn.seed}:${n}`, largura, total, (c2, w, h) => {
        const r = rngLocal((dyn.seed || 1) + n * 7717);
        for (let e = 0; e < qtd; e++) {
          c2.fillStyle = `rgba(255,255,255,${(0.18 + r() * 0.6) * brilho})`;
          c2.beginPath();
          c2.arc(r() * w, r() * h, 0.5 + r() * 1.5, 0, Math.PI * 2);
          c2.fill();
        }
      });
      const desvio = ((-cam * taxa) % largura + largura) % largura;
      ctx.drawImage(faixa, desvio - largura, 0);
      ctx.drawImage(faixa, desvio, 0);
    }
  } else {
    // Arquibancada: um bloco escuro com gente miúda, e o alambrado na frente.
    ctx.drawImage(camadaFixa(`arquibancada:${dyn.seed}`, pistaW + 6, ceu, (c2, w, h) => {
      const r = rngLocal(dyn.seed || 1);
      c2.fillStyle = '#231634';
      c2.fillRect(0, 6, w, h - 16);
      for (let g = 0; g < 420; g++) {
        c2.fillStyle = `rgba(${150 + r() * 90 | 0},${120 + r() * 90 | 0},${170 + r() * 80 | 0},${0.25 + r() * 0.4})`;
        c2.fillRect(r() * w, 10 + r() * (h - 24), 2.6, 2.6);
      }
      c2.fillStyle = '#0f0a19';
      c2.fillRect(0, h - 11, w, 5);
    }), pistaX, 0);
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(pistaX, ceu, pistaW + 6, pistaH);
  ctx.clip();

  // Grama com as faixas do cortador. Elas andam com a câmera, e é o que dá a
  // sensação de velocidade: sem nada passando, a pista parece parada.
  for (let i = 0; i < count; i++) {
    const t = prof(i);
    ctx.fillStyle = tom(LONGE, PERTO, t);
    ctx.fillRect(pistaX, ceu + i * altura, pistaW + 6, altura);
  }
  if (!espaco) {
    const faixa = 150;
    const inicio = Math.floor(cam / faixa) * faixa;
    for (let w = inicio; w < cam + pistaW + faixa; w += faixa) {
      if ((Math.round(w / faixa)) % 2) continue;
      ctx.fillStyle = 'rgba(255,255,255,.035)';
      ctx.fillRect(pistaX + w - cam, ceu, faixa, pistaH);
    }
  }
  // Separação das raias, bem fraca: pista de verdade não tem raia pintada,
  // mas sem nenhuma linha ninguém acha o próprio cavalo.
  for (let i = 1; i < count; i++) {
    ctx.fillStyle = 'rgba(0,0,0,.22)';
    ctx.fillRect(pistaX, ceu + i * altura, pistaW + 6, 1);
  }

  // Alambrado de dentro e de fora, com os postes passando.
  if (!espaco) {
    for (const [y, alfa] of [[ceu + 1, 0.5], [baseY - 2, 0.75]]) {
      ctx.fillStyle = `rgba(236,230,245,${alfa})`;
      ctx.fillRect(pistaX, y, pistaW + 6, 2);
    }
    const passo = 110;
    for (let w = Math.floor(cam / passo) * passo; w < cam + pistaW + passo; w += passo) {
      const x = pistaX + w - cam;
      ctx.fillStyle = 'rgba(236,230,245,.5)';
      ctx.fillRect(x, baseY - 9, 2, 8);
      ctx.fillStyle = 'rgba(236,230,245,.28)';
      ctx.fillRect(x, ceu + 1, 1.5, 5);
    }
  }

  // Marcos de distância, para dar noção de onde a corrida está.
  for (const [p, texto] of [[0, 'LARGADA'], [0.25, '¼'], [0.5, 'METADE'], [0.75, '¾']]) {
    const x = telaX(p);
    if (x < pistaX - 60 || x > pistaX + pistaW + 20) continue;
    ctx.fillStyle = 'rgba(255,255,255,.14)';
    ctx.fillRect(x, ceu, 2, pistaH);
    ctx.textAlign = 'left';
    ctx.font = '700 10px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,.3)';
    ctx.fillText(texto, x + 5, ceu + 10);
  }

  // Chegada.
  const xFim = telaX(1);
  if (xFim < pistaX + pistaW + 40) {
    for (let f = 0; f * 11 < pistaH; f++) {
      ctx.fillStyle = f % 2 ? '#f3eaff' : '#1b1228';
      ctx.fillRect(xFim - 13, ceu + f * 11, 13, 11);
    }
    // Depois do poste a pista escurece: fica claro onde a corrida acabou.
    ctx.fillStyle = 'rgba(0,0,0,.3)';
    ctx.fillRect(xFim, ceu, pistaW, pistaH);
  }

  // Mesma regra do pódio: na última volta quem cruzou antes vem na frente,
  // senão todo mundo empata em META e a tela contradiz o resultado oficial.
  const chegada = sim.chegada || [];
  const classificacao = dyn.players
    .map((p, i) => ({ i, pos: todos[i], ch: chegada[i] >= 0 ? chegada[i] : Infinity }))
    .sort((a, b) => a.ch - b.ch || b.pos - a.pos);
  const lugar = new Map(classificacao.map((e, k) => [e.i, k + 1]));
  const atras = [];

  // De cima para baixo: quem está mais perto é desenhado por último e passa
  // na frente de quem está atrás, como num pelotão de verdade.
  for (let i = 0; i < count; i++) {
    const t = prof(i);
    const escala = 0.82 + t * 0.36;
    const centro = ceu + i * altura + altura / 2;
    const cor = dyn.players[i].cor || CORES[i % CORES.length];
    // Quem cruzou segue um pouco além do poste, e quem venceu vai mais longe.
    // Sem isso todo mundo para empilhado na mesma linha, o que fica estranho.
    const passou = todos[i] >= 0.999;
    const x = telaX(todos[i]) + (passou ? 10 + (count - (lugar.get(i) || count)) * 2.4 : 0);
    if (x < pistaX - 10) { atras.push(i); continue; }

    // Poeira levantada, só enquanto corre.
    if (progresso < 1 && !espaco) {
      for (let d = 0; d < 3; d++) {
        const fase = (tempo / 70 + i * 2.1 + d * 1.7) % 6;
        ctx.fillStyle = `rgba(214,198,178,${Math.max(0, 0.22 - fase * 0.04)})`;
        ctx.beginPath();
        ctx.arc(x - 16 - fase * 7, centro + altura * 0.3, 2 + fase * 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Sombra no chão: sem ela o bicho parece colado num papel de parede.
    ctx.fillStyle = 'rgba(0,0,0,.33)';
    ctx.beginPath();
    ctx.ellipse(x, centro + altura * 0.36, altura * 0.46 * escala, altura * 0.13, 0, 0, Math.PI * 2);
    ctx.fill();

    drawFigura(ctx, SPRITES[dyn.game] || 'cavalo', cor,
      x, centro - altura * 0.08, altura * 1.95 * escala, tempo + i * 90, progresso >= 1,
      altura * 1.5 * escala);

    if (dyn.me?.lugar === i && dyn.minhaBanana?.restantes === 0) {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#9d8bb5';
      ctx.font = `600 ${Math.min(11, altura * 0.33)}px system-ui, sans-serif`;
      ctx.fillText(`acabou ${dyn.corrida?.arma?.artigo || 'a'} ${dyn.corrida?.arma?.nome || 'banana'}`,
        x, centro - altura * 0.62);
    }
  }

  // Quem ficou para trás da câmera vira uma setinha na borda, com o número.
  for (const i of atras) {
    const centro = ceu + i * altura + altura / 2;
    const cor = dyn.players[i].cor || CORES[i % CORES.length];
    ctx.fillStyle = cor;
    ctx.beginPath();
    ctx.moveTo(pistaX + 3, centro);
    ctx.lineTo(pistaX + 12, centro - 6);
    ctx.lineTo(pistaX + 12, centro + 6);
    ctx.closePath();
    ctx.fill();
    ctx.textAlign = 'left';
    ctx.font = '800 10px system-ui, sans-serif';
    ctx.fillStyle = cor;
    ctx.fillText(String(dyn.players[i].numero ?? i + 1), pistaX + 15, centro);
  }
  ctx.restore();

  // Nome, número e colocação ficam fora da pista, parados, para dar de ler
  // mesmo com a câmera andando.
  for (let i = 0; i < count; i++) {
    const centro = ceu + i * altura + altura / 2;
    ctx.textAlign = 'right';
    ctx.fillStyle = '#cbbade';
    ctx.font = `700 ${Math.min(14, altura - 10)}px system-ui, sans-serif`;
    const nome = dyn.players[i].name;
    ctx.fillText(nome.length > 15 ? nome.slice(0, 14) + '…' : nome, pistaX - 28, centro);
    ctx.fillStyle = dyn.players[i].cor || CORES[i % CORES.length];
    roundRect(ctx, pistaX - 24, centro - 8, 18, 16, 5);
    ctx.fillStyle = '#180d26';
    ctx.textAlign = 'center';
    ctx.font = '800 11px system-ui, sans-serif';
    ctx.fillText(String(dyn.players[i].numero ?? i + 1), pistaX - 15, centro);
    ctx.textAlign = 'left';
    ctx.fillStyle = lugar.get(i) <= dyn.config.podium ? '#ffd58b' : '#6f5c8a';
    ctx.font = '800 12px system-ui, sans-serif';
    ctx.fillText(String(lugar.get(i)) + 'º', pistaX + pistaW + 20, centro);
  }

  // A chegada não fica mais parada no canto: ou a bandeira está em cima da
  // linha de verdade, ou o canto diz quanto falta para ela aparecer.
  if (xFim < pistaX + pistaW + 40) {
    ctx.textAlign = 'right';
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.fillStyle = '#f3eaff';
    ctx.fillText('CHEGADA', Math.min(xFim - 20, pistaX + pistaW - 24), 20);
    drawArt(ctx, 'bandeira', '#f3eaff', Math.min(xFim - 4, pistaX + pistaW - 8), 20, 26);
  } else {
    ctx.textAlign = 'right';
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.fillStyle = '#b9abc9';
    ctx.fillText(`faltam ${Math.max(1, Math.round((1 - lider) * 100))}% da pista`, pistaX + pistaW - 8, 20);
  }

  // Fita do rodapé: a pista inteira de uma vez, com todo mundo marcado e um
  // retângulo mostrando que pedaço a câmera está olhando.
  const mapaY = baseY + 14;
  ctx.fillStyle = '#ffffff10';
  roundRect(ctx, pistaX, mapaY, pistaW + 6, mapaH, 8);
  ctx.fillStyle = '#ffffff18';
  roundRect(ctx, pistaX + (cam / mundoW) * (pistaW + 6), mapaY, Math.max(10, (pistaW / mundoW) * (pistaW + 6)), mapaH, 8);
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = dyn.players[i].cor || CORES[i % CORES.length];
    ctx.beginPath();
    ctx.arc(pistaX + 4 + todos[i] * (pistaW - 2), mapaY + mapaH / 2, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.textAlign = 'right';
  ctx.font = '700 10px system-ui, sans-serif';
  ctx.fillStyle = '#6f5c8a';
  ctx.fillText('pista inteira', pistaX - 10, mapaY + mapaH / 2);

  // Foto da chegada: quando os dois da frente cruzam quase juntos, o resultado
  // fica preso aqui alguns segundos. A foto é composta, não é um recorte da
  // pista: recortar pegava meia tela quando os dois estavam em raias distantes,
  // e assim a distância entre os focinhos é a diferença de tempo de verdade.
  if (dyn.corrida?.fase === 'foto' && classificacao.length > 1) {
    // Só entra na foto quem chegou junto. O terceiro pode ter cruzado muito
    // depois, e aí ele só ocuparia uma linha vazia fora do quadro.
    const lider = classificacao.find(e => chegada[e.i] >= 0);
    const perto = (dyn.config?.fotoMargem ?? 0.9) * 2.5;
    const cruzaram = classificacao.filter(e => chegada[e.i] >= 0);
    // Os dois da frente entram sempre: foi a diferença entre eles que mandou
    // tirar a foto. O terceiro só entra se tiver chegado junto também.
    const nafoto = cruzaram.slice(0, 2).concat(
      cruzaram.slice(2, 3).filter(e => chegada[e.i] - chegada[cruzaram[0].i] <= perto));
    if (nafoto.length > 1) {
      ctx.fillStyle = 'rgba(8,5,16,.86)';
      ctx.fillRect(0, 0, largura, total);

      const linhaDe = 92;                    // pixels por passo de diferença
      const caixaW = Math.min(560, largura - 200);
      const linhaH = 58;
      const caixaH = nafoto.length * linhaH + 24;
      const bx = Math.round(largura / 2 - caixaW / 2);
      const by = Math.round((ceu + pistaH) / 2 - caixaH / 2);
      const xLinha = bx + caixaW - 86;
      const t0 = chegada[nafoto[0].i];

      ctx.fillStyle = '#0c0a12';
      roundRect(ctx, bx, by, caixaW, caixaH, 10);
      ctx.save();
      ctx.beginPath();
      ctx.rect(bx, by, caixaW, caixaH);
      ctx.clip();
      // Linha de chegada da foto.
      for (let f = 0; f * 10 < caixaH; f++) {
        ctx.fillStyle = f % 2 ? '#f3eaff' : '#15101f';
        ctx.fillRect(xLinha, by + f * 10, 9, 10);
      }
      nafoto.forEach((e, k) => {
        const cy = by + 12 + k * linhaH + linhaH / 2;
        const atraso = (chegada[e.i] - t0) * linhaDe;
        ctx.fillStyle = k % 2 ? '#ffffff06' : '#ffffff0d';
        ctx.fillRect(bx, by + 12 + k * linhaH, caixaW, linhaH - 2);
        ctx.save();
        ctx.filter = 'grayscale(1) contrast(1.3) brightness(1.15)';
        // Trava à esquerda: numa diferença absurda o cavalo passaria por cima
        // do nome. Com a margem de verdade eles ficam todos colados na linha.
        drawFigura(ctx, SPRITES[dyn.game] || 'cavalo', '#b9b2c4',
          Math.max(bx + 178, xLinha - 26 - atraso), cy, linhaH * 1.9, 0, true, linhaH * 1.05);
        ctx.restore();
        // O número vai em cor: na foto cinza ninguém reconhece o cavalo.
        ctx.fillStyle = dyn.players[e.i].cor || CORES[e.i % CORES.length];
        roundRect(ctx, bx + 10, cy - 11, 24, 22, 7);
        ctx.fillStyle = '#180d26';
        ctx.textAlign = 'center';
        ctx.font = '800 13px system-ui, sans-serif';
        ctx.fillText(String(dyn.players[e.i].numero ?? e.i + 1), bx + 22, cy);
        ctx.textAlign = 'left';
        ctx.fillStyle = '#cbbade';
        ctx.font = '700 13px system-ui, sans-serif';
        const nome = dyn.players[e.i].name;
        ctx.fillText(nome.length > 16 ? nome.slice(0, 15) + '…' : nome, bx + 42, cy);
      });
      ctx.restore();
      // Riscos: a foto da linha é lida numa tira, não numa câmera comum.
      ctx.fillStyle = 'rgba(0,0,0,.16)';
      for (let l = 0; l < caixaH; l += 3) ctx.fillRect(bx, by + l, caixaW, 1);
      ctx.strokeStyle = '#f3eaff';
      ctx.lineWidth = 2;
      ctx.strokeRect(bx - 1, by - 1, caixaW + 2, caixaH + 2);

      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffd58b';
      ctx.font = '800 22px system-ui, sans-serif';
      ctx.fillText('FOTO NA LINHA', largura / 2, by - 26);
      ctx.fillStyle = '#cbbade';
      ctx.font = '600 13px system-ui, sans-serif';
      ctx.fillText('chegada apertada demais para o olho', largura / 2, by - 7);

      const dura = Math.max(1, (dyn.corrida.fim || 0) - (dyn.corrida.inicio || 0));
      const andado = Math.max(0, Math.min(1, tempo / dura));
      ctx.fillStyle = '#ffffff22';
      roundRect(ctx, bx, by + caixaH + 16, caixaW, 6, 3);
      ctx.fillStyle = '#ffd58b';
      roundRect(ctx, bx, by + caixaH + 16, Math.max(4, caixaW * andado), 6, 3);
      ctx.fillStyle = '#9d8bb5';
      ctx.font = '700 12px system-ui, sans-serif';
      ctx.fillText(`resultado em ${Math.max(0, Math.ceil((dura - tempo) / 1000))}s`,
        largura / 2, by + caixaH + 38);
    }
  }
}

function drawClimb(ctx, dyn, sim, progresso, tempo = 0) {
  const count = dyn.players.length;
  const largura = 1000;
  const altura = 520;
  if (ctx.canvas.width !== largura || ctx.canvas.height !== altura) {
    ctx.canvas.width = largura;
    ctx.canvas.height = altura;
  }
  const lava = dyn.corrida?.cenario === 'lava';
  const faixaX = 58;                       // fita da parede inteira, à esquerda
  const pistaX = faixaX + 26;
  const pistaW = largura - pistaX - 16;
  const colunaW = pistaW / count;
  const topoTela = 46;
  const baseTela = altura - 26;
  const janela = baseTela - topoTela;

  // A parede é mais alta que a tela e a câmera sobe junto com quem está na
  // frente. Era isso que faltava aqui: antes a subida inteira cabia na tela, e
  // os macacos ficavam do tamanho de uma moeda.
  const zoom = Math.max(1, dyn.corrida?.zoom ?? 2.4);
  const mundoH = janela * zoom;
  const alturaDe = i => trackValue(sim.pista[i], progresso) / META;
  const todos = dyn.players.map((_, i) => alturaDe(i));
  const lider = todos.length ? Math.max(...todos) : 0;

  // Nível da lava em unidades do mundo: ela cola embaixo do último vivo e
  // nunca engole quem ainda está na disputa. Precisa sair antes da câmera,
  // porque é ele que decide o enquadramento.
  let lavaMundo = -1;
  if (lava) {
    const vivos = dyn.corrida.vivos || dyn.players.map((_, i) => i);
    const alturas = vivos.map(i => todos[i] * mundoH);
    const ultimo = alturas.length ? Math.min(...alturas) : 0;
    const voltas = Math.max(1, dyn.corrida.voltas);
    const andado = (dyn.corrida.volta - 1 + (dyn.corrida.fase === 'correndo' ? progresso : 1)) / voltas;
    lavaMundo = Math.min(ultimo - 20, Math.max(andado * mundoH * 0.5, ultimo - 110));
  }

  // Na escalada a câmera segue quem está na frente. Na lava não dá: a graça
  // está embaixo, e seguindo o líder a lava fica fora da tela a corrida
  // inteira. Então o quadro tenta pegar a lava e o líder juntos, e quando não
  // cabem os dois, a lava ganha — quem está em perigo é quem importa ali.
  let cam;
  if (lava) {
    const baixo = Math.max(0, lavaMundo - janela * 0.1);
    const alto = lider * mundoH + 70;
    cam = alto - baixo <= janela ? (baixo + alto - janela) / 2 : baixo;
  } else {
    cam = lider * mundoH - janela * 0.6;
  }
  cam = Math.max(0, Math.min(mundoH - janela, cam));
  const telaY = p => baseTela - (p * mundoH - cam);

  ctx.clearRect(0, 0, largura, altura);
  ctx.fillStyle = lava ? '#150707' : '#0d1510';
  ctx.fillRect(0, 0, largura, altura);
  ctx.textBaseline = 'middle';

  // Parede ao fundo, desenhada uma vez e repetida conforme a câmera sobe.
  const parede = camadaFixa(`parede:${lava ? 'lava' : 'cipo'}:${dyn.seed}`, pistaW, 320, (c2, w, h) => {
    const r = rngLocal((dyn.seed || 1) + 33);
    c2.fillStyle = lava ? '#1d0b09' : '#101a13';
    c2.fillRect(0, 0, w, h);
    if (lava) {
      // Rocha: camadas horizontais e fendas, em vez de bolhas.
      for (let c = 0; c < 26; c++) {
        const cy = r() * h;
        c2.fillStyle = `rgba(${44 + r() * 34 | 0},${20 + r() * 14 | 0},${16 + r() * 10 | 0},.6)`;
        c2.fillRect(0, cy, w, 4 + r() * 16);
      }
      c2.lineWidth = 1;
      for (let f = 0; f < 110; f++) {
        let fx = r() * w;
        let fy = r() * h;
        c2.strokeStyle = `rgba(${12 + r() * 14 | 0},6,4,.75)`;
        c2.beginPath();
        c2.moveTo(fx, fy);
        for (let t = 0; t < 4; t++) {
          fx += (r() - 0.5) * 26;
          fy += r() * 16;
          c2.lineTo(fx, fy);
        }
        c2.stroke();
      }
    } else {
      // Folhagem: muitas folhas pequenas e inclinadas, em três tons de verde.
      for (let l = 0; l < 900; l++) {
        const lx = r() * w;
        const ly = r() * h;
        const comp = 4 + r() * 9;
        const tom = r();
        c2.save();
        c2.translate(lx, ly);
        c2.rotate((r() - 0.5) * 2.4);
        c2.fillStyle = tom < 0.45
          ? `rgba(${18 + r() * 14 | 0},${46 + r() * 20 | 0},${26 + r() * 12 | 0},.85)`
          : tom < 0.85
            ? `rgba(${26 + r() * 18 | 0},${70 + r() * 26 | 0},${38 + r() * 16 | 0},.8)`
            : `rgba(${44 + r() * 24 | 0},${104 + r() * 30 | 0},${56 + r() * 20 | 0},.75)`;
        c2.beginPath();
        c2.ellipse(0, 0, comp, comp * 0.42, 0, 0, Math.PI * 2);
        c2.fill();
        c2.restore();
      }
    }
  });
  ctx.save();
  ctx.beginPath();
  ctx.rect(pistaX, 0, pistaW, altura);
  ctx.clip();
  const desvio = ((cam * 0.45) % parede.height + parede.height) % parede.height;
  for (let y = -parede.height + desvio; y < altura + parede.height; y += parede.height) {
    ctx.drawImage(parede, pistaX, Math.round(y));
  }

  // Marcas de altura passando: sem elas não dá para sentir que subiu.
  for (const [p, texto] of [[0, 'BASE'], [0.25, '¼'], [0.5, 'METADE'], [0.75, '¾']]) {
    const y = telaY(p);
    if (y < -20 || y > altura + 20) continue;
    ctx.fillStyle = 'rgba(255,255,255,.1)';
    ctx.fillRect(pistaX, y, pistaW, 1);
    ctx.textAlign = 'left';
    ctx.font = '700 10px system-ui, sans-serif';
    // Pílula atrás do rótulo: em cima da folhagem o texto sumia.
    ctx.fillStyle = 'rgba(8,10,8,.6)';
    roundRect(ctx, pistaX + 3, y - 16, ctx.measureText(texto).width + 10, 15, 5);
    ctx.fillStyle = 'rgba(255,255,255,.55)';
    ctx.fillText(texto, pistaX + 8, y - 8);
  }

  // O topo só aparece quando a câmera chega perto dele.
  const yTopo = telaY(1);
  if (yTopo < altura + 30) {
    ctx.fillStyle = lava ? '#3b2016' : '#2a3f2d';
    ctx.fillRect(pistaX, yTopo - 16, pistaW, 16);
    ctx.fillStyle = lava ? '#ffb08a' : '#ffd58b';
    ctx.fillRect(pistaX, yTopo - 18, pistaW, 2);
    ctx.textAlign = 'center';
    ctx.font = '800 15px system-ui, sans-serif';
    ctx.fillStyle = lava ? '#ffb08a' : '#ffd58b';
    ctx.fillText(lava ? 'SALVAÇÃO' : 'TOPO', pistaX + pistaW / 2, yTopo - 32);
  }

  const yLava = lava ? baseTela - (lavaMundo - cam) : altura + 999;

  // Cipós e bichos.
  for (let i = 0; i < count; i++) {
    const x = pistaX + colunaW * (i + 0.5);
    const cor = dyn.players[i].cor || CORES[i % CORES.length];
    const fora = (dyn.corrida?.eliminados || []).includes(i);
    const y = telaY(todos[i]);
    ctx.globalAlpha = fora ? 0.42 : 1;
    // Cipó inteiro, do pé ao topo, com a parte já subida na cor da pessoa.
    ctx.strokeStyle = lava ? '#55301f' : '#6b4a26';
    ctx.lineWidth = Math.max(3, colunaW * 0.11);
    ctx.beginPath();
    ctx.moveTo(x, telaY(0));
    ctx.lineTo(x, yTopo);
    ctx.stroke();
    ctx.strokeStyle = cor + '55';
    ctx.beginPath();
    ctx.moveTo(x, telaY(0));
    ctx.lineTo(x, y);
    ctx.stroke();

    const yBicho = fora && lava ? Math.max(y, yLava + 12) : y;
    if (yBicho < -10) {
      // Subiu acima do quadro: vira uma setinha no alto, com o número.
      ctx.fillStyle = cor;
      ctx.beginPath();
      ctx.moveTo(x, topoTela - 16);
      ctx.lineTo(x - 6, topoTela - 7);
      ctx.lineTo(x + 6, topoTela - 7);
      ctx.closePath();
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.font = '800 10px system-ui, sans-serif';
      ctx.fillText(String(dyn.players[i].numero ?? i + 1), x, topoTela + 2);
    } else if (yBicho < altura + 40) {
      const tam = Math.max(26, Math.min(64, colunaW * 1.25));
      ctx.fillStyle = 'rgba(0,0,0,.3)';
      ctx.beginPath();
      ctx.ellipse(x, yBicho + tam * 0.32, tam * 0.3, tam * 0.08, 0, 0, Math.PI * 2);
      ctx.fill();
      drawFigura(ctx, SPRITES[dyn.game] || 'macaco', cor, x, yBicho, tam,
        tempo + i * 110, progresso >= 1, tam * 1.1);
      ctx.fillStyle = cor;
      roundRect(ctx, x - 11, yBicho + tam * 0.46, 22, 15, 5);
      ctx.fillStyle = '#180d26';
      ctx.textAlign = 'center';
      ctx.font = '800 10px system-ui, sans-serif';
      ctx.fillText(String(dyn.players[i].numero ?? i + 1), x, yBicho + tam * 0.46 + 8);
      if (dyn.me?.lugar === i && dyn.minhaBanana?.restantes === 0) {
        ctx.fillStyle = '#9d8bb5';
        ctx.font = '600 10px system-ui, sans-serif';
        ctx.fillText(`acabou ${dyn.corrida?.arma?.artigo || 'a'} ${dyn.corrida?.arma?.nome || 'banana'}`,
          x, yBicho - tam * 0.58);
      }
    }
    ctx.globalAlpha = 1;
  }

  // Folhas caindo na selva, brasas subindo na lava: o cenário fica vivo mesmo
  // quando ninguém se move, na janela entre as voltas.
  const particulas = rngLocal((dyn.seed || 1) + 991);
  for (let f = 0; f < 22; f++) {
    const fx = pistaX + particulas() * pistaW;
    const vel = 0.02 + particulas() * 0.05;
    const base = particulas() * altura;
    const fy = lava
      ? ((base - tempo * vel) % altura + altura) % altura
      : ((base + tempo * vel) % altura + altura) % altura;
    if (lava && fy > yLava) continue;
    ctx.fillStyle = lava ? `rgba(255,${120 + particulas() * 80 | 0},40,.5)` : 'rgba(126,196,122,.35)';
    ctx.beginPath();
    ctx.arc(fx, fy, lava ? 1.5 : 2.4, 0, Math.PI * 2);
    ctx.fill();
  }

  // A lava por cima de tudo, senão os cipós apareceriam dentro dela.
  if (lava && yLava < altura + 40) {
    const brilho = ctx.createLinearGradient(0, yLava - 26, 0, altura);
    brilho.addColorStop(0, '#ff8a2a');
    brilho.addColorStop(0.22, '#e03a0c');
    brilho.addColorStop(1, '#5e0f05');
    ctx.fillStyle = brilho;
    ctx.beginPath();
    ctx.moveTo(pistaX, yLava);
    for (let x = pistaX; x <= pistaX + pistaW; x += 20) {
      ctx.lineTo(x, yLava + Math.sin(x / 70 + tempo / 420) * 7);
    }
    ctx.lineTo(pistaX + pistaW, altura);
    ctx.lineTo(pistaX, altura);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Lava fora do quadro: a câmera segue quem está na frente, então às vezes
  // ela está abaixo da janela. Sem aviso, parece que a lava sumiu.
  if (lava && yLava > altura - 6) {
    ctx.fillStyle = 'rgba(224,58,12,.75)';
    ctx.fillRect(pistaX, altura - 5, pistaW, 5);
    ctx.textAlign = 'center';
    ctx.font = '700 11px system-ui, sans-serif';
    ctx.fillStyle = '#ffb08a';
    ctx.fillText('a lava vem logo abaixo', pistaX + pistaW / 2, altura - 15);
  }

  // Fita da parede inteira, à esquerda: quem saiu do quadro continua marcado.
  ctx.fillStyle = '#ffffff10';
  roundRect(ctx, faixaX - 9, topoTela, 18, janela, 9);
  if (lava && lavaMundo >= 0) {
    const yf = topoTela + janela * (1 - Math.max(0, lavaMundo) / mundoH);
    ctx.fillStyle = '#e03a0cbb';
    ctx.fillRect(faixaX - 9, yf, 18, topoTela + janela - yf);
  }
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = dyn.players[i].cor || CORES[i % CORES.length];
    ctx.beginPath();
    ctx.arc(faixaX, topoTela + janela * (1 - todos[i]), 3.2, 0, Math.PI * 2);
    ctx.fill();
  }
  // Janela da câmera sobre a fita.
  ctx.strokeStyle = '#ffffff44';
  ctx.lineWidth = 1;
  ctx.strokeRect(faixaX - 9, topoTela + janela * (1 - (cam + janela) / mundoH),
    18, janela * (janela / mundoH));
  ctx.textAlign = 'center';
  ctx.font = '700 9px system-ui, sans-serif';
  ctx.fillStyle = '#6f5c8a';
  ctx.fillText('parede', faixaX, topoTela - 14);
}

// Gerador local, só para as estrelas do fundo não piscarem a cada quadro.
function rngLocal(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------------ montagem

export function mountDynamics({ perform, toast, refreshPanel }) {
  let frame = 0;
  let destaqueFrame = 0;
  let offset = null;
  let escolha = GAME_IDS[0];
  let stageVersion;
  let legKey = '';
  let podiumVersion;

  function stopAnimation() {
    cancelAnimationFrame(frame);
    frame = 0;
  }

  function stopTudo() {
    stopAnimation();
    cancelAnimationFrame(destaqueFrame);
    destaqueFrame = 0;
  }

  // ---------------------------------------------------------- palco
  function renderStage(dyn, obs) {
    const palco = $('dyn-stage');
    const chave = JSON.stringify([dyn.game, dyn.phase, dyn.seed, dyn.players.length]);
    if (PISTAS.includes(dyn.game)) {
      const c = dyn.corrida;
      if (!c) {
        // O site é publicado pelo GitHub Pages e o Worker por deploy à parte.
        // Se o Worker ainda estiver na versão antiga, ele não manda as voltas,
        // e a pista ficaria em branco sem explicação nenhuma.
        stopAnimation();
        palco.dataset.jogo = '';
        palco.replaceChildren(create('p',
          'A corrida por voltas precisa do Worker atualizado. Rode o deploy do backend '
          + 'para a pista aparecer.', 'dyn-aviso'));
        palco.hidden = false;
        return;
      }
      let tela = palco.querySelector('canvas');
      if (!tela || palco.dataset.jogo !== dyn.game) {
        stopAnimation();
        tela = create('canvas');
        palco.replaceChildren(tela);
        palco.dataset.jogo = dyn.game;
        legKey = '';
      }
      const ctx = tela.getContext('2d');
      const sim = getLeg(dyn);
      const pinta = () => {
        const progresso = legProgress(dyn, offset);
        const tempo = Date.now() - (c.inicio - (offset || 0));
        if (dyn.corrida.rumo === 'horizontal') drawRace(ctx, dyn, sim, progresso, tempo);
        else drawClimb(ctx, dyn, sim, progresso, tempo);
        return progresso;
      };
      const chaveVolta = `${dyn.seed}:${c.volta}:${c.fase}`;
      if (chaveVolta !== legKey) {
        legKey = chaveVolta;
        stopAnimation();
      }
      if (c.fase === 'correndo') {
        // Volta rodando: anima quadro a quadro até chegar no fim da volta.
        if (!frame) {
          const laco = () => {
            if (pinta() < 1) frame = requestAnimationFrame(laco);
            else frame = 0;
          };
          laco();
        }
      } else {
        // Janela de banana: todo mundo parado, mas os selos de banana mudam.
        stopAnimation();
        pinta();
      }
      palco.hidden = false;
      return;
    }
    palco.hidden = true;
  }

  // ---------------------------------------------------------- sua vez
  function renderMe(dyn) {
    const caixa = $('dyn-me');
    if (dyn.phase !== 'running' || !dyn.me) {
      caixa.hidden = true;
      caixa.replaceChildren();
      return;
    }
    caixa.hidden = false;

    // Janela de banana: quem está na pista escolhe em quem jogar.
    const banana = dyn.minhaBanana;
    if (banana) {
      caixa.className = 'dyn-me';
      const restante = Math.max(0, banana.fim - (Date.now() + (offset || 0)));
      const chave = JSON.stringify([banana.restantes, banana.alvos.map(a => a.numero), banana.fim]);
      if (caixa.dataset.vez !== chave) {
        caixa.dataset.vez = chave;
        caixa.dataset.texto = '';
        const topo = create('div', undefined, 'dyn-me-top');
        const arma = banana.arma || { id: 'banana', nome: 'banana', plural: 'bananas', comando: '!banana' };
        const titulo = create('strong', banana.restantes === null
          ? `Jogue ${arma.nome}!`
          : banana.restantes === 0 ? `Suas ${arma.plural} acabaram`
          : `Jogue ${arma.nome} — restam ${banana.restantes}`);
        titulo.prepend(svgEl(arma.id, undefined, 22));
        topo.append(titulo, create('span', '', 'dyn-me-clock'));
        const barra = create('div', undefined, 'dyn-bar');
        barra.append(create('i'));
        const alvos = create('div', undefined, 'dyn-me-acoes dyn-alvos');
        for (const alvo of banana.alvos) {
          const botao = button(`${alvo.numero}. ${alvo.name}`, (evento) => {
            perform({ type: 'dyn:banana', alvo: alvo.numero }, evento.currentTarget);
          }, 'quiet');
          botao.style.borderColor = alvo.cor || '';
          if (banana.restantes === 0) botao.disabled = true;
          alvos.append(botao);
        }
        caixa.replaceChildren(topo, barra, alvos);
        caixa.append(create('p', `Pelo chat também vale: escreva ${arma.comando} e o número. A Twitch `
          + 'recusa mensagem repetida, então mude alguma palavra a cada vez, tipo '
          + `"${arma.comando} 7 toma".`, 'note muted'));
      }
      const relogio = caixa.querySelector('.dyn-me-clock');
      if (relogio) relogio.textContent = clock(restante);
      const barraCheia = caixa.querySelector('.dyn-bar i');
      if (barraCheia) {
        barraCheia.style.width =
          Math.max(0, Math.min(100, restante / (Math.max(1, dyn.config.janelaSegundos || 0) * 1000) * 100)) + '%';
      }
      return;
    }

    // Fora da janela, só o lembrete de qual número a pessoa é.
    caixa.className = 'dyn-waiting';
    const texto = PISTAS.includes(dyn.game) && dyn.corrida
      ? `Você é o número ${dyn.me.numero}. Volta ${dyn.corrida.volta} de ${dyn.corrida.voltas} — `
        + `a janela de ${dyn.corrida.arma?.nome || 'banana'} abre no fim da volta.`
      : `Você está no número ${dyn.me.numero}. Boa sorte!`;
    if (caixa.dataset.texto !== texto) {
      caixa.dataset.vez = '';
      caixa.dataset.texto = texto;
      caixa.replaceChildren(create('span', texto));
    }
  }

  // ---------------------------------------------------------- pódio
  function renderPodium(dyn) {
    const caixa = $('dyn-podium');
    const chave = JSON.stringify([dyn.phase, dyn.winners]);
    if (dyn.phase !== 'done' || !dyn.winners.length) {
      caixa.hidden = true;
      podiumVersion = undefined;
      return;
    }
    caixa.hidden = false;
    if (chave === podiumVersion) return;
    podiumVersion = chave;
    const itens = dyn.winners.map(vencedor => {
      const linha = create('article', undefined, `dyn-prize p${vencedor.rank}`);
      linha.append(create('span', vencedor.rank + 'º', 'pos'));
      const info = create('div');
      info.append(create('strong', vencedor.name));
      const detalhes = [];
      if (vencedor.premio) detalhes.push(vencedor.premio);
      info.append(create('span', detalhes.join(' · ') || 'Pódio da dinâmica'));
      linha.append(info);
      return linha;
    });
    const titulo = create('h3', `Pódio · ${dyn.nome}`);
    titulo.prepend(svgEl('trofeu', '#ffdc91', 22));
    caixa.replaceChildren(titulo, ...itens);
  }

  // ------------------------------------------- controle, dentro do Painel da live
  // Devolve os pedaços do controle. Quem monta a caixa é o painel, em app.js,
  // então o controle não existe mais na página pública de Dinâmicas.
  function buildAdmin(data) {
    if (!data?.viewer?.admin) return [];
    const dyn = data.dynamics;
    const aprovados = data.round?.roster?.length || 0;
    const partes = [];

    if (!dyn || ['cancelled', 'done'].includes(dyn.phase)) {
      const escolhas = create('div', undefined, 'dyn-pick');
      for (const id of GAME_IDS) {
        const alvo = button(GAMES[id].nome, () => {
          escolha = id;
          refreshPanel?.();
        }, 'quiet');
        alvo.setAttribute('aria-pressed', String(id === escolha));
        alvo.prepend(svgEl(iconeDe(id), '#e8dcff', 20));
        escolhas.append(alvo);
      }
      partes.push(escolhas, create('p', GAMES[escolha].resumo, 'note muted'));
      if (PISTAS.includes(escolha)) {
        const arma = escolha === 'corrida' ? 'lama' : 'banana';
        partes.push(create('p', `Entre as voltas abre uma janela em que quem está correndo joga ${arma} `
          + `nos outros, pelo botão no celular ou com "!${arma} 7" no chat. Zero por janela `
          + 'significa sem limite.', 'note muted'));
      }
      const form = create('form', undefined, 'controls');
      const campo = (rotulo, nome, atributos) => {
        const label = create('label', rotulo);
        const input = create('input');
        Object.assign(input, { name: nome, required: true, ...atributos });
        label.append(input);
        form.append(label);
      };
      campo('Quantas pessoas', 'lanes', { type: 'number', min: 2, max: 30, value: GAMES[escolha].defaultSeats });
      campo('Pódio', 'podium', { type: 'number', min: 1, max: 10, value: 3 });
      if (PISTAS.includes(escolha)) {
        campo('Voltas', 'voltas', { type: 'number', min: 1, max: 10, value: 3 });
        campo('Segundos por volta', 'voltaSegundos', { type: 'number', min: 3, max: 60, value: 8 });
        campo('Pausa entre voltas (s) — 0 corre direto', 'janelaSegundos',
          { type: 'number', min: 0, max: 120, value: 0 });
        campo(escolha === 'corrida' ? 'Lamas por janela' : 'Bananas por janela',
          'bananaMax', { type: 'number', min: 0, max: 50, value: 3 });
      }
      const visLabel = create('label', 'Quem vê');
      const visSelect = create('select');
      visSelect.name = 'visibility';
      for (const [valor, texto] of [['admin', 'Só eu e o OBS'], ['public', 'Todo mundo no site']]) {
        const opcao = create('option', texto);
        opcao.value = valor;
        visSelect.append(opcao);
      }
      visSelect.value = GAMES[escolha].publico ? 'public' : 'admin';
      visLabel.append(visSelect);
      form.append(visLabel);
      const premiosLabel = create('label', 'Prêmios do pódio (1º, 2º, 3º)', 'wide');
      const premiosInput = create('input');
      Object.assign(premiosInput, { name: 'premios', type: 'text', maxLength: 180, required: false,
        placeholder: 'Banca dobrada, 30 reais, 20 reais' });
      premiosLabel.append(premiosInput);
      form.append(premiosLabel);
      const criar = create('button', 'Criar dinâmica', 'button primary');
      criar.type = 'submit';
      form.append(criar);
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        const campos = Object.fromEntries(new FormData(form));
        perform({ type: 'dyn:criar', game: escolha, ...campos,
          premios: String(campos.premios || '').split(',').map(p => p.trim()).filter(Boolean) }, criar);
      });
      partes.push(form);
      if (dyn && dyn.phase === 'done') {
        partes.push(create('p', `Última dinâmica: ${dyn.nome} com ${dyn.players.length} pessoas.`, 'note muted'));
        partes.push(button('Limpar a sala', (event) => perform({ type: 'dyn:limpar' }, event.currentTarget), 'quiet'));
      }
      return partes;
    }

    partes.push(create('p', `${dyn.nome} · ${dyn.players.length} pessoas · ${dyn.visibility === 'public' ? 'visível para todo mundo' : 'só você e o OBS'}`, 'note muted'));

    // Link exclusivo da tela do OBS: inclui a chave que libera assistir sem sessão.
    if (dyn.admin?.chaveObs) {
      const link = new URL(location.pathname, location.origin);
      link.searchParams.set('obs', '1');
      if (new URLSearchParams(location.search).get('demo') === '1') link.searchParams.set('demo', '1');
      link.searchParams.set('chave', dyn.admin.chaveObs);
      link.hash = 'dinamicas';
      const linha = create('div', undefined, 'controls');
      const abrir = create('a', 'Abrir tela do OBS', 'button quiet');
      abrir.href = link.href;
      abrir.target = '_blank';
      abrir.rel = 'noopener';
      linha.append(abrir, button('Copiar link do OBS', async (event) => {
        try { await navigator.clipboard.writeText(link.href); toast('Link do OBS da dinâmica copiado.'); }
        catch { event.currentTarget.replaceWith(create('span', link.href, 'note muted')); }
      }, 'quiet'));
      partes.push(linha, create('p', 'Cole esse link numa fonte Navegador do OBS. Ele mostra a dinâmica sem precisar de login e não dá nenhum controle.', 'note muted'));
    }

    if (dyn.phase === 'lobby') {
      const acoes = create('div', undefined, 'controls');
      acoes.append(button(`Sortear da rodada (${aprovados} aprovados)`,
        (event) => perform({ type: 'dyn:sortear' }, event.currentTarget), 'primary'));
      acoes.append(button(dyn.visibility === 'public' ? 'Esconder do público' : 'Mostrar para todo mundo',
        (event) => perform({ type: 'dyn:visibilidade', visibility: dyn.visibility === 'public' ? 'admin' : 'public' }, event.currentTarget), 'quiet'));
      acoes.append(button('Cancelar', (event) => perform({ type: 'dyn:cancelar' }, event.currentTarget), 'quiet danger'));
      partes.push(acoes);
      const testeForm = create('form', undefined, 'controls');
      const area = create('textarea');
      Object.assign(area, { name: 'nomes', rows: 3, placeholder: 'Um nome por linha, para testar sem ninguém na rodada' });
      area.style.cssText = 'width:100%;color:var(--ink);background:#100a1a;border:1px solid #674d82;border-radius:8px;padding:.48rem';
      const addLabel = create('label', 'Nomes de teste', 'wide');
      addLabel.append(area);
      const addBtn = create('button', 'Adicionar nomes', 'button quiet');
      addBtn.type = 'submit';
      testeForm.append(addLabel, addBtn);
      testeForm.addEventListener('submit', (event) => {
        event.preventDefault();
        perform({ type: 'dyn:adicionar', nomes: area.value }, addBtn);
      });
      partes.push(testeForm);
      if (dyn.players.length) {
        const roster = create('div', undefined, 'dyn-roster');
        for (const player of dyn.players) {
          roster.append(button(`${player.numero}. ${player.name} ✕`,
            (event) => perform({ type: 'dyn:remover', id: player.id }, event.currentTarget)));
        }
        partes.push(create('p', 'Clique num nome para tirar da dinâmica:', 'note muted'), roster);
        partes.push(button('Começar agora', (event) => perform({ type: 'dyn:comecar' }, event.currentTarget), 'primary'));
      }
    } else if (dyn.phase === 'running') {
      const acoes = create('div', undefined, 'controls');
      acoes.append(button(PISTAS.includes(dyn.game) ? 'Pular esta volta' : 'Pular animação',
        (event) => perform({ type: 'dyn:forcar' }, event.currentTarget), 'quiet'));
      acoes.append(button('Encerrar já no pódio', (event) => perform({ type: 'dyn:encerrar' }, event.currentTarget), 'quiet'));
      acoes.append(button('Cancelar', (event) => perform({ type: 'dyn:cancelar' }, event.currentTarget), 'quiet danger'));
      partes.push(acoes);
    }
    return partes;
  }

  // ---------------------------------------------------------- vazio
  function renderEmpty(data, admin) {
    const caixa = $('dyn-empty');
    const chave = 'vazio:' + String(admin);
    if (caixa.dataset.chave === chave) return;
    caixa.dataset.chave = chave;
    const partes = [create('h3', 'NENHUMA DINÂMICA AGORA')];
    partes.push(create('p', admin
      ? 'Abra o Painel da live, categoria Dinâmicas, para montar a próxima.'
      : 'Quando a Hestia abrir uma mesa, ela aparece aqui.'));
    caixa.replaceChildren(...partes);
  }

  // ---------------------------------------------------------- entrada
  // Vitrine da sala na página inicial: as quatro pistas com o bicho de cada
  // uma andando. Usa os mesmos sprites da sala, então não custa arte nova, e
  // serve para quem cai na home saber que a sala existe.
  function renderDestaque(data, route) {
    const secao = $('sala-destaque');
    if (!secao) return;
    const aberta = $('dinamicas')?.dataset.sala === 'aberta';
    const admin = Boolean(data?.viewer?.admin);
    const mostrar = route === 'inicio' && (aberta || admin);
    secao.hidden = !mostrar;
    if (!mostrar) {
      cancelAnimationFrame(destaqueFrame);
      destaqueFrame = 0;
      return;
    }
    loadSprites();
    const caixa = $('sala-cards');
    const rodando = data?.dynamics?.phase === 'running' ? data.dynamics.game : '';
    const chave = PISTAS.join(',') + '|' + rodando;
    if (caixa.dataset.chave !== chave) {
      caixa.dataset.chave = chave;
      caixa.replaceChildren(...PISTAS.map(id => {
        const jogo = GAMES[id];
        const cartao = create('div', '', 'sala-card');
        cartao.dataset.jogo = id;
        const tela = create('canvas');
        tela.width = 260;
        tela.height = 144;
        cartao.append(tela, create('h3', jogo.nome), create('p', jogo.resumo),
          create('span', 'joga ' + armaDe(id).nome, 'sala-arma'));
        if (rodando === id) cartao.append(create('span', 'AO VIVO', 'sala-vivo'));
        return cartao;
      }));
    }
    if (destaqueFrame) return;
    const pinta = () => {
      const agora = Date.now();
      for (const cartao of caixa.children) {
        const tela = cartao.querySelector('canvas');
        const ctx = tela.getContext('2d');
        const id = cartao.dataset.jogo;
        const fundo = GAMES[id].cenario;
        ctx.clearRect(0, 0, tela.width, tela.height);
        ctx.fillStyle = fundo === 'espaco' ? '#0a0820' : fundo === 'lava' ? '#2a0f0a'
          : fundo === 'cipo' ? '#122018' : '#1b2a1d';
        ctx.fillRect(0, 0, tela.width, tela.height);
        if (fundo === 'lava') {
          const g = ctx.createLinearGradient(0, 104, 0, 144);
          g.addColorStop(0, '#ff8a2a');
          g.addColorStop(1, '#6e1206');
          ctx.fillStyle = g;
          ctx.fillRect(0, 108 + Math.sin(agora / 500) * 3, tela.width, 40);
        } else if (fundo === 'espaco') {
          const r = rngLocal(7);
          for (let e = 0; e < 26; e++) {
            ctx.fillStyle = `rgba(255,255,255,${0.2 + r() * 0.5})`;
            ctx.fillRect(r() * tela.width, r() * tela.height, 1.6, 1.6);
          }
        } else {
          ctx.fillStyle = 'rgba(255,255,255,.05)';
          for (let f = 0; f < tela.width; f += 34) ctx.fillRect(f, 0, 17, tela.height);
        }
        // Três bichos em tamanhos diferentes, para dar profundidade no cartão.
        [[0.26, 0.82, 52], [0.54, 0.96, 66], [0.8, 0.7, 44]].forEach(([fx, fy, tam], k) => {
          drawFigura(ctx, SPRITES[id] || 'cavalo', CORES[(k * 2 + 1) % CORES.length],
            tela.width * fx, tela.height * fy - 26, tam, agora + k * 160, false, tam * 0.9);
        });
      }
      destaqueFrame = requestAnimationFrame(pinta);
    };
    pinta();
  }

  function render(data, route, obs) {
    renderDestaque(data, route);
    const ativo = route === 'dinamicas';
    if (ativo) loadSprites();
    if (!ativo) {
      stopAnimation();
      return;
    }
    const dyn = data?.dynamics;
    const admin = Boolean(data?.viewer?.admin);
    // Interruptor da sala, em docs/index.html: data-sala="producao" ou "aberta".
    // Em produção o público vê o cartão EM PRODUÇÃO e a apresentadora continua
    // vendo a sala de verdade, para poder testar antes de liberar.
    const emProducao = $('dinamicas')?.dataset.sala !== 'aberta';
    const hold = $('dyn-hold');
    if (hold) hold.hidden = !(emProducao && !admin);
    if (emProducao && !admin) {
      stopAnimation();
      for (const id of ['dyn-head', 'dyn-empty', 'dyn-stage', 'dyn-me', 'dyn-podium', 'dyn-log']) {
        const el = $(id);
        if (el) el.hidden = true;
      }
      stageVersion = undefined;
      return;
    }
    if (dyn?.serverTime) offset = ajustaRelogio(offset, dyn.serverTime);
    const visivel = dyn && dyn.visivel !== false && ['lobby', 'running', 'done'].includes(dyn.phase);
    $('dyn-head').hidden = obs;
    $('dyn-empty').hidden = Boolean(visivel);
    if (!visivel) {
      stopAnimation();
      renderEmpty(data, admin);
      $('dyn-stage').hidden = true;
      $('dyn-me').hidden = true;
      $('dyn-podium').hidden = true;
      $('dyn-log').hidden = true;
      stageVersion = undefined;
      return;
    }
    $('dyn-sub').textContent = dyn.resumo;
    const selos = $('dyn-badges');
    const rotulos = [
      dyn.nome,
      dyn.phase === 'lobby' ? 'Montando a mesa' : dyn.phase === 'running' ? 'Ao vivo' : 'Encerrada',
      `${dyn.players.length} ${dyn.players.length === 1 ? 'pessoa' : 'pessoas'}`,
      `pódio de ${dyn.config.podium}`,
      ...(dyn.corrida?.fase === 'foto' ? ['foto na linha'] : []),
      ...(dyn.corrida ? [dyn.corrida.fase === 'janela'
        ? `janela de ${dyn.corrida.arma?.nome || 'banana'} · volta ${dyn.corrida.volta}`
        : `volta ${dyn.corrida.volta}/${dyn.corrida.voltas}`] : []),
    ];
    if (selos.dataset.chave !== rotulos.join('|')) {
      selos.dataset.chave = rotulos.join('|');
      selos.replaceChildren(...rotulos.map((texto, i) => {
        const selo = create('span', texto, 'dyn-badge' + (i === 1 && dyn.phase === 'running' ? ' live' : ''));
        if (i === 0) selo.prepend(svgEl(iconeDe(dyn.game), '#e8dcff', 15));
        return selo;
      }));
    }
    if (dyn.phase === 'lobby') {
      stopAnimation();
      $('dyn-stage').hidden = true;
      stageVersion = undefined;
    } else renderStage(dyn, obs);
    if (!obs) {
      renderMe(dyn);
      renderPodium(dyn);
      const log = $('dyn-log');
      const linhas = (dyn.log || []).map(l => l.text);
      log.hidden = !linhas.length;
      if (log.dataset.chave !== linhas.join('|')) {
        log.dataset.chave = linhas.join('|');
        log.replaceChildren(...linhas.map(texto => create('div', texto)));
      }
    } else {
      $('dyn-me').hidden = true;
      $('dyn-log').hidden = true;
      renderPodium(dyn);
    }
  }

  return {
    render,
    stop: stopTudo,
    // Chamado pelo Painel da live para montar a categoria Dinâmicas.
    adminParts: (data) => buildAdmin(data),
    // Chave de cache do painel: muda quando o controle precisa ser redesenhado.
    adminKey: (data) => JSON.stringify([escolha, data?.dynamics?.id, data?.dynamics?.phase,
      data?.dynamics?.players?.length, data?.dynamics?.roundNo, data?.dynamics?.visibility,
      data?.dynamics?.admin?.plano, data?.round?.roster?.length,
      data?.dynamics?.tables?.map(t => t.etapa)]),
  };
}
