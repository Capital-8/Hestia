# SPEC-ASSETS-TEXTURAS-STREAMING — assets, texturas e streaming no Enscape 4.21.0.1088

**Task:** F0.24 · **Data:** 2026-11-21 · **Branch:** `feat/render-enscape-like` (HEAD `be360461`)
**Produto analisado:** Enscape 4.21.0.1088 (`Enscape-4.21.0.1088.exe`, SHA-256 `df339605…cfa6`)
**Método:** descompressão local do pacote Solid (formato de `SHADER-CODEC.md` §1: registro `[616 B header][payload]`), extração **seletiva** de 14 DLLs, 19 `.glsl` e 2 JSON para um diretório de trabalho fora do repositório, e leitura estática (`strings`) — **sem Ghidra**.
**Escopo:** caminho de asset/textura do Enscape — descoberta, import, decode, compressão, upload, mips, streaming, bindless, cache — e o mapa para o Hestia.
**Não-escopo:** código de produção do Hestia (nada foi alterado), cópia de assets/shaders.

> **Convenção de citação.** `renderer.strings.txt:LINHA` = linha do dump `strings -n 5 Enscape.Renderer.dll` (91.492 linhas). `arq.glsl:LINHA` = linha do shader **decodificado** (`+0x0A`, `SHADER-CODEC.md` §4). `<dll>.strings.txt:LINHA` idem para os DLLs do host. **[C]** confirmado · **[I]** inferido · **[?]** desconhecido.

> **Nota sobre artefatos.** O diretório `/run/media/dennylson/HD_1TB/enscape-artifacts/` (reextração da F0.25) **ainda não existia** ao longo desta task. Para não bloquear a análise, o pacote Solid foi descomprimido de forma independente em `/run/media/dennylson/HD_1TB/f024-work/` (fora do repositório) com o parser de `SHADER-CODEC.md` §1 — 2.710 registros, mesmos tamanhos do `INVENTARIO.md`. Nada foi copiado para o repositório.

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
   │                                      │  (não existe → invalidTexture.png)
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
| A cena do CAD entrega **caminho de arquivo por slot**; o renderer não varre o disco atrás de texturas. O loader recebe o caminho e devolve a textura ou o *error texture*. | `TextureLoader::GetFullPathOrErrorTexture`, `getTextureFromFile` — `renderer.strings.txt:73127-73128` | **[C]** |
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
| KTX2 | `readEncryptedImage`/`[KTX2]` + transcoder **Basis Universal** embutido (`basist::basisu_transcoder_init`) | `renderer.strings.txt:73612-73629`, `:51854` |
| EXR/HDR | `OpenEXR`/`OpenImageIO` no host (`INVENTARIO.md` §1.4); no renderer, `convertHDRtoLDR` antes de comprimir | `renderer.strings.txt:73565` |
| Só-comprimido | `ImageLoader::uncompressDataIfOnlyCompressed` — pede "UASTC texture data decompression requested" quando o arquivo só tem blocos comprimidos | `renderer.strings.txt:73602-73605` |

O KTX2 não é "carregado como está": o renderer inicializa o transcoder BasisU (`renderer.strings.txt:51854`) e transcode para o formato de GPU escolhido. Os erros de transcode aparecem como "Transcoding failed to ASTC HDR on slice %u!" / "Transcoding failed to BC7 on slice %u!" (`:51861-51862`). **[C]**

### 1.5 Compressão e upload

