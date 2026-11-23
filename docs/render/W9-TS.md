# W9 (lado TypeScript): blocos no render, prova e decisões

Ficha: `fichas/render/ficha-w9-texturas-blocos.md`. Código: `apps/web/src/plugins/{sceneBlocos,sceneExport}.ts`,
`apps/web/src/render/integracao/{texturasBlocos,cenaHost}.ts`, `apps/web/src/render/session/malhasCompartilhadas.ts`.

## O que a prova mostrou (projeto real: `migrateProject` + `ModelScene`)
Teste: `apps/web/src/plugins/sceneExport.projeto.test.ts` (cozinha com 4 paredes, porta, janela, piso, escada, 3 armários da biblioteca
com madeira/granito, um espelhado e um girado 90°, e 1 sofá importado com tecido).

- Móveis: a cena three só tem `InstancedMesh` (sem `ranges`) e a caixa de picking `moveisPick`. `extractElementMeshes` os ignora, então
  a geometria real vem do modelo (`blocosDaCena`): 13 entidades × 12 triângulos = os mesmos triângulos que o 3D desenha; 4 malhas
  (hash) para 13 entidades; transforms iguais a `furniturePartWorldTransform` (literais no teste); UVs com `v' = 1 − v`
  (na época; a W9f passou a usar a convenção única do contrato, sem inversão — `docs/render/UV-CONVENCAO.md`); 3 texturas.
- Espelho: entidade com `det < 0` ⇒ o sidecar inverte o enrolamento. O teste mede o volume com sinal: sem inverter, o sólido espelhado
  sai negativo (do avesso); com a regra, positivo. O determinante já inclui o espelho da peça dentro do bloco (porta espelhada no bloco).

## O que faltava e foi consertado na origem
1. **Material por grupo no caminho de geometria** (`instanciar: false`, que é também o estilo de linhas): `ModelScene.draw` não gravava
   `userData.materialId`, então paredes, pisos, portas, janelas e escadas saíam com UM grupo (o material da primeira camada).
   Agora grava `m.id` (`packages/render/src/model3d/scene3d.ts`). O caminho padrão (lotes/caixas) já gravava.
2. **Parede cortina**: a geometria real são `InstancedMesh` sem `ranges` (`semPick`); ao render só chegava a caixa de picking
   (`semRealce`), como caixas. `cortinaGrupo3d.ts` agora marca `donos` (cortina de cada instância), `donoCortina` (avulsas) e
   `materialId`; `extractElementMeshes` lê instâncias (matriz mundo × instância), agrupa por dono e material e ignora `semRealce`.
   Só há cortina com o kernel WASM pronto; o teste cobre o contrato com `montarGrupoCortina` + malha sintética.
3. **Espelho nas malhas já no mundo**: `extractElementMeshes` assava a matriz sem olhar o determinante; com pai espelhado o sólido
   saía invertido. Agora inverte o enrolamento quando `det < 0`.
4. **Limites e avisos de textura** (`sceneBlocos.ts`, `texturasBlocos.ts`): `AvisoTexturaBloco {codigo, textureId, materialId, detalhe}`
   com códigos `indice_invalido | formato_invalido | acima_do_limite | dimensao_acima_do_limite | orcamento_excedido |
   ausente_no_projeto | gravacao_falhou`. Textura fora do limite nunca é enviada; o material fica só na cor; o aviso que lança é engolido.
   `cenaHost` loga cada aviso uma vez por sessão (`avisoDeTexturaDeBloco`).
5. Material de bloco que falha na gravação voltava a branco quando não havia `Material` no projeto (só no asset): agora usa a cor do asset.

## Decisões / desvios
- **Limite de 32 MiB**: vale por arquivo (`byteLength`) e de novo nos bytes decodificados antes de gravar.
- **Lado máximo 8192 px** (`TEXTURA_BLOCO_LADO_MAX`): acima disso o sidecar desktop recusa a cena (`asset_too_large`, CONTRATO-CENA §7.1.1);
  portanto o TS não envia. `maxTextureDimension2D` menor só o sidecar conhece.
