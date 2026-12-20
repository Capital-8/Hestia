# Caixas elétricas reais (ficha elet-caixas)

Medidas em milímetros. Valores típicos de mercado (conferir), editáveis nos parâmetros `L`, `A`, `P`, `conicidade`, `dFix` e
`dFuro`. Referências escolhidas: caixa 4×2 = 102 × 51 × 50 (nominal 4" × 2" com profundidade típica dentro da faixa 45–54);
caixa 4×4 e octogonal = 102 × 102 × 50; caixas de passagem de sobrepor e de piso = 100/150/200 × 100/150/200 × 60; caixa de
luminária = 100 × 100 × 50. Nenhuma geometria é copiada de programa de terceiros: tudo é paramétrico e próprio.

## Tabela item real x modelo

| Item real | Medidas reais (referência escolhida) | Medidas do modelo | Silhueta (forma de cada face) | Posição das entradas/furos | Nota medidas | Nota entradas |
|---|---|---|---|---|---|---|
| Caixa de embutir 4×2, PVC amarelo opaco (não translúcido) | L 102 × A 51 × P 50; orelhas com furo, furos a 60 mm; knockouts 1/2" (20), 3/4" (25), 1" (32) | L 100 × A 50 × P 50; `conicidade` 1 mm; `dFix` 60 mm; `dFuro` 4,5 mm; `e` 3 mm | Frontal: retângulo aberto com rebordo frontal reforçado e duas orelhas internas com furo; fundo retangular; laterais/topo/base retangulares com cunhas cônicas internas; knockouts em relevo (disco rebaixado 0,5 mm dentro de aro saliente 1,0 mm): 3 no topo, na base e no fundo, 2 em cada lateral | a: esquerda (0, P/2, A/2) −X; b: direita (L, P/2, A/2) +X; a2/b2 adicionais em (P·0,3, A·0,3); c/d/e centrais 3/4" no topo/base/fundo; c12/d12/e12 1/2" em x = 0,2L; c1/d1/e1 1" em x = 0,8L, todos no mesmo centro do disco e para fora | 9 | 9 |
| Caixa de embutir 4×4, PVC laranja opaco (não translúcido) | L 102 × A 102 × P 50; mesmas orelhas e knockouts da linha 4×2 | L 100 × A 100 × P 50; `conicidade` 1 mm; `dFix` 60 mm; `dFuro` 4,5 mm; `e` 3 mm | Frontal quadrada aberta com rebordo frontal reforçado, orelhas externas e duas orelhas internas com furo; fundo quadrado; paredes retangulares cônicas; knockouts em relevo (disco rebaixado + aro saliente): 3 no topo, na base e no fundo, 2 em cada lateral | Mesmos ids e posições da 4×2 com L = A = 100: a/b nas laterais, a2/b2 adicionais, c/d/e centrais, c12..e1 deslocados em x = 0,2L e 0,8L | 9 | 9 |
| Caixa octogonal 4", teto/parede, PVC amarelo opaco | Diâmetro 102 × altura 102 × profundidade 50; fundo, tampa, furo central | L 100 × A 100 × P 50; `e` 3 mm; `dFix` 60 mm; `dFuro` 4,5 mm | Corpo octogonal de 8 lados (anel de 8 segmentos), fundo octogonal, tampa octogonal, orelhas anelares e furo central anelar; knockouts em relevo (disco rebaixado + aro saliente) | a: esquerda (0, P/2, A/2) −X; b: direita (L, P/2, A/2) +X; c: topo (L/2, P/2, A) +Z; d: base (L/2, P/2, 0) −Z; e: fundo (L/2, P, A/2) +Y; furo central em (L/2, P, A/2) | 8 | 8 |
| Caixa de passagem de sobrepor 100/150/200, PVC branco fosco | 100/150/200 × 100/150/200 × 60; tampa com 2 parafusos de 1/4 de volta, cantos arredondados | L/A = 100, 150 ou 200; P 60; `e` 3 mm; tampa e paredes com cantos arredondados; 2 parafusos com fenda; 5 entradas em relevo | Frontal quadrada com cantos arredondados e tampa; fundo quadrado; quatro paredes arredondadas; entradas em relevo (disco rebaixado + aro saliente) | a: esquerda (0, −P/2, A/2) −X; b: direita (L, −P/2, A/2) +X; c: topo (L/2, −P/2, A) +Z; d: base (L/2, −P/2, 0) −Z; e: fundo (L/2, 0, A/2) +Y (fundo em y = 0, corpo para −Y); parafusos p1/p2 nas laterais da tampa em z = A/2 | 9 | 9 |
| Caixa de passagem de piso 100/150/200 | 100/150/200 × 100/150/200 × 60; tampa no piso, 4 parafusos, buchas | L/P = 100, 150 ou 200; A 60; tampa em z = 0; corpo abaixo do piso; 4 parafusos e 5 buchas | Planta quadrada com tampa; fundo quadrado; quatro paredes retangulares; buchas anelares | `eletroduto` (fundo): (L/2, P/2, −A) −Z; esquerda (0, P/2, −A/2) −X; direita (L, P/2, −A/2) +X; frente (L/2, 0, −A/2) −Y; trás (L/2, P, −A/2) +Y | 9 | 9 |
| Caixa de luminária (atrás de plafon/painel/spot) | 100 × 100 × 50; todas as faces com entrada | L 100 × P 100 × A 50; `e` 3 mm; parede, fundo e 6 buchas | Planta quadrada; frente/base aberta em z = 0; fundo quadrado em z = A; paredes retangulares; buchas anelares | esquerda (0, P/2, A/2) −X; direita (L, P/2, A/2) +X; frente (L/2, 0, A/2) −Y; trás (L/2, P, A/2) +Y; base (L/2, P/2, 0) −Z; fundo (L/2, P/2, A) +Z | 8 | 9 |

