# SPEC-ASSETS-TEXTURAS-STREAMING — assets, texturas e streaming no Enscape 4.21.0.1088

**Task:** F0.24 · **Data:** 2026-11-21 · **Branch:** `feat/render-enscape-like` (HEAD `be360461`)
**Produto analisado:** Enscape 4.21.0.1088 (`Enscape-4.21.0.1088.exe`, SHA-256 `df339605…cfa6`)
**Método:** descompressão local do pacote Solid (formato de `SHADER-CODEC.md` §1: registro `[616 B header][payload]`), extração **seletiva** de 12 DLLs, 33 `.glsl`, 1 JSON e 1 XML para um diretório de trabalho fora do repositório, e leitura estática (`strings`) — **sem Ghidra**.
**Escopo:** caminho de asset/textura do Enscape — descoberta, import, decode, compressão, upload, mips, streaming, bindless, cache — e o mapa para o Hestia.
**Não-escopo:** código de produção do Hestia (nada foi alterado), cópia de assets/shaders.

> **Convenção de citação.** `renderer.strings.txt:LINHA` = linha do dump `strings -n 5 Enscape.Renderer.dll` (91.492 linhas). `arq.glsl:LINHA` = linha do shader **decodificado** (`+0x0A`, `SHADER-CODEC.md` §4). `<dll>.strings.txt:LINHA` idem para os DLLs do host. **[C]** confirmado · **[I]** inferido · **[?]** desconhecido.

> **Nota sobre artefatos.** O diretório `/run/media/dennylson/HD_1TB/enscape-artifacts/` (reextração da F0.25) **ainda não existia** ao longo desta task. Para não bloquear a análise, o pacote Solid foi descomprimido de forma independente em `/run/media/dennylson/HD_1TB/f024-work/` (fora do repositório) com o parser de `SHADER-CODEC.md` §1 — 2.710 registros, mesmos tamanhos do `INVENTARIO.md`. Nada foi copiado para o repositório.

---

## Resumo executivo

1. **A textura entra pela cena, como caminho de arquivo.** O renderer não tem catálogo próprio de material: `TextureLoader::GetFullPathOrErrorTexture` resolve o caminho e devolve `TextureDataManager::ErrorTexture` quando falha (`renderer.strings.txt:73125`, `:64292`, `:73127`). **[C]**
2. **Dois caches, não um.** Em memória, `SceneTextureCache::put(MaterialTextureRequest, CacheEntry)`; em disco, `Cache/Textures/{:016x}.ktx2`, com persistência opcional (`:88200`, `:70434-70435`, `:73791`, `:74066`). **[C]**
3. **KTX2 é o formato de distribuição e de export**, com transcoder Basis Universal embutido (ETC1S/UASTC, Zstd) (`:51854`, `:51775-51777`, `:74038-74039`). **[C]** contêiner/codec; **[I]** que os 27 assets sejam todos Basis.
4. **A compressão de upload é uma política de três estados** — sem compressão, DXT1/BC1 ou BC7 — (`m_compressAlbedo`, `:74040-74041`) e **quem escolhe o formato é o loader**, não o material (`getRequestedTexturesFormatResolution`, `:70426`). **[C]**
5. **Decode, compressão e upload são assíncronos**, com pool limitado e downscale antes do upload (`AsyncTextureLoadManagerNextGen`, `:70553-70568`). **[C]**
6. **Streaming é residência de mip por textura**, não por material nem por triângulo: `residentBaseMipLevel` + `mipFade` por textura (`SceneTextureMipInfo_Interface.glsl:54-57`; `BindlessTexturing.glsl:196`). **[C]**
7. **O pedido de mip nasce por cluster de triângulo**, com densidade de texels, penalidade de anisotropia (até 8×), bias e `atomicMin` por textura; ~10 átomos por cluster (2 faces × 5 slots) (`CullTriangleMipRequestEstimation.glsl:1265-1270`, `:1307-1332`). **[C]**
8. **O orçamento é explícito e multi-frame**: memória livre menos margem em MB, dois algoritmos (greedy / protótipo de dois eixos), limite de mudanças por frame e fade de mip (`:74060-74079`). **[C]**
9. **Eviction normal é "engrossar o mip"**; despejo de verdade só em notificação de pouca memória. Não há LRU de textura (ao contrário do BVH) (`:70369`, `:70495-70497`). **[I]**
10. **Bindless é um sampler + `texture2D[]` com `nonuniformEXT`** e 5 handles por material em `std430` (`BindlessTexturing.glsl:144-168`; `ModelTexturing.glsl:717-724`). **[C]**
11. **Para o Hestia, quase nada muda na v1**: o contrato já é content-addressed (BLAKE3), tem limites e fallback; o que falta é KTX2 (já previsto para v2), orçamento de textura no `OrcamentoVram` e streaming de mip no renderer Rust. **[I]**
12. **O que não vale copiar**: 5 slots fixos, array bindless único com buckets, `residentBaseMipLevel` ambíguo, três catálogos, cache hexadecimal, dois budgeters e o clamp fixo em 7 mips (§9). **[I]**

---

## 1. Pipeline

### 1.1 Visão de ponta a ponta

```
CAD / projeto                         produto (instalado)                cloud (asset library)
   │ material.texture[slot].path          │ SystemData/Textures/**            │ AssetDeployment.Adapter
   ▼                                      ▼                                   ▼
MaterialTextureRequest  ───────► TextureDataManager (dedup por caminho) ◄── download/import
   │                                      │
   │                                      ▼
   │                            TextureLoader::GetFullPathOrErrorTexture
   │                                      │  (não existe → ErrorTexture)
   │                                      ▼
   │                            ImageLoader (PNG/JPEG/TGA/DDS/EXR/KTX2)
   │                                      │  KTX2 → transcoder BasisU
   │                                      ▼
   │                            detail::compressTextureData (BC1/BC7/none)
   │                                      │
   │                            AsyncTextureLoadManagerNextGen (thread de load)
   │                                      │  format & scale manipulations (downscale)
   │                                      ▼
   │                            uploadTextureData → VkImage (+ mips)
   │                                      │
   └──────────────► SceneTextureManagement* ──► SceneTextures[] (bindless)
                          ▲    │
                          │    └─► LOD feedback (por triângulo) → budgeter → residentBaseMipLevel
                          └──────── SceneTextureCache (memória + Cache/Textures)
```

Cada seta tem símbolo correspondente nas seções seguintes. A **ordem** é deduzida dos nomes de função/estado, não de decompilação (mesma ressalva do `INVENTARIO.md` L3).

### 1.2 Descoberta e resolução

| Etapa | Evidência | Confiança |
|---|---|---|
| A cena do CAD entrega **caminho de arquivo por slot**; o loader recebe o caminho e devolve a textura ou o *error texture*. Não há evidência de varredura de diretório em busca de texturas. | `TextureLoader::GetFullPathOrErrorTexture`, `getTextureFromFile` — `renderer.strings.txt:73127-73128` | **[C]** para a API; **[I]** para a ausência de varredura |
| Textura inexistente é erro **logado e substituído**, não fatal: "Texture loading - does not exist: " (`:73125`); o fallback é a textura de erro do gerenciador (`TextureDataManager::ErrorTexture`, `:64292`) e o material de erro `Enscape/Standard/invalidMaterial.png` (`:64317`) | `renderer.strings.txt:73125`, `:64292`, `:64317` | **[C]** |
| Dedup em memória por textura já carregada: `findTextureIfLoaded` antes de `loadTextureIntoLoader` | `renderer.strings.txt:64288-64289` | **[C]** |
| Recarga quando a textura existe **sem mipmaps** e o pedido exige mipmaps: "' already loaded but without mipmaps, reloading with mipmaps." | `renderer.strings.txt:64290` | **[C]** |
| Textura de erro própria do `TextureDataManager` (`ErrorTexture`) | `renderer.strings.txt:64292` | **[C]** |
| Assets do produto são resolvidos por um **diretório de texturas** (`TEXTURE_DIR`) relativo a `SystemData`; o overlay customizado usa "Texture Path, relative to TEXTURE_DIR" | `renderer.strings.txt:73789`, `:74002` | **[C]** |
| Conjuntos de textura do **modo artístico** vêm de um catálogo JSON embarcado (`TextureSets.json`) com `name`/`hatchVegetation`/`textures[{path,scale,rotationOffset}]` | `TextureSets.json:1-40`; `renderer.strings.txt:68672-68681`, `:75171` | **[C]** |

### 1.3 Download / import (fora do renderer)

