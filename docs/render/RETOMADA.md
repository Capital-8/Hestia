# Retomada do renderizador estilo Enscape

**Pausa:** 2026-11-22 (madrugada). **Branch:** `feat/render-enscape-like` (local, sem push). **Regra do dono para amanhã:**
os testes de integração só rodam amanhã; nada foi empurrado nem publicado.

## 1. O que está integrado na branch

| Marco | Conteúdo | Quem fez |
|---|---|---|
| F1 + F1.20 | prévia desktop, still, galeria; correção dos 3 defeitos do teste manual | coordenador |
| F2.0 | frame graph de 18 passes (`render-frame-graph.json` v2) | coordenador |
| F2.1 | GBuffer v2 (6 alvos) | Sonnet 5.5 |
| W1 | `QualityPlan`, texturas na CPU, BVH na CPU | deepseek flash |
| W1-B | ferramenta de comparação de imagens (`scripts/render-compare`, 18 testes) | mimo + auditoria Haiku |
| F2.4 | sombras do sol: CSM 4 cascatas + PCSS | Haiku high |
| F2.7 | painel Render: seções Sombras, Terreno e Câmera/exposição | deepseek flash |
| F2.6a | tonemap ACES Hill (`toneMapScale` 2,0) + saturação/vinheta em linear | Haiku high |
| F2.8 | chão `project/plane/none` (`render-service/src/ground.rs`) | Haiku high |
| F2.3 | PBR direto: GGX + Smith + Schlick, metal, reflexo analítico do céu (`brdf.rs`) | Haiku high |

Todas revisadas pelo coordenador (diff + imagens abertas) e mescladas com `--no-ff`; cada uma passou no portão
(fmt, clippy, `cargo test --workspace -- --test-threads=4`, contratos, fronteiras) no PRÓPRIO worktree.

## 2. Estado das frentes que estavam abertas na pausa

- **Oráculo (path tracer CPU)** — worktree `~/hestia-wt/render-oraculo`, branch `render/w2-oraculo`, deepseek flash. Na pausa:
  a execução do flash (tentativa 1, 24 min) terminou com o portão REPROVADO (`cargo_test=101`; log em
  `~/hestia-tools/portao-logs/render-render-oraculo-20261121-232857.log`); a tentativa 2 foi encerrada por PID para parar a noite.
  O rascunho está commitado como WIP em `render/w2-oraculo` (`crates/render/render-service/examples/oraculo/`), NÃO mesclado.
  Amanhã: ler o log, decidir entre reentregar a ficha ao Haiku high (recomendado: é régua de qualidade) ou consertar o teste. Mesmo que entre, exige auditoria de modelo forte (Haiku high/Sonnet) antes de valer como régua.
- Nenhuma outra frente aberta. Worktrees `render-*` já mescladas podem ser removidas com `git worktree remove` quando quiser.

## 3. O que testar amanhã (nada disto rodou depois das mesclas)

1. `~/hestia-tools/pesado.sh` + `scratchpad/int-gates.sh`-equivalente: `cargo fmt --check`, `cargo clippy --workspace --all-targets -- -D warnings`,
   `cargo test --workspace -- --test-threads=4` em `crates/render`, mais `node scripts/check-render-contracts.mjs --strict`
   e `node scripts/check-render-boundaries.mjs`. Cada entrega passou no portão no próprio worktree, mas as mesclas juntas
   (principalmente `frame_graph.rs`, `screen.wgsl`, `pipeline.rs`, onde F2.3, F2.4, F2.6a e F2.8 se tocam) não foram verificadas.
2. Vitest só dos arquivos da UI tocados (`apps/web/src/ui/render/panel/*.test.ts`) via `pvitest.sh`.
3. Reconstruir o app (`npm run build` + `npx tauri dev`) e conferir visualmente: sombras, PBR, tonemap e chão.
4. Rodar a ferramenta de comparação nas imagens novas contra as anteriores.

## 4. Pendências conhecidas

- **Cache de build compartilhado:** `CARGO_TARGET_DIR=$HOME/.cache/hestia-render-target` foi usado por vários worktrees ao mesmo
  tempo e deu artefato velho/erros espúrios (E0599/E0609) em builds válidas; um agente usou `...-f28` separado. Amanhã, antes do
  portão de integração, rode `touch` nos fontes ou `cargo clean -p render-post -p render-raster -p render-service` para limpar.
