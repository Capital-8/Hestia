# Inventário D1: montagem de aninhados no 3D do editor de famílias

Base: branch `moveis/encaixe-027` (commit 00b909e3). Somente leitura; nenhum código alterado.
Convenção: **FATO** = lido no código (caminho:linha). **INF** = inferência a confirmar no teste da ficha. "Não existe" = verificado e ausente.
Unidades: `origem`, `valores` e `rotacao` do aninhado são mm (`Expr = string`); peças resolvidas e a cena 3D são em metros.

## 1. Como os aninhados aparecem no 3D

- FATO: `Aninhado` em `packages/model/src/familia/tipos.ts:137` (id, nome, familiaId, tipoId, valores, origem, rotacao, repetir, quando). `Expr = string` em `tipos.ts:30`.
- FATO: o motor ACHATA. `resolverFamilia` (`packages/engine/src/componentes/resolver.ts:223`) chama `resolverAninhados` em `resolver.ts:236-240` e soma as peças em `pecas`.
- FATO: `resolverAninhados` (`packages/engine/src/componentes/aninhados.ts:49`) e `resolverUm` (`aninhados.ts:112`) resolvem a filha, giram cada peça com `girarPeca` (`aninhadosGeometria.ts:82`) em torno da origem LOCAL da filha e transladam por `origem` (`aninhados.ts:152-156`).
- FATO: cada peça achatada recebe `id = "<a.id>/<peca.id>"` (com `repetir`: `"<a.id>[<i>]/<peca.id>"`) e `deAninhado: a.id` (`aninhados.ts:158`).
- FATO: `ResolucaoFamilia` (`packages/engine/src/componentes/pecas.ts:92`) é {pecas, ferragens, erros, env}. Não existe lista de aninhados resolvidos nem origem/rotação por aninhado no resultado. Só existe `deAninhado` por peça (`pecas.ts:61`).
- FATO, perdas: (a) `deAninhado` é sobrescrito pelo id do aninhado de topo, então netos perdem o id do filho direto (o caminho continua no `id`); (b) com `repetir` todas as instâncias têm o mesmo `deAninhado`, e a instância só aparece no prefixo `a[i]` do `id`; (c) ferragens da filha NÃO sobem (`resolver.ts:236-240` copia só `pecas` e `erros`); (d) `env` da filha não sobe.
- Onde entraria uma estrutura nova, se fosse preciso: em `resolverAninhados` (`aninhados.ts:158`), com campos no `PecaResolvida` (`pecas.ts:33`), ou como lista `aninhados` ao lado de `pecas` em `ResolucaoFamilia`. Para D1b e D1c NÃO é necessário: o id já traz a instância (ver §5).

## 2. Picking e seleção no 3D hoje

- FATO: as peças de aninhado JÁ são clicáveis. `FamilyEditor.tsx:121` passa `res.pecas` (inclui aninhados) a `Familia3D`; `visualizador.ts:114` (`definirPecas`) cria um mesh por peça; o clique (`visualizador.ts:441-447`) devolve o índice e `Familia3D.tsx:232-236` grava `sel = peca.id` (formato "a/peca").
- FATO: `pecaSob` (`visualizador.ts:361`) faz o raio nos meshes. Vão (`vaosOverlay.ts:312` `clicarVao`) só entra se nenhuma peça estiver sob o ponteiro (`visualizador.ts:441-447`).
- FATO store (`apps/web/src/ui/familia/familiaStore.ts`): `sel` (linha 42, id de peça), `aninhadoEmEdicao` (52, diálogo, NÃO é seleção), `ferramenta` (58), `modo3d` (59), `vaoSel` (60), `hoverVao` (61). Não existe campo de seleção de aninhado.
- ARMADILHA, FATO: o listener de `ligar` (`familiaStore.ts:116`) zera `sel` a cada mudança do histórico se o id não estiver em `h.atual.pecas` (peças próprias). O id "a/peca" nunca está lá, então a seleção de peça de aninhado some no primeiro `exec`. `FamiliaPecaAcoes.tsx:42` e `FamiliaPaineis.tsx:152` também só acham peças próprias; o painel mostra as "repetidas" de `res.pecas` (`FamiliaPaineis.tsx:153`).
- FATO realce: `visualizador.ts:149` `selecionar(indice)` aceita UM índice; `aplicarSelecao` (`visualizador.ts:338`) compara `indice === this.selecionada`. Realçar um grupo exige um conjunto.
- FATO teclado: `FamilyEditor.tsx:56-72` usa Esc, `h` e `v`. Tab não é usado no editor de família.
- Proposta (D1b): campo `aninhadosSel: string[]` (multi, para o D2b) e ação `selecionarAninhado(id, somar)` no store; no `onSel` (`Familia3D.tsx:232`) mapear a peça para `deAninhado`; limpar `aninhadosSel` no listener (`familiaStore.ts:116`) se o id sumir; realce por método novo `definirRealceGrupo(indices)` no visualizador, sem mudar `selecionar()`.