O renderer nativo **não fala HTTP**. A camada de aquisição é o host .NET:

| Peça | Evidência | Papel |
|---|---|---|
| `Enscape.AssetDeployment.Adapter` | `Enscape.AssetDeployment.Adapter.strings.txt` (`GetAssetsAsync`, `RequestDownloadUrlsAsync`, `DownloadAsync`, `DownloadRenderDataAsync`, `RequestAssetUploadAsync`, `CompleteAssetUploadAsync`, `ValidateCurrentFormatVersionAsync`) | catálogo + URLs assinadas + download do *render data* do asset |
| Metadados por asset | idem (`AssetId`, `AssetGroup`, `ContentProviderGuid`, `ThumbnailDownloadUrl`, `ReleasedEnscapeVersion`, `ProjectFormatVersion`, `ClientVersion`) | versionamento por `ProjectFormatVersion`/`ClientVersion` |
| `Enscape.CustomAssetEditor` | `Enscape.CustomAssetEditor.strings.txt` (`ImportFileAsync`, `ImportModelCommand`, `ImportMaterialCommand`, `ExportAssetAsync`, `BatchImportWindow`, `Categories.*`, `ConflictResolution.*`) | import/export local de assets e materiais, com resolução de conflito e categorias |
| `Enscape.AssetEditing.AssetConversion` / `.Gltf` | DLLs presentes no pacote (`install.xml`) + `AssetConverterglTF.exe` | conversão de modelo para o formato interno |

Ou seja: **download/import é responsabilidade do host**; o renderer só vê um caminho local já materializado. Essa separação é a mesma do `RendererApi`/`SceneModel` documentada no `INVENTARIO.md` §1.5. **[C]** para as APIs, **[I]** para o fluxo exato host→disco.

### 1.4 Decode

| Entrada | Caminho | Evidência |
|---|---|---|
| PNG / JPEG / TGA / outros | FreeImage via `TextureUtils::handleFreeImageError`; `libpng`/`jpeg` no host | `renderer.strings.txt:71841-71842`; `INVENTARIO.md` §1.4 |
| DDS | `TextureLoader::getDDSTextureFromImageLoader`, `ImageLoader::saveDDS`, `Failed to decode DDS`, `bc7decomp::unpack_bc7()` | `renderer.strings.txt:73126`, `:73607-73624` |
| KTX2 | `readEncryptedImage`/`[KTX2]` + transcoder **Basis Universal** embutido (`basist::basisu_transcoder_init`) | `renderer.strings.txt:73625-73626`, `:51854` |
| EXR/HDR | `OpenEXR`/`OpenImageIO` no host (`INVENTARIO.md` §1.4); no renderer, `convertHDRtoLDR` antes de comprimir | `renderer.strings.txt:73565` |
| Só-comprimido | `ImageLoader::uncompressDataIfOnlyCompressed` — pede "UASTC texture data decompression requested" quando o arquivo só tem blocos comprimidos | `renderer.strings.txt:73604-73605` |

O KTX2 não é "carregado como está": o renderer inicializa o transcoder BasisU (`renderer.strings.txt:51854`) e transcode para o formato de GPU escolhido. Os erros de transcode aparecem como "Transcoding failed to ASTC HDR on slice %u!" / "Transcoding failed to BC7 on slice %u!" (`:51861-51862`). **[C]**

### 1.5 Compressão e upload

| Fato | Evidência |
|---|---|
| Política de compressão de textura de material é um **setting**: `m_compressAlbedo` — "0 - no compression, 1 - RGB-DXT1 compression, 2 - BC7" | `renderer.strings.txt:74040-74041` |
| BC7 pode não existir no dispositivo: "Texture compression BC7 not available" | `renderer.strings.txt:64287` |
| A compressão real é `detail::compressTextureData`; formato não suportado → "Compression not implemented for format: {}" | `renderer.strings.txt:73131-73132` |
| O loader **decide formato e resolução** antes do upload (`getRequestedTexturesFormatResolution`) e avisa quando não há formato comprimido compatível | `renderer.strings.txt:70426`, `:70402` |
| Se o cache não tem a versão comprimida, cai para a fonte: "[TextureCache] … could not be loaded (…), falling back to source …" | `renderer.strings.txt:70400` |
| O upload é assíncrono, em thread própria, com limite de threads ocupadas (`waitForAvailableLoadingThread`; "Active texture load wait time exceeded!") | `renderer.strings.txt:70553-70554` |
| Antes do upload há manipulação de formato/escala (`applyTextureTaskFormatAndScaleManipulations`, "Downscaled texture: ") | `renderer.strings.txt:70556-70557` |
| Upload usa o alocador VMA (`vma map memory failed`, tag `TextureUpload`) | `renderer.strings.txt:70566-70568` |
| Se a fonte tem menos mips que o alvo, os mips faltantes não são inventados: "Source texture has less mip levels then target texture, skipping" | `renderer.strings.txt:70565` |

### 1.6 Mips

- O pedido de mip é **por textura**, alimentado por um passe de **estimativa por triângulo/cluster** (`CullTriangleMipRequestEstimation.glsl`), e o estado residente é um **deslocamento de base**: `residentBaseMipLevel` + `mipFade` (`SceneTextureMipInfo_Interface.glsl:54-57`; `BindlessTexturing.glsl:137-139`). **[C]**
- O LOD de amostragem é deslocado: `sourceLod = lod + residentBaseMipLevel` (`BindlessTexturing.glsl:196`). A leitura coerente com isso **e** com o setting de carga inicial ("upload only mips N..last", `renderer.strings.txt:74062-74063`) é que o objeto GPU guarda só a sub-cadeia a partir da base, e o shader indexa **dentro** dela. Mudar a base, portanto, exige re-upload parcial — o que é confirmado por `m_textureStreamingMaxMipChangesPerFrame` falar em "base-mip changes/**texture reloads**" (`renderer.strings.txt:74060-74061`). **[C]** para a fórmula e o setting; **[I]** forte para a consequência.
- O passe de estimativa **limita o pedido a `[0, MIP_TAIL_START]`** com `MIP_TAIL_START = 7` (`CullTriangleMipRequestEstimation.glsl:1250-1251`, `:1270`). Interpretação: pedidos mais grosseiros que o mip 7 caem no "mip tail" e não são individualizados. **[C]** código, **[I]** intenção.
- Se a GPU não informa o início do mip tail, há fallback explícito (`m_textureStreamingMipTailStartFallback`, `renderer.strings.txt:74024`). **[C]**

---

## 2. Formatos e compressão

### 2.1 O que entra

| Formato | Onde aparece | Uso |
|---|---|---|
| PNG | `install.xml` (273 no pacote; `INVENTARIO.md` §1.2) | texturas do produto, UI, máscaras, fallback |
| JPEG | `jpeg`/`turbojpeg` no host; catálogo do Hestia também usa | fotos de material |
| TGA | `Enscape/gradient.tga` | utilitário |
| DDS | `ltc_amp64.dds`, `ltc_mat64.dds` (+`fp16`); `TextureLoader::getDDSTextureFromImageLoader` | LUTs e texturas já comprimidas |
| KTX2 | 27 no pacote (`weather.ktx2`, `grass.ktx2`, `nightsky.ktx2`, `Horizons/*.ktx2`, `moonTexture.ktx2`…) | céu, vegetação, horizonte; **formato de export** de textura do produto |
| `.raw` | LUTs de atmosfera | dados brutos, sem header de imagem |
| EXR/HDR | só como entrada/saída de ferramenta (`INVENTARIO.md` §2.4) | IBL, captura |

Fonte: `install.xml` (contagem por extensão), `INVENTARIO.md` §1.2/§2.3, `renderer.strings.txt:64159-64359`, `:68090-68427`.

### 2.2 Compressão em repouso (arquivo)

- **KTX2 é o contêiner de escolha para distribuição**: os 27 `.ktx2` usam o contêiner KTX2, e o pacote traz o encoder/transcoder **Basis Universal** (ETC1S/UASTC) com supercompressão **Zstd** — **[C]** para o contêiner e o codec presente; **[I]** para todos os 27 serem Basis — o encoder embutido expõe "KTX2 UASTC supercompression: %u", "KTX2 Zstd supercompression level: %i", "KTX2 sRGB transfer func: %u" (`renderer.strings.txt:51775-51777`).
- Exportação de textura do produto usa o mesmo caminho: `m_ktx2Export` — "If enabled, textures will be supercompressed using Basis Universal library" — e `m_ktx2ExportBumpEnabled` inclui o slot de bump (`renderer.strings.txt:74038-74039`, `:74028-74029`). **[C]**
- DDS é lido como arquivo já comprimido (BC1/BC5/BC7) ou half/float RGBA; o suporte é estreito por desenho ("only supports RGBA/BGRA 32bpp, RGBA HALF float, or RGBA FLOAT", `renderer.strings.txt:52069`). **[C]**

