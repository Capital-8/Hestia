# Visualizar armaduras no 3D (visualização nativa)

Estado: **existe** na UI nativa (`apps/web/src/editor/armadurasVisiveis.ts`, `ArmadurasHud.tsx`,
`ArmadurasResumoLinha.tsx`) e no render (`packages/render/src/model3d/armaduraOverlay.ts`, `scene3d.ts`). Não depende
de plugin nem grava nada no projeto/documento; é só visualização.

## Como ativar

1. Defina as regras de armadura no **Editar tipo** dos elementos estruturais (seção **Armadura**; em parede, piso e
   laje o tipo precisa estar marcado como **Elemento estrutural** — ver `19-estrutura-armaduras.md` e
   `20-armaduras-ui.md`).
2. Na aba **Estrutura ▸ Armadura**, use:
   - **Mostrar armaduras** — liga a visualização em **sobreposição** (padrão): o estilo padrão do modelo é mantido,
     mas o preenchimento das superfícies fica quase transparente (opacidade `0.14`, arestas/cores/iluminação
     preservadas) para ver as barras dentro do concreto. Ligado, o botão fica pressionado e muda para **Ocultar
     armaduras**; clicar desliga e restaura exatamente a opacidade original.
   - **Isolar armaduras** — alterna **isolar**: mostra só as barras no viewport 3D, ocultando temporariamente a
     geometria normal do modelo (paredes, pilares, vigas, pisos, lajes, níveis, grade, realces e sobreposições de
     plugins). Clicar de novo volta para **sobrepor**. A partir de desligado, o primeiro clique liga direto em isolar.
3. O mesmo modo global vale para o viewport 3D e para as **vistas de corte/elevação 2D** (ver
   `22-armaduras-cortes.md`); a planta baixa não desenha armaduras. O modo fica guardado em `localStorage`
   (`hestia.armaduras.modo`, preferência de sessão/navegador).

## O que aparece

- No **viewport 3D**, `gerarArmaduraEstrutural` (modelo) é chamada para todos os elementos estruturais do projeto com
  tipo armado: pilar (4 faces `A/B/C/D`, cantos, camadas), viga (camadas explícitas e armadura de pele nas laterais),
  sapata e parede/piso/laje com `estrutural: true` e regras. As polilinhas das barras
  (incluindo dobras/ganchos densificados pelo modelo) viram **tubos sólidos contínuos**: uma `BufferGeometry` por
  papel e categoria de cor (um `Mesh` por grupo presente: p. ex. longitudinal de pilar e de viga são malhas/materiais
  separados), varrida ao longo do eixo da barra com seção circular de raio real
  `bitolaMm / 2000` m (diâmetro em mm → raio em metros), 8 lados radiais, normais radiais suaves, transporte paralelo
  do quadro nos vértices e tampas planas nas pontas. Os anéis consecutivos compartilham o vértice da dobra (sem
  esferas de junta): curvas/ganchos ficam contínuos, sem “bolinhas” e sem frestas. O caminho é simplificado só em
  trechos colineares; curvas densificadas permanecem.
- **Cores por papel e tipo de elemento** (`CORES_PAPEL_ARMADURA` + `COR_LONGITUDINAL_PILAR`):
  - longitudinal de **pilar** (barras verticais) `#2563eb` (azul — `COR_LONGITUDINAL_PILAR`, distingue da viga)
  - longitudinal de **viga** `#e11d48` (vermelho); longitudinal sem tipo (barra manual/API) mantém `#e11d48`
  - longitudinal de outro elemento sem categoria própria mantém `#e11d48`
  - estribo `#f59e0b`
  - malha `#10b981`
  - conector `#8b5cf6`
  - borda `#3b82f6`
  - arranque `#06b6d4`
  - abertura `#ec4899`
  - pele `#a3e635`
- A coleta (`coletarArmadurasDoProjeto`) copia o `elementoKind` do elemento dono em cada barra e agrega também
  `porGrupoCor` (`longitudinal:column` azul, `longitudinal:beam` vermelho, demais papéis inalterados); os campos
  legados (`porPapel`, `porBitola`, `totalBarras`, `papeisPresentes`, `truncado`) seguem compatíveis. Helpers de
  categoria/cor: `categoriaCorArmadura(papel, elementoKind)`, `corDaCategoriaArmadura(categoria)` e
  `corDoPapelArmadura(papel, mapa?, elementoKind)`.