## 3. Gizmo do projeto: o que reaproveitar

- FATO, reaproveitável como está: `GizmoComponente3D` (`packages/render/src/model3d/gizmoComponente3d.ts:63`) depende só de `three` e do tipo `Id` (`gizmoComponenteTipos.ts`). API: `atualizar(alvo, cameraPos?, modo)` (`gizmoComponente3d.ts:128`), `pick(camera, ndc)` (`:281`), `definirHover` (`:119`), `destruir` (`:312`). Modos: `ModoGizmoComponente` = 'mover' | 'redimensionar' (`gizmoComponenteTipos.ts:6`).
- FATO, entrada: `AlvoComponente3D` (`gizmoComponenteTipos.ts`): id, x, y, z, rotation, mirrored, caixa em metros, editavelL/A/P, Lmm/Amm/Pmm.
- FATO, puro e reaproveitável em `apps/web/src/ui/viewport/gizmoComponenteOps.ts`: `eixoDoGizmo(alvo, alca)` (`:155`, usa só rotation e mirrored), `deslocamentoGizmoNoEixoM` (`:176`), `calcularRotacaoGizmo` (`:56`), `compensarPosicaoAoAlterarMedida` (`:234`). FATO, puro: `pontoNoPlanoHorizontal` (`apps/web/src/ui/viewport/planoHorizontal.ts:13`, só câmera e ndc).
- FATO, ACOPLADO ao projeto:
  1. `alvoComponente3D(p: Project, id)` (`gizmoComponenteOps.ts:22`) usa `isComponent`, `levelElevation`, `caixaLocalDoComponente` e `resolverComponente`. Para aninhado é preciso uma função nova (D1c-a).
  2. `limitesParametroComponente` (`:142`), `calcularNovaMedidaGizmoMm`, `snapProfundidadeNoVizinho` (`:253`, usa `Corpo` do engine) e `alinharFrenteEProfundidade` (`:323`) valem só para componente do projeto.
  3. O arrasto é INLINE em `apps/web/src/ui/ViewportCanvas.tsx`: pick e armar em `:1146-1190` (interface `ArrastoGizmo3D` em `:111`, ref `gizmoDrag` em `:779`); aplicação em `:1342-1440` por `editor.store.transaction` + `updateComponent`; Esc em `:859-861`. Não é função reutilizável.
  4. `pontoNoMelhorPlanoDoEixo` (`ViewportCanvas.tsx:134-150`), o plano do arrasto por eixo, NÃO é exportada. Precisa ser extraída (D1c-b).
  5. `apps/web/src/ui/viewport/arrastoComponente3d.ts` importa `editor` (`:6`). `ndcDoPonto` (`:35`) é puro, mas o arquivo puxa o store do projeto: não importar dele na família; mover o helper.
  6. `apps/web/src/editor/modoGizmo.ts`: `useModoGizmo` (`:17`) é preso à seleção do projeto (`sincronizarModoGizmo`, `:34`). Reusar só `outroModoGizmo` (`:19`) e `chaveDicaGizmo` (`:24`). A família precisa do próprio campo de modo.
  7. Unidades: a cena da família está em metros e `origem` em mm. Converter antes de montar o `AlvoComponente3D`.