### 2.3 Compressão em runtime (upload)

| Alvo | Quando | Evidência |
|---|---|---|
| **Sem compressão** | `m_compressAlbedo = 0`; formatos que não têm BC disponível | `renderer.strings.txt:74040` |
| **BC1 / DXT1 ("RGB-DXT1")** | `m_compressAlbedo = 1` — opção barata para albedo opaco | idem |
| **BC7** | `m_compressAlbedo = 2`; padrão de qualidade quando o dispositivo suporta | idem + `:64287` |
| **BC7/ASTC/ETC via transcoder** | KTX2 com UASTC/ETC1S → bloco nativo da GPU no upload | `:51861-51862`, `:51909-51911` |
| **ASTC HDR** | KTX2 HDR (céu/IBL) em GPUs ASTC | `:51787-51788`, `:51861` |

O formato efetivo não é fixo no shader: `getRequestedTexturesFormatResolution` combina o pedido do material com o que o dispositivo aceita (`renderer.strings.txt:70426`, `:70402`). **O material não declara BC1/BC7** — quem declara é o loader. **[C]**

Detalhe útil para o Hestia: quando o dispositivo **não** tem BC7, o Enscape degrada (mensagem em `:64287`) em vez de falhar. **[C]** para o comportamento, **[?]** para a ordem exata de fallback (BC7→BC1→RGBA8 não está em string).

### 2.4 Anisotropia e filtragem

| Item | Evidência |
|---|---|
| Anisotropia máxima configurável por textura de cena: `r_sceneTextureMaxAnisotropy` — "Maximum anisotropy used for …" | `renderer.strings.txt:75027-75028` |
| A **estimativa de mip** usa `MAX_ANISOTROPY = 8.0` e penaliza o LOD por `log2(clamp(1/|N·V|,1,8))` | `CullTriangleMipRequestEstimation.glsl:1258-1260`, `:1303` |
| Filtragem de material é a do sampler único (`Sampler LinearClampToEdge`, `Sampler LinearRepeat`, `Sampler NearestClampToEdge`, `Sampler NearestRepeat` estão registrados em `renderer.strings.txt:71853-71860`) | `BindlessTexturing.glsl:145`, `:168` |
| Existem dois filtros bicúbicos prontos, usados em passes específicos (panorama/upscale), **não** no material: Catmull-Rom 9 taps e B-spline/Catmull-Rom 4 taps | `TextureFiltering.glsl:16-44`, `:54-74` |
| Viés global de LOD: `r_textureLodBias` (nome em `:74481`; descrição próxima — "Offsetting the texture mip level. Makes textures appear sharper" em `:74474`, pareamento aproximado porque o bloco de CVars não é estritamente alternado, `INVENTARIO.md` §3) | `renderer.strings.txt:74481`, `:74474` |

## 3. Streaming e residência

### 3.1 Unidade de residência

| Fato | Evidência | Confiança |
|---|---|---|
| A residência é **por textura de cena** (uma entrada por textura única), não por material nem por triângulo. Cada material referencia até 5 texturas por `uint` em `TextureHandles` (`5 × materialIndex + slot`). | `ModelTexturing.glsl:717-724`, `:163-169` | **[C]** |
| O estado por textura é **2 campos**: `residentBaseMipLevel` (uint) e `mipFade` (float), em `sceneTextureMipInfos[]`. | `SceneTextureMipInfo_Interface.glsl:54-57`; `BindlessTexturing.glsl:154-159` | **[C]** |
| Cada textura tem dimensão original guardada em GPU (`SceneTextureOriginalDimensions`, `uvec2` por textura) para a estimativa de LOD. | `CullTriangleMipRequestEstimation.glsl:1213-1216`, `:1314` | **[C]** |
| Os pedidos de LOD vivem em **um `uint` por textura** (`SceneTextureLODRequests`), agregados por `atomicMin`. | `BindlessTexturing.glsl:147-152`, `:198`; `CullTriangleMipRequestEstimation.glsl:1234-1237`, `:1327` | **[C]** |
| Há um segundo buffer de residência, separado, para texturas usadas por **shadow maps** (`SceneTextureShadowResidency`, um `uint` por textura usado como flag 0/1). | `BindlessTexturing.glsl:161-166`, `:201` | **[C]** |

### 3.2 Como o pedido nasce (por triângulo/cluster)

O passe `CullTriangleMipRequestEstimation.glsl` é um compute que percorre **clusters de triângulos** e, para cada cluster, as **duas faces** (frente/verso) e os **5 slots** de textura (`CullTriangleMipRequestEstimation.glsl:1249`, `:1307-1313`). Para cada textura:

```
texSize        = max(originalDim.x, originalDim.y)                 // :1265-1266
texelsNoMundo  = worldUvLength * texSize * texelDensity            // :1267-1268, :1323-1325
texelsPorPixel = texelsNoMundo / pixelsPorUnidadeDeMundo           // :1268
mip            = log2(texelsPorPixel) - penalidadeAniso            // :1268
mip            = clamp(floor(mip) + bias, 0, MIP_TAIL_START)       // :1269-1270
atomicMin(lodRequests[textureIndex], mip)                          // :1327
```

- `pixelsPorUnidadeDeMundo` = `(escalaProjeção × alturaViewport) / max(|z_view|, 1e-3)` — isto é, a densidade de pixels por metro naquele ponto (`:1297-1298`).
- `penalidadeAniso = log2(clamp(1/|N·V|, 1, MAX_ANISOTROPY))`, com `MAX_ANISOTROPY = 8.0` (`:1258-1260`, `:1303`). É a compensação clássica de anisotropia: quanto mais rasante, mais fino o mip pedido.
- O peso por cluster é limitado (`AVG_WEIGHT_CLAMP = 1024`, `:1305`) e, quando `ESTIMATE_AVERAGE_MIP = 1`, três `atomicAdd` acumulam `mip·peso`, `peso` e contagem — a base do "mip médio" usado pelo budgeter em modo protótipo (`:1262`, `:1330-1332`).
- **Não há prioridade explícita por material** (nada como "importance" no shader). A única ordenação é a do budgeter (§3.4). **[C]** para a ausência no código analisado.

### 3.3 Feedback: GPU → CPU

| Fato | Evidência |
|---|---|
| O buffer de pedidos é lido de volta com **anel** de readbacks; se o anel enche, novos pedidos não são enfileirados ("Stalled LOD request readbacks, ring depth reached N"). | `renderer.strings.txt:70388` |
| Nomes dos buffers de readback por textura: `lodRequestsPerTextureReadback`, `shadowResidencyReadback`, `lodAvgAccumReadback`; há também `lodRequestValidationBuffer`. | `renderer.strings.txt:70383`, `:70389-70392` |
| O pós-processamento do frame transforma pedidos em mudanças de base mip: `SceneTextureManagementNextGen::postUpdate`. | `renderer.strings.txt:70384` |
| Existe validação cruzada opcional entre a estimativa e o acesso real (`m_lodRequestEstimationValidation` — "Validate LOD Request estimation against materialtexturebinding access"). | `renderer.strings.txt:74018-74019` |
| Máscaras de sombra podem ser **fixadas no mip mais grosseiro** por N frames após escreverem o shadow map (`m_shadowMaskResidencyFrames`). | `renderer.strings.txt:74020-74021` |
| Sombras podem ser excluídas do streaming (`m_textureStreamingMaskShadowMode` = 1). | `renderer.strings.txt:74070-74071` |

### 3.4 Orçamento

