# G-materiais — Materiais com textura real e aba Texturas do render

Entrega da **Tarefa A** na branch `render/g-materiais` (baseada em `render/w9-integra`, sem merge).

## 1. O que já existia na base

Antes desta tarefa, a pipeline de materiais e texturas já contava com grande parte da infraestrutura das fichas W55 (PBR estendido) e W56 (texturas completas da biblioteca):

- **Modelo e exportação de cena (`packages/model`, `apps/web`)**: `MaterialAparencia.textura` (`imagemId`, `escalaMetros`, `rotacao`, `deslocamento`, `repetir`), catálogo base em `packages/model/src/catalogoMateriaisExtras.ts` (3 materiais com textura: `mat_madeira_clara`, `mat_madeira_escura`, `mat_marmore_branco`), conversão em `apps/web/src/plugins/sceneTexturas.ts`, resolução online via `apps/web/src/editor/texturasOnline.ts`, `apps/web/src/editor/texturas3d.ts` (somente cor para texturas básicas locais) e `apps/web/src/render/integracao/complementosTextura.ts` (complementação de `normal`/`roughness`/`ao` apenas quando presentes no catálogo online).
- **RenderSettings (`packages/model/src/renderSettings.ts`)**: `quality.textures` (`'auto' | '2k' | '4k' | '8k'`) já existia no schema e era convertido em `texture_max_side` no `render-core`, porém não era exposto na UI nem aplicava reamostragem na carga de texturas na GPU.
- **Renderer Rust (`crates/render`)**: `MaterialGpu` e `gbuffer.wgsl` já suportavam 6 texturas por material (`albedo`, `normal`, `roughness`, `metallic`, `ao`, `emissive`), transformação UV com escala em metros + rotação + deslocamento, projeção planar ortogonal por eixo dominante quando não há UV na malha, espaço tangente ortonormal e conversão DirectX/OpenGL.
- **Painel Render (`apps/web/src/ui/render/panel/RenderSection.tsx`)**: a seção `textures` constava apenas em `FUTURE_SECTIONS` (fase `"F2"`), sem corpo nem controles.

## 2. O que mudou

### Contrato do fio e modelo (aditivo)
- **`packages/model/src/materialBlocks.ts` e `materialUnico.ts`**: campo opcional `variacao?: boolean` em `MaterialTextura` / `Mapeamento` (omitido quando falso para manter projetos antigos idênticos).
- **`packages/plugin-api/src/scene.ts`, `renderSceneValidators.ts` e `apps/web/src/plugins/sceneTexturas.ts`**: campo opcional `variation?: boolean` em `TextureMapping`, omitido quando falso.
- **`packages/model/src/renderSettings.ts`, `packages/plugin-api/src/renderProtocol*.ts` e `crates/render/render-core/src/{scene,settings}.rs`**: novo bloco aditivo opcional `textures: { normalStrength: number, antiTiling: boolean }` em `ProjectRender` e `RenderSettings` (`normalStrength` em `0..2`, padrão `1`; `antiTiling` padrão `false`), preservando `LEGACY_HASH` e o comportamento visual anterior quando ausente.

### Renderer Rust (`crates/render/render-raster` e `render-service`)
- **Projeção triplanar e caminho rápido planar (`gbuffer.wgsl`, `params.rs`, `material.rs`)**:
  - Faces alinhadas aos eixos (paredes, pisos e caixas ortogonais com `max(|n|) >= 0.98`, `TRIPLANAR_AXIS_ALIGN_COS = 0.98`) ou malhas com UV explícita mantêm amostragem 1-tap planar com derivadas em fluxo de controle uniforme (`textureSampleGrad`).
  - Superfícies curvas ou inclinadas sem UV de malha (`!mesh_uv && max(|n|) < 0.98`) passam a usar projeção triplanar suave com expoente de nitidez `TRIPLANAR_BLEND_POWER = 4.0` e mistura de normais no espaço de mundo.
