# Tarefas F0 pendentes — prompts prontos para relançar

> **STATUS (F0.37, 2026-11-21): documento HISTÓRICO.** Os prompts abaixo foram **executados** e estão mantidos aqui
> apenas como registro do escopo original:
>
> - **F0.24 — entregue** (`enscape-like/SPEC-ASSETS-TEXTURAS-STREAMING.md`, registrada em `PLANO-EXECUCAO` e
>   `ESTADO-ATUAL`);
> - **F0.25 — entregue** (reextração em `/run/media/dennylson/HD_1TB/enscape-artifacts/`, ver
>   `enscape-like/ARTEFATOS-EXTRACAO.md`);
> - **F0.23 — em entrega**: existem `scripts/check-render-contracts.mjs`, `tests/render/{benchmark,fixtures}` e a
>   entrada npm `check:render-contracts` (`package.json`); ainda faltavam `docs/render/CI.md` e o fechamento do gate
>   (`--strict` verde) no momento desta atualização — acompanhar em `PLANO-EXECUCAO`/`ESTADO-ATUAL`, não aqui.
>
> Não relançar estas tasks sem checar antes os estados acima.

Estas duas tasks foram interrompidas pelo desligamento e não entregaram arquivos.
Relançar como subagente `general`, modelo `opencode-go/deepseek-v4.1-flash`,
sem Ghidra, sem commit, sem alterar código de produção.

---

## F0.23 — Governança, CI e artefatos de benchmark

**Objetivo:** materializar o check que impede atalhos.

**Entregas:**
1. `scripts/check-render-contracts.mjs` (Node puro, sem dependências novas), com:
   - **fonte da cena:** falha se o caminho de render contiver `toDataURL`,
     `toBlob`, `captureStream` ou cópia de canvas como fonte de still;
     arquivo planejado ausente = aviso, não erro até a F1;
   - **protocolo sem pixels:** falha se schemas/paths de render aceitarem
     `png/jpeg/image/frame/pixels/bitmap/screenshot` como payload;
   - **ordem de passes:** valida a tabela canônica
     (`render-frame-graph.json` ou equivalente) contra a lista esperada;
   - **constantes com proveniência:** falha se arquivo de parâmetros de render
     tiver número mágico sem comentário `fonte:`/`spec:`;
   - **features/flags:** toda feature `renderer-only` de
     `TRACEABILITY.md`/`FEATURES-PENDENTES-HESTIA.md` tem flag;
   - saída legível, exit code 0/1, modo `--strict` para o gate.
2. Validar `docs/render/schemas/*.schema.json` e `docs/render/fixtures/*.json`
   (já existem, criados pela F0.22).
3. `docs/render/CI.md`: comandos do gate (`cargo fmt/clippy/test`,
   `npm typecheck/lint/vitest/build`, `check-render-contracts`, benchmark),
   o que é erro vs aviso, como rodar local.
4. Não sobrescrever `TRACEABILITY.md`, `DESVIOS.md`,
   `CHECKLIST-IMPLEMENTACAO.md`, `SCHEMAS.md`, `DECISOES-F0.md`.

**Critérios:** rodar sem dependências novas; não falhar por arquivo planejado
ausente na F0; não alterar código de produção; resumo de 10–15 linhas.

---

## F0.24 — Assets, texturas e streaming

**Objetivo:** mapear como o Enscape carrega, comprime, faz streaming e descarta
texturas/assets, para implementação original em Rust/WGSL.

**Investigação (strings/shaders já extraídos):**
`TextureDataManager`, `SceneTextureCache`, `MaterialTextureRequest`,
`TextureUtils`, `ImageLoader`, `readKTX2`, `BindlessTexturing`,
`TextureFiltering`, `ModelTexturing`, `TextureCompression`, `GPUTexture`,
`GPUMemory`, `AssetDeployment`, `CustomAssetEditor`, `ContentTooling`,
`SceneTextureManagement`.

**Entregas em `docs/render/enscape-like/SPEC-ASSETS-TEXTURAS-STREAMING.md`:**
1. Pipeline de asset: descoberta → download/import → decode → compressão →
   upload → mip.
2. Formatos e compressão (BC/ASTC/raw), quando usa cada um.
3. Streaming/residência: por material/triângulo, prioridade, orçamento,
   eviction.
4. Bindless/arrays, limites e custo.
5. Cache e invalidação; texturas de catálogo vs projeto.
6. Mapa Enscape → Hestia (v1/v2), incluindo o que o Hestia já tem
   (`texturas3d`, catálogo, materiais).
7. Proposta original Rust/WGSL.
8. Confiança/lacunas.
9. O que NÃO copiar.

**Critérios:** cada afirmação com `arquivo:linha`/CVar/string; não inventar;
não alterar outros arquivos; resumo de 10–15 linhas.

---

## Depois das duas

Gate F0: revisar `REVISAO-CONSISTENCIA.md` (C01–C26), confirmar a resolução
pela F0.22, ratificar `D-ESCOPO-TERRENO`, aprovar as specs e só então iniciar F1.
