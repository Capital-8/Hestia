# G-ia-denoise — Remoção de ruído com IA opcional (v0.2.8 Parte B)

Branch: `render/g-ia-denoise` (empilhada sobre `render/g-foto`).

## Visão geral e objetivo de peso

A biblioteca **Intel Open Image Denoise (OIDN v2.3.3)** ocupa ~120 MB descompactada (`OpenImageDenoise` + `OpenImageDenoise_core` + `tbb12`). Para manter o instalador principal do Hestia enxuto (~30 MB), o OIDN **não** entra no binário nem no pacote base:

- **Carregamento dinâmico em runtime (`libloading`)** em `crates/render/render-post/src/oidn.rs`: nenhuma dependência C++ estática em tempo de link; compila e executa normalmente sem o SDK presente.
- **Fallback silencioso**: quando a biblioteca não está presente (ou está desativada no projeto), o render segue idêntico sem bloquear nem falhar, emitindo apenas um aviso único em log.
- **Armazenamento fora da pasta de instalação**: o aplicativo desktop instala em `<app_data_dir>/components/oidn` e passa `HESTIA_OIDN_DIR` ao sidecar `render-service`, preservando o componente entre atualizações do Hestia.

## Contrato e escopo de execução no render

1. **Contrato aditivo**:
   - `RenderSettings.quality.aiDenoise?: boolean` (`crates/render/render-core/src/settings.rs`, `render-protocol`, `render-settings.schema.json`, `@hestia/model`, `@hestia/plugin-api`).
   - Padrão omitido = ativo quando a biblioteca estiver disponível e habilitada (zero impacto em projetos antigos; zero mudança na prévia em movimento).
   - Alteração classificada como `SettingsClass::Uniforme` (zero rebuild).

2. **Entradas do G-Buffer e formato**:
   - `beauty`: textura HDR linear `Rgba16Float` pré-tonemap/exposição (somente as 3 componentes RGB lineares em `FLOAT3` / `half` desempacotado para `f32`).
   - `albedo` (guia): `gbuffer_albedo` (`Rgba8UnormSrgb`), convertido de sRGB para linear no host antes de enviar ao filtro OIDN (`cleanAux = true`).
   - `normal` (guia): `gbuffer_normal_rough` (`Rgba16Float`), lendo as componentes XYZ mundiais normalizadas em `[-1, 1]`.

3. **Quando roda (e quando NUNCA roda)**:
   - **Nunca na prévia em movimento** (mantém orçamento de 60 fps).
   - **Captura still (`still.rs`)**: executa uma única vez ao concluir todas as amostras no frame final antes do `tonemap`/`bloom`, via `finalize_still_with_ai_denoise`.
   - **Fim do Stage 5 (path tracing em repouso)** (`frame_graph.rs`): dispara apenas em potências de dois a partir de `AI_DENOISE_PT_MILESTONE = 8` amostras acumuladas e ao atingir o teto, atualizando o HDR acumulado para o pós-processamento final.

## Licença e distribuição (Apache-2.0)

- Intel Open Image Denoise é distribuído sob **Apache License 2.0**.
- Cada pacote de componente **deve manter o arquivo `LICENSE.txt`** (junto do `NOTICE` / licença do oneTBB quando incluído) na raiz de `<app_data_dir>/components/oidn`.
- O gerenciador verifica `licensePresent` no `manifest.json` após a extração e exibe a atribuição `(Apache-2.0)` na janela **Configurações › Componentes opcionais**.

## Empacotamento e publicação da release (Linux x86_64, Windows x86_64 e macOS arm64/x86_64)

### Origens suportadas em `desktop/src-tauri/src/oidn_component.rs`

1. **Release do Hestia (padrão)**:
   - Linux x86_64: `https://github.com/hestia-bim/hestia/releases/download/oidn-v2.3.3/hestia-oidn-2.3.3-linux-x86_64.tar.gz`
   - Windows x86_64: `https://github.com/hestia-bim/hestia/releases/download/oidn-v2.3.3/hestia-oidn-2.3.3-windows-x86_64.zip`
   - macOS arm64: `.../oidn-v2.3.3/hestia-oidn-2.3.3-macos-arm64.tar.gz`; macOS x86_64: `.../oidn-v2.3.3/hestia-oidn-2.3.3-macos-x86_64.tar.gz`
     (somente CPU; dylibs oficiais sem alteração; ver `componentes-0.2.7/LEIA-ME.md`, seção 1b). A fonte "intel" no macOS usa o pacote Hestia.
