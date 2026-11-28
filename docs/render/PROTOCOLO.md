# Protocolo do renderizador — perfil 1.2 (F0.5)

**Task:** F0.5 · **Data:** 2026-11-20 · **Branch:** `feat/render-enscape-like`
**Status:** proposta para o gate F0.7. Nenhum código de produção foi criado ou alterado.
**Base:** protocolo de plugins **1.1** (`docs/plugins/02-protocolo.md`, `packages/plugin-api/src/protocol.ts`).
Este documento define o **perfil 1.2**, aditivo: blobs binários de cena e mensagens `render.*`. O 1.1 continua
negociável e nada do que existe quebra.
**Irmãos:** [CONTRATO-CENA.md](CONTRATO-CENA.md) (campos da cena), [ARQUITETURA-RUST.md](ARQUITETURA-RUST.md)
(workspace, transporte de prévia, segurança), [BENCHMARK.md](BENCHMARK.md) (jobs de referência),
[SCHEMAS.md](SCHEMAS.md) (**forma canônica** de settings, request e `done`),
`enscape-like/SPEC-CENA-E-CAPTURA.md` (**F0.2 final**, comportamento de captura).

> **Integra F0.2 final, 2026-11-20.** A `SPEC-CENA-E-CAPTURA.md` foi concluída e é a fonte do **comportamento** de captura.
> Esta revisão incorpora still/panorama/vídeo, alinha nomes e fases e registra as divergências da versão anterior.
> **Forma de dados:** `SCHEMAS.md §2` (C03/C04). Em conflito de **forma**, vale o `SCHEMAS.md`; em **comportamento**,
> vale a F0.2. Não existe mais a cláusula circular “a F0.2 vence” sobre o fio.
>
> **Mudanças desta revisão:** `render.settings.set` (antes `settings.update`), `render.job.error` (antes
> `render.error`), `render.panorama.request`/`render.video.request`, `sceneRevision` em todo job, fases `queued` e
> `denoising`, camadas e formatos de vídeo. Divergências registradas em §9.4.

Legenda: **[C]** decidido · **[P]** proposta desta task · **[v2]** fora da v1 · **[a confirmar]** detalhe de implementação.

---

## 0. Resumo executivo

1. Envelope e transporte continuam os do 1.1: JSON em texto, WebSocket loopback, plugin = servidor, `hello` primeiro,
   `seq`/`ack`, heartbeat, token HMAC.
2. O 1.2 acrescenta **quadros binários** para malhas grandes (um blob chunked, cabeçalho de 32 bytes) e mensagens
   `render.settings.set`, `render.still.request`, `render.panorama.request`, `render.video.request` e `render.job.*`.
3. **Nunca há pixels no protocolo de cena/job.** Still, panorama e vídeo são **arquivos**; prévia é canal separado
   (shm no desktop, `OffscreenCanvas` no web; fallback binário WS).
4. Todo job pina `sceneRevision`, câmera e settings; o backend valida e responde `accepted` (opcional),
   `progress` (≤ 10 Hz), `done` (com arquivos + hashes) ou `render.job.error`.
5. Um job por `RenderInstance` na v1; segundo pedido = `busy`. Cancelamento é idempotente e remove parciais de
   still/panorama/vídeo.
6. Fases estáveis (`queued → preparing → building_bvh → rendering → denoising → encoding → writing → done`) e
   fração monotônica; a UI não depende de string de fase para o layout. `queued` dura só a admissão na v1.
7. Captura **re-renderiza** a cena na resolução e qualidade pedidas (`Capture`), nunca é upscale de screenshot do
   viewport; preview pode usar escala/upscale, captura não.
8. Compatibilidade: host/plugin 1.1 não veem `render.*`; 1.2 negocia, anuncia `render.contract`, `features`,
   `limits` (e os blocos aditivos `texture`/`web`/`shm`) no `hello`, e a UI se adapta.
9. Segurança: loopback, `Origin`/`Host`, token, limites antes do parse, caminhos em allowlist, sem execução de
   binário pelo web.

---

## 1. Transporte e framing

### 1.1 Envelope

```json
{ "t": "<tipo>", "seq": 12, "id": "<correlação opcional>", "re": "<id respondido opcional>", "...": "campos" }
```

- `seq`: contador crescente por remetente; o receptor confirma com `ack`. `ack`, `ping`, `pong`, `bye`, `error` e
  os tipos **transientes** do 1.2 (§1.6) não consomem `seq`.
- `id`: identifica um pedido cancelável (job, resync). `re`: resposta a um `id`.
- Regras de duplicata/salto/timeout são as do 1.1, com a exceção de cena com blobs (§1.5).
- Nada de imagem como sincronização: `image_payload_forbidden` continua valendo para `data:image/*` e as chaves
  `png`, `jpeg`, `image`, `frame`, `pixels`, `bitmap`, `screenshot`.

### 1.2 Transportes

| Ambiente | Transporte | Papéis | Observação |
|---|---|---|---|
| Desktop | WebSocket `ws://127.0.0.1:<porta>` | app = cliente, sidecar = servidor | token HMAC obrigatório |
| Web | `MessagePort` do worker | app = host lógico, worker = plugin | mesma máquina de mensagens; `ArrayBuffer` transferido |
| Testes | WebSocket loopback | igual ao desktop | `crates/hestia-renderer` já valida |

O contrato é o mesmo nos três. O que muda é o adaptador de transporte; nenhuma mensagem ganha significado
diferente no web. No web não há token (mesma origem) nem caminho absoluto.

### 1.3 Texto vs binário

| Conteúdo | Formato | Limite |
|---|---|---|
| Controle (`hello`, `welcome`, câmera, settings, job, progresso, erro) | texto JSON | 1 MiB por quadro |
| Cena pequena (inline) | texto JSON | 64 MiB por quadro (exceção do 1.1) |
| Cena grande (malha; ver §1.4) | binário + manifesto JSON | 16 MiB por quadro; 512 MiB por blob |
| Prévia (fallback) | binário | 16 MiB por quadro; sem ack |
| Arquivo de saída | **fora do protocolo** | caminho/handle + hash |

Texturas **não** viajam no binário do protocolo na v1: são `uri` + `hash` (bytes fora do fio). O blob binário é para
geometria. Se no futuro uma textura precisar viajar, será um `kind` novo, nunca `data:`.

### 1.4 Cabeçalho binário

Little-endian, 32 bytes, seguido de payload.

| Offset | Tam. | Campo | Regra |
|---:|---:|---|---|
| 0 | 4 | `magic` | bytes `H S R 1` |
| 4 | 1 | `version` | `1` |
| 5 | 1 | `kind` | `1` = blob de cena; `2` = prévia (fallback) |
| 6 | 2 | `flags` | bit 0 = último chunk; bits 1–15 reservados (0) |
| 8 | 4 | `seq` | `seq` da mensagem JSON que referencia o blob |
| 12 | 4 | `blobId` | id do blob no manifesto (1..n); na prévia, `frameId` |
| 16 | 4 | `chunkIndex` | 0-based |
| 20 | 4 | `chunkCount` | total de chunks |
| 24 | 4 | `payloadLen` | bytes deste payload |
| 28 | 4 | `reserved` | 0 |

- Payload no offset 32; arrays internos alinhados a 16 bytes; offsets no manifesto JSON.
- O receptor valida **antes de alocar**: magic, versão, `kind`, `chunkIndex < chunkCount`,
  `payloadLen ≤ 16 MiB`, `blobId` conhecido no manifesto pendente, `seq` do manifesto, soma ≤ `byteLength`.
- O blob é remontado na ordem; BLAKE3 do resultado precisa casar com o manifesto. Divergência = `bad_blob`
  (não fatal): descarta o parcial, pede `scene.resync`.
- Um blob por vez: não há intercalação de chunks de blobs diferentes na mesma conexão. Violação = `bad_request`.

### 1.5 Mensagem de cena com blobs

Uma mensagem `scene.snapshot` ou `scene.delta` que referencia blobs é **uma unidade lógica**:

```
JSON (manifesto) ──► chunk 0 ──► chunk 1 ──► … ──► chunk n-1 ──► ack
```

- O JSON é enviado primeiro, com `blobs: [{id, byteLength, chunks, hash, kind}]`.
- O `ack` do JSON só é enviado **depois** de todos os chunks verificados; é isso que dá backpressure de cena.
- Timeout do ack de cena com blobs: **120 s** (não 5 s), com heartbeat normal. Estourou = `blob_timeout`, não
  fatal; o host reenvia o snapshot; duas falhas seguidas = `error` fatal de sessão.
- Enquanto um snapshot/delta com blobs não foi acked, o host não envia outro. Deltas sem blob podem ir depois,
  mas o host deve aguardar para manter a ordem de revisão.
- Se o receptor perder a conexão no meio, o parcial é descartado; no reconnect, `hello.resume` decide entre delta
  e snapshot.

### 1.6 Mensagens transientes (sem `seq`/`ack`)

| Tipo | Motivo |
|---|---|
| `render.job.progress` | 10 Hz; confirmar cada progresso é ruído |
| quadros de prévia (`kind=2`) | descartáveis; *latest-wins* |

Todo o resto continua numerado e confirmado. `render.job.done`, `render.job.error` e `render.job.accepted` são
numerados.

### 1.7 Limites gerais

| Limite | Desktop | Web v1 | Erro |
|---|---:|---:|---|
| Quadro de controle | 1 MiB | 1 MiB | `bad_frame` |
| Quadro de cena inline | 64 MiB | 64 MiB | `bad_frame` |
| Quadro binário | 16 MiB | 16 MiB | `bad_frame` |
| Blob | 512 MiB | 192 MiB | `scene_too_large` |
| Snapshot total | 512 MiB | 192 MiB | `scene_too_large` |
| Delta total | 32 MiB | 16 MiB | `delta_too_large` |
| Profundidade JSON | 32 | 32 | `bad_frame` |
| Mensagens de controle em voo | 8 | 8 | `ack_timeout`/`out_of_order` |
| Conexões | 1 | 1 (worker) | segunda recusada |

Os limites de cena (entidades, triângulos, texturas) são anunciados no `hello.render.limits` e validados pelo
backend (CONTRATO-CENA §7). O protocolo não substitui a validação de cena.

---

## 2. Handshake, versão e capacidades

### 2.1 `hello` (plugin → host)