- **PBR (F2.3):** a casa fica ~5–7 % mais clara/azulada pelo reflexo do céu (Fresnel); se o dono quiser a casa idêntica, o ganho do
  céu precisa de controle por material. A ficha dava `env_brdf_karis(F0=1, r=0,25) ≈ 0,98`, a fórmula dá 0,8625 (o teste usa 0,8625).
  Clamp do especular em 65504 (HDR f16) sem teste GPU. r=0 não mostra realce visível (aliasing sem MSAA).
- **Tonemap (F2.6a):** ACES Hill tira ~11–13 % de saturação do céu/azuis (característica do operador); dono deve aprovar o visual.
  Ordem exposição→saturação→vinheta→ACES difere da spec original (que faz a grade depois). Teste de determinismo 3× do still não rodou.
- **Chão (F2.8):** `REF-praca-v1` tem `terrain.entityId=null`, então em modo `project` entra o plano de fallback coplanar com o piso
  (sem artefato visível, mas o benchmark REF muda): decidir se marca o `entityId` no fixture. Log "uma vez por mudança de cena" não
  implementado (só `FrameStats.terrain_missing`). Sem névoa de distância no horizonte (linha seca).

- **Textos do painel** (F2.7) estão fixos em português, como o resto do painel do F1; falta i18n nos 7 idiomas.
- **Sombras:** câmera ortográfica escolheria a cascata errada (só perspectiva é aceita hoje); sem máscara alfa no passe de sombra;
  granulado na penumbra até o TAA (F4); o exemplo `shadow_shots` rodou em debug.
- **Comparação:** o HTML embute imagens em base64 (1920×1080 pode passar de 10 MB; desempenho não medido).
- **Oráculo (path tracer CPU):** só vale como régua depois de **auditoria por modelo forte** (regra do dono); não usar antes.
- **Regra do dono:** análise de imagem só com Haiku 5.5 high ou Sonnet 5.5; flash nunca. Fable/Opus nunca sem OK.

## 5. Próximos cards (ordem)

F2.2 materiais/texturas na GPU → F2.5 GTAO → F2.6b auto-exposição → F2.9 navegação → F2.10 medição/goldens +
**checkpoint visual 1** → E6 céu físico → E7 BVH compute/sombras RT/TAA → E8 GI híbrido → E9 luzes + vidro (Luminária L1–L6,
ver `LUMINARIA.md`) → E10 → E11 (V1). Detalhe em `PLANO-ONDAS.md` e `PLANO-F2.md`.

## 6. Como retomar a mecânica

- Worktrees em `~/hestia-wt/render-<card>`, branches `render/wN-<card>`; fichas em `~/hestia-tools/fichas/render/`.
- Flash: `~/hestia-tools/go-ficha-commit-render.sh <wt> <ficha> <modelos> "<msg>"`; Haiku/Sonnet pela ferramenta Agent.
- Comandos pesados só por `~/hestia-tools/pesado.sh`; vigia de memória: `setsid -f nohup bash ~/hestia-tools/vigia-memoria.sh 500`.
- Cada comando Bash começa com `. ~/hestia-tools/env.sh && ` (senão `git` e `node` não são achados).
- O coordenador revisa o diff, abre as imagens, commita no worktree e faz `git merge --no-ff` na branch principal.

## 7. Política de modelos (decisão do dono, 2026-11-22)

- **Trabalho complexo** (cards de Rust/WGSL/TS, revisão de imagem): só `opencode-go/deepseek-v4.1-flash` e `opencode-go/qwen3.8-flash`
  (cadeia `deepseek,qwen`). Revisão de imagem: `~/hestia-tools/revisar-imagem.sh` (os dois em paralelo; vale quando concordam).
  Piloto de imagem de 2026-11-22: ambos 11/11; glm errou o lado das sombras e minimax não viu uma emenda de brilho.
- **Trabalho mecânico** (tradução em lote, formatação, boilerplate, renomear): glm-5.3-flash, minimax-m3.1-flash, mimo-v2.6-flash podem entrar.
- Claude (Haiku/Sonnet) só em caso limite: defeito visual sutil, divergência entre os dois flash, risco alto. `deepseek-v4-pro`, Fable e Opus: nunca.
- Padrão de card: flash implementa até o portão passar (`go-ficha-commit-render.sh`), dupla de flash audita as imagens, coordenador revisa e mescla.

## 8. Estado de 2026-11-22 (fim da sessão, por limite do Claude)