| Fato | Evidência |
|---|---|
| Política de compressão de textura de material é um **setting**: `m_compressAlbedo` — "0 - no compression, 1 - RGB-DXT1 compression, 2 - BC7" | `renderer.strings.txt:74040-74041` |
| BC7 pode não existir no dispositivo: "Texture compression BC7 not available" | `renderer.strings.txt:64287` |
| A compressão real é `detail::compressTextureData`; formato não suportado → "Compression not implemented for format: {}" | `renderer.strings.txt:73131`, `:73133` |
| O loader **decide formato e resolução** antes do upload (`getRequestedTexturesFormatResolution`) e avisa quando não há formato comprimido compatível | `renderer.strings.txt:70426`, `:70402` |
| Se o cache não tem a versão comprimida, cai para a fonte: "[TextureCache] … could not be loaded (…), falling back to source …" | `renderer.strings.txt:70400` |
| O upload é assíncrono, em thread própria, com limite de threads ocupadas (`waitForAvailableLoadingThread`; "Active texture load wait time exceeded!") | `renderer.strings.txt:70553-70554` |
| Antes do upload há manipulação de formato/escala (`applyTextureTaskFormatAndScaleManipulations`, "Downscaled texture: ") | `renderer.strings.txt:70556-70557` |
| Upload usa o alocador VMA (`vma map memory failed`, tag `TextureUpload`) | `renderer.strings.txt:70566-70568` |
| Se a fonte tem menos mips que o alvo, os mips faltantes não são inventados: "Source texture has less mip levels then target texture, skipping" | `renderer.strings.txt:70566` |

### 1.6 Mips

- O pedido de mip é **por textura**, alimentado por um passe de **estimativa por triângulo/cluster** (`CullTriangleMipRequestEstimation.glsl`), e o estado residente é um **deslocamento de base**: `residentBaseMipLevel` + `mipFade` (`SceneTextureMipInfo_Interface.glsl:15-19`; `BindlessTexturing.glsl:137-139`). **[C]**
- O LOD de amostragem é deslocado: `sourceLod = lod + residentBaseMipLevel` (`BindlessTexturing.glsl:196`). Ou seja, a textura **não é recarregada** ao mudar de LOD: o mesmo objeto GPU tem a cadeia completa e a "base" apenas restringe o intervalo residente. **[C]** para a fórmula, **[I]** para a consequência de memória.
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

- **KTX2 é o contêiner de escolha para distribuição**: os 27 `.ktx2` são Basis Universal (ETC1S ou UASTC) e podem ter supercompressão **Zstd** — o encoder embutido expõe "KTX2 UASTC supercompression: %u", "KTX2 Zstd supercompression level: %i", "KTX2 sRGB transfer func: %u" (`renderer.strings.txt:51775-51777`). **[C]**
- Exportação de textura do produto usa o mesmo caminho: `m_ktx2Export` — "If enabled, textures will be supercompressed using Basis Universal library" — e `m_ktx2ExportBumpEnabled` inclui o slot de bump (`renderer.strings.txt:74038-74039`, `:74028-74029`). **[C]**
- DDS é lido como arquivo já comprimido (BC1/BC5/BC7) ou half/float RGBA; o suporte é estreito por desenho ("only supports RGBA/BGRA 32bpp, RGBA HALF float, or RGBA FLOAT", `renderer.strings.txt:52069`). **[C]**

### 2.3 Compressão em runtime (upload)

| Alvo | Quando | Evidência |
|---|---|---|
| **Sem compressão** | `m_compressAlbedo = 0`; formatos que não têm BC disponível | `renderer.strings.txt:74040` |
| **BC1 / DXT1 ("RGB-DXT1")** | `m_compressAlbedo = 1` — opção barata para albedo opaco | idem |
| **BC7** | `m_compressAlbedo = 2`; padrão de qualidade quando o dispositivo suporta | idem + `:64287` |
| **BC7/ASTC/ETC via transcoder** | KTX2 com UASTC/ETC1S → bloco nativo da GPU no upload | `:51861-51862`, `:61909-61911` |
| **ASTC HDR** | KTX2 HDR (céu/IBL) em GPUs ASTC | `:51698`, `:51787` |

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

_(a preencher)_

## 4. Bindless, arrays e limites

_(a preencher)_

## 5. Cache, invalidação, catálogo × projeto

_(a preencher)_

## 6. Mapa Enscape → Hestia

_(a preencher)_

## 7. Proposta original (Rust/WGSL)

_(a preencher)_

## 8. Confiança e lacunas

_(a preencher)_

## 9. O que NÃO copiar

_(a preencher)_
