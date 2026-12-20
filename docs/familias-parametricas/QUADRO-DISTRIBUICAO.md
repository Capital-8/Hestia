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
| Trilho DIN | 35 mm de altura | 35 mm × 7,5 mm de profundidade | Fileiras de no máximo 12 posições: 1 trilho (4, 8, 12), 2 (18, 24), 3 (36) e 5 (54) |
| Centro do 1º trilho / espaçamento | 60 a 80 mm do topo / 100 a 150 mm | 70 mm / 120 mm | `A - 70`, `A - 190`, `A - 310`, `A - 430`, `A - 550` |
| Quadro 4 módulos | L 136 · A 221 · P 95 (embutir) / 100 (sobrepor) | 136 · 221 · 95 / 100 | 1 trilho, 4 posições |
| Quadro 8 módulos | L 200 · A 250 · P 95 / 100 | 200 · 250 · 95 / 100 | 1 trilho, 8 posições |
| Quadro 12 módulos | L 275 · A 210 · P 95 / 100 (deitado) | 275 · 210 · 95 / 100 | 1 trilho, 12 posições |
| Quadro 18 módulos | L 275 · A 330 · P 95 / 100 | 275 · 330 · 95 / 100 | 2 trilhos, 9 posições por trilho |
| Quadro 24 módulos | L 330 · A 360 · P 95 / 100 (quase quadrado) | 330 · 360 · 95 / 100 | 2 trilhos de 12 posições |
| Quadro 36 módulos | L 330 · A 460 · P 95 / 100 | 330 · 460 · 95 / 100 | 3 trilhos de 12 posições |
| Quadro 54 módulos | L 330 · A 680 · P 95 / 100 | 330 · 680 · 95 / 100 | 5 trilhos de 11 posições |
| Barramento de neutro e terra | kits de 8/16/24 polos; 12 polos típico | Largura `max(32, (L − 64)/2 − 4)`; 4 a 12 terminais (Ø 6 mm) | Sobre o fundo, abaixo do último trilho, um à esquerda (N) e outro à direita (PE) |
| Espelho interno | recortes por módulo, fenda para alavanca | Moldura `L − 28` × 120 (1 trilho) ou 230 (2 trilhos), janela central de 8 mm de borda | O recorte é a janela emoldurada pelos trilhos; a alavanca aparece no perfil do módulo |
| Entradas de eletroduto (knockouts) | topo 25 e 32 mm (2 a 4 furos); fundo e laterais [E] | Topo e fundo: 4 furos (25, 32, 32, 25 mm); laterais: 2 furos cada (25 e 32 mm) | Ver posições abaixo |
| Caixa e porta | embutir ou sobrepor; porta branca em tiras horizontais (uma por fileira) ou transparente de fumê, dobradiça lateral, cantos arredondados e fecho embutido discreto | Montagem `embutir` P = 95 ou `sobrepor` P = 100; moldura branca fosca inteira com a porta fechada e em aro com vão central com a porta aberta/`mostrarInterior`; knockouts em relevo sempre visíveis no topo, fundo e laterais; porta em y = -2 mm; aberta gira 90° para a frente com `mostrarInterior` | Medidas de chapa `L/A/P` editáveis; material `comp_branco_eletrico` da biblioteca única |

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
| Medidas gerais | 9 | L/A/P típicos por 4 a 54 módulos com no máximo 12 posições por fileira (12 deitado 275 × 210; 24 em 2 trilhos de 12, 330 × 360; 36 em 3 trilhos; 54 em 5 trilhos de 11), trilho 35 mm, módulo 18 × 83 × 70 e alturas de DR/DPS/geral dentro de ±5 % da referência escolhida (teste automatizado). |
| Silhueta (frente, laterais, topo/fundo) | 8 | Caixa, moldura, porta, visor e fecho mantidos; interior com fundo, trilhos, barramentos, espelho e porta aberta; módulo com perfil lateral de alavanca e bornes. A alavanca é um degrau contínuo na largura do módulo (estilizada), não uma peça separada de material distinto. |
| Entradas e furos | 9 | Knockouts no topo, fundo e laterais nas faces e posições descritas, com os diâmetros 25 e 32 mm; as 12 ligações lógicas antigas ficam idênticas. |
| Montagem e uso | 9 | `montagem` (embutir/sobrepor), `modulosDIN`, `mostrarInterior` (padrão desligado), lista de módulos validada, comandos com desfazer e painel próprio nos sete idiomas. |


