# Dinâmicas Hestia — branch de desenvolvimento

## Estado deste checkpoint

O site em produção usa a branch `main`. Esta expansão está isolada na branch `feature/hestia-dinamicas-75` e **ainda não pode ser publicada**.

- Catálogo estável dos 75 nomes solicitados. Somente cinco modos com regras e replay reproduzíveis estão liberados: Corrida dos Tigres, Piso de Lava, Cabo de Guerra, Caça ao Tesouro e Dança das Cadeiras.
- Inscrições exclusivas pelo site com login Twitch existente; uma por conta, máximo configurável, fechamento antes de calcular a partida, vencedor por ID pseudônimo.
- Server seed gerada pelo Worker, compromisso SHA-256 publicado antes de entrar, sorteios simulados com fluxo AES-CTR e recálculo no navegador após o resultado. Cancelamento registrado; os rounds anteriores seguem guardados na tabela.
- Resgates registrados por vencedor por 24 horas; status e confirmação manual pela administradora; Pix BR Code validado com CRC16 e QR local; dados de resgate cifrados por AES-GCM antes de entrar no Durable Object. A chave de cifragem depende do `SESSION_SECRET` existente. Rotacioná-lo sem migrar os dados impediria ler resgates anteriores.
- Mascote original gerado e módulo de QR incluído com licença MIT.

## Bloqueios para publicação

1. Implementar e testar **as outras 70 modalidades**, com regras e apresentação próprias. Ter o nome no catálogo não significa que o jogo esteja pronto.
2. Configuração por plataforma com campos obrigatórios/opcionais; envio seguro de imagens e decodificação de QR; múltiplos prêmios por colocação.
3. Analytics, métricas e painel, prova de integridade e replay de todas as modalidades, registros e exportações administrativas.
4. Sistema de aviso na Twitch, integração segura com OBS/Hestia Studio, sons licenciados e otimização visual dos jogos.
5. Testes de carga, testes visuais mobile/OBS, verificação real do Worker Cloudflare, política de retenção e revisão jurídica/segurança antes de usar prêmios em dinheiro.

Nenhum fluxo no código movimenta dinheiro. Antes de marcar pago, a apresentadora deve conferir o titular e o valor dentro do aplicativo do banco. A validação do Pix verifica formato e CRC, não titularidade da chave.
