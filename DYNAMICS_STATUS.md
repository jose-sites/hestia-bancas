# Dinâmicas Hestia — 35 modalidades

## Entrega atual

- Catálogo com 75 títulos; 35 estão ativos, com regras, trajetórias, ranking e quadros reproduzíveis. Os outros 40 títulos ficam indisponíveis até terem lógica e visual próprios.
- Participação gratuita após login Twitch, uma entrada por conta, limite de até mil por partida. A administradora abre e encerra inscrições, inicia ou cancela uma partida. Os participantes são congelados antes de calcular o resultado.
- Hash SHA-256 do segredo publicado antes da primeira inscrição. O segredo é revelado após o resultado e a mesma partida pode ser recalculada no navegador.
- Resgate disponível ao vencedor por 24 horas. Dados Pix e de plataforma são cifrados antes de entrar no Durable Object. O código Pix gerado localmente usa BR Code com CRC16 e mostra o valor para conferência manual. A chave de cifragem depende de `SESSION_SECRET`: rotacioná-la sem migração impede a leitura dos resgates antigos.
- Métricas básicas de visitas estimadas, visualizações e participações aparecem somente para a administradora. Há rota transparente para o OBS em `#dinamicas/overlay`.
- Mascote original e biblioteca local de QR com licença MIT.

## Limites conhecidos

1. Ainda faltam 40 modalidades; os modos liberados são jogos automáticos para assistir, sem controle individual por teclado ou chat.
2. Prêmio por partida é igual para cada vencedor; cadastro por plataforma com campos configuráveis, upload/decodificação de imagens de QR e múltiplos prêmios por colocação ainda faltam.
3. Não há integração automática de cena/áudio com Hestia Studio ou avisos de chat. O link OBS é manual.
4. Analytics é aproximado e não protege contra visitas fabricadas. Revisão real de carga, layout no OBS e fluxo com login e pagamento em produção deve ser feita antes de uma live com prêmios.
5. A validação do Pix verifica estrutura, não a titularidade da chave. Nenhum fluxo movimenta dinheiro. A administradora confere titular e valor no próprio banco antes de marcar pago. Defina retenção de dados e avalie as regras aplicáveis a promoções antes de prêmios em dinheiro.