```json
{
  "t": "hello",
  "seq": 1,
  "protocol": { "min": "1.1", "max": "1.2" },
  "manifest": { "…": "…" },
  "auth": { "nonce": "…" },
  "render": {
    "protocol": "1.2",
    "contract": "render-scene/1.2",
    "features": ["mesh.inline", "mesh.blob", "mesh.normals", "mesh.uvs", "material.metalness", "material.alpha", "terrain.plane", "layers", "panorama", "video"],
    "limits": {
      "maxEntities": 200000,
      "maxTriangles": 50000000,
      "maxVerticesPerMesh": 16000000,
      "maxSnapshotBytes": 536870912,
      "maxDeltaBytes": 33554432,
      "maxTextureDim": 4096
    },
    "texture": {
      "maxDimension": 4096,
      "formats": ["rgba8unorm", "rgba8unorm-srgb"],
      "mips": "generated",
      "compressed": false,
      "decode": "worker",
      "cache": "id+hash",
      "downscale": "announced"
    },
    "web": {
      "budget": "web-v1",
      "canvas": { "width": 1920, "height": 1080, "dpr": 1.0 },
      "scale": { "min": 0.5, "gate": 0.67, "max": 1.0 },
      "fps": { "gate": 30, "target": 60 },
      "frameP95Ms": 33.3,
      "memory": { "workingSetTargetMiB": 256, "workingSetGateMiB": 384, "tabIdleMiB": 300, "tabPeakMiB": 600 },
      "maxStillDim": 4096,
      "maxStillMp": 32,
      "fallback": ["scale", "preset:draft", "maxFps:30", "error"]
    },
    "shm": {
      "preview": { "slots": 3, "strideAlign": 256, "maxWidth": 1920, "maxHeight": 1080, "header": "HSPV", "version": 1, "unlinkAfterFirstFrame": true }
    },
    "preview": "shm",
    "gpu": { "adapter": "…", "vendor": "…", "backend": "vulkan|metal|dx12|webgpu" }
  }
}
```

- `render` é opcional: um plugin 1.1 que não desenha não manda; o host não abre a view `render`.
- `render.protocol` é o perfil que o plugin fala; `render.contract` é o contrato de cena (CONTRATO-CENA §6).
- `features` é a lista efetiva (não a desejada). O host não envia o que não está nela, exceto para testar fallback.
- `limits` são os do backend (desktop/web); o host usa para validar antes de enviar e para desabilitar campos.
- `texture.maxDimension` é o limite **efetivo** de lado: `min(teto do preset, 4096 no web, maxTextureDimension2D)`;
  a política única por backend está em `CONTRATO-CENA §7.1.1`. É o **mesmo** limite que `limits.maxTextureDim`
  (que continua sendo o usado na validação de cena); os dois devem coincidir e a divergência torna o `hello`
  inválido — não existem dois números para o mesmo limite. `texture.formats` é a allowlist efetiva de upload (v1:
  RGBA8 com e sem sRGB); `compressed:false` + `cache:"id+hash"` dizem que não há KTX2/BC/ASTC nem cache OPFS na v1.
  `downscale` (`reject` no desktop, `announced` no web) informa o que acontece acima do limite — é política, não
  campo novo de `settings`; o valor efetivo de cada textura vai em `stats`. O exemplo acima é ilustrativo e agrega
  os blocos opcionais dos dois backends (`shm` de desktop, `web` do worker WASM); por ter bloco `web`, ele mostra o
  efetivo **web** em `limits.maxTextureDim`/`texture.maxDimension` (4096, `downscale:"announced"`), enquanto um
  hello desktop mostraria `min(8.192, maxTextureDimension2D)` e `"reject"` — os demais `limits` do exemplo são os
  valores de referência do desktop (CONTRATO-CENA §7.1).
- `texture`, `web` e `shm` são **opcionais e aditivos** (§9.1): ausência = comportamento do 1.2 sem esta revisão
  (textura ≤ `limits.maxTextureDim`, orçamento web não anunciado, canal só por `preview`). Um host 1.2 que os
  conhece usa-os; um host 1.1 os ignora.
- `web` só aparece quando o backend é o worker WASM: reafirma os limites da régua própria (`ARQUITETURA §4.5`) para
  a UI anunciar escala/qualidade adaptativa sem inventar constante no cliente. O host **não** usa `web` para
  validar cena (isso é `limits`); usa para exibir aviso e para saber em que degrau de fallback está. A ordem de
  `fallback` é a mesma de `ARQUITETURA §4.5` (escala → `draft` → `maxFps=30` → erro claro).
- `shm` só aparece quando `preview:"shm"` (desktop). `shm.preview` descreve o segmento: **3 slots**,
  `stride` múltiplo de 256, prévia ≤1920×1080, cabeçalho `HSPV` v1 com **256 B por slot** (campos em
  `ARQUITETURA §3.8`; os bytes restantes são reserva até a v2, e o slot começa 256-alinhado), `unlink` após o
  primeiro frame (`ARQUITETURA §3.8`; na v1 quem executa o `unlink` é o **escritor/sidecar**, decisão do
  `MÉDIO-1` da revisão F1.9). Não é um segundo handshake: é o mesmo `hello`, e `preview` continua sendo o campo
  único que escolhe o canal (`shm`/`ws`/`none`).
- `preview`: `shm` (desktop com segmento válido), `ws` (fallback **anunciado** — inclusive quando o nome do
  segmento está ausente/inválido ou a plataforma não tem `shm`, `§3.5` #8), `none` (headless ou
  `HESTIA_PREVIEW=none`).
- `gpu` é diagnóstico; a UI pode mostrar no “Sobre”/erro, não é requisito.

### 2.2 `welcome` (host → plugin)

O `welcome` do 1.1 é mantido (`protocol`, `api`, `sessionId`, `granted`, `denied`, `heartbeatMs`, `cameraMode`,
`resumed`). O 1.2 acrescenta:

```json
{
  "t": "welcome",
  "seq": 2,
  "protocol": "1.2",
  "api": "1.0",
  "sessionId": "s_…",
  "granted": ["scene.read", "events.subscribe", "camera.read", "camera.write", "overrides.write", "render.control", "render.still", "render.panorama", "render.video", "render.preview"],
  "denied": [],
  "heartbeatMs": 5000,
  "cameraMode": "follow-hestia",
  "resumed": false,
  "render": {
    "contract": "render-scene/1.2",
    "sceneRevision": 42,
    "settingsRev": 7,
    "outputRoots": ["/home/u/proj", "/home/u/proj/Renderizacoes"],
    "preview": "shm"
  }
}
```

- `render.sceneRevision`/`settingsRev` são o estado inicial que o host vai enviar; o backend começa vazio e espera
  o snapshot/settings. Não são um atalho para “pular” a cena.
- `render.outputRoots` é a allowlist de pastas para jobs; o pedido ainda traz `output.dir`, que precisa estar sob
  uma raiz. No web, `outputRoots` é vazio e o job usa handle. A lista é fixa por sessão; se o usuário escolher uma
  pasta fora dela, o host usa a pasta padrão ou reinicia o sidecar com a nova raiz — adicionar raiz a quente é
  **[v2]**.
- `events.subscribe` é necessário para `scene.delta` e `camera.update`; por isso aparece em `granted` (C12).
  `render.preview` só é concedido quando o canal de prévia é `ws` (fallback); no desktop com `shm` e no web com
  `OffscreenCanvas` ele não é necessário.
- O campo `welcome.render.preview` confirma o canal escolhido (`shm`, `ws`, `none`). `shm` só pode ser confirmado se
  o `hello` trouxe `shm.preview`; se o host não suportar o segmento (ou a criação falhar), confirma `ws` mesmo que o
  plugin tenha oferecido `shm`, e a UI não muda de estado.
- Se `granted` não tiver `render.still`, o host não deve pedir still; se pedir, `permission_denied`.

### 2.3 Capacidades novas

| Capacidade | Permite | Depende de |
|---|---|---|
| `render.control` | `render.settings.set`, `render.cancel` | `scene.read` |
| `render.still` | `render.still.request` | `scene.read`, `camera.read`, `render.control` |
| `render.preview` | quadros binários de prévia no fallback WS | `render.control` |
| `render.panorama` **(F5)** | `render.panorama.request` | `render.still` |
| `render.video` **(F5)** | `render.video.request` | `render.still` |

- O host concede; o plugin **pede** no manifesto. Sem concessão, a mensagem é recusada com `permission_denied`.
- `render.still` não concede `camera.write`; a câmera do job é explícita e não move a câmera da sessão.
- `render.preview` não é necessário no desktop com shm nem no web com `OffscreenCanvas`; só no fallback.
- Não confunda `hello.render.preview` (canal: `shm`/`ws`/`none`) com a capacidade `render.preview` (permissão para
  enviar quadros binários de prévia no fallback WS). São coisas diferentes com nomes parecidos.

### 2.4 Negociação

| Host | Plugin | Resultado |
|---|---|---|
| 1.1 | 1.1 | protocolo 1.1; sem `render.*`; view render indisponível |
| 1.1 | 1.2 | negocia 1.1; `render` é ignorado; view indisponível |
| 1.2 | 1.1 | negocia 1.1; view indisponível (não tenta emular) |
| 1.2 | 1.2 | protocolo 1.2; contrato escolhido pela maior interseção de major |
| 1.2 | 2.x | sem interseção de major: `unsupported_version` fatal |

- A escolha é sempre a maior versão comum do **mesmo major**.
- Blocos aditivos não mudam a negociação: um `hello` 1.2 **sem** `texture`/`web`/`shm` é válido e resulta no
  comportamento 1.2 anterior (textura ≤ `limits.maxTextureDim`, prévia só `ws`/`none`); um `hello` com os blocos não
  promove a versão nem exige capability nova.
- `render.contract` tem negociação separada; um plugin 1.2 com contrato 2.0 e host 1.2 é
  `unsupported_contract` (fatal para a view, não para o app).
- O host deve mostrar “Renderizador incompatível” antes de enviar cena; não há downgrade silencioso.

---

## 3. Mensagens

> **Uma única forma de request/done.** As três mensagens de job (`render.still.request`, `render.panorama.request`,
> `render.video.request`) compartilham o mesmo envelope numerado (`t`, `seq`, `id`, `jobId`), os mesmos pins
> (`sceneRevision`, `camera`/`cameraRev`, `settings`/`settingsRev`, `settingsHash`), o mesmo `output`/`deadlineMs` e
> o mesmo terminal (`render.job.done` ou `render.job.error`); muda só o bloco específico do job (`output` no still,
> `panorama` no panorama, `path` no vídeo). Não existe request/done alternativo nem variante “web”. O 1.2 não ganha
> mensagem nova com esta decisão.

