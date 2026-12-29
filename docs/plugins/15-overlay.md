# Sobreposição efêmera de resultado por plugin (`view.overlay`)

Estado: **implementado no contrato, no host bridge e no render 3D** (Onda 3). A ligação ao Worker
(`ctx.overlay` / `ScriptPorts` / `SupplementRuntimeOptions.overlays`) fica para a integração
seguinte; o host já está pronto.

A sobreposição é **efêmera e só de visualização**: não altera materiais, malhas nem o `Project`, não
entra no passo de desfazer e não é gravada no arquivo. Permissões: `view.overlay` **e** `model.read`
(manifesto 2.0, runtime `script`/`external`; proibida no `declarative`; já em `permissions.ts` e
`manifestV2.ts`). O runtime `script` continua sem `overrides.write`.

## Contrato (`packages/plugin-api/src/overlay.ts`)

`PluginOverlay` aceita uma camada única (`{ kind, ... }`), um composto `{ layers: [...], legend? }` ou
os atalhos de elementos `{ colors: {...} }`, `{ elements: {...} }` e um mapa puro `id → cor/estilo`.
O host normaliza para `NormalizedOverlay { layers, legend? }`.

- `{ kind: 'elements', colors: Record<elementId, '#rrggbb' | { color?, opacity? }>, legend? }`
  — pinta os elementos inteiros pelas malhas da cena (`userData.ranges`).
- `{ kind: 'faces', faces: Array<{ elementId, face, color, opacity? }>, legend? }`
  — pinta faces paramétricas de parede/piso/laje.
- `{ kind: 'mesh', positions: number[], indices?: number[], color?, opacity?, legend? }`
  — triângulos em coordenadas de mundo (metros, Z para cima).
- `{ kind: 'lines', segments: Array<[[x,y,z],[x,y,z]]>, color?, width?, opacity?, legend? }`
  — segmentos em coordenadas de mundo (`width` em px; WebGL costuma limitar a 1 px).
- `{ kind: 'points', points: Array<[x,y,z]>, color?, size?, opacity?, legend? }`
  — pontos em coordenadas de mundo (`size` em pixels, `sizeAttenuation: false`).
- `legend?: { title?, items: Array<{ color, label, value? }> }` — dados para a UI; o render 3D não
  desenha legenda.

Validação estrita: cores `#rrggbb`, números finitos, opacidade em `[0,1]`, ids texto não vazio
(≤ 200 caracteres), índices inteiros dentro dos vértices, campos desconhecidos recusados.
Limites (`OVERLAY_LIMITS`): 200 000 vértices somados (mesh/lines/points), 600 000 índices, 5 000
faces, 10 000 elementos, 50 000 segmentos, 50 000 pontos, 32 camadas, 100 itens de legenda.

### Porta e API do plugin

- `OverlayPort` (implementada no app): `set(pluginId, overlay)` → revisão global;
  `clear(pluginId)`; `clearPlugin(pluginId)`; `get(pluginId)` (cópia); `entries()` (snapshot estável
  de `{ pluginId, overlay, rev }`); `version()`; `subscribe(cb)`.
- `pluginOverlayApi(port, pluginId, granted)` (`PluginOverlayApi`): `set(overlay)`, `update(patch)`
  (`layers?`, `legend?: ... | null`), `clear()`, `subscribe(listener)` (só mudanças do próprio
  plugin), `version()`. Confere `view.overlay` + `model.read` **a cada chamada** e fixa o `pluginId`;
  `set`/`update` validam antes de chamar a porta (`OverlayValidationError` em entrada inválida;
  `PermissionDeniedError` sem permissão).

## Host (`apps/web/src/plugins/overlayBridge.ts`)

- `OverlayStore` implementa `OverlayPort`: estado por plugin em memória (`Map`), `structuredClone`
  defensivo na entrada e na saída, revisão crescente, limite de plugins (`maxPlugins`, padrão 32),
  `entries()` estável até a próxima mudança, assinantes isolados.
- `overlayStore` é o registro global; `overlayEntriesForRender(store?)` devolve o snapshot para o
  render; `combinedOverlays(store?)` concatena camadas e legendas de todos os plugins (um plugin =
  legenda com título; vários = itens em sequência e sem título) para a UI.

## Render (`packages/render/src/model3d/pluginOverlay.ts` + `scene3d.ts`)

- `CamadaSobreposicoesPlugin` cria um `THREE.Group` irmão do grupo do modelo (`scene.add(grupo)`),
  com `userData.semPick = true` e sem `userData.ranges`: não entra no picking por BVH/ID buffer,
  no enquadramento (`bounds`), no zoom que não atravessa paredes nem em `exportarVetores`.
