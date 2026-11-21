# F0.2 — Spec de cena e captura (Enscape 4.21.0.1088)

**Data:** 2026-11-20
**Alvo:** `Enscape.Renderer.dll` (28.268.368 bytes, PE32+ x86-64, SHA-256 `a5d678ae…5197ea5f`, 633 exports) e
`Enscape.RendererHost.exe` (225.616 bytes, apphost nativo do host .NET). Artefatos em `/tmp/opencode/enscape/`.
**Ferramentas:** REA 6.10.1 (`inspect-native-exports`, `inspect-pe-imports`), Ghidra 12.2 via REA, `objdump`,
leitura direta de `.rdata`.
**Branch:** `feat/render-enscape-like` (este documento não altera código de produção).
**Regra:** nenhum código, shader ou asset proprietário é copiado; o texto descreve **comportamento** e propõe um
contrato original para o renderer Rust do Hestia.

Legenda de confiança usada em todo o documento:

| Marca | Significado |
|---|---|
| **CONFIRMADO** | Lido diretamente no binário (export, string, import, instrução, dado em `.rdata`). |
| **INFERIDO** | Consequência técnica provável de duas ou mais evidências; não observada em execução. |
| **DESCONHECIDO** | Sem evidência estática suficiente; exige execução/depurador ou binário do host. |

