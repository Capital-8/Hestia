# Auditoria elétrica e do preventivo — posicionamento e semelhança

Ficha `elet-audit` (ramo `feat/elet-audit-031`). Valores em mm; referências de medidas escolhidas na ficha de referência
(`[E]` estimado, `[D]` faixa com valor típico editável). Geometria própria e paramétrica; nenhum desenho de terceiros.

## Correções de posicionamento feitas nesta ficha

| Item | Falha encontrada | Correção | Teste |
|---|---|---|---|
| Luminária/peça de teto em forro ou laje | `poseDaPecaHospedada` punha a origem da peça na face inferior; peça sobreposta ficava dentro do forro e a embutida acima da face | Desconta a altura `A` (ou a espessura do aro na embutida) para o topo encostar na face; `ComponentTool`/biblioteca herdam o encaixe | `pecasHospedadas`, `componentToolHospedada`, `inserirBlocoHospedada`, `auditoriaPosicionamento` |
| Acionador, avisador, central, bloco (M92) | Ligações no fundo estavam em y = +P, atrás do corpo (y = −P..0), e entradas laterais fora da face | Força/eletroduto no fundo em y = 0 (+Y) e entradas no meio da profundidade (−P/2); símbolo de planta no lado da sala (y = −P..0) | `incendioDeteccao`, `auditoriaPosicionamento` |
| Abrigo de hidrante e mangotinho (M91) | Entrada/passagem e símbolo de planta do lado oposto ao corpo | Entrada/passagem em y = 0 (+Y) e símbolo no lado da sala (y = −P..0) | `incendioHidrantes`, `auditoriaPosicionamento` |
| Suporte de extintor | Símbolo de planta no lado oposto ao corpo no tipo parede | Símbolo condicionado a `fixacao`: parede em y = −P..0, piso em y = 0..P | `incendioSuportes`, `auditoriaPosicionamento` |
| Placa de sinalização em parede inclinada | Planejador de placa não ignorava parede com `tilt`, podendo devolver posição fora da face real | `faceMaisProxima` recusa parede com `tilt` (como já fazia com curva e degenerada) | `auditoriaPosicionamento` |
| Peças de teto em nível elevado (`lv_1`) | Pose hospedada gravava cota absoluta do forro/laje em `c.z`, somada de novo à elevação do nível | Pose de forro/laje devolve cota relativa ao piso do nível | `auditoriaPosicionamento` (teto em `lv_0` e `lv_1`) |
| Refletor (`fam_refletor`) | Ligações de eletroduto no envelope L × P, fora do corpo recuado 15 mm | `ligacoesTeto(15)` posiciona as entradas nas faces reais do corpo | `auditoriaPosicionamento` |
| Seleção em planta com placas | Índice espacial montava a pegada completa de cada placa ao indexar o nível | Caixa de seleção da placa reúne corpo + símbolo sem calcular a pegada | `auditoriaPosicionamentoEstresse`, `placasModificar` |
| Alinhar componente com o ponteiro sobre ele | Ferramenta de tubo assumia o clique sobre qualquer componente e não alinhava o eixo | Ferramenta de tubo só assume trecho sob o cursor ou referência de trecho ativa | `auditoriaPosicionamentoEstresse`, `tuboAlinhar` |

## Semelhança item real × modelo

Notas de 0 a 10: **medidas** (envelope contra a referência escolhida, tolerância ±5 %) e **entradas** (cada entrada/furo na
face e posição descritas). O teste automatizado `auditoriaPosicionamento.test.ts` confere as medidas dentro de ±5 % e as
posições/direções literais das entradas na face indicada.

