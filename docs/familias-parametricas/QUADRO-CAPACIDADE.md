# Capacidade física dos trilhos e fileiras do quadro

Ficha `elet-trilhos-capacidade`. A tabela de tamanhos típicos do quadro de distribuição passa a ser **gerada** pelas funções puras de `packages/model/src/quadroCapacidade.ts` a partir de `(fileiras, posições por fileira)` e folgas de projeto, em vez de constantes soltas. Medidas em mm, valores típicos de mercado (conferir), editáveis pelos parâmetros da instância.

## Constantes e fórmulas (uma fonte de verdade)

| Grandeza | Valor padrão | Fórmula / observação |
|---|---|---|
| Largura de 1 módulo DIN | 18 mm | referência local: largura por polo de 17,5 a 18 mm |
| Altura do módulo | 83 / 90 / 100 mm | 83 mm (1P/2P/3P), 90 mm (DR/DPS/seccionador/contator), 100 mm (geral/medidor alto) |
| Profundidade do módulo | 70 mm | referência local: profundidade instalada de 70 mm |
| Margem lateral mínima | 8 mm por lado | borda do espelho até a faixa lateral |
| Faixa lateral de fiação/barramento | 18 mm por lado | reservada a fiação/barramento vertical |
| Canal de fio por fileira | 30 mm acima + 30 mm abaixo | padrão editável; ocupação relatada por `fiosParalelosNoCanal` |
| Faixa de barramento por lado | 45 mm no topo + 45 mm na base | acomoda o canal externo e os barramentos/bornes |
| Passo mínimo entre fileiras | 143 mm | `altura do módulo + canal acima + canal abaixo = 83 + 30 + 30` |
| Largura útil do trilho | `L − 2 × (8 + 18)` | `larguraUtilDoTrilho(L, margens)` |
| Posições por fileira | `floor(largura útil / 18)` | `posicoesQueCabemNoTrilho(L)` |
| Altura mínima para N fileiras | `45 + 45 + 83 + (N − 1) × 143` | `alturaMinimaParaFileiras(N, bandas)` |
| Capacidade total | `min(trilhos, fileiras que cabem em A) × posições por fileira` | `capacidadeTotal(L, A, trilhos)`; com trilhos configurados soma cada comprimento limitado pela largura útil |
| Inverso | `L >= posições × 18 + margens`; `A >= 45 + 45 + 83 + (N − 1) × 143` | `sugerirDimensoesMinimas(fileiras, posiçõesPorFileira)` / `conferirCapacidadeGeometricaQuadro` |

## Tabela revisada de tamanhos típicos

| Tamanho (módulos) | Fileiras | Posições/fileira | L (mm) | A (mm) | P (mm) | Passo mínimo (mm) | Capacidade total |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 4 | 1 | 4 | 202 | 286 | 108 | — | 4 |
| 8 | 1 | 8 | 274 | 286 | 108 | — | 8 |
| 12 | 1 | 12 | 346 | 286 | 108 | — | 12 |
| 18 | 1 | 18 | 454 | 286 | 108 | — | 18 |
| 24 | 2 | 12 | 346 | 436 | 108 | 143 | 24 |
| 36 | 2 | 18 | 454 | 436 | 108 | 143 | 36 |
| 54 | 3 | 18 | 454 | 626 | 108 | 143 | 54 |
| 72 (interpolado) | 4 | 18 | 454 | 776 | 108 | 143 | 72 |
| 96 (interpolado) | 4 | 24 | 562 | 776 | 108 | 143 | 96 |

L e A são as da tampa; o corpo embutido mede L - 20 por A - 20 e a profundidade de 108 mm é corpo (90) mais tampa (18).
Em sobrepor a profundidade continua 100 mm. Os trilhos da medida típica ficam a 150 mm, centrados na altura.
72 e 96 não têm valor de referência: a largura segue as posições por fileira e a altura segue o número de fileiras.

