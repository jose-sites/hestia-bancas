// Limites de embed do Discord.
//
// Passar de qualquer um deles faz o Discord recusar a mensagem inteira, e do
// lado de quem usou isso aparece como "o aplicativo não respondeu" — sem
// nenhuma pista do motivo. Então vale um teste que varre todos os comandos
// com dados cheios e confere cada limite.
//
// O teste também cobra a aparência: autor, cor, rodapé e hora em todo cartão.
// Sem isso o embed vira uma barra colorida com texto solto, igual à de
// qualquer bot genérico.

import assert from 'node:assert/strict';
import test from 'node:test';
import { listaDeComandos, responderInteracao } from '../backend/bot.js';
import { TIPO } from '../backend/discord.js';

const LIMITE = {
  titulo: 256, descricao: 4096, nomeDoCampo: 256, valorDoCampo: 1024,
  rodape: 2048, nomeDoAutor: 256, campos: 25, tudo: 6000,
};
const GUILDA = 'g1';

// Sala cheia de propósito: nomes compridos, muita gente, muito histórico. É
// onde os limites estouram, não numa sala vazia.
function salaCheia() {
  return {
    siteUrl: 'https://hestiafps.fun/',
    discord: { guildId: GUILDA, token: 't', canalAvisos: 'c1' },
    round: {
      id: 'r1', title: 'Sorteio especial de fim de ano da Hestia Bancas às 18 horas',
      phase: 'open', endAt: Date.now() + 600000,
      people: Array.from({ length: 60 }, (_, i) => ({ id: 'v' + i, name: `Participante com nome comprido ${i + 1}` })),
      pending: [], waiting: [], rejected: [], skipped: [], result: null,
    },
    prizes: Array.from({ length: 24 }, (_, i) => ({
      id: 'p' + i, name: `Prêmio de nome bastante comprido número ${i + 1}`,
      stock: 3, weight: i + 1,
    })),
    history: Array.from({ length: 80 }, (_, i) => ({
      person: { name: `Ganhador de nome comprido ${i + 1}` },
      prize: `Prêmio de nome comprido ${i + 1}`,
      published: true, cancelled: false, revealAt: Date.now() - 1000,
      delivered: false, contactEmail: '',
    })),
    dynamics: {
      id: 'd1', phase: 'running', game: 'lava',
      players: Array.from({ length: 30 }, (_, i) => ({ name: 'Jogador ' + i })),
      corrida: { volta: 2, voltas: 3, fase: 'janela' }, config: { voltas: 3 },
    },
    agendado: { titulo: 'Sorteio marcado com nome comprido', quando: Date.now() + 86400000 },
    tickets: {
      canalAnalise: 'c-analise', canalAprovados: 'c-aprovados', proximo: 9,
      lista: Array.from({ length: 12 }, (_, i) => ({
        id: 'tk' + i, numero: i + 1, tipo: 'feedback', estado: 'aberto',
        assunto: `Assunto de ticket bastante comprido número ${i + 1}`,
        texto: 'x'.repeat(400), usuario: 'u1', nome: 'Zeca', em: Date.now(),
      })),
    },
  };
}

const interacao = (nome, opcoes = []) => ({
  type: TIPO.COMANDO, guild_id: GUILDA, channel_id: 'c1',
  data: { name: nome, options: opcoes },
  member: { user: { id: 'u1', username: 'zeca', global_name: 'Zeca' }, permissions: '8' },
});

// Comandos que precisam de argumento para responder alguma coisa útil.
const ARGUMENTOS = {
  sorteio: [{ name: 'entre', value: 'ana, bia, caio' }],
  numero: [{ name: 'ate', value: 100 }],
  agendar: [{ name: 'titulo', value: 'Sorteio' }, { name: 'quando', value: '25/12/2035 18:00' }],
  anunciar: [{ name: 'texto', value: 'x'.repeat(1500) }, { name: 'titulo', value: 'Aviso' }],
  abrir: [{ name: 'titulo', value: 'Sorteio das 18h' }],
};

async function embedDe(sala, nome) {
  const corpo = await (await responderInteracao(sala, interacao(nome, ARGUMENTOS[nome] || []))).json();
  // /feedback abre um formulário, não um embed. Formulário tem limites
  // próprios, conferidos em tickets.test.mjs.
  if (corpo.type === 9) return null;
  return corpo.data?.embeds?.[0];
}