### 3.1 `scene.snapshot` (host → plugin)

**Capacidade:** `scene.read` · **Numerada:** sim · **Com blobs:** sim

```json
{
  "t": "scene.snapshot",
  "seq": 7,
  "snapshot": { "…": "CONTRATO-CENA §3.1" },
  "blobs": [
    { "id": 1, "kind": "mesh", "byteLength": 48000000, "chunks": 3, "hash": "blake3:…" }
  ]
}
```

- `blobs` é opcional; se ausente, a cena é toda inline.
- O snapshot é aplicado **atomicamente** depois de todos os blobs verificados; não há cena meio aplicada.
- `revision` do snapshot é a base dos próximos deltas.
- Se a cena exceder os limites do backend, `error{scene_too_large}` (fatal para a sessão de render; a UI mostra o
  motivo e não tenta de novo sem mudar a cena).
- Em reconexão com `hello.resume`, o host pode mandar só o delta se `lastRevision` casar; senão, snapshot.

### 3.2 `scene.delta` (host → plugin)

**Capacidade:** `scene.read` + `events.subscribe` · **Numerada:** sim · **Com blobs:** sim

```json
{
  "t": "scene.delta",
  "seq": 8,
  "delta": {
    "baseRevision": 42,
    "revision": 43,
    "ops": [
      {
        "op": "entity.update",
        "entity": {
          "id": "e_parede",
          "kind": "wall",
          "transform": [1,0,0,0, 0,1,0,0, 0,0,1,0, 2,0,0,1],
          "mesh": { "hash": "blake3:4a1b…", "shared": true },
          "materialIds": ["m_concreto"],
          "visible": true
        }
      },
      {
        "op": "material.update",
        "material": { "id": "m_concreto", "name": "Concreto", "color": "#c8c4ba", "gloss": 0.4, "opacity": 1.0 }
      }
    ]
  }
}
```

> **F0.46:** o exemplo é **JSON válido** (parseia como está). O conteúdo é o de `CONTRATO-CENA §9.2` — op `entity.update`
> + `material.update` reais, sem inventar ops novas. `blobs` é **opcional** e fica de fora deste exemplo (forma de blob:
> `§3.1`; ack de delta com blob: §1.5 abaixo). A forma completa das ops segue em `CONTRATO-CENA §4.1`.

- Regras de revisão, ops e cache: CONTRATO-CENA §4.
- Delta vazio é proibido; o host coalesce ~300 ms.
- Delta com blobs segue o mesmo ack de §1.5 (120 s).
- Durante um job, o delta é acked e **bufferizado**; aplica depois do estado terminal (CONTRATO-CENA §4.6/§4.7;
  F0.2 §5.4).
- Fora de ordem/`baseRevision` errada: o backend manda `scene.resync` e ignora o delta.

### 3.3 `scene.resync` (plugin → host)

**Capacidade:** `scene.read` · **Numerada:** sim

```json
{ "t": "scene.resync", "seq": 9, "id": "rs_1", "reason": "base_revision_mismatch" }
```

- `reason`: `base_revision_mismatch`, `blob_hash`, `blob_timeout`, `cache_lost`, `limit`, `resume_mismatch`.
- O host responde com `scene.snapshot` na revisão atual. Não há “remendo” de delta.
- `id` permite cancelar um resync pendente com `cancel` se outro snapshot chegar antes.

### 3.4 `camera.update` (host → plugin; e plugin → host em `plugin-drives`)

**Capacidade:** `camera.read` + `events.subscribe` · **Numerada:** sim

```json
{
  "t": "camera.update",
  "seq": 10,
  "camera": { "…": "CONTRATO-CENA §3.7" },
  "cameraRev": 11,
  "origin": "hestia"
}
```

- Frequência máxima: **30 Hz**. O host descarta poses antigas e envia a última (latest-wins).
- O backend ignora `cameraRev` ≤ último aplicado.
- Sem eco: o backend não devolve a câmera que acabou de aplicar; o host não reenvia com `origin:"hestia"`.
- No render view, o modo é `follow-hestia`: a câmera é do host. `camera.set` (plugin→host) não é usado; se vier,
  é `permission_denied`/`bad_request` conforme o modo.
- A câmera do job é explícita em `render.still.request`, `render.panorama.request` e no caminho de vídeo; ela não
  é lida do estado vivo no meio do job.

### 3.5 `render.settings.set` (host → plugin)

**Capacidade:** `render.control` · **Numerada:** sim

```json
{
  "t": "render.settings.set",
  "seq": 11,
  "settingsRev": 7,
  "settings": {
    "version": 1,
    "atmosphere": { "…": "RenderSettings.atmosphere completo — SCHEMAS §1.1 (V2 + Complemento)" },
    "quality": {
      "preview": "balanced",
      "atmosphere": "high",
      "textures": "auto",
      "capture": "capture",
      "denoise": false,
      "temporalAA": true,
      "maxFps": 60
    },
    "shadows": { "enabled": true, "quality": "high", "sharpness": 0.5, "cloudShadow": true },
    "ground": { "mode": "project", "color": "#9d9c96", "roughness": 0.95 }
  }
}
```

- `settings` é **completo** na v1 (replace), não patch. É pequeno (< 16 KiB) e evita ambiguidade de merge. A forma
  canônica é `SCHEMAS.md §1`; o exemplo acima é abreviado.
- `settingsRev` cresce; `≤` último é ignorado; salto é aceito (o objeto é completo).
- `atmosphere` é o `AtmosphereSettings` de **`SCHEMAS.md §1.1`**, cujo modelo físico é
  `SPEC-ATMOSFERA-V2` + `SPEC-ATMOSFERA-V2-COMPLEMENTO` (normativas; a v1 é histórica — C01). Inclui exposição/grade.
  Não duplique campos aqui.
- `quality.preview` é sessão; `quality.atmosphere`/`shadows`/`textures`/`capture` são projeto (FLUXO §5.1/§5.2). Não
  há bloco `preview{scale,maxWidth,maxHeight}` no settings: a escala/limite da prévia é estado de sessão e não viaja
  no fio (o `quality.preview` é só o enum de preset, escopo sessão — `SCHEMAS §1.2`).
- `quality.capture` é o preset de captura: `draft|medium|high|ultra|capture` (SCHEMAS §3; `SPEC-QUALIDADE-PRESETS` §7,
  F0.16). O job de
  still/panorama/vídeo usa **`capture`** por padrão; `ultra` é o teto de comparação e **não** é alias de `capture`
  (C05). Resolução, amostras, formatos, alpha e camadas são do **job** (`output`), não do settings — o settings
  guarda qualidade, atmosfera, exposição e grade. `quality.denoise` fica reservado (F6); na v1 é `false`.
- `ground.mode` (`project`/`plane`/`none`) é setting; a geometria do terreno é cena (CONTRATO-CENA §3.8).
- Campo desconhecido é ignorado; valor fora da faixa é `render.job.error{invalid_settings}` (não clamp).
- Debounce do host: 80 ms; máximo 20/s. O backend aplica o último; mudanças pesadas (HDRI, modo do céu)
  reaquecem passes sem bloquear a navegação.
- `render.settings.set` é o nome canônico (F0.2 §5.2). O rascunho F0.5 usava `settings.update`; ele **não** é usado
  na 1.2 (divergência registrada em §9.4).

### 3.6 `render.still.request` (host → plugin)

**Capacidade:** `render.still` · **Numerada:** sim