## Porta articulada, espelho interno e acessórios: item real × modelo (ficha elet-quadro-porta)

Referência visual: fotos locais de quadro de embutir de 12 e 24 módulos (porta fumê, opaca e branca), quadro de sobrepor,
interior com trilho e barramento, disjuntores monopolar/bipolar, DR, DPS e geral em caixa moldada. As fotos são frontais ou
em perspectiva e não trazem cotas: as medidas continuam sendo valores típicos de mercado (conferir) e os ângulos/espessuras
abaixo são parâmetros editáveis da família.

| Critério | Item real (fotos de referência locais) | Modelo (`corposQuadroRealista('P', true)`) | Observação |
|---|---|---|---|
| Porta que abre | Porta frontal de abrir, dobradiça lateral, ângulo de abertura de 0 a cerca de 120° | `portaAberta` / `portaRebaixo` (opaca) ou `portaVidroAberta` / `portaVidroFechada` (transparente): largura `L`, altura `A`, espessura 8 mm (opaca) ou 4 mm (transparente); origem na dobradiça em x = 0 (esquerda) ou x = L (direita), y = 0, z = A / 2; rotação em Z por expressão de `anguloPorta` | `anguloPorta` 0–120°, padrão 0; `ladoDobradica` esquerda/direita, padrão esquerda; `portaTransparente` padrão falso. `mostrarInterior` legado abre 90° quando o ângulo está em 0 |
| Dobradiças visíveis | 2 dobradiças laterais no encontro da porta com a moldura | `dobradica1` e `dobradica2`: cilindros Ø 9 mm × 30 mm no eixo da dobradiça, em z = 0,22 A e 0,78 A, y = −2 mm | Sempre visíveis, também com a porta fechada; acompanham o lado da dobradiça |
| Fecho / puxador | Puxador/latch junto à borda livre da porta | `fecho`: 18 mm × 46 mm × 6 mm, material escuro, acompanha a rotação da porta | Fica na borda oposta à dobradiça |
| Visor da porta opaca | Visor fumê / janela na porta | `visorFume`: janela de 0,56 L × 0,24 A, material de vidro, presa à dobradiça e girando com a porta | Oculto quando `portaTransparente` está ligado |
| Espelho interno articulado | Tampa interna com recortes por módulo, dobradiça lateral ou superior | `espelhoRecortes`: largura `max(40, L − 28)` mm, altura 120 mm (1 trilho) ou 230 mm (2 trilhos), espessura `max(1, e)`; dobradiça lateral à esquerda em x = (L − largura)/2, y = 8 mm, z = A − 70 (1 trilho) ou A − 130 (2 trilhos); dobradiça superior em x = L/2, z = topo do espelho | `anguloEspelho` 0–100°, padrão 0; `ladoEspelho` lateral/superior, padrão lateral. Rotação em Z (lateral) ou em X (superior) por expressão do ângulo |
| Disjuntores e fiação | Disjuntores lado a lado no trilho e condutores internos, visíveis com o espelho aberto | `modulo_<id>` (um corpo por módulo de `Component.modulos`, 18 mm × polos) e `fiacao1`–`fiacao3` (3 condutores verticais Ø 3 mm entre bornes e barramentos) | Só aparecem com o interior construído e o espelho aberto (`anguloEspelho > 0`) ou no modo legado `mostrarInterior` |
| Interior condicional | Quadro fechado mostra só a casca externa (com knockouts em relevo); aberto mostra o interior | Corpos internos (`caixaParede`, `fundoCaixa`, trilhos, barramentos, terminais, espelho, fiação) têm `quando` `(mostrarInterior \|\| anguloPorta > 0)`; a moldura maciça dá lugar ao aro `molduraAro`; os knockouts ficam sempre visíveis | Fechado (padrão): casca externa + knockouts (4 definições repetidas em 12 discos); o interior não é construído |
| Colisão simples da porta | Porta aberta não deve invadir parede/piso vizinhos | Leque de raios de raio `L` (mm convertidos para m) de 0 ao ângulo efetivo contra a linha central das paredes do mesmo nível, com tolerância da meia espessura; piso se a cota for negativa | Aviso apenas no painel (`qx_colisao_porta`), sem bloquear a edição |
| Planta, corte e elevação | Planta mantém o símbolo convencional; corte/elevação refletem o estado atual | Planta: `simboloQuadroEsquematico` inalterado (vistas `planta`); corte/elevação: corpos resolvidos atuais (`corposNoCorte`) com a porta/espelho no ângulo vigente | Nada de geometria nova na planta |
| Desempenho | Quadro cheio (54 módulos) e projetos com 100 quadros | Interior só resolvido com porta aberta/`mostrarInterior`; memória de resolução por conteúdo inclui os novos parâmetros e a lista de módulos; malhas locais compartilhadas | Mover, selecionar, inserir ou editar um quadro não recalcula os demais (teste de fluidez com contagem de `resolverComponente`) |