2. **Espelho / URL alternativa oficial Intel (`source: "intel"`)**:
   - Linux x86_64: `https://github.com/RenderKit/oidn/releases/download/v2.3.3/oidn-2.3.3.x86_64.linux.tar.gz`
   - Windows x86_64: `https://github.com/RenderKit/oidn/releases/download/v2.3.3/oidn-2.3.3.x86_64.windows.zip`
3. **Sobrescritas em runtime**:
   - `HESTIA_OIDN_RELEASE_BASE`: prefixo de URL para espelho privado/local.
   - `HESTIA_OIDN_SHA256`: sobrescreve o digest SHA-256 esperado em ambientes de teste/homologação.
   - `HESTIA_OIDN_DIR`: aponta diretamente para uma instalação local existente sem precisar baixar pela UI.

### Estrutura esperada dentro do pacote reduzido (~120 MB)

- **Linux (`hestia-oidn-2.3.3-linux-x86_64.tar.gz`)**:
  - `lib/libOpenImageDenoise.so.2.3.3` (+ symlinks ou `.so.2`/`.so`)
  - `lib/libOpenImageDenoise_core.so.2.3.3`
  - `lib/libOpenImageDenoise_device_cpu.so.2.3.3` (e backends GPU se empacotados)
  - `lib/libtbb.so.12` (e `.so.12.*`)
  - `LICENSE.txt`
- **Windows (`hestia-oidn-2.3.3-windows-x86_64.zip`)**:
  - `bin/OpenImageDenoise.dll`
  - `bin/OpenImageDenoise_core.dll`
  - `bin/OpenImageDenoise_device_cpu.dll`
  - `bin/tbb12.dll`
  - `LICENSE.txt`

### Tabela de SHA-256 (preencher na publicação da tag `oidn-v2.3.3`)

| Origem | Arquivo | Constante em `oidn_component.rs` | SHA-256 esperado |
| --- | --- | --- | --- |
| Hestia Linux | `hestia-oidn-2.3.3-linux-x86_64.tar.gz` | `OIDN_SHA256_HESTIA_LINUX` | preencher no release (recusa placeholder zeroed) |
| Hestia Windows | `hestia-oidn-2.3.3-windows-x86_64.zip` | `OIDN_SHA256_HESTIA_WINDOWS` | preencher no release (recusa placeholder zeroed) |
| Intel Linux | `oidn-2.3.3.x86_64.linux.tar.gz` | `OIDN_SHA256_INTEL_LINUX` | preencher com hash oficial v2.3.3 |
| Intel Windows | `oidn-2.3.3.x86_64.windows.zip` | `OIDN_SHA256_INTEL_WINDOWS` | preencher com hash oficial v2.3.3 |
| Hestia macOS arm64 | `hestia-oidn-2.3.3-macos-arm64.tar.gz` | `sha256_hestia_macos_arm64` (`optional_components.rs`) | `aae10eb4cb04e16236e2f105c557948da6a22b452f0e654a3111b5a152907ad2` |
| Hestia macOS x86_64 | `hestia-oidn-2.3.3-macos-x86_64.tar.gz` | `sha256_hestia_macos_x86_64` (`optional_components.rs`) | `a1f3951ba44e43cbd9c850a4601a8483b08b5a2be2a27a27f7130f6fc89ace15` |

> **Nota de segurança**: `verify_sha256_file` recusa explicitamente o digest placeholder (`0000...0000`) a menos que `HESTIA_OIDN_SHA256` seja fornecido; e `StagingGuard` apaga automaticamente qualquer pasta temporária em erro, mismatch de hash ou cancelamento.

## Validação diferida (aguardando `"pode compilar"`)

- [ ] `cargo fmt --all` e `cargo clippy --all-targets -- -D warnings` em `crates/render` e `desktop/src-tauri`
- [ ] `cargo test -p render-core -p render-post -p render-service --lib`
- [ ] `cargo test --manifest-path desktop/src-tauri/Cargo.toml oidn_component`
- [ ] `npm run -s typecheck`, `vitest`, `eslint`, `node scripts/check-render-contracts.mjs --strict`
- [ ] Validação real com pacote Intel OIDN instalado em `HESTIA_OIDN_DIR`: comparar `cena_still` sem e com `--ai-denoise` em path tracing 8–16 spp (`v5-cena1` / `v5-cena2`) e medir tempo de filtragem em CPU/GPU
