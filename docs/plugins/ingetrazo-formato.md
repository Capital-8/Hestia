# Formato nativo `.igz` do IngeTrazo

Documento de referência para o exportador do Hestia (Onda 1) gerar `.igz` que o
**IngeTrazo 0.6.6** abre de forma nativa, e para entender o que o leitor aceita.
Validado contra o release Linux x86_64 0.6.6 (fontes de referência `v0.6.6`:
`formats/igz.py`, `core/{materials,layers,group,units,mesh,texture,bim}.py`,
`georef/datum.py`, e os exemplos embutidos em `resources/components/*.igz`).
Nenhum código GPL do IngeTrazo é copiado no repositório; aqui está apenas a
descrição do formato e um exemplo gerado por nós.

## Resumo

- O `.igz` é um **documento JSON** com versionamento `igz_format`.
- **Formato 1**: JSON puro (texto). Sem imagens. É o caso comum e o mais
  simples de gerar.
- **Formato 2**: contêiner **ZIP** com `document.json` + imagens em
  `textures/` (e opcionalmente `thumbnail.png`). Usado quando há texturas,
  imagens de prancha, malha de fotogrametria ou nuvem de pontos embutida.
- **Formato 3**: contêiner **ZIP** como o 2, mais blocos binários `geom/*.bin`
  para malhas grandes; `document.json` mantém grupos, camadas, materiais e
  tabelas de atributos. Ativado ao salvar documentos com mais de 20 000
  faces+arestas (fora do layout JSON puro).
- **Layout `plain-json`**: variante do formato 1 para controle de versão, com
  `"layout": "plain-json"` e imagens numa pasta irmã `<nome>.assets/`.
- O leitor fareja o ZIP pelo magic `PK\x03\x04`; a mesma extensão `.igz` abre
  formatos 1, 2 e 3 transparentemente.
- Geometria em **metros**, eixos **X leste, Y norte, Z para cima** (destro:
  X × Y = Z). O bloco `scene.units` só muda a exibição/digitação, nunca a
  geometria armazenada.

## Estrutura de topo

```json
{
  "igz_format": 1,
  "app_version": "0.6.6",
  "scene": { }
}
```

| Campo | Obrigatório | Observação |
|---|---|---|
| `igz_format` | não (padrão 1) | inteiro 1, 2 ou 3. Versão > 3 é recusada na abertura. |
| `app_version` | não | string informativa (ex.: `"0.6.6"`). O leitor não decide formato por ela. |
| `scene` | sim para geometria | objeto com malha solta, grupos, camadas etc. Ausente equivale a `{}`. |
| `layout` | não | `"plain-json"` marca o layout de JSON puro com assets ao lado. |
| `assets` | não | nome da pasta irmã (só o nome, nunca caminho) usada com `layout: "plain-json"`. |

O leitor ignora chaves desconhecidas em qualquer nível (é um formato aditivo:
chaves novas não quebram leitores antigos; o leitor novo tolera chaves
ausentes com padrões).

## `scene`: geometria solta

A malha solta (fora de grupos) mora diretamente em `scene.edges` e
`scene.faces`; ambos podem ser omitidos/`[]`.

### `edges[]`

```json
{"a": [x, y, z], "b": [x, y, z]}
```

- `a`, `b` **obrigatórios**: arrays de 3 números (metros). Arestas degeneradas
  (a = b) são descartadas na leitura.
- Opcionais: `soft: true` (solda como mesma superfície curva), `hidden: true`,
  `polygon: true` (aresta de polígono, não de círculo), `curve: <int>` (id de
  arco/círculo compartilhado por segmentos da mesma curva), `layer: "<nome>"`,
  `material: { ... }` (atributos de pintura da aresta, mesmo esquema de face).

### `faces[]`

```json
{"vertices": [[x, y, z], ...]}
```

- `vertices` **obrigatório**: laço externo com pelo menos 3 pontos `[x,y,z]` em
  ordem **anti-horária vista de fora** (a normal pela regra de Newell/da mão
  direita aponta para fora). Pontos repetidos consecutivos são removidos e
  posições coincidentes (arredondadas em 4 casas, ~0,1 mm) são soldadas num
  mesmo vértice.