- Montagem na família: `VisualizadorFamilia` (`packages/render/src/familia/visualizador.ts:42`) NÃO tem `GizmoComponente3D`. O pick do gizmo precisa vir ANTES de `pecaSob`, como no projeto (`ViewportCanvas.tsx:1146`: gizmo primeiro). Hoje o pointerdown só guarda `inicioToque` (`visualizador.ts:394`); a seleção fica em `aoPointerUp` (`:419`).

## 4. Gravar o deslocamento de um aninhado

- FATO: `editarAninhado(f, id, patch)` (`packages/model/src/familia/edicaoAninhados.ts:47`) troca a `origem` inteira (`patch.origem`) sem validar a fórmula. Devolve `null` (ok) ou o motivo em português. Já é usada em `apps/web/src/ui/familia/FamiliaAninhado.tsx:64`. Irmãs: `adicionarAninhado` (`:30`) e `excluirAninhado` (`:88`).
- FATO: `NUMERO_LITERAL` (`edicaoAninhados.ts:11`) NÃO é exportado. Para saber se uma fórmula é número puro, usar `referencias(parse(src))` (`packages/model/src/familia/expressao.ts:233` e `:95`): vazio = sem parâmetros. `tentar(src, env)` (`expressao.ts:306`) avalia.
- FATO passo de desfazer: `useFamilia.getState().executar(rotulo, receita)` (`familiaStore.ts:155`) chama `historico.exec` (`packages/model/src/familia/historico.ts:69`). Um `exec` que altera cria um passo; sem alteração não cria (`historico.ts:69-80`). Se a receita lançar (ou devolver motivo), o estado não muda. `agrupar` (`historico.ts:90`) junta vários `exec` em um passo. `executarPeca` (`apps/web/src/ui/familia/familiaPecaAviso.ts`) mostra a recusa na faixa.
- FATO: o store NÃO tem "sessão" como o projeto (`sessao` em `arrastoComponente3d.ts` e `ViewportCanvas.tsx`). Gravar a cada movimento geraria N passos.
- REGRA PROPOSTA (D1c-d, `packages/model/src/familia/origemAninhado.ts`, arquivo novo):
  - Durante o arrasto: só PREVIEW (transladar os meshes do grupo no visualizador, sem histórico). Esc descarta. Soltar = UM `executar('Mover módulo aninhado', …)`.
  - Por eixo com dx ≠ 0, arredondado a 1 mm (Shift = 0,1 mm; mesma convenção de `ViewportCanvas.tsx:1370-1380`, passo 10 mm / 1 mm):
    - origem numérica pura: gravar `mm3(valor + dx)` como texto.
    - origem com parâmetros: MANTER a fórmula e somar: `(<orig>) + <dx>` (dx negativo: `(<orig>) - <|dx|>`). Não reescrever a fórmula nem tocar nos parâmetros: o deslocamento vira um offset fixo.
    - INF: a gramática aceita `+`/`-` binários com parênteses; confirmar com `tentar` no teste.
  - Recusa de `editarAninhado` (id inexistente): `executar` devolve o motivo e nada muda.
  - `repetir` (`aninhados.ts:112-160`): a MESMA `origem` vale para todas as instâncias (a fórmula pode usar `i`). Mover move TODAS. Decidir e avisar na faixa de status.
  - Formatação: não usar `.toFixed(` na UI; `scripts/check-units.mjs` bloqueia.

## 5. Caixa local (mm) de cada aninhado

