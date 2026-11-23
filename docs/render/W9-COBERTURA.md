# W9c — cobertura do Modelo 3D no render: portas, janelas, escadas e blocos importados

Auditoria de 2026-11-22. O caminho medido é o que o app usa: `ModelScene` no modo padrão (`instanciar: true`, caixas
instanciadas) → `buildSceneContent` → `SceneContent` que vai ao sidecar. As fixtures são **mínimas e autorais**, geradas
nos próprios testes (nenhum ativo de terceiros). Cores e opacidades são valores literais do projeto de fixture; nenhum
valor esperado é calculado pelo código testado.

## Tabela

| Elemento | Geometria real | Cor | Textura | Material por grupo | Estado | Prova |
|---|---|---|---|---|---|---|
| Porta — folha | ok (malha com faixas; >100 vértices, não é a caixa de picking) | ok `#a0522d` | n/a no fixture (material só com cor); a via da textura do material é provada no batente | ok, grupo `mat_folha` | ok | `sceneCoberturaAberturas.test.ts` — “porta: folha (#a0522d)…” |
| Porta — batente (perfil em L) | ok (prismas extrudados + caixas; `indexCount` = soma dos grupos) | ok `#6b4a2f` | ok: catálogo → `Cobertura:color`, `textureMapping` planar 0,5 m | ok, grupo `mat_batente` | ok | idem, “textura do catálogo chega no material do grupo” |
| Porta — maçaneta/ferragens | ok (peças de ferragem com triângulos) | ok `#7b8189` (`mat_aco`) | n/a (metal) | ok, grupo `mat_aco` | ok | idem, “batente… e maçaneta…” |
| Janela — caixilho | ok | ok `#d4d4d4` | ok: catálogo → planar em metros | ok, grupo `mat_caixilho` | ok | idem, “janela: caixilho…” |
| Janela — folha | ok | ok `#9aa7b0` | n/a no fixture | ok, grupo `mat_folha_janela` | ok | idem |
| Janela — vidro do projeto | ok (chapa de vidro) | ok `#88ccdd` | n/a | ok, grupo `mat_vidro_azul` | ok | idem, “opacidade 0,3 (não opaco)” |
| Janela — vidro com `glassKind` (fumê, bronze, verde…) | ok | **falha**: cai no material base (perde cor do tipo) | n/a | **falha**: o id `base#tipo` é dobrado para `base` | **falha** (pendência 1) | `it.fails` em `sceneCoberturaAberturas.test.ts` |
| Escada — estrutura (monolítica) | ok (`vertexCount` > 100; faixas de índice) | ok `#8a8f94` | ok: catálogo → planar em metros | ok, grupo `mat_escada` | ok | `sceneCoberturaAberturas.test.ts` — “escada: estrutura…” |
| Escada — piso do degrau | ok | ok `#b06a4a` | ok quando o material tem textura | ok, grupo `mat_degrau` | ok | idem |
| Escada — espelho do degrau | ok | ok `#c0c0c0` | ok quando o material tem textura | ok, grupo `mat_espelho_escada` | ok | idem |
| Bloco **gltf** | ok (3 vértices, 3 índices no fixture) | ok: cor base do asset `#a0522d`; grupo texturizado branco (a textura traz a cor) | ok: PNG em `data:` → `SceneTexture` `bloco-<32 hex>.png`, `uvSource: 'mesh'` | ok (1 grupo; multi-grupo coberto em `sceneBlocos.test.ts`) | ok | `sceneCoberturaBlocos.test.ts` — “gltf…” |
| Bloco **glb** | ok | idem gltf | ok: PNG em `bufferView` do BIN | ok | ok | idem, “glb…” |
| Bloco **obj** | ok (`v`/`f` triangulados) | ok: Kd `#a0522d`; grupo texturizado branco | ok: `mtllib`/`map_Kd` + PNG vizinho | ok (variante `#ds` para malha de um lado) | ok | idem, “obj…” |
| Bloco **dae** | ok | ok: efeito só com textura → cor padrão do leitor `#cccccc`; grupo branco | ok: `<image>` + `<texture>` do COLLADA | ok | ok | idem, “dae…” |
| Bloco **fbx** | ok (modelo do leitor) | ok `#a0522d` | **n/a**: o leitor não extrai textura embutida de FBX (aviso declarado) | ok | ok com ressalva (pendência 3) | idem, “fbx…” |
| Bloco **skp** | ok (2 instâncias → `f1#0`/`f1#1`, mesma malha) | ok: grupo branco; cor base `#a0522d` | ok: textura embutida + UVs | ok | ok (leitor binário não coberto — ver método) | idem, “skp…” |
| Bloco **zip** | ok (OBJ+MTL+PNG no pacote) | ok `#a0522d` | ok: vizinhos resolvidos de dentro do ZIP | ok | ok | idem, “zip…” |
| Bloco **sem textura** (glTF) | ok | ok `#a0522d` | n/a | ok (1 grupo) | ok | idem, “bloco sem textura…” |
| Porta/janela/escada no caminho `instanciar: false` e no estilo wireframe | ok | ok: mesmos materiais por grupo do caminho padrão | n/a | ok: `draw`/`buildPickLayer` gravam `userData.materialId` (correção desta ficha) | ok | `sceneCoberturaAberturas.test.ts` — “caminho de referência… e wireframe…” |

## Correção desta ficha

- `packages/render/src/model3d/scene3d.ts`: `draw` grava `materialId` no `userData` da malha e também na peça de
  picking do wireframe; `buildPickLayer` copia o id para a malha invisível. `packages/render/src/model3d/cacheMalhas3d.ts`
  ganhou `PickSource.materialId?`. Efeito: o caminho de referência (`ModelScene({ instanciar: false })`) e o estilo
  wireframe exportam os mesmos grupos por material do caminho padrão; antes as malhas iam sem `materialId` (aberturas
  ficavam com um grupo `null`). Prova: `sceneCoberturaAberturas.test.ts`, “caminho de referência… e wireframe…”.

## Pendências (não corrigidas nesta frente)

1. **Vidro tingido (`glassKind`)** — `apps/web/src/plugins/sceneExport.ts`, `extractElementMeshes` (linhas 65–67): o
   trecho `const base = chave.includes('#') ? chave.slice(0, chave.lastIndexOf('#')) : chave` dobra `mat_vidro#smoke` em
   `mat_vidro`; `buildSceneContent` (linhas 121–131) só emite materiais de `project.materials`, então a variante não
   existe no contrato. O 3D desenha a variante de
   `packages/render/src/model3d/glassAppearance.ts` (`APARENCIA_VIDRO`: fumê `#5f6368`/0,55, bronze `#a0724a`/0,5, verde
   `#7fbf9a`/0,4 etc.). **Correção sugerida** (arquivo proibido para esta ficha): em `buildSceneContent`, para cada grupo
   com `#`, sintetizar o `SceneMaterial` da variante (base + `APARENCIA_VIDRO`) e incluí-lo em `materials`. O teste
   `it.fails` marca a lacuna: quando a correção entrar, ele falha e deve perder o `it.fails`.
2. **UV de glTF/GLB/SKP** — o padrão glTF (e o que o `.skp` herda do OpenSKP) usa V para baixo (topo-esquerda); o asset
   e o 3D assumem V para cima (base-esquerda): `sceneBlocos.ts` aplica `v' = 1 − v` e `furnitureTexturas.ts` carrega a
   imagem com `imageOrientation: 'flipY'` + `flipY = false`. Resultado: a textura aparece espelhada na vertical, igual no
   3D e no render (paridade preservada; a imagem fica invertida em relação ao arquivo). **Correção sugerida**: inverter
   o V no leitor (`packages/io/src/furniture/gltf.ts` e `skp.ts`), fora do escopo desta frente de render.
3. **FBX com textura embutida** — `packages/io/src/furniture/fbx.ts` declara que texturas embutidas não são extraídas
   nesta versão (usa a cor difusa). O render mostra a cor; a textura fica pendente no leitor, não no render.

## Método e limites

- **Portas/janelas/escadas**: `ModelScene` (mesmo caminho do app) com tipos autorais que separam cada papel em um
  material próprio; catálogo de textura mínimo (`montarCatalogo`) para provar o caminho de textura do material (planar
  em metros do contrato). A escada é monolítica com acabamento de piso e espelho ligados, o que gera três grupos.
- **Blocos**: glTF/GLB/OBJ/DAE/ZIP passam pelos leitores reais de `@hestia/io` com fixtures geradas no teste (JSON com
  `data:`, GLB com BIN, OBJ+MTL+PNG, COLLADA com imagem, ZIP com os três). FBX e SKP entram no passo seguinte do
  pipeline (o `ImportedModel` que os leitores produzem → `buildAssetFromModel` → `buildSceneContent`), porque não há
  fixture autoral viável para o binário do `.skp` e o FBXLoader do three não lê um FBX ASCII mínimo. O mapeamento
  `ImportedModel → FurnitureAsset` é o mesmo para todos os formatos e é o que o render consome.
- **Não medido aqui**: GPU/sidecar (testes de CPU; o portão Rust cobre a cena), app aberto e comparação visual lado a
  lado (as capturas de `tests/render/out/w9/` são da ficha W9 original).
- **Determinismo**: as fixtures não usam tempo, aleatoriedade ou `HashMap` para ordenar; os ids de textura derivam do
  SHA-256 dos bytes autorais.

## Como reproduzir

```bash
~/hestia-tools/pvitest.sh apps/web/src/plugins/sceneCoberturaAberturas.test.ts apps/web/src/plugins/sceneCoberturaBlocos.test.ts
```