- `holes`: opcional, array de laços internos `[[x,y,z], ...]`. Buracos
  aninhados dentro de outro buraco são descartados.
- Atributos opcionais (também aceitos em `group.material` e nas arestas):
  - `color`: `[r, g, b]` floats 0–1.
  - `texture`: objeto de textura (ver abaixo).
  - `mat`: nome de material do registro `scene.materials` (identidade; o
    `color`/`texture` gravado na face continua sendo o que renderiza).
  - `layer`: nome da camada.
  - `ifc`: tag BIM, ex.: `{"class": "IfcWall", "name": "Wall_A"}`; pode ter
    também `id`, `uid` e propriedades extras. Faces com a mesma tag formam um
    objeto BIM na exportação IFC e no `get_takeoff`.
  - `opacity`: float 0–1 (ausente = opaco).
  - `hidden`: `true` esconde a face.
  - `back`: `true` (verso espelha o frente) ou objeto com os atributos do verso.

> Você **não precisa** listar todas as arestas de contorno das faces para
> abrir: o leitor cria arestas de contorno ausentes, mas listar `edges`
> explicitamente (ex.: 12 num cubo) preserva flags (`soft`, `hidden`) e é o que
> o próprio IngeTrazo grava. O cubo mínimo abaixo inclui as 12.

### `texture`

```json
{"embed": "textures/2f3a...-tijolo.png", "sw": 0.25, "sh": 0.1}
```

- `path` (caminho absoluto local) **ou** `embed` (membro do ZIP/pasta de
  assets). O escritor substitui `path` por `embed` ao salvar em contêiner.
- `sw` e `sh`: largura e altura reais de uma repetição em **metros** (padrão
  1.0).
- Opcional `uvw`: 8 números `[ux,uy,uz,uc, vx,vy,vz,vc]` que definem o mapa
  afim `u = ux*x + uy*y + uz*z + uc`, `v = vx*x + vy*y + vz*z + vc` (usado por
  importações para fixar a projeção; ausente = projeção planar pela normal).
- Opcional `base`/`base_embed`: fonte sem tingimento para texturas colorizadas.
- O mesmo objeto `texture` aparece em faces, materiais (`materials[].texture`),
  mapas de material (`materials[].maps.<mapa>.texture`), imagens de grupo
  (`groups[].images`), planos de imagem e fotos de pranchas.

## Grupos, componentes, `protos` e `xform`

Há duas formas de grupo em `scene.groups`:

1. **Grupo clássico** (sem matriz): o próprio objeto do grupo traz a malha
   inline — `edges`/`faces` (ou um bloco `geom`, formato 3).
2. **Instância** (grupo com matriz ou componente): referencia uma malha em
   `scene.protos` por índice:

```json
{
  "proto": 0,
  "xform": [1,0,0,0, 0,1,0,0, 0,0,1,0, 10,20,30,1],
  "component": true,
  "name": "CuboDeslocado",
  "layer": "Laje",
  "uid": "0123456789abcdef",
  "children": []
}
```

- `proto` é o índice em `scene.protos` (array de blocos de malha
  `{"edges": [...], "faces": [...]}` ou `{"geom": {...}}`).
- `xform` é uma matriz 4×4 **column-major** (ordem de `QMatrix4x4.data()`):
  os 4 primeiros números são a coluna 0, os 4 seguintes a coluna 1, etc.;
  a translação fica nos índices **12, 13, 14**. A 3×3 superior esquerda é
  rotação/escala. O leitor transpõe para a convenção row-major do Qt.
- Em filhos aninhados, a transformação composta é `xform_pai * xform_filho`
  (o filho é local ao pai).
- `component`: `true` = instância de componente (definição compartilhada);
  `false` = grupo que só carrega matriz (ex.: grupo de grupos). Se ausente, o
  leitor infere: filho sem `xform` ⇒ grupo clássico (`false`); senão `true`.
  O escritor grava a chave em toda instância.
