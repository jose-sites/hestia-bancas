// Bolão de luta: a pessoa diz quem ganha cada luta do card, de graça, e quem
// acertar tudo leva o prêmio.
//
// Não há aposta aqui: ninguém põe dinheiro, ninguém perde nada e o palpite é
// aberto a qualquer um que esteja na live. É quadro de palpite, do tipo que
// se faz com bolão de Copa, e o prêmio é o mesmo tipo de prêmio que o site já
// sorteia.
//
// As estatísticas mostram COMO O CHAT PALPITOU, que não é a chance real de
// cada lutador ganhar. Multidão não é odds, e o painel diz isso com todas as
// letras para o número não ser lido como probabilidade.

export const MAX_LUTAS = 16;
export const MAX_PALPITES = 2000;
export const MAX_NOME = 40;

export function bolaoVazio() {
  return null;
}

const limpo = (t, n = MAX_NOME) => String(t || '').trim().slice(0, n);

export function criarBolao({ titulo, quando, premio }, agora = Date.now()) {
  return {
    id: 'b' + agora.toString(36),
    titulo: limpo(titulo, 80) || 'Bolão',
    quando: Number(quando) || 0,
    premio: limpo(premio, 60),
    aberto: true,
    criadoEm: agora,
    lutas: [],
    palpites: {},
  };
}

// --------------------------------------------------------------- as lutas

export function adicionarLuta(b, { a, c }) {
  if (!b) return { erro: 'Não há bolão aberto.' };
  if (b.lutas.length >= MAX_LUTAS) return { erro: `No máximo ${MAX_LUTAS} lutas.` };
  const nomeA = limpo(a);
  const nomeC = limpo(c);
  if (!nomeA || !nomeC) return { erro: 'Preciso dos dois nomes.' };
  const luta = { id: 'l' + (b.lutas.length + 1), n: b.lutas.length + 1, a: nomeA, c: nomeC, resultado: 0 };
  b.lutas.push(luta);
  return { luta };
}

export function removerLuta(b, lutaId) {
  if (!b) return { erro: 'Não há bolão aberto.' };
  const antes = b.lutas.length;
  b.lutas = b.lutas.filter(l => l.id !== lutaId);
  if (b.lutas.length === antes) return { erro: 'Essa luta não existe.' };
  // O palpite daquela luta sai junto, senão fica sobrando palpite órfão que
  // ninguém mais consegue conferir.
  for (const p of Object.values(b.palpites)) delete p.escolhas[lutaId];
  return { ok: true };
}

// Resultado: 1 para o primeiro nome, 2 para o segundo, 0 para ainda não saiu.
export function marcarResultado(b, lutaId, resultado) {
  if (!b) return { erro: 'Não há bolão aberto.' };
  const luta = b.lutas.find(l => l.id === lutaId);
  if (!luta) return { erro: 'Essa luta não existe.' };
  const r = Number(resultado);
  if (![0, 1, 2].includes(r)) return { erro: 'Resultado tem que ser 1, 2 ou 0 para limpar.' };
  luta.resultado = r;
  return { luta };
}

// ------------------------------------------------------------- o palpite

