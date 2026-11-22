# Estado atual — renderer dentro do Hestia

**Data:** 2026-11-21  
**Branch:** `feat/render-enscape-like` (a partir de `02b773a8`, release 0.2.6)  
**Gate F0:** **aprovado em 2026-11-21** (`GATE-F0.md`).  
**Fase:** **F1 em fechamento** — prévia desktop funcionando; F1.18b e F1.19 feitas (baseline RX 580 e CI commitados).
Faltam a **suíte `vitest` completa verde**, o **teste manual desktop de 13 passos** (`TESTE-MANUAL-F1.md §7`) e o
parecer do `GATE-F1.md`. F1.17 (web) está **congelada** (`D-REV-3`).

> **Replanejamento de 2026-11-21.** O roadmap e o plano da F2 foram reescritos para seguir o **fluxo do Enscape**
> (raster deferido + GI híbrido com BVH em compute + denoise + TAA; captura no mesmo grafo): ver `ROADMAP-V1.md`
> (revisão, decisões `D-REV-1…9`, E5–E12) e `PLANO-F2.md`. `DV-02` e `DV-07` foram revogados (GI e luzes entram na V1).
> A tabela da §3 abaixo é anterior a essa data; vale o `GATE-F1.md` para o que falta da F1.
> **Execução:** `PLANO-ONDAS.md` (ondas 0–9, pistas A/B, modelos por ficha). Próximo passo: onda 0 (infra de fichas,
> piloto de modelos, teste manual F1).

> **Pausa de 2026-11-22:** F2.3 (PBR), F2.4 (sombras), F2.6a (tonemap), F2.7 (painel) e F2.8 (chão) estão mescladas na branch,
> sem portão de integração depois das mesclas. Para retomar, ler `RETOMADA.md` (o que testar, pendências, próximos cards).

## 1. Onde paramos

A F1 está com o código completo e a **primeira prévia real desenhando no Hestia** (desktop). A cadeia
que faltava foi fechada em 2026-11-21:

1. **Origin da webview** — em `tauri dev` o front roda em `http://127.0.0.1:<porta>`; o app agora passa
   esse `Origin` real ao sidecar (`desktop/src-tauri/src/render.rs`), sem abrir a allowlist.
2. **Handshake do host** — `hello` é numerado: o transporte manda `ack` e o host numera
   `welcome`/`scene.snapshot`/`settings`/`câmera` (`transport.ts`, `boot.ts`). Sem isso o sidecar fechava
   em 5 s (`ack_timeout`).
3. **Malha do fio** — o Rust recusava **toda** cena com geometria: hash FNV e sem `vertexCount`/
   `indexCount`. `packages/model/src/meshHash.ts` implementa `HSM1`/BLAKE3 (paridade com o vetor do
   `render-core`) e `sceneExport` manda o contrato completo (`DV-75` resolvido).
4. **Loop de prévia** — `render-service/src/preview_render.rs` renderiza a 30 Hz (último vence) e
   publica no `Sink` (WS hoje; SHM quando o app criar o segmento).
5. **Cena na abertura fria** — `cenaHost` monta uma `ModelScene` headless quando a Vista 3D não está
   aberta (`DV-72` resolvido); a cena viva continua preferida.

**Estado visual:** geometria e câmera corretas, órbita/voo funcionando, still de fumaça ok. A imagem
ainda sai “lavada” (sem PBR/sombras/tonemap) — é exatamente o escopo do **F2**.

## 2. Entregas concluídas (F1)

| Bloco | Evidência |
|---|---|
| Workspace Rust (7 crates), protocolo 1.2, núcleo de cena, hashes, câmera reverse-Z | commits `8113d2a0` |
| Canal de cena (snapshot/delta/blob/resync), dispatch, overrides, pins de job | `8113d2a0` |
| Sidecar (token 0600, HMAC, loopback, log JSONL, shutdown), supervisor no app | `8113d2a0` / `03b67102` |
| Frame graph 11 passes, raster 1080p (~7,4 ms), still PNG atômico | `8113d2a0` |
| Prévia SHM (seqlock) + fallback WS; soak 5400 frames | `8113d2a0` |
| View Render (aba singleton, palco, HUD, painel, galeria/casca), sessão 7 estados | `03b67102` |
| `Project.render`, migração, IFC; paridade TS×Rust | `03b67102` / `e066aa0d` |
| Cenas de benchmark v1/pesada e oráculo HSC1/HSM1 | `e066aa0d` |
| Integração: sessão encerra ao trocar de projeto (A4), pausa o WS (M8), `navMode` no F5 (M9) | `80f75874` |

## 3. O que falta para fechar a F1

| Item | Estado | Ação |
|---|---|---|
| **F1.18b** medição oficial (cena leve + pesada, mediana/p95, GPU/driver, baseline) | 🔄 em execução | implementar `--measure` no harness + `bench.result` no sidecar |
| **F1.19** gate | ⏳ | CI (workflow + fronteiras), `--strict` nos caminhos reais, remoção do protótipo (feita), docs |
| **SHM no app** | ⏳ | Tauri cria/registra o segmento e lê por `render_preview_frame` (`DV-70`/`DV-71`) |
| **F1.17** worker WASM/WebGPU | ⏳ | caminho do navegador; não bloqueia o desktop (`DV-73`) |
| **DV-74** `sceneHash` | ⏳ | canonicalizador TS da cena (hoje 64 zeros válidos) |
| Teste manual F1 §7 preenchido | ⏳ | após F1.19, com a view real |

## 4. Protótipo antigo

- `crates/hestia-renderer` e `tests/integration/rustRenderer.integ.ts` **removidos** em 2026-11-21
  (substituídos por `crates/render` e `render-service/tests/sidecar.rs` + `preview_render.rs`).
- `apps/web/src/ui/render/LiveRenderOverlay.tsx` e `editor/renderLive.ts` **removidos** (o overlay
  Canvas2D não é fonte de still; a ação “Renderizar” abre a view `render`).
- Histórico: `docs/plugins/06-validacao-processo-rust.md` fica como registro do protótipo.

## 5. Como retomar

```sh
cd crates/render && cargo test --workspace
npm run check:render-contracts          # --strict
NODE_OPTIONS=--max-old-space-size=8192 npm run typecheck
npm run build -w @hestia/web
bash scripts/dev/build-render-sidecar.sh
bash scripts/dev/run-desktop.sh
```

Teste de fumaça: abrir o projeto → aba **Render** → ver a casa → orbitar → “Capturar imagem”.
O log do sidecar fica em `~/.local/state/hestia-renderer/sidecar.log`.
