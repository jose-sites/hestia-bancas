// Camada de IA do bot, com rodízio de até cinco chaves.
//
// Por que rodízio: as contas gratuitas dessas APIs têm teto por minuto e por
// dia. Com uma chave só, a narração da corrida simplesmente para no meio da
// live. Com cinco, quando a primeira bate no teto a próxima assume sozinha e
// quem está assistindo não percebe nada.
//
// Duas regras valem para tudo aqui:
//
//   1. A chave nunca sai deste arquivo. Ela não vai para a visão do site, não
//      vai para o log e não aparece no painel: lá só vão os quatro últimos
//      caracteres e o estado. Quem tem a chave gasta a cota da pessoa.
//
//   2. Nada disto pode derrubar o site. Toda chamada é "se der, melhor": se
//      todas as chaves estiverem de castigo, a função devolve nulo e quem
//      chamou segue com o texto simples de sempre.

export const IA_VERSION = 1;

// Endereço no formato da OpenAI, que quase todo provedor segue hoje. Trocar
// de provedor é trocar estas duas linhas, ou os dois campos no painel.
//
// O padrão é a Groq, com Q — a empresa de inferência rápida, que tem plano
// gratuito. Não confundir com a Grok, com K, que é a da xAI. São empresas
// diferentes e endereços diferentes, e os nomes quase iguais já confundiram
// muita gente.
export const IA_PADRAO = {
  endpoint: 'https://api.groq.com/openai/v1/chat/completions',
  modelo: 'llama-3.3-70b-versatile',
  maxTokens: 400,
  temperatura: 0.7,
  tempoLimite: 12000,
};

export const MAX_CHAVES = 5;

// Provedores prontos. Todos falam o formato da OpenAI, então o corpo da
// chamada é o mesmo e só muda o endereço e o nome do modelo.
//
// Isto existe porque o limite dessas contas é por conta, não por chave:
// cinco chaves do mesmo provedor dividem a mesma cota e o rodízio não
// ganharia nada. Com um provedor por posição, cada uma tem cota própria.
export const PROVEDORES = {
  groq: {
    nome: 'Groq',
    endpoint: 'https://api.groq.com/openai/v1/chat/completions',
    modelo: 'llama-3.3-70b-versatile',
    onde: 'console.groq.com/keys',
  },
  gemini: {
    nome: 'Google Gemini',
    endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    modelo: 'gemini-2.5-flash',
    onde: 'aistudio.google.com/apikey',
  },
  openai: {
    nome: 'OpenAI',
    endpoint: 'https://api.openai.com/v1/chat/completions',
    modelo: 'gpt-4o-mini',
    onde: 'platform.openai.com/api-keys',
  },
  outro: {
    nome: 'Outro (endereço livre)',
    endpoint: '',
    modelo: '',
    onde: '',
  },
};

export const PROVEDOR_PADRAO = 'groq';

// Qual endereço e modelo valem para a chave de uma posição.
export function provedorDaPosicao(state, i) {
  const escolhido = (state.iaProvedores || [])[i] || PROVEDOR_PADRAO;
  const geral = { ...IA_PADRAO, ...(state.iaConfig || {}) };
  if (escolhido === 'outro' || !PROVEDORES[escolhido]) {
    return { id: 'outro', endpoint: geral.endpoint, modelo: geral.modelo };
  }
  const base = PROVEDORES[escolhido];
  return { id: escolhido, endpoint: base.endpoint, modelo: base.modelo };
}

// Quanto tempo cada tipo de falha deixa a chave de castigo.
const CASTIGO = {
  limite: 60000,       // 429 sem Retry-After: um minuto
  limiteDia: 3600000,  // 429 que parece cota diária: uma hora
  invalida: 86400000,  // 401/403: a chave está errada, fica fora do dia
  falha: 20000,        // erro de rede ou 5xx: meio minuto
};

export function iaVazia() {
  return { proxima: 0, castigo: {}, erros: {}, usos: {}, ultimoErro: '' };
}

