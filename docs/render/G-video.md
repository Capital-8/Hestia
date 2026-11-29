# G-video — Faixa Inferior de Cenas com Miniaturas & Vídeo por Cenas

Implementação empilhada na branch `render/g-video` (sobre `render/g-ia-denoise`) entregando as frentes **C (Faixa de cenas com miniaturas)** e **D (Vídeo por cenas com geração offline e codificação MP4 opcional via FFmpeg)**.

---

## Frente C — Faixa Inferior de Cenas (`apps/web/src/ui/render/CenasLista.tsx`)

- **Acoplamento fora do HUD**: a faixa `<CenasLista />` passou a ser renderizada abaixo de `<RenderStage />` dentro de `.rv-main` (em vez da lista flutuante `.rv-cenas` no canto superior esquerdo), eliminando a sobreposição ao botão `i` de dicas e ao HUD.
- **Recolhível e lembrada**: alternada pelo botão de faixa na aba Render (`apps/web/src/ui/ribbon/renderTab.tsx`) e persistida em `localStorage` (`hestia.render.scenesStripOpen`).
- **Miniatura `160×90` (`thumb`)**: ao salvar ou regravar uma cena, `apps/web/src/editor/miniaturaCena.ts` lê o último buffer RGBA8 da prévia (`ultimoQuadroPrevia()` em `controlador.ts`) e gera uma miniatura compacta WebP (`0.72`) ou JPEG em `data:image/...` (≤ 128 KiB). Esse utilitário permanece fora de `render/` e `ui/render/` para preservar as regras de contrato (`check-render-contracts.mjs`).
- **24 slots e compatibilidade**: `RENDER_MAX_SAVED_VIEWS` foi ampliado de `9` para `24`. Os atalhos `Ctrl+1…9` e `1…9` continuam mapeados aos 9 primeiros slots; campos aditivos opcionais `thumb?: string` e `order?: number` garantem leitura intacta de projetos antigos.
- **Interações na faixa**: cartão inicial `+ Nova cena`, clique com transição suave SLERP opcional (450 ms, `interpolarTransicaoCamera`), arrastar-e-soltar para reordenar (`reordenarVistas`), e menu contextual/de três pontos com **Renomear**, **Regravar**, **Duplicar** (`duplicarVista`) e **Excluir**.

---

## Frente D — Vídeo por Cenas (`render.video` + Sidecar + FFmpeg LGPL)

### 1. Modelo & Interpolação (`@hestia/model` + `apps/web/src/render/video/interpolacao.ts`)
- Novo bloco aditivo opcional `ProjectRender.video` (`RenderVideoSettings`: `name`, `width`, `height`, `fps` `24 | 30 | 60`, `quality` `'fast' | 'final'`, `samplesPerFrame`, `clips[]` com `{ slot, durationS, transition: 'smooth' | 'cut' | 'hold', animateHour }`).
- **Fora do contrato do fio**: `views` e `video` **não entram** em `RenderSettings` nem alteram `renderSettingsHash`.
- Interpolação contínua com `catmullRomVec3` (posição suavizada por `smoothstep`), `slerpQuat` (rotação esférica) e `interpolarHora` (cruzando meia-noite pelo menor arco quando `animateHour` está ativo).
- Prévia em tempo real na faixa (`VideoStrip.tsx`) com barra arrastável (`▶ / ⏸ / ⏹`) que atualiza câmera e hora da atmosfera sem exigir reconstrução de geometria.

### 2. Contrato do Fio & Sidecar (`render-protocol` + `render-service`)
- Mensagens aditivas opcionais em `crates/render/render-protocol` e `@hestia/plugin-api`:
  - Feature `'video'` em `hello.render.features`.
  - `render.video.request` (`VideoRequest`: `jobId`, `outputDir`, `name`, `width`, `height`, `fps`, `quality`, `samplesPerFrame`, `keyframes[]`, `baseSettings`, `camera`).
  - `render.job.pause` / `render.job.resume` (`PauseToken` por job).
  - Reaproveitamento de `render.job.progress` com campos aditivos opcionais `frame`, `totalFrames` e `phase = 'paused'`.