- **Orçamento total**: o `QualityPlan` (Rust) só tem `texture_max_side`; o orçamento total é do sidecar (`TEXTURE_CPU_BUDGET_BYTES` = 256 MiB,
  LRU). Para a cena nunca pedir mais do que cabe, o TS repete esse valor (`TEXTURA_BLOCOS_ORCAMENTO_BYTES`) sobre o custo decodificado
  (`largura × altura × 4 × 4/3`; sem dimensões, 8 × o arquivo). Os blocos mais repetidos têm prioridade; o que não cabe vira cor + aviso.
  Se o sidecar passar a anunciar o orçamento no `hello`, trocar a constante por esse valor.
- Texturas só usadas por definições sem UV entram na conta do orçamento (superestima, nunca subestima).
- ~~Ocultar na vista (`hidden`), visibilidade por categoria e por nível NÃO filtram os blocos: eles vêm do modelo, não da cena three.~~
  **Resolvido na A5 (abaixo).**

## A5 — visibilidade da vista em blocos e componentes (resolvido)
O 3D esconde um móvel/componente por três entradas, todas espelhadas agora: (1) `visibilityOf(...).hidden` — Hide in View
permanente e temporário, isolamento (todos os ids fora do conjunto) e Reveal (que esvazia `hidden` e mostra tudo com borda);
(2) `view3dOf(p).overrides.generic.visible` — o 3D desenha móveis (`furnitureSolids`) e componentes (`buildComponentSolids`)
na categoria `generic`, então é ela que os desliga; (3) o nível entregue ao `ModelScene.update` (a vista 3D monta todos os
níveis do projeto, por isso o filtro por nível é parâmetro para exportadores de planta/corte, não regra fixa).

- Regra única e pura `blocoVisivel(instância, estadoDaVista)` em `apps/web/src/render/integracao/sceneVisibilidade.ts`;
  ausente o estado, nada é filtrado. `blocosDaCena` (4º parâmetro) e `buildSceneContent` (6º) a aplicam a móveis e a
  componentes; `estadoDaVistaDeRender` (`cenaHost.ts`) monta o estado a partir da vista 3D (vista forçada para `'3d'`, o
  render é aba própria).
- `cenaHost` passa os ocultos também à `ModelScene` headless (cache por projeto **e** conjunto de ocultos), e `sessaoView`
  assina o estado temporário da vista 3D: ocultar/isolate/Reveal republicam a cena como `entity.remove`/`entity.add` do
  `diffScene`, sem campo novo no contrato.
- Prova: `apps/web/src/render/integracao/sceneVisibilidade.test.ts` (13 testes, cozinha do ouro): ocultar `arm1` ⇒ 9 entidades
  (as outras com o MESMO hash de malha) e `entities` igual ao ouro sem as 4 do armário; categoria `generic` ⇒ 0 blocos;
  nível `lv_1` ⇒ 0 blocos; reexibir ⇒ `toEqual` do ouro; paridade com a `ModelScene` (`furnitureIds` desenhados = ids que
  `blocoVisivel` deixa passar); componente `c1` oculto ⇒ só `c2`; Reveal/isolamento/hide temporário via `estadoDaVistaDeRender`;
  `diffScene` do ocultar/recexibir dá só `entity.remove`/`entity.add` (nada de material/textura).
  Ouro (`cozinha.json`, `cozinha-sem-procedurais.json`) passa sem edição (estado ausente = saída anterior).
- Limite: o 3D não tem filtro de nível nem desenha as bordas azuis do Reveal; o render mostra o sólido normal (o estado só
  decide presença/ausência).

## Lacunas para outras frentes
- `crates/`: nenhuma mudança exigida. O sidecar precisa, como já previsto na ficha, tratar `uvSource: 'mesh'`, `det < 0` e `shared`.
- Parede cortina, guarda-corpo e massa dependem do kernel WASM: sem ele (testes em node) só o contrato é provado, não a malha real.
- Teste visual lado a lado (Modelo 3D × Render) com o projeto "Recuperar projeto não salvo" exige o app (GPU): não feito nesta frente.

## Ambiente
`node_modules` de um worktree pode ser link para o HD; aí `@hestia/*` resolve para os pacotes do HD (outro código) e testes
de mudanças entre pacotes passam/falham contra o código errado. Confira com `readlink -f node_modules/@hestia/render`. Nesta frente usei um
`vitest.w9.config.ts` local (não versionado) com `resolve.alias` `@hestia/*` → `packages/*` do próprio worktree.
