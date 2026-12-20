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

## Módulos DIN e interior colorido: item real × modelo (ficha elet-modulos-visual)

Referência visual: fotos locais de disjuntor monopolar e bipolar, DR 2P, DPS 1P, geral em caixa moldada e barramento de
latão com parafusos, além das medidas típicas de mercado (conferir) em `REFERENCIAS.md` (18 mm por polo; 83/90/100 mm de
altura; 70 mm de profundidade). A geometria nova fica em `moduloDinCorpos.ts` e `moduloDinMateriais.ts`; em
`mepCorposEletrica.ts` só foi religada a chamada de `corposDosModulosDoQuadro` e acrescentado o interior. Sem nome de
marca, empresa ou norma em código, texto ou documento; valores editáveis e geometria própria.

### Silhueta frontal e lateral, cores e posições

| Item | Item real (referência escolhida) | Modelo (`corposDosModulosDoQuadro` + interior) | Cores (id do catálogo único) |
|---|---|---|---|
| Disjuntor 1P/2P/3P | Bloco branco-acinzentado fosco, 18 mm por polo, 83 × 70 mm, degrau frontal central, uma alavanca por polo (2P/3P com barra de acoplamento), área de identificação branca com tensão/corrente/curva/polos, bornes de latão em cima e embaixo com janela quadrada e fenda em cruz, garra traseira no trilho | Corpo principal `modulo_<id>`: perfil lateral extrudado pela largura total (`18 × polos`), frente central em y = 0 e blocos de borne recuados em y = 15 mm, entalhe traseiro para a garra (z = 0,40–0,60 H); etiqueta fina branca à frente (z = 0,55–0,78 H, nome com `tensão · corrente · curva C · polos`); alavanca por polo em `(p + 0,5) × 18 mm`, largura 10 mm, centro em z = 0,31 H (desligada) ou 0,46 H (ligada), marca `O OFF` branca em y = −2,8 mm; barra de acoplamento em 2P/3P; bornes em x = `(p + 0,5) × 18 mm`, topo z = H − 7 mm e base z = 7 mm, janela 11 × 11 mm, parafuso Ø 7 mm em latão, fenda em cruz de 5 mm; garra em x = 2..W−2, y = D−8..D−0,6, z = 0,41–0,59 H | Corpo `comp_disjuntor_branco_acizentado` (#d9dcd7, fosco); alavanca `comp_alavanca_vermelha` (#cf231d, padrão), `comp_alavanca_preta` (#24272b) ou `comp_alavanca_cinza` (#9aa0a5); etiqueta `comp_etiqueta_modulo_branca` (#f7f7f2); parafuso `comp_latao` (#c8a24b); janela `comp_janela_borne_escura` (#3b3f42); fenda `comp_fenda_borne_escura` (#191b1d); garra `comp_garra_trilho_acizentada` (#8f9598) |
| DR 2P/4P | Corpo cinza claro mais largo (36/72 mm) e bloco central saliente, 90 × 70 mm; botão de teste quadrado vermelho com a letra T; alavanca vermelho-escura com `O OFF`; esquema de ligação em linhas finas; indicador de sensibilidade 30 mA; bornes de latão por polo em cima e embaixo | Corpo principal `modulo_<id>` com frente central em y = 0, blocos de borne recuados em y = 16 mm e entalhe traseiro; botão 10 × 10 mm em x = 4..14 mm, z = 0,74 H (centro), letra T branca em relevo; etiqueta à direita (z = 0,64–0,80 H) com corrente, polos e 30 mA; esquema impresso em x = 17..W−3, z = 0,47–0,57 H; alavanca única central com 14–22 mm de largura, centro em z = 0,24 H (desligada) ou 0,34 H (ligada); bornes por polo em x = `(p + 0,5) × 18 mm`, topo z = H − 8 mm e base z = 8 mm; garra traseira | Corpo `comp_dr_cinza_claro` (#c7cccb); botão `comp_botao_teste_vermelho` (#c7211c); alavanca `comp_alavanca_vermelho_escuro` (#8f2024); letra `comp_etiqueta_modulo_branca` (#f7f7f2); esquema `comp_impressao_tecnica_escura` (#4a4e51); bornes em latão, janela e fenda escuras; garra cinza |
| DPS 1 a 4 módulos | Corpo cinza claro, bloco frontal mais estreito (degrau), 90 × 70 mm; janela redonda de indicação verde (operação) ou vermelha (falha); texto impresso de classe e tensão; borne de latão em cima e embaixo por polo | Corpo principal `modulo_<id>` com blocos de borne à frente (y = 0) e centro recuado (y = 10 mm), entalhe traseiro; bloco frontal separado em x = 2..W−2, y = 2..10,5 mm, z = 16..H−16 (mais estreito que o corpo); etiqueta com `Classe II · tensão · corrente · polos` em z = 0,58–0,75 H; janela cilíndrica Ø 9 mm em x = W/2, z = 0,33 H, material verde/vermelha pelo parâmetro `dpsFalha`; bornes por polo em x = `(p + 0,5) × 18 mm`, topo z = H − 8 mm e base z = 8 mm; garra traseira | Corpo e bloco `comp_dps_cinza_claro` (#ced2cf); janela `comp_indicador_dps_ok_verde` (#2e9b4e) ou `comp_indicador_dps_falha_vermelho` (#c62a24); etiqueta clara; latão, janela e fenda dos bornes; garra cinza |
| Disjuntor geral em caixa moldada e seccionador | Bloco preto-grafite fosco, 100 × 70 mm, largura de 36 a 72 mm (a família usa `polos × 18 mm`), alavanca preta larga no centro com marca de posição, bornes grandes de barra em cima e embaixo | Corpo principal `modulo_<id>` com frente central em y = 0 e blocos de borne recuados em y = 18 mm, entalhe traseiro; alavanca preta central de 16–34 mm de largura, centro em z = 0,30 H (desligada) ou 0,44 H (ligada), marca de posição branca acompanhando a alavanca; etiqueta de identificação em z = 0,60–0,78 H; bornes grandes por polo (janela 14 × 12 mm, parafuso Ø 9,5 mm, fenda 6,5 mm) em topo z = H − 9 mm e base z = 9 mm; garra traseira | Corpo `comp_geral_grafite_fosco` (#33363a); alavanca `comp_alavanca_preta` (#24272b); marca e etiqueta `comp_etiqueta_modulo_branca` (#f7f7f2); parafuso em latão; janela e fenda escuras; garra cinza |
| Outros do catálogo (reserva, contator, relé de impulso, tomada DIN) | Reserva: tampa cega cinza claro de 18 mm com ranhura; contator/relé: bobina preta e botão azul; tomada DIN: corpo branco com contato escuro | Reserva `RESERVA`/`BLOCO_CEGO`: corpo de 18 mm com ranhura escura central; contator/relé: corpo cinza, bobina preta central, botão azul inferior e bornes por polo; tomada `TOMADA_DIN`: corpo branco, contato circular escuro central e bornes por polo; todas com a mesma caixa de 18 mm por polo × altura × 70 mm | Reserva `comp_tampa_cega_cinza_claro` (#d2d5d2); contator/relé `comp_contator_corpo_cinza` (#c7cbc9), bobina `comp_bobina_preta` (#23262a), botão `comp_botao_azul` (#2563b8); tomada `comp_tomada_din_corpo_branco` (#eef0ec), contato `comp_tomada_din_contato_escuro` (#303336) |
| Trilho DIN | Aço zincado cinza metálico com dois rasgos longos | `trilho1`/`trilho2` (35 × 7,5 mm) em `comp_aco_zincado_trilho`; dois rasgos longos por trilho (`trilho1Rasgos`/`trilho2Rasgos`, 3,6 mm de altura, ±9 mm do centro) em `comp_rasgo_trilho_escuro` (#4e5357) | `comp_aco_zincado_trilho` (#aab0b4, metálico) |
| Barramento pente | Cobre alaranjado atrás dos módulos, visível pelos recortes | `barramentoPente` (e `barramentoPente2` com dois trilhos) em cobre, seção 7 × 4,5 mm, atrás dos módulos em y = max(10, P − 14) e z = A − 36 (segundo trilho em A − 155) | `comp_cobre_barramento_pente` (#c87a3a, cobre) |
| Barramentos de neutro e terra, terminais e fase | Neutro azul-claro; terra verde-amarelo listrado; terminais de latão com parafusos; terminais de fase coloridos pela convenção do projeto (R vermelho; S branco ou preto; T marrom ou azul), somente cores | `barramentoNeutro` em azul-claro e `barramentoTerra` em verde com 11 faixas amarelas alternadas (`barramentoTerraFaixas`); 12 terminais de latão em cada barra e fendas de parafuso (`parafusosNeutro`/`parafusosTerra`); três terminais de fase (`terminalFase_<valor>`) em x = L/2 + (i − 2) × 12 mm, y = P − 27 mm, z = `zBarramento`, escolhidos por `fase` | Neutro `comp_barramento_neutro_azul_claro` (#7fb6d9); terra `comp_barramento_terra_verde` (#3f9a54); faixa `comp_barramento_terra_faixa_amarela` (#e0c62e); latão `comp_latao` (#c8a24b); fase `comp_terminal_fase_vermelho` (#c8312b), `..._branco` (#f1f1ec), `..._preto` (#232629), `..._marrom` (#7b4a2c) e `..._azul` (#2b5fa8) |

### Parâmetros novos da família (padrão inalterado nos projetos antigos)

- `alavancaCor` (enum): `vermelho` (padrão), `preto` ou `cinza`.
- `alavancaPosicao` (enum): `desligada` (padrão) ou `ligada`.
- `dpsFalha` (booleano, padrão falso): troca a janela do DPS de verde para vermelha.
- `fase` (enum): `R` (padrão, vermelho), `S_branco`, `S_preto`, `T_marrom` ou `T_azul`.

### Notas por critério (0 a 10, meta mínima 8 em forma e cor)

| Critério | Nota | Justificativa |
|---|---:|---|
| Forma — silhueta frontal e lateral | 9 | Disjuntor com degrau frontal, alavanca saliente por polo e garra traseira; DR mais largo e com bloco central; DPS com bloco frontal mais estreito; geral em caixa moldada com alavanca larga; perfis laterais seguem as cotas típicas (83/90/100 × 70 mm) e a largura de 18 mm por polo. |
| Cor por peça (id do material) | 9 | Corpo, alavanca, etiqueta, botão, janela de indicação, bornes em latão, janela/fenda, garra, trilho, pente de cobre, neutro azul, terra verde com faixas amarelas e fases coloridas usam ids do catálogo único, conferidos por teste com cores literais. O texto impresso é representado por etiqueta fina com o conteúdo no nome do corpo. |
| Bornes e alavancas | 9 | Bornes de latão com janela quadrada e fenda em cruz por polo em cima e embaixo, com posições x = `(p + 0,5) × 18 mm` e z de topo/base documentadas; alavancas por polo no disjuntor e únicas no DR/geral, com posição desligada/ligada por parâmetro e barra de acoplamento em 2P/3P. |
| Interior e acessórios | 9 | Trilho com dois rasgos longos, barramento pente de cobre, barramentos de neutro e terra listrado, terminais de latão com parafusos e terminais de fase coloridos por parâmetro; tudo condicional à porta aberta ou `mostrarInterior`. |
| Desempenho e fluidez | 9 | Um quadro de 54 módulos abertos resolve em cerca de dezenas de ms; 100 quadros fechados não constroem módulos nem interior; mover, selecionar ou inserir um não recalcula os outros. Teste novo em `modulosDinVisualFluidez.test.ts` cobre todas as ferramentas do Modificar com cenário de 100 quadros e teto de tempo folgado. |
| Medidas e documentação | 9 | Tabela item real × modelo com silhueta, cores, posição de bornes/alavanca e parâmetros; teste `modulosDinVisual.test.ts` confere largura por polo, altura, profundidade (inclusive ±5 % do conjunto), alavanca, bornes em cima/embaixo e cor de cada peça pelo id do material. |

### Testes novos desta ficha

- `packages/engine/src/componentes/modulosDinVisual.test.ts`: medidas do corpo principal e do conjunto (±5 %), alavanca por
  polo, barra de acoplamento, bornes de latão em cima/embaixo, parâmetros de cor/posição da alavanca, janela do DPS,
  reserva/contator/relé/tomada DIN, trilho com rasgos, barramento pente, neutro, terra listrado, terminais e fases.
- `packages/tools/src/modulosDinVisualFluidez.test.ts`: cenário de 100 quadros com 54 módulos variados (primeiro aberto),
  contagem de recálculos e cobertura de mover, copiar, rotacionar, espelhar, matriz, alinhar, colar, colar alinhado,
  colar em níveis e excluir, com desfazer/refazer e teto de tempo folgado.

## Trilhos distribuídos e barramentos em lista por lado (ficha elet-quadro-trilhos2)

Referência visual: fotos locais de barramento de neutro/terra com isoladores e de quadro de distribuição com o interior aberto.
Todas as medidas continuam sendo **valores típicos de mercado (conferir)**, editáveis por instância; a geometria nova fica em
arquivos próprios (`quadroTrilhosDistribuicao.ts`, `quadroBarramentosPosicao.ts` e `quadroBarramentosCorpos.ts`).

| Critério | Item real (fotos de referência locais) | Modelo | Observação |
|---|---|---|---|
| Altura dos trilhos | Fileiras distribuídas na altura útil, com margem de topo, faixa de base para barramentos/bornes e canaletas entre fileiras | `trilhosPadraoDoQuadro`/`trilhosDistribuidosDoQuadro`: margem de topo de 30 mm na envoltória, faixa de base de 80 mm e módulo de referência de 100 mm; alturas iguais entre si, do mais alto ao mais baixo | 12, 24, 36 e 54 módulos ficam equilibrados; o padrão antigo `A − 70`, `A − 190`… vira distribuição na leitura, sem perder ligações |
| Edição vertical do trilho | Trilho preso ao espelho, sem encostar no vizinho e mantendo o módulo e a folga dos bornes | `validarPosicaoVerticalDoTrilho` e `limitesVerticaisDoTrilho`: eixo entre `margem + 50 mm` e `A − margem − 50 mm`, distância mínima de 100 mm entre eixos e sem atravessar vizinhos | Arrasto na vista 2D, setas do teclado, campo do painel e botões usam os mesmos limites; módulos e recortes acompanham a altura do trilho |
| Lista de barramentos | Vários barramentos de neutro, terra, fases, ponte/equipotencial e genérico, comprimentos conforme o número de terminais | `Component.barramentosQuadro` persistente; `terminal` de 4 a 36 e comprimento `n × 12 mm`; tipos `neutro`, `terra`, `faseR`, `faseS`, `faseT`, `ponte` e `outro` | O quadro novo nasce com 1 neutro à esquerda e 1 terra à direita na base; o usuário adiciona, remove, move e duplica |
| Lado, orientação e distância | Barramento no topo, na base, nas laterais ou livre no espelho | `lado`: `topo`/`base` (horizontal), `esquerda`/`direita` (vertical), `livre` (x/z em mm, orientação escolhida); `distanciaMm` editável da borda; `distanciaEspelhoMm` editável no fundo | `xMm`/`zMm` também aceitam posição livre antiga; campos hero da ficha anterior continuam aceitos |
| Montagem e materiais | Sobre isoladores no fundo, clipado no trilho ou fixado na lateral; cores por função e latão nos terminais | `montagem`: `fundo`, `trilho` e `lateral`; material automático do catálogo único: neutro `comp_barramento_neutro_azul_claro`, terra `comp_barramento_terra_verde` com faixas `comp_barramento_terra_faixa_amarela`, fases `comp_terminal_fase_vermelho`/`branco`/`marrom`, ponte `comp_cobre_barramento_pente`, genérico `comp_latao` ou cor escolhida do catálogo | Terminais, parafusos de cabeça fenda, isoladores de apoio e etiqueta N/PE/R/S/T/P/O em `quadroBarramentosCorpos.ts`; a validação recusa cor fora do catálogo único |
| Pontos de ligação | Cada terminal do barramento é um ponto de ligação | `bus_<id>_t<n>` e `bus_<id>_entrada`, com posição calculada pelo lado e pela montagem; ids legados `bar_` são reescritos na leitura | Validação de colisão com módulos, trilhos, entradas e outro barramento; recusa sair do espelho; ponte/equipotencial deve ligar dois barramentos |
| Ligação automática | Neutro e terra dos módulos vão ao barramento mais próximo com terminal livre; ponte liga dois barramentos | `ligarAutomaticamenteQuadro` escolhe entre os barramentos da lista pelo centro mais próximo e aloca terminais com limite de condutores; fase usa os barramentos de fase existentes; ponte prefere dois barramentos de terra | Projetos antigos sem lista são convertidos em 1 neutro + 1 terra nas posições antigas; listas anteriores têm `fase`/`equipotencial` e `bar_` normalizados |
| Painel, persistência e histórico | Seção "Barramentos" na aba de montagem | `QuadroBarramentosSecao` só com kit e classes em `quadroPropriedades.css`, textos nos sete idiomas em `quadroTrilhos2.ts`; comandos com desfazer; clonagem copia a lista; IFC publica `BarramentosQuadroJSON`/`TrilhosQuadroJSON` só com dados do quadro | Lista de materiais traz cada tipo e número de terminais; 2D e 3D leem a mesma lista; cache por conteúdo inclui listas e alturas |

## Fluxo dos circuitos: item real × modelo (ficha elet-quadro-fluxo)

Referência visual: fotos locais de quadro de embutir 12/24, quadro de sobrepor, interior aberto com disjuntores, disjuntor
monopolar/bipolar/tripolar, DR, DPS, geral em caixa moldada e barramento de neutro/terra (pastas `quadro-*`,
`disjuntor-*`, `dr-*`, `dps` e `disjuntor-geral-*` do acervo de referências). As fotos são frontais ou em perspectiva e não
trazem cotas: as medidas continuam sendo **valores típicos de mercado (conferir)** e os parâmetros de seção, cor e
diâmetro são editáveis. A geometria é própria, paramétrica e local à família do quadro; sem marca, empresa, norma ou
programa de terceiros em código, texto ou documento.

| Critério | Item real (fotos locais de referência) | Modelo | Observação |
|---|---|---|---|
| Borne inferior do módulo | Disjuntores DIN com borne de parafuso na base, alinhado ao centro de cada polo | `borne_saida_<id>` (`PontoNomeadoQuadro.circuitoId`), posição no centro da largura do módulo, base do corpo, direção `(0, 0, −1)`, diâmetro típico do cabo do polo | `bornesInferioresComCircuito`/`pontosDeSaidaDosModulos`; cada módulo com circuito atribuído tem o borne nomeado, também no layout dos bornes |
| Cabo interno (fase, neutro, terra) | Condutores isolados coloridos saindo do borne inferior até os knockouts de entrada, passando ao lado dos módulos; fase vermelha/preta, neutro azul-claro, terra verde-amarelo | Três tubos finos por circuito (`qfluxo_int_<circuito>_fase`, `_neutro`, `_terra`): material do catálogo único por cor, diâmetro externo típico por seção (`diametroExternoDoFio`), rota ortogonal pelo roteador do plano do espelho, do borne até a entrada escolhida | Seção sugerida pela corrente do módulo (`secaoSugeridaDoFio`; tabela típica 1,5 a 50 mm²), diâmetro de isolamento típico (2,2 a 13,5 mm); cores padrão vermelho/azul/verde-amarelo (`corDoFioQuadro`) e editáveis na configuração da fiação |
| Escolha da entrada de eletroduto | Entradas no topo e na base do quadro, seis em cada lado no quadro de 12 posições; o eletroduto chega pelo lado em que está o ponto | `entradasDeEletrodutoDoQuadro`: 12 entradas `a`–`l` com lado, posição local e DN do tipo (20/25/32 mm); escolha automática pelo lado do destino (topo se o primeiro ponto está acima do centro do quadro, base se abaixo), desempatando pela menor distância horizontal em X local | `CircuitoEletrico.entradaQuadroId` (campo aditivo) guarda a escolha manual; vazio volta à automática. A opção manual aceita qualquer entrada existente, mesmo fora do lado do destino |
| Entrada ocupada ou insuficiente | O eletroduto ocupa o knockout; caixa de passagem/hole de bitola menor não recebe o feixe de condutores | Avisos `quadro-fluxo-entrada-ocupada` e `quadro-fluxo-entrada-insuficiente` com `diametroNecessarioMm`/`dnNecessario` e mensagem com o diâmetro necessário | Necessidade calculada pelo feixe de 3 condutores (fase, neutro, terra) com ocupação típica de 40 % e tabela de DN interno típico (DN 20 = 21 mm, 25 = 27,6, 32 = 35, 40 = 44,4, 50 = 54, 63 = 66 mm): 16 A → 2,5 mm² / DN 20; 50 A → 16 mm² / DN 25; 63 A → 25 mm² / DN 32. Entrada já tomada por outro circuito (alocação) ou ligada a uma rede que não alcança o ponto gera aviso de ocupada |
| Trajeto externo até o primeiro ponto | Eletrodutos e caixas já lançados no projeto, do quadro até a caixa/ponto | `resolverFluxoDoQuadro`/`resolverFluxoDoCircuito`: caminho pelas ligações existentes (`Component.ligacoes` e vínculo lógico `caixaId`), sem inventar trecho; `trajetoExterno` em metros no mundo do ponto de entrada até o primeiro ponto do circuito; `componentesRede` lista os eletrodutos/conexões/caixas percorridos | Sem ligação existente o fluxo fica `semCaminho: true` com aviso e sem trajeto externo; o cabo interno continua desenhado. O trajeto 3D usa três tubos externos (`qfluxo_ext_<circuito>_fase/_neutro/_terra`) nas mesmas cores e materiais, ligeiramente afastados 3 mm para leitura |
| Visibilidade | Condutores e interior só são vistos com a porta/espelho abertos (ou opção de mostrar a fiação); quadro fechado mostra só a casca | Corpos `qfluxo_*` só são gerados com o interior aberto (`mostrarInterior` ou `anguloPorta > 0`) e `mostrarFiacao` ligada; com o quadro fechado ou a opção desligada a lista de corpos é vazia | Mesmo critério do interior condicional: quadro fechado não constrói módulos, trilhos, barramentos nem fluxo; `mostrarFiacao` padrão continua ligado, e o fluxo respeita o desligamento |
| Seleção de disjuntor e de circuito | Selecionar um disjuntor identifica o circuito inteiro; selecionar um circuito aponta o disjuntor no quadro | `destaqueDoDisjuntor(p, quadroId, moduloId)` devolve circuitos, pontos e rede do trajeto; `destaqueDoCircuito(p, circuitoId, quadroId?)` devolve o módulo/disjuntor e os elementos do circuito; `destaquesDoFluxoSelecionado` (planta) e `idsDoDestaqueDeFluxo` (3D) pintam pontos, eletrodutos, caixas e o trajeto externo; a vista frontal do quadro realça o módulo selecionado/destacado | Seleção de circuito na lista de circuitos e seleção de módulo no painel do quadro atualizam `circuitoDestaque`/`moduloDestaque` (sessão, fora do arquivo); a lista de circuitos aceita seleção pelo cabeçalho do cartão |
| Painel e textos | Etiquetas e avisos legíveis em qualquer idioma | Seção "Fluxo dos circuitos" (`QuadroFluxoSecao`) com lista de circuitos, borne, entrada escolhida (automática/manual), DN necessário, avisos traduzidos e botão de seleção; só controles do kit e CSS em `quadroFluxo.css` | Textos novos nos sete idiomas (`pt`, `en`, `es`, `de`, `fr`, `it`, `pl`) em `quadroFluxo031.ts` |
| Cache e desempenho | Projeto com muitos circuitos e pontos continua respondendo na hora | Cache por circuito (`resolverFluxoDoQuadro`): assinatura inclui o módulo/disjuntor, os pontos do circuito, a alocação de entradas e a rede física fora dos pontos; mover um ponto do circuito ou alterar seu módulo invalida só ele | Teste `quadroFluxo.test.ts`: 60 circuitos e 500 pontos, primeira resolução em centenas de ms (teto de 8 s), segunda resolução 60 acertos e 0 cálculos, mover um ponto/alterar um módulo 1 cálculo e 59 acertos; `corposDoFluxoDoQuadro` não constrói nada em quadro fechado e `quadroFluxoModificarFluidez.test.ts` cobre as ferramentas do Modificar com contagem de recálculos |

### Testes desta ficha

- `packages/model/src/quadroFluxo.test.ts`: bornes nomeados, entrada automática por lado, escolha manual, avisos de entrada
  ocupada e insuficiente com diâmetro necessário, destaque de disjuntor/circuito, entradas da família e cache com 60
  circuitos/500 pontos (contagem de cálculos, acertos e invalidações).
- `packages/engine/src/componentes/quadroFluxo3d.test.ts`: corpos 3D do fluxo condicionais ao interior aberto e a
  `mostrarFiacao`, cabos coloridos por fase/neutro/terra do borne à entrada e trajeto externo pelas ligações existentes.
- `packages/tools/src/quadroFluxoModificarFluidez.test.ts`: cenário grande com quadros/circuitos, contagem de recálculos e
  cobertura das ferramentas do Modificar, com teto de tempo folgado.
- `packages/render/src/plan/planCircuitosFluxo.test.ts`: realce do fluxo selecionado na planta (ponto, eletroduto e
  trajeto externo) e seleção do módulo/circuito.
- `apps/web/src/ui/QuadroFluxo.render.test.tsx` e `apps/web/src/editor/i18n/areas/quadroFluxo031.test.ts`: painel do fluxo
  com kit, escolha manual de entrada, avisos e textos nos sete idiomas.