**Conteúdo:** [Resumo executivo](#resumo-executivo) · [1. Entrada de cena](#1-entrada-de-cena) ·
[2. Captura de still](#2-captura-de-still) · [3. Panorama](#3-panorama) · [4. Vídeo](#4-vídeo) ·
[5. Contrato proposto](#5-contrato-proposto-para-o-renderer-rust-do-hestia) · [6. Evidências](#6-evidências) ·
[7. Lacunas e riscos](#7-lacunas-e-riscos)

---

## Resumo executivo

O Enscape **não recebe imagem para renderizar**. O CAD entrega uma **cena viva** (malhas indexadas, materiais, luzes,
câmera, vistas, planos de corte, grupos) por uma API C++ **in-process** (`EnscapeAPI_AddModelGeometry`,
`EnscapeAPI_AddMaterial`, `EnscapeAPI_AddLight`, `EnscapeAPI_AddView`…), agrupada em transações
(`BeginUpdateWorld`/`UpdateWorld`/`EndUpdateWorld`) e aplicada por coleções incrementais
(`UpdateCollection<EntityId,T>::applyChanges`). Existe também um caminho de **mundo serializado em disco**
(`WorldDataManager::saveWorldData`/`loadWorldData`, cereal binário polimórfico), usado por standalones.

A captura de still **re-renderiza a cena** no tamanho pedido. A resolução de captura é uma configuração própria
(`r_captureResolution` = "Screenshot or Video resolution"; `r_captureOriginalRes` só usa a resolução da tela se for
ligado), o renderer troca o alvo de render para o tamanho de captura, faz passes extras de GI/ReSTIR por frame de still
(um CVar dedicado conta esses passes), multiplica raios de sombra do sol em capturas, e o encoder de vídeo **rejeita
frame fora da resolução esperada**. Não há caminho "PNG/framebuffer do viewport → upscale → arquivo".

A superfície pública de captura é fina e **dirigida por comando de console**: `EnscapeAPI_CaptureImage` monta a string
`r_screenshot <caminho>` e chama o comando de console do renderer. `EnscapeAPI_CaptureImageToHostMemory` exige um
buffer de saída (`outputLayeredHostMemory`, RGBA8), registra um callback de conclusão e dispara `r_screenshot`.
Panorama e vídeo seguem o mesmo padrão (`pa_start`, `rec_start`), com seus próprios controladores.

Codificação: PNG (libpng estático + perfil ICC sRGB `sRGB2014.icc`), EXR (OpenEXR estático, `RgbaOutputFile`) para HDR
e camadas, e vídeo por FFmpeg carregado de `Renderer\Bin64` (`avcodec-58.dll` etc.) **dentro do renderer**. Não há
encoder JPEG no renderer; o host traz `turbojpeg.dll`/`libpng16.dll`/OpenEXR para o caminho de memória do host.

Para o Hestia, a recomendação é manter o contrato de cena que já existe (`scene.snapshot`/`scene.delta`) e acrescentar
um contrato de **job de render** (`render.still.request`, `render.panorama.request`, `render.video.request`,
`render.job.progress`, `render.job.done`) em que o resultado é **arquivo em disco**, nunca pixels no protocolo.

---

## 1. Entrada de cena

### 1.1 Onde a cena entra (camadas)

**CONFIRMADO** — o renderer é uma DLL carregada **no processo** do host, e a API de cena é C++ direta, não RPC:

- Todos os exports de cena recebem `IEnscape&` (`QEAVIEnscape@system@renderer@enscape@@`) e devolvem
  `RendererError` por valor (ex.: `EnscapeAPI_AddModelGeometry` `0x180218df0`).
- `Enscape.RendererHost.exe` é um **apphost nativo** (sem diretório CLI; strings `Enscape.RendererHost.dll`,
  `.NET`): ele inicia o host gerenciado.
- O instalador coloca `Enscape.RendererApi.dll`, `Enscape.SceneModel.dll`, `Enscape.RendererHost.dll` em
  `RendererHost\`, e o renderer nativo em `RendererHost\Renderer\Bin64\`.
- `Enscape.Cad.Remote.dll` e `Enscape.Remote.dll` aparecem nas pastas dos **plugins de CAD** (Revit/Archicad), não
  em `RendererHost\`.
- O `Enscape.RendererHost.exe` analisado **não contém** símbolos de cena (World/ModelEntity/cereal): é só o lançador
  nativo (CRT + `Enscape.RendererHost.dll`). A cena gerenciada está em `Enscape.SceneModel.dll`,
  `Enscape.RendererApi.dll` e `Enscape.RendererHost.dll`, que **não** fazem parte dos artefatos extraídos —
  **DESCONHECIDO** no nível de código gerenciado.

Leitura **INFERIDO**: **CAD (processo do CAD) ⇄ host (`RendererHost`) ⇄ renderer (mesmo processo do host, via
`IEnscape`)**. O transporte CAD↔host não está nos artefatos analisados: **DESCONHECIDO** (formato, framing, se há
snapshot completo + deltas ou streaming por frame).

### 1.2 Contrato de cena: transação + deltas por tipo

**CONFIRMADO** — exports (`renderer-inspect-native-exports.json`):

| Operação | Export | Endereço |
|---|---|---|
| Abrir transação | `EnscapeAPI_BeginUpdateWorld` | `0x18021c8f0` |
| Aplicar/commit | `EnscapeAPI_UpdateWorld` | `0x18021ca90` |
| Fechar transação | `EnscapeAPI_EndUpdateWorld` | `0x18021c9c0` |
| Limpar mundo | `EnscapeAPI_ClearWorld` | `0x18021cb80` |
| Geometria | `AddModelGeometry` / `UpdateModelGeometry` / `RemoveModelGeometry` | `0x180218df0` / `0x180218ec0` / `0x180218fa0` |
| Instância | `AddModelInstance` / `UpdateModelInstance` / `RemoveModelInstance` | `0x180219160` / `0x180219280` / `0x180219400` |
| Material | `AddMaterial` / `UpdateMaterial` / `RemoveMaterial` | `0x180217640` / `0x180218150` / `0x180218c80` |
| Luz | `AddLight` / `UpdateLight` / `RemoveLight` | `0x180216dd0` / `0x180217010` / `0x180217250` |
| Vista | `AddView` / `UpdateView` / `RemoveView` | `0x18021a2d0` / `0x18021a540` / `0x18021a7a0` |
| Plano de corte | `AddSectionPlane` / `UpdateSectionPlane` / `RemoveSectionPlane` | `0x18021b640` / `0x18021b7e0` / `0x18021b8f0` |
| Grupo | `AddEntityGroup` / `RemoveEntityGroup` + add/remove de instâncias | `0x18021ad60` … |
| Ambiente/complementos | `AddRoom`, `AddAnnotation`, `AddSoundSource`, `AddPlaceholderGeometry/Instance` | `0x18022c060` … |
| Carga externa | `AddModelGeometryFromAssetFile`, `AddModelFromRpcData` | `0x18021a8b0`, `0x18021aa60` |

O padrão é **add / update / remove / removeAll por tipo de entidade**, dentro de uma transação. Isso é um contrato de
**snapshot + deltas por coleção**, não um "carrega arquivo e renderiza".

**CONFIRMADO** — a aplicação é incremental por coleção; o binário contém as strings de log das instanciações:

```
UpdateCollection<...EntityId, ...SectionPlane>::applyChanges
UpdateCollection<...EntityId, ...PlaceholderInstance>::applyChanges
UpdateCollection<...EntityId, ...IndexedMesh>::applyChanges
UpdateCollection<...EntityId, ...ViewEntity>::applyChanges
UpdateCollection<...EntityId, ...Material>::applyChanges
UpdateCollection<...EntityId, ...Light>::applyChanges
UpdateCollection<...EntityId, ...ModelData>::applyChanges
UpdateCollection<...EntityId, ...ModelEntity>::applyChanges
```
(`renderer.strings.txt` 242288–242303)

Há ainda contagem de uso (`UsageCountCollection<EntityId, ModelData>::updateUsageCount`,
`Decrementing usage count of non exisiting entity`), o que revela **compartilhamento de geometria**: várias instâncias
apontam para o mesmo `ModelData`/`IndexedMesh`; remover uma instância não destrói a malha.

### 1.3 Modelo de dados revelado por RTTI/exports

**CONFIRMADO** — tipos e relações visíveis em exports e nomes RTTI:

- `World` (`enscape::renderer::world::World`) é o contêiner; operações:
  `World::createModelFromGeometry2`, `World::createModelFromRPCData`, `World::finalizeAndAddModelData`,
  `World::removeModelInstance`, `World::removePlaceholderInstance`.
- Hierarquia: `Entity` → `ModelEntity` | `ViewEntity` | `Light`;
  `ModelData` → `IndexedMesh`; `Mesh` → `IndexedMesh`.
- Conversores polimórficos cereal: `PolymorphicVirtualCaster<Entity, ModelEntity|ViewEntity|Light>`,
  `PolymorphicVirtualCaster<ModelData, IndexedMesh>`, `PolymorphicVirtualCaster<Mesh, IndexedMesh>`.
- Gerenciadores: `WorldDataManager`, `ModelEntityManager`, `MaterialDataManager`, `LightManager(LightManagerBase)`,
  `TextureDataManager`, `ModelDataManager`, `ModelRenderManager`, `SceneRenderingManager`.
- Atributos de vértice ausentes são **preenchidos** (`IndexedMesh::createMissingVertexAttributes`) e geometria vazia é
  rejeitada (`ModelData {} params with empty vertex attribute (index {}) provided.`).
- `ModelEntityManager` recebe `RenderExecutor`, `ModelDataManager`, `ModelRenderManager`, `MaterialDataManager`,
  `IPhysics`, `ModelEntityPhysicsManager` → a cena tem física e render desacoplados.
- Texturas usam **virtual texturing/streaming**: `TextureDataManager`, `SceneTextureManagementNextGen`
  (`lodRequestValidationBuffer`, `mipRequestBudgetingGreedy`, `reserveMemoryAndAdjustQualityIfRequired`,
  `calculateCappedResolution`) e `SceneTextureManagementBindless` (`renderer.strings.txt` 248884–248924). Ou seja, o
  Enscape não carrega todas as texturas em resolução cheia: pede mips sob demanda e reduz qualidade sob pressão de VRAM.

**INFERIDO** — `IndexedMesh` guarda posições/normais/UV/tangentes + índices e "index collectors" (subfaixas por
material); `ModelData` guarda a malha compartilhável e metadados de material por faixa; `ModelEntity` guarda
transformação + referência a `ModelData`. Isso é consistente com os nomes `groups`/`materialId` do contrato de cena do
próprio Hestia.

### 1.4 Mundo serializado em disco (standalone)

**CONFIRMADO** — assinaturas e strings:

- `WorldDataManager::saveWorldData(path, FilesystemBase&, StandaloneMode)` e
  `WorldDataManager::loadWorldData(...)`, `prepareWorldData(...)` (nomes em RTTI/strings; a assinatura vem dos
  lambdas `?saveWorldData@WorldDataManager@...@@QEAAXAEBVpath@filesystem@std@@AEBVFilesystemBase@system@45@@W4StandaloneMode@@@Z`).
- O bloco de strings imediatamente antes dessas funções lista os "canais" do mundo salvo:
  `ModelEntity`, `ModelData`, `Light`, `Material`, `FavoriteViews`, `PlaceholderGeometry`, `PlaceholderInstances`,
  `SectionPlanes` (`renderer.strings.txt` 242269–242276), seguido de `_thumbnail.png` e
  `Exporting web standalone...`.
- O CVar `r_mergeStandaloneIndexCollectors` fala em "loaded serialized maps".

Leitura **INFERIDA**: o standalone salva a cena como um conjunto de mapas serializados (um por tipo), mais uma
miniatura; ao abrir, o renderer reconstrói o `World` a partir desses arquivos, sem o CAD. O formato exato (cereal
binário + compressão) é **CONFIRMADO** apenas no nível "cereal `BinaryOutputArchive`/`BinaryInputArchive` com casters
polimórficos"; o layout de bytes é **DESCONHECIDO**.

### 1.5 Câmera e vistas

**CONFIRMADO**:

- `EnscapeAPI_GetCameraParameters` `0x18022b720` / `EnscapeAPI_SetCameraParameters` `0x18022b7b0`, com struct
  `CameraParamsAPI` (construtor/atribuição exportados em `0x18021c320`/`0x18021c3a0`).
- `EnscapeAPI_TransitionCameraTo(Transformation, CameraTransitionFlags, cb(CameraTransitionEnded, void*))` `0x18022bac0`.
- `EnscapeAPI_RegisterCameraParametersChangedCallback` `0x18022bc90` (callback recebe `CameraParamsAPI const&`).
- `EnscapeAPI_SetCameraMovementMode`/`GetCameraMovementMode`, `Enscape_GetCameraFocusedOnEntities`.
- `ViewEntity` é um tipo de entidade e existe "FavoriteViews" como canal salvo; `EnscapeAPI_GetViewData` devolve dados
  de vista por id.

**INFERIDO**: a câmera é parte do mundo (ViewEntity/vista favorita) e também um estado ao vivo; a captura lê a câmera
corrente do `Spectator`/`CameraControl`, não um parâmetro de job. Para o Hestia, o job deve **fixar** a câmera.

O construtor de `CameraParamsAPI` (`0x18021c3a0`) inicializa cerca de `0x58` bytes e grava `1,57 rad` (~90°) num campo
escalar (provavelmente FOV), além de `1.0`, `2.0`, `0.5` em offsets vizinhos. O **layout campo a campo** é
**DESCONHECIDO** (exigiria decompilar os getters ou o serializador).

**DESCONHECIDO**: campos exatos de `CameraParamsAPI` (posição? target? up? fov? ortho?). O contrato do Hestia já tem
`SceneCamera` com projeção/target/position/up/fovY/orthoHeight/near/far — suficiente para o nosso lado.

### 1.6 Veredito da seção

| Pergunta | Resposta | Confiança |
|---|---|---|
| A cena entra como dados (malha/material/luz/câmera)? | Sim | CONFIRMADO |
| Entra como arquivo/imagem? | Não no caminho ao vivo; há mundo serializado para standalone | CONFIRMADO |
| Snapshot + delta? | Sim: transação `Begin/Update/End` + `UpdateCollection::applyChanges` | CONFIRMADO |
| IPC entre CAD e host? | Existe (`Enscape.Cad.Remote`/`Enscape.Remote` nas pastas dos plugins) | CONFIRMADO (existência) / DESCONHECIDO (formato) |
| Renderer em processo separado do host? | Não: DLL com API C++ in-process | CONFIRMADO |

---

## 2. Captura de still

### 2.1 Superfície de API

**CONFIRMADO** — exports e endereços:

| Export | Endereço | Papel |
|---|---|---|
| `EnscapeAPI_CaptureImage` | `0x18022a4b0` | still para arquivo (caminho) |
| `EnscapeAPI_CaptureImageToHostMemory` | `0x180228f80` | still para memória do host (RGBA8) |
| `EnscapeAPI_CaptureFavoriteViews` | `0x18022abf0` | lote por vistas favoritas |
| `EnscapeAPI_CancelCapturing` | `0x18022b160` | cancela captura ativa |
| `EnscapeAPI_ShowCaptureSafeFrame` | `0x18022aa20` | enquadramento na resolução de captura |
| `EnscapeAPI_EncodePNG` | `0x180227590` | codifica bytes em PNG |
| `Enscape_StartScreenshotCapturing` | `0x1806dace0` | wrapper legado (C) |
| `Enscape_StartHostMemoryScreenshotCapturing` | `0x1806ce700` | wrapper legado (C) |
| `Enscape_StartBatchScreenshotCapturing` | `0x1806daf00` | lote |
| `Enscape_ConvertToPng` | `0x1806ce590` | conversão para PNG |

Lote (**CONFIRMADO**): `r_screenshotBatch` — "Take a screenshot for each favorite view and save it to the directory in
'extension' format, replacing * with the view name" (252915–252916); o caminho precisa conter `*`
(`Batch screenshot path does not contain '*'!`, 251526). Cada vista favorita vira um still e o padrão de nome vem do
caminho.

### 2.2 O wrapper é fino: vira comando de console

**CONFIRMADO** (disassembly de `EnscapeAPI_CaptureImage`, `0x18022a4b0`):

1. Converte o caminho recebido (`const char*`, **2º** argumento — com `sret` em `rcx`, a ordem de registradores fica
   `rcx`=retorno, `rdx`=`IEnscape&`, `r8`=caminho) para `wstring`.
2. Valida `IEnscape` não nulo e inicializado (`[vtable+0x80]`); falha → erro `0x06` **"The engine is not initialized"**
   (`.rdata` `0x181557148`).
3. Obtém o renderer (`[vtable+0x40]`); se nulo → erro `0x12` com a mensagem **"There is no renderer window"**
   (string em `.rdata` `0x1815582c8`).
4. Lê o `CaptureController` em `renderer+0xF10` e chama `[vtable+0x8]` (`isCapturing`); se ativo → erro `0x05`
   **"Another capture is already running"** (`0x181557f70`).
5. Concatena o literal largo **`"r_screenshot "`** (`.rdata` `0x181557fc8`) + caminho.
6. Chama `IEnscape::[vtable+0xb0](comando, false, true)` — o **executor de comando de console** (as duas flags
   aparecem no asm como `r8d=0`, `r9b=1`; o protótipo do Ghidra não as modela).
7. Traduz o status: `0` = sucesso; `5` = **"A capture command is already in progress"** (`0x181557e48`); outro =
   **"An unexpected error occurred!"** (`0x181557090`).

O wrapper legado `Enscape_StartScreenshotCapturing` (`0x1806dace0`) usa o **mesmo literal** `L"r_screenshot "`
(`0x181557fc8`) e o mesmo controlador — não há um segundo caminho de captura.

**CONFIRMADO** — corroboração do slot de vtable: `Enscape_ExecuteConsoleCommand` (`0x1806a4820`) valida
`[vtable+0x80]` e faz *tail-jump* para `[vtable+0xb0]` com `(comando, bool, 0)`. Portanto `+0xb0` é, de fato, o
executor de comando de console usado pelos wrappers de captura.

**CONFIRMADO** (disassembly de `EnscapeAPI_CaptureImageToHostMemory`, `0x180228f80`):

1. 2º argumento (com `sret`: `r8`) é `Vec<4,uint8>* const*` — um **array de buffers RGBA8** (as camadas), não uma
   imagem única. Se nulo → erro `3` com a mensagem **"parameter outputLayeredHostMemory is NULL"**
   (`.rdata` `0x181557f98`).
2. Mesmas validações de `IEnscape`/renderer/`CaptureController::isCapturing` (erro `5` "Another capture is already
   running").
3. Guarda o ponteiro do buffer no renderer: `mov %rbp, 0x1AB0(%renderer)`.
4. Registra **um** callback de conclusão (`int`) no `CaptureController` (`0x18069f950`); essa entrada **não** tem
   callback de progresso.
5. Executa **`r_screenshot`** (sem caminho) com flags `(true, true)`.
6. Mesma tradução de status.

**Consequência (INFERIDO):** a captura pública é **assíncrona**; o comando agenda o trabalho e o renderer chama o
callback quando o frame terminou (`Screenshot::onCaptureFrameFinished`) e os dados estão prontos
(`Screenshot::storeToHostMemory` / `Screenshot::saveColorAndAlpha`). O significado exato das duas flags do executor —
observadas como `(false,true)` no still para arquivo e `(true,true)` na memória do host — é **DESCONHECIDO**, mas o
padrão de callback e o estado `isCapturing` deixam claro que não há espera bloqueante no chamador.

### 2.3 Re-render ou upscale? — evidências

**CONFIRMADO** — a resolução de captura é independente da tela:

- `r_captureResolution` — descrição: **"Screenshot or Video resolution"** (`renderer.strings.txt` 252893–252894).
- `r_captureOriginalRes` — **"If true, the current screen resolution is taken for captures."** (252887–252888).
  Ou seja, o padrão é **não** usar a resolução da tela. **Hestia: fixado `r_captureOriginalRes 0` em todos os
  protocolos (C08)** — a captura usa `output.width/height`, nunca a janela.
- `r_showCaptureSafeFrame` — **"Render with the aspect ratio of configured capture resolution"** (252860–252861):
  o viewport consegue pré-visualizar o enquadramento, mas é só guia.
- `r_captureRecacheFrames` (253073): há frames de re-cache específicos de captura.
- `r_flushAfterCaptureTrace` — **"Flush command buffer after heavy ray tracing workload in captures. Avoids TDR
  timeouts on low-end systems."** (253180–253181): a captura faz trabalho pesado de ray tracing.
- `r_rtSunShadowsRayMultCapture` (253466) com a descrição **"Ray count multiplier for captures"** (253475).
- `r_restirNvDenoisingCaptureImagePasses` (253773) — **"Number of Diffuse/Specular passes per frame for screenshots
  (ReSTIR)"**; `r_giNvDenoisingCaptureImageGiPasses` (253775) — **"…for screenshots (GI)"** (253777).
- `r_screenshotRawHdr` — **"Generate the raw HDR information in a separate .exr image."** (252889–252890).
- `r_screenshotLayered` — **"Save additional layers for the screenshot: materials, object IDs and depth."** (252905–252906).
- `r_screenshotInstance` — descrição "Set render instance ID for which the screenshot will be captured"
  (252910/252917): o still é capturado de uma **instância de render** identificável, e `RenderInstance` é inicializada
  com um `glm::vec2i` de tamanho. Isso fecha o laço: o tamanho é da instância, não do framebuffer da janela.
- `VideoEncoder: The captured frame is not in the expected resolution.` (251126) — o pipeline de vídeo **valida** que o
  frame veio no tamanho configurado.
- O binário lista um preset de qualidade que termina em **`4: Capture`**
  (`-1: Default, 0: Draft, 1: Low, 2: Medium, 3: High, 4: Capture`, 253551), na mesma tabela de CVars de
  `r_restir`/`r_drawIndexCollector`. (O CVar dono exato dessa descrição é incerto; o **conteúdo** do preset é
  CONFIRMADO.)

**CONFIRMADO** — alvos de render por instância:

- `RenderInstance::initialize(glm::vec2i)` e `RenderInstanceBase::CameraUBO` / `RenderInstance::GBufferUbo`
  (RTTI/strings 248942–248944, 269112).
- `RenderTargetArray<ColorAndDepthEnum, 2>`, `ManagerBackedRenderTargetArray<GBufferTarget, 8>`,
  `RenderTargetArray<LayeredAccumulatorResultsEnum, 7>` (270897–270963): o renderer mantém **arrays de render targets
  por instância**, incluindo os alvos das camadas de screenshot.
- `RenderTargetManager::resizeRelativeFramebufferTextures` e `calculateNewUpscaleFactor` (250459–250462): existe
  **escala dinâmica** de framebuffer — mas é o caminho de **preview**.

**INFERIDO (alta confiança):** o still **não** é upscale do viewport. O renderer:

1. aloca/reusa o `RenderInstance` no tamanho de `r_captureResolution`;
2. renderiza a cena nesse tamanho (GBuffer, sombras, GI/ReSTIR com passes extras de captura);
3. acumula/denoisa (`LayeredAccumulator`, NV denoisers com passes de captura);
4. lê o resultado e codifica.

O upscale (FSR/DLSS/`calculateNewUpscaleFactor`) atua no preview em tempo real; em headless o FSR é explicitamente
desativado (`Unable to enable FSR: not compatible with headless rendering`, 246555). **DESCONHECIDO:** se DLSS/FSR
pode ser forçado em captura por CVar; não há string de "upscale in capture".

**DESCONHECIDO:** valor padrão de `r_captureResolution`, limites máximos por GPU
(`Resolution not supported on this GPU`, 251006), e se a captura bloqueia o render loop ou roda em `RenderInstance`
paralela (a mensagem `Cannot start capture while other capture process is active or preparation not started`, 251521,
sugere preparação + execução em fases, possivelmente com reuso do mesmo `RenderInstance`).

### 2.4 Camadas e formatos de saída do still

**CONFIRMADO** — alvos nomeados da captura em camadas:

```
Panorama::ColorTarget / AlphaMaskTarget / DepthTarget / ObjectIdTarget / MaterialIdTarget   (251133–251141)
LayerAccumulator::AlphaMask / ObjectId / MaterialId / DepthLayer / VerasInput / VerasPositionInput
LayerAccumulator.glsl, LayeredAccumulatorComp.glsl, LayeredAccumulatorOutlines.glsl
OBJECT_IDS, MATERIAL_IDS, OBJECT_ID_COLOR_MAPPING, ALPHA_INDEX, MATERIAL_ID_INDEX
```
(251224–251261, 251393–251430)

- `r_screenshotLayeredAntiAliasing` — máscara por camada: `Alpha(x), MaterialId(y), ObjectId(z), Depth(w)`
  (252908–252909).
- `r_screenshotLayeredDepthRange` — distância da camada de profundidade.
- `r_screenshotLayeredForcePngLayerOutput` — **"Force the layer images to be saved to .png format."** (252897–252898).
  Logo o padrão das camadas **não** é PNG (provavelmente EXR linear).
- `r_screenshotApplyAlphaMask` — aplica o alpha na imagem, se suportado.
- `r_screenshotLayeredIdJsonExport` — exporta um JSON `objectId → cor`, para pipelines externos.
- `loadSRGBIccProfile` + `sRGB2014.icc` + chunk `iCCP`: o PNG de saída recebe **perfil ICC sRGB**.

**INFERIDO:** a saída de still para arquivo é um conjunto: imagem colorida (PNG, com ICC), máscara alpha, e
opcionalmente EXR HDR bruto + camadas de profundidade/IDs em EXR (PNG se forçado) + JSON de mapeamento.

### 2.5 Encoders e quem grava

**CONFIRMADO**:

- libpng **estático** no renderer (`Application built with libpng-`, `png_do_encode_alpha`, erros `libpng error:`).
- OpenEXR **estático** no renderer (namespace `Imf_2_2`, classes `RgbaOutputFile`, `OutputFile`,
  `TypedAttribute<ChannelList>`), inclusive escrita.
- Nenhum símbolo de **encoder** JPEG (`jpeg_compress*`, `tjCompress*` ausentes); o host traz `turbojpeg.dll`,
  `libpng16.dll`, `tiff.dll` e OpenEXR em `RendererHost\`.
- Vídeo: `avcodec-58.dll`, `avformat-58.dll`, `swscale-5.dll`, `swresample-3.dll` em `Renderer\Bin64`, carregados
  dinamicamente (`en_avcodec_*`, `FFmpegDLLHelper::Init`).

**INFERIDO:** still com caminho → **renderer grava** (PNG/EXR). Still para memória do host → renderer devolve RGBA8 e o
host grava; `Enscape_ConvertToPng`/`EnscapeAPI_EncodePNG` existem para o host converter sem reimplementar PNG. JPEG de
still é **provavelmente** codificado no host (turbojpeg) — não há encoder no renderer.

### 2.6 Pseudocódigo (Ghidra 12.2)

Decompilação de `EnscapeAPI_CaptureImage` (`0x18022a4b0`) com Ghidra 12.2 via REA — evidência
`ev_45590a7326da50306c08fe33310bc4ab5399f18a0f4018a2e232e9ad6efe92ac` (`capimage4.json`), condensada e com nomes
de variáveis renomeados para leitura:

```c
// RendererError* ret, IEnscape* api, char const* path,
// void (*progress)(float,void*), void* progressUd,
// void (*finished)(int,void*),  void* finishedUd
RendererError* EnscapeAPI_CaptureImage(/* acima */)
{
    std::wstring wpath;
    toWide(&wpath, path);                                   // FUN_180216920

    if (api == NULL || !api->vfn80_initialized()) {         // [vtable+0x80]
        *ret = { 6, "The engine is not initialized" };      // msg de 0x1e bytes
        return ret;
    }
    Renderer* r = api->vfn40_renderer();                    // [vtable+0x40]
    if (r == NULL) {
        *ret = { 0x12, "There is no renderer window" };
        return ret;
    }
    CaptureController* cc = (CaptureController*)((char*)r + 0xF10);
    if (cc->vfn8_isCapturing()) {                           // [vtable+0x8]
        *ret = { 5, "Another capture is already running" };
        return ret;
    }

    std::function<void(float)> onProgress{ progress, progressUd };
    std::function<void(int)>   onFinished{ finished, finishedUd };
    if (progress) cc->setProgressCallback(&onProgress);     // FUN_18069fc50
    if (finished) cc->setFinishedCallback(&onFinished);     // FUN_18069f950

    std::wstring cmd = concat(L"r_screenshot ", wpath);     // FUN_18022b240
    int status = api->vfnB0_executeConsoleCommand(cmd);     // [vtable+0xb0]

    if (status == 0) { *ret = { 0, NULL }; return ret; }
    if (status == 5) { *ret = { 5, "A capture command is already in progress" }; return ret; }
    *ret = { status, "An unexpected error occurred!" };
    return ret;
}
```

O pseudocódigo confirma, ponto a ponto, o fluxo descrito em §2.2: dois callbacks distintos (`float` = progresso,
`int` = conclusão), `CaptureController` em `renderer+0xF10` com `isCapturing` no slot 1 da vtable, e o comando
`r_screenshot <caminho>` despachado pelo slot `+0xB0`.

A variante para memória do host também foi decompilada
(`ev_583403d391c12c10dae607aee3d7d681b35bba2e0c708c55ebd41d76d88fde15`, `capmem.json`):

```c
// Vec<4,unsigned char>* const* = array de buffers RGBA8 (camadas)
RendererError* EnscapeAPI_CaptureImageToHostMemory(RendererError* ret, IEnscape* api,
                                                   Vec4u8** outputs, void (*cb)(int,void*), void* ud)
{
    if (outputs == NULL) { *ret = { 3, "parameter outputLayeredHostMemory is NULL" }; return ret; }
    if (api == NULL || !api->vfn80_initialized()) { *ret = { 6, "The engine is not initialized" }; return ret; }
    Renderer* r = api->vfn40_renderer();
    if (r == NULL) { *ret = { 0x12, "There is no renderer window" }; return ret; }
    if (cc(r)->vfn8_isCapturing()) { *ret = { 5, "Another capture is already running" }; return ret; }

    if (cb) cc(r)->setFinishedCallback({ cb, ud });   // FUN_18069f950 (callback int)
    *(Vec4u8***)((char*)r + 0x1AB0) = outputs;        // renderer->outputLayeredHostMemory

    int status = api->vfnB0_executeConsoleCommand(L"r_screenshot", true);
    if (status == 0) { *ret = {}; return ret; }
    if (status == 5) { *ret = { 5, "A capture command is already in progress" }; return ret; }
    *ret = { status, "An unexpected error occurred!" };
    return ret;
}
```

Isso fecha a dúvida sobre "uma imagem ou várias": o parâmetro é **ponteiro para lista de ponteiros** de RGBA8, coerente
com `r_screenshotLayered` (color, alpha, material ID, object ID, depth).

> Trecho **reduzido e renomeado** a partir da saída do Ghidra (sem os blocos de liberação de `std::function`/`wstring`);
> não é código-fonte do produto.

---

## 3. Panorama

**CONFIRMADO** — pipeline em duas etapas, com shaders nomeados:

| Etapa | Evidência |
|---|---|
| Alvos por face/tipo | `Panorama::ColorTarget`, `AlphaMaskTarget`, `DepthTarget`, `ObjectIdTarget`, `MaterialIdTarget` (251133–251141) |
| Cubemap (genérico) | `CubemapGenerator`, `CubemapManager`, `CubePreprocess.glsl`, `CubeFilter.glsl`, `CubeFxaa.glsl`, `CUBE_RESOLUTION_SQ` (246879–249035) — o conjunto aparece rotulado também como **skybox** (`TemporarySkyboxCubemap`, `SkyCubeMap`), então o reuso pelo panorama é inferência, não fato |
| Normalização | `PanoramaNormalize.glsl` (251145) |
| Costura equiretangular | `PanoramaStitch.glsl`, `PanoramaStitch_Interface.glsl`, `PanoramaStitchParams`, `panoramaTexture` (251146–251147) |
| Estágio de cópia em blocos | `pa_pixelCopyRatio` — "Fraction of the panorama source height of pixels that should be copied in one pass" (254090–254091) |
| Controle | `Panorama::start`, `Panorama::stop`, `Panorama::onCaptureFrameFinished`, `Panorama could not be started.` |

Parâmetros de captura de panorama (`renderer.strings.txt` 254090–254105):

- `pa_start` — "Starts the panorama calculation at the current position"
- `pa_stop` — "Stops the process"
- `pa_resolution` — "Panorama resolution. Google recommends 2048 or 4096."
- `pa_stereo` — "If true, Enscape will write a stereo panorama"
- `pa_yawOffsetDegrees` — offset de yaw
- `pa_pixelCopyRatio` — fração de altura copiada por passe (fatiamento para caber em VRAM/tempo)

API: `EnscapeAPI_CapturePanorama` `0x180229ee0` (assinatura análoga a `CaptureImage`: caminho + progresso `float` +
conclusão `int`), `Enscape_StartPanoramaCapturing` `0x1806dacb0`, `EnscapeAPI_CaptureFavoriteViews` para lote.

**INFERIDO (alta confiança):**

1. O renderer produz as direções de uma projeção equiretangular a partir de **6 faces de cubemap** (12 em estéreo) —
   `CUBE_RESOLUTION_SQ` dá o lado do cubo; a reutilização do `CubemapManager` pelo panorama é **INFERIDA** (o conjunto
   de cubemap do binário também serve ao skybox).
2. Normaliza (orientação/tonemap consistente entre faces) e **costura** para projeção equiretangular
   (`PanoramaStitch`) em passes horizontais limitados por `pa_pixelCopyRatio`.
3. Escreve a imagem final em disco (o caminho vem da API). O asset `Enscape/Standard/exportPanorama.png` é ícone/placeholder
   de UI; o formato de saída do panorama em si é **DESCONHECIDO** (provavelmente PNG/JPEG, ou EXR se HDR estiver ligado).

**DESCONHECIDO:** se o panorama usa a mesma qualidade de captura dos stills (passes extras), se `pa_resolution` é a
largura final ou a largura por face, e qual o formato/taxa de bits final.

**Pontos de extensão para o Hestia:** `panorama.request {camera, width, stereo, format}` → faces → stitch → arquivo +
progresso por face/faixa. O contrato de job é o mesmo do still, com `kind = panorama`.

---

## 4. Vídeo

**CONFIRMADO** — componentes:

- `VideoCaptureController::start`, `VideoRecorder::stop`, `VideoEncoder::initialize`,
  `initializeCompressed`, `initializeLossless`, `appendFrame`, `appendAudioFrame`, `processAudioStreams`
  (251096–251124, 251448–251481).
- `VideoPathEditor`, `deserializeVideopath`, `Enscape/Standard/videoPathPattern.png`,
  "Failed to read video path XML document." (251442–251471).
- Leitura de frames: `Scene transfer PBO`, `glClientWaitSync failed during frame download`,
  `finalizing frame texture download and encoding failed`, `timeout while waiting for texture download`
  (251443–251449) → **GPU → CPU via PBO**, depois encode.
- `VideoEncoder: Failed to initialize video codec for selected format!`, `No suitable format found`,
  `Could not find lossless video codec` → seleção de codec em runtime.
- Formatos citados: `.mp4`, `.mov` (252062–252063); demuxer FFmpeg com `h264_mp4toannexb`, `hevc_mp4toannexb`,
  `Matroska / WebM` (para **entrada** de texturas de vídeo, mas mostra o conjunto de codecs disponível).

**CONFIRMADO** — esquema do caminho de câmera (`VideoPath`, XML):

```
VideoPath
  durationSeconds
  shakyCam
  Keyframes
    Keyframe(order)
      Position
      LookAt
      fieldOfViewRad
      focalPoint
      hour
      timestampSeconds
      easingInOut
      smoothStartStop
```

(251465–251478) — spline `Spline<glm::vec3>` com `catmullRom`/`nonuniformCatmullRom` (`rec_splineFunction`).

**CONFIRMADO** — parâmetros de vídeo (`renderer.strings.txt` 254038–254069):

| CVar | Significado |
|---|---|
| `rec_fps` | "Frames per second for the video" |
| `rec_bitrateMode` | "0 = Email, 1 = Web, 2 = BluRay, 3 = Maximum, 4 = Lossless" |
| `rec_savePath` / `rec_loadPath` | serializa/deserializa o caminho de câmera |
| `rec_start` / `rec_stop` / `rec_preview` | controle |
| `rec_numberOfFrameSamples` | nº de frames de referência (qualidade) |
| `rec_currentFrameSampleOffset` | offset da amostra de referência |
| `rec_numberOfSkippedFrames` | pula frames mantendo o movimento (filtros temporais) |
| `rec_secondsPerBvhUpdate` | intervalo de rebuild da BVH durante o vídeo |

**INFERIDO (alta confiança):**

1. O host envia um `VideoPath` (keyframes + duração + fps + bitrate) e dispara `EnscapeAPI_CaptureVideo` (caminho +
   progresso + conclusão).
2. O renderer **avalia a spline** em `t = frame/fps`, posiciona a câmera, renderiza **cada frame** na resolução de
   captura (daí a validação "captured frame is not in the expected resolution"), lê o frame por PBO e **codifica
   incrementalmente** com FFmpeg.
3. Áudio opcional: `appendAudioFrame`/`processAudioStreams` sugerem mux de áudio (fontes de som da cena) no container.
4. "Video capture is not supported by this build." (251480) indica build sem encoder — o recurso é opcional em runtime.

**DESCONHECIDO:** codec padrão por `bitrateMode`, GOP/qualidade exata, se há dois-pass, e se o vídeo usa a mesma
`r_captureResolution` (a descrição do CVar diz "Screenshot **or Video** resolution" — **CONFIRMADO** que compartilham a
configuração).

**Pontos de extensão para o Hestia:** job de vídeo = `video.request {path, fps, bitrate, format, settings}` +
`video.progress {frame, totalFrames, fraction}`; o renderer Rust deve produzir frames determinísticos (mesmo `t` ⇒ mesmo
frame) e codificar em streaming, sem materializar todos os frames em disco por padrão.

---

## 5. Contrato proposto para o renderer Rust do Hestia

### 5.1 Princípios (herdados do que o Enscape prova)

1. **Cena é o contrato.** O renderer recebe malha/material/luz/câmera; nunca um screenshot como fonte.
2. **Snapshot + delta com revisão**, aplicados de forma incremental (o Hestia já faz isso em
   `crates/hestia-renderer/src/state.rs`).
3. **Captura é job assíncrono** com progresso, cancelamento e resultado em **arquivo**.
4. **Preview e captura são caminhos diferentes**: preview pode usar resolução relativa/upscale; captura usa a resolução
   pedida e qualidade de captura.
5. **Sem pixels no protocolo.** O protocolo 1.1 do Hestia recusa payload de imagem (`image_payload_forbidden`,
   chaves `png`, `jpeg`, `image`, `frame`, `pixels`, `bitmap`, `screenshot`); o resultado é caminho + metadados.

### 5.2 Mensagens novas (aditivas ao protocolo 1.1)

| Sentido | Tipo | Concessão | Corpo |
|---|---|---|---|
| host→plugin | `render.settings.set` | `render.control` | `settings` (qualidade, formato, denoise, exposure…) |
| host→plugin | `render.still.request` | `render.still` | `jobId`, `sceneRevision`, `cameraRev?`, `camera`, `settingsRev?`, `settings`, `settingsHash?`, `output{dir?,basename,width,height,formats[],samples,alpha,layers?}`, `deterministic?`, `seed?`, `deadlineMs?` |
| host→plugin | `render.panorama.request` | `render.panorama` | os mesmos pins/settings + `panorama{width,height,stereo,yawOffsetDeg,format,pixelCopyRatio?}` + `output` |
| host→plugin | `render.video.request` | `render.video` | os mesmos pins/settings + `path{fps,durationSeconds,bitrate,format,codec,keyframes[]}` + `output` |
| host→plugin | `render.cancel` | `render.control` | `jobId` |
| plugin→host | `render.job.accepted` | — | `jobId`, `estimatedMs?` |
| plugin→host | `render.job.progress` | — | `jobId`, `phase`, `done`, `total`, `fraction`, `etaMs?` |
| plugin→host | `render.job.done` | — | `jobId`, `kind`, `sceneRevision`, `settingsHash`, `seed`, `frameIndex`, `exposureEv`, `outputs[]`, `stats` |
| plugin→host | `render.job.error` | — | `jobId`, `code`, `message`, `retryable` |

> **Forma canônica (C03/C04).** A tabela acima é a do `SCHEMAS.md §2`; `output` é o **pedido** e `outputs[]` é o
> **resultado**. Não há `output.path`/`format` singular no still. `render.settings.set` leva o `RenderSettings`
> completo de `SCHEMAS.md §1` (não um `{ "…": … }`). As regras de comportamento continuam sendo as desta spec.

Fases de progresso (nomes estáveis, para a UI não depender de strings):

```
queued → preparing → building_bvh → rendering → denoising → encoding → writing → done
```

> As capacidades `render.*` são **proposta desta spec**; o conjunto final de concessões e o número da versão do
> protocolo são decididos no F0.5 (arquitetura/protocolo). O estilo segue o existente (`scene.read`, `camera.write`).

Regras:

- `jobId` é gerado pelo host (ULID/UUID) e ecoado; um job por `RenderInstance` (o Enscape também serializa capturas:
  "Cannot start capture while other capture process is active").
- `render.job.progress` no máximo 10 Hz; `done` é terminal; `cancel` leva a `error cancelled`.
- Nada de imagem no frame: `outputs[]` traz `{path, kind: color|alpha|depth|objectId|materialId|exr|video, width,
  height, bytes, hash}`.
- O renderer pode rodar **headless** (`--headless`), como o Enscape (`r_headless`,
  `EnscapeAPI_InitializeHeadless`); a janela é opcional e só para preview
  (`Enscape_StartRenderingExternalWindow`, `NotifyExternalWindowResize`).

### 5.3 Estruturas (Rust, alinhadas ao contrato de cena existente)

```rust
// Forma conceitual; o fio canônico é camelCase em docs/render/SCHEMAS.md §1–§2.
pub struct RenderSettings {
    pub atmosphere: AtmosphereSettings, // SCHEMAS §1; modelo na SPEC-ATMOSFERA-V2 + COMPLEMENTO
    pub quality: Quality,               // draft | medium | high | ultra | capture (SCHEMAS §3)
    pub shadows: ShadowSettings,
    pub ground: GroundSettings,
    pub preview: PreviewSettings,       // sessão; não vai para o projeto
}

pub struct OutputSpec {                 // pedido (singular)
    pub dir: Option<String>,            // desktop; omitido no web
    pub basename: String,
    pub width: u32,                     // 320…8192, ≤ 64 MP
    pub height: u32,
    pub formats: Vec<StillFormat>,      // Png | Exr; ≥ 1
    pub samples: u32,                   // 0 = auto, ou 32/64/128/256
    pub alpha: bool,
    pub layers: Vec<Layer>,             // v1: vazio
}

pub struct CameraSpec {
    pub position: [f32; 3],
    pub target: [f32; 3],
    pub up: [f32; 3],
    pub projection: Projection,    // Perspective { fov_y_rad } | Orthographic { height_m }
    pub near: f32,
    pub far: f32,
}

pub struct StillRequest {
    pub job_id: String,
    pub scene_revision: u64,
    pub camera_rev: Option<u64>,
    pub camera: CameraSpec,
    pub settings_rev: Option<u64>,
    pub settings: RenderSettings,
    pub settings_hash: Option<String>,
    pub output: OutputSpec,        // singular no pedido
    pub deterministic: bool,       // default true
    pub seed: u32,                 // default 42
    pub deadline_ms: u32,          // default 300_000
}

pub struct VideoPath {
    pub fps: u32,
    pub duration_s: f32,
    pub keyframes: Vec<Keyframe>,  // t, position, look_at, fov_y_rad, easing
    pub bitrate: BitrateMode,      // Email | Web | BluRay | Maximum | Lossless
}

pub struct JobProgress {
    pub job_id: String,
    pub phase: Phase,
    pub done: u32,
    pub total: u32,
    pub fraction: f32,
    pub eta_ms: Option<u32>,
}
```

### 5.4 Máquina de estados do job

```
idle ──request──▶ queued ──▶ preparing ──▶ rendering ──▶ denoising ──▶ encoding ──▶ writing ──▶ done
                     │            │             │             │             │           │
                     └────────────┴─────────────┴─────────────┴─────────────┴───────────┴──▶ cancelled/error
```

- Um job ativo por vez no mesmo `RenderInstance` (evita concorrência de captura, como no Enscape).
- `done` só depois de `fsync`/fechamento do arquivo; `outputs[].hash` (BLAKE3) permite a UI deduplicar.
- Falha de escrita ⇒ `render.job.error{code:"io"}`; arquivos parciais são removidos e não entram em `outputs[]`
  (`done` nunca anuncia caminho inválido).

### 5.5 Mapa Enscape → Hestia

| Enscape (evidência) | Hestia (proposta) |
|---|---|
| `Begin/Update/EndUpdateWorld` + `UpdateCollection::applyChanges` | `scene.snapshot` / `scene.delta` com `baseRevision` (já existe) |
| `Entity`/`ModelEntity`/`ModelData`/`IndexedMesh` + usage count | `SceneEntity` + `SceneMesh` (com `hash` e `groups`) e cache por hash |
| `MaterialDataManager`/`TextureDataManager` | `SceneMaterial`/`SceneTexture` (já existe) |
| `LightManager` + IES/shadow maps | `SceneLight` + sombras no renderer |
| `ViewEntity`/`FavoriteViews`/`GetViewData` | `camera` da sessão + presets de câmera salvos no projeto |
| `r_captureResolution` + `r_captureOriginalRes` | `RenderSettings.width/height` explícitos, sem herdar do viewport |
| `r_screenshot*`, `Screenshot`, `LayeredAccumulator` | `render.still.request` + `outputs[]` (color/alpha/depth/ids) |
| `Panorama` + `PanoramaStitch` + `pa_*` | `render.panorama.request {width, stereo}` |
| `VideoPath` XML + `VideoEncoder` FFmpeg | `render.video.request {path, fps, bitrate}` + encoder no renderer |
| `EnscapeAPI_EncodePNG`/host memory RGBA8 | opcional: `render.still.request` com `output.format=png` e o renderer grava |
| `world` serializado + `_thumbnail.png` | cache de cena em disco + thumbnail do projeto (fora do protocolo) |

### 5.6 O que NÃO trazer do Enscape

- Vulkan/ReSTIR/NV denoiser como pré-requisito da v1 (o Hestia pode começar com raster PBR + sombras).
- O formato binário do mundo (cereal) e o XML de videopath **como formato público** do Hestia.
- Qualquer shader, LUT, textura ou asset.
- A ideia de "captura = comando de console": no Hestia o job é tipado no protocolo (mais seguro e testável).

---

## 6. Evidências

### 6.1 Comandos usados

```bash
# exports (nomes, ordinais, endereços)
rea inspect-native-exports /tmp/opencode/enscape/Enscape.Renderer.dll --json

# imports (quem o renderer carrega)
rea inspect-pe-imports /tmp/opencode/enscape/Enscape.Renderer.dll --json

# strings (nomes de classe, CVars, mensagens)
strings -n 6 Enscape.Renderer.dll > renderer.strings.txt
grep -n "r_screenshot\|pa_resolution\|rec_bitrateMode" renderer.strings.txt

# disassembly dos wrappers de captura (sem Ghidra)
objdump -d --start-address=0x18022a4b0 --stop-address=0x18022a700 Enscape.Renderer.dll
objdump -d --start-address=0x180228f80 --stop-address=0x180229210 Enscape.Renderer.dll

# leitura de literais em .rdata (VA -> file offset)
# .rdata: VMA 0x180e2d000, file off 0x00e2c400
python3 - <<'PY'
data=open('Enscape.Renderer.dll','rb').read()
def read(va,n=64):
    fo=0x00e2c400+(va-0x180e2d000); return data[fo:fo+n]
for va in (0x181557fc8,0x181557f98,0x181557f70,0x1815582c8,0x181557090):
    print(hex(va), read(va))
PY

# decompilação (Ghidra 12.2 via REA) — TMPDIR fora do tmpfs e sem elemento com ponto
export TMPDIR=/run/media/dennylson/HD_1TB/rea-tmp
export REA_GHIDRA_STARTUP_TIMEOUT_MS=1800000
export REA_GHIDRA_CHECKPOINT_DIR=$TMPDIR/checkpoint
rea decompile Enscape.Renderer.dll 0x18022a4b0 --provider ghidra --json \
    --snapshot /tmp/opencode/enscape/renderer.snapshot > capimage4.json
```

### 6.2 Literais lidos de `.rdata` (chave para o fluxo de captura)

| VA | Conteúdo | Uso |
|---|---|---|
| `0x181557fc8` | `r_screenshot ` (UTF-16) | prefixo do comando em `CaptureImage` |
| `0x181557e78` | `r_screenshot` (UTF-16) | comando em `CaptureImageToHostMemory` |
| `0x181557f98` | `parameter outputLayeredHostMemory is NULL` | validação do buffer |
| `0x181557148` | `The engine is not initialized` | engine nula/não inicializada (código 6) |
| `0x181557f70` | `Another capture is already running` | `CaptureController::isCapturing` |
| `0x181557e48` | `A capture command is already in progress` | status 5 |
| `0x1815582c8` | `There is no renderer window` | renderer nulo |
| `0x181557090` | `An unexpected error occurred!` | status genérico |

### 6.3 Trechos de disassembly (wrapper de still para arquivo)

```
18022a4b0  mov %rbx,0x8(%rsp) …            ; prólogo, sret em rcx
18022a4d6  mov %r9,%rsi                    ; 3º arg (callback de progresso)
18022a4d9  mov %rdx,%rbx                   ; IEnscape&
18022a4e2  mov %r8,%rdx                    ; caminho
18022a4ea  call 0x180216920                ; constrói wstring do caminho
18022a4f9  mov (%rbx),%rax
18022a4ff  call *0x80(%rax)                ; api.initialized()
18022a513  call *0x40(%rax)                ; api.renderer()
18022a6ca  lea 0x68(%rsp),%r8
18022a6cf  lea 0x181557fc8,%rdx            ; L"r_screenshot "
18022a6db  call 0x18022b240                ; concatena comando + caminho
18022a6fe  call *0xb0(%rax)                ; executeConsoleCommand(cmd,false,true)
18022a70c  cmp $0x5,%eax                   ; 5 => "A capture command is already in progress"
```

```
1806a4820  Enscape_ExecuteConsoleCommand:
1806a4841  call *0x80(%rax)               ; initialized
1806a486a  jmp  *0xb0(%rax)               ; mesmo slot usado pela captura
```

```
180228fa7  mov %r8,%rbp                    ; outputLayeredHostMemory
180228fb0  test %r8,%r8
180228fb5  movl $0x3,(%rcx)                ; erro 3
180228fcd  … 0x181557f98                   ; "parameter outputLayeredHostMemory is NULL"
1802290e7  mov %rbp,0x1ab0(%rax)           ; renderer->outputLayeredHostMemory = buffer
180229102  call *0xb0(%rax)                ; executeConsoleCommand(L"r_screenshot",true,true)
```

### 6.4 Strings citadas (arquivo `renderer.strings.txt`)

| Linha | Conteúdo |
|---|---|
| 242242–242249 | `WorldDataManager::loadWorldData`, `prepareWorldData`, `saveWorldData`, `_thumbnail.png`, `Exporting web standalone...` |
| 242269–242276 | canais salvos do mundo (`ModelEntity`, `ModelData`, `Light`, `Material`, `FavoriteViews`, `PlaceholderGeometry`, `PlaceholderInstances`, `SectionPlanes`) |
| 242277–242303 | `World::createModelFromGeometry2`, `createModelFromRPCData`, `UpdateCollection<...>::applyChanges`, usage count |
| 246555 | `Unable to enable FSR: not compatible with headless rendering` |
| 251126 | `VideoEncoder: The captured frame is not in the expected resolution.` |
| 251133–251147 | alvos e shaders de `Panorama` |
| 251448–251449 | `Scene transfer PBO`, `Video capture saving frames.` |
| 251465–251478 | esquema `VideoPath`/`Keyframe` |
| 251518–251526 | logs de `CaptureController::startCapturing/finishCapturing`, `BatchScreenshot` |
| 252860–252861 | `r_showCaptureSafeFrame` |
| 252887–252894 | `r_captureOriginalRes`, `r_screenshotRawHdr`, `r_captureResolution` |
| 252905–252909 | `r_screenshotLayered`, `...DepthRange`, `...AntiAliasing` |
| 253073 | `r_captureRecacheFrames` |
| 253180–253181 | `r_flushAfterCaptureTrace` |
| 253466/253475 | `r_rtSunShadowsRayMultCapture` + "Ray count multiplier for captures" |
| 253773–253777 | passes de captura para stills (ReSTIR/GI) |
| 254038–254069 | `rec_savePath`, `rec_fps`, `rec_bitrateMode` (Email…Lossless) |
| 254090–254105 | `pa_pixelCopyRatio`, `pa_start`, `pa_stop`, `pa_stereo`, `pa_resolution` |
| 259165–259168, 259184 | exports `EnscapeAPI_Capture*`, `EnscapeAPI_EncodePNG` |

### 6.5 Decompilação (Ghidra) — o que foi feito

Tentativa 1: prazo de import padrão (330 s) estourou (DLL de 28 MB, C++ com RTTI pesado).
Tentativa 2: o Ghidra morreu antes do bridge (`Ghidra exited before bridge startup`); o projeto estava em `/tmp`, que é
**tmpfs de 3,8 GB** nesta máquina e ficou sem espaço (`Unable to write to stream …/ghidra.log`).
Tentativa 3 (bem-sucedida): `TMPDIR` movido para o HD — **sem componente de diretório iniciado por ponto**, porque o REA
cai de volta para `/tmp` nesse caso (comportamento documentado em `ghidraSessionRoot`):

```bash
export TMPDIR=/run/media/dennylson/HD_1TB/rea-tmp
export REA_GHIDRA_STARTUP_TIMEOUT_MS=1800000
export REA_GHIDRA_CHECKPOINT_DIR=/run/media/dennylson/HD_1TB/rea-tmp/checkpoint
rea decompile Enscape.Renderer.dll 0x18022a4b0 --provider ghidra --json \
    --snapshot /tmp/opencode/enscape/renderer.snapshot > capimage4.json
```

Resultado: `capimage4.json` (12,6 KB), pseudocódigo em §2.6. Com o checkpoint gravado, a segunda função
(`EnscapeAPI_CaptureImageToHostMemory`, `0x180228f80`) saiu em poucos minutos (`capmem.json`). As conclusões de §2.3
**não dependem** da decompilação: vêm de CVars, strings, literais e disassembly reproduzíveis com os comandos de §6.1.

---

## 7. Lacunas e riscos

> **Atualização F0.22.** As lacunas 1–11 abaixo são de análise do Enscape e **não bloqueiam o Hestia**: o contrato de
> captura foi congelado em `docs/render/SCHEMAS.md §2` e o comportamento em §5. As que afetam o produto (formato de
> panorama, GOP/bitrate, ICC/tonemap) estão cobertas por `PROTOCOLO §3.7/§3.8` e `SPEC-COLOR-MANAGEMENT`. A cena de
> referência é `REF-praca-v1.json` (nunca `.hip`).

| # | Lacuna/risco | Impacto | Como fechar |
|---|---|---|---|
| 1 | Transporte CAD↔host (`Enscape.Remote`/`Cad.Remote`) não analisado | Não sabemos se o host recebe snapshot completo, deltas ou stream por frame | Analisar `Enscape.Cad.Remote.dll`/`Enscape.Remote.dll` do pacote (fora do renderer) |
| 2 | Layout binário do mundo cereal/standalone | Impede ler/escrever cena no formato do Enscape | Decompilar `WorldDataManager::saveWorldData` e os bindings cereal |
| 3 | Campos exatos de `CameraParamsAPI` | Podemos divergir em ortho/fov/roll | Decompilar `GetCameraParams`/`SetCameraParams` e o struct em `.rdata` |
| 4 | Formato final de panorama e se usa passes de captura | Pode haver diferença visual entre still e panorama | Rodar Enscape (Windows/Wine) e comparar; ou decompilar `Panorama::start` |
| 5 | Codec/GOP por `bitrateMode` | Bitrate/qualidade do vídeo do Hestia não será igual | Instrumentar `VideoEncoder::initializeCompressed` |
| 6 | Quem grava EXR/JPEG no caminho de memória do host | Pode duplicar encoders no Hestia | Ler `Enscape.OpenExr.dll`/`Enscape.RendererApi.dll` |
| 7 | Captura concorrente/bloqueio do loop | Risco de travar a UI se o nosso job bloquear | Medir no protótipo; adotar fila de 1 job |
| 8 | CVars sem dono confirmado (ex.: a linha `4: Capture`) | Descrição pode pertencer a outro CVar | Decompilar o registro de CVars (`CVarRegistry`) |
| 9 | `r_captureResolution` default e limites de GPU | Pode gerar 4K/8K inviável em iGPU | Testar com GPU real; impor limite no job |
| 10 | Perfil ICC/tonemap do PNG | Cor pode divergir do Enscape | Seguir o ICC sRGB e documentar o pipeline linear→sRGB do Hestia |
| 11 | Virtual texturing/streaming de texturas | Cena grande estoura VRAM sem residência por mip | v1: orçamento de textura + downscale; v2: streaming por mip |

**Riscos de engenharia para o Hestia**

- **R1 — Inverter a fonte.** Se o still for gerado a partir do canvas do viewport, perdemos a qualidade e repetimos o
  erro que o Enscape não comete. O job de still deve re-renderizar a cena na resolução pedida.
- **R2 — Protocolo com pixels.** O protocolo 1.1 proíbe imagem como sincronização; o resultado deve ser arquivo.
- **R3 — Concorrência.** O Enscape serializa capturas; o Hestia deve ter fila e `cancel` determinístico.
- **R4 — Headless sem upscaler.** Em headless, o Enscape desliga FSR; o nosso renderer deve funcionar sem upscaler e
  sem janela.
- **R5 — Determinismo de vídeo.** Spline + fps + exposição automática podem gerar flicker; fixar exposição por job e
  usar acumulação temporal explícita.
