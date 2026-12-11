// Interface da sala de dinâmicas. Arquivo novo: não altera app.js nem engine.js.
// Recebe o estado já pronto do servidor e só desenha.
import { CORES, GAMES, GAME_IDS, META, PENALTI_MS, PISTAS, simulate, simulateLeg } from './dynamics.js?v=penaltis-1';
import { ICONES, drawArt, drawFigura, loadSprites, preloadArt, svgEl } from './dynamics-art.js?v=penaltis-1';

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

const simCache = new Map();
function getSim(dyn) {
  const chave = `${dyn.game}:${dyn.seed}:${dyn.players.length}:${dyn.config.podium}`;
  if (!simCache.has(chave)) {
    simCache.set(chave, simulate(dyn.game, dyn.seed, dyn.players.length, dyn.config));
    if (simCache.size > 8) simCache.delete(simCache.keys().next().value);
  }
  return simCache.get(chave);
}

// A volta atual, recalculada igual no navegador a partir do que o servidor manda.
const legCache = new Map();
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
function legProgress(dyn, offset) {
  const c = dyn.corrida;
  if (!c || c.fase !== 'correndo') return 1;
  const span = Math.max(1, c.fim - c.inicio);
  return Math.min(1, Math.max(0, (Date.now() + offset - c.inicio) / span));
}

// Quanto da simulação já passou, de 0 a 1, pelo relógio do servidor.
function simProgress(dyn, offset) {
  if (!dyn.startedAt || !dyn.revealAt || dyn.revealAt <= dyn.startedAt) return 1;
  const agora = Date.now() + offset;
  return Math.min(1, Math.max(0, (agora - dyn.startedAt) / (dyn.revealAt - dyn.startedAt)));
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
  const altura = Math.max(22, Math.min(34, 620 / count));
  const largura = 1000;
  const topo = 34;
  const total = topo + count * altura + 14;
  if (ctx.canvas.width !== largura || ctx.canvas.height !== total) {
    ctx.canvas.width = largura;
    ctx.canvas.height = total;
  }
  const pistaX = 150;
  const pistaW = largura - pistaX - 48;
  ctx.clearRect(0, 0, largura, total);
  ctx.fillStyle = '#130c20';
  ctx.fillRect(0, 0, largura, total);
  // Linha de chegada.
  ctx.fillStyle = '#ffffff12';
  for (let f = 0; f < 10; f++) {
    ctx.fillRect(pistaX + pistaW + 6, topo + f * (count * altura / 10), 10, count * altura / 20);
  }
  ctx.textBaseline = 'middle';
  drawArt(ctx, 'bandeira', '#f3eaff', pistaX + pistaW - 4, 18, 26);
  ctx.font = '700 13px system-ui, sans-serif';
  ctx.fillStyle = '#b9abc9';
  ctx.textAlign = 'right';
  ctx.fillText('CHEGADA', pistaX + pistaW - 20, 18);
  const classificacao = dyn.players
    .map((p, i) => ({ i, pos: trackValue(sim.pista[i], progresso) }))
    .sort((a, b) => b.pos - a.pos);
  const lugar = new Map(classificacao.map((e, k) => [e.i, k + 1]));
  for (let i = 0; i < count; i++) {
    const y = topo + i * altura;
    const centro = y + altura / 2;
    const avanco = trackValue(sim.pista[i], progresso) / META;
    ctx.fillStyle = i % 2 ? '#1a1128' : '#1e1430';
    ctx.fillRect(pistaX, y, pistaW + 6, altura - 2);
    // Nome e número.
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
    // Rastro e cavalo.
    const x = pistaX + 4 + avanco * (pistaW - 10);
    const trilhaY = centro + Math.min(11, altura * 0.33);
    ctx.fillStyle = (dyn.players[i].cor || CORES[i % CORES.length]) + '33';
    roundRect(ctx, pistaX + 4, trilhaY - 2, Math.max(0, x - pistaX - 4), 5, 3);
    drawFigura(ctx, 'cavalo', dyn.players[i].cor || CORES[i % CORES.length], x, centro - 1,
      altura * 1.75, tempo + i * 90, progresso >= 1);
    // Só na pista da própria pessoa, e só quando a munição acaba: um aviso
    // curto em cima do cavalo. Contador de quantas levou poluía demais a tela.
    if (dyn.me?.lugar === i && dyn.minhaBanana?.restantes === 0) {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#9d8bb5';
      ctx.font = `600 ${Math.min(11, altura * 0.33)}px system-ui, sans-serif`;
      ctx.fillText(`acabou ${dyn.corrida?.arma?.artigo || 'a'} ${dyn.corrida?.arma?.nome || 'banana'}`,
        x, centro - altura * 0.52);
    }
    // Colocação ao vivo.
    ctx.textAlign = 'left';
    ctx.fillStyle = lugar.get(i) <= dyn.config.podium ? '#ffd58b' : '#6f5c8a';
    ctx.font = '800 12px system-ui, sans-serif';
    ctx.fillText(String(lugar.get(i)) + 'º', pistaX + pistaW + 20, centro);
  }
}