// Guarda o provedor escolhido em cada posição.
export function salvarProvedores(state, lista) {
  const atuais = state.iaProvedores || [];
  state.iaProvedores = Array.from({ length: MAX_CHAVES }, (_, i) => {
    const bruto = lista?.[i];
    if (bruto === undefined || bruto === null) return atuais[i] || PROVEDOR_PADRAO;
    const id = String(bruto);
    if (!PROVEDORES[id]) throw new Error(`Posição ${i + 1}: provedor desconhecido.`);
    return id;
  });
  return state.iaProvedores;
}

// Só os quatro últimos caracteres, para dar para reconhecer a chave no painel
// sem mostrar nada que sirva para usá-la.
export function fimDaChave(chave) {
  const texto = String(chave || '');
  return texto.length <= 4 ? '••••' : '••••' + texto.slice(-4);
}

// Estado das chaves para o painel. Não inclui a chave em lugar nenhum: só os
// quatro últimos caracteres, o provedor e como a posição está agora.
export function estadoDasChaves(state, agora = Date.now()) {
  const ia = state.ia || iaVazia();
  const chaves = state.iaChaves || [];
  return Array.from({ length: MAX_CHAVES }, (_, i) => {
    const ate = ia.castigo?.[i] || 0;
    const prov = provedorDaPosicao(state, i);
    return {
      posicao: i + 1,
      provedor: prov.id,
      provedorNome: PROVEDORES[prov.id]?.nome || 'Outro',
      modelo: prov.modelo,
      fim: fimDaChave(chaves[i]),
      vazia: !chaves[i],
      livre: ate <= agora,
      descansaAte: ate > agora ? ate : 0,
      motivo: ate > agora ? (ia.erros?.[i] || '') : '',
      usos: ia.usos?.[i] || 0,
    };
  });
}

function deCastigo(ia, i, agora) {
  return (ia.castigo?.[i] || 0) > agora;
}

// Ordem de tentativa: começa na próxima da fila e dá a volta, pulando posição
// vazia e quem está de castigo. Assim a carga se espalha em vez de martelar
// sempre a primeira chave até ela cair.
//
// A lista não pode ser compactada aqui: a posição é o que liga a chave ao
// provedor dela. Tirar as vazias do meio faria a chave de uma posição ser
// usada com o endereço de outra.
function ordemDeTentativa(ia, chaves, agora) {
  const ordem = [];
  for (let passo = 0; passo < chaves.length; passo++) {
    const i = (ia.proxima + passo) % chaves.length;
    if (chaves[i] && !deCastigo(ia, i, agora)) ordem.push(i);
  }
  return ordem;
}

function castigar(ia, i, tipo, agora, segundos = 0) {
  const espera = segundos > 0 ? segundos * 1000 : CASTIGO[tipo] || CASTIGO.falha;
  ia.castigo[i] = agora + espera;
  ia.erros[i] = tipo;
}

// Lê o Retry-After, que vem em segundos ou como data. Sem ele, devolve 0 e o
// castigo padrão do tipo vale.
function esperaPedida(resposta) {
  const bruto = resposta?.headers?.get?.('retry-after');
  if (!bruto) return 0;
  const segundos = Number(bruto);
  if (Number.isFinite(segundos) && segundos >= 0) return Math.min(3600, segundos);
  const data = Date.parse(bruto);
  if (Number.isFinite(data)) return Math.max(0, Math.min(3600, Math.round((data - Date.now()) / 1000)));
  return 0;
}