| Peça | Evidência |
|---|---|
| Orçamento = memória de GPU **disponível menos margem** (`m_textureStreamingMemorySafetyMarginMB`); pode ser sobrescrito em debug (`m_textureStreamingAvailableMemoryOverrideMB`). | `renderer.strings.txt:74074-74079` |
| Dois algoritmos: `m_textureStreamingBudgetMode` = 0 "greedy byte-gain heap", 1 "prototype two-axis (average mip + access count)". | `renderer.strings.txt:74068-74069` |
| Peso entre acesso e ganho de bytes: `m_streamingBudgetAccessWeight`. | `renderer.strings.txt:74072-74073` |
| Implementações: `TextureMipBudgeter::ComputePrototypeBudget`, `detail::reduceMipsUntilWithinBudget`, `mipRequestBudgetingGreedy`, `reserveMemoryAndAdjustQualityIfRequired`. | `renderer.strings.txt:70369-70375`, `:70393-70398` |
| Mensagens de resultado: "budget met using average mips", "budget met by reducing mips", "budget could not be met: budget … cost …", "Mip request budgeting reduced the mip requests of N textures (available: …, safety margin: …)". | `renderer.strings.txt:70370-70375`, `:70394-70395` |
| Nível de qualidade global sobe/desce conforme a pressão: "Increased scene texture quality level to …" / "Reduced …". | `renderer.strings.txt:70410-70411` |
| Orçamento é **multi-frame**: suavização de pedidos (`m_streamingSmoothingFrames`), limite de mudanças de base por frame (`m_textureStreamingMaxMipChangesPerFrame`). | `renderer.strings.txt:74030-74031`, `:74060-74061` |
| `m_textureStreamingBudgeting` desliga tudo e usa o feedback cru; `m_textureStreaming` liga/desliga o streaming. | `renderer.strings.txt:74032-74033`, `:74076-74077` |
| GI difusa pode ou não dirigir pedidos de mip (`m_textureStreamingDiffuseGiLodRequests`; a descrição explica que bounces pedem mips grossos). | `renderer.strings.txt:74080-74081` |

### 3.5 Transições (fade) e carga inicial

| Fato | Evidência |
|---|---|
| Trocar a base mip **recarrega** a sub-cadeia ("base-mip changes/texture reloads"); no shader, o LOD efetivo é `lod + residentBaseMipLevel` e o `mipFade` injeta viés para suavizar o "pop" durante a troca. | `BindlessTexturing.glsl:196`, `:214-216`, `:244-260`; `renderer.strings.txt:74060-74061` |
| Duração do fade em segundos (`m_textureStreamingMipFadeSeconds`), saltos máximos suavizados (`m_textureStreamingMaxMipFadeLevels`); 0 desliga o fade e faz downgrades recarregarem imediatamente. | `renderer.strings.txt:74058-74059`, `:74064-74065` |
| Carga inicial pode subir só `mips N..último` (`m_textureStreamingInitialBaseMipLevel`); 0 sobe a cadeia inteira. | `renderer.strings.txt:74062-74063` |

### 3.6 Limites, downscale e eviction

| Mecanismo | Evidência |
|---|---|
| Teto de texturas de cena: "Reached limit of N allowed scene textures, M request(s) ignored". O valor de N é runtime (não encontrado como constante). | `renderer.strings.txt:70420-70421` |
| Texturas de cena são alocadas em **array com camadas overallocadas** (`r_textureArrayOverallocation`); se a alocação falha, há retry **sem** overallocation. | `renderer.strings.txt:75059-75060`, `:71896-71897` |
| Resolução base cresce com a memória de GPU: `r_baseTextureBaseResolutionExponent` default **9 = 512**; `r_forceTextureBaseResolutionExponent` força um valor. | `renderer.strings.txt:75051-75052`, `:75061-75062` |
| Downscale quando a resolução requerida fica abaixo do limiar (`r_textureDownscaleThreshold`); o cálculo é `calculateCappedResolution` ("Texture will be downscaled: … - cat(…) from …"). | `renderer.strings.txt:75049-75050`, `:70414-70415` |
| Tamanho máximo de lado: `r_sceneTextureMaxSize`. | `renderer.strings.txt:75037` |
| **Eviction não é despejo**: o caminho normal é **aumentar a base mip** (`reduceMipsUntilWithinBudget`). Despejo real acontece via notificação de pouca memória (`LowMemoryHandler::onLowMemory`, "Received low memory notification"). **[I]** | `renderer.strings.txt:70369`, `:70495-70497` |
| Não foi encontrada uma LRU explícita de texturas por bytes (como existe para BVH). O que existe é orçamento por mip + realocação de array. **[?]** | busca por `evict`/`resident` em `renderer.strings.txt` só acha BVH/Aftermath e o streaming |
| Cache em disco é opcional e persistente: `m_textureStreamingPersistentCache` ("will prevent texture cache from being purged on shutdown or crash"), diretório `Cache/Textures`. | `renderer.strings.txt:74066-74067`, `:73791` |

---

## 4. Bindless, arrays e limites

### 4.1 Declaração

```glsl
// BindlessTexturing.glsl:144-146
#extension GL_EXT_nonuniform_qualifier: enable
layout(binding = auto) uniform sampler SceneTextureSampler;
layout(set=shared_SceneTextures, binding = auto) uniform texture2D SceneTextures[];
```

- **Um sampler para todas as texturas** e um **array de descritores** `texture2D[]` (bindless por índice). **[C]**
- O acesso usa `nonuniformEXT(id)`: o índice varia por invocação, então o backend precisa de `GL_EXT_nonuniform_qualifier` / `descriptorIndexing`. **[C]**
- O set é nomeado (`shared_SceneTextures`), sinal de que é montado uma vez e compartilhado entre passes. **[I]**

### 4.2 Handles

| Fato | Evidência |
|---|---|
| 5 `uint` por material em `TextureHandles[]` (`std430`), na ordem albedo, normal, roughness, mask, custom. | `ModelTexturing.glsl:717-724`, `:163-169` |
| `0xFFFFFFFF` = ausente; testes de validade separam o caminho `WCS_ACTIVE` (16 bits baixos). | `ModelTexturing.glsl:163`, `:180-182` |
| O shader também tem `SceneTextureOriginalDimensions[]` (dimensão), `TextureTransformsBuffer` (30 floats/material = 5 slots × `mat3x2`), `WcsTypesBuffer` (2 bits/slot) e `TextureHandles` — todos `std430`/`std140`. | `ModelTexturing.glsl:483-517`, `:700-724`; `CullTriangleMipRequestEstimation.glsl:1196-1216` |
| Amostragem é encapsulada: `SAMPLER(id) → sampler2D(SceneTextures[nonuniformEXT(id)], SceneTextureSampler)`. | `BindlessTexturing.glsl:168` |

### 4.3 LOD e filtragem no shader

| Função | Papel | Evidência |
|---|---|---|
| `textureQueryLod` | LOD implícito real da amostragem (usado para realimentar o pedido) | `BindlessTexturing.glsl:182` |
| `textureSize` | dimensão por nível | `:188-191` |
| `textureLod` com pedido | amostra explícita **e** registra `atomicMin` | `:208-219` |
| `texture` implícito | amostra com `mipFade` somado + bias opcional (`TEXTURE_LOD_BIAS`) | `:237-262` |
| `textureQueryLevels` | número de mips | `:232-235` |
| iOS | calcula LOD manualmente com `dFdx/dFdy` (não há `textureQueryLod`) | `:172-183` |

### 4.4 Limites e custo

- O tamanho do array de descritores é um limite de dispositivo; o Enscape trata o estouro na **alocação** ("Reached limit of N allowed scene textures") e tem uma textura *dummy* para índices inválidos (`SceneTextureManagementBindless::DummyTexture`, `renderer.strings.txt:70397`). **[C]**
- Existe um mecanismo de **classificação/bucket** de texturas e uso de cor média quando a textura não cabe, documentado em `SPEC-MATERIAIS-PBR.md` §3.4 (`TEXTURE_CLASSIFICATION_BUCKETS`, `AVG_TEXTURE_COLOR`). **[C]**
- Custo por amostra: 1 fetch de descritor + 1 amostra; o `nonuniformEXT` impede que o compilador hoiste o descritor, então cada acesso paga a indireção. **[I]** (consequência conhecida do modelo; não medida aqui).
- O passe de estimativa custa, por cluster: 2 faces × 5 slots, com `atomicMin` por slot — ou seja, até **10 átomos por cluster**, não por triângulo (`CullTriangleMipRequestEstimation.glsl:1307-1327`). O nome do arquivo fala em "triangle", mas o laço externo é por cluster (`:1272-1290`, `:1307`). **[C]**

## 5. Cache, invalidação, catálogo × projeto

### 5.1 Duas camadas de cache no Enscape

| Camada | Chave | Onde vive | Evidência |
|---|---|---|---|
| **Cache de textura de cena** (decodificada/comprimida, pronta para upload) | `MaterialTextureRequest` + `CacheEntry` | memória, por sessão | `SceneTextureCache::put(const MaterialTextureRequest&, const CacheEntry&)` — RTTI em `renderer.strings.txt:88200`, `:90484` |
| **Cache persistente em disco** | id/hash de 64 bits → `{:016x}.ktx2` | `Cache/Textures` sob a instalação | `renderer.strings.txt:70434-70435`, `:73791` |

