# Hestia Bancas

Site de sorteios de `hestiafps_`, em roxo, rosa, ciano e dourado. O público entra com a Twitch pela primeira tela. A primeira roleta escolhe a pessoa e, depois que ela confirma presença, a segunda escolhe o prêmio. O site publica o resultado e permite registrar a entrega.

## Testar no Windows

Na pasta extraída do ZIP, rode `npm start` e abra `http://127.0.0.1:4173/`. Abra **Testar demonstração local** para usar dados fictícios. Basta ter o Node.js instalado.

1. Clique em **Usar perfil de teste** e depois em **Painel da live**. Se a rodada de exemplo já tiver expirado, reinicie pelo botão **Reiniciar demonstração**.
2. Clique em **Fechar inscrições** e **Girar participantes**.
3. Abra o painel de novo e use **Simular confirmação** dentro do prazo.
4. Clique em **Girar prêmios** e veja o nome do vencedor e o prêmio. O painel permite marcar a entrega.
5. Use **Abrir tela do OBS** para acompanhar o mesmo sorteio numa segunda aba do navegador.

A demonstração usa perfis fictícios e salva os dados no próprio navegador. A tela de demonstração sincroniza com abas do mesmo navegador e perfil.

## Publicar em hestiafps.fun pelo GitHub Pages

1. Nas configurações da sua conta GitHub, abra **Pages** e peça a verificação de `hestiafps.fun`. Adicione no painel de DNS o registro TXT que o GitHub informar. Volte ao GitHub e conclua a verificação. Mantenha esse TXT.
2. Envie a pasta `docs/` para a raiz do repositório do site. O GitHub Pages só precisa dessa pasta. Guarde `backend/` no seu computador ou em um repositório privado.
3. Nas configurações do repositório, abra **Pages**. Em **Source**, use **Deploy from a branch** e selecione `main` e `/docs`. Confirme que **Custom domain** mostra `hestiafps.fun`.
4. No editor de DNS, aponte o domínio raiz `@` para o GitHub Pages usando os quatro registros `A` listados no guia oficial. Preserve os registros de e-mail e de outros serviços. Depois que a checagem do domínio passar, habilite **Enforce HTTPS**.
5. Abra `https://hestiafps.fun/` e depois `https://hestiafps.fun/67`. O segundo endereço deve mostrar a página personalizada com **Voltar para a tela inicial**.

[Verificar o domínio no GitHub](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/verifying-your-custom-domain-for-github-pages) · [Registros DNS do GitHub Pages](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site)

## Ativar login Twitch e lista compartilhada

O GitHub Pages serve a interface. O Worker incluído em `backend/` recebe o login da Twitch, verifica a conta do apresentador e guarda rodadas, inscrições e resultados em um Durable Object com armazenamento SQLite.

