# Plano de execução — renderizador estilo Enscape

**Status:** aprovado em 2026-11-20; primeira onda em execução.  
**Coordenador:** `opencode-go/deepseek-v4.1-flash` (somente orquestra, revisa, integra e roda portões).  
**Branch de integração:** `feat/render-enscape-like`.

## Decisões congeladas

1. **Somente view `render`** — sem janela separada.
2. **Persistência:** ambiente/qualidade/presets no projeto; câmera/preview na sessão.
3. **v1:** still + galeria; panorama/vídeo na v2.
4. **v1:** navegação orbit + fly; walk com colisão na v2.
5. **v1:** materiais somente leitura + overrides de render; edição de material na v2.
6. **v1:** worker nativo Rust; renderer não é WebGL2 in-process.
7. **Rust** para tudo que for quente: cena, BVH, raster/RT, atmosfera, pós, denoise, encode. TypeScript só para UI, protocolo, galeria e ciclo de vida.
8. **Web (decisão A, 2026-11-20):** mesma base Rust compilada para **WASM worker**; desktop: **sidecar nativo**. O web é alvo da **v1** para **prévia + still + galeria**; **vídeo** no web (WebCodecs/MediaRecorder) e **camadas EXR/IDs** no web ficam para a **v2**. O web não tem socket nem filesystem nativo: worker WASM + WebGPU, saída em OPFS/File System Access/download.
9. **UI:** manter a **aba contextual Render** e a **barra de status** na view Render (aprovado pelo dono em 2026-11-20).
10. **Validação visual:** revisão do dono durante a implementação; a paridade com o Enscape fica para o **gate final no Windows**, após F4 (materiais + atmosfera + pós + still). Não tentar rodar o Enscape no Linux.
11. **Governança da implementação:** `TRACEABILITY.md`, `DESVIOS.md`, `CHECKLIST-IMPLEMENTACAO.md` e o check de CI de contratos entram **no gate F0, depois do mapeamento e antes da F1** — não durante o mapeamento.
12. **Hierarquia normativa (F0.22):** para atmosfera valem `SPEC-ATMOSFERA-V2` + `SPEC-ATMOSFERA-V2-COMPLEMENTO` (a v1 é histórica); para presets vale `SPEC-QUALIDADE-PRESETS` (F0.16); para cor vale `SPEC-COLOR-MANAGEMENT` (F0.18); para forma de dados vale `SCHEMAS.md`; para comportamento de captura vale `SPEC-CENA-E-CAPTURA` (F0.2). As decisões consolidadas estão em `DECISOES-F0.md` e os desvios em `DESVIOS.md`.
13. **Escopo de terreno (C17):** a v1 entrega **terreno apenas**; grama e água ficam para **v2/F6**. A ratificação do dono é explícita no gate F0 (ver `DECISOES-F0.md` → `D-ESCOPO-TERRENO`).

## Modelos permitidos (somente OpenCode Go)

| Apelido | Modelo | Uso |
|---|---|---|
| DS-F | `opencode-go/deepseek-v4.1-flash` | Núcleo, análise, Rust, WGSL, protocolo, revisão |
| MIMO | `opencode-go/mimo-v2.6-flash` | Código mecânico, testes, fixtures, galeria, scripts |
| MUSE | `opencode-go/muse-spark-1.3-contributor` | Docs mecânicos, inventário, UI repetitiva |
| FREE | `opencode-go/hy4-flash-free` / `opencode-go/longcat-2.5-free` | Somente leitura/inventário; nunca produção |

**Proibido:** `opencode-go/deepseek-v4-pro`, qualquer modelo “Pro”, qualquer provedor fora de `opencode-go`. Subagente não cria subagente.

## Fases e portões

| Fase | Entrega | Portão |
|---|---|---|
| F0 | Specs: inventário, cena/captura, atmosfera, fluxo/UI, arquitetura/protocolo, benchmark | Aprovação das specs |
| F1 | Serviço Rust + protocolo + view `render` + preview | Preview 1080p/30fps |
| F2 | Raster PBR + sombras + tonemap + navegação | Cena estável e rápida |
| F3 | Atmosfera (céu/sol/nuvens/aerial) + painel | Aprovação visual |
| F4 | Pós + still + galeria | Still 4K sem screenshot |
| F5 | Panorama + vídeo | Formatos e progresso |
| F6 | BVH/RT/denoise/upscalers | Qualidade alta opcional |

## Primeira onda (F0)

