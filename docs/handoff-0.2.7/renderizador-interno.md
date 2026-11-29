# Frente: renderizador interno

**Branch base:** `integracao/0.2.7` (sub-branch `render/interno-0.2.7`, worktree `~/hestia-wt/render-027`). Porta 4810.
**Estado:** um agente já foi lançado em 2026-11-19. Antes de qualquer coisa leia `git log --oneline integracao/0.2.7 -15`, `git log render/interno-0.2.7 -15` e, se existir, `docs/retomada-render-interno-0.2.7.md`. Se já houver trabalho, CONTINUE dele; não recomece.

## Objetivo
Reativar o renderizador interno e deixá-lo mesclado em `integracao/0.2.7` para o dono testar em localhost.
1. **Visualizador 3D (`packages/render`, WebGL2):** já funciona (14 draw calls, ~1 ms por quadro 3D, sombras, picking por face, pintura de faces). Há 4 trabalhos NÃO integrados: **A1b, R2, R3, R5** (culling, ID buffer, picking otimizado, planta pela GPU). Localizar (branches, `docs/`, `HANDOFF-GPU-2026-10-26.md`), inventariar e integrar um por um, de menor risco para maior, sem mudar o visual nem o picking (testes de ouro não podem ser afrouxados). Se não achar um, diga isso.
2. **`crates/hestia-renderer` (Rust, processo separado):** esqueleto pronto (servidor WebSocket em loopback, token de pareamento, espelho da cena, controle por stdin). Falta o pipeline gráfico. Meta: iniciar e parar o processo pelo app, espelhar o projeto e um primeiro quadro mínimo (luz do sol + tonemap) atrás da preferência "Renderizador externo (experimental)", DESLIGADA por padrão. Referência: `docs/visualizacao/`.

## Divisão de modelos
Inventário, portar commits, rodar testes e documentar: Haiku. Integração com conflito, culling/ID buffer/picking e o pipeline Rust: Sonnet.

## Cuidados
Regenerar o `.wasm` uma vez por marco. Se o toolchain Rust não linkar nesta máquina, relate e não force (o CI compila). Lag ao orbitar: NÃO reproduziu; medições em `tests/perf/orbita3d*` e análise em `docs/investigacao-lag-orbita-3d.md`.