- `uid`: identidade estável (16 hex). Se ausente, o leitor gera um `uuid5`
  determinístico a partir de `scene.ifc_namespace` e da posição legada do
  grupo. Serve para cenas guardarem objetos ocultos e para GlobalIds IFC.
- Opcionais: `name`, `definition` (nome da definição), `layer`, `ifc`,
  `hidden`, `locked`, `casts_shadows: false`, `receives_shadows: false`,
  `source` (arquivo externo de origem), `material` (pintura do contêiner),
  `billboard` (`true` ou `"mesh"`), `axes` (16 números column-major, eixos de
  grupo clássico), `text3d`, `array`, `ext` (dados de extensão JSON),
  `exploded`/`explode_offset`, `images` (lista de `ImagePlane`), `children`
  (lista recursiva; a leitura limita a profundidade a 32).
- `scene.kept_components`: lista opcional de definições não colocadas, com o
  mesmo esquema de entrada de grupo (e o mesmo `protos`).
- Em `scene.protos`, cada protótipo é um bloco de malha como `scene.edges`/
  `scene.faces` ou `{"geom": ...}`.

## Camadas (`layers`)

`scene.layers` é uma lista; se ausente, o documento tem só `Layer 0`. Se
presente e sem `Layer 0`, o leitor insere `Layer 0` no início.

```json
{"name": "Walls", "visible": true, "locked": false, "color": [0.8, 0.8, 0.8], "folder": "Trade"}
```

- `name` (string) é o elo com `layer` de faces/arestas/grupos.
- O escritor omite campos no padrão: `visible: false`, `locked: true`,
  `color` `[r,g,b]` ou `[r,g,b,a]` 0–1, `folder`, `linetype` (se ≠
  `"continuous"`), `lineweight`/`cut_weight` (mm), `hatch`, `hatch_angle`,
  `hatch_scale`, `hatch_offset`, `hatch_on_paper`, `brick` (`[w,h]`),
  `hatch_cross`, `joints`, `mortar`, `hatch_ground`, `hatch_color`,
  `opacity` (0.1–1, só quando < 1), `printable: false`.
- `scene.active_layer` (string), `scene.layer_folders` (lista de strings) e
  `scene.layer_folder_parents` (`{filho: pai}`) são opcionais.

## Materiais (`materials`)

```json
{"name": "Argila", "color": [0.8, 0.6, 0.4], "opacity": 1.0}
```

- Lista de receitas nomeadas; só entram as com `name` não vazio.
- Opcionais: `color` `[r,g,b]` 0–1, `texture` (objeto de textura acima),
  `opacity` 0–1, `finish`, `render` (canais de acabamento), `maps` (mapas
  adicionais como normal/rugosidade/metalicidade/recorte; cada mapa pode ter
  `texture`).
- Uma face com `mat: "Argila"` referencia o material, mas o `color`/`texture`
  gravado nela é a fonte de verdade do render; um `mat` sem material no
  registro continua renderizando pelo que está na face.

## Cenas (`saved_views`), pranchas e outros blocos de `scene`

- **Cenas** ficam em `scene.saved_views` (não confundir com `scene.camera`, a
  câmera inicial). Cada cena:

  ```json
  {
    "name": "V_Tiles",
    "target": [1.3, 1.1, 0.9],
    "distance": 7.0,
    "yaw": 0.785,
    "pitch": 0.419,
    "parallel": true,
    "hidden_layers": ["Kitchen", "Archive"],
    "style": { }
  }
  ```

  Campos principais: `name`, `target`, `distance`, `yaw`/`pitch` (radianos),
  `fov` (graus, se ≠ 45), `parallel: true` (ortográfica; ausente = perspectiva),
  `two_point`, `lens`, `hidden_layers` (nomes), `hidden_objects` (uids),
  `hidden_shown`, `style`, `section`, `georef`, `shadows`, `folder`, `photo`,
  `extras`. `scene.scene_folders`/`scene.scene_folder_parents` organizam pastas
  de cenas.