1. Na Cloudflare, localize seu subdomínio `workers.dev`. A URL usual deste Worker é `https://giro-live.SEUDOMINIO.workers.dev`.
2. No [console de desenvolvedor da Twitch](https://dev.twitch.tv/console/apps), registre um app confidencial. Cadastre `https://giro-live.SEUDOMINIO.workers.dev/oauth/callback` como URL de retorno. Copie o **Client ID** e gere um **Client Secret**.
3. Em `backend/wrangler.toml`, `SITE_URL` já aponta para `https://hestiafps.fun/`. Preencha `TWITCH_CLIENT_ID`, `TWITCH_OWNER_ID` (o ID numérico da conta `hestiafps_`) e `TWITCH_REDIRECT_URI` (a mesma URL cadastrada na Twitch). Para consultar o ID, a [API oficial Get Users](https://dev.twitch.tv/docs/api/reference/#get-users) aceita o login `hestiafps_` e retorna o campo `id`.
4. No terminal, dentro de `backend/`, use os comandos abaixo. O comando para cadastrar segredos pede os valores no próprio terminal. Mantenha os segredos na Cloudflare.

   ```powershell
   npx wrangler login
   npx wrangler deploy
   npx wrangler secret put TWITCH_CLIENT_SECRET
   npx wrangler secret put SESSION_SECRET
   ```

   Para gerar o valor aleatório de `SESSION_SECRET` no seu terminal, use `node -p "require('node:crypto').randomBytes(32).toString('hex')"`.

5. Em `docs/config.js`, coloque a URL real do Worker em `API_URL`, por exemplo `https://giro-live.SEUDOMINIO.workers.dev`. Envie a alteração ao GitHub e aguarde o Pages publicar a versão nova.
6. Entre no site com a Twitch `hestiafps_`. O botão **Painel da live** aparece para essa conta quando o ID coincide com `TWITCH_OWNER_ID`. O servidor verifica os dois dados antes de permitir abrir rodadas, girar ou administrar prêmios. Cadastre os prêmios antes de abrir a primeira rodada.
7. No OBS, adicione o link que aparece no painel como fonte **Navegador**. Use dimensões como `1200 × 1000` e ajuste na cena. Para habilitar os cliques da roleta na fonte, acrescente `&som=1` à URL.

Em cada rodada, a primeira roleta sorteia com chances iguais entre todas as contas elegíveis. Quando há mais de dez nomes, a roda mostra uma amostra para manter a leitura e inclui a pessoa selecionada. Na segunda roleta, a chance de cada prêmio é seu peso dividido pela soma dos pesos dos itens em estoque. A entrega acontece pela forma que o apresentador combinar com o vencedor.

## Dinâmicas

A página **Dinâmicas** abre uma sala com seis jogos. Quem participa sai do sorteio entre os aprovados da rodada atual, ou de uma lista de nomes digitada para testar.

| Dinâmica | Quem vê por padrão | Como termina |
| --- | --- | --- |
| 🐎 Corrida de Cavalos | só a apresentadora e o OBS | os primeiros a cruzar a linha |
| 🐒 Escalada do Macaco | só a apresentadora e o OBS | os primeiros a chegar no topo |
| ⚽ Disputa de Pênaltis | só a apresentadora e o OBS | grupo de cinco cobranças e mata-mata |
| 💎 Mina de Ouro | só a apresentadora e o OBS | os últimos de pé |
| 🃏 Blackjack | todo mundo no site | maior banca depois das mãos |
| 🎴 Bacará | todo mundo no site | maior banca depois das mãos |

A visibilidade de cada dinâmica pode ser trocada no controle. O tamanho do pódio e os prêmios de cada posição (por exemplo `Banca dobrada, 30 reais, 20 reais`) são configurados ao criar.

### Mesas de 3 a 30 lugares

**Mesa única** monta exatamente o número de lugares sorteados: 3, 6, 7, 8, 9, 10, 11 e assim por diante até 30, numa mesa que cresce em filas. **Mesas de cassino** respeita o limite real do jogo — sete lugares no blackjack, quatorze no bacará — e divide o pessoal em mesas paralelas equilibradas. Com 25 pessoas no blackjack, por exemplo, saem mesas de 7, 6, 6 e 6.

### Jogadas pelo celular

No blackjack e no bacará, cada pessoa abre o site no celular e vê os próprios botões: **Pedir carta, Parar, Dobrar e Dividir** no blackjack, **Punto, Banco e Empate** no bacará. Quem não responde dentro do prazo entra no automático pela estratégia básica e passa a jogar sozinho nas mãos seguintes, para a mesa não travar. Cada mão também tem um teto de tempo próprio: mesmo com trinta pessoas ausentes, nenhuma mão passa de cerca de setenta e cinco segundos.

As regras seguem o cassino de verdade. Blackjack paga 3:2, o dealer para em todo 17 (ou pede no 17 leve, se marcado), e a carta tapada só aparece depois que todo mundo joga. O bacará usa a tabela oficial da terceira carta do Punto Banco: Punto pede com 0 a 5 e para com 6 ou 7; Banco decide pelo próprio total e pela carta que Punto tirou. Banco paga 1:1 menos a comissão de 5%, Punto paga 1:1 e Empate paga 8:1 devolvendo as apostas de Punto e Banco.

### Tela do OBS

As dinâmicas restritas não aparecem para o público, e a janela do OBS entra sem login. Por isso o controle mostra um botão **Abrir tela do OBS** com uma chave própria da dinâmica. Esse link só deixa assistir: não dá nenhum controle e não revela os IDs das contas. Use dimensões como `1600 × 900` na fonte Navegador.

### Arquivos

A sala vive em arquivos novos, separados do resto: `docs/dynamics.js` (regras e sorteios), `docs/dynamics-ui.js` (desenho da tela) e `docs/dynamics.css` (estilo). Em `docs/index.html`, a seção `id="dinamicas"` guarda os espaços que a interface preenche. Para mudar o catálogo, os tamanhos de mesa ou os prêmios padrão, mexa em `GAMES` e `defaultConfig`, no começo de `docs/dynamics.js`.

## Dados e permissões

O login pede apenas a identificação básica da conta Twitch. A página pública mostra nomes e fotos dos perfis que participam, os prêmios disponíveis e o histórico de vencedores. Os IDs numéricos dos participantes, as credenciais da Twitch e os segredos do Worker ficam fora das respostas públicas. A API revela o resultado quando o giro termina. Ao clicar em sair, o servidor encerra a sessão.

## E-mail para entrega de bancas

Ao cadastrar um prêmio que exige e-mail, preencha **Plataforma para entrega por e-mail** (ex.: Lucro Play). Depois do giro, a conta Twitch vencedora vê **Receber seu prêmio** e pode salvar o e-mail usado nessa plataforma. O formulário aceita domínios comuns e personalizados. Quando o provedor não é conhecido, aparece **Outro provedor**. O formato válido não confirma que a pessoa controla o endereço.

Se a confirmação pelo chat estiver ativada, o vencedor também pode escrever o e-mail no chat da hestiafps_ nos 30 minutos seguintes ao resultado. O site associa a mensagem pelo ID da conta Twitch sorteada. O chat não substitui um endereço já informado pelo formulário. O chat é público; o formulário é a opção privada.

Em **Painel da live → Entregas → E-mail / plataforma**, a administradora pode incluir ou corrigir os dados manualmente. O e-mail não é obrigatório: se a pessoa enviar, fica salvo; se não enviar, dá para marcar **Entregue** do mesmo jeito e combinar a entrega por outro caminho. O histórico público e a tela do OBS não recebem e-mails; cancelar o resultado apaga o contato salvo. O e-mail fica no Durable Object e só aparece para a administradora e a conta vencedora autenticada.

## Indicações da Twitch

Com o chat conectado em **Painel da live → OBS e chat**, uma pessoa escreve no chat de `hestiafps_` **vim pelo @wesha** ou **vim pelo Wesha**. O site identifica a conta que enviou a mensagem pelo ID fornecido pela Twitch. Uma marcação `@` reconhecida pela Twitch já inclui o ID de quem foi indicado; sem marcação, o Worker consulta o login pela API oficial da Twitch. Nomes inexistentes, autoindicações e mensagens fora do canal não contam.

Cada conta Twitch pode registrar uma única indicação. Na página inicial, quem entrou com Twitch vê quantas contas declarou ter trazido. Em **Painel da live → Indicações**, a administradora vê total, ranking e as últimas 50 declarações, pode excluir uma declaração incorreta e pausar ou retomar novas indicações. As declarações ficam em uma tabela própria do Durable Object, separadas do histórico de prêmios. Pausar preserva as contagens já registradas.

**A contagem representa o que as pessoas declararam no chat; não comprova que foram visitantes novos nem que chegaram pelo link de quem foi citado.** Quando a consulta à Twitch falha, a pessoa pode repetir a mensagem depois. O bot não precisa de um segundo token ou de um processo separado; usa o mesmo EventSub já conectado para confirmar presença.