Regras que o próprio código registra:

- **Não se cacheia sem mip info**: "Missing mip level information for caching" (`:70430`).
- **Há teto de mips**: "Number of mip levels too high (…, maximum supported mip count is …)" (`:70431-70432`).
- **Bump tem tipo próprio**: "Attempting to store bump map with UNDEFINED type in cache" (`:70433`).
- Se o cache não tem a variante comprimida, o loader usa a fonte: "[TextureCache] … could not be loaded (…), falling back to source …" (`:70400-70401`).
- O cache persistente só sobrevive a shutdown/crash com `m_textureStreamingPersistentCache` (`:74066-74067`). Sem isso, `Cache/Textures` é limpo. **[C]** para o setting, **[I]** para o ciclo de limpeza.

### 5.2 Invalidação

| Gatilho | Efeito | Evidência |
|---|---|---|
| Material troca parâmetros/textura | `MaterialDataManagerBase::switchMaterialParameters`; recarga em massa `reloadAllMaterials` | `renderer.strings.txt:64315`, `:64217-64218`, `:64318` |
| Conjunto de texturas de cena muda | o gerenciador reconta e realoca: "Scene texture count changed from: …" | `renderer.strings.txt:70424` |
| Formato/resolução requeridos mudam | `getRequestedTexturesFormatResolution` → possível re-upload/compressão | `renderer.strings.txt:70426` |
| Pressão de memória | reduz mips; em low memory, `LowMemoryHandler::onLowMemory` | `renderer.strings.txt:70369`, `:70495-70497` |
| Dispositivo sem o formato | degrada (BC7 → outro) | `renderer.strings.txt:64287`, `:70402` |

Não foi encontrada uma **chave de cache explícita** (path+hash) em string: `MaterialTextureRequest` é uma struct de `world` e a chave é o próprio objeto. O hash de 64 bits aparece só no **nome do arquivo KTX2** do cache em disco. **[C]** para os fatos, **[?]** para os campos exatos de `MaterialTextureRequest`.

### 5.3 Catálogo × projeto

| Origem | O que é | Como chega | Evidência |
|---|---|---|---|
| **Produto** | texturas do renderer (`SystemData/Textures/**`: atmosfera, água, grama, LTC, horizonte, ícones) | instaladas junto com o renderer | `Enscape.Installer.xml:2135-2180`; `INVENTARIO.md` §2.3 |
| **Catálogo de modo artístico** | `TextureSets.json` com conjuntos nomeados (Debug, Pen, Watercolor…) e `hatchVegetation` | arquivo embarcado, lido pelo renderer; troca por `am_quickSwitchTextureSets` | `TextureSets.json:1-40`, `renderer.strings.txt:68672-68681`, `:75171` |
| **Biblioteca de assets (cloud)** | assets/materiais publicados, com id, grupo, provedor de conteúdo, miniatura e versão de formato | `Enscape.AssetDeployment.Adapter` (HTTP: `GetAssetsAsync`, `RequestDownloadUrlsAsync`, `DownloadAsync`) | `Enscape.AssetDeployment.Adapter.strings.txt:303-397`, `:434-489` |
| **Projeto (CAD)** | texturas que o usuário aplicou nos materiais | caminho de arquivo no `MaterialTextureRequest`; loader resolve | §1.2 |
| **Export web/standalone** | todas as texturas de cena **reexportadas** numa resolução fixa | `web_textureResolution` — "Resolution that all scene textures exported to web standalones have to use" | `renderer.strings.txt:73800-73801` |

Consequência de arquitetura: o Enscape tem **três catálogos independentes** (produto, modo artístico, biblioteca cloud) e um **quarto conjunto**, o projeto. Nada disso é unificado num "asset database" único; a unificação é feita pelo caminho de arquivo. **[I]** (deduzido da separação das APIs; não há um tipo `AssetId` compartilhado entre renderer e projeto).

## 6. Mapa Enscape → Hestia

### 6.1 O que o Hestia já tem

| Peça | Onde | O que faz hoje |
|---|---|---|
| Contrato de textura | `docs/render/CONTRATO-CENA.md:305-330` | `id`, `mime`, `hash` (BLAKE3 dos bytes), `uri`, `colorSpace`, `width`/`height`; bytes **fora** do protocolo; `uri` validada contra raízes do projeto; ausência → `asset_missing` + fallback para `color` |
| Cache por hash | `CONTRATO-CENA.md:517`, `:523-527` | chave `texture.id + texture.hash`; dois ids com mesmo hash compartilham a GPU texture; `material.update` não invalida textura; LRU sob pressão de VRAM |
| Limites | `CONTRATO-CENA.md:738`, `:740` | 10.000 texturas (desktop) / 2.000 (web); lado 8.192 / 4.096 |
| KTX2 | `CONTRATO-CENA.md:714`, `:799` | reservado para **v2** ("textura comprimida"); v1 é PNG/JPEG |
| Provedor de texturas 3D (three.js) | `apps/web/src/editor/texturas3d.ts:20-116` | carrega sob demanda, no máximo **3 downloads simultâneos** (`:13`), uma vez por sessão, com estado `carregando/erro/ok`; sobe `versao` para a vista refazer materiais |
| Catálogo online | `apps/web/src/editor/texturasOnline.ts:4-10`, `:81-122` | `catalogo.json` no GitHub Pages com fallback para o bucket R2; valida `versao`; cache de módulo; erros de rede/formato |
| Esquema do catálogo | `packages/io/src/texturasCatalogo.ts:15`, `:120-178` | itens com `mapas.{cor,normal,rugosidade}`, `bytes`, `hashes`, `icone`; `mapasDaTextura` monta URLs absolutas e usa **ETag ou caminho** como hash |
| Preparação de mapa | `packages/render/src/model3d/texturas3d.ts:231-237` | `RepeatWrapping`, cor em `SRGBColorSpace`, normal/roughness em `NoColorSpace`, `anisotropy = 8` |
| Projeção triplanar | `packages/render/src/model3d/texturas3d.ts:211-229` | injeta triplanar no shader padrão do three (cor/normal/roughness) |
| Orçamento de VRAM | `packages/render/src/gpu/orcamento.ts:9-52` | contabilidade por chave, teto padrão **256 MiB**; hoje só geometria |
| Plano Rust | `docs/render/ARQUITETURA-RUST.md:502` | "Textura: arquivo → decode (worker) → `Queue::write_texture`; 1 decode + 1 upload; cache por hash" |
| Renderer Rust | `crates/hestia-renderer/README.md:1-8` | espelho de cena; **não desenha ainda** |

### 6.2 Diferenças que importam

| Conceito Enscape | Hestia hoje | Consequência |
|---|---|---|
| 5 slots fixos por material (`albedo/normal/roughness/mask/custom`) em `uint[5×N]` | `textures[]` com slot nomeado (`color/normal/roughness`; demais v2) | Hestia é mais flexível; **não** adotar array de 5 |
| Chave de cache = objeto `MaterialTextureRequest` | chave = `texture.id + hash` (BLAKE3) | Hestia já é melhor: hash de conteúdo é estável entre projetos |
| Textura **sempre** em GPU (array bindless) | three.js: uma `THREE.Texture` por mapa, upload gerenciado pelo driver | v1 está OK; streaming só faz sentido quando houver renderer próprio (Rust/WebGPU) |
| Streaming por mip com `residentBaseMipLevel` | não existe; `generateMipmaps` do three | v2/F5 |
| Compressão BC7/BC1/ASTC no upload | não existe; PNG/JPEG → RGBA8 | v2: KTX2 (já previsto no contrato) |
| Orçamento de textura acoplado ao tracker de GPU | `OrcamentoVram` só conta geometria | estender para texturas quando houver upload próprio |
| Catálogo cloud de assets + catálogo de modo artístico | catálogo JSON + bucket R2 (já content-addressed por ETag) | Hestia tem **um** catálogo; melhor que três |
| Cache persistente em `Cache/Textures` | nada (só cache HTTP do navegador) | v2: OPFS/IndexedDB por hash |
| Export web re-encoda texturas numa resolução | não existe | só quando houver export standalone |

### 6.3 Ordem recomendada para o Hestia