- **Pranchas** ficam em `scene.compositions` (formato de folha/prancha do
  compositor): `name`, `paper`, `landscape`, `margin_mm`, `frames` (quadros
  com `x_mm`, `y_mm`, `w_mm`, `h_mm`, `scale_n`, `view_key` como
  `"scene:<nome>"`, estilo, título etc.) e opcionais `border`, `texts`,
  `images` (imagens com `path`/`embed`), `scalebars`, `nortes`, `leyendas`,
  `shapes`, `cotas*`, `etiquetas`, `perfis`, `niveles`, `llamadas`, `indices`,
  `bim_tables`, `cajetin` (carimbo), `guides`, `folder_id`, `print_in_all`,
  `uid`, `paper_size`. Pranchas são opcionais para um exportador de modelo; o
  leitor ignora uma prancha que não consiga reconstruir (registra aviso) sem
  derrubar o documento. Pastas/conjuntos: `sheet_folders`, `sheet_sets`.

- **Anotações/auxiliares** (todos opcionais, ignorados se ausentes):
  `dimensions` (`{a,b,offset, kind?, axis?, layer?, text?, label_outside?}`),
  `angle_dimensions` (`{a,b,c,d,offset}`), `dimension_style`, `text_labels`,
  `guides`/`guide_circles`, `geo_paths`, `geo_points`, `image_planes`,
  `tile_layer`, `grid`, `display_style`, `shadows`, `scene_animation`,
  `section_planes`, `section_boxes`, `section_view`, `hidden_view`,
  `axes_hidden`, `back_face_color`, `custom_scales`, `line_types`,
  `linetype_colors`, `bricks`, `hatch_patterns`, `tree_folds`, `variables`,
  `plugin_data` (dados de plugins/extensões, JSON-safe), `camera`, `views`.

## IFC, identidade e georreferência

- `scene.ifc_namespace`: string UUID (hex de 32) usada como namespace para
  GlobalIds IFC determinísticos (UUID5) a partir de `uid`/tags. Se ausente em
  documento legado, o leitor deriva um namespace determinístico do conteúdo.
  `scene.ifc_project`: objeto opcional com dados de projeto IFC.
- `scene.georef`: opcional; quando presente:

  ```json
  {"datum": {"lat": -12.0464, "lon": -77.0428, "alt": 154.0, "north": 0.0}}
  ```

  `lat`/`lon` em graus WGS84, `alt` em metros (padrão 0), `north` em graus
  (omitido quando 0). O datum ancora a cena em **metros locais**: X = leste,
  Y = norte, Z = altitude em relação ao datum (UTM WGS84 com zona congelada
  no datum, para manter o modelo contínuo). `scene.north_deg` é a rotação do
  norte sem datum (opcional). Sem `georef`, o documento não é georreferenciado.

## Unidades e convenções numéricas

- **Comprimentos sempre em metros** (áreas m², volumes m³, ângulos em radianos
  nos campos de câmera/rotação). `scene.units` é só apresentação/digitação:
  padrão `{"length": "m", "precision": 2}` e o escritor só grava se diferente
  do padrão. Valores de `length`: `m`, `cm`, `mm`, `in`, `ft`, `ft-in`,
  `in-frac`, `ft-in-frac`; `precision` 0–6; opcionais `area`, `volume`,
  `angle` (`deg`/`rad`/`grad`), `area_precision`, `volume_precision`,
  `angle_precision`, `decimal` (`.` ou `,`). **Nunca converta as coordenadas**
  ao mudar `units`.
- Eixos: X leste, Y norte, Z para cima (destro). O modelo do IngeTrazo é um
  poliedro sem escala separada: posições já estão em metros de mundo.
- Números de ponto flutuante: o escritor usa os valores float32 da malha viva
  (por isso aparecem valores como `2.5999999046325684`); qualquer JSON válido
  é aceito. **Não grave `NaN`/`Infinity`** (o writer do IngeTrazo recusa salvar
  e o leitor descarta peças que tocam pontos não finitos; em JSON estrito nem
  são válidos).
