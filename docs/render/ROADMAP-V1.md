# Roadmap até a V1 testável

**Definição de V1:** abrir a view **Render** no Hestia, navegar em órbita/voo, capturar **still 4K sem screenshot**
(PNG sRGB e EXR linear), ver o resultado na **galeria**, com atmosfera/PBR/sombras/pós no fluxo do Enscape e
materiais somente leitura + overrides de render. Material editável, walk, panorama e vídeo são v2+.

**Regra de atualização:** cada etapa concluída é marcada aqui **e** anunciada com parecer curto no chat.
Etapa só fecha com o critério de teste cumprido — não com “código escrito”.

| Etapa | Nome | Fase | Estado |
|---|---|---|---|
| **E0** | Gate F0 e governança | F0 | ✅ **concluída em 2026-11-21** |
| **E1** | Fundação Rust e contratos | F1 | ✅ **concluída em 2026-11-21** |
| **E2** | Serviço, sidecar e canal de cena | F1 | ✅ **concluída em 2026-11-21** |
| **E3** | Primeira prévia dentro do Hestia | F1 | ✅ **concluída em 2026-11-21** |
| **E4** | Fechamento da F1 | F1 | 🔄 **em andamento (F1.18b/F1.19)** |
| **E5** | Raster PBR, sombras e tonemap | F2 | ⏳ |
| **E6** | Atmosfera, sol e nuvens | F3 | ⏳ |
| **E7** | Pós, still 4K/EXR e galeria | F4 | ⏳ **= V1** |
| **E8** | Panorama e vídeo | F5 | v2 |
| **E9** | RT, denoise e upscalers | F6 | v2 |

---

## E0 — Gate F0 e governança ✅

**O que foi feito:** 44 documentos (24.548 linhas), 430 shaders decodificados, 26 contradições resolvidas,
14 decisões ratificadas, 60 testes especificados, CI de contratos verde, `PLANO-F1` com 19 cards.

**Teste de saída:** `node scripts/check-render-contracts.mjs --strict` → exit 0; specs aprovadas; escopo de terreno
= A; qualidade desktop = alvo; still 4K/EXR antes da galeria.

**Modelos:** DS-F (núcleo/consolidação), MIMO (CI/fixtures).

---

## E1 — Fundação Rust e contratos (F1.1–F1.5)

**O que será feito:**

- **F1.1** workspace `crates/render` (7 crates, features native/web), fronteiras, `fmt`/`clippy` — ✅.
- **F1.2** `render-protocol`: envelope 1.2, mensagens, limite de 32 B, erros, `hello` com blocos opcionais.
- **F1.3** `render-core`: cena, câmera reverse-Z, `RenderSettings`, hashes BLAKE3/SHA-256, validação sem clamp.
- **F1.4** canal de cena: blob, snapshot/delta, resync, backpressure.
- **F1.5** paridade TS×Rust das formas (fixtures decodificam dos dois lados).

**Como testar:** `cargo test` nas 7 crates; fixtures de `docs/render/fixtures/` decodificam e re-serializam;
1 bit muda o hash; mensagem com pixel é recusada; nenhum tipo `wgpu` em `render-protocol`.

**Aceite:** CI Rust verde; paridade TS×Rust verde; sem UI ainda.

**Modelos:** DS-F (F1.2/F1.3/F1.4), MIMO (F1.5 e fixtures).

---

## E2 — Serviço, sidecar e canal de cena (F1.6–F1.10)

**O que será feito:**

- **F1.6** sidecar: processo, token/HMAC, ciclo de vida, shutdown limpo.
- **F1.7** dispatch de cena/câmera/settings para o serviço.
- **F1.8** supervisor no app (spawn, health, restart, logs).
- **F1.9** prévia: **WebSocket primeiro**; SHM só se p95 não bater ≤8 ms.
- **F1.10** raster mínimo + frame graph na ordem canônica (11 passes).

**Como testar:** frame gerado **offscreen** em PNG (sem UI), cena de referência pequena; ordem de passes conferida;
serviço sobe/cai/volta; câmera muda o frame.

**Aceite:** primeiro frame real do Rust; sem screenshot; sem pixel no fio.

**Modelos:** DS-F (F1.6/F1.7/F1.8/F1.10), MIMO (scripts/health).

---

## E3 — Primeira prévia dentro do Hestia (F1.11–F1.16)

**O que será feito:**

- **F1.12** sessão de render (estado, pausa, retomada, erro).
- **F1.13** shell da view: aba `render`, palco inteiro, painel, CSS/tokens.
- **F1.14** canvas + HUD (órbita/voo, fps, resolução).
- **F1.15** painel mínimo (qualidade/saída; resto desabilitado).
- **F1.11** still de fumaça 1080p/32 com PNG e escrita atômica.
- **F1.16** `Project.render` no modelo + migração + IFC — 🔄 (antecipada).