| Prioridade | Item | Por quê |
|---|---|---|
| **Agora (v1)** | nada a mudar no pipeline de textura | o gargalo atual é geometria/qualidade, não I/O de textura; o contrato já cobre hash, limites e fallback |
| **v2.1** | KTX2 no contrato + transcode no renderer Rust | reduz memória de GPU em até 4× (BC7) ou 8× (BC1) no albedo; já previsto em `CONTRATO-CENA.md:714` |
| **v2.2** | Mips gerados no upload + orçamento de textura no `OrcamentoVram` | primeira metade do streaming, sem feedback |
| **v2.3** | Streaming por mip (feedback + budgeter) | só depois de existir renderer Rust desenhando; no three.js não há como controlar residência de mip |
| **v2.4** | Cache em disco por hash (OPFS) | ganho de tempo de abertura em projeto grande |

---

## 7. Proposta original (Rust/WGSL)

### 7.1 Princípios (o que aproveitamos do Enscape e o que não)

1. **Conteúdo endereçado por hash** — o Hestia já faz (`blake3` dos bytes); é melhor que o caminho de arquivo do Enscape. Mantém.
2. **Catálogo separado do projeto** — o Enscape tem três catálogos porque nasceu de produtos diferentes. O Hestia deve ter **um** manifesto (`catalogo.json` já existente) e o projeto referencia `hash`.
3. **Decode fora da thread de render** — igual ao Enscape, mas com `rayon`/`tokio` no host Rust, sem thread pool próprio por textura.
4. **Residência explícita por mip** — só no renderer próprio (v2.3). No three.js, delegar ao driver.
5. **Não copiar** o esquema de 5 slots fixos, os nomes `EX_*`, o `residentBaseMipLevel` como um `uint` que mistura base e offset de LOD, nem o cache em `Cache/Textures` com nome de arquivo hexadecimal.

### 7.2 Modelo de dados (novo, original)

```rust
// render-core: identificadores e descritores — sem GPU, sem IO.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub struct TextureHash(pub [u8; 32]);          // BLAKE3 dos bytes do arquivo

#[derive(Clone, Copy, Debug)]
pub enum TextureSemantic { ColorSrgb, Linear, Normal }

#[derive(Clone, Copy, Debug)]
pub enum TextureFormat { Bc1, Bc7, Rgba8Srgb, Rgba8Linear, Bc5 }

pub struct TextureDesc {
    pub hash: TextureHash,
    pub semantic: TextureSemantic,
    pub width: u32,
    pub height: u32,
    pub mips: u32,
    pub format: TextureFormat,
    pub layers: u16,          // 0 = ainda não alocado
    pub base_mip: u8,         // residência atual
    pub state: Residency,     // Absent | Base | Full
}
```

- `base_mip` é **por textura** e **monotônico na subida**; descer exige re-upload — o mesmo compromisso do Enscape, mas com o estado explícito (`state`) em vez de um `uint` chamado "base" que também desloca o LOD. **v2.3 mede** o custo do re-upload contra o de manter a cadeia completa.
- `layers == 0` é o sentinela de "não alocada" (o Enscape usa `0xFFFFFFFF`; aqui o tipo carrega a intenção).

### 7.3 Pipeline de asset

```
[projeto] uri + hash ──► AssetStore (disco/OPFS) ──► verifica hash
                                   │
                     ┌─────────────┴──────────────┐
                     ▼                            ▼
              já decodificado?              decode (worker)
                     │                            │
                     │                     image/ktx2 → RGBA8
                     │                            │
                     │                     mips (box filter)
                     │                            │
                     │                     compressão (BC7/BC1)   [v2.1]
                     ▼                            ▼
              upload (Queue::write_texture) ──► GPU
```

- **v1**: `image` (PNG/JPEG) → `Rgba8` + mips; compressão nenhuma. É o que o three.js faz hoje, mas com hash e cache.
- **v2.1**: KTX2 no projeto; o host **pré-comprime** no build do catálogo (fora do runtime) e o renderer só transcode/sobe. Motivo: BC7 em runtime custa dezenas de ms por textura e não é determinístico entre máquinas.
- **v2.4**: `AssetStore` = diretório content-addressed (`<hash>.ktx2`) com LRU em bytes e verificação de hash na leitura.

### 7.4 Layout na GPU

Em vez do array único de `texture2D[]` com `nonuniformEXT` do Enscape, dois caminhos:

| Caminho | Quando | Como |
|---|---|---|
| **Array de camadas homogêneo** | todas as texturas no mesmo formato/tamanho de array | `texture_2d_array<f32>` com um descritor; `layer` no descritor de material |
| **binding_array** | formatos mistos | `binding_array<texture_2d<f32>>` (recurso recente do wgpu/WebGPU; confirmar na versão fixada do workspace) |

```rust
// render-raster: tabela de descritores enviada como storage buffer.
#[repr(C)]
#[derive(Clone, Copy, bytemuck::Pod, bytemuck::Zeroable)]
pub struct TextureGpuDesc {
    pub layer: u32,       // índice no array / binding
    pub base_mip: u32,    // residência (0 = cadeia completa)
    pub size: [u32; 2],
    pub flags: u32,       // bit0 = sRGB, bit1 = normal, bit2 = ausente
}
```

- **Fallback**: um descritor `flags = ausente` aponta para a camada 0, que é branco (cor), `(0.5,0.5,1)` (normal) ou 1.0 (roughness). Uma textura só, sempre residente — equivalente ao `DummyTexture` do Enscape, mas sem depender de índice inválido.
- **Materiais** referenciam **índices de slot tipados** (`Option<u32>`), não um array fixo de 5. Sem `0xFFFFFFFF`.

### 7.5 Streaming (v2.3) — esboço WGSL

```wgsl
// Passo 1: estimativa por cluster (compute), original.
// Entrada: clusters (instância, cluster), AABB, ids de material por face,
//          tabela de materiais → slots, tabela de texturas (dimensão, base_mip).
// Saída:   requested_mip[tex_index] (u32) e avg_mip[tex_index] (2 × u32).
@compute @workgroup_size(64)
fn cs_mip_feedback(@builtin(global_invocation_id) gid: vec3<u32>) {
    let c = gid.x;
    if (c >= cluster_count) { return; }
    let cl = clusters[c];
    if (cl.visible == 0u) { return; }

    // densidade de pixels por unidade de mundo no centro do cluster
    let center_world = (cl.bb_min + cl.bb_max) * 0.5;
    let clip = view_proj * vec4<f32>(center_world, 1.0);
    let z = max(abs(clip.z), 1e-3);
    let px_per_world = proj_scale * viewport_h / z;

    for (var face = 0u; face < 2u; face++) {
        let mat = mat_for_face(cl, face);
        for (var slot = 0u; slot < SLOT_COUNT; slot++) {
            let tex = material_slot(mat, slot);
            if (tex == NO_TEXTURE) { continue; }
            let d = tex_desc[tex];
            let texels_world = cl.world_uv_len[face] * f32(max(d.size.x, d.size.y));
            let texels_px = texels_world / max(px_per_world, 1e-6);
            let aniso = log2(clamp(1.0 / max(abs(dot(cl.normal, cl.view)), 1e-3), 1.0, MAX_ANISO));
            var mip = floor(log2(max(texels_px, 1e-8)) - aniso) + lod_bias;
            mip = clamp(mip, 0.0, f32(d.mips - 1u));
            atomicMin(&requested_mip[tex], u32(mip));
        }
    }
}
```

```text
// Passo 2 (host, Rust): orçamento determinístico, não no shader.
// 1. lê requested_mip[] (readback com anel de 2–3 frames)
// 2. ordena por ganho de bytes = Σ (tamanho do mip atual − tamanho do mip pedido)
// 3. aplica até caber em `budget_bytes` (livre − margem)
// 4. limita mudanças por frame; agenda uploads na fila de transfer
```

Decisões explícitas que **diferenciam** do Enscape:

- O budgeter fica **no host**, não no renderer: é testável sem GPU e determinístico (o Enscape tem dois algoritmos e um "prototype" no meio do caminho).
- Sem `mipFade` no shader na v1 do streaming: o custo de um `max()` por amostra não se paga em cena arquitetônica (texturas grandes, pouca troca de LOD). Se houver popping, entra depois como bias por textura.
- Sem "shadow residency" separado: máscaras de sombra são um caso de **prioridade fixa** na tabela (peso 0 no budgeter), não um buffer à parte.

### 7.6 Orçamento e eviction