- `ModelScene.setPluginOverlays(fonte)` / `clearPluginOverlays()` / `camadaSobreposicoes`
  (diagnóstico) / `dispose()` libera tudo. Fontes aceitas: entradas, `Map` ou registro por id.
  `update()` e `atualizarAberturas()` reaplicam a última fonte quando o modelo é refeito.
- `elements`: triângulos das faixas (`userData.ranges`) levados ao mundo, agrupados por
  cor+opacidade (um `Mesh` por estilo), `MeshBasicMaterial` com `transparent`, `depthWrite: false`,
  `polygonOffset` e `renderOrder = 9` (antes do realce de seleção/hover). Suporta `InstancedMesh`
  com faixas; teto de segurança de 400 000 triângulos por atualização (`truncado`).
- `faces`: usa `faceHighlightMesh`/`unwrapElementFace` (mesma geometria do realce de face), funde
  por cor+opacidade num `Mesh` translúcido com `DoubleSide`, `depthWrite: false`, `polygonOffset`.
- `mesh`/`lines`/`points`: geometria própria com `MeshBasicMaterial`/`LineBasicMaterial`/
  `PointsMaterial`, `transparent` quando `opacity < 1`, `depthWrite: false`, `depthTest: true`,
  `renderOrder = 9`.
- Tudo com `frustumCulled = false` e coordenadas de mundo; geometrias/materiais são `dispose`ados
  em `limpar()`/`dispose()` e a cada atualização.
- Backends: usa só objetos/materiais básicos do `three` (`Mesh`/`LineSegments`/`Points`), comuns a
  WebGL2 e ao caminho WebGPU do renderer; `linewidth > 1` e tamanho de ponto podem degradar para o
  mínimo do backend.

### Ligação no app

`apps/web/src/ui/ViewportCanvas.tsx` assina `overlayStore` para agendar quadro e, na vista 3D,
chama `ModelScene.setPluginOverlays(overlayStore.entries())` quando muda a revisão da store, a
chave do modelo (`editor.store.version`/tema/visibilidade) ou a montagem progressiva; no unmount
chama `clearPluginOverlays()`. O overlay nunca toca no modelo nem no store do projeto.

## O que falta ligar no Worker (integração)

1. `ScriptPorts`: `overlaySet?: (overlay: unknown) => unknown | Promise<unknown>` e
   `overlayClear?: () => unknown | Promise<void>`; `scriptPortsFactory` recebe
   `extra.overlays?: OverlayPort` e cria `pluginOverlayApi(extra.overlays, pluginId, granted)`
   mapeando `overlaySet`/`overlayClear` (mais `release`/limpeza, se necessário).
2. `SupplementRuntimeOptions.overlays?: OverlayPort`; o app passa `overlays: overlayStore`.
   No `onPluginStop` (desativar/desinstalar/falha) chamar `overlays?.clearPlugin(pluginId)`.
3. `WorkerRuntime`: `PortMethod` ganha `'overlay.set' | 'overlay.clear'`; com
   `view.overlay` + `model.read` concedidos, expor `ctx.overlay = { set(overlay), update(patch?),
   clear(), subscribe?/version? }` chamando `port('overlay.set', [overlay])` /
   `port('overlay.clear', [])` (mensagens `overlay.set`/`overlay.clear` no `ScriptHost` chamam a
   porta; `PortMethod`/`PORT_PERMISSION` usam `'view.overlay'`). `update` pode ser composto no host
   com `applyOverlayPatch`/`pluginOverlayApi.update` ou no Worker lendo `ctx.overlay`.
4. `sdk/hestia-plugin.d.ts`: declarar `ctx.overlay` e os tipos de payload.

## Limitações declaradas

- `faces` cobre só parede/piso/laje e os slots suportados por `faceHighlightMesh`
  (`sideExt`, `sideInt`, `top`, `bottom`, `endA`, `endB`, `edge:i:j`). Outras faces/elementos
  (telhado, forro, escada, genérico etc.) degradam: não desenham e são contadas em
  `facesIgnoradas`.
- `elements` depende das malhas com `userData.ranges` da cena 3D montada; elementos ocultos,
  sem cena 3D montada ou sem faixas não são coloridos. No wireframe não há malhas de face no
  modelo (o overlay de elementos usa as malhas de picking disponíveis na cena).
- Sem `Project` no `ModelScene` (antes do primeiro `update`) as faces são ignoradas.
- Cores por face/elemento com opacidade variam por estilo (um objeto por cor+opacidade); muitas
  cores/opacidades distintas geram muitas chamadas de desenho (limitado pelas contagens acima).
- A legenda é dado de UI (`combinedOverlays`), não desenhada pelo render 3D.