// Quem palpita é identificado pela sessão da Twitch, nunca pelo corpo do
// pedido: senão qualquer um palpitaria no lugar de outro.
export function palpitar(b, actor, escolhas, agora = Date.now()) {
  if (!b) return { erro: 'Não tem bolão rolando agora.' };
  if (!actor?.id) return { erro: 'Entre com a Twitch para palpitar.' };
  if (!b.aberto) return { erro: 'Os palpites já fecharam.' };
  if (!b.lutas.length) return { erro: 'O card ainda não tem luta nenhuma.' };

  const jaTinha = b.palpites[actor.id];
  if (!jaTinha && Object.keys(b.palpites).length >= MAX_PALPITES) {
    return { erro: 'O bolão está cheio.' };
  }

  // Só entra escolha de luta que existe e valor 1 ou 2. Resto é ignorado em
  // silêncio: palpite pela metade é melhor que palpite recusado.
  const limpas = {};
  for (const luta of b.lutas) {
    const v = Number(escolhas?.[luta.id]);
    if (v === 1 || v === 2) limpas[luta.id] = v;
  }
  if (!Object.keys(limpas).length) return { erro: 'Escolha pelo menos uma luta.' };

  b.palpites[actor.id] = {
    nome: limpo(actor.name || actor.login, 60),
    login: String(actor.login || '').toLowerCase(),
    escolhas: limpas,
    em: agora,
    trocou: jaTinha ? (jaTinha.trocou || 0) + 1 : 0,
  };
  return { palpite: b.palpites[actor.id], completo: Object.keys(limpas).length === b.lutas.length };
}

export const palpiteDe = (b, twitchId) => b?.palpites?.[String(twitchId)] || null;

export function fechar(b, fechado = true) {
  if (!b) return { erro: 'Não há bolão aberto.' };
  b.aberto = !fechado;
  return { ok: true };
}

// ------------------------------------------------------- as estatísticas

// Por luta: quantos escolheram cada lado. É contagem de palpite, não chance
// de ganhar — o nome do campo diz isso de propósito.
export function estatisticas(b) {
  if (!b) return null;
  const palpites = Object.values(b.palpites);
  const lutas = b.lutas.map(luta => {
    let a = 0, c = 0;
    for (const p of palpites) {
      if (p.escolhas[luta.id] === 1) a++;
      if (p.escolhas[luta.id] === 2) c++;
    }
    const total = a + c;
    return {
      id: luta.id, n: luta.n, a: luta.a, c: luta.c, resultado: luta.resultado,
      votosA: a, votosC: c, total,
      // Sem voto não existe fatia: zero é zero, não meio a meio.
      fatiaA: total ? Math.round((a / total) * 100) : 0,
      fatiaC: total ? Math.round((c / total) * 100) : 0,
    };
  });
  return {
    titulo: b.titulo, aberto: b.aberto, quando: b.quando, premio: b.premio,
    participantes: palpites.length,
    completos: palpites.filter(p => Object.keys(p.escolhas).length === b.lutas.length).length,
    lutas,
    decididas: b.lutas.filter(l => l.resultado).length,
    totalLutas: b.lutas.length,
  };
}

// Quem acertou o quê. Enquanto houver luta sem resultado, "perfeito" quer
// dizer "ainda não errou nenhuma", e é isso que o painel mostra.
export function placar(b) {
  if (!b) return [];
  const decididas = b.lutas.filter(l => l.resultado);
  return Object.entries(b.palpites).map(([id, p]) => {
    let acertos = 0, erros = 0, faltou = 0;
    for (const luta of decididas) {
      const escolha = p.escolhas[luta.id];
      if (!escolha) faltou++;
      else if (escolha === luta.resultado) acertos++;
      else erros++;
    }
    return {
      id, nome: p.nome, login: p.login, acertos, erros, faltou,
      // Quem deixou luta em branco não pode acertar tudo.
      vivo: erros === 0 && faltou === 0,
      completo: Object.keys(p.escolhas).length === b.lutas.length,
    };
  }).sort((x, y) => (y.acertos - x.acertos) || (x.erros - y.erros) || x.nome.localeCompare(y.nome));
}

// Só dá campeão quando toda luta tem resultado: antes disso ninguém acertou
// tudo ainda, por mais que esteja na frente.
export function campeoes(b) {
  if (!b || !b.lutas.length) return { fechado: false, lista: [] };
  const faltam = b.lutas.filter(l => !l.resultado).length;
  if (faltam) return { fechado: false, faltam, lista: [] };
  return { fechado: true, faltam: 0, lista: placar(b).filter(e => e.vivo && e.completo) };
}