- Solda: pontos coincidentes (4 casas decimais, ~0,1 mm) viram o mesmo
  vértice; para faces compartilharem arestas corretamente, repita as
  coordenadas exatas entre faces/arestas.

## Formatos 2, 3 e `plain-json`

### Formato 2 — ZIP com imagens

O nome `document.json` contém o mesmo JSON acima; `igz_format` vira `2`:

```
document.json          JSON UTF-8 (deflated)
textures/<sha1-16>-<nome>   imagem original (stored; .hdr deflated)
thumbnail.png          opcional, PNG <= 8 MiB (stored; metadado de preview)
survey/...             opcional (malha fotogramétrica embutida)
pointclouds/...        opcional (nuvens embutidas)
```

- `textures/<sha1-16>-<nome>`: primeiros 16 hex do SHA-1 dos bytes da imagem
  + `-` + nome do arquivo higienizado. Cada entrada de textura no JSON leva
  `"embed": "textures/..."` em vez de `"path"`. O leitor extrai para o cache
  de texturas do app e devolve `path` ao modelo; um membro ausente/ilegível
  deixa a face sem textura (não falha a abertura).
- Um ZIP só é escolhido pelo escritor quando há blobs (texturas, imagens de
  prancha, survey, nuvens) ou `thumbnail.png`. O `thumbnail.png` é ignorado
  pelo leitor do modelo e lido só para preview do gerenciador de arquivos.
- O escritor usa timestamp fixo (1980-01-01 00:00:00) em todos os membros ZIP
  e ordena os membros, para saves do mesmo modelo serem byte-idênticos; um
  gerador não precisa fazer isso, mas ajuda em diffs/versionamento.

### Formato 3 — ZIP com blocos binários `geom/`

Ativado pelo escritor quando `igz_format` não é `json` e a contagem viva de
faces+arestas (malha solta + malhas distintas de grupos/protos) passa de
**20 000** (`_LARGE_DOCUMENT`). Cada malha cuja contagem grosseira
`edges + 4*faces >= 1024` (`_BULK_MIN`) vira um bloco no lugar de
`edges`/`faces`:

```json
{
  "geom": {
    "member": "geom/0.bin",
    "arrays": {
      "pos":          ["<f4", [N, 3], offset],
      "edges":        ["<i4", [E, 2], offset],
      "rings":        ["<i4", [C], offset],
      "ring_sizes":   ["<i4", [R], offset],
      "ring_counts":  ["<i4", [F], offset],
      "face_attr":    ["<i4", [F], offset],
      "edge_flags":   ["|u1", [E], offset],
      "edge_curve":   ["<i8", [E], offset],
      "edge_layer":   ["<i4", [E], offset]
    },
    "face_attrs": [ { "color": [0.8, 0.6, 0.4] } ],
    "edge_layers": ["Layer 0"],
    "edge_materials": [ { "a": [...], "b": [...], "material": { } } ]
  }
}
```

- `geom/<n>.bin` é um único blob binário little-endian, cada array no
  `offset` em bytes indicado, alinhado a 8 bytes. Dtypes permitidos:
  `<f4`, `<i4`, `<i8`, `|u1` (qualquer outro é recusado). Comprimido com
  deflate dentro do ZIP.
- Arrays obrigatórios: `pos` (N pontos float32 `[x,y,z]`, cada ponto distinto
  numerado por primeira aparição na ordem: extremos das arestas, depois laços
  das faces/buracos), `edges` (pares de índices em `pos`), `rings` (índices
  dos cantos das faces concatenados), `ring_sizes` (tamanho de cada anel),
  `ring_counts` (anéis por face = 1 + buracos), `face_attr` (índice −1 ou na
  tabela `face_attrs`), `edge_flags` (`bit 1` = soft, `bit 2` = hidden,
  `bit 4` = polygon). Opcionais: `edge_curve` (−1 = sem curva, senão id),
  `edge_layer` (−1 ou índice em `edge_layers`).
