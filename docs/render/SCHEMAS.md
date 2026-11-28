# Schemas canônicos — settings, job e qualidade (F0.22)

**Task:** F0.22 (consolidação normativa) · **Data:** 2026-11-21 · **Branch:** `feat/render-enscape-like`
**Status:** **NORMATIVO** para a forma dos dados do renderizador. Ratificação final no gate F0.
**Corrige:** C03, C04, C05, C06, C08, C10, C13, C21, C22, C25 (ver `REVISAO-CONSISTENCIA.md`).
**Substitui como fonte de forma:** os exemplos parciais de `PROTOCOLO.md §3.5/§3.6`, `FLUXO.md §5.2/§6.1`,
`SPEC-CENA-E-CAPTURA.md §5.2/§5.3` e `BENCHMARK.md §3.1`. Esses documentos continuam donos do **comportamento**;
este documento é dono do **fio** (nomes, tipos, unidades, faixas e defaults).

**Irmãos:** [PROTOCOLO.md](PROTOCOLO.md) (mensagens), [CONTRATO-CENA.md](CONTRATO-CENA.md) (cena),
[FLUXO.md](FLUXO.md) (estado de produto), [UI.md](UI.md) (campos), [BENCHMARK.md](BENCHMARK.md) (casos),
`enscape-like/SPEC-ATMOSFERA-V2.md` + `enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md` (modelo físico),
`enscape-like/SPEC-QUALIDADE-PRESETS.md` (presets), `enscape-like/SPEC-COLOR-MANAGEMENT.md` (cor).

> **Regra de precedência (resolve C01/C03/C22).**
> 1. Para **forma de dados** (nomes, tipos, unidades, faixas, defaults): **este documento vence**.
> 2. Para **comportamento de captura**: `SPEC-CENA-E-CAPTURA.md` (F0.2) define o comportamento; este documento
>    define o fio. Não existe mais “a F0.2 vence” sobre a forma.
> 3. Para **atmosfera**: `SPEC-ATMOSFERA-V2.md` é normativa e o `SPEC-ATMOSFERA-V2-COMPLEMENTO.md` prevalece onde
>    divergir. `SPEC-ATMOSFERA.md` (v1) é **histórico**.
> 4. Para **presets**: `SPEC-QUALIDADE-PRESETS.md` (F0.16), já reconciliada com F0.13/F0.14 na §4 deste documento.
> 5. Para **cor/GBuffer**: `SPEC-COLOR-MANAGEMENT.md` (F0.18) §7.2/§7.3.

Legenda: **[C]** decidido nesta consolidação · **[P]** proposta que o gate ratifica · **[v2]** fora da v1.

---

## 0. Resumo executivo

1. **Um único request de job** (`render.still.request`) e **uma única resposta** (`render.job.done`), iguais para
   still, panorama e vídeo na parte comum. Campos específicos ficam em `panorama`, `path` e `output.format`.
2. **`output` no pedido, `outputs[]` no resultado.** O pedido nunca tem `outputs`; o resultado nunca tem `output`.
   `output.dir`/`basename` são desktop; no web o `dir` é omitido e o resultado traz `handle`.
3. **`settings` é um objeto completo** (replace), com atmosfera **totalmente especificada** — não há mais
   `"atmosphere": {"…": …}`. Nomes em **camelCase** no fio; o Rust usa snake_case interno e converte na borda.
4. **Qualidade tem cinco valores canônicos**: `draft`, `medium`, `high`, `ultra`, `capture`. `capture` **não é
   alias de `ultra`**: `capture` é o preset de still/panorama/vídeo (sem TAA, 1:1, determinístico); `ultra` é o teto
   de comparação interativa. A UI expõe subconjuntos, nunca um sexto nome.
5. **Determinismo é parte do schema**: `deterministic`, `seed`, `deadlineMs` no pedido; `seed`, `frameIndex`,
   `exposureEv` e `settingsHash` no `done`. Still com `deterministic:true` exige `autoExposure:false` **ou** EV
   congelado e registrado.