function drawClimb(ctx, dyn, sim, progresso, tempo = 0) {
  const count = dyn.players.length;
  const largura = 1000;
  const altura = 440;
  if (ctx.canvas.width !== largura || ctx.canvas.height !== altura) {
    ctx.canvas.width = largura;
    ctx.canvas.height = altura;
  }
  const colunaW = largura / count;
  const base = altura - 34;
  const topo = 40;
  ctx.clearRect(0, 0, largura, altura);
  ctx.fillStyle = '#130c20';
  ctx.fillRect(0, 0, largura, altura);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd58b';
  ctx.font = '800 14px system-ui, sans-serif';
  ctx.fillText('TOPO', largura / 2, 18);
  drawArt(ctx, 'banana', '', largura / 2 - 44, 18, 26);
  drawArt(ctx, 'banana', '', largura / 2 + 44, 18, 26);
  ctx.strokeStyle = '#ffd58b44';
  ctx.beginPath();
  ctx.moveTo(0, topo);
  ctx.lineTo(largura, topo);
  ctx.stroke();
  for (let i = 0; i < count; i++) {
    const x = colunaW * (i + 0.5);
    const avanco = trackValue(sim.pista[i], progresso) / META;
    const y = base - avanco * (base - topo);
    // Cipó.
    ctx.strokeStyle = '#3a2a4e';
    ctx.lineWidth = Math.max(2, Math.min(6, colunaW * 0.08));
    ctx.beginPath();
    ctx.moveTo(x, base);
    ctx.lineTo(x, topo);
    ctx.stroke();
    ctx.strokeStyle = (dyn.players[i].cor || CORES[i % CORES.length]) + '66';
    ctx.beginPath();
    ctx.moveTo(x, base);
    ctx.lineTo(x, y);
    ctx.stroke();
    // Macaco.
    drawFigura(ctx, 'macaco', dyn.players[i].cor || CORES[i % CORES.length], x, y,
      Math.max(20, Math.min(52, colunaW * 1.1)), tempo + i * 110, progresso >= 1);
    if (dyn.me?.lugar === i && dyn.minhaBanana?.restantes === 0) {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#9d8bb5';
      ctx.font = `600 ${Math.min(11, colunaW * 0.3)}px system-ui, sans-serif`;
      ctx.fillText(`acabou ${dyn.corrida?.arma?.artigo || 'a'} ${dyn.corrida?.arma?.nome || 'banana'}`,
        x, y - 18);
    }
    // Número embaixo.
    ctx.fillStyle = '#cbbade';
    ctx.font = `800 ${Math.min(12, colunaW * 0.34)}px system-ui, sans-serif`;
    ctx.fillText(String(dyn.players[i].numero ?? i + 1), x, base + 16);
  }
}