- **Anti-repetição estocástica (stochastic tiling)**:
  - Ativado por material (`variation`) ou globalmente (`settings.textures.antiTiling`) via bit `MATERIAL_FLAG_ANTI_TILING = 16` nos flags do material.
  - Mistura 3 células de grade simplex (`stochastic_simplex_taps`) com deslocamento pseudo-aleatório por célula preservando derivadas corretas. Desligado por padrão.
- **Intensidade global do relevo (`normalStrength`) e resolução máxima (`quality.textures`)**:
  - `MaterialUploadConfig` propaga `effective_normal_scale` para `normal_scale` dos materiais e `effective_anti_tiling` para os flags.
  - `texture_cpu.rs` (`downscale_to_max_side`) e `upload.rs` (`upload_scene_with_config`) aplicam o limite `plan.texture_max_side` (`2k` -> 2048 px, `4k` -> 4096 px, `8k` -> 8192 px) no upload para a GPU, limpando o cache quando o limite muda.

### 10 materiais CC0 com mapas locais e escala física
- Expansão de `DEFAULT_MATERIALS` (`packages/model/src/catalogoMateriaisExtras.ts`) com 10 materiais de arquitetura prontos e `TEXTURAS_BASICAS_MAPAS` em 512×512 WebP em `apps/web/public/texturas-basicas/` (uso local em `texturas3d.ts` e `complementosTextura.ts` com flag `locais: emDesktopComRender()` em `cenaHost.ts`, mantendo testes online da W56 intactos quando `locais` está desligado):