6. **Unidades são explícitas**: metros, graus (na UI/settings), radianos (na cena), horas decimais, EV, K, ms, px.
7. **Artefatos versionáveis** em [`schemas/`](#9-artefatos-versionados) e [`fixtures/`](#9-artefatos-versionados).

---

## 1. `RenderSettings` — forma canônica (camelCase)

`settings` é enviado inteiro em `render.settings.set` e repetido (inline) em cada job. O hash é BLAKE3 do JSON
canônico (chaves ordenadas, números em forma canônica; ver CONTRATO-CENA §5.4).

```json
{
  "version": 1,
  "atmosphere": {
    "timeOfDay": 14.0,
    "date": "2026-03-21",
    "timeZone": -3,
    "latitude": -23.55,
    "longitude": -46.63,
    "trueNorthOffset": 0.0,
    "sun": { "intensity": 1.0, "moonIntensity": 1.0, "moonSize": 1.0, "starBrightness": 1.0 },
    "clouds": {
      "density": 0.4, "variety": 0.5, "cirrus": 0.3, "contrails": 0,
      "baseHeight": 1200, "thickness": 800, "offsetX": 0, "offsetZ": 0
    },
    "wind": { "strength": 0.3, "direction": 0.0 },
    "fog": { "density": 0.0, "height": 50, "steps": 0 },
    "sky": {
      "mode": "cubemap",
      "updateInterval": 0.1,
      "horizonPlate": "off",
      "horizonRotation": 0.0,
      "skybox": { "file": null, "rotation": 0.0, "brightness": 1.0, "sunFromBrightest": true }
    },
    "exposure": { "auto": true, "target": 0.18, "ev": 0.0, "adaptationSpeed": 2.0 },
    "grade": {
      "autoContrast": false, "saturation": 1.0,
      "colorTemperature": 6500, "colorTemperatureStrength": 0.0,
      "vignette": 0.0, "bloom": 0.1, "lensFlare": 0.1, "chromaticAberration": 0.0
    }
  },
  "quality": {
    "preview": "balanced",
    "atmosphere": "high",
    "shadows": "high",
    "textures": "auto",
    "capture": "capture",
    "denoise": false,
    "temporalAA": true,
    "maxFps": 60
  },
  "shadows": { "enabled": true, "quality": "high", "sharpness": 0.5, "cloudShadow": true },
  "ground": { "mode": "project", "color": "#9d9c96", "roughness": 0.95 }
}
```

### 1.1 Tabela de campos, unidades, faixas e defaults

> **Fonte das faixas:** UI §7.4–§7.11 e as specs de atmosfera. Os **defaults de fábrica** e a correção do rótulo
> `RenderQuality = 2` vêm de `enscape-like/SPEC-CPU-MAPPINGS.md` (F0.17); esta tabela fixa a forma e as faixas.
> Onde a UI e a spec divergiam, vale a faixa da spec física e a UI é ajustada. Defaults são **nossos** (não são
> defaults do Enscape — ver `SPEC-QUALIDADE-PRESETS §5`).

#### Atmosfera — tempo e local

| Campo | Tipo | Unidade | Faixa | Default | Enscape / origem |
|---|---|---|---:|---:|---|
| `atmosphere.timeOfDay` | number | hora decimal | 0…24 | 14.0 | `g_hour` |
| `atmosphere.date` | string `YYYY-MM-DD` | — | data válida | hoje | `g_day/month/year` |
| `atmosphere.timeZone` | integer | h | −12…+14 | sistema | `g_timezone` |
| `atmosphere.latitude` | number | ° | −90…90 | 0 | `g_latitude` |
| `atmosphere.longitude` | number | ° | −180…180 | 0 | `g_longitude` |
| `atmosphere.trueNorthOffset` | number | ° | −180…180 | 0 | `g_trueNorthRotationOffset` |

#### Atmosfera — sol, lua, estrelas e nuvens

| Campo | Tipo | Unidade | Faixa | Default |
|---|---|---|---:|---:|
| `sun.intensity` | number | multiplicador (1 = físico) | 0…2 | 1.0 |
| `sun.moonIntensity` | number | multiplicador | 0…2 | 1.0 |
| `sun.moonSize` | number | multiplicador | 0.5…5 | 1.0 |
| `sun.starBrightness` | number | multiplicador | 0…3 | 1.0 |
| `clouds.auto` | boolean | — | aditivo (ausente = false) | false |
| `clouds.density` | number | 0…1 | 0…1 | 0.4 |
| `clouds.variety` | number | 0…1 | 0…1 | 0.5 |
| `clouds.cirrus` | number | 0…1 | 0…1 | 0.3 |
| `clouds.contrails` | integer | contagem | 0…8 | 0 |
| `clouds.baseHeight` | number | m | 200…5000 (teto físico 20 000) | 1200 |
| `clouds.thickness` | number | m | 100…3000 | 800 |
| `clouds.offsetX` | number | m | −20 000…20 000 | 0 |
| `clouds.offsetZ` | number | m | −20 000…20 000 | 0 |
| `wind.strength` | number | 0…1 | 0…1 | 0.3 |
| `wind.direction` | number | ° | 0…360 | 0 |
| `volumetric` | object | — | aditivo (ausente = ligado, 0,5) | — |
| `volumetric.enabled` | boolean | — | `true` \| `false` | true |
| `volumetric.intensity` | number | 0…1 (0,5 = densidade padrão; 1 = 2×) | 0…1 | 0.5 |

#### Atmosfera — névoa e céu

| Campo | Tipo | Unidade | Faixa | Default |
|---|---|---|---:|---:|
| `fog.density` | number | 0…1 (densidade relativa) | 0…1 | 0 |
| `fog.height` | number | m | 1…500 | 50 |
| `fog.steps` | integer | passos | 0 = auto, 8…96 | 0 |
| `sky.mode` | enum | — | `cubemap` \| `screen` \| `hq` | `cubemap` |
| `sky.updateInterval` | number | s | 0…2 | 0.1 |
| `sky.horizonPlate` | enum | — | `off` \| `white` \| `desert` \| `forest` \| `mountains` \| `site` \| `town` \| `urban` \| `whiteGround` | `off` |
| `sky.horizonRotation` | number | 0…1 (=2π) | 0…1 | 0 |
| `sky.skybox.file` | string/null | caminho relativo | `.hdr`/`.exr` | `null` |
| `sky.skybox.rotation` | number | ° | 0…360 | 0 |
| `sky.skybox.brightness` | number | multiplicador | 0…2 | 1.0 |
| `sky.skybox.sunFromBrightest` | boolean | — | — | `true` |

> `horizonPlate` usa os **8 assets** do inventário (C19): `white`, `desert`, `forest`, `mountains`, `site`,
> `town`, `urban`, `whiteGround`, além de `off`.

#### Atmosfera — exposição e grade

| Campo | Tipo | Unidade | Faixa | Default |
|---|---|---|---:|---:|
| `exposure.auto` | boolean | — | — | `true` |
| `exposure.mode` | `auto`/`interior`/`manual` | — | — | `auto` (aditivo; ausente = legado de `auto`) |
| `exposure.target` | number | luminância alvo | 0.05…0.95 | 0.18 |
| `exposure.ev` | number | EV | −5…+5 | 0 |
| `exposure.adaptationSpeed` | number | 1/s | 0.1…10 | 2.0 |
| `grade.autoContrast` | boolean | — | — | `false` |
| `grade.saturation` | number | multiplicador | 0…2 | 1.0 |
| `grade.colorTemperature` | number | K | 2000…12000 | 6500 |
| `grade.colorTemperatureStrength` | number | 0…1 | 0…1 | 0 |
| `grade.vignette` | number | 0…1 | 0…1 | 0 |
| `grade.bloom` | number | 0…1 | 0…1 | 0.1 |
| `grade.lensFlare` | number | 0…1 | 0…1 | 0.1 |
| `grade.chromaticAberration` | number | 0…1 | 0…1 | 0 |

> **Exposição no still (C10).** Com `deterministic:true`, o backend exige `exposure.auto=false` **ou** converte
> a exposição automática antes do frame 0 e registra o `exposureEv` efetivo no `done`. A UI mostra “exposição
> fixada para captura” quando o valor é congelado. Duas capturas iguais não podem divergir por adaptação.

#### Qualidade, sombras e terreno

| Campo | Tipo | Valores | Default | Escopo |
|---|---|---|---|---|
| `quality.preview` | enum | `draft` \| `balanced` \| `high` | `balanced` | sessão |
| `quality.atmosphere` | enum | `draft` \| `medium` \| `high` \| `ultra` | `high` | projeto |
| `quality.shadows` | enum | `draft` \| `medium` \| `high` \| `ultra` | `high` | projeto |
| `quality.textures` | enum | `auto` \| `2k` \| `4k` \| `8k` | `auto` | projeto |
| `quality.capture` | enum | `draft` \| `medium` \| `high` \| `ultra` \| `capture` | `capture` | projeto |
| `quality.denoise` | boolean | v1 sempre `false` | `false` | projeto |
| `quality.temporalAA` | boolean | prévia; ignorado na captura | `true` | sessão |
| `quality.maxFps` | integer | 30 \| 60 \| 0 (ilimitado) | 60 | sessão |
| `quality.edges` | object | aditivo (ausente = desligado) | — | projeto |
| `quality.edges.enabled` | boolean | `true` \| `false` | false | projeto |
| `quality.edges.radiusMm` | number | 0…30 | 5 | projeto |
| `quality.sharpness` | object | aditivo (ausente = ligado, 0,4) | — | projeto |
| `quality.sharpness.enabled` | boolean | `true` \| `false` | true | projeto |
| `quality.sharpness.strength` | number | 0…1 | 0.4 | projeto |
| `shadows.enabled` | boolean | — | `true` | projeto |
| `shadows.quality` | enum | `draft` \| `medium` \| `high` \| `ultra` | `high` | projeto |
| `shadows.sharpness` | number | 0…1 | 0.5 | projeto |
| `shadows.cloudShadow` | boolean | — | `true` | projeto |
| `ground.mode` | enum | `project` \| `plane` \| `none` | `project` | projeto |
| `ground.color` | string `#rrggbb` | sRGB | `#9d9c96` | projeto |
| `ground.roughness` | number | 0…1 | 0.95 | projeto |

### 1.2 Mapeamento para `Project.render`

| Bloco do fio | Onde vive no projeto | Regra |
|---|---|---|
| `settings.atmosphere.*` | `Project.render.atmosphere` | persistido; campos desconhecidos preservados |
| `settings.quality.*` exceto `preview`/`temporalAA`/`maxFps` | `Project.render.quality` | persistido |
| `settings.quality.preview`/`temporalAA`/`maxFps` | `RenderSession` | **nunca** no projeto |
| `settings.shadows.*` | `Project.render.shadows` | persistido |
| `settings.ground.*` | `Project.render.ground` | persistido |
| `output.width/height/formats/samples/alpha/dir/basename` | `Project.render.output` (padrões) | o job sempre envia o valor efetivo |
| `materialOverrides` | `Project.render.materialOverrides` | mapa por id; não entra em `settings` |
| `skybox` | `Project.render.atmosphere.sky.skybox` | caminho relativo + hash; ver D-HDRI |

> `Project.render` é o **documento de produto**; `settings` é o **objeto de fio**. O bloco `atmosphere` tem o mesmo
> conteúdo nos dois. O backend não lê `Project.render`: recebe `settings` inline no job (CONTRATO-CENA §4.7).
>
> **`Project.render` não tem `still`, `skybox` de topo nem `quality.preview`.** A estrutura de produto é
> `atmosphere`, `quality{atmosphere,shadows,textures,capture,denoise}`, `shadows`, `ground`, `output`, `materialOverrides`
> (e `presets` reservado), como no `FLUXO §5.2`.
>
> **Quem migra:** a implementação da F1 (store `Project.render` em TS) migra o antigo
> `still{width,height,quality,outputs,samples,alpha,denoise,folder,pattern}` para `output{width,height,formats,
> samples,alpha,dir?,basename?}` + `quality.capture`, e move o `skybox` de topo para `atmosphere.sky.skybox`.
> Leitura tolerante aceita o formato antigo uma vez e grava o novo na primeira escrita. Nenhum outro documento
> reabre `Project.render.still`.

### 1.3 Validação

- Campo desconhecido: **ignorado** (aditivo), sem erro (PROTOCOLO §9.1).
- Valor fora da faixa ou tipo errado: `render.job.error{code:"invalid_settings"}` — **sem clamp silencioso**.
- `settings` completo é obrigatório na v1; patch parcial é **[v2]**.
- `settingsHash` (BLAKE3 do JSON canônico) é conferido se presente; divergência = `bad_request`.

---

## 2. Job request/response — forma canônica

### 2.1 `render.still.request` (C03/C04)

```json
{
  "t": "render.still.request",
  "seq": 12,
  "id": "job_01J9Z4K3",
  "jobId": "job_01J9Z4K3",
  "sceneRevision": 42,
  "cameraRev": 11,
  "camera": {
    "projection": "perspective",
    "position": { "x": 12, "y": -8, "z": 1.6 },
    "target": { "x": 0, "y": 5, "z": 1.6 },
    "up": { "x": 0, "y": 0, "z": 1 },
    "fovY": 1.0471976,
    "orthoHeight": 0,
    "near": 0.1,
    "far": 1000
  },
  "settingsRev": 7,
  "settings": { "version": 1, "…": "§1" },
  "settingsHash": "blake3:…",
  "output": {
    "dir": "/home/u/proj/Renderizacoes",
    "basename": "casa_20261120-143000_3840x2160",
    "width": 3840,
    "height": 2160,
    "formats": ["png", "exr"],
    "samples": 64,
    "alpha": true,
    "layers": [],
    "layerFormat": "exr",
    "objectIdMap": false
  },
  "deterministic": true,
  "seed": 42,
  "deadlineMs": 300000
}
```

| Campo | Obrigatório | Regra |
|---|---|---|
| `jobId` | sim | ULID/UUID ≤ 64; igual ao `id` do envelope |
| `sceneRevision` | sim | exatamente a revisão aplicada; senão `stale_scene` |
| `cameraRev` | não | confere a pose pinada; divergência = `stale_camera` |
| `camera` | sim | autoritativa; não altera a câmera da sessão |
| `settingsRev` | não | confere o settings pinado; divergência = `stale_settings` |
| `settings` | sim | objeto completo (§1) |
| `settingsHash` | não | BLAKE3 do settings canônico; divergência = `bad_request` |
| `output` | sim | §2.3 |
| `deterministic` | não | default `true`; `frameIndex=0`, sem TAA/upscaler |
| `seed` | não | default `42`; não derivar de `jobId` |
| `deadlineMs` | não | default 300 000; máximo 900 000 |

**Variantes:** `render.panorama.request` acrescenta `panorama{width,height,stereo,yawOffsetDeg,format,pixelCopyRatio}`
e exige `output.format` em vez de `formats[]`; `render.video.request` acrescenta `path{fps,durationSeconds,bitrate,
format,codec,keyframes[]}` (a câmera é o `path`) e usa `output.width/height/format/alpha`. O restante — pins,
`settings`, `settingsHash`, `deterministic`, `seed`, `deadlineMs` — é **idêntico**.

### 2.2 `render.job.done` (resposta)

```json
{
  "t": "render.job.done",
  "seq": 14,
  "id": "job_01J9Z4K3",
  "re": "job_01J9Z4K3",
  "jobId": "job_01J9Z4K3",
  "kind": "still",
  "sceneRevision": 42,
  "settingsHash": "blake3:…",
  "seed": 42,
  "frameIndex": 0,
  "exposureEv": 0.0,
  "outputs": [
    {
      "kind": "color",
      "format": "png",
      "path": "/home/u/proj/Renderizacoes/casa_20261120-143000_3840x2160.png",
      "width": 3840,
      "height": 2160,
      "bytes": 4821937,
      "hash": "blake3:…",
      "colorSpace": "srgb",
      "icc": "sRGB2014"
    }
  ],
  "stats": { "ms": 17342, "gpuMs": 15120, "samples": 64, "backend": "vulkan" }
}
```

- `outputs[]` tem um item por arquivo/camada; `hash` é BLAKE3 do arquivo final; `bytes` é o tamanho real.
- `kind`: `color`, `exr`, `alpha`, `depth`, `objectId`, `materialId`, `panorama`, `video`, `objectIdMap`, `thumbnail`.
- `frameIndex` = 0 no still; `exposureEv` é o EV efetivo (congelado ou convergido), registrado para reprodução.
- No web, `path` é substituído por `handle` (`opfs:/…` ou handle de File System Access) + `mime`.
- Um arquivo que falha faz o job inteiro falhar (`io`); nunca se anuncia subconjunto parcial como sucesso.

### 2.3 `output` — regras

| Campo | v1 | Regra |
|---|---|---|
| `dir` | desktop | absoluto, sob `welcome.render.outputRoots`; omitido no web |
| `basename` | sim | `[A-Za-z0-9._-]{1,120}`, sem separador, sem `..`, sem extensão |
| `width`/`height` | sim | 320…8192, ≤ 64 MP (web ≤ 4096/lado e 32 MP); aviso > 32 MP |
| `formats` | still | `png`, `exr`; ≥ 1; `jpeg` é v2 |
| `samples` | não | `0` = auto, ou 32/64/128/256 (**1 não é válido** — C21) |
| `alpha` | não | bool; PNG com alpha, EXR com A |
| `layers` | não | `alpha`, `depth`, `objectId`, `materialId`; **v1 exige `[]`** (C16) |
| `layerFormat` | não | `exr` (padrão) ou `png`; só com `layers` não vazio |
| `objectIdMap` | não | bool; só com `layers` contendo `objectId` |

> **Camadas (C16):** contrato **aceito**, **implementação v2**. Na v1, `layers` não vazio ou `objectIdMap:true`
> resulta em `render.job.error{code:"unsupported_feature"}`. O teste 20 do PROTOCOLO deixa de ser gate de F1/F4.

---

## 3. Taxonomia de qualidade (C05/C06)

### 3.1 Tabela única

| Valor | Onde aparece | TAA | Upscaler | Objetivo |
|---|---|---|---|---|
| `draft` | prévia, captura opcional | não | sim (preview) | interativo mínimo |
| `medium` | atmosfera/sombras (a prévia usa `balanced`, valor equivalente) | sim (prévia) | sim (preview) | prévia padrão |
| `high` | prévia, still 1080p | sim (prévia) | não | padrão de projeto |
| `ultra` | comparação interativa | sim (prévia) | não | teto visual sem regra de captura |
| `capture` | still/panorama/vídeo | **não** | **não** | determinismo da captura |

- `previewQuality` da UI (`Rascunho`/`Equilibrada`/`Alta`) mapeia para `draft`/`balanced`/`high` (R2: o enum de
  `quality.preview` é `draft | balanced | high` — `medium` **não** é valor de prévia).
- `captureQuality` da UI oferece `Rascunho`/`Alta`/`Ultra`/`Captura` = `draft`/`high`/`ultra`/`capture`, default
  **`Captura`**. `medium` existe no schema e no protocolo, mas não é oferecido nesse select.
- O **benchmark** usa `capture` no still de referência (não `ultra`) — BENCHMARK §3.1/§5.1.
- `ultra` e `capture` **não** são aliases. Um request com `quality.capture:"ultra"` + `deterministic:true` é aceito,
  mas o backend aplica as regras de determinismo do job (sem TAA) e registra o preset efetivo no `stats`.

### 3.2 Comportamento por preset (reconciliação F0.13/F0.14/F0.16)

| Dimensão | `draft` | `medium` | `high` | `ultra` | `capture` |
|---|---|---|---|---|---|
| Cascatas CSM | **4** | **4** | **4** | **4** | **4** |
| PCSS (bloqueador + espiral) | 4 + 4 @1024² | 8 + 8 @1024² | 8 + 8 @2048² | 8 + 8 @2048² | 8 + 8 @4096² |
| GI (v1) | **desligada** (IBL+GTAO) | **desligada** | **desligada** | **desligada** | **desligada** |
| AA | nenhum | TAA (prévia) | TAA (prévia) | TAA (prévia) | **sem TAA** |
| FXAA | — | — | — | — | **v2** apenas |
| Céu — passos de nuvem | 24 | 48 | 96 | 160 | 160 |
| Céu — passos de luz | 4 | 8 | 12 | 16 | 16 |
| Névoa — passos | 8 | 16 | 32 | 64 | 64 |
| Texturas | base 512 | 2K | 4K | 8K | 4K/8K |
| Orçamento de atmosfera @1080p | ≤ 3 ms | ≤ 5 ms | ≤ 6 ms | ≤ 6 ms | ≤ 7 ms (still) |

- **GI/ReSTIR/path tracing não entram na v1** (SPEC-GI §6.1). O ambiente da v1 é IBL + GTAO + bent normal.
  A tabela F0.16 anterior prometia “indireta amortecida” em `high`/`ultra`; isso fica **v2/F6**.
- **FXAA é v2** (SPEC-POST §7.3/§8). O fallback sem TAA na v1 é “sem AA”, não FXAA.
- **4 cascatas** em todos os presets (SPEC-GI §1.1/§6.1); a F0.16 citava 3 por engano.
- O teto de **6 ms** vale para prévia (`draft`…`ultra`); `capture` pode usar **7 ms** porque não é interativo e
  roda com orçamento de still (C13). O gate F3 mede `high`.

---

## 4. Determinismo da captura (C10)

Um job `deterministic:true` garante, no mesmo backend/GPU/driver:

| Requisito | Regra |
|---|---|
| Exposição | `autoExposure=false` **ou** convergir antes do frame 0 e registrar `exposureEv` no `done` |
| TAA | desligado na captura (`capture` ou qualquer preset com `deterministic:true`) |
| Upscaler | desligado (FSR/DLSS/XeSS ausentes na v1) |
| Tempo/vento | `timeOfDay`, `wind.strength`, `wind.direction` e offsets de nuvem congelados no job |
| Jitter/ruído | `seed` explícito (default 42); `frameIndex = 0` |
| Ordem de primitivas | estável (índices, não hash map) |
| Metadados | PNG sem tempo; EXR sem `DateTime`; vídeo sem `creation_time` |
| Verificação | 3 execuções → **1 hash por arquivo** (`outputs[].hash`) |

- Cross-GPU é comparado por **imagem** (SSIM/ΔE), não por hash (PROTOCOLO §4.5).
- `exposureEv` e `frameIndex` no `done` são a prova do que foi usado; o `settingsHash` prova os settings.

---

## 5. `case.json` — metadado de benchmark

O `case.json` é **metadado de referência**, não o request. O request é o §2.1. O schema está em
[`schemas/case.schema.json`](schemas/case.schema.json) e o exemplo em [`fixtures/case.example.json`](fixtures/case.example.json).

Campos obrigatórios: `caseId`, `scene`, `sceneVersion`, `sceneSha256`, `shot`, `renderer`, `rendererVersion`,
`capturedAt`, `camera`, `sun`, `atmosphere`, `output`, `preset`, `seed`, `machine`.

- `scene` = `REF-praca-v1`; o arquivo é `tests/render/reference/scenes/REF-praca-v1.json` (extensão
  `.hestia.json` é aceita; **nunca** `.hip` — C18).
- `preset` = `draft|medium|high|ultra|capture` (§3).
- `atmosphere` é um **resumo** dos campos que afetam a imagem (sol, nuvens, névoa, exposição), não o settings inteiro.
- `output.pngSha256`/`exrSha256` provam integridade; imagens ficam fora do git (BENCHMARK §6).
- O `case.json` do Enscape e o do Hestia usam o **mesmo schema**; `renderer` distingue.

---

## 6. Protocolo de benchmark — request válido (C04/C08/C18)

```json
{
  "t": "render.still.request",
  "seq": 1,
  "id": "bench_REF-praca-v1_S1-frontal",
  "jobId": "bench_REF-praca-v1_S1-frontal",
  "sceneRevision": 1,
  "cameraRev": 1,
  "camera": { "…": "shot S1-frontal" },
  "settingsRev": 1,
  "settings": { "…": "§1, com preset capture" },
  "settingsHash": "blake3:…",
  "output": {
    "dir": "tests/render/out/still",
    "basename": "REF-praca-v1@1_S1-frontal_2026-03-21_15-00",
    "width": 1920,
    "height": 1080,
    "formats": ["png", "exr"],
    "samples": 64,
    "alpha": false,
    "layers": []
  },
  "deterministic": true,
  "seed": 42,
  "deadlineMs": 300000
}
```

- **Não há** `scenePath`, `atmosphere`, `quality` nem `caseId` no topo do request. A cena já está no
  `sceneRevision`; atmosfera/qualidade vão em `settings`; `caseId` é metadado do `case.json`.
- `r_captureOriginalRes` é **0** em todos os protocolos: a captura usa `output.width/height`, nunca a tela (C08).
- `sceneRevision`/`cameraRev`/`settingsRev` são pinos: o harness sincroniza a cena, envia settings, e só então pede o
  still. Pins divergentes = `stale_*`, não um render “quase certo”.
- A cena de referência é `REF-praca-v1.json` (formato Hestia), nunca `ref-praca.hip` (C18).

---

## 7. Unidades e convenções

| Grandeza | No fio | Na UI | Observação |
|---|---|---|---|
| Comprimento | metro | metro | cena e settings |
| Ângulo | grau (settings/UI) / radiano (câmera) | grau | `camera.fovY` é radiano |
| Hora | hora decimal 0…24 | `HH:MM` | 14.5 = 14:30 |
| Data | `YYYY-MM-DD` | date picker | fuso do settings |
| Temperatura | K | K | |
| Exposição | EV | EV | `exposure.ev` |
| Tempo de job | ms | s | `deadlineMs`, `stats.ms` |
| Resolução | px | px | |
| Cor | `#rrggbb` sRGB | idem | decode exato (SPEC-COLOR-MANAGEMENT §7.2) |

- JSON pode trazer `f64`; o backend converte para `f32` e rejeita `NaN`/`Inf`.
- Números em notação canônica no hash (sem `1.0` vs `1`, chaves ordenadas).
- Enum desconhecido em campo **obrigatório** = `unsupported`; em campo opcional = ignora com aviso.

---

## 8. Versionamento

| Versão | Dono | Regra |
|---|---|---|
| `settings.version` | este doc | inteiro; aditivo dentro da mesma major |
| protocolo `1.2` | PROTOCOLO | envelope/mensagens |
| `render-scene/1.2` | CONTRATO-CENA | cena |
| `case.json` | este doc | campos novos opcionais |

- Campo novo é opcional e ignorado por quem não conhece (PROTOCOLO §9.1).
- Remoção/renomeação só em major, com negociação.
- As fixtures de `fixtures/` são a referência de paridade TS/Rust (ARQUITETURA §5.4).

---

## 9. Artefatos versionados

| Arquivo | Papel |
|---|---|
| [`schemas/render-settings.schema.json`](schemas/render-settings.schema.json) | JSON Schema de `RenderSettings` |
| [`schemas/job-request.schema.json`](schemas/job-request.schema.json) | request de still (variantes em §2.1) |
| [`schemas/job-done.schema.json`](schemas/job-done.schema.json) | resposta `done` |
| [`schemas/case.schema.json`](schemas/case.schema.json) | metadado de benchmark |
| [`schemas/budgets.json`](schemas/budgets.json) | espelho normativo dos orçamentos (BENCHMARK §5.1); a fonte executável consumida pelo harness é `tests/render/benchmark/budgets.json`, e o drift é reprovado pelo check |
| [`fixtures/settings.default.json`](fixtures/settings.default.json) | settings default canônico |
| [`fixtures/still.request.json`](fixtures/still.request.json) | request válido (decodifica nos dois lados) |
| [`fixtures/still.done.json`](fixtures/still.done.json) | resposta válida |
| [`fixtures/case.example.json`](fixtures/case.example.json) | case de referência |

> Na F1, os mesmos arquivos são copiados/validados em `tests/render/contract/fixtures/` e o check de CI da F0.23
> valida os fixtures contra os schemas. Até lá, esta pasta é a fonte.

---

## 10. Critérios de pronto (C22)

- [ ] UI, PROTOCOLO, FLUXO, BENCHMARK e F0.16 usam os mesmos nomes e os cinco valores de qualidade.
- [ ] Um fixture único de request decodifica em Rust e em TS sem campo “ignorado por engano”.
- [ ] `settingsHash` de `fixtures/settings.default.json` é estável entre os dois lados.
- [ ] Nenhum `"…"` normativo resta em `settings`/`output`.
- [ ] `capture` × `ultra` está resolvido por comportamento (§3), não por alias.