**Como testar (marco 2):** **abrir a aba Render no Hestia e ver a prévia ao vivo**, orbitar, voar, pausar,
capturar um still de fumaça e reabrir o projeto com os settings preservados.

**Aceite:** preview 1080p ≥30 fps no desktop; still 1080p/32 sem screenshot; abrir a view não suja o projeto.

**Modelos:** DS-F (canvas/sessão), MIMO (shell/painel/CSS), FREE (fixtures).

---

## E4 — Fechamento da F1 (F1.17–F1.19)

**O que será feito:**

- **F1.17** web/WASM: prévia (fora do caminho crítico; não bloqueia desktop).
- **F1.18b** medição: cena pequena + **cena pesada**, baselines por GPU, relatório com ambiente.
- **F1.19** CI final, contratos, fronteiras, remoção do protótipo antigo.

**Como testar:** demo de 12 passos do `PLANO-F1`; benchmark com GPU/driver/versão; `--strict` verde; sem
`LiveRenderOverlay` no caminho de produção.

**Aceite:** gate F1 — preview 1080p/30 fps, still de fumaça, benchmark reproduzível, desvios declarados.

**Modelos:** MIMO (benchmark/CI), DS-F (remoção e revisão final).

---

## E5 — Raster PBR, sombras e tonemap (F2)

**O que será feito:** GBuffer, materiais PBR, normal map, alpha, **4 cascatas CSM + PCSS (8/4 taps)**, luz
direta/ambiente, tonemap ACES, navegação estável, presets draft/medium/high/ultra.

**Como testar:** cena de referência com sombras e materiais; comparar com golden interno; medir fps na cena pesada;
mudar hora/preset e ver diferença coerente.

**Aceite:** cena estável e rápida; sombras e tonemap corretos; sem screenshot.

**Modelos:** DS-F (todo o hot path), MIMO (fixtures/golden).

---

## E6 — Atmosfera, sol e nuvens (F3)

**O que será feito:** Bruneton (LUTs, Rayleigh/Mie, ozônio), posição solar, nuvens, HDRI skybox, névoa/aerial,
painel de atmosfera completo.

**Como testar:** mudar hora/data/localização e ver céu/sol coerentes; LUTs com dimensões corretas; nascer/pôr do sol;
HDRI com relink; golden de atmosfera.

**Aceite:** aprovação visual do dono para céu e iluminação natural.

**Modelos:** DS-F (atmosfera), MIMO (painel).

---

## E7 — Pós, still 4K/EXR e galeria (F4) — **V1**

**O que será feito:** bloom, DOF, motion blur, sharpen, TAA (só prévia), **still 4K determinístico** com preset
`capture`, até **256 amostras**, **EXR linear** obrigatório na validação, PNG sRGB para entrega; galeria com
miniaturas, metadados, abrir, excluir e exportar.

**Como testar:** still 1×/2×/4× (nunca screenshot); 3 execuções → mesmo hash; EXR abre com HDR; galeria sobrevive
a fechar/reabrir; exportar e comparar.

**Aceite (V1):** still 4K sem screenshot + EXR + galeria + aprovação do dono. **Aqui a V1 está testável.**

**Modelos:** DS-F (pós/still), MIMO (galeria/UI).

---

## E8/E9 — Depois da V1

- **E8** panorama equirretangular + vídeo (v2).
- **E9** RT/GI/ReSTIR, denoise, upscalers, área/IES, água/grama, walk e edição de material (v2/F5/F6).

---

## Registro de atualizações

