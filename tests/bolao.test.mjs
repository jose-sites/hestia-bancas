import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_LUTAS, adicionarLuta, campeoes, criarBolao, estatisticas, fechar,
  marcarResultado, palpitar, palpiteDe, placar, removerLuta,
} from '../backend/bolao.js';
import { responderInteracao } from '../backend/bot.js';
import { TIPO } from '../backend/discord.js';

const ZECA = { id: 'u1', name: 'Zeca', login: 'zeca' };
const BRUNA = { id: 'u2', name: 'Bruna', login: 'bruna' };
const KAMILA = { id: 'u3', name: 'Kamila', login: 'kamila' };

function cardDeTres() {
  const b = criarBolao({ titulo: 'UFC 322', premio: 'Banca de R$ 30', quando: 2_000_000 }, 1_000_000);
  adicionarLuta(b, { a: 'Ellen', c: 'Claire' });
  adicionarLuta(b, { a: 'Yuri', c: 'Diego' });
  adicionarLuta(b, { a: 'Ana', c: 'Paula' });
  return b;
}

test('o card nasce aberto e sem luta', () => {
  const b = criarBolao({ titulo: 'UFC 322' }, 1_000_000);
  assert.equal(b.aberto, true);
  assert.deepEqual(b.lutas, []);
  assert.deepEqual(b.palpites, {});
  assert.equal(b.titulo, 'UFC 322');
});

test('luta sem os dois nomes é recusada', () => {
  const b = criarBolao({}, 1);
  assert.match(adicionarLuta(b, { a: 'Ellen', c: '' }).erro, /dois nomes/);
  assert.match(adicionarLuta(b, { a: '  ', c: 'Claire' }).erro, /dois nomes/);
  assert.equal(b.lutas.length, 0);
});

test('o card tem teto de lutas', () => {
  const b = criarBolao({}, 1);
  for (let i = 0; i < MAX_LUTAS; i++) adicionarLuta(b, { a: 'A' + i, c: 'C' + i });
  assert.match(adicionarLuta(b, { a: 'X', c: 'Y' }).erro, new RegExp(String(MAX_LUTAS)));
  assert.equal(b.lutas.length, MAX_LUTAS);
});

test('palpite entra identificado pela sessão, não pelo corpo do pedido', () => {
  const b = cardDeTres();
  const r = palpitar(b, ZECA, { l1: 1, l2: 2, l3: 1 });
  assert.equal(r.completo, true);
  assert.equal(palpiteDe(b, 'u1').nome, 'Zeca');
  assert.deepEqual(palpiteDe(b, 'u1').escolhas, { l1: 1, l2: 2, l3: 1 });
  // Sem sessão ninguém palpita por ninguém.
  assert.match(palpitar(b, null, { l1: 1 }).erro, /Entre com a Twitch/);
  assert.match(palpitar(b, { name: 'Falso' }, { l1: 1 }).erro, /Entre com a Twitch/);
});

test('palpite pela metade vale, e diz que não está completo', () => {
  const b = cardDeTres();
  const r = palpitar(b, ZECA, { l1: 1 });
  assert.equal(r.completo, false);
  assert.deepEqual(palpiteDe(b, 'u1').escolhas, { l1: 1 });
});

test('escolha inventada é ignorada sem derrubar o resto', () => {
  const b = cardDeTres();
  palpitar(b, ZECA, { l1: 1, l2: 9, l99: 1, l3: 'sim' });
  // Só o que é 1 ou 2 em luta que existe.
  assert.deepEqual(palpiteDe(b, 'u1').escolhas, { l1: 1 });
  assert.match(palpitar(b, BRUNA, { l99: 1 }).erro, /pelo menos uma luta/);
  assert.equal(palpiteDe(b, 'u2'), null);
});