- Consistência exigida pelo leitor: índices dentro de `pos`; `sum(ring_sizes)
  = len(rings)`; `sum(ring_counts) = len(ring_sizes)`; `len(face_attr) =
  len(ring_counts)`; `len(edge_flags/edge_curve/edge_layer) = len(edges)`.
  Malhas pequenas no mesmo documento continuam em JSON (`edges`/`faces`).
- Para um exportador simples do Hestia, **não é necessário gerar formato 3**:
  gere formato 1 (sem imagens) ou formato 2 (com `textures/`). O IngeTrazo
  abre e re-salva nos formatos novos sozinho.

### Layout `plain-json` (`--save-format json`)

É um formato 1 com marcas extras para Git:

- topo: `"igz_format": 1`, `"layout": "plain-json"`, opcionalmente
  `"assets": "Casa.assets"`.
- imagens embutidas viram arquivos em `<nome>.assets/textures/<sha1>-<nome>`
  (e `survey/`, `pointclouds/`), com as mesmas chaves `embed` no JSON; o
  documento e a pasta precisam ser versionados juntos.
- não carrega `thumbnail.png`. Um documento aberto com `layout: "plain-json"`
  continua sendo salvo assim no modo automático; builds antigas ignoram
  `layout`/`assets` e abrem a geometria (sem as imagens).
- o leitor só aceita o **nome** da pasta em `assets` (sem travessia de
  caminho) e procura essa pasta ao lado do `.igz`.

## O que o leitor tolera (e ignora)

- Chaves desconhecidas em qualquer objeto são ignoradas; não há validação
  estrita de esquema além do essencial.
- `igz_format` ausente = 1; versão > 3 é rejeitada com mensagem. Um ZIP no
  formato 3 num build que só lê até 2 é recusado com erro claro em vez de
  abrir vazio.
- `scene`/`edges`/`faces`/`groups`/`protos`/`layers`/`materials` ausentes
  viram listas vazias (documento vazio abre); `Layer 0` é garantido.
- `units` ausente = metros/precisão 2 (não afeta geometria); `georef`,
  `saved_views`, `compositions`, etc. ausentes = vazios.
- Pontos não finitos (quando o JSON Python aceita `NaN`/`Infinity`): as
  arestas/faces que os tocam são descartadas e contadas em `load_repairs`; o
  escritor do IngeTrazo recusa salvar não finitos. Evite-os.
- Arestas degeneradas são puladas; faces com anéis repetidos são limpas;
  buracos aninhados são reduzidos aos maximais.
- Componentes: `uid` ausente é derivado (uuid5 do namespace do documento);
  `component` ausente é inferido como descrito acima; profundidade de filhos
  limitada a 32.
- Textura embutida ausente/ilegível: a face abre sem textura; o membro é
  procurado só dentro de `textures/`/assets válidos.
- Prancha (`compositions`) que falhe ao reconstruir é pulada com aviso; guias
  não finitos e dimensões duplicadas são descartados.
- Câmeras com não finitos são ignoradas (documento abre enquadrado no modelo);
  `dimension_style` sempre recebe `ends: "tick"` se ausente.

## Como gerar do zero

Para o IngeTrazo 0.6.6 abrir um `.igz` novo, o mínimo é:

1. JSON UTF-8 com `igz_format: 1` (ou `2`/`3` conforme imagens/tamanho) e
   `scene`.
2. `scene.edges` com `a`/`b` (3 números cada) e `scene.faces` com `vertices`
   (laço de ≥ 3 pontos `[x,y,z]`, CCW visto de fora), em metros, Z para cima.
3. Opcionalmente `layers`, `materials`, `groups`/`protos`, `uid`, `ifc` etc.
   Para grupos, lembre-se do `proto`/`xform` column-major (translação em
   12,13,14).