- **`GpuVideoRenderer` (`crates/render/render-service/src/job/video.rs`)**:
  - Reaproveita o mesmo `FrameGraph` da sessão, mantendo DDGI, nuvens e BVH sem rebuild a cada quadro.
  - **Trava de exposição**: lê/estima `exposure_ev` uma única vez no início e congela o valor em todos os quadros do vídeo (`auto_exposure: Manual` com EV fixo no `FrameGraph::begin_video_frame`), evitando flicker de exposição.
  - Modo `Fast` usa o plano leve de prévia (2 amostras/quadro); modo `Final` usa o `QualityPlan::for_capture` (padrão 16 amostras/quadro) e aplica Intel OIDN quando instalado e habilitado.
  - Grava a sequência numerada `frame_00001.png`, `frame_00002.png`, ... na pasta resolvida pela política da W71 (`resolve_video_dir`).

### 3. Gerenciador Unificado de Componentes Opcionais & Codificação MP4 (`desktop/src-tauri`)
- `optional_components.rs` generaliza o registro de componentes opcionais com máquina de estados independente, verificação SHA-256 obrigatória (recusa hashes zerados de espaço reservado salvo variável de ambiente explícita de desenvolvimento), `StagingGuard` RAII e preservação de arquivos de licença:
  - `oidn`: Intel Open Image Denoise (`Apache-2.0`, ~120 MB).
  - `ffmpeg`: binário externo FFmpeg LGPL (`LGPL-3.0-or-later`, ~47 MB de download), permissão `+x` no Linux/macOS e aviso de licença gravado no diretório instalado.
- `video_encode.rs`: executa `ffmpeg` **diretamente sem shell** (`std::process::Command::new(bin).args(...)`) com prioridade estrita:
  1. Componente opcional `'ffmpeg'` instalado em Configurações › Componentes opcionais;
  2. Binário `'ffmpeg'` no `PATH` do sistema;
  3. Caso ausente, preserva os PNGs intactos e retorna `warning: "ffmpeg_missing"` para a UI exibir o atalho de instalação.
- Argumentos fixos: `-framerate <fps> -i frame_%05d.png -c:v libx264 -pix_fmt yuv420p -crf 18 -movflags +faststart <saida>.mp4` (com fallback automático para `libopenh264` LGPL caso `libx264` não esteja compilado).
- macOS: a ordem de encoders é `h264_videotoolbox` (nativo do sistema, LGPL-compatível) e depois `libopenh264`, sem `libx264`
  (GPL). Argumentos: `-c:v h264_videotoolbox -q:v 65 -allow_sw 1 -pix_fmt yuv420p -movflags +faststart`. O pacote macOS do
  componente é gerado por `.github/workflows/build-componentes.yml`.

---

## Plano de Validação Pós-Liberação (`"pode compilar"`)

> Nenhuma compilação, lint, typecheck, teste ou execução GPU foi rodada até a liberação explícita da máquina pelo usuário. Assim que liberar:

1. **Ordem de validação nas branches empilhadas**:
   - Primeiro `render/g-foto`, depois `render/g-ia-denoise`, por fim `render/g-video`.
2. **CPU / Contratos / Front-end**:
   - `cd crates/render && nice CARGO_TARGET_DIR=$HOME/.cache/hestia-target-gemini cargo fmt --all --check`
   - `nice CARGO_TARGET_DIR=$HOME/.cache/hestia-target-gemini cargo clippy --all-targets -- -D warnings`
   - `nice CARGO_TARGET_DIR=$HOME/.cache/hestia-target-gemini cargo test -p render-protocol -p render-service --lib`
   - `cd ../../desktop/src-tauri && nice CARGO_TARGET_DIR=$HOME/.cache/hestia-target-gemini cargo test optional_components video_encode`
   - `NODE_OPTIONS=--max-old-space-size=6144 npm run -s typecheck`
   - `npx eslint packages/model/src/renderSettings.ts apps/web/src/ui/render/CenasLista.tsx apps/web/src/ui/render/VideoStrip.tsx apps/web/src/ui/render/RenderView.tsx`
   - `npx vitest run packages/model/src/renderSettings.test.ts apps/web/src/render/camera/vistas.test.ts apps/web/src/render/video/interpolacao.test.ts apps/web/src/ui/render/cenas-video.test.ts apps/web/src/editor/optionalComponents.test.ts apps/web/src/editor/i18n/areas/render.test.ts`
   - `node scripts/check-render-contracts.mjs --strict`
3. **Benchmark GPU (com o app Hestia FECHADO)**:
   - Executar `examples/video_bench.rs` nas cenas de 3 pontos-chave em `1280×720 @ 30 fps` (`Fast` e `Final`) para medir tempo total, ms/quadro, ausência de saltos de luminância (`ev` travado) e registrar quadros/comparações em `~/hestia-tools/gemini/g-video/`.