```rust
pub struct TextureBudget {
    pub cap_bytes: u64,        // teto explícito (padrão: 512 MiB desktop / 128 MiB web)
    pub margin_bytes: u64,     // headroom (padrão 64 MiB)
    pub max_changes_per_frame: u32, // padrão 8
    pub max_unloads_per_frame: u32, // padrão 2
}

impl TextureBudget {
    /// Sobe base_mip até caber; nunca mexe em textura fixada (máscaras).
    /// Se ainda não couber, despeja as não-fixadas com menor `last_used`.
    pub fn enforce(&mut self, textures: &mut [TextureDesc], last_used: &[u64]) { /* … */ }
}
```

- **Ordem de sacrifício**: (1) texturas não referenciadas por nenhum material vivo; (2) maior `base_mip` possível (mip mais grosso); (3) despejo completo por LRU. O Enscape faz (1) e (2), mas o despejo real só aparece em `LowMemoryHandler`.
- **Fade-in** só na subida de resolução (nunca na descida), porque descida com fade mostra detalhe que não existe mais.

### 7.7 Cache e invalidação

| Evento | Ação |
|---|---|
| `texture.add`/`update` com hash novo | agenda decode+upload; hash antigo fica em cache até LRU |
| `texture.update` com mesmo hash | no-op |
| `material.update` | não toca em textura (contrato §4.3) |
| `scene.resync` | remove texturas não referenciadas; mantém cache |
| pressão de VRAM | `TextureBudget::enforce` |
| troca de projeto | cache de GPU limpo; cache de disco (por hash) preservado |

### 7.8 Etapas e critério de aceite

| Etapa | Entrega | Aceite |
|---|---|---|
| M1 | `TextureDesc` + `AssetStore` + decode PNG/JPEG + mips | mesma imagem em 3 tamanhos, hash estável, sem decode duplicado |
| M2 | Upload + tabela `TextureGpuDesc` + fallback | material sem textura renderiza branco/normal correto; nenhuma validação de `wgpu` |
| M3 (v2.1) | KTX2 BC7/BC1 + pré-compressão no catálogo | VRAM de albedo 4K cai ≥ 3× vs RGBA8; sem artefato visível em 1:1 |
| M4 (v2.2) | Orçamento + `base_mip` | cena de 1 M triângulos não passa do teto; nenhum pop acima de 1 mip |
| M5 (v2.3) | Feedback por cluster + budgeter | 60 fps em 1080p na cena de referência; `requested_mip` converge em ≤ 3 frames |

## 8. Confiança e lacunas

### 8.1 Nível de confiança por afirmação

| Afirmação | Nível | Base |
|---|---|---|
| Textura é identificada por caminho de arquivo vindo da cena; loader resolve e cai em textura de erro | **confirmado** | `TextureLoader::GetFullPathOrErrorTexture`, mensagem "does not exist" |
| Cache de textura de cena usa `MaterialTextureRequest` como chave | **confirmado** (assinatura RTTI) | `SceneTextureCache::put(...)` |
| Cache em disco usa um id/hash de 64 bits no nome, em `Cache/Textures` | **confirmado** para o nome/formato; **[?]** se o id é hash de conteúdo | `{:016x}.ktx2`, `Cache/Textures` |
| Compressão de albedo é 0/BC1/BC7 por setting | **confirmado** | `m_compressAlbedo` |
| KTX2 é transcodificado por Basis Universal no upload | **confirmado** | `basist::basisu_transcoder_init`, erros de transcode |
| Formato de GPU é decidido pelo loader, não pelo material | **confirmado** | `getRequestedTexturesFormatResolution` |
| Streaming por mip existe e é alimentado por pedido por cluster | **confirmado** | shader `CullTriangleMipRequestEstimation` + buffers |
| Budgeter tem 2 modos e margem em MB | **confirmado** | `m_textureStreamingBudgetMode`, `...SafetyMarginMB` |
| Eviction normal = engrossar mip; despejo só em low memory | **inferido forte** | `reduceMipsUntilWithinBudget` + `LowMemoryHandler`; nenhuma LRU de textura encontrada |
| Texturas de cena vivem em array com camadas overallocadas | **inferido forte** | `r_textureArrayOverallocation` + retry sem overallocation; o shader só mostra `texture2D[]` |
| Limite N de texturas de cena | **desconhecido** | só a mensagem com placeholder |
| Ordem de fallback de formato | **desconhecido** | só "BC7 not available" |
| Formato usado para normal/mask | **desconhecido** | nenhuma string; há menção a bump no cache/export |
| Custo real (ms) de decode/compress/upload/streaming | **desconhecido** | análise estática; precisa executar |

### 8.2 Lacunas

| ID | Lacuna | Impacto para o Hestia | Como fechar |
|---|---|---|---|
| L1 | Campos de `MaterialTextureRequest` | baixo (nosso contrato usa hash) | decompilar `SceneTextureCache::put`/`TextureDataManager` (Ghidra, fora desta task) |
| L2 | Valor de N em "allowed scene textures" | baixo | rodar o Enscape com `r_textureStreamingMipDebug` e olhar o log |
| L3 | Cadeia de fallback BC7→BC1→RGBA8 | médio | instrumentar `getRequestedTexturesFormatResolution` em execução |
| L4 | Compressão de normal/mask | médio | idem; ou inspecionar o cache `Cache/Textures/*.ktx2` gerado |
| L5 | Array layer vs imagem individual | médio | dump de recursos Vulkan (`r_vmaDumpJson` existe) |
| L6 | Defaults de orçamento (margem, pesos) | baixo | os settings são persistidos; ler `EnscapeSettings.json` de uma instalação real |
| L7 | Regras de limpeza do cache persistente | baixo | observar `Cache/Textures` entre execuções |
| L8 | `residentBaseMipLevel` é "primeiro mip armazenado" ou "offset de LOD"? | baixo | as duas leituras descrevem o mesmo mecanismo (sub-cadeia a partir da base, indexada por `lod + base`); a evidência de "texture reloads" ao mudar a base fecha a interpretação. Resta saber se o re-upload é total ou só dos mips novos. **[I]** forte |
| L9 | Custos medidos | médio | benchmark no Windows com `r_profiler`/Tracy; no Hestia, benchmark próprio |
| L10 | Artefatos da F0.25 (`enscape-artifacts/`) indisponíveis nesta task | baixo | reexecutar a verificação de hash quando o diretório existir; os números aqui batem com `SHADER-CODEC.md` §5 (2.710 registros, 1.248.843.103 B) |

---

## 9. O que NÃO copiar

1. **Os 5 slots fixos por material** (`albedo/normal/roughness/mask/custom`) com `uint` e `0xFFFFFFFF` de sentinela. O Hestia tem slots nomeados e `Option`; manter.
2. **O array bindless único para todas as texturas**, que obriga a "classificação por bucket" e ao fallback de cor média quando a textura não cabe (`SPEC-MATERIAIS-PBR.md` §3.4). Um array por formato (ou `binding_array` com tabela tipada) evita o problema.
3. **`residentBaseMipLevel` como um `uint` que codifica ao mesmo tempo o primeiro mip armazenado e o deslocamento de LOD** (L8). No Hestia, `base_mip` + `state` explícitos.
4. **Os três catálogos independentes** (produto, modo artístico via `TextureSets.json`, biblioteca cloud). O Hestia deve ter um manifesto e o projeto referenciando hash.
5. **O cache em `Cache/Textures` com nome `{:016x}.ktx2`** e persistência opcional por setting. Um cache content-addressed com índice legível e política única é mais fácil de depurar e de limpar.
6. **Dois algoritmos de budgeter em produção** ("greedy byte-gain" e "prototype two-axis"), com um deles chamado de protótipo no próprio nome. Escolher um, medi-lo.
7. **O clamp fixo `MIP_TAIL_START = 7`** no passe de estimativa. É um número mágico que limita a granularidade do feedback; no Hestia, o limite deve ser derivado do número de mips da textura.
8. **O buffer separado de "shadow residency"** e o *pin* de máscaras por N frames. No Hestia, prioridade é um campo da tabela de residência.
9. **O protocolo HTTP da biblioteca de assets** (`AssetDeployment.Adapter`). Se o Hestia tiver catálogo remoto, ele já tem um (`catalogo.json` + bucket) e não precisa do formato do Enscape.
10. **Qualquer asset, textura, shader, LUT, `.ktx2`, `.dds`, `.raw` ou modelo do Enscape.** Vale o mesmo de `INVENTARIO.md` §7: este documento descreve **comportamento e arquitetura**, e toda implementação no Hestia é original.

---

## 10. Evidências

### 10.1 Arquivos analisados nesta task