Abaixo, um cubo 2×3×1 m (8 vértices repetidos nas faces, 6 faces, 12 arestas),
com uma camada e um material de exemplo e uma face marcada como `IfcSlab` —
exatamente o arquivo validado no harness (`ok: true`, 6 faces, 12 arestas,
bounds `[0,0,0]`–`[2,3,1]`, 1 elemento de takeoff):

```json
{
  "igz_format": 1,
  "app_version": "0.6.6",
  "scene": {
    "edges": [
      {"a": [0, 0, 0], "b": [0, 3, 0]},
      {"a": [0, 0, 0], "b": [2, 0, 0]},
      {"a": [0, 0, 0], "b": [0, 0, 1]},
      {"a": [0, 3, 0], "b": [2, 3, 0]},
      {"a": [0, 3, 0], "b": [0, 3, 1]},
      {"a": [2, 0, 0], "b": [2, 3, 0]},
      {"a": [2, 0, 0], "b": [2, 0, 1]},
      {"a": [2, 3, 0], "b": [2, 3, 1]},
      {"a": [0, 0, 1], "b": [0, 3, 1]},
      {"a": [0, 0, 1], "b": [2, 0, 1]},
      {"a": [0, 3, 1], "b": [2, 3, 1]},
      {"a": [2, 0, 1], "b": [2, 3, 1]}
    ],
    "faces": [
      {"vertices": [[0, 0, 0], [0, 3, 0], [2, 3, 0], [2, 0, 0]], "color": [0.8, 0.6, 0.4], "mat": "Argila", "ifc": {"class": "IfcSlab", "name": "Laje"}, "layer": "Laje"},
      {"vertices": [[0, 0, 1], [2, 0, 1], [2, 3, 1], [0, 3, 1]], "color": [0.8, 0.6, 0.4], "mat": "Argila"},
      {"vertices": [[0, 0, 0], [2, 0, 0], [2, 0, 1], [0, 0, 1]], "color": [0.8, 0.6, 0.4], "mat": "Argila"},
      {"vertices": [[0, 3, 0], [0, 3, 1], [2, 3, 1], [2, 3, 0]], "color": [0.8, 0.6, 0.4], "mat": "Argila"},
      {"vertices": [[0, 0, 0], [0, 0, 1], [0, 3, 1], [0, 3, 0]], "color": [0.8, 0.6, 0.4], "mat": "Argila"},
      {"vertices": [[2, 0, 0], [2, 3, 0], [2, 3, 1], [2, 0, 1]], "color": [0.8, 0.6, 0.4], "mat": "Argila"}
    ],
    "layers": [
      {"name": "Layer 0"},
      {"name": "Laje", "color": [0.7, 0.5, 0.3]}
    ],
    "materials": [
      {"name": "Argila", "color": [0.8, 0.6, 0.4]}
    ]
  }
}
```

> Comentários do exemplo: `igz_format: 1` = JSON puro; `edges` liga os 8
> cantos (arestas únicas do cubo) e `faces` repete as coordenadas dos cantos
> (o leitor solda por posição); as faces estão em ordem anti-horária vista de
> fora; `color`/`mat` são opcionais; a face de baixo (`z=0`) tem a tag IFC que
> gera um objeto `IfcSlab` no takeoff; `Laje` é referenciada por `layer`.
> Para gerar outro formato: salve este mesmo JSON como `document.json` dentro
> de um ZIP (com as imagens em `textures/`) e use `igz_format: 2`; para
> grupos, crie `protos: [{edges, faces}]` e um grupo
> `{"proto": 0, "xform": [...16 column-major...], "component": true}`.

### Validar o `.igz` gerado

Com o binário fora do repositório e o harness da Onda 1:

```bash
node scripts/ingetrazo/harness.mjs /tmp/meu.igz --json
# ou: node scripts/ingetrazo/verificar.mjs
```

O harness inicia o IngeTrazo 0.6.6 com `--headless --ai-bridge`, espera o
`--ready-file`, chama `list_documents` → `document_info` → `query_model` →
`get_scene_info` → `get_takeoff`, opcionalmente `export_file`, e encerra com
`shutdown`. Veja `scripts/ingetrazo/README.md`.
