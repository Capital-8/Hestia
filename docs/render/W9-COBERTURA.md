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
| Janela — vidro com `glassKind` (fumê, bronze, verde…) | ok (chapa de vidro) | ok: cor e opacidade do tipo (`APARENCIA_VIDRO`: fumê `#5f6368`/0,55, bronze `#a0724a`/0,5, verde `#7fbf9a`/0,4) | n/a (material só com cor) | ok, grupo `mat_vidro_azul#smoke`; um único `SceneMaterial` por variante | ok (W9d) | `sceneCoberturaAberturas.test.ts` — “janela com vidro fumê…”, “vidro bronze… e verde…”, “duas janelas fumê…” |
| Escada — estrutura (monolítica) | ok (`vertexCount` > 100; faixas de índice) | ok `#8a8f94` | ok: catálogo → planar em metros | ok, grupo `mat_escada` | ok | `sceneCoberturaAberturas.test.ts` — “escada: estrutura…” |
| Escada — piso do degrau | ok | ok `#b06a4a` | ok quando o material tem textura | ok, grupo `mat_degrau` | ok | idem |
| Escada — espelho do degrau | ok | ok `#c0c0c0` | ok quando o material tem textura | ok, grupo `mat_espelho_escada` | ok | idem |
| Bloco **gltf** | ok (3 vértices, 3 índices no fixture) | ok: cor base do asset `#a0522d`; grupo texturizado branco (a textura traz a cor) | ok: PNG em `data:` → `SceneTexture` `bloco-<32 hex>.png`, `uvSource: 'mesh'` | ok (1 grupo; multi-grupo coberto em `sceneBlocos.test.ts`) | ok | `sceneCoberturaBlocos.test.ts` — “gltf…” |
| Bloco **glb** | ok | idem gltf | ok: PNG em `bufferView` do BIN | ok | ok | idem, “glb…” |
| Bloco **obj** | ok (`v`/`f` triangulados) | ok: Kd `#a0522d`; grupo texturizado branco | ok: `mtllib`/`map_Kd` + PNG vizinho | ok (variante `#ds` para malha de um lado) | ok | idem, “obj…” |
| Bloco **dae** | ok | ok: efeito só com textura → cor padrão do leitor `#cccccc`; grupo branco | ok: `<image>` + `<texture>` do COLLADA | ok | ok | idem, “dae…” |
| Bloco **fbx** | ok (modelo do leitor) | ok `#a0522d` (o fixture da cobertura não tem textura; o leitor entrega a textura — ver `fbx.test.ts`) | ok: PNG 2×2 difusa embutida (`Video.Content`, binário e ASCII) ou vizinha do pacote (`RelativeFilename`), ligada por `DiffuseColor` | ok | ok (W9g) | `fbx.test.ts` — “ASCII com PNG 2×2 embutido…”, “binário com Content cru…”, “duas malhas com a mesma imagem…” |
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
- **W9d (2026-11-23)** — vidro tingido: `sceneExport.ts` passou a preservar o id da variante `<base>#<tipo>` e a emitir o
  `SceneMaterial` dela a partir de `APARENCIA_VIDRO`, exportada por `@hestia/render` (`packages/render/src/index.ts`).
  O antigo `it.fails` virou três testes com valores literais (ver pendência 1).

## Pendências (1 resolvida na W9d; 2 resolvida na W9f; 3 resolvida na W9g)

1. **Vidro tingido (`glassKind`) — resolvida na ficha W9d (2026-11-23).** `extractElementMeshes`
   (`apps/web/src/plugins/sceneExport.ts`) mantém o id `<base>#<tipo>` quando o tipo está em `APARENCIA_VIDRO`
   (`packages/render/src/model3d/glassAppearance.ts`); tipo desconhecido continua caindo no material base, sem erro. O
   `buildSceneContent` sintetiza o `SceneMaterial` da variante sobre o material do projeto (cor, opacidade e gloss do
   tipo), uma única vez por variante, e o grupo passa a referenciá-la. Prova: `sceneCoberturaAberturas.test.ts` —
   “janela com vidro fumê…” (`#5f6368`, 0,55), “vidro bronze… e verde…” (`#a0724a`, 0,5; `#7fbf9a`, 0,4) e “duas janelas
   fumê usam UM só material de variante…”.