```json
{
  "t": "render.still.request",
  "seq": 12,
  "id": "job_01J9Z4K3",
  "jobId": "job_01J9Z4K3",
  "sceneRevision": 42,
  "cameraRev": 11,
  "camera": { "…": "CONTRATO-CENA §3.7" },
  "settingsRev": 7,
  "settings": { "…": "§3.5" },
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

| Campo | Regra |
|---|---|
| `jobId` | ULID/UUID, ≤ 64; igual ao `id` do envelope quando ambos existem |
| `sceneRevision` | precisa ser **exatamente** a revisão aplicada; senão `stale_scene` |
| `cameraRev` | opcional; se presente, confere a pose pinada; divergência = `stale_camera` |
| `camera` | autoritativa para o job; não altera a câmera da sessão |
| `settingsRev` | opcional; se presente, confere o settings pinado; divergência = `stale_settings` |
| `settings` | autoritativo para o job; não altera `Project.render` |
| `settingsHash` | opcional; se presente e não casar com o hash canônico, `bad_request` |
| `output.dir` | absoluto, sob uma raiz de `welcome.render.outputRoots` (desktop); proibido no web |
| `output.basename` | `[A-Za-z0-9._-]{1,120}`, sem separador, sem `..`, sem extensão |
| `output.width/height` | 320…8192, ≤ 64 MP; aviso > 32 MP na UI. **Web v1:** ≤4096 px/lado e 32 MP (`hello.render.web.maxStillDim/maxStillMp`); acima disso = `unsupported` com detalhe — nunca clamp silencioso |
| `output.formats` | `png`, `exr` na v1; pelo menos um; `jpeg` é v2 |
| `output.samples` | `0` = auto, ou 32/64/128/256 |
| `output.alpha` | bool; PNG com alpha, EXR com A |
| `output.layers` | `alpha`, `depth`, `objectId`, `materialId`; **contrato aceito, implementação v2** — na v1 o backend recusa lista não vazia com `unsupported_feature` (C16) |
| `output.layerFormat` | `exr` (padrão) ou `png` (forçado); só com `layers` não vazio; F0.2 `r_screenshotLayeredForcePngLayerOutput` |
| `output.objectIdMap` | bool; grava JSON `objectId → cor`; só com `layers` contendo `objectId`; v1 recusa |
| `deterministic` | default `true`; `frameIndex=0`, sem TAA, seed fixa |
| `seed` | default 42; determinístico por job; não use `jobId` como seed |
| `deadlineMs` | default 300000; máximo 900000 |

> **Exposição (C10).** Com `deterministic:true`, o backend exige `settings.atmosphere.exposure.auto=false` **ou**
> congela o EV convergido antes do frame 0; o EV efetivo vai em `done.exposureEv`. Sem isso, o job é recusado com
> `invalid_settings` (ver SCHEMAS §4).

- O backend valida tudo **antes** de aceitar; `sceneRevision`/settings/câmera inválidos = `render.job.error`, sem
  começar a renderizar.
- Se houver um job ativo: `render.job.error{code:"busy", retryable:true}`; não enfileira na v1.
- `jobId` é a correlação estável do job. Em respostas (`accepted`, `done`, `error`), `re` ecoa o `id` do
  `render.still.request` (que é o próprio `jobId`); `id` da resposta pode repetir o `jobId` para facilitar o log.
- `output` (singular) é o **spec do job**; `outputs[]` no `done` é o **resultado**. A forma canônica está em
  `SCHEMAS.md §2.3`; a F0.2 §5.2 descreve o **comportamento** (C03).
- No **web**, `output.dir` é omitido; o backend grava em `Renderizacoes/` no OPFS e devolve `handle` no `done`
  (PROTOCOLO §4.3). No desktop, `output.dir` é obrigatório.
- O request é idempotente por `jobId`: repetir o mesmo `jobId` enquanto ativo é `busy`; depois de terminal, é
  `bad_request` (não reexecuta).
- `accepted` é opcional no 1.2; a UI pode entrar em `rendering-still` no aceite **ou** no primeiro `progress`. O
  FLUXO descreve o caminho com `accepted`, que continua válido quando o backend o envia.
- O job é **autocontido**: não lê o estado vivo da sessão. A câmera e os settings do request mandam.
- **Captura re-renderiza.** O still aloca o alvo no tamanho pedido, refaz a cena nessa resolução e qualidade
  (`Capture`), e só então lê/codifica. Não é screenshot do canvas, não é upscale de preview e não depende do
  tamanho da janela (F0.2 §2.3, R1).
- O still **não altera a cena**: só lê o snapshot na `sceneRevision` pinada; deltas que cheguem durante o job ficam
  bufferizados (CONTRATO-CENA §4.6/§4.7).

### 3.7 `render.panorama.request` (host → plugin)

**Capacidade:** `render.panorama` · **Numerada:** sim · **Implementação:** F5 (desktop); v2 (web)

```json
{
  "t": "render.panorama.request",
  "seq": 13,
  "id": "job_pano_01J9Z4K3",
  "jobId": "job_pano_01J9Z4K3",
  "sceneRevision": 42,
  "cameraRev": 11,
  "camera": { "…": "CONTRATO-CENA §3.7" },
  "settingsRev": 7,
  "settings": { "…": "§3.5" },
  "settingsHash": "blake3:…",
  "panorama": {
    "width": 4096,
    "height": 2048,
    "stereo": false,
    "yawOffsetDeg": 0,
    "format": "png",
    "pixelCopyRatio": 0.25
  },
  "output": {
    "dir": "/home/u/proj/Renderizacoes",
    "basename": "casa_pano_20261120-143000_4096x2048",
    "format": "png",
    "alpha": true,
    "layers": []
  },
  "deterministic": true,
  "seed": 42,
  "deadlineMs": 300000
}
```

| Campo | Regra |
|---|---|
| `sceneRevision` | exatamente a revisão aplicada; senão `stale_scene` |
| `camera`/`cameraRev` | pose central do panorama; pinada e não altera a sessão |
| `settings`/`settingsRev` | qualidade/atmosfera/exposição pinadas; `quality.capture = capture` |
| `panorama.width` | 2048 ou 4096 recomendado (F0.2 `pa_resolution`); 512…8192 |
| `panorama.height` | `width / 2` (equiretangular 2:1); o host pode omitir e o backend calcula |
| `panorama.stereo` | 6 faces (false) ou 12 faces (true); F0.2 `pa_stereo` |
| `panorama.yawOffsetDeg` | −180…180; F0.2 `pa_yawOffsetDegrees` |
| `panorama.format` | `png` ou `exr`; F0.2 deixa o formato final em aberto (divergência §9.4) |
| `panorama.pixelCopyRatio` | opcional 0,05…1; fração de altura por passe (F0.2 `pa_pixelCopyRatio`) |
| `output.dir`/`basename` | mesmas regras do still; sem sobrescrever |
| `output.format` | `png` ou `exr`; igual a `panorama.format` |
| `output.layers` | `alpha` na v1; `depth`/`objectId`/`materialId` têm alvos no panorama (F0.2 §3), contrato pronto e UI v1 desabilita |
| `deterministic`/`seed` | mesmo `seed` + mesmos pins ⇒ mesmo arquivo (mesmo backend/GPU) |

- O backend renderiza 6 faces de cubemap (12 em estéreo), normaliza e **costura** para equiretangular em faixas
  horizontais; `pixelCopyRatio` limita a faixa por passe para caber em VRAM/tempo (F0.2 §3).
- **Sem pixels no protocolo.** O resultado é arquivo + `outputs[]`; a prévia não é o panorama.
- Progresso usa `unit: "faces"` ou `unit: "strips"`; `fraction` cobre faces + costura + encode.
- Panorama usa a mesma qualidade de captura do still; não é upscale de preview (F0.2 §3, R1).
- Um job por instância; cancelar remove o `.part` do panorama.
- **[F5]** a implementação entra depois do still/galeria; o contrato 1.2 já é final. **Este documento é normativo
  para a forma do panorama**; `FLUXO.md §8.1` é pseudocódigo de produto (C15).

### 3.8 `render.video.request` (host → plugin)

**Capacidade:** `render.video` · **Numerada:** sim · **Implementação:** F5 (desktop); v2 (web)

```json
{
  "t": "render.video.request",
  "seq": 14,
  "id": "job_video_01J9Z4K3",
  "jobId": "job_video_01J9Z4K3",
  "sceneRevision": 42,
  "settingsRev": 7,
  "settings": { "…": "§3.5" },
  "settingsHash": "blake3:…",
  "path": {
    "fps": 30,
    "durationSeconds": 5.0,
    "bitrate": "web",
    "format": "mp4",
    "codec": "auto",
    "keyframes": [
      {
        "timestampSeconds": 0.0,
        "position": { "x": 12, "y": -8, "z": 1.6 },
        "lookAt": { "x": 0, "y": 5, "z": 1.6 },
        "fovY": 1.0471976,
        "hour": 15.0,
        "easing": "smooth",
        "smoothStartStop": true
      },
      {
        "timestampSeconds": 5.0,
        "position": { "x": 18, "y": -12, "z": 2.2 },
        "lookAt": { "x": 0, "y": 5, "z": 1.6 },
        "fovY": 1.0471976,
        "hour": 15.0,
        "easing": "smooth",
        "smoothStartStop": true
      }
    ]
  },
  "output": {
    "dir": "/home/u/proj/Renderizacoes",
    "basename": "casa_video_20261120-143000_1920x1080",
    "width": 1920,
    "height": 1080,
    "format": "mp4",
    "alpha": false
  },
  "deterministic": true,
  "seed": 42,
  "deadlineMs": 900000
}
```

| Campo | Regra |
|---|---|
| `sceneRevision` | exatamente a revisão aplicada; senão `stale_scene` |
| `path.keyframes` | é a **câmera pinada** do job (não há `camera` separado); a sessão não é movida |
| `settings`/`settingsRev` | qualidade, atmosfera, exposição e grade pinadas; exposição automática desligada ou fixa por job |
| `path.fps` | 1…120; o Enscape usa `rec_fps`; total de frames = `round(durationSeconds × fps)` |
| `path.durationSeconds` | > 0; coerente com o último keyframe |
| `path.bitrate` | `email`, `web`, `bluray`, `maximum`, `lossless` (F0.2 `rec_bitrateMode`) |
| `path.format` | `mp4` ou `mov` (F0.2 cita os dois) |
| `path.codec` | `auto`, `h264`, `hevc`; `auto` deixa o backend escolher (F0.2 seleção em runtime) |
| `path.keyframes` | ≥ 2; `timestampSeconds` crescente; `position`/`lookAt`/`fovY`; `easing` (`linear`/`smooth`); `hour` opcional; `focalPoint` opcional (DOF é v2) |
| `path.shakyCam` | **[v2]**; o Enscape tem `shakyCam`, o Hestia não na v1 |
| `output.dir`/`basename` | mesmas regras do still; vídeo em `.part` até finalizar |
| `output.width/height` | 320…8192, ≤ 64 MP; sem herdar da janela |
| `output.format` | `mp4` ou `mov`; igual a `path.format` (ou o backend valida) |
| `output.alpha` | false na v1; alpha em vídeo é v2 |
| `deterministic`/`seed` | mesmo caminho + `fps` + pins ⇒ mesmo vídeo (mesmo backend/GPU/codec) |

- O backend avalia a spline em `t = frame / fps`, posiciona a câmera, renderiza **cada frame** na resolução pedida,
  lê por PBO e codifica **incrementalmente** (FFmpeg no desktop; ver arquitetura). Não materializa todos os frames
  em disco (F0.2 §4).
- **Sem pixels no protocolo.** O resultado é um arquivo de vídeo + `outputs[]`; progresso por frame.
- `path` é o **VideoPath** do Hestia (não o XML do Enscape); `keyframes` é a forma pública.
- Áudio/mux de fontes de som é **[v2]** (F0.2 cita áudio no Enscape, mas o modelo do Hestia ainda não tem fontes).
- Cancelar para o encoder, fecha o `.part` e remove o parcial; `done` só depois de `fsync`/rename.
- **[F5]** a implementação entra depois do still/galeria; o contrato 1.2 já é final. **Este documento é normativo
  para a forma do vídeo**; `FLUXO.md §8.2` é pseudocódigo de produto (C15).

### 3.9 `render.job.accepted` (plugin → host) — opcional

**Numerada:** sim

```json
{
  "t": "render.job.accepted",
  "seq": 13,
  "id": "job_01J9Z4K3",
  "jobId": "job_01J9Z4K3",
  "kind": "still",
  "sceneRevision": 42,
  "estimatedMs": 18000
}
```

- Se o backend não mandar, o primeiro `render.job.progress` implica aceite. A UI não deve exigir `accepted`.
- `estimatedMs` é dica; não é promessa. Sem histórico, pode ser omitido.
- `accepted` só depois da validação; erro de validação vem como `render.job.error` sem `accepted`.

### 3.10 `render.job.progress` (plugin → host)

**Transiente:** sem `seq`/`ack` · **Máximo:** 10 Hz

```json
{
  "t": "render.job.progress",
  "jobId": "job_01J9Z4K3",
  "phase": "rendering",
  "unit": "samples",
  "done": 12,
  "total": 64,
  "fraction": 0.42,
  "etaMs": 9000,
  "samplesDone": 12
}
```

| Campo | Regra |
|---|---|
| `phase` | `queued`, `preparing`, `building_bvh`, `rendering`, `denoising`, `encoding`, `writing`, `done` |
| `unit` | `samples` (still), `tiles`, `faces`/`strips` (panorama), `frames` (vídeo), `files` (encode/escrita) |
| `done`/`total` | opcionais; na unidade da fase |
| `fraction` | 0…1; se presente, a UI usa; senão, pesos por fase |
| `etaMs` | opcional; se ausente, a UI estima por `done/total` |
| `samplesDone` | opcional; still |
| `stage` | opcional e aditivo (W75); still em `preparing`: `pipelines`, `clouds` ou `gi`. Ausente nas amostras e em backend antigo (o front mostra a fase genérica) |
| `frame`/`totalFrames` | opcional; vídeo (F0.2 §4); espelha `done`/`total` com `unit:"frames"` |
| `face`/`strip` | opcional; panorama (F0.2 §3) |

- Monotônico: `fraction` nunca diminui; fase nunca regride. Fase pulada é permitida (`building_bvh`/`denoising` na
  v1; `denoising` na F5).
- `queued` é a admissão do job; na v1 (sem fila) dura só até a validação e o `preparing`. A F0.2 usa `queued` como
  primeiro estado do job.
- Progresso é **global** (uma barra); não muda o layout.
- Se o consumidor atrasar, o backend coalesce (não enfileira 10 por segundo).
- Depois de `done`/`error`, nenhum progresso é enviado.
- Vídeo reporta por frame (F0.2: `video.progress {frame,totalFrames,fraction}`); panorama por face/faixa; still por
  amostra/tile.

### 3.11 `render.job.done` (plugin → host)

**Numerada:** sim

```json
{
  "t": "render.job.done",
  "seq": 14,
  "id": "job_01J9Z4K3",
  "jobId": "job_01J9Z4K3",
  "kind": "still",
  "sceneRevision": 42,
  "settingsHash": "blake3:…",
  "seed": 42,
  "cameraRev": 11,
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
    },
    {
      "kind": "exr",
      "format": "exr",
      "path": "/home/u/proj/Renderizacoes/casa_20261120-143000_3840x2160.exr",
      "width": 3840,
      "height": 2160,
      "bytes": 21883942,
      "hash": "blake3:…",
      "colorSpace": "linear"
    }
  ],
  "stats": {
    "ms": 17342,
    "wallMs": 17342,
    "gpuMs": 15120,
    "samples": 64,
    "triangles": 1000000,
    "drawCalls": 812,
    "peakVramMb": 980,
    "backend": "vulkan"
  }
}
```

- `done` só depois de **fechar e sincronizar** cada arquivo (`fsync`) e renomear o `.part`; nunca anuncia caminho
  inválido. Vídeo também fecha o container e remove o `.part`.
- `outputs[]` tem um item por arquivo/camada; `hash` é BLAKE3 do arquivo final; `bytes` é o tamanho real.
- `kind`: `color`, `exr`, `alpha`, `depth`, `objectId`, `materialId`, `panorama`, `video`, `objectIdMap`
  (JSON) e `thumbnail` (opcional). Still, panorama e vídeo compartilham o mesmo `done`.
- **Still:** PNG 8-bit sRGB com ICC `sRGB2014` quando disponível (F0.2 §2.4) + EXR half/float linear; camadas em
  EXR por padrão ou PNG forçado (`layerFormat`).
- **Panorama:** um `kind:"panorama"` equiretangular 2:1 (PNG/EXR), `width/height`, `stereo`; F0.2 §3.
- **Vídeo:** um `kind:"video"` com `format` (`mp4`/`mov`), `fps`, `durationMs`, `frames`, `codec`; F0.2 §4.
- `settingsHash` e `seed` provam o que foi usado; `sceneRevision` prova a cena.
- `stats` é diagnóstico; não é contrato de imagem. `ms` é o tempo total (compatível com F0.2 §5.2); `backend` é
  `vulkan|metal|dx12|webgpu`; vídeo acrescenta `frames`/`encodeMs`.
- **Web:** `path` é substituído por `handle` (`opfs:/…` ou handle de File System Access) + `mime`; ver §4.3.
- Se um formato falhar, o job inteiro falha (`io`); não se anuncia um subconjunto parcial como sucesso.

### 3.12 `render.cancel` (host → plugin)

**Capacidade:** `render.control` · **Numerada:** sim

```json
{ "t": "render.cancel", "seq": 15, "id": "cancel_1", "jobId": "job_01J9Z4K3" }
```

- Idempotente: repetir não é erro.
- Job ativo (still/panorama/vídeo) → para de submeter trabalho em ≤ 100 ms, remove `.part`/frames temporários,
  responde `render.job.error{code:"cancelled"}` (terminal) em ≤ 500 ms.
- Vídeo: o encoder é finalizado/abortado e o container `.part` é removido; nenhum frame fica em disco.
- Panorama: faces/faixas parciais são descartadas; o `.part` é removido.
- Job já terminal → só `ack`; não emite `error` (a corrida `done` × `cancel` é ganha por quem chegou primeiro).
- `jobId` desconhecido → `render.job.error{code:"unknown_job"}` (não fatal).
- Cancelar não apaga capturas já concluídas da galeria.
- **`Esc` não cancela** na UI (FLUXO §6.5); o cancelamento é explícito.

### 3.13 `render.job.error` (plugin → host)

**Numerada:** sim · **Sempre não fatal**

```json
{
  "t": "render.job.error",
  "seq": 16,
  "id": "job_01J9Z4K3",
  "jobId": "job_01J9Z4K3",
  "phase": "rendering",
  "code": "out_of_memory",
  "message": "VRAM insuficiente para 3840×2160 com 64 amostras.",
  "retryable": true,
  "detail": { "requiredMb": 2048, "availableMb": 980 }
}
```

| Código | Quando | `retryable` |
|---|---|---|
| `io` | disco cheio, permissão, rename/fsync | sim (após corrigir) |
| `out_of_memory` | VRAM/RAM insuficiente | sim (resolução/qualidade menor) |
| `invalid_settings` | campo/faixa inválida | não |
| `invalid_scene` | cena inválida (CONTRATO-CENA §7.2) | não |
| `stale_scene` | `sceneRevision` ≠ aplicada | sim (após resync) |
| `stale_camera` | `cameraRev` ≠ pose pinada | sim (reenviar) |
| `stale_settings` | `settingsRev` ≠ settings pinados | sim (reenviar) |
| `asset_missing` | textura/HDRI ausente | sim (religar) |
| `asset_too_large` | textura acima do limite **no desktop** (`min(8.192, maxTextureDimension2D)`; no web valem downscale anunciado + `stats`, CONTRATO-CENA §7.1.1) | não (reduzir) |
| `busy` | já há job ativo | sim |
| `unsupported` | feature/formato não suportado | não |
| `unsupported_feature` | campo de feature não anunciada | não |
| `encoder_unavailable` | build sem FFmpeg/codec de vídeo (F0.2 §4) | não (instalar build) |
| `codec_unavailable` | codec pedido indisponível | sim (`auto`/outro codec) |
| `frame_resolution_mismatch` | frame de vídeo fora da resolução pedida (F0.2 §2.3/§4) | não |
| `panorama_failed` | costura/face falhou | sim |
| `audio_unsupported` | áudio pedido sem fonte/suporte | não (v2) |
| `gpu_lost` | device perdido e não recuperado | sim (uma vez) |
| `timeout` | deadline/fase estourou | sim |
| `cancelled` | cancelamento confirmado | sim (novo pedido) |
| `unknown_job` | cancel/done de job inexistente | não |
| `bad_output` | caminho/nome inválido, overwrite | não (corrigir) |
| `internal` | bug/erro inesperado | sim (com diagnóstico) |

- `render.job.error` é **job-scoped**. Falha de sessão (protocolo, handshake, sidecar morto) usa `error` genérico com
  `fatal:true` do 1.1; o host sintetiza `backend_lost` quando o processo morre sem mensagem.
- `message` é curta, em inglês no fio (a UI traduz); `detail` é tipado e **nunca** contém pixels nem conteúdo de
  cena.
- `phase` é a fase em que falhou; a UI usa para explicar (“falhou ao gravar”).
- Depois de `render.job.error`, nenhum progresso/done do mesmo job.

### 3.14 Mensagens do 1.1 reaproveitadas

| Mensagem | Uso no render |
|---|---|
| `ack` | confirmação de todas as numeradas, inclusive cena com blobs |
| `ping`/`pong` | heartbeat de 5 s; não confundir com progresso |
| `bye` | encerramento limpo; job ativo é cancelado antes |
| `error` | erro de protocolo/sessão; fatal fecha a conexão |
| `overrides.set`/`overrides.clear`/`overrides.state` | overrides de material (read-only no projeto) |
| `camera.mode.set`/`camera.mode` | `follow-hestia` no render; `plugin-drives` não é usado |
| `event.connection` | conexão/desconexão para o host |
| `cancel` (1.1) | cancela `scene.resync`; `render.cancel` é separado e tem `jobId` |

---

## 4. Contrato de arquivo de saída

### 4.1 Princípio

**Pixels nunca entram no protocolo de cena/job.** O job grava arquivo(s) e devolve caminho/handle + metadados. A
única exceção é a prévia, que é um canal separado e descartável (ARQUITETURA §3.8/§6.5).

### 4.2 Desktop

| Item | Regra |
|---|---|
| `path` | absoluto, sob `welcome.render.outputRoots`, canonicalizado, sem symlink que escape |
| `dir` | criado se faltar (somente dentro da raiz); erro `io` se não puder |
| `basename` | sanitizado; sem separador, sem `..`, sem extensão; colisão ganha `-2`, `-3` (nunca sobrescreve) |
| Escrita | `<final>.part` → `fsync` → `rename` atômico no mesmo diretório |
| Vídeo | container `.part` fechado pelo FFmpeg, `fsync` e `rename`; nenhum frame intermediário fica no disco |
| Camadas | `<basename>_<layer>.<exr\|png>`; `objectIdMap` em `<basename>_objectId.json`; entram em `outputs[]` |
| Falha | remove `.part` e arquivos de camada; não anuncia caminho; job falha inteiro |
| Permissão | herda do usuário; nada de `chmod` amplo |
| Metadados | sem timestamp de relógio; PNG com ICC `sRGB2014` quando disponível; EXR sem `DateTime`; vídeo sem `creation_time` (determinismo) |

### 4.3 Web

| Item | Regra |
|---|---|
| `handle` | OPFS (`opfs:/Renderizacoes/...`) ou handle de File System Access; nunca caminho absoluto |
| `path` | ausente |
| Download | o host transforma `handle` em download/“Salvar como…” |
| Memória | encode em streaming; não materializar 4K EXR inteiro se o heap estiver apertado |
| Vídeo | **v2** via WebCodecs/MediaRecorder; se indisponível, `encoder_unavailable` |
| Limites | 4K/32 MP na v1; acima = `unsupported` |

- **[a confirmar]** o formato exato do `handle` e o suporte a File System Access em todos os navegadores. O
  contrato não promete caminho no web.

### 4.4 Formatos e camadas

| Formato | v1 | Conteúdo |
|---|---|---|
| PNG (still) | sim | 8 bits, sRGB, ICC `sRGB2014` quando disponível (F0.2 §2.4), alpha opcional, sem tempo |
| EXR (still) | sim | half/float linear, alpha opcional; sem clamp; sem `DateTime`; HDR bruto quando pedido |
| Camadas alpha/depth/objectId/materialId | contrato 1.2 / implementação v2 | EXR por padrão; PNG se `layerFormat:"png"`; **v1 recusa `layers` não vazio com `unsupported_feature`** (C16) |
| JSON `objectId → cor` | contrato 1.2 / implementação v2 | `output.objectIdMap`; v1 recusa |
| Panorama | contrato 1.2 / F5 | equiretangular 2:1, PNG ou EXR, `width` 2048/4096, estéreo opcional (F0.2 §3) |
| Vídeo | contrato 1.2 / F5 | MP4/MOV, H.264/HEVC, `bitrate` Email…Lossless; encode incremental (F0.2 §4) |
| JPEG | v2 | still |
| EXR 32-bit | v2 | — |
| Miniatura | opcional | PNG ~320 px, `kind:"thumbnail"`; se ausente, o host gera da imagem |

- Pelo menos um formato de still; desmarcar o último é impedido na UI.
- A resolução do arquivo **não** herda o canvas; é a do request. Still/panorama/vídeo **re-renderizam** na
  resolução/qualidade pedidas; não são upscale de preview nem screenshot (F0.2 §2.3, R1).
- O still não marca o projeto como alterado.
- Nome padrão e pasta são do host; o backend não inventa caminho.
- Vídeo não materializa todos os frames em disco: PBO → encoder → `.mp4.part` (F0.2 §4).
- Áudio no vídeo é **[v2]**; `audio_unsupported` se pedido sem suporte.

### 4.5 Determinismo

- **Still:** mesmo `sceneRevision` + câmera + `settingsHash` + `seed` + `deterministic:true` ⇒ **mesmo arquivo**
  (EXR byte a byte; PNG com pixels idênticos, metadados de tempo removidos), no mesmo backend/GPU/driver.
- **Still:** `frameIndex = 0`; TAA desligado; sem upscaler; sem dithering variável; ordem de primitivas estável.
- **Still — exposição (C10):** `autoExposure=false` **ou** EV convergido/congelado antes do frame 0 e registrado no
  `done.exposureEv`; a UI mostra “exposição fixada para captura”. Não há “exposição da prévia” valendo para o still
  sem registro.
- **Still — tempo/vento:** `timeOfDay`, `windStrength`, `windDirection` e offsets de nuvem são os do settings
  pinado; nada de auto-scroll durante o job.
- **Still — prova:** `seed`, `frameIndex`, `exposureEv` e `settingsHash` vão no `done` (SCHEMAS §2.2).
- **Panorama:** mesmos pins + `width`/`stereo`/`yawOffset` ⇒ mesmo conjunto de faces e mesma costura; sem
  dependência de preview.
- **Vídeo:** mesmo `path` (spline/fps/duração) + pins + `seed` ⇒ mesmo frame em cada `t`; exposição automática
  desligada ou fixada por job (F0.2 R5); acumulação temporal explícita; encode a partir de frames determinísticos.
  O container pode variar entre versões de codec (hash de vídeo é estável só no mesmo build/backend).
- `seed` default 42; o backend ecoa no `done`. Não derive a seed do `jobId` (dois pedidos iguais devem dar o mesmo
  resultado).
- Cross-GPU/cross-browser não é byte-a-byte; o benchmark compara **imagem** (SSIM/ΔE), não hash entre máquinas.
- Três execuções iguais = um hash por arquivo (portão do BENCHMARK §3.2).

---

## 5. Máquina de estados do job

### 5.1 Estados

```
                         ┌─────────┐
                         │  idle   │
                         └────┬────┘
                    request   │  (jobId, pins, output)
                              ▼
                       ┌─────────────┐
                       │   queued    │  admissão; v1 sem fila
                       └──────┬──────┘
                              ▼
                       ┌─────────────┐
                       │  accepted?  │  (opcional; senão progress implica)
                       └──────┬──────┘
                              ▼
                       ┌─────────────┐
                       │  preparing  │
                       └──────┬──────┘
                              ▼
                       ┌─────────────┐
                       │building_bvh │  (pode ser pulado na v1)
                       └──────┬──────┘
                              ▼
                       ┌─────────────┐
                       │  rendering  │
                       └──────┬──────┘
                              ▼
                       ┌─────────────┐
                       │  denoising  │  (pulado na v1)
                       └──────┬──────┘
                              ▼
                       ┌─────────────┐
                       │  encoding   │
                       └──────┬──────┘
                              ▼
                       ┌─────────────┐
                       │   writing   │
                       └──────┬──────┘
                              ▼
                       ┌─────────────┐
                       │    done     │  (terminal)
                       └─────────────┘

  qualquer estado não terminal ──cancel──► cancelled (terminal, via render.job.error)
  qualquer estado não terminal ──falha───► error (terminal, via render.job.error)
