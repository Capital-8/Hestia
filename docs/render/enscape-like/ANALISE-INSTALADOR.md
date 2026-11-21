# Análise do instalador do Enscape 4.21.0.1088 (Linux, REA + Ghidra)

**Data:** 2026-11-20  
**Alvo:** `/home/dennylson/Downloads/Chaos Enscape 4.21.0.1088 (x64)/Enscape-4.21.0.1088.exe`  
**SHA-256 do instalador:** `df33960508e1c0d6e2b7255ec53eb5694b4ad867ffa8e038e877ef4b2e8fcfa6`  
**Ferramentas:** REA 6.10.1, Ghidra 12.2, JDK 25 (Temurin)  
**Branch do Hestia:** `feat/render-enscape-like` (este documento não altera o renderer)

## 1. Resultado em uma frase

O Enscape **renderiza a partir da cena** (malhas, materiais, luzes e câmera serializados pelo CAD), não a partir de um PNG. PNG/JPEG/EXR são **entrada de textura** e **saída/captura**, não a origem do frame.

## 2. O que foi feito

1. REA instalado e validado com Ghidra 12.2 headless (`rea doctor`: `ghidra: healthy`).
2. Instalador analisado como PE nativo x86-64 (não é .NET):
   - `inspect-artifact`, `inspect-managed-artifact` (não gerenciado), `inspect-pe-imports`, `inspect-pe-resources`, `inspect-binary-hardening`.
3. Bootstrapper decompilado com Ghidra/REA:
   - `InstallerFileUtils::readStream` (`0x140033b60`);
   - `DecompressHelpers::decompressBlob` (`0x14002e580`);
   - factory `FUN_1400b0980` → `SolidHD` + `ZlibSolidDecompressor`.
4. Formato do pacote identificado:
   - header `SolidHD\0`, versão `100`, magic `0x20121111`, 8 stripes;
   - cada stripe é um stream **zlib**;
   - o pacote completo foi descomprimido localmente em um arquivo de **1.248.843.103 bytes**.
5. Do pacote saiu o `Enscape.Installer.xml` (617 KB), com o manifesto completo de instalação e a lista de arquivos do produto.
6. O renderer real foi extraído: `RendererHost/Renderer/Bin64/Enscape.Renderer.dll` (28.268.368 bytes, PE32+ x86-64, 633 exports) e o host `Enscape.RendererHost.exe`.

Os arquivos extraídos ficam em `/tmp/opencode/enscape/`; nada proprietário foi commitado no repositório.

## 3. Arquitetura que o binário revela

### 3.1 Processo separado + live link

O manifesto instala:

- `RendererHost\Enscape.RendererHost.exe`
- `RendererHost\Enscape.RendererHost.dll`
- `RendererHost\Enscape.RendererApi.dll`
- `RendererHost\Enscape.SceneModel.dll`
- `RendererHost\Enscape.Cad.*`, `Enscape.Integration.*`, `Enscape.Integration.Cad.dll`
- `RendererHost\Chaos.Envision.LiveLink.dll`
- `RendererHost\Enscape.StandaloneHost.dll`
- `RendererHost\Renderer\Bin64\Enscape.Renderer.dll`, `EnscapeClient.exe`, `Enscape.WindowAPI.dll`

Ou seja: o CAD fala com um **host de renderização** por uma API/canal de cena (`RendererApi`/`SceneModel`/`LiveLink`), e o host carrega o renderer nativo em `Renderer\Bin64`.

### 3.2 Cena, não imagem

No `Enscape.Renderer.dll` aparecem, entre exports e strings:

- `world@renderer@enscape`: `Entity`, `ModelEntity`, `ViewEntity`, `ModelData`, `IndexedMesh`, `MaterialDataManager`, `MaterialIndexGroup`, `LightManager`, `HemisphericalLight`, `PointLight`, `SpotLight`, `Camera`, `TimeOfDay`, `AtmosphereRenderer`;
- serialização binária **cereal** (`BinaryInputArchive`/`BinaryOutputArchive`) para luzes, malhas e entidades;
- `WorldDataManager`, `ModelEntityManager`, `SceneRenderingManager`, `ViewRenderer`, `SceneModel`.

Isso é o contrato de uma cena viva: geometria indexada, materiais, luzes e câmera entram no renderer como dados, não como bitmap.

### 3.3 Pipeline gráfico

Strings e símbolos confirmam:

- **Vulkan**: `VulkanInitializer`, `VulkanExecutor`, `VulkanShaderUnit`, `vk::Device`, `Swapchain`, `Framebuffer`;
- **BVH/ray tracing**: `AccelerationStructureKHR`, `RaytracingPipeline`, `BvhArchitect`, `BvhCullingGI`, `RaytracedSunlight`, `ReSTIRPass`;
- **qualidade**: `SSAO`, `GBuffer`, `RenderTargetManager`, `NvDenoiser` (`NvReblur`, `NvRelax`, `NvSigma`), `DLSS`, `FSR` (`amd_fidelityfx_vk`, `ffx_fsr2/fsr3`);
- **céu/atmosfera**: `AtmosphereRenderer`, `SkyScreenRenderer`, `SkyBoxDrawer`, `TimeOfDay`;
- **captura**: `EnscapeAPI_CaptureImage`, `EnscapeAPI_CaptureImageToHostMemory`, `EnscapeAPI_CapturePanorama`, `EnscapeAPI_CaptureVideo`, `Screenshot`, `BatchScreenshot`, `CaptureController`.