| Item real (referência escolhida) | Modelo (mm) | Silhueta por face | Entradas / furos (face: posição) | Medidas | Entradas |
|---|---|---|---|---|---|
| Caixa 4×2 de embutir — placa nominal 4″×2″ 101,6 × 50,8 [E]; profundidade típica 50 [E] | `fam_caixa_4x2` DN 20: 100 × 50 × 50 | frente retangular aberta L×A; laterais retângulos A×P; fundo retangular L×P | esquerda (0, 25, 25) −X; direita (100, 25, 25) +X; topo (50, 25, 50) +Z; base (50, 25, 0) −Z; fundo (50, 50, 25) +Y | 9 | 9 |
| Caixa 4×4 de embutir — 102 × 102 × 50 [E] | `fam_caixa_4x4` DN 20: 100 × 100 × 50 | frente quadrada aberta; laterais quadradas; fundo quadrado | esquerda (0, 25, 50) −X; direita (100, 25, 50) +X; topo (50, 25, 100) +Z; base (50, 25, 0) −Z; fundo (50, 50, 50) +Y | 9 | 9 |
| Caixa octogonal 4″ de embutir — Ø 102 × 50 [E] | `fam_caixa_octogonal` DN 20: 100 × 100 × 50 | frente octogonal/circular reduzida; laterais retangulares; fundo octogonal | esquerda (0, 25, 50) −X; direita (100, 25, 50) +X; topo (50, 25, 100) +Z; base (50, 25, 0) −Z; fundo (50, 50, 50) +Y | 9 | 9 |
| Caixa de passagem 150 — 150 × 150, profundidade típica 60 [E, faixa 50–70] | `fam_caixa_passagem` DN 25: 150 × 150 × 60 | frente quadrada com tampa; laterais retangulares; fundo quadrado | esquerda (0, 30, 75) −X; direita (150, 30, 75) +X; topo (75, 30, 150) +Z; base (75, 30, 0) −Z; fundo (75, 60, 75) +Y | 9 | 9 |
| Detector de fumaça de teto — Ø 98 × 40 [F, 98 × 40] | `fam_inc_detector_fumaca` DN 20: Ø 100 × 40 | corpo de revolução (cone/cilindro); base circular; topo circular | topo (50, 50, 2640) +Z (força); fundo (50, 100, 2620) +Y; esquerda (0, 50, 2620) −X; direita (100, 50, 2620) +X; frente (50, 0, 2620) −Y | 9 | 8 |
| Detector de temperatura de teto — Ø 98 × 40 [F, 98 × 40] | `fam_inc_detector_temperatura` DN 20: Ø 100 × 40 | corpo de revolução; base circular; topo circular | topo (50, 50, 2640) +Z (força); fundo (50, 100, 2620) +Y; esquerda (0, 50, 2620) −X; direita (100, 50, 2620) +X; frente (50, 0, 2620) −Y | 9 | 8 |
| Central de alarme de parede — 300 × 400 × 100 [E] | `fam_inc_central_alarme` DN 20: 300 × 400 × 100 | frente retangular com visor/teclas; laterais 100×400; topo/base 300×100; fundo na parede y=0 | fundo (150, 0, 1700) +Y (força); fundo (150, 0, 1500) +Y; esquerda (0, −50, 1700) −X; direita (300, −50, 1700) +X; topo (150, −50, 1900) +Z; base (150, −50, 1500) −Z | 9 | 8 |

## Pendências de geometria (não alteradas nesta ficha)

Por decisão da ficha, o tamanho da caixa/corpo não foi mudado; fica anotado para as fichas de geometria:

- **elet-quadro**: `fam_quadro_distribuicao_eletrico` padrão 400 × 500 × 120 contra a faixa de referência (L 136–341,
  A 221–505, P 90–100); o interior, trilhos e knockouts continuam pendentes daquela ficha.
- **elet-caixas**: detalhes internos (orelhas com furos, knockouts marcados, conicidade, tampas/parafusos e caixa de
  luminária) continuam para a ficha; o envelope atual 4×2/4×4/octogonal/passagem passou na semelhança de medidas. A
  tampa chanfrada da caixa de passagem (`fam_caixa_passagem` e `_angulo`) tem `A + 4` centrado em `A/2`, avançando 2 mm
  abaixo do corpo nominal; fica registrado para elet-caixas (a âncora permanece em `hInst`).
- **elet-luz**: spot embutido Ø 90 × 110 contra Ø 90 × 62 [F]; plafon/painéis e lâmpadas (A60, GU10/MR16, tubular)
  seguem para a ficha de luminárias reais.

Observação de envelope no preventivo: extintor (hBase 150 + H), acionador/avisador/central e hidrante conservam os
valores padrão editáveis atuais; onde a referência [E] diverge do envelope escolhido, a diferença ficou registrada no
relatório da auditoria sem alteração de padrão.