// Uma pergunta para a IA. Devolve { texto, chave } quando dá certo, e null
// quando não dá — nunca lança, porque nenhuma função do site pode cair por
// causa disto.
export async function perguntarIA(state, pedido, opcoes = {}) {
  const chaves = (state.iaChaves || []).slice(0, MAX_CHAVES);
  const agora = opcoes.agora ?? Date.now();
  const buscar = opcoes.fetch || globalThis.fetch;
  state.ia ||= iaVazia();
  const ia = state.ia;
  ia.castigo ||= {};
  ia.erros ||= {};
  ia.usos ||= {};

  if (!chaves.some(Boolean)) {
    ia.ultimoErro = 'sem chave cadastrada';
    return null;
  }
  const ordem = ordemDeTentativa(ia, chaves, agora);
  if (!ordem.length) {
    ia.ultimoErro = 'todas as chaves de castigo';
    return null;
  }

  const mensagens = [
    ...(pedido.sistema ? [{ role: 'system', content: pedido.sistema }] : []),
    ...(pedido.mensagens || []),
  ];
  const geral = { ...IA_PADRAO, ...(state.iaConfig || {}) };

  for (const i of ordem) {
    // Cada posição pode ter provedor próprio, então o endereço e o modelo
    // saem daqui dentro do laço, não de fora.
    const prov = provedorDaPosicao(state, i);
    if (!prov.endpoint) { castigar(ia, i, 'invalida', agora); continue; }
    const corpo = {
      model: pedido.modelo || prov.modelo || geral.modelo,
      max_tokens: pedido.maxTokens || geral.maxTokens,
      temperature: pedido.temperatura ?? geral.temperatura,
      messages: mensagens,
    };
    let resposta;
    try {
      resposta = await buscar(prov.endpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: 'Bearer ' + chaves[i],
        },
        body: JSON.stringify(corpo),
        signal: opcoes.signal,
      });
    } catch {
      // Prazo estourado é do pedido inteiro, não desta chave. Sem esta saída,
      // um único corte de 6 s derrubava as cinco: a primeira falha de verdade
      // e as outras quatro estouram na hora, porque o sinal já está cortado,
      // e todas ficam de castigo sem nunca terem sido ouvidas.
      if (opcoes.signal?.aborted) {
        ia.ultimoErro = 'tempo esgotado';
        return null;
      }
      // Rede caiu: castigo curto e vai para a próxima.
      castigar(ia, i, 'falha', agora);
      continue;
    }
    if (resposta.status === 429) {
      const espera = esperaPedida(resposta);
      // Espera longa quase sempre quer dizer cota do dia, não do minuto.
      castigar(ia, i, espera > 300 ? 'limiteDia' : 'limite', agora, espera);
      continue;
    }
    if (resposta.status === 401 || resposta.status === 403) {
      castigar(ia, i, 'invalida', agora);
      continue;
    }
    if (!resposta.ok) {
      castigar(ia, i, 'falha', agora);
      continue;
    }
    let dados;
    try { dados = await resposta.json(); }
    catch {
      if (opcoes.signal?.aborted) { ia.ultimoErro = 'tempo esgotado'; return null; }
      castigar(ia, i, 'falha', agora);
      continue;
    }
    const texto = dados?.choices?.[0]?.message?.content;
    if (typeof texto !== 'string' || !texto.trim()) {
      castigar(ia, i, 'falha', agora);
      continue;
    }
    // Deu certo: limpa o castigo, conta o uso e passa a vez para a seguinte.
    delete ia.castigo[i];
    delete ia.erros[i];
    ia.usos[i] = (ia.usos[i] || 0) + 1;
    ia.proxima = (i + 1) % chaves.length;
    ia.ultimoErro = '';
    return { texto: texto.trim(), chave: i };
  }
  ia.ultimoErro = 'nenhuma chave respondeu';
  return null;
}

// Guarda as chaves vindas do painel. Campo vazio apaga aquela posição, e um
// campo deixado com a máscara mantém o que já estava lá — senão abrir o
// painel e salvar qualquer outra coisa apagaria tudo.
export function salvarChaves(state, entradas) {
  const atuais = state.iaChaves || [];
  const novas = [];
  for (let i = 0; i < MAX_CHAVES; i++) {
    const bruta = entradas?.[i];
    if (bruta === undefined || bruta === null) { novas.push(atuais[i] || ''); continue; }
    const texto = String(bruta).trim();
    if (texto.startsWith('••••')) { novas.push(atuais[i] || ''); continue; }
    if (!texto) { novas.push(''); continue; }
    if (texto.length > 400 || /\s/.test(texto)) throw new Error(`Chave ${i + 1}: formato inválido.`);
    novas.push(texto);
  }
  state.iaChaves = novas;
  // Chave trocada merece recomeço: o castigo da antiga não vale para a nova.
  state.ia ||= iaVazia();
  for (let i = 0; i < MAX_CHAVES; i++) {
    if (novas[i] !== atuais[i]) {
      delete state.ia.castigo[i];
      delete state.ia.erros[i];
      state.ia.usos[i] = 0;
    }
  }
  state.ia.proxima = 0;
  return estadoDasChaves(state);
}