### Controles e textos

- Painel de propriedades (`ComponentePropriedadesQuadro`): seção "Porta e espelho" com botões de abrir/fechar porta e espelho
  (um clique, com desfazer), deslizantes 0–120° e 0–100°, seleção do lado da dobradiça e do espelho, alternador de porta
  transparente e aviso de colisão; todos os textos novos nos sete idiomas (`pt`, `en`, `es`, `de`, `fr`, `it`, `pl`).
- Duplo clique no quadro na vista 3D (ferramenta Selecionar): alterna a porta aberta/fechada em um passo de desfazer.
- Só tokens do tema no CSS (`apps/web/src/ui/quadroPropriedades.css`); controles do kit (botão, lista, alternador, seção,
  aviso, dica).

## Testes que travam esta tabela

- `packages/model/src/familia/biblioteca/quadroRealista030.test.ts`: medidas do modelo dentro de ±5 % da referência
  escolhida acima, medidas do módulo, trilhos, faces/posições/diâmetros dos knockouts, preservação das 12 ligações e da
  geometria externa com o interior desligado.
- `packages/model/src/quadroModulos.test.ts`: validação em `validateProject`, comandos de adicionar/remover/mover com
  desfazer/refazer e bordas nomeadas.
- `packages/engine/src/componentes/quadroModulos.test.ts`: corpos resolvidos (um por módulo), sem interior por padrão e
  com interior no modo ligado.
- `packages/engine/src/componentes/quadroAparencia.test.ts` e `packages/model/src/familia/biblioteca/quadroDimensoes031.test.ts`:
  moldura em aro no interior, knockouts fechados, acabamento branco fosco, porta em tiras/fumê, fecho e proporção.
- `packages/tools/src/quadroAparenciaFluidez.test.ts`, `packages/tools/src/quadroModificarFluidez.test.ts` e
  `apps/web/src/ui/ComponentePropriedadesQuadro.render.test.tsx` (e `QuadroMontagemEstreita.render.test.tsx`):
  ferramentas do Modificar em cenário de 100 quadros e painel de montagem interna estreito nos sete idiomas.

- `packages/model/src/quadroPorta.test.ts`: parâmetros, valores padrão, origem/rotação da porta, leitura do modo legado e
  colisão simples com parede/piso.