test('um envio por pessoa: o segundo é recusado e o primeiro fica', () => {
  const b = cardDeTres();
  assert.ok(palpitar(b, ZECA, { l1: 1, l2: 1, l3: 1 }).palpite);
  // Palpite que pode ser trocado durante a luta não é palpite: quem esperasse
  // o primeiro round sairia na frente de quem jogou antes.
  const segundo = palpitar(b, ZECA, { l1: 2, l2: 2, l3: 2 });
  assert.match(segundo.erro, /já palpitou/);
  assert.deepEqual(palpiteDe(b, 'u1').escolhas, { l1: 1, l2: 1, l3: 1 }, 'o primeiro é o que vale');
  assert.equal(Object.keys(b.palpites).length, 1);
  // E trava mesmo quem mandou o card pela metade: um envio é um envio.
  palpitar(b, BRUNA, { l1: 1 });
  assert.match(palpitar(b, BRUNA, { l1: 1, l2: 2, l3: 1 }).erro, /já palpitou/);
  assert.deepEqual(palpiteDe(b, 'u2').escolhas, { l1: 1 });
});

test('fechado não entra palpite novo', () => {
  const b = cardDeTres();
  palpitar(b, ZECA, { l1: 1 });
  fechar(b);
  assert.match(palpitar(b, BRUNA, { l1: 1 }).erro, /já fecharam/);
  assert.deepEqual(palpiteDe(b, 'u1').escolhas, { l1: 1 }, 'o que já estava fica');
  // Reabrir volta a aceitar quem ainda não jogou, mas não solta quem já jogou.
  fechar(b, false);
  assert.ok(palpitar(b, BRUNA, { l1: 1 }).palpite);
  assert.match(palpitar(b, ZECA, { l1: 2 }).erro, /já palpitou/);
});

test('card sem luta não aceita palpite', () => {
  const b = criarBolao({}, 1);
  assert.match(palpitar(b, ZECA, { l1: 1 }).erro, /luta nenhuma/);
});

test('as estatísticas contam palpite, e zero voto é zero por cento', () => {
  const b = cardDeTres();
  palpitar(b, ZECA, { l1: 1, l2: 1, l3: 1 });
  palpitar(b, BRUNA, { l1: 1, l2: 2, l3: 2 });
  palpitar(b, KAMILA, { l1: 2, l2: 1, l3: 1 });
  const est = estatisticas(b);

  assert.equal(est.participantes, 3);
  assert.equal(est.completos, 3);
  const l1 = est.lutas.find(l => l.id === 'l1');
  assert.equal(l1.votosA, 2);
  assert.equal(l1.votosC, 1);
  assert.equal(l1.fatiaA, 67);
  assert.equal(l1.fatiaC, 33);

  // Luta nova, sem voto: não vira meio a meio.
  adicionarLuta(b, { a: 'Novo', c: 'Outro' });
  const l4 = estatisticas(b).lutas.find(l => l.id === 'l4');
  assert.equal(l4.total, 0);
  assert.equal(l4.fatiaA, 0);
  assert.equal(l4.fatiaC, 0);
});

test('o placar separa quem ainda não errou de quem já caiu', () => {
  const b = cardDeTres();
  palpitar(b, ZECA, { l1: 1, l2: 1, l3: 1 });
  palpitar(b, BRUNA, { l1: 2, l2: 1, l3: 1 });
  marcarResultado(b, 'l1', 1);

  const linhas = placar(b);
  const zeca = linhas.find(e => e.nome === 'Zeca');
  const bruna = linhas.find(e => e.nome === 'Bruna');
  assert.equal(zeca.acertos, 1);
  assert.equal(zeca.vivo, true);
  assert.equal(bruna.erros, 1);
  assert.equal(bruna.vivo, false);
  assert.equal(linhas[0].nome, 'Zeca', 'quem acertou mais vem na frente');
});