- **Material e profundidade**: `MeshStandardMaterial` iluminado por grupo de cor (`roughness: 0.45`,
  `metalness: 0.35`, leve emissivo da própria cor, opaco), um material por papel/categoria de cor, `renderOrder = ORDEM_ARMADURAS` (26). A profundidade é
  sempre normal (`depthTest: true` + `depthWrite: true`), inclusive em **sobrepor**: as barras ocluem umas às outras
  como sólidos reais (um estribo atrás do longitudinal não aparece através dele). O efeito raio-X vem do
  **preenchimento translúcido do modelo**: em sobrepor o `ModelScene` reduz a opacidade dos materiais de malha do
  modelo para `OPACIDADE_MODELO_ARMADURAS = 0.14` (`transparent: true`, `depthWrite: false`), guardando os valores
  originais de cada material e preservando cor/estilo/arestas; o concreto translúcido tinge o que está atrás sem
  esconder as barras. Ao sair (`off`/`isolar`), ao desmontar níveis (`update`) ou em `dispose`, os materiais são
  restaurados exatamente; materiais novos criados numa remontagem com o modo ativo também recebem a translucidez. Em
  **isolar** o modelo é ocultado só durante o quadro e as barras ficam com oclusão sólida; a visibilidade do
  modelo/auxiliares é restaurada exatamente ao final do render.
- **HUD/legenda** no canto inferior esquerdo do 3D: modo atual, total de barras e kg, aviso de truncamento e legenda
  de cores/categorias presentes com contagem e peso. Quando há pilar e viga armados a legenda separa
  **Longitudinal (Pilar)** em azul (`#2563eb`) e **Longitudinal (Viga)** em vermelho (`#e11d48`), mantendo os demais
  papéis; o mesmo modo global vale para cortes/elevações 2D.
- No **painel de propriedades** do elemento selecionado (pilar, viga, sapata, parede, piso, laje) aparece a linha
  **Armadura** com contagem de barras, peso total e peso por bitola (`Ømm`), lida de `gerarArmaduraEstrutural`. O
  tooltip detalha metros/peso por bitola e avisos de validação.

## Limites e garantias

- Teto de **20.000 barras** coletadas no projeto (`MAX_BARRAS_ARMADURA`); a conversão genérica aceita até
  **200.000 segmentos** (`MAX_SEGMENTOS_ARMADURA`, API `converterBarrasEmSegmentos`, mantida para compatibilidade),
  mas a camada 3D de tubos limita a **50.000 segmentos** (`MAX_SEGMENTOS_SOLIDOS`) para controlar
  memória/triângulos de GPU; ao atingir, a camada trunca e marca `truncado` (o HUD mostra o aviso de truncamento da
  coleta de `MAX_BARRAS_ARMADURA`). `MAX_JUNTAS_ARMADURA`/`maxJuntas` seguem exportados/aceitos por compatibilidade,
  mas a geometria contínua não usa esferas de junta (`totalJuntas`/`juntasInstanciadas` = 0). Os limites podem ser
  reduzidos por opção (`atualizar(dados, { modo, maxSegmentos })`) em testes/diagnóstico.
- A camada fica fora do grupo do modelo, com `userData.semPick = true` e sem faixas de picking: **não altera**
  picking/BVH/ID buffer, `bounds()`, enquadramento (`fit`) nem `exportarVetores()`. Em **isolar**, a ocultação é
  temporária apenas durante o render e restaura a visibilidade anterior de cada grupo (inclusive objetos que já
  estavam ocultos); o mapa de sombra é marcado como sujo ao entrar/sair.
- Nenhum comando é gravado no histórico (não suja o projeto e não entra no desfazer). Desligar, limpar ou trocar de
  projeto remove a camada e libera geometrias/materiais; a coleta é memoizada por identidade do projeto.
- Em isolar não há contorno fantasma do modelo (só as barras ficam visíveis). Armaduras geradas por plugins via
  `view.overlay` continuam sendo o overlay de plugin (`docs/plugins/15-overlay.md`), separado desta camada nativa.

## Testes

- `packages/render/src/model3d/armaduraOverlay.test.ts` — coleta/limites, `elementoKind` e `porGrupoCor`, conversão
  barra→segmento com bitola/raio real, camada Three.js sem WebGL (`BufferGeometry` contínua por papel/categoria de
  cor, raio `bitolaMm/2000`, azul `#2563eb` do longitudinal de pilar vs vermelho `#e11d48` da viga em malhas e
  materiais distintos, barras manuais sem tipo mantêm o vermelho padrão, material iluminado, profundidade normal nos dois modos, curva sem esferas, truncamento/degenerados, dispose) e
  `ModelScene` (preenchimento translúcido em sobrepor/restauração exata, remontagem com modo ativo, isolar ocultando só
  no render e bounds/exportação inalterados).
- `apps/web/src/editor/armadurasVisiveis.test.ts` — alternância de modos e assinatura.
- `apps/web/src/ui/ribbon/armaduras.test.ts` — botões da aba Estrutura, estado pressionado e i18n nos 7 idiomas.
- `apps/web/src/ui/ArmaduraResumoLinha.test.tsx` — resumo de barras/peso por bitola do elemento selecionado.
- `npx vitest run ...` nesses arquivos + `npx tsc -p tsconfig.json --noEmit`.