- Não existe função por aninhado. `caixaDoComponente` (`packages/engine/src/componentes/instancia.ts:155`) recebe `Project` e não serve.
- Proposta: `caixaMmDoAninhado(pecas: PecaResolvida[], aninhadoId): CaixaMm | null` (tipo `CaixaMm` em `packages/model/src/familia/alinharAninhados.ts:8`). Filtra por `deAninhado === aninhadoId` e pela instância (id começa com `a.id + '/'` ou `a.id + '['`). Bbox de `origem` a `origem + extensao` (mesma lógica de `packages/engine/src/componentes/encaixeProjeto.ts:10-26`, que ignora `vazio` na linha 16), convertida de m para mm. Fonte: `resolucaoCorrente().pecas` (`familiaStore.ts:227`).
- FATO: essa caixa JÁ inclui rotação e origem do pai (`aninhados.ts:152-160`). Não recalcular.
- Riscos:
  - Rotação de 90°: gira em torno da origem LOCAL do filho (`aninhadosGeometria.ts:82`). A caixa troca L por P, não só muda de lugar.
  - `repetir`: uma caixa por instância; o gizmo usa a união (INF: confirmar a regra desejada).
  - `quando` falso: nenhuma peça, logo `null` (sem gizmo).
  - `extensao` é a caixa da peça. Para peça com `contorno` (`pecas.ts`), a caixa é retangular, não o contorno (INF: confirmar em teste).
  - Peças `vazio`: decidir se entram (o encaixe do projeto ignora).

## 6. Plano de fichas (Haiku)

Pré-requisito F0 (model, puro): `packages/model/src/familia/origemAninhado.ts` com `deslocarOrigemAninhado(origem: [Expr, Expr, Expr], eixo: 0 | 1 | 2, dMm: number): Expr`. Testes: literal, fórmula com parâmetro, dx zero (sem patch), negativo, id inexistente.

Ordem: F0 → D1b → D1c-a → D1c-b (independente, pode ir em paralelo) → D1c-c1 → D1c-c2 → D1c-d → D1c-e → D2b.

**D1b: aninhados selecionáveis (sem gizmo)**
- Criar: `apps/web/src/ui/familia/familiaAninhadoSel.ts` (`aninhadoDaPeca(p): string | null` ← `deAninhado`; `instanciaDaPeca(id)` ← prefixo até '/'; `indicesDoGrupo(pecas, aninhadoId): number[]`) e teste `familiaAninhadoSel.test.ts`.
- Editar: `familiaStore.ts` (campo `aninhadosSel`, ação `selecionarAninhado`; limpar no listener, linha 116; limpar em `selecionarPeca`, linha 182, e em `novaFamilia`, linha 183); `Familia3D.tsx:232-236` (mapear o clique); `packages/render/src/familia/visualizador.ts` (`definirRealceGrupo(indices)`, usando conjunto em `aplicarSelecao`, `:338`).
- Testes: as três funções puras; store (seleção some após `exec`). Sem teste de WebGL.
- Risco principal: `sel` (peça) e `aninhadosSel` brigando; peças escondidas por `detalhe`/`portas` (`pecaVisivel` em `visualizador.ts`) não devem ser realçadas.

**D1c-a: alvo do gizmo para aninhado (puro)**
- Criar: `apps/web/src/ui/familia/aninhadoGizmo.ts` com `alvoGizmoDoAninhado(caixaMm: CaixaMm, id: string): AlvoComponente3D` (mm → m; x=y=z=0; rotation 0; mirrored false; editavelL/A/P false).
- Testes: conversão de unidade, caixa válida. Risco: confirmar que 'redimensionar' fica desligado para aninhado (fora da D1c).

**D1c-b: extrair helpers do ViewportCanvas (sem mudança de comportamento)**
- Mover `pontoNoMelhorPlanoDoEixo` (`ViewportCanvas.tsx:134-150`) para `apps/web/src/ui/viewport/planoEixo.ts`; `ViewportCanvas` importa de lá. Mover `ndcDoPonto` (`arrastoComponente3d.ts:35`) para `planoHorizontal.ts` e reexportar de `arrastoComponente3d.ts`.
- Testes: plano contém o eixo; eixo paralelo à câmera retorna null. Risco: regressão no arrasto do projeto; rodar só os testes de `apps/web/src/ui/viewport`.