2. **UV de glTF/GLB/SKP — RESOLVIDA na ficha W9f (2026-11-23).** A convenção única está em
   `docs/render/UV-CONVENCAO.md`: o `FurnitureAsset` usa a mesma convenção do contrato (origem no canto superior
   esquerdo, V para baixo), `sceneBlocos.ts` não inverte mais o V e `furnitureTexturas.ts` cria o bitmap do PNG como
   veio (sem `imageOrientation: 'flipY'`; para `ImageBitmap` o `texture.flipY` do three não tem efeito). Os leitores
   normalizam o V do formato (gltf/skp, que já são topo-esquerda, ficam como estão; obj/dae invertem). Prova:
   `sceneUvBlocos.test.ts` (PNG 2×2 assimétrico por formato) e os UVs literais de `sceneCoberturaBlocos.test.ts`. O FBX
   (V para cima) foi normalizado no leitor depois da W9g (`v' = 1 − v` em `fbx.ts`).
3. **FBX com textura — resolvida na ficha W9g (2026-11-23).** `packages/io/src/furniture/fbx.ts` passou a extrair a
   textura difusa do FBX: `Video.Content` embutido (binário e ASCII, PNG/JPEG) ou imagem vizinha do pacote
   (`RelativeFilename`/`Filename`/`FileName`/`Media`), ligada ao material pelas `Connections` (`DiffuseColor`). Imagem
   ausente, em formato desconhecido ou acima de 32 MiB cai na cor difusa com aviso, sem lançar. Prova:
   `packages/io/src/furniture/fbx.test.ts` — “ASCII com PNG 2×2 embutido…” (77 bytes, IHDR 2×2, UV do arquivo `0,0 / 1,0 / 0,1`, normalizados no leitor para `0,1 / 1,1 / 0,0`),
   “binário com Content cru…”, “textura externa vizinha no pacote…”, “ZIP com o FBX e a textura vizinha…”, “textura
   embutida inválida…”, “duas malhas com a mesma imagem: uma só textura…”.

## Método e limites

- **Portas/janelas/escadas**: `ModelScene` (mesmo caminho do app) com tipos autorais que separam cada papel em um
  material próprio; catálogo de textura mínimo (`montarCatalogo`) para provar o caminho de textura do material (planar
  em metros do contrato). A escada é monolítica com acabamento de piso e espelho ligados, o que gera três grupos.
- **Blocos**: glTF/GLB/OBJ/DAE/ZIP passam pelos leitores reais de `@hestia/io` com fixtures geradas no teste (JSON com
  `data:`, GLB com BIN, OBJ+MTL+PNG, COLLADA com imagem, ZIP com os três). O SKP entra no passo seguinte do pipeline (o
  `ImportedModel` que os leitores produzem → `buildAssetFromModel` → `buildSceneContent`), porque não há fixture autoral
  viável para o binário do `.skp`; o FBX também segue esse caminho aqui, mas o leitor tem prova própria em
  `packages/io/src/furniture/fbx.test.ts` (FBX ASCII autoral e FBX binário montado no teste). O mapeamento
  `ImportedModel → FurnitureAsset` é o mesmo para todos os formatos e é o que o render consome.
- **Não medido aqui**: GPU/sidecar (testes de CPU; o portão Rust cobre a cena), app aberto e comparação visual lado a
  lado (as capturas de `tests/render/out/w9/` são da ficha W9 original).
- **Determinismo**: as fixtures não usam tempo, aleatoriedade ou `HashMap` para ordenar; os ids de textura derivam do
  SHA-256 dos bytes autorais.

## Como reproduzir

```bash
~/hestia-tools/pvitest.sh apps/web/src/plugins/sceneCoberturaAberturas.test.ts apps/web/src/plugins/sceneCoberturaBlocos.test.ts
```
