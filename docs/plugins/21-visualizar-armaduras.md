# Visualizar armaduras no 3D (visualização nativa)

Estado: **existe** na UI nativa (`apps/web/src/editor/armadurasVisiveis.ts`, `ArmadurasHud.tsx`,
`ArmadurasResumoLinha.tsx`) e no render (`packages/render/src/model3d/armaduraOverlay.ts`, `scene3d.ts`). Não depende
de plugin nem grava nada no projeto/documento; é só visualização.

## Como ativar

1. Defina as regras de armadura no **Editar tipo** dos elementos estruturais (seção **Armadura**; em parede, piso e
   laje o tipo precisa estar marcado como **Elemento estrutural** — ver `19-estrutura-armaduras.md` e
   `20-armaduras-ui.md`).
2. Na aba **Estrutura ▸ Armadura**, use:
   - **Mostrar armaduras** — liga a visualização em **sobreposição** (padrão): as barras aparecem por cima do modelo
     normal. Ligado, o botão fica pressionado e muda para **Ocultar armaduras**; clicar desliga.
   - **Isolar armaduras** — alterna **isolar**: mostra só as barras no viewport 3D, ocultando temporariamente a
     geometria normal do modelo (paredes, pilares, vigas, pisos, lajes, níveis, grade, realces e sobreposições de
     plugins). Clicar de novo volta para **sobrepor**. A partir de desligado, o primeiro clique liga direto em isolar.
3. O mesmo modo global vale para o viewport 3D e para as **vistas de corte/elevação 2D** (ver
   `22-armaduras-cortes.md`); a planta baixa não desenha armaduras. O modo fica guardado em `localStorage`
   (`hestia.armaduras.modo`, preferência de sessão/navegador).

## O que aparece

- No **viewport 3D**, `gerarArmaduraEstrutural` (modelo) é chamada para todos os elementos estruturais do projeto com
  tipo armado: pilar, viga, sapata e parede/piso/laje com `estrutural: true` e regras. As polilinhas das barras
  (incluindo dobras/ganchos densificados pelo modelo) viram **vergalhões sólidos**: um cilindro por segmento com raio
  real `bitolaMm / 2000` m (diâmetro em mm → raio em metros) e uma **esfera de junta** em cada vértice para fechar
  dobras, ganchos e pontas sem fresta. Tudo é desenhado em `InstancedMesh` (um de cilindros e um de juntas por papel
  presente, com a matriz da instância carregando posição/rotação/comprimento/raio — várias bitolas no mesmo papel usam a
  mesma malha com escala por instância), com 8 lados radiais no cilindro e esfera 6×4.
- **Cores por papel** (`CORES_PAPEL_ARMADURA`):
  - longitudinal `#e11d48`
  - estribo `#f59e0b`
  - malha `#10b981`
  - conector `#8b5cf6`
  - borda `#3b82f6`
  - arranque `#06b6d4`
  - abertura `#ec4899`
  - pele `#a3e635`
- **Material e profundidade** (decisão de render): `MeshStandardMaterial` iluminado por papel (`roughness: 0.45`,
  `metalness: 0.35`, leve emissivo da própria cor, opaco), reunido num mapa reutilizado entre cilindros e juntas do
  mesmo papel. Em **sobrepor** (raio-X sobre o concreto, que é superfície opaca e esconderia as barras internas) usa
  `depthTest: false` + `depthWrite: false`, `renderOrder = ORDEM_ARMADURAS` (26): as barras aparecem sólidas e
  iluminadas por cima do modelo sem poluir o depth buffer dos passes seguintes. Em **isolar** o modelo é ocultado só
  durante o quadro, então vale a profundidade normal (`depthTest: true` + `depthWrite: true`): as barras ocluem umas às
  outras como sólidos reais. A visibilidade do modelo/auxiliares é restaurada exatamente ao final do render.
- **HUD/legenda** no canto inferior esquerdo do 3D: modo atual, total de barras e kg, aviso de truncamento e legenda
  de cores/papéis presentes com contagem e peso.
- No **painel de propriedades** do elemento selecionado (pilar, viga, sapata, parede, piso, laje) aparece a linha
  **Armadura** com contagem de barras, peso total e peso por bitola (`Ømm`), lida de `gerarArmaduraEstrutural`. O
  tooltip detalha metros/peso por bitola e avisos de validação.

## Limites e garantias

- Teto de **20.000 barras** coletadas no projeto (`MAX_BARRAS_ARMADURA`); a conversão genérica aceita até
  **200.000 segmentos** (`MAX_SEGMENTOS_ARMADURA`, API `converterBarrasEmSegmentos`), mas a camada 3D sólida limita a
  **50.000 segmentos instanciados** (`MAX_SEGMENTOS_SOLIDOS`) e **70.000 juntas** (`MAX_JUNTAS_ARMADURA`) para
  controlar memória/triângulos de GPU; ao atingir, a camada trunca e marca `truncado` (o HUD mostra o aviso de
  truncamento da coleta de `MAX_BARRAS_ARMADURA`). Os limites podem ser reduzidos por opção
  (`atualizar(dados, { modo, maxSegmentos, maxJuntas })`) em testes/diagnóstico.
- A camada fica fora do grupo do modelo, com `userData.semPick = true` e sem faixas de picking: **não altera**
  picking/BVH/ID buffer, `bounds()`, enquadramento (`fit`) nem `exportarVetores()`. Em **isolar**, a ocultação é
  temporária apenas durante o render e restaura a visibilidade anterior de cada grupo (inclusive objetos que já
  estavam ocultos); o mapa de sombra é marcado como sujo ao entrar/sair.
- Nenhum comando é gravado no histórico (não suja o projeto e não entra no desfazer). Desligar, limpar ou trocar de
  projeto remove a camada e libera geometrias/materiais; a coleta é memoizada por identidade do projeto.
- Em isolar não há contorno fantasma do modelo (só as barras ficam visíveis). Armaduras geradas por plugins via
  `view.overlay` continuam sendo o overlay de plugin (`docs/plugins/15-overlay.md`), separado desta camada nativa.

## Testes

- `packages/render/src/model3d/armaduraOverlay.test.ts` (13 testes) — coleta/limites, conversão barra→segmento com
  bitola por segmento/junta e raio real, camada Three.js sem WebGL (`InstancedMesh` de cilindros e esferas, escala
  `bitolaMm/2000`, cores, material padrão iluminado, modos de profundidade, truncamento/degenerados, dispose) e
  `ModelScene` (sobrepor/isolar, restauração exata e bounds/exportação inalterados).
- `apps/web/src/editor/armadurasVisiveis.test.ts` — alternância de modos e assinatura.
- `apps/web/src/ui/ribbon/armaduras.test.ts` — botões da aba Estrutura, estado pressionado e i18n nos 7 idiomas.
- `apps/web/src/ui/ArmaduraResumoLinha.test.tsx` — resumo de barras/peso por bitola do elemento selecionado.
- `npx vitest run ...` nesses arquivos + `npx tsc -p tsconfig.json --noEmit`.