**D1c-c1: gizmo montado no visualizador da família (só Mover)**
- Editar: `packages/render/src/familia/visualizador.ts` (instância de `GizmoComponente3D` na raiz; `definirGizmo(alvo | null)`; `pickGizmo(clientX, clientY)` com hover; pick antes de `pecaSob`); `Familia3D.tsx` (passar o alvo do aninhado selecionado).
- Testes: typecheck e teste da função de alvo (D1c-a). Risco: `materialGizmo` usa `depthTest: false` (`gizmoComponente3d.ts:40-47`): o gizmo fica sempre visível e pode cobrir peças.

**D1c-c2: arrasto em preview (sem histórico)**
- Editar: `visualizador.ts` (pointerdown/move/up do gizmo; transladar `mesh.position` das peças do grupo; evento `aoArrastarAninhado(fase, deltaMm)` com fases 'mover' | 'fim' | 'cancelar'; Esc cancela).
- Testes: cálculo do delta com `deslocamentoGizmoNoEixoM` (reaproveitado). Risco: `mesh.position` deslocado precisa coincidir com a geometria; a explosão já usa esse truque (`deslocamentoDeExplosao` em `definirPecas`). Confirmar.

**D1c-d: gravar o deslocamento (um passo de desfazer)**
- Editar: `Familia3D.tsx`: no fim do arrasto, `executarPeca('Mover módulo aninhado', (f) => editarAninhado(f, id, { origem: deslocarOrigemAninhado(...) }))`.
- Testes: F0 cobre a regra; teste de store: um arrasto = um desfazer.
- Risco: fórmula com parâmetro acumula `+ dx` a cada arrasto. É o esperado; documentar.

**D1c-e: encaixe e guias**
- Criar: função pura que chama `encaixarAninhado(movel, vizinhos, limiar)` (`packages/model/src/familia/encaixeAninhados.ts:133`); vizinhos = `caixaMmDoAninhado` dos outros aninhados.
- Editar: `visualizador.ts` (linhas-guia como overlay; Alt desliga o encaixe).
- Risco: o delta do encaixe soma ao do arrasto. Teste: preview e commit usam o MESMO delta final.

**D2b: botões Alinhar e Distribuir**
- Pré-requisito: D1b com `aninhadosSel` (multi).
- Criar: `apps/web/src/ui/familia/familiaAninhadoAlinhar.ts` (envolve `alinharCaixas`, `alinharAninhados.ts:73`, e `distribuirCaixas`, `:103`; caixas calculadas na hora a partir de `resolucaoCorrente().pecas`) e `FamiliaAlinhar.tsx` (botões; distribuir exige 3 ou mais).
- Gravação: UM `executar('Alinhar módulos', (f) => { … editarAninhado … ; return null })`. Se uma recusa acontecer, a receita falha e nada muda.
- Editar: `FamiliaPaineis.tsx:72-81` (seção "Módulos aninhados") para os botões.
- Risco: `check-units.mjs` bloqueia formatação manual; usar o formatador de medida existente.

## 7. Riscos transversais e decisões em aberto
- Redimensionar (Tab) de aninhado NÃO está especificado. Exigiria escrever `valores` do filho (`tipos.ts:137`), e o filho precisa de L/A/P de escopo instância sem fórmula. Recomendo ficha D1d própria, com decisão do dono.
- `repetir` e `i`: não existe mover uma instância isolada (a `origem` é única). Decidir se D1c move o conjunto.
- Fronteiras (`scripts/check-boundaries.mjs`): `render` só importa geom, model, engine e tools. Lógica de aninhado de família fica em `model` ou em `apps/web`.
- Testes: rodar só o arquivo (`vitest run <arquivo>`), via `~/hestia-tools/pesado.sh`. Nunca a suíte completa.