| Task | Status | Subagente/modelo | Entrega |
|---|---|---|---|
| F0.1 | feito | MUSE | `docs/render/enscape-like/INVENTARIO.md` |
| F0.2 | feito (final) | DS-F | `docs/render/enscape-like/SPEC-CENA-E-CAPTURA.md` |
| F0.3 | feito (histórico) | DS-F | `docs/render/enscape-like/SPEC-ATMOSFERA.md` — substituída por F0.10/F0.11 |
| F0.4 | feito | DS-F | `docs/render/FLUXO.md`, `docs/render/UI.md` |
| F0.5 | feito | DS-F | `docs/render/ARQUITETURA-RUST.md`, `CONTRATO-CENA.md`, `PROTOCOLO.md` |
| F0.6 | feito | DS-F | `docs/render/BENCHMARK.md`, `VALIDACAO.md` |
| F0.7 | absorvido | — | gate de revisão; virou F0.19 + gate F0 |
| F0.8 | **absorvida pela F0.9** | — | “reverter o codec” — o codec foi resolvido sem Ghidra |
| F0.9 | feito | DS-F | `enscape-like/SHADER-CODEC.md` (lacuna bloqueante fechada) |
| F0.10 | feito | DS-F | `enscape-like/SPEC-ATMOSFERA-V2.md` (**normativa**) |
| F0.11 | feito | DS-F | `enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md` (**normativa**, prevalece sobre a V2) |
| F0.12 | feito | DS-F | `enscape-like/SPEC-MATERIAIS-PBR.md` |
| F0.13 | feito | DS-F | `enscape-like/SPEC-GI-RT-SOMBRAS.md` |
| F0.14 | feito | DS-F | `enscape-like/SPEC-POST-AA-LENTE.md` |
| F0.15 | feito | DS-F | `enscape-like/SPEC-TERRENO-VEGETACAO-AGUA.md` (escopo v1 = terreno, ver decisão 13) |
| F0.16 | feito | DS-F | `enscape-like/SPEC-QUALIDADE-PRESETS.md` (**normativa para presets**) |
| F0.17 | feito | DS-F | `enscape-like/SPEC-CPU-MAPPINGS.md` |
| F0.18 | feito | DS-F | `enscape-like/SPEC-COLOR-MANAGEMENT.md` (**normativa para cor**) |
| F0.19 | feito | DS-F | `docs/render/REVISAO-CONSISTENCIA.md` (revisão, não normativa) |
| F0.20 | feito | DS-F | `enscape-like/SPEC-CAMERA-LENTE.md` |
| F0.21 | feito | DS-F | `enscape-like/SPEC-ILUMINACAO-ARTIFICIAL.md` — parecer: v1 sem luzes; v1.5/v2 (`DECISOES-F0 §3.1`) |
| F0.22 | feito | DS-F | `SCHEMAS.md`, `DECISOES-F0.md`, `TRACEABILITY.md`, `DESVIOS.md`, `CHECKLIST-IMPLEMENTACAO.md`, `schemas/`, `fixtures/` + consolidação dos 16 docs |
| F0.23 | **entregue parcial** (F0.28) | MIMO/DS-F | check de CI de contratos: valida `schemas/` + `fixtures/` e paridade TS/Rust; `docs/render/CI.md` — script e fixtures existem; faltam `CI.md` e entrada npm |
| F0.24 | a fazer | DS-F | `enscape-like/SPEC-ASSETS-TEXTURAS-STREAMING.md` — dono/critério em `DECISOES-F0` (`D-ASSETS-STREAMING`); não bloqueia F1 |

> **Referência normativa de presets:** `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md` (F0.16), reconciliada com F0.13/F0.14 em `SCHEMAS.md §3.2`. Nenhum outro documento define presets.
> **Ordem do gate:** F0.22 (consolidação) → F0.28 (propagação documental) → F0.23 (CI de contratos) → aprovação formal do dono → F1.

## Regras de integração

- Máximo 5 subagentes simultâneos (mantido enquanto houver tarefa independente; reduzir se não houver).
- Arquivos compartilhados do app (`App.tsx`, `state.ts`, `ViewKind`, `Ribbon`, `ViewTabs`) têm um único dono por task.
- Cada task em branch `render/<fase>-<task>`; o coordenador revisa e faz o merge.
- Sem commit direto na `main`.
- Portão: `cargo fmt --check`, `cargo clippy -D warnings`, `cargo test`, `npm run typecheck`, `npm run lint`, `npx vitest run`, `npm run build` e smoke visual.
- Relatório curto ao final de cada task; relatório consolidado no gate da fase.

## Não copiar

A análise do Enscape serve para comportamento/arquitetura. Não copiar código, shaders, LUTs, texturas ou assets proprietários; a implementação é original.