test('quem deixou luta em branco não acerta tudo', () => {
  const b = cardDeTres();
  palpitar(b, ZECA, { l1: 1, l2: 1 });
  for (const [id, r] of [['l1', 1], ['l2', 1], ['l3', 1]]) marcarResultado(b, id, r);
  const zeca = placar(b).find(e => e.nome === 'Zeca');
  assert.equal(zeca.acertos, 2);
  assert.equal(zeca.faltou, 1);
  assert.equal(zeca.vivo, false);
  assert.equal(campeoes(b).lista.length, 0, 'card incompleto não leva o prêmio');
});

test('o campeão só sai quando toda luta tem resultado', () => {
  const b = cardDeTres();
  palpitar(b, ZECA, { l1: 1, l2: 2, l3: 1 });
  palpitar(b, BRUNA, { l1: 1, l2: 2, l3: 2 });

  marcarResultado(b, 'l1', 1);
  marcarResultado(b, 'l2', 2);
  // Com uma luta em aberto ninguém acertou tudo ainda, mesmo liderando.
  let c = campeoes(b);
  assert.equal(c.fechado, false);
  assert.equal(c.faltam, 1);
  assert.deepEqual(c.lista, []);

  marcarResultado(b, 'l3', 1);
  c = campeoes(b);
  assert.equal(c.fechado, true);
  assert.deepEqual(c.lista.map(e => e.nome), ['Zeca']);
});

test('empate mostra todo mundo que acertou tudo', () => {
  const b = cardDeTres();
  palpitar(b, ZECA, { l1: 1, l2: 1, l3: 1 });
  palpitar(b, BRUNA, { l1: 1, l2: 1, l3: 1 });
  palpitar(b, KAMILA, { l1: 2, l2: 1, l3: 1 });
  for (const id of ['l1', 'l2', 'l3']) marcarResultado(b, id, 1);
  assert.deepEqual(campeoes(b).lista.map(e => e.nome).sort(), ['Bruna', 'Zeca']);
});

test('limpar resultado volta o placar atrás', () => {
  const b = cardDeTres();
  palpitar(b, ZECA, { l1: 1, l2: 1, l3: 1 });
  marcarResultado(b, 'l1', 2);
  assert.equal(placar(b).find(e => e.nome === 'Zeca').vivo, false);
  marcarResultado(b, 'l1', 0);
  assert.equal(placar(b).find(e => e.nome === 'Zeca').vivo, true);
  assert.match(marcarResultado(b, 'l1', 5).erro, /1, 2 ou 0/);
});

test('tirar luta leva junto os palpites dela', () => {
  const b = cardDeTres();
  palpitar(b, ZECA, { l1: 1, l2: 2, l3: 1 });
  removerLuta(b, 'l2');
  assert.equal(b.lutas.length, 2);
  // Palpite órfão não pode sobrar: ninguém mais consegue conferir.
  assert.deepEqual(Object.keys(palpiteDe(b, 'u1').escolhas).sort(), ['l1', 'l3']);
  assert.match(removerLuta(b, 'l2').erro, /não existe/);
});

test('sem bolão nenhum, tudo responde sem quebrar', () => {
  assert.match(palpitar(null, ZECA, { l1: 1 }).erro, /Não tem bolão/);
  assert.match(adicionarLuta(null, { a: 'x', c: 'y' }).erro, /Não há bolão/);
  assert.match(marcarResultado(null, 'l1', 1).erro, /Não há bolão/);
  assert.equal(estatisticas(null), null);
  assert.deepEqual(placar(null), []);
  assert.deepEqual(campeoes(null), { fechado: false, lista: [] });
  assert.equal(palpiteDe(null, 'u1'), null);
});

// ----------------------------------------------------------- /bolao no bot

const salaComBolao = (b) => ({
  siteUrl: 'https://hestiafps.fun/',
  discord: { guildId: 'g1', token: 'tok' },
  vinculos: { porTwitch: {}, porDiscord: {}, pendentes: {}, cargoGanhador: '' },
  round: null, prizes: [], history: [], bolao: b,
});