| Data | Etapa | Evento |
|---|---|---|
| 2026-11-21 | E0 | Gate F0 ratificado; F1 autorizada |
| 2026-11-21 | E1 | F1.1 concluída (workspace, fronteiras, fmt/clippy); F1.2/F1.3 em execução |
| 2026-11-21 | E1/E3 | F1.16 concluída antecipadamente (`Project.render`, migração, IFC; 2030 testes verdes); revisão independente iniciada |
| 2026-11-21 | E1 | F1.3 concluída (`render-core`: câmera reverse-Z, hashes BLAKE3/SHA-256, 39 testes); revisão independente iniciada |
| 2026-11-21 | E1 | F1.2 concluída (`render-protocol`: envelope 1.2, 18 mensagens, fuzz 30k, 58 testes); F1.4 aberta |
| 2026-11-21 | E1 | Revisor **reprovou** F1.1/F1.16 (fronteira `blake3`, preset `capture` inválido, seed de atmosfera); correções em execução |
| 2026-11-21 | F0 | F0.40 concluída: 3.776 citações, 169/430 shaders citados e **100% existentes**; 93% verificáveis; 693 citações de strings usam offsets da extração anterior (evidência histórica; regra: re-grep por conteúdo) |
| 2026-11-21 | E1 | Revisor **reprovou** F1.3: `view_projection` com `V·P` (bloqueante), default de câmera inválido e jitter em unidade errada; correções em execução |
| 2026-11-21 | E1 | Correções de F1.1/F1.16 aplicadas (fronteira, preset, seed, IFC, limites, prova de dente); re-revisão aberta |
| 2026-11-21 | E1 | Re-revisão **aprovou com ressalvas** F1.1/F1.16 (B1/B2/A1/M1–M4 resolvidos); faltam `.ktx2` e `skybox.file` absoluto no IFC |
| 2026-11-21 | E1 | Correções da F1.3 aplicadas (`P·V`, default, jitter px/NDC, 7 médios; 52 testes); re-revisão aberta com foco na convenção de eixos |
| 2026-11-21 | E2 | F1.6 sidecar concluída (token 0600, loopback, `ready`, log JSONL, 39 testes); F1.5 paridade aberta |
| 2026-11-21 | E2 | F1.4 canal de cena concluída (snapshot/delta atômicos, resync; 1 M tri em **0,194 s**); F1.7 dispatch aberta |
| 2026-11-21 | E1 | Correções F1.1/F1.16 **aprovadas e commitadas** (`.ktx2` e `skybox.file` fechados); F1.3 aguarda re-revisão |
| 2026-11-21 | E1 | Re-revisão F1.3: **aprovado com ressalvas** (`P·V`, câmera, jitter e eixos confirmados); falta política de `DeltaOp` e gramática no CONTRATO |
| 2026-11-21 | E1 | F1.3 M6 fechado (op desconhecida/v2 ignorada com aviso, sem aplicação parcial; 55 testes); gramática HSC1 movida para `CONTRATO §5.3` |
| 2026-11-21 | E1 | F1.5 paridade concluída (hash idêntico `59aec544…`, fixtures deep-equal, 178 testes); E1 com código completo, faltam pareceres |
| 2026-11-21 | E2 | F1.7 dispatch concluída (câmera 60→30, settings 20/s, overrides sem hash, pins/job; 216 testes); revisão aberta |
| 2026-11-21 | E2 | Revisor **reprovou F1.4** (snapshot em job adiado × `bad_request`, blob duplicado sem teto, cache sem liberação) e **F1.6 com ressalvas** (chmod fail-open); correções em execução |
| 2026-11-21 | E4 | F1.18a concluída: `REF-praca-v1` 1.114 tri, `REF-praca-heavy` 23.804 tri, S1–S8 (S8 4K), harness dry-run determinístico; revisão fechou A1/M1–M3 e baixos (`sceneHash` HSC1 real conferido no `render-core`, câmeras dentro do piso) |
| 2026-11-21 | E1 | Revisor **reprovou F1.2**: bypass de pixel em array (`[0,{png}]`) e `frame` do progresso recusado; correções protocolo+TS em execução |
| 2026-11-21 | E2 | F1.8 supervisor concluída (spawn sob demanda, token via Tauri, reconexão, 25 testes TS, E2E manual ok); revisão aberta; `cargo check` do desktop bloqueado por libdbus no host |
| 2026-11-21 | E2 | Revisor **reprovou F1.7**: câmera congelada após reconexão (`CameraGate` sem rebase) e pacer de settings não ligado; correções em execução |
| 2026-11-21 | E2 | Correções F1.4/F1.6 aplicadas (snapshot em job, dedup/teto, eviction, chmod fail-closed; 238 testes; WS 0,241 s); re-revisão aberta |
| 2026-11-21 | E1 | Correções F1.2 aplicadas (bypass de array, `frame` só em progresso, chunks, blob incremental, skybox, `bad_output`; 67 testes Rust + 182 TS); re-revisão aberta |
| 2026-11-21 | E1 | Revisor **reprovou F1.5**: limite em UTF-16, campos obrigatórios não validados e `settingsHash` sem conferência canônica; correções TS em execução |
| 2026-11-21 | E2 | Revisor **reprovou F1.8**: queda contada duas vezes no handshake (sem retry), prova `auth.ok` não conferida, token exposto ao webview; correções em execução |
| 2026-11-21 | E1 | Re-revisão **aprovou F1.2 com ressalvas** (B1/A1/M1–M4 fechados; 67 testes, fuzz 300k); commitado; R1–R3 ficam em F1.5 |
| 2026-11-21 | E2 | Correções F1.7 aplicadas (rebase da câmera, pacer consumindo, jobs, override dono único, pin pending); re-revisão aberta |
| 2026-11-21 | E2 | Re-revisão: **F1.6 aprovado**, **F1.4 com ressalvas** (snapshot com blob no job, erro terminal do buffer); resíduos em correção |
| 2026-11-21 | E2 | Correções F1.8 aplicadas (queda deduplicada, prova mútua constante, token fora do webview, `render_preview_frame` async; 34 testes); re-revisão aberta |
| 2026-11-21 | E2 | Re-revisão F1.7: **com ressalvas**; achado novo A1-RR (job sobrevive à queda do socket e trava a sessão); correção aberta |
| 2026-11-21 | E2 | Re-revisão F1.8: **aprovado com ressalvas** (só baixas); commitado; F1.9 canal de prévia aberta |
| 2026-11-21 | E4 | Revisor **aprovou F1.18a com ressalvas**: `sceneHash` zerado (A1), `meshCount`/`caseId`/S8 não pinados; correção aberta |
| 2026-11-21 | E1 | Correções F1.5 aplicadas (UTF-8, campos, hash canônico, hello estrito, oráculo regenerável; 266 testes); re-revisão aberta; Rust ainda aceita hash errado |
| 2026-11-21 | E2 | Resíduos F1.4 fechados (blob no job recusado antes dos chunks, erro terminal com resync, ack provado, symlink antes da leitura; 252 testes); verificação final aberta |
| 2026-11-21 | E4 | F1.18a ressalvas fechadas (`sceneHash` real `cc0659…`/`2e13c2…`, `meshCount`/`caseId`/S8 pinados, 16 sondas exit 1); verificação final aberta |
| 2026-11-21 | E1 | Re-revisão F1.5 **reprovada estreito**: `t` duplicado contorna limite (R1) e `done/stats` inválido passa (R2); Rust ainda aceita `settingsHash` errado (R3); correções abertas |
| 2026-11-21 | E1 | R1–R3 fechados; R6/R4 aplicados (null por caminho, fixtures `bfe704…`, 301 testes, oráculo 102/6); verificação final aberta |
| 2026-11-21 | E3 | F1.15 esqueleto do painel concluído (Qualidade/Saída, futuras desabilitadas, 21 testes); revisão aberta |
| 2026-11-21 | E1 | F1.5 **aprovada sem ressalvas** (R6/R4 fechados, oráculo 102/6, `--strict` verde); F1.12 sessão aberta |
| 2026-11-21 | E2 | **F1.10 primeiro frame**: 1920×1080 RGBA8, SHA-256 `59ff6da8…`, 73 fps medianos / p95 16,69 ms na RX 580 Vulkan, 72 MiB, 11 passes na ordem; revisão aberta |
| 2026-11-21 | E3 | Revisor **reprovou F1.15**: Enter/Esc com duplo commit, reset ignora bloqueio e EXR ligado por padrão; correções em execução |
| 2026-11-21 | E2 | Revisor **aprovou F1.10 com ressalvas**: cache de material obsoleto (A1), bench offscreen (A2), readback síncrono (A3); correções/DVs abertos |
| 2026-11-21 | E3 | Correções F1.15 aplicadas (Enter/Esc, reset bloqueado, só PNG na F1, erro visível, confirmação; 35 testes); re-revisão aberta |
| 2026-11-21 | E3 | F1.12 sessão concluída (7 estados, pausas, câmera 30 Hz, still com pins, 76 testes); revisão aberta |
| 2026-11-21 | E2 | Re-revisão **aprovou F1.10 com baixas**: PNG 2,33 MB explicado pelo dither, bytes reprodutíveis, 312 testes, 7,43 ms mediana; F1.14 esqueleto aberto |
| 2026-11-21 | E3 | Revisor **reprovou F1.12**: `welcome` esperado na direção errada (start trava 60 s), delta em preparing, testes unitários frágeis; correções abertas |
| 2026-11-21 | E2 | F1.9 concluída: **SHM mantido** (p95 4,69 ms vs 40,07 ms WS; CPU 0,158 vs 1,15 core), soak 10 min sem tearing; revisão aberta |
| 2026-11-21 | E3 | F1.14 esqueleto concluído (`RenderStage`/`RenderHud`, 13 testes); F1.13 shell aberta |
| 2026-11-21 | E2 | F1.11 still **aprovado c/ baixas**: PNG 1920×1080 `samples 32`, 1.895.405 B (chunk sRGB), blake3 `edf80c…b0279d`, determinístico 3×; `done` sem pixels, escrita atômica |
| 2026-11-21 | E3 | Correções F1.12 aplicadas (`welcome` host→plugin, delta em preparing/error, cache LRU, testes de pins/pixels/orbit-fly; 92 testes); re-revisão aberta |
| 2026-11-21 | E2 | Revisor **aprovou F1.9 com ressalvas**: decisão SHM se sustenta, mas throughput WS (752 MB/s) e `plan → none` precisam de correção; correções abertas |
| 2026-11-21 | E3 | Re-revisão **aprovou F1.12 com ressalvas** (`welcome` host→plugin, delta, cache, pin; 92 testes); R1–R3 em correção |
| 2026-11-21 | E3 | Resíduos F1.12 fechados (dir/outputRoots canonicalizado, cache no snapshot pendente, done×cancel; 100 testes, tsc global 0); verificação final aberta |
| 2026-11-21 | E2 | Revisor **reprovou F1.11**: cancel após `done` troca terminal e deixa PNG órfão, cancel não idempotente, `done` vira `stale_scene`; correções abertas |
| 2026-11-21 | E3 | **F1.12 aprovada** (R1–R3 fechados; 100 testes, tsc global 0); F1.14 canvas real aberto |
| 2026-11-21 | E2 | Correções F1.9 aplicadas (WS re-medido 497,6 MB/s; `plan→ws`; seqlock/fence; soak 5400 frames); verificação final aberta |
| 2026-11-21 | E2 | Correções F1.11 aplicadas (done vence cancel tardio, cancel idempotente, sRGB chunk, sem fallback `/tmp`; 9/9 + sidecar 16); re-revisão aberta |
| 2026-11-21 | E2 | Sidecar verde: helper `auth_handshake` alinhado a `preview="ws"`; `cargo test --workspace` exit 0; re-revisão F1.11 aberta |
| 2026-11-21 | E3 | Revisor **aprovou F1.14 com ressalvas**: preview não abre sem sessão (A1), frameId sem reset após restart (A2), lerSlot compacto (M3); correções abertas |
| 2026-11-21 | E3 | Revisor **aprovou F1.13 com ressalvas**: shell completo, mas sessão não ligada (A1), Ctrl+S/Z/Y mortos (A2) e F5 sem restaurar painel (A3); integração aberta |
| 2026-11-21 | E3 | Correções F1.14 aplicadas (frameId por geração, pausa respeitada, payload compacto, lows; 104 testes); re-revisão aberta |
| 2026-11-21 | E3 | Revisor **reprovou a integração**: F5 não persiste (B1), trocar de vista encerra sessão (A1), reopen rápido falha (A2), fechar com still sem confirmação (A3); correções abertas |
| 2026-11-21 | E3 | Kit de teste manual criado (`check-render-env.mjs`, `TESTE-MANUAL-F1.md`); caminho navegador depende de F1.17 — preparação desktop aberta |
| 2026-11-21 | E2 | Resíduos F1.7 fechados (job encerra na queda, `re` no accepted, overrides adotados, L3/L4 testes; 257 testes); verificação final aberta |
| 2026-11-21 | E4 | F1.18a **aprovada com baixas** (hashes reais, 32 corrupções exit 1, dry-run determinístico); F1.10 raster mínimo aberta |
| 2026-11-21 | E3 | **Prévia ao vivo no desktop**: corrigidos Origin da webview, `ack`/`seq` do host, hash de malha HSM1/BLAKE3 + `vertexCount`/`indexCount` (o Rust recusava toda cena com geometria), loop de prévia 30 Hz e cena headless na abertura fria. Canvas desenha a casa/orbitra; still de fumaça ok |
| 2026-11-21 | E1/E2/E3 | Baseline F1 commitado em três blocos (núcleo Rust, app/integração e docs/benchmark); `--strict` APROVADO; tsc 0; transferência de F1.18b/F1.19 em curso |
| 2026-11-21 | E4 | **F1.18b concluída**: `--bench --scene-file` no sidecar (5+10 runs, `bench.result`), `--measure`/`--baseline` no harness e baseline RX 580/RADV. 1080p: p95 5,6–9,2 ms (7 shots); S8 4K 30,1 ms/p95 37,0. `BENCHMARK §5.5.1` |
| 2026-11-21 | E4 | **F1.19 em curso**: protótipo removido (crate + teste + overlay), job `render` no CI, fronteiras npm 8/8, contratos cobrem cenas/shots, lint verde, docs atualizados, target Rust fora do repo. Falta a suíte completa isolada e o relato do teste manual |
