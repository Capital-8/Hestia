# Prova das casas geradas contra as checagens da casa vitrine (031)

## O que foi feito

- As checagens do verificador construtivo (`tools/vitrine/verificar.mts`) viraram funções puras em
  `tools/vitrine/lib/construtivo.ts` (`analisarConstrutivo(p)` / `checagensConstrutivas(p)`).
- As checagens do mapa de fluxo (`tools/vitrine/fluxos.mts`) viraram funções puras em
  `tools/vitrine/lib/fluxos.ts` (`analisarFluxos(p)` / `checagensFluxo(p)`); os dois scripts continuam
  apenas lendo o JSON, chamando a biblioteca e gravando as mesmas saídas.
- Ficaram em `tools/vitrine/lib` porque `packages/model` não pode importar `@hestia/engine` (fronteira de camadas do
  `check-boundaries`; as checagens usam geometria resolvida pelo motor).
- A prova está em `apps/web/src/actions/model/casasGeradas.prova.test.ts`: gera os 12 programas abaixo por
  `casa.criar`/`sobrado.criar` (grade de 1 a 5 quartos, 0 a 3 suítes, 1 a 4 banheiros, cozinha integrada e separada,
  lavanderia sim/não, telhado sim/não, dimensões pequenas/grandes, térreo e sobrado) e roda todas as checagens
  construtivas + de fluxo + `circ.passagem_indevida` do crítico + `validateProject`.
- Nenhum defeito do gerador foi corrigido nesta ficha: as falhas atuais estão listadas explicitamente por caso no
  teste (`falhasConhecidas`), sem afrouxar nenhuma checagem. `validateProject` não acusou erros em nenhum dos 12
  programas; o crítico acusou `circ.passagem_indevida` apenas em C2 (Área de Serviço).
- A casa vitrine continua com 25 checagens construtivas e 23 de fluxo, todas OK; a saída de `verificar.mts` para ela
  permanece idêntica à anterior.

## Matriz programa × checagens que falham

Códigos na tabela de causas abaixo; `X` = falha hoje.

| Caso | Programa | K01 | K02 | K03 | K04 | K05 | K06 | K07 | K08 | K09 | K10 | K11 | K12 | K13 | K14 | K15 | K16 |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| C1 | casa 1q 0su 1b, cozinha separada, sem lavanderia, sem telhado, 6,2 × 7,8 | X |  | X |  | X | X |  | X |  | X |  |  |  |  |  |  |
| C2 | casa 2q 1su 2b, cozinha integrada, lavanderia, telhado, 14 × 10 |  |  | X | X | X | X | X | X | X |  |  |  |  |  |  | X |
| C3 | casa 3q 2su 3b, cozinha separada, lavanderia, sem telhado, automática | X |  | X | X | X | X | X | X |  |  |  |  |  |  |  |  |
| C4 | casa 4q 3su 4b, cozinha integrada, sem lavanderia, telhado, 18,5 × 11,5 |  |  | X |  | X | X |  | X | X |  |  |  |  |  |  |  |
| C5 | casa 3q 3su 3b, cozinha separada, lavanderia, telhado, 13,8 × 8,2 |  |  | X | X | X | X | X | X |  |  |  |  |  |  |  |  |
| S1 | sobrado 1q 0su 1b, cozinha separada, sem lavanderia, sem telhado, 6,8 × 8,4 | X | X | X |  | X | X |  | X | X | X | X | X |  |  |  |  |
| S2 | sobrado 2q 1su 2b, cozinha integrada, lavanderia, telhado, automática |  | X | X | X | X | X |  | X |  |  | X |  | X |  |  |  |
| S3 | sobrado 3q 3su 3b, cozinha separada, lavanderia, sem telhado, 14 × 11 | X | X | X | X | X | X |  | X | X |  | X |  | X |  |  |  |
| S4 | sobrado 4q 2su 4b, cozinha integrada, sem lavanderia, telhado, automática |  | X | X | X | X | X |  | X |  |  | X |  | X |  |  |  |
| S5 | sobrado 5q (1 térreo + 4 superiores) 3su 4b, cozinha separada, lavanderia, telhado, 16 × 12 |  | X | X | X | X | X |  | X | X |  | X |  | X |  |  |  |
| S6 | sobrado 5q (2 térreos + 3 superiores) 0su 1b, cozinha integrada, sem lavanderia, sem telhado, automática | X | X | X | X | X | X |  | X | X |  | X |  | X | X | X |  |
| S7 | sobrado 1q 1su 1b, cozinha integrada, lavanderia, telhado, 7 × 8,6 |  | X | X | X | X | X |  | X | X |  | X | X |  |  |  |  |

## Causa provável de cada falha