| ID do material | Nome | Fonte ambientCG (Licença CC0 1.0) | Mapas locais | Escala física (m) |
|---|---|---|---|---|
| `mat_madeira_clara` | Madeira clara | [`Wood022`](https://ambientcg.com/view?id=Wood022) | Color, NormalGL, Roughness | `1,20` |
| `mat_madeira_escura` | Madeira escura | [`Wood051`](https://ambientcg.com/view?id=Wood051) | Color, NormalGL, Roughness | `1,20` |
| `mat_marmore_branco` | Mármore branco | [`Marble001`](https://ambientcg.com/view?id=Marble001) | Color, NormalGL, Roughness | `1,60` |
| `mat_porcelanato` | Porcelanato | [`Tiles074`](https://ambientcg.com/view?id=Tiles074) | Color, NormalGL, Roughness | `1,20` |
| `mat_ceramica_revestimento` | Cerâmica | [`Tiles093`](https://ambientcg.com/view?id=Tiles093) | Color, NormalGL, Roughness, AO | `0,90` |
| `mat_concreto_aparente` | Concreto aparente | [`Concrete034`](https://ambientcg.com/view?id=Concrete034) | Color, NormalGL, Roughness | `2,00` |
| `mat_tecido_linho` | Tecido linho | [`Fabric030`](https://ambientcg.com/view?id=Fabric030) | Color, NormalGL, Roughness, AO | `0,45` |
| `mat_pintura_texturizada` | Pintura texturizada | [`Plaster003`](https://ambientcg.com/view?id=Plaster003) | Color, NormalGL, Roughness | `1,20` |
| `mat_metal_escovado` | Metal escovado | [`Metal032`](https://ambientcg.com/view?id=Metal032) | Color, NormalGL, Roughness | `0,60` |
| `mat_piso_vinilico` | Piso vinílico | [`WoodFloor043`](https://ambientcg.com/view?id=WoodFloor043) | Color, NormalGL, Roughness, AO | `1,50` |

### Interface e i18n (7 idiomas)
- **Aba "Texturas" no painel Render (`TexturesSection.tsx`, `RenderPanel.tsx`, `RenderSection.tsx`, `projectSettings.ts`, `RenderView.tsx`)**: removida de `FUTURE_SECTIONS` (preservando `'lighting'` na fila e a ordem DOM esperada pelos testes) com qualidade máxima das texturas (`auto`/`2k`/`4k`/`8k`), intensidade do relevo (`0..2×`, com prévia contínua + commit/reset único) e anti-repetição global.
- **Propriedades do material (`TabAparencia.tsx`)**: quando o material possui textura de imagem, exibe escala em metros, rotação em graus e variação anti-repetição por material.
- **Traduções nos 7 idiomas (`pt`, `en`, `es`, `de`, `fr`, `it`, `pl`)**: `apps/web/src/editor/i18n/areas/render.ts` e `dialogs-materiais*.ts`.

## 3. Verificações e medidas

### Testes e contratos
- `node scripts/check-render-contracts.mjs --strict` e `node scripts/check-render-boundaries.mjs`: aprovados.
- `cargo fmt --all -- --check` e `cargo clippy --all-targets -- -D warnings`: aprovados sem avisos.
- `cargo test -p render-core -p render-raster -p render-service --lib`: `render-core` (61 aprovados), `render-raster` (291 aprovados), `render-service` (231 aprovados, 2 GPU ignorados no modo `--lib`), além de `hash` (10/10) e `shader_validate` (25/25).
- `npm run -s typecheck`, `eslint` nos arquivos alterados e Vitest:
  - Suítes de painel e i18n (8 arquivos / 93 testes: `render.test.ts`, `panel.test.ts`, `project-sections.test.ts`, `textures-section.test.ts`, `ceu-section.test.ts`, `sun-section.test.ts`, `camera-lens.test.ts`, `camera-grade.test.ts`), suítes de materiais e catálogo (8 arquivos / 63 testes + 7 arquivos de `i18n`/`dialogs/materials` aprovados).
  - *Nota*: `npm run -s test:i18n` não concluiu a etapa de browser porque o binário `chromium-1255` do Playwright não está instalado em `~/.cache/ms-playwright`; toda a checagem de chaves/placeholders em `apps/web/src/editor/i18n/` passou no Vitest. Na execução ampla de `packages/model/src/`, os mesmos 2 testes pré-existentes na `render/w9-integra` (`renderCommands.test.ts:62` e `conectores.test.ts`) já falhavam antes da tarefa.

### Orçamento de tempo em GPU (`orcamento` @ 1280×720, AMD Radeon RX 580 2048SP / RADV POLARIS10)

Medições de referência em `release` (120 quadros de aquecimento + 120 medidos):

| Variante | Antes mediana (ms) | Antes p95 (ms) | Depois mediana (ms) | Depois p95 (ms) | Delta mediana |
|---|---:|---:|---:|---:|---:|
| `base (padrão)` | 8.09 | 8.89 | 8.51 | 8.82 | +0.42 ms |
| `preset: draft` | 9.76 | 10.52 | 9.98 | 11.04 | +0.22 ms |
| `preset: balanced` | 15.68 | 17.49 | 15.77 | 17.13 | +0.09 ms |
| `preset: high` | 24.70 | 25.68 | 24.92 | 26.13 | +0.22 ms |

*(Observação: a primeira execução logo após a compilação release marcou `base (padrão)` transitório de 15.27 ms com `balanced` em 15.71 ms; a segunda execução em estado estável confirmou `base` em 8.51 ms e `balanced` em 15.77 ms).*

### Imagens `cena_still` (padrão = imagem preservada)
- **Noite (`v3-cena2`)**:
  - Antes: `~/hestia-tools/gemini/g-materiais/antes/v3-cena2-previa.png` (`lum=167.8/255`), `~/hestia-tools/gemini/g-materiais/antes/v3-cena2-captura.png` (`lum=169.0/255`, `ev=-1.892`)
  - Depois: `~/hestia-tools/gemini/g-materiais/depois/v3-cena2-previa.png` (`lum=167.8/255`), `~/hestia-tools/gemini/g-materiais/depois/v3-cena2-captura.png` (`lum=169.0/255`, `ev=-1.892`)
- **Dia (`v3i-cena1`)**:
  - Antes: `~/hestia-tools/gemini/g-materiais/antes/v3i-cena1-previa.png` (`lum=97.0/255`), `~/hestia-tools/gemini/g-materiais/antes/v3i-cena1-captura.png` (`lum=96.7/255`, `ev=-4.0`)
  - Depois: `~/hestia-tools/gemini/g-materiais/depois/v3i-cena1-previa.png` (`lum=96.9/255`), `~/hestia-tools/gemini/g-materiais/depois/v3i-cena1-captura.png` (`lum=96.7/255`, `ev=-4.0`)