- `packages/engine/src/componentes/quadroPorta.test.ts`: interior condicional, porta aberta nas duas dobradiças, porta
  transparente, espelho lateral/superior, disjuntores e fiação só com espelho aberto.
- `packages/tools/src/quadroPortaModificarFluidez.test.ts` e `apps/web/src/ui/QuadroPorta.render.test.tsx`: 100 quadros
  (54 módulos) com contagem de recálculos nas ferramentas do Modificar e painel/ações com desfazer.


## Montagem profissional do interior: item real × modelo (ficha elet-quadro-montagem)

Referência visual: fotos locais de quadro de embutir e sobrepor, interior com trilho e barramento, disjuntores monopolar/bipolar/tripolar, DR, DPS e geral em caixa moldada. As fotos são frontais ou em perspectiva e não trazem cotas; as medidas continuam sendo **valores típicos de mercado (conferir)** e os ângulos/espessuras são parâmetros editáveis da família. A geometria é própria e paramétrica (perfil extrudado por módulo, detalhes por tipo em `mepCorposEletrica.ts`, layout 2D em `quadroMontagem.ts`).

| Critério | Item real (fotos de referência locais) | Modelo | Observação |
|---|---|---|---|
| Módulo DIN — largura por polo | 17,5 a 18 mm (1 módulo) | 18 mm × polos | Encaixe na grade de 18 mm por polo; `LARGURA_MODULO_DIN_MM = 18` |
| Catálogo de montagem | Disjuntor 1P/2P/3P, DR 2P/4P, DPS 1 a 4 polos, geral, interruptor seccionador, contator, relé de impulso, tomada DIN e bloco cego/reserva | `CATALOGO_MODULOS_QUADRO` com 15 itens | Arraste do catálogo para o trilho ou clique para a primeira posição livre; bloqueia colisão e estouro do trilho |
| Corrente e curva | Disjuntores de 6 a 63 A, curvas B/C (e D opcional) | `ModuloQuadro.corrente` (A), `curva` (B/C/D; ausente = C) | A curva B aparece em iluminação/alarme/emergência na auto-montagem; demais em C |
| Alavanca e identificação | Alavanca frontal colorida (ligada/desligada) e janela/etiqueta com o nome do circuito | `qmx_alavanca_<id>` (vermelha ligada, escura desligada), `qmx_etiqueta_<id>` e texto 2D `rotuloDoModulo` | O nome do circuito é a etiqueta legível; `ModuloQuadro.rotulo` permite etiqueta própria |
| Cores por tipo | Corpo cinza/branco; DR com botão de teste; DPS com janela indicadora | Disjuntor `mat_eletro`; DR/DPS `mat_cinza_quadro`; geral/seccionador/contator `mat_preto`; DR `qmx_teste_<id>` azul; DPS `qmx_janela_<id>` escura | Bloco cego sem alavanca, com faixa de reserva |
| Terminais de parafuso | Bornes no topo e na base | `qmx_borne_sup_<id>` e `qmx_borne_inf_<id>`, um por polo, `mat_cromado` | Visíveis com porta/espelho abertos |
| Trilho DIN | 35 mm de altura; 1 trilho até 24 módulos; 2 trilhos em 36 e 54 | 35 mm × 7,5 mm; centros em `A − 70` e `A − 190` | `trilhosPorModulosDin` e `posicoesPorTrilhoDe` inalterados |
| Barramento pente | Barra de cobre sobre os bornes superiores, com dentes por posição | `barramentoPente1`/`pente1` e `barramentoPente2`/`pente2`, material `mat_cobre`, 6 mm + base 3 mm | Validação `quadro-pente-curto` compara a ocupação do trilho com `penteModulos` (0 = trilho inteiro) |
| Barramentos N e PE | Kits de 8/16/24 polos, 12 polos típico, sobre o fundo | `barramentoNeutro` (lado esquerdo) e `barramentoTerra` (lado direito), largura `max(32, (L − 64)/2 − 4)`, terminais Ø 6 mm | Mantidos no interior condicional |
| Identificação de fases | Cores de fase nos barramentos/terminais (R, S, T) | `faseR` vermelho, `faseS` azul, `faseT` verde; marca por módulo no 2D | `ModuloQuadro.fase` (R/S/T) e equilíbrio por potência do circuito |
| Auto-montagem | Um disjuntor por circuito, geral à esquerda, DR para tomadas/áreas molhadas, DPS, reserva de 20% | `gerarAutoMontagem`: geral 3P à esquerda, DPS 2P, disjuntores com corrente da tabela do projeto, DR em grupos de até 4 circuitos, reservas `CEGO` = `ceil(20% × polos usados)`, fases R/S/T equilibradas, trilhos em ordem | Resumo antes de aplicar; aplicação em um comando (`setModulosQuadro`) com desfazer |
| Validações | Soma de polos > capacidade do trilho, barramento pente curto, módulo sem circuito, circuito sem módulo, fase desbalanceada acima do limite | `validarMontagemQuadro`: `quadro-trilho-excede`, `quadro-colisao-modulo`, `quadro-pente-curto`, `quadro-modulo-sem-circuito`, `quadro-circuito-sem-modulo`, `quadro-fase-desbalanceada` | Limite de desbalanceamento configurável por `limiteDesbalanceamentoPct` (padrão 30%); mensagens claras |
| Lista de materiais | Módulos contados por tipo e corrente | `materiaisDoQuadro` e `materiaisDosQuadrosDoProjeto`; também em `QuantitativosEletricos.materiaisQuadros` e `QuantitativosMep.materiaisQuadros` | Integrada às tabelas/quantitativos do projeto e ao painel |
| Vista frontal 2D e 3D | Interior frontal com trilhos, pente, N/PE e módulos | `vistaFrontalDoQuadro` + `QuadroMontagemVista` (SVG no painel, classes CSS do tema) e mesmos corpos no 3D | Interior 3D só construído com porta aberta ou `mostrarInterior`; espelho aberto mostra módulos |
| Persistência | Dados no arquivo do projeto e no IFC | `Component.modulos` no `.hestia`; `ModulosJSON`/`ModulosQuantidade` no `Hestia_Componente` e `ComponentFamiliesJSON`/`CircuitosEletricosJSON`/`QuadrosEletricosJSON` no `Hestia_Project`; registro Hestia restaura a instância | Normalização na abertura de projetos antigos (curva C, alavanca ligada), sem bump de esquema |
| Desempenho | Quadro cheio (54 módulos) e 100 quadros no projeto | 54 módulos abertos ~42 ms; 100 quadros fechados ~12 ms; 100 quadros de 54 módulos: seleção ~106 ms, mover ~58 ms, ferramentas do Modificar 4–39 ms | Interior condicional e cache por conteúdo; nenhum redesenho/recalculo dos outros quadros |

### Testes desta ficha

- `packages/model/src/quadroMontagem.test.ts`: catálogo, encaixe/colisão/estouro, comandos com desfazer, auto-montagem, validações, materiais, vista 2D e migração.
- `packages/engine/src/componentes/quadroMontagem.test.ts`: peças por tipo, pente em cobre, fases, bornes, interior condicional e desempenho (54 módulos/100 quadros).
- `packages/io/src/ifc/ifcQuadroMontagem.test.ts`: propriedades e ida/volta IFC dos módulos e da montagem.
- `apps/web/src/ui/QuadroMontagem.render.test.tsx`: painel (vista 2D, catálogo, validações, materiais), ações com desfazer e sete idiomas.
- `packages/tools/src/quadroMontagemModificarFluidez.test.ts`: 100 quadros de 54 módulos em todas as ferramentas do Modificar, contando recálculos.