// ------------------------------------------------------------------ montagem

export function mountDynamics({ perform, toast, refreshPanel }) {
  let frame = 0;
  let offset = 0;
  let escolha = GAME_IDS[0];
  let stageVersion;
  let legKey = '';
  let podiumVersion;

  function stopAnimation() {
    cancelAnimationFrame(frame);
    frame = 0;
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
        const tempo = Date.now() - (c.inicio - offset);
        if (dyn.game === 'corrida') drawRace(ctx, dyn, sim, progresso, tempo);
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
    if (dyn.game === 'futebol') {
      let tela = palco.querySelector('canvas');
      if (!tela || palco.dataset.jogo !== 'futebol') {
        stopAnimation();
        tela = create('canvas');
        palco.replaceChildren(tela);
        palco.dataset.jogo = 'futebol';
      }
      const ctx = tela.getContext('2d');
      const sim = getSim(dyn);
      if (!frame) {
        const laco = () => {
          const progresso = simProgress(dyn, offset);
          drawPenalty(ctx, dyn, sim, progresso);
          if (progresso < 1) frame = requestAnimationFrame(laco);
          else frame = 0;
        };
        laco();
      }
      palco.hidden = false;
      return;
    }
    stopAnimation();
    if (dyn.game === 'mina') {
      // Pênaltis e mina revelam por etapa, acompanhando o relógio.
      const progresso = simProgress(dyn, offset);
      const marca = Math.floor(progresso * 24);
      if (chave + marca === stageVersion) { palco.hidden = false; return; }
      stageVersion = chave + marca;
      palco.replaceChildren(minesView(dyn, progresso));
      palco.hidden = false;
      return;
    }
    palco.hidden = true;
  }

  // ------------------------------------------------- pênaltis e mina
  // O pênalti é desenhado, não listado: gol, goleiro, bola e o nome de quem
  // bate. Cada cobrança é uma cena de pouco mais de um segundo.
  function drawPenalty(ctx, dyn, sim, progresso) {
    const L = 1000;
    const A = 520;
    if (ctx.canvas.width !== L || ctx.canvas.height !== A) {
      ctx.canvas.width = L;
      ctx.canvas.height = A;
    }
    const intro = 2500;
    const duracao = Math.max(1, (dyn.revealAt || 0) - (dyn.startedAt || 0));
    const passado = progresso * duracao;

    // Lista corrida de todas as cobranças, na ordem em que acontecem.
    const cobrancas = [];
    sim.rodadas.forEach((rodada, r) => {
      for (const chute of rodada.chutes) cobrancas.push({ ...chute, rodada: r + 1, saiu: rodada.saiu });
    });
    const indice = Math.max(0, Math.min(cobrancas.length - 1,
      Math.floor((passado - intro) / PENALTI_MS)));
    const atual = cobrancas[indice];
    const t = Math.max(0, Math.min(1, ((passado - intro) % PENALTI_MS) / PENALTI_MS));
    const antesDeComecar = passado < intro;

    // ---- campo
    ctx.clearRect(0, 0, L, A);
    const grama = ctx.createLinearGradient(0, 0, 0, A);
    grama.addColorStop(0, '#15402c');
    grama.addColorStop(1, '#0d2a1d');
    ctx.fillStyle = grama;
    ctx.fillRect(0, 0, L, A);
    for (let faixa = 0; faixa < 6; faixa++) {
      if (faixa % 2) continue;
      ctx.fillStyle = '#ffffff06';
      ctx.fillRect(0, 120 + faixa * 75, L, 75);
    }

    // ---- gol com rede
    const gx = 150;
    const gl = 700;
    const gy = 56;
    const ga = 290;
    ctx.strokeStyle = '#ffffff22';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 26; i++) {
      ctx.beginPath();
      ctx.moveTo(gx + (gl / 26) * i, gy);
      ctx.lineTo(gx + (gl / 26) * i, gy + ga);
      ctx.stroke();
    }
    for (let i = 0; i <= 10; i++) {
      ctx.beginPath();
      ctx.moveTo(gx, gy + (ga / 10) * i);
      ctx.lineTo(gx + gl, gy + (ga / 10) * i);
      ctx.stroke();
    }
    ctx.strokeStyle = '#f3eaff';
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(gx, gy + ga);
    ctx.lineTo(gx, gy);
    ctx.lineTo(gx + gl, gy);
    ctx.lineTo(gx + gl, gy + ga);
    ctx.stroke();
    // marca do pênalti
    ctx.fillStyle = '#ffffff44';
    ctx.beginPath();
    ctx.ellipse(L / 2, 452, 7, 3, 0, 0, Math.PI * 2);
    ctx.fill();

    if (antesDeComecar) {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#eafff2';
      ctx.font = '800 34px system-ui, sans-serif';
      ctx.fillText('DISPUTA DE PÊNALTIS', L / 2, 400);
      ctx.fillStyle = '#9fd9b9';
      ctx.font = '600 17px system-ui, sans-serif';
      ctx.fillText('Quem perder para o goleiro está fora', L / 2, 434);
      return;
    }

    // ---- para onde foi a bola e para onde o goleiro pulou
    const alvoX = gx + gl * (atual.canto === 0 ? 0.16 : atual.canto === 1 ? 0.5 : 0.84);
    const alvoY = gy + ga * (atual.altura ? 0.28 : 0.72);
    const pulolX = gx + gl * (atual.pulo === 0 ? 0.18 : atual.pulo === 1 ? 0.5 : 0.82);
    const foraY = gy - 34;

    // ---- goleiro
    const voo = Math.max(0, Math.min(1, (t - 0.16) / 0.3));
    const gkX = gx + gl * 0.5 + (pulolX - (gx + gl * 0.5)) * voo;
    const gkY = gy + ga * 0.56 + Math.sin(voo * Math.PI) * -24;
    const inclina = ((pulolX - (gx + gl * 0.5)) / (gl / 2)) * voo * 0.5;
    ctx.save();
    ctx.translate(gkX, gkY);
    ctx.rotate(inclina);
    ctx.fillStyle = '#ffd166';
    roundRect(ctx, -20, -20, 40, 56, 14);
    ctx.fillStyle = '#f0b429';
    roundRect(ctx, -15, 30, 12, 34, 5);
    roundRect(ctx, 4, 30, 12, 34, 5);
    const bracoX = 34 + voo * 26;
    const bracoY = -30 - voo * 16;
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 12;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-16, -10);
    ctx.lineTo(-bracoX, bracoY);
    ctx.moveTo(16, -10);
    ctx.lineTo(bracoX, bracoY);
    ctx.stroke();
    // Luvas: é o que faz ler como goleiro e não como boneco de braço aberto.
    ctx.fillStyle = '#2f6fd0';
    ctx.beginPath();
    ctx.arc(-bracoX, bracoY, 9, 0, Math.PI * 2);
    ctx.arc(bracoX, bracoY, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f7e2c0';
    ctx.beginPath();
    ctx.arc(0, -33, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // ---- bola
    const vooBola = Math.max(0, Math.min(1, (t - 0.14) / 0.36));
    const destinoX = atual.fora ? alvoX + (atual.canto === 0 ? -70 : 70) : alvoX;
    const destinoY = atual.fora ? foraY : alvoY;
    const bx = L / 2 + (destinoX - L / 2) * vooBola;
    const by = 424 + (destinoY - 424) * vooBola;
    const tamanho = 40 - vooBola * 13;
    if (vooBola > 0) {
      ctx.globalAlpha = 0.18;
      drawArt(ctx, 'bola', '', L / 2 + (bx - L / 2) * 0.7, 424 + (by - 424) * 0.7, tamanho * 0.8);
      ctx.globalAlpha = 1;
    }
    drawArt(ctx, 'bola', '', bx, by, tamanho);

    // ---- quem bate e o que aconteceu
    const player = dyn.players[atual.i];
    ctx.textAlign = 'center';
    ctx.fillStyle = player?.cor || '#eafff2';
    ctx.font = '800 26px system-ui, sans-serif';
    ctx.fillText(`${player?.numero ?? ''}. ${player?.name ?? ''}`, L / 2, 478);
    ctx.fillStyle = '#8fc3a6';
    ctx.font = '700 15px system-ui, sans-serif';
    const restam = dyn.players.length - cobrancas.slice(0, indice).filter(c => c.saiu.includes(c.i)).length;
    ctx.fillText(`Rodada ${atual.rodada} · ${restam} na disputa`, L / 2, 504);

    if (t > 0.54) {
      const aparece = Math.min(1, (t - 0.54) / 0.14);
      ctx.save();
      ctx.globalAlpha = aparece;
      ctx.textAlign = 'center';
      ctx.font = `900 ${44 + aparece * 10}px system-ui, sans-serif`;
      ctx.fillStyle = atual.gol ? '#9affc8' : '#ff9dc4';
      ctx.fillText(atual.gol ? 'GOL!' : atual.defendeu ? 'DEFENDEU!' : 'PRA FORA!', L / 2, 392);
      ctx.restore();
    }
  }

  function minesView(dyn, progresso) {
    const sim = getSim(dyn);
    const caixa = create('div', undefined, 'dyn-bracket');
    const quantas = Math.max(1, Math.ceil(progresso * sim.rodadas.length));
    sim.rodadas.slice(0, quantas).forEach((rodada, r) => {
      const fase = create('div', undefined, 'dyn-fase');
      fase.append(create('h4', `RODADA ${r + 1} · ${rodada.escolhas.length} NA MINA`));
      const grade = create('div', undefined, 'dyn-mina');
      for (let casa = 0; casa < rodada.casas; casa++) {
        const bomba = rodada.bombas.includes(casa);
        const quem = rodada.escolhas.filter(e => e.casa === casa);
        const pedra = create('div', undefined, 'dyn-pedra ' + (quem.length ? (bomba ? 'bomba' : 'ouro') : ''));
        pedra.append(svgEl(quem.length ? (bomba ? 'bomba' : 'diamante') : 'pedra', undefined, 54));
        pedra.append(create('small', quem.map(e => dyn.players[e.i]?.numero).join(' ') || ''));
        grade.append(pedra);
      }
      fase.append(grade);
      if (rodada.perdeu.length) {
        fase.append(create('p', 'Saíram: ' + rodada.perdeu.map(i => dyn.players[i]?.name).join(', '), 'note muted'));
      }
      caixa.append(fase);
    });
    return caixa;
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
      const restante = Math.max(0, banana.fim - (Date.now() + offset));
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
          Math.max(0, Math.min(100, restante / ((dyn.config.janelaSegundos || 20) * 1000) * 100)) + '%';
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
        campo('Janela entre voltas (s)', 'janelaSegundos', { type: 'number', min: 5, max: 120, value: 20 });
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
  function render(data, route, obs) {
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
    if (dyn?.serverTime) offset = dyn.serverTime - Date.now();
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
    stop: stopAnimation,
    // Chamado pelo Painel da live para montar a categoria Dinâmicas.
    adminParts: (data) => buildAdmin(data),
    // Chave de cache do painel: muda quando o controle precisa ser redesenhado.
    adminKey: (data) => JSON.stringify([escolha, data?.dynamics?.id, data?.dynamics?.phase,
      data?.dynamics?.players?.length, data?.dynamics?.roundNo, data?.dynamics?.visibility,
      data?.dynamics?.admin?.plano, data?.round?.roster?.length,
      data?.dynamics?.tables?.map(t => t.etapa)]),
  };
}