Conferência com a referência local (`REFERENCIAS.md`, seção do quadro de distribuição e seção dos disjuntores DIN):

- linha de embutir de 12 a 34 módulos: L 136 a 341 mm, A 221 a 505 mm, P 90 a 100 mm; tamanhos típicos de catálogo 4, 8, 12, 18, 24, 36 e 54; 34 não existe em catálogo (o mais próximo é 36);
- trilho DIN de 35 mm; barramentos de neutro/terra em kits de 8, 16 e 24 posições; altura livre entre fileiras de referência de 100 a 150 mm;
- disjuntor DIN de 1 polo: 18 × 83 × 70 mm; DR/DPS ~90 mm de altura; geral de caixa moldada ~100 mm; caixa moldada fica fora dos trilhos DIN (posição de potência no espelho).

A revisão corrige as duas suspeitas antigas: **54 módulos** deixa de ser 5 fileiras de 11 posições em 330 × 680 (passo útil ~117,5 mm, abaixo dos 143 mm mínimos para 83 mm + dois canais de 30 mm) e passa a **3 fileiras de 18 posições**; **18 módulos** deixa de ser 2 × 9 e passa a **1 × 18**; **36 módulos** passa a **2 × 18**. 72 (4 × 18) e 96 (4 × 24) seguem a convenção de fileiras de 18/24 posições.

## Limites e validação no painel

- `conferirCapacidadeGeometricaQuadro` e `validarMontagemQuadro` avisam: `Este quadro não comporta N fileiras de P posições com L × A mm; sugestão: L >= X, A >= Y.` com botão **Aplicar sugestão de tamanho**.
- `podeColocarModulo` recusa: `O trilho tem N posições livres; o módulo de K polos não cabe` (`quadro-trilho-excede`), colisão (`quadro-colisao-modulo`) e invasão de barramento/faixa reservada (`quadro-modulo-invade-barramento`); a mesma checagem vale para a lista de materiais, a auto-montagem e a validação do projeto.
- Editar L, A, fileiras (trilhos) e posições por trilho pela instância é permitido dentro dos limites calculados; módulos que deixariam de caber são sinalizados, não apagados, e o botão **Reacomodar automaticamente** redistribui nos trilhos atuais sem perder os que não couberem.
- Os canais de fio são conferidos em relatório: `floor(canal / (diâmetro + folga))` com o condutor típico (3,5 mm + 1,5 mm de folga = 6 fios paralelos num canal de 30 mm). O relatório por fileira é informativo (`relatorioCanalDeFios`), não bloqueia a montagem.

## O que muda para quadros novos e o que fica para os antigos

- **Quadros novos**: a tabela nova (18 = 1 × 18, 54 = 3 × 18, 72/96 novos no seletor) define L, A, fileiras e posições típicas; os trilhos padrão são distribuídos respeitando o passo mínimo entre fileiras; `trilhos` e `posições por trilho` deixam de ser só derivados do número de módulos e podem ser editados pelo painel.
- **Instâncias antigas**: L, A, fileiras e posições gravados continuam valendo. Quadros de 18 em 275 × 330 (2 × 9) e de 54 em 330 × 680 (5 × 11) são reconhecidos pela tabela legada (`DIMENSOES_TIPICAS_LEGADAS_QUADRO`) e mantêm as posições explícitas `(trilho, slot)` válidas, sem perda de módulos, trilhos ou barramentos. Quadro sem L nem A escolhidos à mão passa à medida atual, e os trilhos que a tabela anterior gravou sozinha são redistribuídos na leitura. A tabela legada não muda; a geometria nova é gerada por `dimensoesTipicasDaInstancia` e `trilhosDistribuidosDoQuadro`.
- **Fluidez**: as funções são puras e memorizadas na vista por componente; editar um quadro não recalcula os demais (testes de fluidez dos quadros com 100 instâncias continuam valendo).