**Mesclado na `feat/render-enscape-like` (local, sem push):** F2.2 materiais GPU, F2.5 GTAO, F2.6b auto-exposição (recalibrada), F4.1/F4.2 BVH em compute
(117,8 Mrays/s primários, 182,8 Mrays/s sombras na RX 580; ver `BENCHMARK-RT.md`), oráculo auditado, E6a e E6a2 (céu físico 4D na CPU; metas de zênite/difusa da ficha NÃO atingidas — é a física da SPEC,
calibrar visualmente na E6b), F2.9 navegação, L1/L2/L3 da Luminária (modelo, conversão para cd/cd·m⁻², catálogo de 8 famílias), painel Render nos 7 idiomas, `render-atmosphere` otimizado no perfil dev.
O portão de integração completo (fmt, clippy, `cargo test --workspace`, contratos, fronteiras) passou depois da F2.2; depois dele entraram só TS (i18n, L3), E6a2 e o perfil dev: rodar de novo antes de seguir.

**Frentes abertas, agora com OpenCode Go (deepseek-v4.1-flash → qwen3.8-flash), trabalho parcial de agentes Claude já commitado como WIP:**
| Card | Worktree / branch | Ficha de retomada | Log |
|---|---|---|---|
| F4.5 jitter + TAA | `~/hestia-wt/render-f25` / `render/w4-taa` | `ficha-w5-taa-retomada.md` | scratchpad `ficha-w5-taa.log` |
| F4.3 sombra RT do sol | `~/hestia-wt/render-f41` / `render/w4-rtsombra` | `ficha-w5-rtsombra-retomada.md` | `ficha-w5-rtsombra.log` |
| F2.2b texturas no sidecar | `~/hestia-wt/render-f22` / `render/w4-f22b` | `ficha-w5-texturas-retomada.md` | `ficha-w5-texturas.log` |
| HUD/palco nos 7 idiomas | `~/hestia-wt/render-i18n` / `render/w4-i18n-hud` | `ficha-w4-i18n-hud.md` (glm, mecânico) | `ficha-w4-i18n-hud.log` |
Cada lane (`go-ficha-commit-render.sh`, `PORTAO_LEVE=1`) só commita se o portão passar; ao sair, o coordenador revisa o diff, mescla com `--no-ff` e roda o portão completo.
Incidente: encerrei por engano o daemon `opencode-pty` do executor glm da HUD (PID 155414); se a HUD falhar, relançar a ficha.

**Próximos cards (flash faz, dupla deepseek+qwen audita imagem com `revisar-imagem.sh`):** reconstruir o app (`npm run build` + `npx tauri dev`, fora do vigia pesado) e capturar telas reais = checkpoint visual 1;
E6b (céu físico na GPU, LUTs em compute, com calibração visual do dono); F2.10 (medição, goldens, relatório `BENCHMARK §4.4`); L4 (menu Sistemas ▸ Elétrico ▸ Luminária, Biblioteca, propriedades Fotometria, 7 idiomas), L5, L6;
contrato `render-scene/1.3` + exportação `lights` (L2b); depois E8 (GI híbrido), E9 (luzes e vidro), E10, E11.

## 9. Direção para superar ConstructCraft e CreaBIM (decisão de 2026-11-22)

Meta do dono: resultado visual MUITO superior aos dois (ambos GPL-3.0; usá-los só como régua de imagem, NUNCA copiar código) e o desempenho já almejado (prévia p95 ≤ 16,7 ms em 1080p na RX 580).
Eles: vista 3D simples (wgpu) + path tracer só na CPU (ConstructCraft); CreaBIM sem render realista declarado. Nosso diferencial: prévia viva com GI + still em GPU.
Ordem: (1) F2.2b texturas, F4.5 TAA, F4.3 sombra RT → rebuild do app e **checkpoint visual 1**; (2) E6b céu físico + IBL; (3) E8 GI híbrido (traço em tela + BVH compute + cache de radiância + denoise próprio);
(4) E9 luzes (Luminária) e vidro; (5) **NOVO E9b: still por path tracing na GPU** reutilizando o BVH em compute (43,5 Mrays/s difusos na RX 580; estimativa ~0,2 s/amostra em 1080p com 4 rebatimentos),
acumulação progressiva + denoise próprio; o oráculo CPU vira teste de correção (energia/IoU); (6) E10 acabamento fotográfico: bloom, DOF, lente, grade de cor, biblioteca de materiais e HDRI;
(7) régua externa: compilar o ConstructCraft numa pasta separada (fora do vigia pesado), renderizar a mesma cena e comparar com `scripts/render-compare` + dupla deepseek/qwen; aceite por A/B cego do dono.
OIDN continua adiado: primeiro denoise próprio (à-trous/SVGF); OIDN só como opcional do still se o próprio não bastar.
