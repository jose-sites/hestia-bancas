# Sprites das dinâmicas

A corrida e a escalada desenham a partir de uma **folha de sprite**: um PNG único com os
quadros da animação lado a lado, na horizontal.

Enquanto não houver sprite, as dinâmicas usam o desenho vetorial de reserva que já vem no
código. Nada quebra se esta pasta estiver vazia.

## Como adicionar

1. Coloque o PNG aqui, por exemplo `docs/art/cavalo.png`.
2. Preencha a entrada em `sprites.json`:

```json
{
  "sprites": {
    "cavalo": { "arquivo": "cavalo.png", "quadros": 5, "largura": 82, "altura": 66, "fps": 12 },
    "macaco": null
  }
}
```

- **arquivo** — nome do PNG dentro desta pasta.
- **quadros** — quantos quadros a folha tem.
- **largura** / **altura** — tamanho de **um** quadro em pixels, não da folha inteira.
  Se a folha tem 5 quadros de 82 × 66, a imagem toda mede 410 × 66.
- **fps** — quadros por segundo da animação. 12 costuma ficar bom para corrida.
- **linha** *(opcional)* — se a folha tiver várias linhas, qual usar, começando em 0.
- **espelhar** *(opcional)* — `true` se o sprite estiver virado para a esquerda; a corrida
  corre para a direita.
- **tingir** *(opcional)* — `true` pinta o sprite com a cor de cada participante. Em pixel art
  costuma ficar ruim; o normal é deixar `false` e a cor aparece no número da pista.

Pronto. Não precisa mexer em mais nenhum arquivo.

## Onde achar sprite liberado

Procure licença **CC0**, que é domínio público e não exige crédito. Em licença CC BY é
obrigatório citar o autor em algum lugar do site.

- `opengameart.org` — filtre por CC0. Há um ciclo de corrida de cavalo em CC0 com 5 quadros
  de 82 × 66 em <https://opengameart.org/content/pixel-horse>.
- `kenney.nl` — tudo CC0.
- `itch.io` — leia a licença de cada pacote, varia muito.

## Formato esperado

- PNG com fundo transparente.
- Quadros do mesmo tamanho, em sequência, da esquerda para a direita.
- Sem espaço entre os quadros.

Se a sua folha tiver espaço entre quadros ou ordem diferente, me mande o arquivo que eu
ajusto o código para ele.

## Arquivos nesta pasta

- **cavalo.png** — ciclo de galope em 5 quadros de 82 × 66, de *pixel horse* de alizard
  (<https://opengameart.org/content/pixel-horse>), licença **CC0**, que é domínio público e
  não exige crédito. O original vinha com fundo branco sólido e o cavalo virado para a
  esquerda. Aqui o fundo foi apagado e o giro para a direita é feito pelo `espelhar`.
- **macaco.png** — 4 quadros de 17 × 20, recortados do canto superior esquerdo de
  *Monkey on Mars* de Dan Norder, licença **CC0**. A folha original era 164 × 120, com
  vários macacos de traje espacial e um fundo em amarelo-chave; aqui só entraram os quatro
  macacos marrons, já centralizados numa célula de tamanho igual e com o fundo apagado.

## A mancha de cor

O participante não colore o bicho inteiro: colore só um pedaço, como a manta nas costas do
cavalo e a camisa no peito do macaco. A área é o campo `mancha` do manifesto, em pixels do
quadro, na ordem `[x, y, largura, altura]`. A tinta é recortada no contorno do desenho, então
não vaza para o fundo nem para fora do bicho. Para achar a área, abra o PNG num editor,
olhe as coordenadas dentro de **um** quadro e use esses números.