| Arquivo | Origem | Uso |
|---|---|---|
| `Enscape-4.21.0.1088.exe` | instalador | container Solid (`SHADER-CODEC.md` §1) |
| `solid.bin` (1.248.843.103 B) | descompressão local em `/run/media/dennylson/HD_1TB/f024-work/` | parser de 2.710 registros |
| `Enscape.Renderer.dll` (28.268.368 B) | registro do pacote | `renderer.strings.txt` (91.492 linhas) |
| `Enscape.RendererHost.dll`, `Enscape.SceneModel.dll`, `Enscape.RendererApi.dll`, `Enscape.Settings.dll`, `Enscape.FeatureFlags.dll` | idem | contexto de host/settings (pouco usado: crossgen) |
| `Enscape.AssetDeployment.Adapter.dll`, `Enscape.CustomAssetEditor.dll`, `Enscape.CustomAssetBatchImporter.dll`, `Enscape.AssetEditing.AssetConversion.dll`, `Enscape.AssetEditing.Gltf.dll`, `Enscape.MaterialDeployment.Adapter.dll` | idem | APIs de catálogo/import/export |
| `BindlessTexturing.glsl`, `ModelTexturing.glsl`, `ModelTexturingConstants.glsl`, `TextureFiltering.glsl`, `TexturingDecl.glsl`, `SceneTextureMipInfo_Interface.glsl`, `MaterialTextureCount.glsl`, `CullTriangleMipRequestEstimation.glsl` (+ `_Interface`) | idem, decodificados `+0x0A` | pipeline de textura |
| `TextureSets.json` | idem | catálogo de modo artístico |
| `Enscape.Installer.xml` (631.039 B) | idem | manifesto de assets |
| 33 `.glsl` extraídos (inclui os `AssetCanvas*`, `*TextureIntersector`, `PathSpaceFiltering*` que casaram com o filtro de nome) | idem | triagem; só os 8 acima foram usados como evidência |

### 10.2 Comandos reproduzíveis

```bash
# 1) descomprimir o Solid (8 stripes zlib) a partir do instalador
python3 - <<'EOF'
import zlib
d = open('Enscape-4.21.0.1088.exe','rb').read()
sig = d.find(b'SolidHD\x00')
m = sig + 12                                  # magic 0x20121111; ver SHADER-CODEC §1
pos, out = m + 264, open('solid.bin','wb')    # 8 stripes x 32 B de cabeçalho
for _ in range(8):
    z = zlib.decompressobj(); chunk = d[pos:pos+250_000_000]
    out.write(z.decompress(chunk)); pos += len(chunk) - len(z.unused_data)
EOF

# 2) parse sequencial dos registros [616 B header][payload]
python3 - <<'EOF'
import mmap, struct
m = mmap.mmap(open('solid.bin','rb').fileno(), 0, access=mmap.ACCESS_READ)
MAG, H = b'\x20\x00\x28\x63', 0
while H + 616 <= len(m):
    if m[H:H+4] != MAG:
        H = m.find(MAG, H)
        if H < 0: break
        continue
    size, = struct.unpack('<I', m[H+4:H+8])
    name = m[H+40:H+340].split(b'\x00')[0].decode('latin1')
    if name.endswith(('.glsl','.dll')) or name.endswith('.json'):
        pay = m[H+616:H+616+size]
        if pay[:2] == b'CR': pay = bytes((b+10) & 0xFF for b in pay[2:])
        open(name,'wb').write(pay)
    H += 616 + size
EOF

# 3) strings com linha (base de todas as citações deste doc)
strings -n 5 Enscape.Renderer.dll > renderer.strings.txt
grep -n "SceneTextureCache::put\|TextureMipBudgeter\|readEncryptedImage" renderer.strings.txt

# 4) CVars e settings de streaming
grep -n "^m_textureStreaming\|^m_compress\|^r_sceneTexture\|^r_texture" renderer.strings.txt
```

### 10.3 Cobertura dos termos investigados

| Termo pedido | Onde apareceu | Situação |
|---|---|---|
| `TextureDataManager` | `renderer.strings.txt:64284-64293`, `:89111-89113` | encontrado (gerenciador de texturas por caminho, com thread de load) |
| `SceneTextureCache` | `renderer.strings.txt:70429`, `:88200`, `:90484` | encontrado (cache em memória chaveado por `MaterialTextureRequest`) |
| `MaterialTextureRequest` | RTTI em `renderer.strings.txt:88200`, `:90484` | encontrado como **tipo**; campos não visíveis sem decompilação (L1) |
| `TextureUtils` | `renderer.strings.txt:71830-71849`, `:73558-73612` | encontrado (`ImageLoader`, `BasisUExporterImpl`, `saveTextureToFile`) |
| `ImageLoader` | `renderer.strings.txt:73605-73626`, `:88668` | encontrado (DDS, KTX2, imagem criptografada) |
| `readKTX2` | `renderer.strings.txt:88668-88669`, `:91310-91311` | encontrado como `TextureUtils::ImageLoader::readKTX2(ifstream&, uint, uint)` |
| `BindlessTexturing` | `BindlessTexturing.glsl` (288 linhas) | encontrado como **shader**; nenhuma string no DLL |
| `TextureFiltering` | `TextureFiltering.glsl` (76 linhas) | encontrado como **shader**; filtros bicúbicos |
| `ModelTexturing` | `ModelTexturing.glsl` (746 linhas) | encontrado como **shader**; slots, UV, handles |
| `TextureCompression` | `renderer.strings.txt:64287`, `:73131-73132`, `:74040-74041` | **nome literal não existe**; o conceito está em `compressTextureData`/`m_compressAlbedo` |
| `GPUTexture` | `renderer.strings.txt:71697` (`TextureBase::...GPUMemory`), `:88221-88225` (`GPUMemoryPool`) | **nome literal não existe**; a camada é `rhi::TextureBase`/`GPUResourceAllocator` |
| `GPUMemory` | `renderer.strings.txt:71916`, `:71924`, `:71993` (`[GPUMEM]`), `:88221` (`GPUMemoryPool`) | encontrado como **tracker**, não como tipo de textura |
| `AssetDeployment` | `Enscape.AssetDeployment.Adapter.dll` (+ `.strings.txt`) | encontrado no **host**, não no renderer |
| `CustomAssetEditor` | `Enscape.CustomAssetEditor.dll/.exe` (+ `.strings.txt`) | encontrado no **host** (import/export de assets) |
| `ContentTooling` | — | **não encontrado** (nem string, nem DLL, nem shader) |
| `SceneTextureManagement` | `renderer.strings.txt:70383-70429` | encontrado (`Base` e `NextGen`) |

### 10.4 Âncoras de linha principais

| Assunto | Local |
|---|---|
| `TextureDataManager` (ctor, dedup, erro, reload sem mip) | `renderer.strings.txt:64284-64293` |
| `TextureLoader` (path→textura, DDS, uncompressed) | `renderer.strings.txt:73125-73129` |
| `AsyncTextureLoadManagerNextGen` (thread, downscale, compress, upload) | `renderer.strings.txt:70553-70568` |
| `SceneTextureManagementBase`/`NextGen` (requests, budget, resolução, cache) | `renderer.strings.txt:70383-70435` |
| Settings de streaming/compressão | `renderer.strings.txt:74018-74081` |
| CVars `r_sceneTexture*` / `r_texture*` | `renderer.strings.txt:74481`, `:75027-75079` |
| Diretório de cache | `renderer.strings.txt:73791` |
| Bindless + LOD + fade | `BindlessTexturing.glsl:144-262` |
| Handles e slots | `ModelTexturing.glsl:163-169`, `:717-724` |
| Estimativa de mip por cluster | `CullTriangleMipRequestEstimation.glsl:1249-1270`, `:1307-1332` |
| Estado de residência por textura | `SceneTextureMipInfo_Interface.glsl:54-57` |
| Filtros bicúbicos | `TextureFiltering.glsl:16-74` |
| Catálogo de modo artístico | `TextureSets.json:1-40` |
| APIs de asset cloud/import | `Enscape.AssetDeployment.Adapter.strings.txt:303-489`; `Enscape.CustomAssetEditor.strings.txt` |
| Contrato Hestia de textura/cache | `docs/render/CONTRATO-CENA.md:305-330`, `:517-527`, `:714`, `:738-740`, `:799` |
| Provedor three.js + catálogo | `apps/web/src/editor/texturas3d.ts:20-116`; `apps/web/src/editor/texturasOnline.ts:81-122`; `packages/io/src/texturasCatalogo.ts:120-178` |
