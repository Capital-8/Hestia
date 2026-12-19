# Quadro de distribuição por dentro: item real × modelo

Família `fam_quadro_distribuicao_eletrico` (0.3.1, ficha elet-quadro). Todas as medidas em milímetros são **valores típicos
de mercado (conferir)** e continuam editáveis nos parâmetros `L`, `A`, `P`; não há nome de fabricante nem de norma. A
geometria é própria e paramétrica, gerada a partir das medidas em `mepCorposEletrica.ts` (`corposQuadroRealista` e
`corposDosModulosDoQuadro`) e dos dados da instância (`Component.modulos`).

## Tabela de medidas: item real × modelo

| Critério | Item real (referência escolhida) | Modelo (`dimensoesTipicasQuadro`, mm) | Observação |
|---|---|---|---|
| Módulo DIN — largura por polo | 18 mm (17,5 a 18) | 18 mm × polos | Largura do disjuntor = polos × 18; DR 2P = 36, DR 4P = 72 |
| Módulo DIN — altura | 83 mm (1P/2P/3P); ~90 mm DR/DPS; ~100 mm geral | 83 / 90 / 100 mm | `dimensoesModuloQuadro` |
| Módulo DIN — profundidade | 70 mm | 70 mm | Medida instalada, alavanca inclusa no perfil lateral |
| Trilho DIN | 35 mm de altura | 35 mm × 7,5 mm de profundidade | 1 trilho até 24 módulos; 2 trilhos em 36 e 54 |
| Centro do 1º trilho / espaçamento | 60 a 80 mm do topo / 100 a 150 mm | 70 mm / 120 mm | `A - 70`; segundo trilho em `A - 190` |
| Quadro 4 módulos | L 136 · A 221 · P 95 (embutir) / 100 (sobrepor) | 136 · 221 · 95 / 100 | 1 trilho, 4 posições |
| Quadro 8 módulos | L 200 · A 250 · P 95 / 100 | 200 · 250 · 95 / 100 | 1 trilho, 8 posições |
| Quadro 12 módulos | L 260 · A 280 · P 95 / 100 | 260 · 280 · 95 / 100 | 1 trilho, 12 posições |
| Quadro 18 módulos | L 341 · A 320 · P 95 / 100 | 341 · 320 · 95 / 100 | 1 trilho, 18 posições |
| Quadro 24 módulos | L 450 · A 360 · P 95 / 100 | 450 · 360 · 95 / 100 | 1 trilho, 24 posições; largura > 341 mm porque 24 × 18 = 432 mm (divergência da faixa [D] registrada) |
| Quadro 36 módulos | L 341 · A 505 · P 95 / 100 | 341 · 505 · 95 / 100 | 2 trilhos, 18 posições por trilho |
| Quadro 54 módulos | L 505 · A 505 · P 95 / 100 | 505 · 505 · 95 / 100 | 2 trilhos, 27 posições por trilho; largura > 341 mm por 27 × 18 = 486 mm |
| Barramento de neutro e terra | kits de 8/16/24 polos; 12 polos típico | Largura `max(32, (L − 64)/2 − 4)`; 4 a 12 terminais (Ø 6 mm) | Sobre o fundo, abaixo do último trilho, um à esquerda (N) e outro à direita (PE) |
| Espelho interno | recortes por módulo, fenda para alavanca | Moldura `L − 28` × 120 (1 trilho) ou 230 (2 trilhos), janela central de 8 mm de borda | O recorte é a janela emoldurada pelos trilhos; a alavanca aparece no perfil do módulo |
| Entradas de eletroduto (knockouts) | topo 25 e 32 mm (2 a 4 furos); fundo e laterais [E] | Topo e fundo: 4 furos (25, 32, 32, 25 mm); laterais: 2 furos cada (25 e 32 mm) | Ver posições abaixo |
| Caixa e porta | embutir ou sobrepor; porta transparente/opaca, dobradiça lateral | Montagem `embutir` P = 95 ou `sobrepor` P = 100; porta em y = 0; aberta gira 90° para a frente com `mostrarInterior` | Medidas de chapa `L/A/P` editáveis |

## Silhueta por face

- **Frente (XZ, y = 0):** retângulo `L × A` com moldura chanfrada; porta recuada `0,78 L × 0,80 A`, visor fumê e fecho à direita
  quando fechada. Com `mostrarInterior`: porta aberta girada 90° (dobradiça à esquerda), parede oca da caixa, fundo, trilho(s)
  horizontais, disjuntores lado a lado nos trilhos, dois barramentos na parte inferior e o espelho emoldurado.
- **Lateral (YZ, x = 0 ou x = L):** quadro de profundidade P com parede, fundo e a porta em y = 0. O módulo DIN tem perfil
  lateral extrudado pela largura: corpo de ~62 mm de profundidade, degrau da alavanca na frente (0 a 8 mm) e blocos de
  bornes no topo e na base (5 mm), fechando 70 mm de profundidade e 83/90/100 mm de altura.