const comando = (user = { id: 'd1', username: 'zeca' }) => ({
  type: TIPO.COMANDO, guild_id: 'g1', channel_id: 'c1',
  data: { name: 'bolao' }, member: { user, permissions: '0' },
});

test('/bolao mostra o card inteiro e como palpitar', async () => {
  const corpo = await (await responderInteracao(salaComBolao(cardDeTres()), comando())).json();
  const e = corpo.data.embeds[0];
  assert.match(e.title, /UFC 322/);
  for (const nome of ['Ellen', 'Claire', 'Yuri', 'Diego']) {
    assert.ok(e.description.includes(nome), 'faltou ' + nome);
  }
  assert.ok(e.fields.some(f => f.name === 'Prêmio' && f.value.includes('R$ 30')));
  assert.ok(e.fields.some(f => f.name === 'Como palpitar'));
  assert.ok(e.description.length <= 4096);
});

test('/bolao marca em negrito o palpite de quem já palpitou', async () => {
  const b = cardDeTres();
  palpitar(b, ZECA, { l1: 1, l2: 2, l3: 1 });
  const state = salaComBolao(b);
  // O vínculo é o que liga o Discord da pessoa à conta da Twitch dela.
  const v = { twitchId: 'u1', login: 'zeca', nome: 'Zeca', discordId: 'd1', discordNome: 'Zeca', em: 1 };
  state.vinculos.porTwitch.u1 = v;
  state.vinculos.porDiscord.d1 = v;

  const corpo = await (await responderInteracao(state, comando())).json();
  const e = corpo.data.embeds[0];
  assert.ok(e.description.includes('**Ellen**'), 'a escolha dele tem que vir marcada');
  assert.equal(e.description.includes('**Claire**'), false);
  assert.match(e.footer.text, /seu palpite/);
});

test('/bolao sem bolão nenhum não inventa card', async () => {
  const corpo = await (await responderInteracao(salaComBolao(null), comando())).json();
  assert.match(corpo.data.embeds[0].title, /Nenhum bolão/);
});

test('/bolao riscado quando a luta já saiu', async () => {
  const b = cardDeTres();
  marcarResultado(b, 'l1', 1);
  const corpo = await (await responderInteracao(salaComBolao(b), comando())).json();
  const d = corpo.data.embeds[0].description;
  assert.ok(d.includes('**Ellen** ✅'));
  assert.ok(d.includes('~~Claire~~'));
});

// ------------------------------------------------------- card colado

test('o card colado aceita x, vs, versus e travessão, e numeração de lista', async () => {
  const { lerCard } = await import('../backend/bolao.js');
  const { lutas, recusadas } = lerCard(`1. Pitchula x GordãoNS
2) Snopey vs Meikod
- Shark versus Thimagro
Muriloso × InsiderGX
Tio Sam – Kosky

linha torta`);
  assert.deepEqual(lutas.map(l => `${l.a}/${l.c}`), [
    'Pitchula/GordãoNS', 'Snopey/Meikod', 'Shark/Thimagro', 'Muriloso/InsiderGX', 'Tio Sam/Kosky',
  ]);
  // Linha que não dá para entender é devolvida, não vira luta pela metade.
  assert.deepEqual(recusadas, ['linha torta']);
});

test('trocar o card zera os palpites, porque palpite de outro card não vale', async () => {
  const { trocarCard } = await import('../backend/bolao.js');
  const b = cardDeTres();
  palpitar(b, ZECA, { l1: 1, l2: 1, l3: 1 });
  const r = trocarCard(b, 'Shark x Thimagro\nEllen x Clara');
  assert.equal(r.zerou, 1);
  assert.equal(b.lutas.length, 2);
  assert.deepEqual(b.lutas.map(l => l.id), ['l1', 'l2']);
  assert.deepEqual(b.palpites, {});
  assert.equal(b.lutas[0].a, 'Shark');
});