test('nenhum comando estoura os limites de embed do Discord', async () => {
  const sala = salaCheia();
  for (const c of listaDeComandos()) {
    if (c.name === 'cargo') continue; // precisa de rede; coberto em bot.test.mjs
    const e = await embedDe(sala, c.name);
    if (!e) continue;
    const onde = (campo) => `/${c.name}: ${campo}`;
    assert.ok((e.title || '').length <= LIMITE.titulo, onde('título'));
    assert.ok((e.description || '').length <= LIMITE.descricao, onde('descrição'));
    assert.ok((e.footer?.text || '').length <= LIMITE.rodape, onde('rodapé'));
    assert.ok((e.author?.name || '').length <= LIMITE.nomeDoAutor, onde('autor'));
    assert.ok((e.fields || []).length <= LIMITE.campos, onde('quantidade de campos'));
    for (const f of e.fields || []) {
      assert.ok(f.name.length <= LIMITE.nomeDoCampo, onde('nome do campo ' + f.name.slice(0, 20)));
      assert.ok(String(f.value).length <= LIMITE.valorDoCampo,
        onde(`valor do campo ${f.name.slice(0, 20)} (${String(f.value).length})`));
    }
    assert.ok(JSON.stringify(e).length <= LIMITE.tudo, onde('tamanho total'));
  }
});

test('nenhum campo de embed fica vazio', async () => {
  const sala = salaCheia();
  for (const c of listaDeComandos()) {
    if (c.name === 'cargo') continue;
    const e = await embedDe(sala, c.name);
    if (!e) continue;
    for (const f of e.fields || []) {
      // Campo com valor invisível aparece como buraco no embed. Era o que
      // acontecia no /perfil antes.
      assert.ok(f.name.trim(), `/${c.name}: campo sem nome`);
      assert.ok(String(f.value).trim() && f.value !== '​',
        `/${c.name}: campo "${f.name}" sem valor`);
    }
  }
});

test('todo cartão sai com a marca, cor, rodapé e hora', async () => {
  const sala = salaCheia();
  // aviso() e feito() saem sem a linha da marca de propósito: são respostas
  // curtas de confirmação, e a assinatura ocuparia mais espaço que o recado.
  const semMarca = ['abrir', 'fechar', 'cancelar', 'canal', 'sair', 'agendar', 'tickets', 'narracao', 'cargopremio', 'desvincular',
    'painel', 'aquiosbolao', 'aquiosavisos'];
  for (const c of listaDeComandos()) {
    if (c.name === 'cargo') continue;
    const e = await embedDe(sala, c.name);
    if (!e) continue;
    assert.equal(typeof e.color, 'number', `/${c.name} sem cor`);
    assert.ok(e.footer?.text?.includes('hestiafps.fun'), `/${c.name} sem rodapé`);
    assert.ok(e.timestamp, `/${c.name} sem hora`);
    if (!semMarca.includes(c.name)) {
      assert.equal(e.author?.name, 'Hestia Bancas', `/${c.name} sem a linha da marca`);
      assert.ok(e.author.icon_url.endsWith('/art/selo-marca.png'), `/${c.name} sem o ícone`);
    }
  }
});

test('as pistas levam a miniatura da arte que o site já serve', async () => {
  const sala = salaCheia();
  const corrida = await embedDe(sala, 'corrida');
  assert.ok(corrida.thumbnail.url.endsWith('/art/selo-lava.png'), 'a miniatura é a da pista que roda');
  const pistas = await embedDe(sala, 'pistas');
  assert.ok(pistas.thumbnail.url.startsWith('https://hestiafps.fun/art/'));
});

test('nenhum embed mostra endereço cru onde cabia um link', async () => {
  const sala = salaCheia();
  for (const nome of ['roleta', 'proximo', 'entrar', 'live']) {
    const e = await embedDe(sala, nome);
    const texto = e.description || '';
    // Endereço solto no meio da frase fica feio. Em markdown vira link.
    const cru = texto.match(/(?<!\]\()https?:\/\/\S+/g) || [];
    assert.deepEqual(cru, [], `/${nome} tem endereço cru: ${cru.join(', ')}`);
  }
});

test('a ajuda continua inteira quando a lista de comandos cresce', async () => {
  const sala = salaCheia();
  const corpo = await (await responderInteracao(sala,
    interacao('ajuda', [], { id: 'u0', username: 'hestia' }, '8'))).json();
  const e = corpo.data.embeds[0];
  // Nenhum pedaço estoura, e nenhum comando desapareceu no caminho.
  for (const f of e.fields) assert.ok(String(f.value).length <= LIMITE.valorDoCampo, f.name);
  const texto = e.fields.map(f => f.value).join('\n');
  for (const c of listaDeComandos()) {
    assert.ok(texto.includes('/' + c.name), `/${c.name} caiu fora da ajuda`);
  }
  assert.ok(e.fields.length <= LIMITE.campos);
});