| Código | Checagem | Causa provável |
|---|---|---|
| K01 | cobertura cobre o pavimento superior com beiral | Programas com `telhado: false` não geram laje de cobertura nem telhado; as paredes do último pavimento ficam descobertas (C1, C3, S1, S3, S6). Com `telhado: true` a checagem passa. |
| K02 | chegada da escada rente à borda do furo/laje | O furo da laje superior do sobrado (`openingRect: true` + `openingMargin: 0.05`) avança cerca de 0,33 m além do último espelho; o piso de chegada é invadido pelo vão (todos os sobrados). |
| K03 | vergas alinhadas a 2,60 m em cada pavimento (exceto rasgos de detalhe) | As aberturas usam as alturas padrão do projeto (topos em 2,10 m nas portas e 2,30 m em janelas), fora do alinhamento de 2,60 m conferido pela casa vitrine (todos os casos). |
| K04 | portas de giro com a dobradiça junto à parede adjacente (≤ 0,30 m) | Portas de giro cuja dobradiça fica longe (> 0,30 m) de uma parede perpendicular, em aberturas posicionadas em paredes longas sem retorno próximo (C2, C3, C5, S2–S7). |
| K05 | portas externas de giro abrindo para fora | As portas externas de giro são posicionadas com `abrirPara: 'ambiente'`; a entrada principal e as portas externas de serviço abrem para dentro (todos os casos, 1–2 portas cada). |
| K06 | dimensões dentro da faixa de alto padrão | As faixas da casa vitrine (ex.: quarto ≥ 14 m² / 3,0 m, sala ≥ 35 m² / 4,0 m, cozinha ≥ 18 m² / 3,0 m) não são meta dos programas compactos gerados: ambientes ficam abaixo do mínimo ou acima do máximo (todos os casos). |
| K07 | serviço: lavanderia ligada à cozinha e com saída externa | A Área de Serviço gerada não tem porta externa; fica ligada apenas à cozinha ou à Sala e Cozinha integrada (C2, C3, C5). Em C2 isso também gera o achado do crítico. |
| K08 | gourmet: cozinha ligada à varanda gourmet/deck (exterior) por portas de correr | O gerador não cria porta de correr da cozinha para o exterior/varanda gourmet; no máximo há porta comum com o exterior (C2/C4), sem varanda gourmet coberta (todos os casos). |
| K09 | corredor íntimo entre 0,90 e 1,20 m | A circulação gerada tem largura útil acima de 1,20 m (1,34 a 2,20 m, faixa preferida do layout e circulação ampla dos sobrados), fora da faixa 0,90–1,20 m da casa vitrine (C2, C4, S1, S3, S5, S6, S7). |
| K10 | da entrada não se vê porta de banho/lavabo/quarto | Porta de banheiro/quarto/lavabo cai na faixa de visão da porta de entrada (C1: `o_36`; S1: `o_33`), por falta de antecâmara ou barreira que desvie a vista. |
| K11 | GEOMETRIA REAL: guarda-corpos com a base sobre placa na cota e cada ponta aberta encostada na parede real ou em outro guarda-corpo (≤ 1 cm) | O guarda-corpo manual do sobrado tem 0,010 m² de base dentro do furo da laje na cota 3,000 e pontas abertas afastadas da parede/outro guarda-corpo (6,8 cm na ponta inicial e ~1,07 m na final): o caminho é fixado por offsets de 0,08–0,16 m e não encontra as paredes (todos os sobrados). |
| K12 | íntimo: escada → circulação | Sobrado sem Hall da Escada no térreo (ou hall não ligado à escada): a escada sai da Sala de Estar e chega à Circulação, então a ligação hall → circulação não fecha (S1, S7). |
| K13 | social: entrada → hall | O sobrado tem Hall da Escada no térreo, mas a porta de entrada abre direto na Sala de Estar, sem ligação exterior → hall (S2–S6). |
| K14 | íntimo: circulação → Quarto Térreo 2 direto (só por circulação) | O Quarto Térreo 2 só tem porta para a Sala de Estar: o layout escolhe `hall_ter ?? sala ?? jantar` e, com 2 quartos térreos, não há hall no térreo (S6). |
| K15 | íntimo: closet e banho só dentro da própria suíte (circulação → quarto → closet → banho) | Mesma causa de K14: o Quarto Térreo 2 (não suíte) liga-se à Sala de Estar, ambiente social não permitido pela regra de fluxo (S6). |
| K16 | crítico: circ.passagem_indevida | Em C2 (cozinha integrada + lavanderia) a Área de Serviço só é alcançada atravessando a Sala e Cozinha e não tem saída externa; o crítico acusa passagem indevida (importante). |

## Reprodução

```bash
~/hestia-tools/pesado.sh npx vitest run apps/web/src/actions/model/casasGeradas.prova.test.ts --pool=forks --poolOptions.forks.singleFork
```