### 3.4 PNG/EXR/JPEG: entrada e saída, não origem

O binário tem `ImageLoader`, `readKTX2`, `libpng`, `jpeg`, `OpenEXR`, `OpenImageIO` e nomes de arquivos como `basisu_backend_slice_%u.png`. Isso é **carregamento de texturas/assets** e **gravação do resultado**.

A captura explícita é:

- `EnscapeAPI_CaptureImage` (endereço `0x18022a4b0`);
- `EnscapeAPI_CaptureImageToHostMemory` (`0x180228f80`) devolve `Vec<4, uint8>` (RGBA8) para a memória do host;
- `CapturePanorama`, `CaptureVideo`, `Screenshot`.

O caminho é: **cena → render target Vulkan → pixels RGBA → host → arquivo PNG/EXR/JPEG**. Não é: PNG → filtro/upscale → PNG.

## 4. Veredito sobre a origem do frame

| Pergunta | Resposta | Confiança | Evidência |
|---|---|---|---|
| O frame parte da cena? | **Sim** | Alta | `World`/`ModelEntity`/`IndexedMesh`/`Material`/`Light`/`Camera` + `SceneRenderingManager` + BVH + Vulkan |
| O frame parte de um PNG/framebuffer capturado? | **Não** | Alta | PNG/JPEG/EXR aparecem como `ImageLoader`/texturas e como saída de `CaptureImage`; não há caminho “load PNG → render” |
| O render final é um upscale do viewport? | **Não** (altíssima confiança) | Alta | `CaptureImage` recebe largura/altura e usa `RenderTargetManager`/`RenderInstance`; o renderer re-renderiza a cena no tamanho pedido |
| O PNG é usado como textura? | **Sim** | Alta | `ImageLoader`, `readKTX2`, `libpng`, `jpeg`; é entrada de material, não origem do frame |
| O PNG é a saída? | **Sim** | Alta | `CaptureImageToHostMemory` devolve RGBA8; o host grava o arquivo |

**Ressalva:** o veredito de “re-render vs upscale” é por arquitetura e strings (alta confiança). Para prova definitiva, falta decompilar `EnscapeAPI_CaptureImage` (`0x18022a4b0`) e ver a criação do render target no tamanho pedido. É o próximo passo natural, mas não muda a conclusão de que a **fonte é a cena**.

## 5. O que isso significa para o Hestia

1. **Não construir o render final em cima de screenshot/PNG.** O caminho correto é `ModelScene` → renderer próprio → PNG final.
2. O protótipo já iniciado na branch `feat/render-enscape-like` é **scene-based** (`ModelScene` → canvas WebGL → PNG de saída). A base arquitetural está certa.
3. O “Rascunho (captura do viewport)” pode existir como **prévia rápida**, nunca como render final.
4. O princípio do Enscape que vale copiar:
   - cena como contrato (malhas/materiais/luzes/câmera), não bitmap;
   - host/renderer separados e atualização ao vivo;
   - preview em tempo real + captura final no tamanho/qualidade pedidos;
   - BVH/ray tracing/denoiser como evolução, não como pré-requisito da v1.
5. O Hestia não precisa copiar Vulkan/HWRT do Enscape para começar; pode usar o `ModelScene` atual e evoluir o renderer. O importante é **não inverter a fonte**.

## 6. Limites desta análise

- Não executamos o Enscape (sem Windows/Wine nesta máquina); a análise é estática (PE, strings, exports, decompilação do instalador).
- O `Enscape.Renderer.dll` foi extraído e inspecionado, mas não decompilamos ainda as funções de captura.
- O `Enscape.RendererHost.exe` é nativo (sem cabeçalho CLI); os .NET do RendererHost são as DLLs `Avalonia.*`/`Chaos.*`/`Enscape.*`, não o host principal.
- Nada proprietário foi redistribuído; os arquivos ficam em `/tmp` e o documento contém apenas nomes/arquitetura.

## 7. Próximos passos recomendados

1. Decompilar `EnscapeAPI_CaptureImage` e `CaptureController` para confirmar o re-render no tamanho pedido e o formato de saída.
2. Extrair os shaders/assets do pacote (`Renderer\Bin64`, `shaderc`, SPIR-V) para mapear os passes (GBuffer, SSAO, ReSTIR, denoise).
3. No Hestia: manter a branch `feat/render-enscape-like` scene-based, com preview ao vivo e captura final; não usar screenshot como fonte.
4. Se quisermos o Enscape como gabarito visual, o próximo ciclo é rodar o `Enscape.StandaloneHost`/renderer num Windows ou Wine e capturar imagens de referência; a análise estática já respondeu a pergunta de arquitetura.