```

| Estado | Entra quando | O que acontece | Progresso |
|---|---|---|---|
| `idle` | sem job | nada | — |
| `queued` | request válido, sem job ativo | valida pins/output; na v1 é transitório | 0 % |
| `accepted` | request válido | job reservado; `accepted` opcional | 0 % |
| `preparing` | aceite | valida cena/settings, aloca alvos | 0–8 % |
| `building_bvh` | precisa de BVH | constrói/acelera | 8–20 % |
| `rendering` | alvos prontos | amostras/tiles/faces/frames | 20–86 % |
| `denoising` | se houver | denoise | 86–92 % |
| `encoding` | render pronto | PNG/EXR/vídeo | 92–97 % |
| `writing` | encode pronto | `.part`, fsync, rename | 97–100 % |
| `done` | arquivos válidos | terminal | 100 % |
| `cancelled` | `render.cancel` | limpa parciais | — |
| `error` | falha | limpa parciais | — |

### 5.2 Regras

1. **Um job por instância** na v1 (still, panorama ou vídeo). Segundo request = `busy`; fila é v2. `queued` existe
   no enum, mas na v1 dura só a admissão.
2. `done`/`error`/`cancelled` são terminais; nada de progresso depois.
3. `fraction` monotônica; fase não regride. Fase pulada é normal (`building_bvh`/`denoising` na v1).
4. `cancel` é idempotente; corrida com `done` é ganha pelo primeiro que chegou.
5. `deadlineMs` cobre o job inteiro; estourou = `timeout` e limpeza.
6. Timeouts por fase (proposta): `preparing` 15 s, `building_bvh` 60 s, `encoding` 60 s (vídeo 120 s), `writing`
   30 s; o total manda se for menor.
7. Falha de um arquivo = job inteiro falha; não há sucesso parcial. Panorama/vídeo seguem a mesma regra.
8. O backend não reinicia job automaticamente; a UI decide “tentar de novo”.
9. O job é **autocontido**: câmera/settings/cena pinados; mudanças da sessão não afetam o job. Deltas de cena são
   bufferizados (CONTRATO-CENA §4.6/§4.7).
10. Se a conexão cair, o job é cancelado e os parciais removidos; o host mostra erro de sessão. **[P]**
11. **Still e panorama re-renderizam** na resolução/qualidade pedidas; **vídeo renderiza cada frame** e codifica em
    streaming (F0.2 §2.3, §3, §4). Nenhum dos três lê o framebuffer do preview.
12. O job não altera a cena, a câmera da sessão nem `Project.render`; só lê os pins e grava arquivos.

### 5.3 Progresso: pesos e fallback

**Still**

| Fase | Peso padrão | Faixa |
|---|---:|---|
| `preparing` | 8 % | 0–8 |
| `building_bvh` | 12 % | 8–20 |
| `rendering` | 66 % | 20–86 |
| `denoising` | 6 % | 86–92 |
| `encoding` | 5 % | 92–97 |
| `writing` | 3 % | 97–100 |

**Panorama (F5)**

| Fase | Peso | Faixa |
|---|---:|---|
| `preparing` | 5 % | 0–5 |
| `rendering` (faces) | 60 % | 5–65 |
| `encoding` (costura + imagem) | 25 % | 65–90 |
| `writing` | 10 % | 90–100 |

**Vídeo (F5)**

| Fase | Peso | Faixa |
|---|---:|---|
| `preparing` | 5 % | 0–5 |
| `rendering` (frames) | 70 % | 5–75 |
| `encoding` (mux/encode) | 20 % | 75–95 |
| `writing` | 5 % | 95–100 |

- Se o backend manda `fraction`, a UI usa; senão, interpola pelos pesos e `done/total`.
- ETA: `etaMs` do backend; senão, estimativa linear; senão, “estimando…”.
- Atualização ≤ 10 Hz; a UI não re-renderiza o layout por mensagem.

---

## 6. Backpressure e fluxo

### 6.1 Regras por canal

| Canal | Frequência | Se o consumidor atrasar |
|---|---|---|
| `scene.snapshot`/`delta` com blobs | um em voo | host espera ack; não manda outro |
| `scene.delta` sem blobs | ~300 ms coalescido | host segura; nunca descarta delta |
| `camera.update` | ≤ 30 Hz | descarta poses antigas; manda a última |
| `render.settings.set` | ≤ 20/s, debounce 80 ms | manda a última (replace) |
| `render.job.progress` | ≤ 10 Hz | coalesce; não enfileira |
| prévia | 30/60 Hz | sobrescreve slot; conta `preview_dropped` |
| log | contínuo | descarta amostra; nunca bloqueia frame |

### 6.2 Janela e ack

- Até **8** mensagens numeradas em voo; o remetente espera `ack` antes de continuar se a janela encher.
- `ack_timeout` 5 s (120 s para cena com blobs); `out_of_order`/`ack_timeout` são fatais no 1.1. No 1.2,
  `blob_timeout` é não fatal (reenvia snapshot); os demais continuam fatais.
- Duplicata: reconfirma e ignora. Salto: fatal.
- Heartbeat independente do job; um job longo não silencia o `ping`.

### 6.3 Durante o job

- O host pode continuar mandando `camera.update` e `render.settings.set`; o backend aplica na sessão, **não** no job.
- `scene.snapshot` durante um job é recusado com `bad_request` (o job pina a revisão); o host espera o terminal.
- `scene.delta` é acked e bufferizado; limite de buffer: 8 deltas ou 64 MiB. Estourou → o backend descarta o
  buffer e manda `scene.resync` **depois** do job; a captura não é afetada.
- A UI trava a navegação e o painel durante `rendering-still` (FLUXO §3.3), então na prática o tráfego é mínimo.
  Panorama e vídeo usam a mesma trava (`rendering-still` é o estado de sessão para qualquer job de captura).
- Progresso e heartbeat continuam; o host não deve abrir outro job.

### 6.4 Fila e concorrência

- v1: sem fila; `busy` é a resposta. `queued` é transitório na admissão.
- v2: fila de 1 job com `queued` e `priority`.
- Panorama/vídeo (F5) reutilizam a mesma máquina, com fases próprias; não são concatenados com still.
- Still, panorama e vídeo são **mutuamente exclusivos** por instância (F0.2 §5.2/§5.4).

---

## 7. Erros, retry e diagnóstico

### 7.1 Camadas

| Camada | Mensagem | Fatal? | Exemplo |
|---|---|---|---|
| Transporte | `error` | sim (fecha) | `bad_frame`, `out_of_order`, `auth_failed` |
| Sessão | `error` | sim | `unsupported_contract`, `scene_too_large` |
| Job | `render.job.error` | não | `io`, `out_of_memory`, `busy` |
| Aplicação | `render.job.error`/UI | não | `invalid_settings`, `stale_scene` |

- `error` genérico usa os códigos do 1.1 + `unsupported_contract`, `unsupported_feature`, `bad_blob`,
  `blob_timeout`, `scene_too_large`, `delta_too_large`, `rate_limited`.
- `render.job.error` usa a tabela de §3.13.
- Nenhum caminho faz panic; erro é mensagem + log.

### 7.2 Política de retry

| Situação | Retry automático? | Ação da UI |
|---|---|---|
| `ack_timeout`/`heartbeat_timeout` | reconecta (1.1) | mostra “reconectando” |
| `blob_timeout` | sim, uma vez | reenvia snapshot; se falhar, erro |
| `stale_scene` | sim | resync e reenvia o job |
| `stale_camera`/`stale_settings` | sim | reenvia os pins atualizados |
| `busy` | não automático | “Aguarde a captura atual” |
| `out_of_memory` | não automático | sugere resolução/qualidade menor |
| `io` | não automático | sugere outra pasta |
| `encoder_unavailable` | não | instalar build com FFmpeg |
| `codec_unavailable` | sim | tenta `auto`/outro codec |
| `frame_resolution_mismatch` | não | corrige a resolução do job |
| `gpu_lost` | uma tentativa | recria device; se falhar, erro |
| `timeout` | não automático | sugere reduzir resolução/qualidade |
| `cancelled` | não | volta à prévia |
| `invalid_*`/`unsupported` | não | aponta o campo/feature |

- `retryable` é dica; a UI decide. Nunca repetir um job que falhou por `invalid_scene` sem mudar a cena.
- O relatório de erro inclui `code`, `phase`, `jobId`, `sceneRevision`, `settingsHash`, versão do backend e últimas
  linhas de log — **sem** pixels/cena.

### 7.3 Diagnóstico

- `stats` no `done` e no `ready`: versão, backend, GPU, limites, VRAM, tempo por fase.
- **Diagnóstico de prévia/textura (aditivo, ignorado por quem não conhece — §9.1):** `previewScale` (escala efetiva
  0,5–1,0), `effectivePreset`, `texture_bytes`, `texture_uploads`, `preview_tearing`, `preview_fallback`
  (`"shm_invalid"` inclusive), `textures.downscaled[] = {id, hash, from, to}`. Nenhum desses campos entra em
  `settings` nem muda a forma do `done`; são registro do **efetivo** (a forma canônica de `stats` continua a do
  `SCHEMAS.md §2.2`, que é aberta a chaves de diagnóstico).
- `--bench` grava `case.json` com `renderer:"hestia"`, `gitRev`, `preset`, `seed`, hashes (BENCHMARK §3.3).
- Logs JSONL (§ARQUITETURA 3.6) com `jobId`/`frameId`; nunca conteúdo de cena.

---

## 8. Segurança do protocolo

| Controle | Regra |
|---|---|
| Loopback | só `127.0.0.1` (e `::1` opcional); nunca `0.0.0.0` |
| Origem | `Origin`/`Host` na allowlist do handshake; origem desconhecida = recusa antes do `hello` |
| Token | HMAC-SHA256, nonces, arquivo `0600`, nunca em `argv`/log; bloqueio após 3 falhas |
| Conexões | uma por instância; segunda recusada |
| Tamanho | limites antes do parse (§1.7); `payloadLen`/`chunkIndex` validados antes de alocar |
| JSON | profundidade ≤ 32; sem `eval`; sem `__proto__`/prototype pollution no lado TS |
| Binário | magic/versão/kind/faixa; hash BLAKE3 no fim; sem compressão na v1 |
| Capacidades | cada mensagem confere a concessão; `permission_denied` sem vazar detalhe |
| Caminhos | `output.dir` sob allowlist; canonicalização; sem `..`/symlink; `basename` sanitizado |
| Vídeo | FFmpeg como biblioteca (sem shell); codec/bitrate em allowlist; `path.keyframes` validado; `.part` |
| Panorama | `width`/`height` nos limites; `stereo` booleano; `pixelCopyRatio` 0,05…1; sem URL externa |
| Áudio | desligado na v1; `audio_unsupported` se pedido |
| Imagem | `image_payload_forbidden`; nenhum pixel no protocolo de cena/job |
| Execução | nenhum caminho executa binário; web não inicia processo |
| Rede | o backend não faz requests externos; textura/HDRI vêm de `uri` local |
| Rate limit | câmera 30 Hz, settings 20/s, jobs 1; excesso = `rate_limited` (não fatal) |

- No web, não há token/socket; a segurança é same-origin + CSP + worker isolado. O `postMessage` valida o mesmo
  envelope e os mesmos limites.
- O token não autoriza o **conteúdo** da cena; ele só prova que o host é o par. A validação de cena é separada.

---

## 9. Compatibilidade e evolução

### 9.1 Regras

1. **Aditivo por minor.** Campo novo é opcional; enum novo aparece em campo opcional; mensagem nova exige
   capability/feature.
2. **Desconhecido é ignorado** no objeto, mas **tipo de mensagem desconhecido** é `unknown_type` (não fatal).
3. **Remoção/renomeação** só em major, com negociação e erro claro.
4. **1.1 continua funcionando**: o host 1.2 fala 1.1 com plugin 1.1; sem `render.*`, a view mostra
   “Renderizador incompatível”.
5. **Contrato de cena e protocolo são versionados separadamente** (`render-scene/1.2` × protocolo `1.2`).
6. **Enum extensível**: fase desconhecida é exibida como “Renderizando” (mantém a última conhecida); código de erro
   desconhecido vira `internal` com o texto original; kind de output desconhecido é ignorado com aviso.
7. **Depreciação**: campo marcado obsoleto fica ≥ 1 minor; a UI mostra “atualize o renderizador”.
8. **Fixtures**: toda mensagem nova entra em `tests/render/contract/fixtures/` e é decodificada pelos dois lados
   (Rust/TS) antes do merge.

### 9.2 O que o 1.2 não faz

- Não substitui o protocolo de plugins para exportadores/analisadores; é um perfil do renderizador.
- **Define** `render.panorama.request`/`render.video.request` no contrato 1.2, mas a implementação é F5 no desktop e v2 no web; a view v1 mostra still e desabilita panorama/vídeo.
- Não move a câmera do host; não implementa walk/colisão.
- Não envia textura/pixel no fio; não implementa “captura = screenshot do canvas”.

### 9.3 Matriz de compatibilidade

| Recurso | 1.1 | 1.2 | v2 |
|---|---|---|---|
| Cena JSON inline | sim | sim | sim |
| Cena binária (blob) | não | sim | sim |
| `render.settings.set` | não | sim | sim |
| `render.still.request` | não | sim | sim |
| `render.panorama.request` | não | **sim (F5)** | sim |
| `render.video.request` | não | **sim (F5)** | sim |
| `render.job.error` | não | sim | sim |
| Progresso transiente | não | sim | sim |
| Fila de jobs | não | não (v1: `busy`) | sim |
| Luzes na cena | não | vazio | sim |
| Web worker | não | **sim (decisão A)** | — |
| Prévia desktop por shm | não | **sim (`preview:"shm"`, ring de 3 slots)** | interop de memória de GPU |
| Textura web RGBA8 + mips | não | **sim (v1)** | — |
| KTX2/Basis, BC/ASTC/ETC2, cache OPFS | não | não (v1 recusa `image/ktx2`; sem OPFS) | sim (v2.1/v2.4, com gatilho medido) |
| Orçamento web (`web.budget`) | não | **sim (anúncio aditivo no `hello`)** | — |

### 9.4 Divergências em relação ao rascunho F0.5 anterior

A F0.2 final define o **comportamento** de captura; o `SCHEMAS.md` define a **forma**. O restante da arquitetura foi
preservado.

| Ponto | Rascunho F0.5 anterior | F0.2 final / 1.2 | Resolução |
|---|---|---|---|
| Nome do settings | `settings.update` | `render.settings.set` | adotado `render.settings.set`; o nome antigo não é usado |
| Nome do erro de job | `render.error` | `render.job.error` | adotado `render.job.error`; o nome antigo não é usado |
| Spec de saída | `output` singular | tabela §5.2 `output`; struct §5.3 `outputs` | pedido usa `output`; resultado usa `outputs[]` (registrado) |
| Caminho de saída | F0.2 tabela `output{path,...}` | 1.2 usa `output.dir` + `basename` + `formats`/`layers` | `path` é derivado; a UI trabalha com pasta + padrão (FLUXO §6.6) |
| Formatos do still | F0.2 tabela `format` singular | 1.2 usa `formats[]` (PNG + EXR no mesmo job) | pelo menos um; F0.2 §2.4 já prevê os dois |
| `kind` de saída | F0.2 lista color/alpha/depth/IDs/exr/video | 1.2 acrescenta `panorama` e `objectIdMap` | aditivo; necessário para o job de panorama e o JSON de IDs |
| Settings de captura | F0.2 põe width/height/samples/format/layers em `RenderSettings` | 1.2 separa `quality.capture` (settings) de `output` (job) | job carrega resolução/formato/amostras/camadas; settings guarda qualidade/atmosfera |
| Exposição/alpha | F0.2 em `RenderSettings.exposure_ev`/`transparent_background` | 1.2 exposição em `atmosphere.exposure` (SCHEMAS §1.1); alpha em `output.alpha` | mesma semântica, donos diferentes |
| Fase inicial | `queued` só v2 | `queued` na máquina do job | `queued` é admissão transitória na v1; fila é v2 |
| `accepted` | estado opcional da UI | F0.2 tem `render.job.accepted` como mensagem | 1.2 mantém `accepted` opcional; o primeiro progress também implica aceite |
| Camadas | v2 | contrato com `layers` (F0.2 §2.4) | contrato 1.2 aceita `layers`; **implementação v2**; v1 recusa (C16) |
| Panorama/vídeo | fora do contrato | mensagens definidas (F0.2 §3/§4) | contrato 1.2 completo; desktop F5, web v2 |
| Formato de panorama | indefinido | F0.2 deixa em aberto | 1.2 exige `png`/`exr` equiretangular 2:1 |
| `sceneRevision` no request | opcional | F0.2 fixa cena por princípio (§5.1) | obrigatório em still/panorama/vídeo |
| Forma canônica | exemplos divergentes entre F0.2/FLUXO/BENCHMARK | `SCHEMAS.md §2` | `output` no pedido, `outputs[]` no done; sem `scenePath`/`quality` no topo (C03/C04) |
| Taxonomia de qualidade | 3/4/5 valores por documento | `draft/medium/high/ultra/capture` | `capture` é preset de captura, não alias de `ultra` (C05) |
| Camadas na v1 | “contrato 1.2, UI desabilita” | contrato aceito, **implementação v2** | v1 recusa `layers` não vazio (C16) |
| Exposição no still | herdada da prévia | auto off ou EV congelado/registrado | `done.exposureEv` prova (C10) |

---

## 10. Conformidade e testes (F1 + F4/F5)

| # | Teste | O que prova |
|---:|---|---|
| 1 | `hello`/`welcome` 1.2 com token | handshake e auth |
| 2 | 1.1 ↔ 1.2 | negociação e recusa da view |
| 3 | Snapshot inline | compatibilidade com o contrato atual |
| 4 | Snapshot 1 M tri em chunks de ≤ 16 MiB (ex.: 7) | framing, hash, ack |
| 5 | Chunk fora de ordem / hash errado | `bad_blob` + resync |
| 6 | Delta fora de `baseRevision` | `scene.resync` |
| 7 | Cena durante job | ack + buffer + aplicação após done |
| 8 | Câmera a 60 Hz | coalescência para 30 Hz e `cameraRev` |
| 9 | Settings inválido | erro claro, sem clamp |
| 10 | Still 1080p PNG+EXR | arquivos, hashes, `done` |
| 11 | Cancelamento no meio | `cancelled`, sem `.part` |
| 12 | Corrida done × cancel | done vence, sem erro espúrio |
| 13 | Path traversal / overwrite | `bad_output`, nada escrito fora |
| 14 | Sidecar morto no job | erro de sessão, sem arquivo inválido |
| 15 | Web v1 worker (decisão A) | mesmo contrato via `MessagePort` + still em OPFS/download |
| 16 | Fuzz do cabeçalho binário | sem panic, sem alocação absurda |
| 17 | Token errado 3× | bloqueio, sem vazar cena |
| 18 | Determinismo 3× (still) | hash único por arquivo |
| 19 | Still 4K re-renderizado | resolução real, sem upscale de preview (F0.2 R1) |
| ~~20~~ | ~~Still com layers/objectIdMap~~ | **v2 — fora do gate F1/F4**; a v1 recusa `layers` não vazio (C16) |
| 21 | Panorama 4096 PNG/EXR | 6 faces, costura 2:1, `done` com `kind:"panorama"` |
| 22 | Panorama estéreo | 12 faces, arquivo e progresso por face/faixa |
| 23 | Vídeo 1080p30 5 s MP4 | frames progressivos, `.part`, sem frames em disco |
| 24 | Cancelar panorama/vídeo | encoder/faces param, parciais removidos |
| 25 | Build sem FFmpeg | `encoder_unavailable`, sem crash |
| 26 | Vídeo determinístico | mesmo `t` ⇒ mesmo frame; exposição fixa |

- Os testes de contrato usam fixtures compartilhadas; os de transporte usam WebSocket real (já há base em
  `crates/hestia-renderer` e `tests/integration/rustRenderer.integ.ts`).
- O teste de performance não é gate de CI; os orçamentos do BENCHMARK são o gate de fase.

---

## Anexo A — Exemplos de sequência

### A.1 Still feliz

```
host → sidecar   render.still.request {jobId, sceneRevision, camera, settings, output, seed}
sidecar → host   ack (12)
sidecar → host   render.job.accepted {jobId, estimatedMs}          (opcional)
sidecar → host   render.job.progress {phase:"preparing", fraction:0.02}
sidecar → host   render.job.progress {phase:"rendering", done:1, total:64, fraction:0.22}
…
sidecar → host   render.job.progress {phase:"writing", fraction:0.99}
sidecar → host   render.job.done {outputs:[png, exr], stats, sceneRevision, settingsHash, seed}
host → sidecar   ack (14)
```

### A.2 Cancelamento

```
host → sidecar   render.cancel {jobId}
sidecar → host   ack (15)
sidecar → host   render.job.error {jobId, code:"cancelled", retryable:true}
host → sidecar   ack (16)
```

### A.3 Erro de cena velha

```
host → sidecar   render.still.request {jobId, sceneRevision:41, …}
sidecar → host   ack (12)
sidecar → host   render.job.error {jobId, code:"stale_scene", retryable:true, detail:{applied:42}}
host → sidecar   scene.resync
sidecar → host   scene.snapshot {revision:42}
host → sidecar   render.still.request {jobId:novo, sceneRevision:42, …}
```

### A.4 Snapshot com blobs

```
host → sidecar   scene.snapshot {seq:7, snapshot, blobs:[{id:1, byteLength:48000000, chunks:3, hash}]}
host → sidecar   [bin kind=1 seq=7 blob=1 chunk=0/3]
host → sidecar   [bin kind=1 seq=7 blob=1 chunk=1/3]
host → sidecar   [bin kind=1 seq=7 blob=1 chunk=2/3, flags=last]
sidecar → host   ack (7)          (só depois do hash BLAKE3 conferir)
```

### A.5 Panorama feliz

```
host → sidecar   render.panorama.request {jobId, sceneRevision, camera, settings, panorama, output, seed}
sidecar → host   ack (13)
sidecar → host   render.job.progress {phase:"rendering", unit:"faces", done:1, total:6, fraction:0.15}
…
sidecar → host   render.job.progress {phase:"encoding", unit:"strips", fraction:0.85}
sidecar → host   render.job.done {kind:"panorama", outputs:[{kind:"panorama", format:"png", width:4096, height:2048}]}
```

### A.6 Vídeo feliz

```
host → sidecar   render.video.request {jobId, sceneRevision, settings, path:{fps:30,durationSeconds:5,keyframes...}, output}
sidecar → host   ack (14)
sidecar → host   render.job.progress {phase:"rendering", unit:"frames", frame:1, totalFrames:150, fraction:0.01}
…
sidecar → host   render.job.progress {phase:"encoding", unit:"frames", frame:150, totalFrames:150, fraction:0.95}
sidecar → host   render.job.done {kind:"video", outputs:[{kind:"video", format:"mp4", fps:30, frames:150}]}
```

---

## Anexo B — Tabela-resumo das mensagens

| Tipo | Sentido | Cap. | `seq` | Terminal | Corpo mínimo |
|---|---|---|---|---|---|
| `scene.snapshot` | H→P | `scene.read` | sim | não | `snapshot`, `blobs?` |
| `scene.delta` | H→P | `scene.read`+`events.subscribe` | sim | não | `delta`, `blobs?` |
| `scene.resync` | P→H | `scene.read` | sim | não | `reason` |
| `camera.update` | H→P (P→H em plugin-drives) | `camera.read`+`events.subscribe` | sim | não | `camera`, `cameraRev`, `origin` |
| `render.settings.set` | H→P | `render.control` | sim | não | `settingsRev`, `settings` |
| `render.still.request` | H→P | `render.still` | sim | não | `jobId`, pins, `output` |
| `render.panorama.request` | H→P | `render.panorama` | sim | não | `jobId`, pins, `panorama`, `output` |
| `render.video.request` | H→P | `render.video` | sim | não | `jobId`, pins, `path`, `output` |
| `render.job.accepted` | P→H | — | sim | não | `jobId`, `kind`, `estimatedMs?` |
| `render.job.progress` | P→H | — | **não** | não | `jobId`, `phase`, `fraction?` |
| `render.job.done` | P→H | — | sim | **sim** | `jobId`, `outputs`, `stats` |
| `render.cancel` | H→P | `render.control` | sim | não | `jobId` |
| `render.job.error` | P→H | — | sim | **sim** (do job) | `jobId?`, `code`, `message`, `retryable` |
| `ack`/`ping`/`pong`/`bye`/`error` | ambos | — | conforme 1.1 | `error` fatal | — |
| `overrides.*` | ambos | `overrides.write` | sim | não | `materialId`, `override` |
| `camera.mode*` | ambos | `camera.write` | sim | não | `mode` |

**Legenda:** H = host (app); P = plugin (sidecar/worker). “Terminal” = encerra o job/sessão.

---

> **Fonte:** `DECISOES-TECNICAS-F1.md` §1 (`D-WEB-BUDGETS`), §2 (`D-TEXTURA-WEB`) e §3 (`D-SHM-IPC`), aplicadas pela
> **F0.41**. Os blocos `web`, `texture` e `shm` do `hello` são **aditivos** ao perfil 1.2 (§9.1): não criam um
> segundo handshake, não criam request/done alternativo e não mudam a forma canônica de `settings`, request ou
> `done`, que segue no `SCHEMAS.md`. Critérios citados: F1-W1…W6 (§1.7), F1-T1…T7 (§2.7) e F1-S1…S8 (§3.6).