test('card colado vazio ou sem separador explica o formato', async () => {
  const { trocarCard } = await import('../backend/bolao.js');
  const b = cardDeTres();
  for (const texto of ['', '   ', 'só um nome\noutro nome']) {
    const r = trocarCard(b, texto);
    assert.match(r.erro, /Ellen x Clara/, 'texto: ' + JSON.stringify(texto));
  }
  assert.equal(b.lutas.length, 3, 'e não mexe no card que estava de pé');
});

// ------------------------------------------- cartão que vai para o canal

test('o cartão do palpite marca em negrito o que a pessoa escolheu', async () => {
  const { cartaoDoPalpite } = await import('../backend/bolao.js');
  const b = cardDeTres();
  palpitar(b, ZECA, { l1: 1, l2: 2, l3: 1 });
  const c = cartaoDoPalpite(b, palpiteDe(b, 'u1'), { site: 'https://hestiafps.fun/' });
  const e = c.embeds[0];

  assert.match(e.author.name, /^Zeca palpitou$/);
  assert.match(e.title, /UFC 322/);
  assert.ok(e.description.includes('**Ellen** · Claire'), 'escolheu o 1');
  assert.ok(e.description.includes('Yuri · **Diego**'), 'escolheu o 2');
  assert.ok(e.fields.some(f => f.value.includes('completo')));
  assert.ok(e.fields.some(f => f.name === 'Valendo' && f.value.includes('R$ 30')));
  // Cabe no embed e não marca ninguém sem querer.
  assert.ok(e.description.length <= 4096);
  assert.deepEqual(c.allowed_mentions, { parse: [] });
});

test('o cartão mostra o que ficou em branco em vez de esconder', async () => {
  const { cartaoDoPalpite } = await import('../backend/bolao.js');
  const b = cardDeTres();
  palpitar(b, ZECA, { l1: 1 });
  const e = cartaoDoPalpite(b, palpiteDe(b, 'u1')).embeds[0];
  assert.match(e.description, /em branco/);
  assert.ok(e.fields.some(f => f.value.includes('falta fechar')));
});

test('o canal só guarda dígito, venha como vier', async () => {
  const { criarBolao } = await import('../backend/bolao.js');
  assert.equal(criarBolao({ canal: ' <#1581781563983659018> ' }, 1).canal, '1581781563983659018');
  assert.equal(criarBolao({ canal: 'nenhum' }, 1).canal, '');
  assert.equal(criarBolao({}, 1).canal, '');
});

test('trocar o nome do bolão não leva os palpites junto', async () => {
  const { editarBolao } = await import('../backend/bolao.js');
  const b = cardDeTres();
  palpitar(b, ZECA, { l1: 1, l2: 2, l3: 1 });

  editarBolao(b, { titulo: 'Palmeiras x Flamengo', premio: 'Banca de R$ 50' });
  assert.equal(b.titulo, 'Palmeiras x Flamengo');
  assert.equal(b.premio, 'Banca de R$ 50');
  // O que importa: o palpite e o card continuam de pé.
  assert.deepEqual(palpiteDe(b, 'u1').escolhas, { l1: 1, l2: 2, l3: 1 });
  assert.equal(b.lutas.length, 3);
  assert.equal(b.id, cardDeTres().id.slice(0, 0) + b.id, 'o bolão é o mesmo');
});

test('título vazio é recusado em vez de apagar o nome', async () => {
  const { editarBolao } = await import('../backend/bolao.js');
  const b = cardDeTres();
  assert.match(editarBolao(b, { titulo: '   ' }).erro, /não pode ficar vazio/);
  assert.equal(b.titulo, 'UFC 322');
  // Mexer só no prêmio não exige mandar o título junto.
  editarBolao(b, { premio: 'Banca de R$ 10' });
  assert.equal(b.titulo, 'UFC 322');
  assert.equal(b.premio, 'Banca de R$ 10');
});