- **Topo (XY, z = A) e fundo (XY, z = 0):** face retangular `L × P`; quatro knockouts circulares alinhados em y = P/2,
  diâmetros 25-32-32-25 mm, em x = L/5, 2L/5, 3L/5 e 4L/5 (a leitura a partir do canto superior esquerdo).
- **Laterais (YZ, x = 0 e x = L):** dois knockouts em y = P/2, z = 0,70 A (Ø 25) e z = 0,35 A (Ø 32).
- **Fundo/traseira (XZ, y = P):** placa retangular `L − 16 × A − 16` fechando a caixa; barramentos e trilhos ficam à frente dela.

## Entradas e furos: face e posição

| Entrada / furo | Face | Posição no modelo (mm) | Diâmetro / seção |
|---|---|---|---|
| Knockout topo 1 e 4 | Topo (z = A) | x = L/5 e 4L/5, y = P/2 | 25 mm |
| Knockout topo 2 e 3 | Topo (z = A) | x = 2L/5 e 3L/5, y = P/2 | 32 mm |
| Knockout fundo 1 e 4 | Fundo (z = 0) | x = L/5 e 4L/5, y = P/2 | 25 mm |
| Knockout fundo 2 e 3 | Fundo (z = 0) | x = 2L/5 e 3L/5, y = P/2 | 32 mm |
| Knockout lateral esquerda 1 / 2 | Esquerda (x = 0) | y = P/2, z = 0,70 A / 0,35 A | 25 mm / 32 mm |
| Knockout lateral direita 1 / 2 | Direita (x = L) | y = P/2, z = 0,70 A / 0,35 A | 25 mm / 32 mm |
| 12 ligações de eletroduto `a`–`l` (compatibilidade de projetos antigos) | Topo e base (z = A / 0) | y = P/2; x = 0, L/6, L/3, L/2, 2L/3, 5L/6 (duas fileiras) | DN do tipo (20, 25 ou 32 mm) |
| Borne de entrada do módulo | Topo do módulo | x = centro do módulo, y = centro da profundidade, z = centro + altura/2 | ponto nomeado `borne_entrada_<id>` |
| Borne de saída do módulo | Base do módulo | x = centro do módulo, y = centro da profundidade, z = centro − altura/2 | ponto nomeado `borne_saida_<id>`, direção (0, 0, −1) |

Cada módulo da lista `Component.modulos` recebe posição exata pela `disporModulosQuadro`: `trilho` (1-based), `indice` no
trilho, `slot` inicial em módulos DIN, `xInicioMm`, `xCentroMm` e `zCentroMm`, e os bornes nomeados acima.

## Notas por critério (0 a 10, meta mínima 8 em medidas e entradas)

| Critério | Nota | Justificativa |
|---|---:|---|
| Medidas gerais | 9 | L/A/P típicos por 4 a 54 módulos, trilho 35 mm, módulo 18 × 83 × 70 e alturas de DR/DPS/geral dentro de ±5 % da referência escolhida (teste automatizado). A largura de 24 e 54 módulos supera a faixa geral de 341 mm da referência por soma física dos módulos DIN. |
| Silhueta (frente, laterais, topo/fundo) | 8 | Caixa, moldura, porta, visor e fecho mantidos; interior com fundo, trilhos, barramentos, espelho e porta aberta; módulo com perfil lateral de alavanca e bornes. A alavanca é um degrau contínuo na largura do módulo (estilizada), não uma peça separada de material distinto. |
| Entradas e furos | 9 | Knockouts no topo, fundo e laterais nas faces e posições descritas, com os diâmetros 25 e 32 mm; as 12 ligações lógicas antigas ficam idênticas. |
| Montagem e uso | 9 | `montagem` (embutir/sobrepor), `modulosDIN`, `mostrarInterior` (padrão desligado), lista de módulos validada, comandos com desfazer e painel próprio nos sete idiomas. |

## Testes que travam esta tabela

- `packages/model/src/familia/biblioteca/quadroRealista030.test.ts`: medidas do modelo dentro de ±5 % da referência
  escolhida acima, medidas do módulo, trilhos, faces/posições/diâmetros dos knockouts, preservação das 12 ligações e da
  geometria externa com o interior desligado.
- `packages/model/src/quadroModulos.test.ts`: validação em `validateProject`, comandos de adicionar/remover/mover com
  desfazer/refazer e bordas nomeadas.
- `packages/engine/src/componentes/quadroModulos.test.ts`: corpos resolvidos (um por módulo), sem interior por padrão e
  com interior no modo ligado.
- `packages/tools/src/quadroModificarFluidez.test.ts` e `apps/web/src/ui/ComponentePropriedadesQuadro.render.test.tsx`:
  ferramentas do Modificar em cenário grande e painel de montagem interna nos sete idiomas.