## Posicionamento

- Embutir (4×2, 4×4, octogonal): frente (face aberta) em y = 0; o vínculo de parede põe essa face na face acabada e o corpo
  entra na espessura. Alturas usuais de referência: baixa 0,30 m, média 1,10 m, alta 2,00–2,10 m (editáveis nos pontos/notas).
- Sobrepor (passagem): fundo em y = 0 e corpo para −Y; o vínculo de parede e o encaixe de parede encostam o fundo na face e
  deixam o corpo do lado da sala, com a tampa voltada para fora.
- Piso: tampa em z = 0 (face do piso) e corpo embutido abaixo (z negativo).
- Caixa de luminária: embutida no forro, com a frente em z = 0 e o corpo acima do forro (z = pé-direito na inserção).
- Todas as ligações de eletroduto ficam no centro do knockout/bucha correspondente, sobre a face real e apontando para fora.

## Acabamento e forma (0.3.1, elet-luz-visual)

As caixas 4×2, 4×4 e octogonal usam PVC amarelo/laranja opaco da biblioteca única (`comp_pvc_amarelo_opaco` / `comp_pvc_laranja_opaco`, opacidade 1, sem aspecto translúcido); a caixa de passagem usa PVC branco fosco (`comp_pvc_branco_fosco`), com cantos arredondados, tampa de 2 parafusos de 1/4 de volta e entradas em relevo. Todo knockout é disco rebaixado (0,5 mm) cercado por aro saliente (1,0 mm), nunca um anel plano; a 4×2/4×4 ganhou rebordo frontal reforçado e duas orelhas internas com furo. As geometrias continuam próprias, paramétricas e com os mesmos ids de família e de ligação.

## Desempenho

A geometria é compartilhada por família/tipo/valores pelo cache de resolução (`resolverComponente`), o símbolo 2D substitui
a projeção dos corpos (`substituiGeometria`), não há CSG nas caixas novas (o corpo octogonal é um anel de 8 lados) e os
testes de fluidez contam resoluções/malhas em um cenário de 300 caixas e 100 luminárias.
