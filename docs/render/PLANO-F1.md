# Plano de implementação da F1 — serviço, protocolo e view `render`

**Task:** F0.42 · **Data:** 2026-11-21 · **Branch:** `feat/render-enscape-like`
**Status:** proposta de planejamento. **Não autoriza código** antes da aprovação formal do gate F0. A F0.23 já foi
entregue com `--strict` APROVADO (confirmado na F0.43); resta a assinatura do gate e a ressalva de `cargo
fmt`/`clippy` de `CI.md §1.1`, tratada no F1.1.
**Objetivo da fase (PLANO-EXECUCAO §“Fases e portões”):** serviço Rust + protocolo + view `render` + preview, com
portão **preview 1080p a 30 fps no desktop**. Still completo, galeria, atmosfera e paridade **não** são o foco.
**Este documento não altera** spec, schema, fixture, código, `CI.md`, `DECISOES-F0.md`, `TRACEABILITY.md`,
`CHECKLIST-IMPLEMENTACAO.md` nem o protótipo. Ele é o plano que o coordenador executa **depois** do gate.

> **Hierarquia normativa (não reabrir nesta fase):** forma de dados → `SCHEMAS.md`; mensagens → `PROTOCOLO.md`;
> cena/câmera → `CONTRATO-CENA.md`; workspace, transporte de prévia e segurança → `ARQUITETURA-RUST.md`; números →
> `BENCHMARK.md` + `schemas/budgets.json`; presets/qualidade → `SCHEMAS §3.2`; escopo de produto → `FLUXO.md` e
> `UI.md`; decisões da F1 → `DECISOES-TECNICAS-F1.md`. Em conflito, vale o documento dono daquele assunto — nunca
> “o código que já existe”.

---

## 0. Premissas, vocabulário e regra de evidência

### 0.1 Pré-condições de início (bloqueantes)

| # | Pré-condição | Onde está | Por que bloqueia |
|---:|---|---|---|
| 1 | Gate F0 assinado pelo dono | `GATE-F0.md §6` | A F1 consome specs ainda “proposta” |
| 2 | F0.23 entregue com `--strict` verde e `CI.md` | `CI.md §3/§4`; `ESTADO-ATUAL §3` | **Atendida** (confirmado na F0.43: 0 erro, 1 aviso isento, 6 pendentes, 7 ok). A ressalva de `cargo fmt`/`clippy` vira dívida do F1.1 |
| 3 | `D-R-BLOCO`, `D-R-SCHEMA-BUMP`, `D-R-OUTPUT`, `D-R-HDRI-HASH`, `D-R-OVERRIDE`, `D-R-VALIDACAO` ratificadas | `DECISOES-F0 §7.1`; `SPEC-PROJETO-RENDER §9` | Sem isso a UI não tem onde persistir e a F1 vira “settings só de sessão” (contra a decisão 2 do PLANO) |
| 4 | `D-WEB-BUDGETS`, `D-TEXTURA-WEB`, `D-SHM-IPC` ratificadas | `DECISOES-F0 §7.2`; `DECISOES-TECNICAS-F1 §4.1` | Definem régua web, textura e transporte da prévia |
| 5 | Tarefas F0.39/F0.40/F0.41 encerradas | `PLANO-EXECUCAO`/`ESTADO-ATUAL` | Arquivos compartilhados e governança não podem ter dois donos |

> Se qualquer item acima falhar, a F1 **não começa**. “Começar pelo código enquanto o gate fecha” é exatamente o
> atalho que o `CHECKLIST-IMPLEMENTACAO §3` e o `CI.md §3` proíbem.

### 0.2 Vocabulário de teste

- **`T-V1-xxx`** = ID estável da `MATRIZ-TESTES-V1.md`. Só se diz “fecha” quando o teste roda no estágio e no gate
  da fase indicada na matriz; rodar antes é **smoke**, não aprovação (`MATRIZ §1/§7`).
- **`F1-Pn`** = caso do `BENCHMARK §7` (preview/TTF/sync/sem UI/estabilidade). É gate de fase, não substitui `T-V1`.
- **`F1-Wn`** = gate web de `DECISOES-TECNICAS-F1 §1.7`.
- **`F1-Sn`** = gate do canal de prévia de `DECISOES-TECNICAS-F1 §3.6`.
- **`F1-Tn`** = gate de textura web de `DECISOES-TECNICAS-F1 §2.7`.
- **Sem teste = dívida declarada**, com dono/fase. Não se inventa ID para “fechar” card.

### 0.3 Regra de evidência (vale para todo card)

Todo relatório de task cola: (a) comandos executados e exit code; (b) IDs de teste verdes com a saída relevante;
(c) `Resumo: … / RESULTADO: …` do `check-render-contracts --strict`; (d) ambiente de perf `BENCHMARK §5.5` quando
houver número; (e) lista de arquivos tocados; (f) desvios, se houver. Relatório sem (a)–(c) é opinião.

---

## 1. Meta e definição de pronto da F1

### 1.1 O vertical slice que a F1 entrega

```
[Vista ▸ Renderizar]
  → OpenView{kind:'render'} (aba única, singleton)
  → supervisor TS sobe o sidecar `hestia-renderer` sob demanda
  → ready (stdout) + token 0600 + hello/welcome 1.2 (capabilities + limits + preview)
  → scene.snapshot (inline e blobs) aplicado atomicamente
  → render.settings.set + camera.update
  → frame graph mínimo na ordem canônica → primeiro frame no canvas (TTF)
  → órbita/voo + settings mínimos (qualidade/saída) aplicando ao vivo
  → [Capturar] job de fumaça 1920×1080, samples 32 → PNG re-renderizado, done com path+hash
  → fechar: bye → terminate ≤ 2 s → nenhum processo/segmento órfão
```

Em uma frase: **o usuário abre a view Render, vê o projeto em 1080p a 30 fps, navega, muda qualidade/saída e
dispara uma captura de fumaça que vira arquivo — sem screenshot, sem pixel no protocolo e sem fallback silencioso.**

### 1.2 Critério objetivo de pronto (gate da F1)

| # | Critério | Número | Como verificar | Status |
|---:|---|---|---|---|
| 1 | Preview 1080p — fps mediano | ≥ 30 (alvo 60) | `F1-P1`, `T-V1-046`; 5 warm-up + 10 runs, canvas 1920×1080 real | **gate** |
| 2 | Preview — frame time p95 | ≤ 33,3 ms | `F1-P1`, `T-V1-046` | **gate** |
| 3 | Time-to-first-frame após sync | ≤ 2,0 s (alvo 1,0) | `F1-P2`, `T-V1-047` | **gate** |
| 4 | Sync de snapshot 1 M triângulos | ≤ 3,0 s (alvo 1,5) | `F1-P3`, `T-V1-047` | **gate** |
| 5 | Preview sem UI na imagem | 0 px de HUD/gizmo/overlay | `F1-P4` (inspeção + teste de pixel no canvas) | **gate** |
| 6 | VRAM da prévia | ≤ 1,0 GB (alvo 512 MB) | `T-V1-049` + contadores do renderer | **gate** |
| 7 | RSS do serviço ocioso | ≤ 600 MB (alvo 300) | `T-V1-049` | **gate** |
| 8 | Boot até primeiro frame | ≤ 6,0 s (alvo 3,0) | `T-V1-047`; medido do spawn ao primeiro frame | **gate** |
| 9 | Estabilidade | 5 min orbitando (F1-P6) e 10 min de canal (F1-S1), VRAM/RSS ±5 %, 0 `device.lost` | `F1-P6`, `F1-S1` | **gate** |
| 10 | Still de fumaça 1080p/32 | PNG válido, resolução exata, `done` com hash; sem pixels no fio | `ARQUITETURA §9 #7`; `T-V1-008`, `T-V1-010`; `PROTOCOLO §10 #10` como smoke | **gate** |
| 11 | Handshake + auth | token 0600, `hello/welcome 1.2`, 3 falhas = bloqueio | `T-V1-050`; `PROTOCOLO §10 #1,#17` | **gate** |
| 12 | Fechar a view | ≤ 2 s no caminho limpo (kill em ≤5 s); sem processo/worker/segmento órfão | `F1-S4`, `E6`; inspeção de `ps`/`/dev/shm` | **gate** |
| 13 | Web v1 (decisão A) | worker + WebGPU, preview 1080p a ≥30 fps com escala ≥0,67 | `F1-W1…W3`, `F1-W5/W6`; `F1-W4` como fumaça (ver §1.4); `T-V1-046/049` variante web | **gate web** (ver §1.4) |
| 14 | Nenhum artefato do Enscape | 0 shader/LUT/textura/binário importado | revisão do gate; `INVENTARIO §7` | **gate** |

**Fora do critério da F1:** still 4K, determinismo 3× do still, EXR/alpha, galeria, imagem golden, atmosfera
física, sombras PCSS e paridade com o Enscape. Esses números **não** entram na F1 e **não** podem ser usados como
“já resolvidos” na F2/F3/F4: cada fase remede o seu (`BENCHMARK §5.1`).

### 1.3 O que existe ao final (e o que fica para depois)

**Existe e é utilizável ao final (desktop; web onde indicado):**

1. Workspace `crates/render` com as sete crates da `ARQUITETURA §2.1` (sem `render-rt`), features `native`/`web` e
   `render-service --no-default-features --features web` compilando para `wasm32-unknown-unknown`.
2. `render-protocol` como única definição Rust do perfil 1.2; `packages/plugin-api/src/renderProtocol.ts` como
   contraparte TS; fixtures compartilhadas decodificando dos dois lados.
3. Sidecar nativo com ciclo de vida, token, loopback, `ready`, logs JSONL, supervisão e política de crash.
4. Canal de prévia desktop decidido por medição (`shm` × `ws`), com fallback **anunciado** no `welcome`.
5. Frame graph mínimo **na ordem canônica** de `render-frame-graph.json`, com shading de depuração declarado como
   placeholder — não uma arquitetura paralela.
6. View `render` no shell (aba única, faixa contextual, status), canvas 1080p, HUD, órbita/voo e painel mínimo
   (qualidade + saída + status; seções de atmosfera/sombras visíveis e desabilitadas com motivo).
7. `Project.render` opcional, comandos atômicos, migração tolerante e projeção para `settings` com hash estável.
8. Job de still de fumaça com escrita atômica, cancelamento e `done` sem pixels.
9. Worker WASM + WebGPU para prévia e still de fumaça no web, atrás da régua `F1-W`.
10. Harness de benchmark com `REF-praca-v1`, `shots.json`, baselines e `budgets.json` como fonte única.
11. CI com contratos, fronteiras, Rust (fmt/clippy/test), wasm check, TS (typecheck/lint/vitest/build) e o check
    `--strict`.

**Fica explicitamente para depois da F1 (F2/F3/F4 — não “sobra” da F1):**

| Item | Fase | Por quê |
|---|---|---|
| BRDF PBR (GGX/Smith/Schlick), F0, normal map, alpha blend | F2 | A F1 só prova pipeline, câmera e performance com shading de depuração |
| CSM 4 cascatas + PCSS reais | F2 | O nó `shadows-csm` existe, mas pode ser no-op declarado na F1 |
| Tonemap ACES + exposição automática + bloom/grade | F2/F3/F4 | F1 usa tonemap mínimo, sem prometer a cadeia final |
| Terreno (project/plane/none), LOD e fallback | F2 | `terrain.plane` **não** é anunciada na F1 |
| Atmosfera física (LUTs, sol, nuvens, névoa, IBL) | F3 | Painel de atmosfera fica desabilitado com motivo |
| Still 4K, EXR, camadas, galeria, miniaturas | F4 (web: só fumaça `F1-W4`) | F1 entrega só o job de fumaça 1080p/32 no desktop |
| Determinismo 3× e golden | F2/F4 | Exige shading final; na F1 o hash do still de fumaça é informativo |
| Navegação walk/colisão, câmera ortográfica, DOF | v2/F4 | Fora do contrato da v1 |

### 1.4 Gate desktop × gate web (como não misturar)

- O portão **da fase** é o desktop: itens 1–12 e 14 da §1.2. É o que o dono vê na demo.
- O web é alvo da v1 (decisão A) e tem gate **próprio** (`F1-W1…W3` e `F1-W5/W6`, mais `F1-T1/T3/T5` para
  textura). Ele é medido no adaptador web de referência `web-ref-1`, registrado em
  `tests/render/benchmark/baselines/` (`L-W1`).
- **`F1-W4` na F1 é fumaça de capacidade, não qualidade:** o still 4K web precisa concluir dentro do `deadlineMs` e
  produzir arquivo em OPFS/download com hash em 2 execuções do mesmo navegador. Golden, determinismo 3× e galeria
  continuam F4; não se promete EXR nem camadas no web.
- **Regra de honestidade:** um gate web verde não compensa desktop vermelho, e vice-versa. Se não houver máquina
  WebGPU de referência no momento do gate, o dono pode aceitar a F1 **condicionalmente** com desvio escrito
  (`DESVIOS.md`) e prazo — nunca “web pronto” por omissão.
- Números web nunca entram no mesmo relatório dos de desktop (`BENCHMARK §5.1`, nota web).

### 1.5 Regras anti-gaming (medida, não narrativa)

1. **O fps da F1 é medido com a cena de referência**, não com um cubo de demo. `F1-P1` usa `REF-praca-v1@1/S1`.
2. **O número da F1 não transfere para a F2.** A F2 remede com PBR/sombras; a F1 não “reserva” folga.
3. **Placeholder é declarado, não escondido.** Cada nó do frame graph implementado de forma reduzida entra na
   tabela §5.3 com dono e fase de fechamento. Nó removido ou reordenado reprova no check 3.
4. **Nada de screenshot.** Still de fumaça é re-render na resolução pedida (`SPEC-CENA §2.3`, `ARQUITETURA §3.9`);
   `toBlob`/`toDataURL`/`drawImage`/`getImageData` no caminho de render reprovam (check 1 do `CI.md §2`).
5. **Nada de pixel no protocolo.** A única exceção é a prévia, em canal separado, com contador
   (`ws_preview_bytes == 0` quando `preview=shm`) e `image_payload_forbidden` preservado.
6. **Escala adaptativa não pode esconder regressão.** No web, o relatório informa `effectiveScale` e
   `effectivePreset`; o gate exige ≥0,67, não a média.
7. **Sem clamp silencioso.** Valor fora de faixa é erro (`invalid_settings`/`bad_output`), não “ajuste”.
8. **Sem feature prometida sem caminho real.** `hello.render.features` anuncia só o que funciona ponta a ponta
   (`FEATURES §4.2`); o subconjunto v1 fecha ao longo de F1–F4. Na F1, `T-V1-050` fecha a **consistência**
   (`features` anunciadas ⊆ implementadas + lista canônica sem typo); a presença das 11 flags citadas na matriz é
   critério de **fim da v1 (F4)**, não da F1.

---

## 2. Frentes de trabalho (5 slots)

| Slot | Frente | Missão | Cards | Saída física |
|---|---|---|---|---|
| **A** | Workspace Rust + fronteiras | Criar o workspace, o núcleo de cena/matemática/hash, o raster mínimo e o frame graph. Nada de UI ou socket. | F1.1, F1.3, F1.10, F1.11, F1.17 (com D) | `crates/render/{render-core,render-raster,render-post}`, `render-frame-graph` no serviço |
| **B** | Protocolo, envelope e auth | Uma definição Rust + uma TS do mesmo contrato 1.2; handshake, auth (contrato HMAC/nonces), limites, erros, blobs e paridade. | F1.2, F1.4, F1.5 | `render-protocol`, `packages/plugin-api/src/renderProtocol.ts`, fixtures |
| **C** | Sidecar e ciclo de vida | Processo nativo, token, supervisão, dispatch, câmera/settings, prévia e jobs. | F1.6, F1.7, F1.8, F1.9 | `render-service` (host), `apps/web/src/render/{supervisor,preview}`, Tauri |
| **D** | View `render`, shell, painel e canvas | Sessão, aba, faixa, status, canvas/HUD, painel mínimo e `Project.render`. | F1.12–F1.16 (+ F1.17 com A) | `apps/web/src/render/**`, `apps/web/src/ui/render/**`, `packages/model` |
| **E** | Benchmark, scaffolding e CI | Cena/casos, baselines, harness, contratos e workflow. | F1.18, F1.19 | `tests/render/**`, `scripts/**`, `.github/workflows/ci.yml` |

### 2.1 Concorrência

- **Máximo 5 subagentes simultâneos** (`PLANO-EXECUCAO §Regras de integração`), um por frente quando houver tarefa
  independente. Se uma frente bloquear, reduzir — não abrir card extra para “aproveitar” slot.
- **Um dono por arquivo compartilhado** (§3.0). Card que precisa de arquivo de outro dono **não edita**: abre
  pedido de interface ao dono e espera o merge.
- **Branch por task:** `render/f1-<task>`; merge pelo coordenador; sem commit direto na branch de integração.
- **Modelos permitidos:** `opencode-go/deepseek-v4.1-flash` (núcleo/Rust/protocolo/revisão),
  `opencode-go/mimo-v2.6-flash` (testes/fixtures/scripts), `opencode-go/muse-spark-1.3-contributor`
  (UI repetitiva/docs mecânicos). **Proibido** `opencode-go/deepseek-v4-pro` e qualquer provedor externo.

### 2.2 Interfaces congeladas entre frentes (contratos de trabalho)

Estas interfaces são acordadas **antes** da primeira linha e não mudam sem passar pelo coordenador:

| Interface | Dono | Contrato | Consumidores |
|---|---|---|---|
| Envelope/mensagens 1.2 | B | `PROTOCOLO §1/§2/§3`; nomes exatos; `seq`/`ack`; limites antes do parse | A, C, D |
| Auth (HMAC/nonces/lockout) | B (contrato) + C (implementação) | `ARQUITETURA §3.5`; `PROTOCOLO §8`; token 0600, nunca em argv/log | C, D |
| `hello.render` / `welcome.render` | B + C + D (web) | `PROTOCOLO §2.1/§2.2`; blocos `texture`/`web`/`shm` opcionais e aditivos; ausência válida | A, C, D |
| `settings` canônico | B (Rust) + D (TS) | `SCHEMAS §1`; camelCase no fio; `settingsHash` BLAKE3 do JSON canônico | A, C, D |
| Snapshot/delta e blobs | B/A | `CONTRATO-CENA §3/§4/§5`; cabeçalho de 32 B (`PROTOCOLO §1.4`) | A, C |
| Canal de prévia | C | `welcome.render.preview ∈ {shm,ws,none}`; cabeçalho `HSPV`; *latest-wins* | D |
| `stats` de prévia | C | aditivo: `previewScale`, `effectivePreset`, `preview_dropped`, `preview_tearing`, `preview_fallback`, `vramBytes` | D, E |
| Sessão da view | D | `RenderSession` de `FLUXO §3.1`; store fora de `UiState`; sem React por frame | C, D |
| Componentes da view | D | `RenderView` compõe `RenderStage` + `RenderPanel`; props tipadas; CSS de dono único (§3.0) | D |
| `Project.render` | D | `SPEC-PROJETO-RENDER §2`; leitura tolerante, fio estrito; `renderOf`/`setRender` | D |
| Orçamentos | E | `tests/render/benchmark/budgets.json` como fonte única; sem hardcode | A, C, D |

> **Regra de ouro:** se a implementação precisar de um campo que não existe em `SCHEMAS`/`PROTOCOLO`, ela **para**.
> Campo novo é decisão aditiva do dono daquele documento, registrada antes do merge — não “um detalhe do código”.

---

## 3. Task cards

### 3.0 Propriedade de arquivos compartilhados (um dono por task)

| Arquivo/diretório | Dono | Quem mais pode tocar | Observação |
|---|---|---|---|
| `crates/render/Cargo.toml` (workspace) | F1.1 | ninguém | Membros criados de uma vez; card posterior edita só o manifest da própria crate |
| `crates/render/render-*/Cargo.toml` | card da crate | ninguém | Dependências da crate |
| `crates/hestia-renderer/**` | F1.1 (fmt/clippy), F1.19 (remoção) | F1.6 só lê como referência | Protótipo só sai quando o novo passar os mesmos testes (`ARQUITETURA §2.6`) |
| `packages/plugin-api/src/protocol.ts`, `scene.ts` | **intocados** | ninguém | 1.1 continua válido; 1.2 entra em arquivo novo |
| `packages/plugin-api/src/renderProtocol.ts`, `index.ts` | F1.5 | ninguém | Uma única porta de exportação TS |
| `packages/plugin-api/src/sceneSync.ts` | F1.12 | ninguém | Só extensão aditiva para a cena do render; o contrato 1.1 não muda |
| `packages/model/src/{types,renderSettings,renderCommands,migrate,validate,defaults,index}.ts` | F1.16 | ninguém | `packages/io/src/ifc/**` idem |
| `apps/web/src/editor/state.ts`, `openViews.ts`, `viewTabActions.ts`, `sessao.ts` | F1.13 | ninguém | `ViewKind`/`OpenView{kind:'render'}` |
| `apps/web/src/App.tsx`, `apps/web/src/ui/ViewTabs.tsx`, `apps/web/src/ui/Ribbon.tsx` | F1.13 | ninguém | Aba, faixa contextual, status |
| `apps/web/src/editor/i18n/areas/render.ts` | F1.13 | ninguém | Chaves `rv_*`; outros cards pedem ao dono |
| `apps/web/src/ui/render/RenderView.tsx`, `renderView.css` | F1.13 | F1.14/F1.15 só usam classes | Folha única e composição |
| `apps/web/src/render/**` | F1.8/F1.9/F1.12/F1.14/F1.17 por subpasta | ninguém | Runtime (supervisor, prévia, sessão, apresentação, worker) |
| `apps/web/src/ui/render/{RenderStage,RenderHud}.tsx` | F1.14 | ninguém | Canvas/HUD |
| `apps/web/src/ui/render/panel/**` | F1.15 | ninguém | Painel mínimo |
| `desktop/src-tauri/src/lib.rs`, `render.rs`, `tauri.conf.json`, `capabilities/default.json` | F1.8 | ninguém | Sidecar `externalBin` + comando de token/prévia |
| `scripts/check-render-contracts.mjs`, `.github/workflows/ci.yml`, `package.json` (scripts) | F1.19 | ninguém | Wiring final |
| `scripts/check-render-boundaries.mjs` | F1.1 | F1.19 (só wiring) | Regras da `ARQUITETURA §2.4` |
| `tests/render/contract/**` | F1.5 | ninguém | Fixtures copiadas de `docs/render/fixtures/` |
| `tests/render/reference/**`, `tests/render/benchmark/**` | F1.18 | ninguém | Cena, shots, baselines (F1.19 só lê); `budgets.json` é fonte **lida**, não ajustada à medição |
| `docs/render/**` | **ninguém na F1** | — | Specs não se ajustam ao código; `CI.md` só é atualizado pela F1.19 **após** a F0.23 fechar, com o coordenador |

### 3.1 Handshake de interface para trabalho paralelo

Componentes da view são desenvolvidos em paralelo à sessão/shell. Para não travar nem duplicar arquivo:

1. **F1.14 (esqueleto)** publica `RenderStage` (canvas/HUD) e **F1.15 (esqueleto)** publica `RenderPanel` com props
   tipadas e corpo vazio no **primeiro commit** de cada uma (esqueleto que compila). O esqueleto de F1.14 depende só
   de F1.12; o de F1.15 depende só de F1.5/F1.16 — nenhum dos dois depende de F1.13.
2. **F1.13** cria `RenderView.tsx`, a folha `renderView.css` e as classes de `UI §2.4`, e importa os dois
   componentes. A partir daí, só F1.13 edita a composição e o CSS; F1.14/F1.15 só editam os próprios arquivos.
3. A **conclusão** de F1.15 depende das classes publicadas por F1.13; isso é integração, não ciclo: o esqueleto de
   F1.15 já existe antes de F1.13 começar e não tem CSS próprio.
4. Se faltar uma classe, F1.14/F1.15 pedem a F1.13; **nada de CSS inline** (`UI §1.6`).
5. O contrato de props é o de `FLUXO §3.1` (sessão) e `SCHEMAS §1` (settings). Nome de campo de fio não nasce na
   UI: vem do schema.

---

### F1.1 — Workspace `crates/render`, fronteiras e dívida Rust

- **Frente:** A · **Dono sugerido:** ARQ/RENDER (DS-F).
- **Escopo:** criar o workspace Cargo próprio com `render-core`, `render-protocol`, `render-raster`,
  `render-atmosphere`, `render-post`, `render-service` e `render-wasm` (sem `render-rt`), cada um com `lib.rs`/`bin`
  mínimo e features `native`/`web` da `ARQUITETURA §2.5`. Criar `scripts/check-render-boundaries.mjs` com as oito
  regras da `§2.4` (incluindo “nenhum tipo `wgpu` em `render-protocol`” e “`render-wasm` não liga `native`”).
  Corrigir a dívida pré-existente registrada em `CI.md §1.1`: `cargo fmt` em `auth.rs`/`main.rs` e os seis
  `result_large_err` do clippy — **mecânico**, sem mudar comportamento.
- **Arquivos previstos:** `crates/render/Cargo.toml`; `crates/render/render-*/Cargo.toml` +
  `src/lib.rs` (e `render-service/src/main.rs`); `render-*/src/params.rs` iniciais com constantes **com
  `fonte:`/`spec:`** (check 4 do `CI.md`); `scripts/check-render-boundaries.mjs`;
  `crates/hestia-renderer/src/{auth,main}.rs` (somente fmt/clippy).
- **Depende de:** gate F0 + F0.23 verdes (§0.1).
- **Testes que fecha:** nenhum `T-V1-*` (é build/arquitetura). Fecha `ARQUITETURA §9` #1, #2 e #3; check 4 do
  `CI.md` passa a “ok” quando os `params.rs` existirem.
- **Risco:** workspace com `Cargo.lock` duplicado; feature `web` puxar `std::net`; alvo `wasm32` ausente no CI;
  “consertar” clippy mudando assinatura pública sem teste.
- **Aceite:** `cargo fmt --check`, `clippy -D warnings`, `test` e `check --manifest-path crates/render/Cargo.toml
  --target wasm32-unknown-unknown -p render-service --no-default-features --features web` verdes; script de
  fronteiras falha de propósito quando se injeta uma dependência proibida; nenhum arquivo de spec tocado.

---

### F1.2 — `render-protocol`: envelope 1.2, mensagens, limites e erros

- **Frente:** B · **Dono sugerido:** ARQ (DS-F).
- **Escopo:** implementar a única definição Rust do perfil 1.2: envelope `PROTOCOLO §1.1`, handshake/negociação
  `§2`, mensagens `scene.*`, `camera.update`, `render.settings.set`, `render.still.request`, `render.cancel`,
  `render.job.{accepted,progress,done,error}`, `ack/ping/pong/bye/error` reaproveitados; cabeçalho binário de 32 B
  (`§1.4`); blocos opcionais `hello.render.texture`/`web`/`shm` (PROTOCOLO §2.1; `ARQUITETURA §5.4`), com fixture
  **com** e **sem** eles (a ausência é válida); validação de limites **antes de alocar** (`§1.7`); tabela de erros de
  `§3.13`/`§7.1`. Nada de GPU, path ou regra de render.
- **Arquivos previstos:** `crates/render/render-protocol/src/{lib.rs,envelope.rs,render.rs,scene.rs,blob.rs,errors.rs,limits.rs,hello.rs}`;
  `crates/render/render-protocol/tests/{decode.rs,blob_header.rs,limits.rs,hello_blocks.rs}`.
- **Depende de:** F1.1.
- **Testes que fecha:** `T-V1-006`, `T-V1-009`, `T-V1-010`, `T-V1-050` na parte de formas de `hello.render`
  (token/prova são F1.6), `T-V1-051` na metade Rust (recusa de pixels, `layers`/`objectIdMap` e feature não
  anunciada); `PROTOCOLO §10` #1, #2, #16 (fuzz do cabeçalho sem panic/alocação absurda).
- **Risco:** duplicar o envelope do 1.1; mensagem nova sem capability; `serde` aceitar campo proibido por engano;
  limite aplicado **depois** do parse.
- **Aceite:** fixtures de `docs/render/fixtures/` decodificam e re-serializam de forma canônica; mensagem inválida
  vira `bad_request`, nunca panic; `image_payload_forbidden` dispara para `png/jpeg/image/frame/pixels/bitmap/
  screenshot` e `data:image/*`; nenhum tipo `wgpu` importado.

---

### F1.3 — `render-core`: cena, câmera, settings, hash e validação

- **Frente:** A · **Dono sugerido:** RENDER (DS-F).
- **Escopo:** tipos e matemática de `CONTRATO-CENA §2/§3` (Vec3/Mat4, câmera perspective, malha, materiais,
  texturas, terreno), `RenderSettings` tipado de `SCHEMAS §1` com conversão camelCase↔snake_case na borda, hash de
  malha BLAKE3 (`§5.1`), hash de cena SHA-256 (`§5.3`), hash canônico de settings (`§5.4`) e validação de cena
  (`§7.2`) sem clamp. Migrar a validação de `crates/hestia-renderer/src/state.rs` de `serde_json::Value` para tipos.
- **Arquivos previstos:** `crates/render/render-core/src/{lib.rs,math.rs,scene.rs,settings.rs,camera.rs,hash.rs,validate.rs,limits.rs,cache.rs}`;
  `crates/render/render-core/tests/{camera.rs,hash.rs,validate.rs,settings_canonical.rs}`;
  `crates/render/render-core/src/params.rs` (fontes: `CONTRATO §7.1`, `SCHEMAS §1.1`).
- **Depende de:** F1.1.
- **Testes que fecha:** `T-V1-001` (Rust), `T-V1-003`, `T-V1-004`, `T-V1-005`, `T-V1-033`, `T-V1-034`,
  `T-V1-035`, `T-V1-036`; metade de `T-V1-007` (`settingsHash`).
- **Risco:** JSON canônico divergir do TS (`1` × `1.0`, ordem de chaves); `f32` perder precisão perto da origem;
  validação rejeitar cena válida do Hestia; hash incluir `transform`/`name` por engano.
- **Aceite:** hashes batem com as fixtures; 1 bit alterado muda o hash; inline e blob do mesmo conteúdo dão o mesmo
  hash; câmera unproject/FOV/reverse-Z dentro das tolerâncias da matriz; `NaN`/`Inf` recusados.

---

### F1.4 — Canal de cena: blobs, snapshot/delta, resync e backpressure

- **Frente:** B/A · **Dono sugerido:** RENDER (DS-F).
- **Escopo:** receber `scene.snapshot`/`scene.delta` como unidade lógica (`PROTOCOLO §1.5`), remontar chunks na
  ordem, validar cabeçalho antes de alocar, conferir BLAKE3 e só então aplicar atomicamente. Implementar
  `scene.resync` com os motivos de `§3.3`, aplicação de delta com `baseRevision` exata, cache por `mesh.hash`, e
  buffer de deltas durante job (limite de 8 deltas/64 MiB, aplicação após o terminal). Ack do JSON só depois do
  hash; timeout de 120 s.
- **Arquivos previstos:** `crates/render/render-service/src/{scene_channel.rs,state.rs,buffer.rs}`;
  `crates/render/render-core/src/{cache.rs,delta.rs}`; testes de integração de transporte em
  `crates/render/render-service/tests/{snapshot_blob.rs,delta_order.rs,resync.rs}`.
- **Depende de:** F1.2, F1.3.
- **Testes que fecha:** `T-V1-001`, `T-V1-002`, `T-V1-005` (ponta a ponta), `T-V1-047` na parte de snapshot
  (≤3,0 s para 1 M triângulos); `PROTOCOLO §10` #3, #4, #5, #6, #7.
- **Risco:** alocar antes de validar `payloadLen`; remontar fora de ordem; perder estado em delta + job; ack
  bloqueando o control thread; memória do blob estourar o limite web.
- **Aceite:** snapshot meio aplicado é impossível (teste de falha no último chunk); delta fora de ordem pede
  resync e não aplica; durante job o delta é acked e bufferizado; 1 M triângulos no pior caso ≤3,0 s; sem panic
  com cabeçalho corrompido.

---

### F1.5 — Protocolo TS, fixtures compartilhadas e paridade

- **Frente:** B · **Dono sugerido:** ARQ (DS-F) + MIMO para fixtures.
- **Escopo:** criar a contraparte TS do perfil 1.2 em arquivo **novo**, sem editar `protocol.ts`/`scene.ts`:
  tipos de `render.settings.set`, requests de job, `render.job.*`, `hello.render`/`welcome.render` (incluindo
  `texture`/`web`/`shm` opcionais), códigos de erro e capacidades. Copiar `docs/render/fixtures/` para
  `tests/render/contract/fixtures/` e montar o teste de paridade (decodificar/re-serializar os mesmos JSON nos dois
  lados, comparar settings canônico/hash e erro), com fixtures `hello.render.features.json` (com os blocos) e
  `hello.render.minimal.json` (sem eles).
- **Arquivos previstos:** `packages/plugin-api/src/renderProtocol.ts` (novo); `packages/plugin-api/src/index.ts`
  (reexportar); `tests/render/contract/fixtures/*` (cópias + `camera.json`, `scene-snapshot.small.json`,
  `still-request.json` já existentes em `tests/render/fixtures/` + `hello.render.*.json`);
  `tests/render/contract/{parity.test.ts,helpers.ts}`.
- **Depende de:** F1.2 (formas), F1.3 (hash).
- **Testes que fecha:** `T-V1-006`, `T-V1-007`, `T-V1-009`, `T-V1-010`, `T-V1-050` na parte de UI/capacidades e
  formas (token é F1.6), `T-V1-051` na metade TS; `T-V1-057` na parte de canônico/hash TS×Rust.
- **Risco:** terceira forma de settings; fixture copiada divergir de `docs/`; `index.ts` conflitar com export
  existente; teste que só compara string.
- **Aceite:** o mesmo fixture decodifica dos dois lados sem campo “ignorado por engano”; `settingsHash` de
  `settings.default.json` é idêntico; o mesmo inválido gera o mesmo código; `check-render-contracts --strict` verde;
  nenhum arquivo do 1.1 alterado.

---

### F1.6 — Sidecar nativo: processo, token, loopback, `ready` e logs

- **Frente:** C · **Dono sugerido:** ARQ/app (DS-F).
- **Escopo:** migrar `auth.rs`, `security.rs`, `session.rs`, `main.rs` do protótipo para
  `render-service` (feature `native`) preservando o comportamento já testado: bind só em `127.0.0.1`, `Origin`/`Host`,
  token HMAC, nonces, lockout, uma conexão. Acrescentar `--port 0`, `--parent-pid`, `--log-file`, `--log-level`,
  `--headless`, `--bench`, `--scene-file`, `--max-frame-mb`; `ready` em uma linha JSON no stdout; rotação de log
  10 MB × 5. O host novo **nasce sem imprimir o token**: o protótipo hoje o imprime em `main.rs`, o que contraria
  `ARQUITETURA §3.5/§3.6`; no serviço novo só existe o evento `token_created`, nunca o valor. O `hello` anuncia
  `render.limits` e os blocos `texture`/`shm` quando aplicáveis (o `web` é do worker, F1.17). Não implementar
  `--preview-shm` do `§3.3`: o nome do segmento vai por `HESTIA_PREVIEW_SHM` (`§3.8`; `DECISOES-TECNICAS-F1 §3.5`);
  a divergência entre as duas seções fica registrada no relatório, resolvida pelo lado mais restritivo.
- **Arquivos previstos:** `crates/render/render-service/src/{main.rs,host.rs,auth.rs,security.rs,session.rs,log.rs,lifecycle.rs}`;
  `crates/render/render-service/Cargo.toml` (feature `native`); `crates/hestia-renderer/src/{auth,security,session,main}.rs`
  apenas como **referência de leitura** (não editar comportamento; remoção só em F1.19).
- **Depende de:** F1.1, F1.2.
- **Testes que fecha:** `T-V1-050` (handshake/token); `PROTOCOLO §10` #1 e #17; `ARQUITETURA §9` #4 (handshake +
  snapshot). Crash/restart não tem ID na matriz: dívida declarada, verificada no gate por inspeção.
- **Risco:** (Linux) diretório de config/log fora do XDG; token com permissão errada; `0600` ignorado em FS sem
  suporte; órfão ao fechar; stdout virar “protocolo” por acidente; `--preview-shm` aparecer por engano; antivírus/ACL
  só no Windows (risco diferido).
- **Aceite:** sidecar sobe sob demanda e imprime `ready` com porta/pid/versão; token 256 bits em arquivo `0600`,
  **nunca** em argv/log/protocolo; origem desconhecida recusada antes do `hello`; 3 falhas = 10 s de bloqueio;
  `--parent-pid` encerra o filho; fechar limpo não deixa processo.

---

### F1.7 — Dispatch do serviço: cena, câmera, settings, overrides e heartbeat

- **Frente:** C · **Dono sugerido:** RENDER (DS-F).
- **Escopo:** laço de controle do serviço (thread `control`): dispatch das mensagens numeradas, ack, janela de 8,
  heartbeat de 5 s, rate limit de câmera (30 Hz, *latest-wins*) e settings (20/s no host; o backend aplica o
  último), overrides read-only (`overrides.set/clear/state`), recusa de `camera.set` no modo `follow-hestia`,
  validação de settings com `invalid_settings`/`unsupported_feature`, e transição para `preview` só quando a
  primeira cena + settings estão aplicados.
- **Arquivos previstos:** `crates/render/render-service/src/{dispatch.rs,heartbeat.rs,settings.rs,overrides.rs}`;
  testes `crates/render/render-service/tests/{camera_rate.rs,settings_invalid.rs,heartbeat.rs}`.
- **Depende de:** F1.4, F1.6.
- **Testes que fecha:** `T-V1-002` (delta durante job), `T-V1-008` (pins/`stale_*`/`busy` no serviço),
  `T-V1-009`, `T-V1-051`; `PROTOCOLO §10` #6, #8, #9; `ARQUITETURA §9` #4.
- **Risco:** control thread bloquear em GPU/IO; câmera 60 Hz virar fila; settings pesado reaquecer passe e travar
  a navegação; erro de settings virar clamp.
- **Aceite:** 60 Hz de câmera coalesce para 30 Hz e `cameraRev` antigo é ignorado; settings inválido retorna
  `invalid_settings` sem aplicar; override não altera o snapshot nem o hash; heartbeat independente de job.

---

### F1.8 — Supervisor TS, token no Tauri e ciclo de vida do sidecar

- **Frente:** C · **Dono sugerido:** app/UI (DS-F).
- **Escopo:** supervisor no webview desktop: spawn sob demanda (nunca no boot), leitura do `ready`, leitura do
  token pelo comando Tauri (nunca `localStorage`), conexão WS, reconexão 1/2/4/8/15 s, `bye` + terminate ≤2 s +
  kill após 5 s, backoff de crash (1 tentativa; 2 em 60 s = erro), captura de `stderr` (200 linhas) e estado para
  a UI. Empacotar o binário como `externalBin` e declarar a permissão mínima. Incluir o comando genérico
  `render_preview_frame(name) -> bytes` (`tauri::ipc::Response`, sem base64/JSON, sem conhecer o formato do slot);
  o consumidor decide se usa (F1.9/F1.14).
- **Arquivos previstos:** `apps/web/src/render/supervisor.ts`, `apps/web/src/render/transport.ts`;
  `desktop/src-tauri/src/render.rs` (comandos `render_token`, spawn/ready e `render_preview_frame`),
  `desktop/src-tauri/src/lib.rs`, `desktop/src-tauri/tauri.conf.json`,
  `desktop/src-tauri/capabilities/default.json`.
- **Depende de:** F1.6.
- **Testes que fecha:** `T-V1-050` (handshake do lado do host); `ARQUITETURA §9` #4. Crash/restart e fechamento
  ≤2 s são verificados no gate (`E6`), sem ID na matriz.
- **Risco:** Tauri v2 `externalBin` no Linux; caminho do recurso em dev × produção; token lido antes de existir
  (primeira execução); supervisor deixar filho órfão; duplicar conexão em StrictMode.
- **Aceite:** uma única instância por view; primeira execução gera token e conecta; fechar a view encerra em ≤2 s;
  crash não entra em loop; erro de backend chega à UI com diagnóstico e ação; nenhum segredo em `argv`/
  `localStorage`/log.

---

### F1.9 — Canal de prévia desktop: spike `shm` × `ws` e implementação

- **Frente:** C · **Dono sugerido:** ARQ/RENDER (DS-F).
- **Escopo:** spike de 1–2 dias comparando A (shm) × C (WS binário) na mesma máquina, 1080p, 120 frames, 5
  warm-ups, com marcas `timestampNs`/`performance.now()`; decidir pela regra medida de
  `DECISOES-TECNICAS-F1 §3.4`. Se mantiver A: ring de 3 slots, cabeçalho `HSPV`, `stride` múltiplo de 256, nome por
  env `HESTIA_PREVIEW_SHM`, `0600`, seqlock, *latest-wins*, unlink após o primeiro frame, validação antes do `mmap`,
  fallback `ws` anunciado e `stats.preview_fallback`. Anunciar no `hello`/`welcome` pelo ponto de F1.6:
  `preview` e, quando shm, `render.shm.preview {slots, strideAlign, maxWidth, maxHeight, header, version,
  unlinkAfterFirstFrame}` (PROTOCOLO §2.1). Se reverter: remover o caminho shm do build e registrar.
- **Arquivos previstos:** `crates/render/render-service/src/preview/{mod.rs,shm.rs,ws.rs,header.rs}`;
  `apps/web/src/render/preview/channel.ts`; usa o comando `render_preview_frame` já exposto por F1.8 (não edita
  `desktop/src-tauri/src/render.rs`); `tests/render/out/benchmark/<case>_preview_{shm,ws}.json` (saída gerada, fora
  do git).
- **Depende de:** F1.6, F1.8.
- **Integração:** F1.6 deixa no host um ponto único `preview::init(sink)`; F1.9 implementa o sink e não edita
  `host.rs`. Se o ponto não existir, o dono de F1.6 aplica a linha de chamada — F1.9 não edita arquivo de outro dono.
- **Testes que fecha:** `F1-S1…S8`; `T-V1-046` na parte de transporte; `T-V1-049` na memória da prévia.
- **Risco:** frame rasgado; segmento órfão após `SIGKILL`; `/dev/shm` pequeno ou montado `noexec`; permissão
  frouxa; `stride` errado quebrar upload; decisão tomada por preferência, não por medida.
- **Aceite:** relatório A×C com p95/CPU/MB/s e ambiente `§5.5`; se mantiver shm, `preview_tearing == 0` em 10 min e
  `ws_preview_bytes == 0`; se reverter, `welcome.preview == "ws"`, UI sem mudança e `DESVIOS` atualizado; nenhum
  pixel de cena/still no shm.

---

### F1.10 — Raster mínimo e frame graph na ordem canônica

- **Frente:** A · **Dono sugerido:** RENDER (DS-F).
- **Escopo:** `GpuContext` (instância/adaptador/device/queue), upload de malha, culling CPU, alvo HDR e os nós do
  frame graph na ordem de `render-frame-graph.json`, com implementação **reduzida e declarada**:
  `gbuffer-culling` (cor/normal/depth), `shadows-csm` (no-op declarado na F1), `sky-atmosphere` (gradiente/sol
  simples), `direct-lighting-materials` (um directional, sem BRDF final), `ambient-ibl-ssao` (constante/ambiente
  simples) e pós mínimo (`tonemap` + `encode` fora do frame time), com `dof`/`bloom`/`sharpen` declarados no-op.
  Nenhum nó removido/reordenado. Câmera perspective de `CONTRATO §3.7`; reverse-Z conforme
  `SPEC-CAMERA §4.3` ou codificação declarada.
- **Arquivos previstos:** `crates/render/render-raster/src/{lib.rs,gpu.rs,pipeline.rs,gbuffer.rs,upload.rs,culling.rs,shaders/*.wgsl,params.rs}`;
  `crates/render/render-post/src/{lib.rs,tonemap.rs,params.rs}`; `crates/render/render-service/src/frame_graph.rs`;
  `crates/render/render-atmosphere/src/lib.rs` (stub declarado, sem LUT);
  `crates/render/render-raster/tests/{camera_projection.rs,frame_graph_order.rs}`.
- **Depende de:** F1.3, F1.4; cena `REF-praca-v1` publicada por F1.18 (esqueleto).
- **Integração:** expõe `run_frame(scene, camera, settings) -> frame`; F1.7/F1.9 chamam. F1.10 não edita
  `dispatch.rs`/`host.rs` (donos F1.7/F1.6).
- **Testes que fecha:** `T-V1-046`, `T-V1-047` (TTF/sync), `T-V1-049` (VRAM), `F1-P1…P4`; `T-V1-033/034/036` na
  parte de GPU; `T-V1-030` **não** (F4).
- **Risco:** o “provisório” virar arquitetura paralela; llvmpipe/iGPU não sustentar 1080p; reverse-Z divergir;
  shader WGSL inválido em backend; placeholder esconder regressão de F2.
- **Aceite:** primeiro frame na cena de referência; 1080p ≥30 fps mediano e p95 ≤33,3 ms no desktop de referência;
  ordem do grafo idêntica ao JSON (check 3); cada no-op listado na tabela de desvios da F1 (§5.3); nenhum passe
  novo fora do grafo.

---

### F1.11 — Job de still de fumaça, encode PNG e escrita atômica

- **Frente:** A/C · **Dono sugerido:** RENDER + IO (DS-F).
- **Escopo:** máquina de estados do job de `PROTOCOLO §5` com um job por instância: validar pins, alocar alvo no
  tamanho do request (não do canvas), re-renderizar na resolução/qualidade pedidas, codificar PNG 8-bit sRGB,
  escrever `<basename>.png.part` → `fsync` → `rename`, responder `done` com `path/bytes/hash`, `seed`,
  `frameIndex=0` e `settingsHash`. Implementar `render.cancel` idempotente com remoção de `.part` e
  `render.job.error{cancelled}`. Recusar `layers`/`objectIdMap` com `unsupported_feature` (C16) e caminho fora da
  allowlist com `bad_output`. Fumaça = 1920×1080, `samples: 32`.
- **Arquivos previstos:** `crates/render/render-service/src/job/{mod.rs,still.rs,state.rs,cancel.rs,output.rs}`;
  `crates/render/render-post/src/{encode_png.rs}`;
  `crates/render/render-service/tests/{still_smoke.rs,cancel.rs,path_guard.rs}`.
- **Depende de:** F1.7, F1.10.
- **Testes que fecha:** `T-V1-008` (pins/`busy`/progresso/cancelamento), `T-V1-010` (sem pixels no `done`),
  `T-V1-009` (paths/`bad_output` e `layers`); `ARQUITETURA §9` #7; `PROTOCOLO §10` #10–#14 como smoke.
  O **arquivo/hash** do still de fumaça não tem ID `T-V1` (T-V1-040 é F4): a evidência é `ARQUITETURA §9 #7` +
  inspeção do PNG. `T-V1-043` é F4: rodar antes é smoke, não gate.
- **Risco:** still ler framebuffer da prévia; encode bloquear o render thread; sobrescrever arquivo existente;
  `.part` ficar para trás; progresso mentir (não monotônico).
- **Aceite:** PNG 1920×1080 real, sem UI, com hash no `done`; cancelar no meio não deixa `.part`; job não altera
  cena/câmera/`Project.render`; escrita atômica; nenhum pixel no WebSocket.

---

### F1.12 — `RenderSession`: store, máquina de estados, câmera e entrada

- **Frente:** D · **Dono sugerido:** UI (DS-F).
- **Escopo:** store próprio da sessão (`FLUXO §3.1/§3.2`), fora de `UiState` e de `DialogKind`, com as transições
  de `§3.3`: `idle/preparing/preview/rendering-still/paused/done/error`, pausas por `user/hidden/inactive/gallery`,
  câmera da sessão (não do projeto), modo `orbit`/`fly`, `sceneRevision`, `pendingDeltas` e `job`. Ações
  `startStill`/`cancelStill` montam `render.still.request` com os pins (cena/câmera/settings/output), tratam
  `accepted`/`progress` (≤10 Hz, monotônico)/`done`/`error`, timeout e corrida done×cancel. `start` sobe o backend
  via supervisor, faz o hello/welcome, envia snapshot/settings/câmera e espera o primeiro frame; `close` faz `bye`
  e encerra. Reutiliza a projeção de cena existente (`packages/plugin-api/src/sceneSync.ts`) — não cria uma segunda
  forma de snapshot. Entrada de órbita/voo com posse de teclado (`UI §6.3/§6.4`); `W` não cria parede nem dispara
  atalho do editor; `F`/`Home`.
- **Arquivos previstos:** `apps/web/src/render/session/{store.ts,machine.ts,types.ts,job.ts,boot.ts}`;
  `apps/web/src/render/camera/{orbit.ts,fly.ts,input.ts}`;
  `apps/web/src/render/session/*.test.ts`; `apps/web/src/render/camera/*.test.ts`.
- **Depende de:** F1.5 (tipos do request), F1.8 (transporte/supervisor).
- **Testes que fecha:** `T-V1-037` (órbita/voo, sem sujar projeto nem câmera 3D); `T-V1-008` (job/pins/
  cancelamento no host); `T-V1-010` na parte “não envia pixel” do request; `E1`, `E2`, `E3` na parte de
  estados/pausa.
- **Risco:** store da sessão entrar em `UiState` e re-renderizar React por frame; câmera vazar para o projeto;
  atalhos presos; pausa automática não retomar; duas sessões por aba.
- **Aceite:** transições da §3.3 cobertas por teste; câmera não altera a vista 3D nem marca o projeto; pausa
  `hidden` retoma e `user` não; fechar com job pede confirmação; nenhum `setState` por frame de prévia.

---

### F1.13 — Shell: `ViewKind`, `OpenView{kind:'render'}`, aba, faixa e status

- **Frente:** D · **Dono sugerido:** UI/COORD (DS-F).
- **Escopo:** integrar a view ao shell existente **como palco inteiro**: `ViewKind` ganha `render`;
  `OpenView` ganha `{kind:'render'}` com chave estável `render`; `activeViewOf`/`viewKey`/`addView`/`closeView`
  tratam o caso; a ação “Renderizar” abre exatamente uma aba (singleton) e “Galeria de renderização” cai no modo
  galeria (ainda vazio na F1, com CTA honesto). Faixa contextual Render com Navegação/Captura/Galeria/Sessão de
  `UI §3.2` (Panorama/Vídeo desabilitados com selo v2); barra de status de `§3.5`; ocultar docks/opções/gizmos
  enquanto a view está ativa; criar `RenderView.tsx`, `renderView.css` e as chaves `rv_*` em área própria.
- **Arquivos previstos:** `apps/web/src/editor/{state.ts,openViews.ts,viewTabActions.ts,sessao.ts}`;
  `apps/web/src/App.tsx`; `apps/web/src/ui/{ViewTabs.tsx,Ribbon.tsx}`;
  `apps/web/src/ui/render/{RenderView.tsx,renderView.css}`;
  `apps/web/src/editor/i18n/areas/render.ts`; testes de `openViews`/shell.
- **Depende de:** F1.12; esqueletos de F1.14 (`RenderStage`) e F1.15 (`RenderPanel`) — §3.1.
- **Testes que fecha:** `T-V1-037` (integração da view), `E1`, `E6`; `T-V1-046` na parte “view em primeiro plano”.
  Ribbon/status não têm ID: dívida declarada, revisão visual no gate.
- **Risco:** conflito de merge em `App.tsx`/`state.ts` (por isso dono único); aba duplicada; atalhos do editor
  presos; ação “Renderizar” abrir modal/overlay legado; status mostrar edição.
- **Aceite:** exatamente uma aba Render, fechável, reabre no mesmo estado de sessão; nenhuma janela de SO; docks e
  barra de opções ausentes do DOM (não só transparentes); faixa e status conforme `UI §3`; overlay legado
  `LiveRenderOverlay` sai do caminho de produção.

---

### F1.14 — Canvas, HUD e apresentação (desktop e web)

- **Frente:** D · **Dono sugerido:** UI/RENDER (DS-F).
- **Escopo:** `RenderStage` com canvas 1920×1080 real (CSS pode escalar a exibição, o buffer não), HUD de
  `UI §5.1` (modo, resolução, fps média de 1 s, backend, dicas), chip de orientação, botões pausar/galeria/capturar,
  safe frame desligado na F1. Apresentação desktop: receber o frame do canal (shm/IPC ou WS), comparar `frameId` e
  enviar ao canvas por WebGPU quando houver, senão WebGL2/Canvas2D (`putImageData`) — **só upload/desenho**, nunca
  passes de render. Web: `OffscreenCanvas` transferido ao worker; `present` no worker. Medidor de fps fora do
  caminho de render e sem `console.log` por frame.
- **Arquivos previstos:** `apps/web/src/ui/render/{RenderStage.tsx,RenderHud.tsx}`;
  `apps/web/src/render/present/{desktop.ts,web.ts,frame.ts,fps.ts}`; testes de `fps`/`frameId`/apresentação.
- **Depende de:** F1.9, F1.10, F1.12 para a implementação; o **esqueleto** de `RenderStage` (props + corpo vazio)
  depende só de F1.12 e é publicado antes de F1.13.
- **Testes que fecha:** `T-V1-046` (fps/p95 no canvas real), `T-V1-049` (memória da prévia), `F1-P4` (0 px de UI
  na imagem), `T-V1-037` na parte de navegação; `T-V1-047` na parte de TTF observado na view.
- **Risco:** WebKitGTK sem WebGPU — precisa do caminho WebGL2/Canvas2D; `putImageData` custar caro; frame antigo
  sobrescrever o novo; HUD capturado no still por estar no canvas (não pode: still é re-render).
- **Aceite:** preview 1080p a ≥30 fps com HUD mostrando valores reais; descarte *latest-wins*; desktop sem WebGPU
  ainda apresenta; web sem WebGPU fica `unsupported` (não cai para WebGL2); 0 px de HUD/gizmo na imagem do still.

---

### F1.15 — Painel mínimo e aplicação de settings

- **Frente:** D · **Dono sugerido:** UI (DS-F).
- **Escopo:** `RenderPanel` com as seções de `UI §7.1`, mas **só o mínimo da F1 habilitado**: Qualidade (preset de
  prévia, escala, TAA, `maxFps`) e Saída (resolução, formatos PNG, amostras 32/64, alpha, pasta) + status. Atmosfera,
  Iluminação, Sombras, Texturas, Terreno e Câmera aparecem como acordeões **desabilitados com motivo e fase**
  (“Atmosfera — F3”, “Sombras — F2”, “Terreno — F2”). Convenções de `§7.2`: sem clamp, erro abaixo do campo, um
  arrasto = um undo, reset por campo/seção, estado de seção na sessão. Debounce de 80 ms e ≤20/s no envio; a
  escrita no projeto é `setRender` (F1.16) e o envio ao backend é da sessão (F1.12) — o painel não fala WebSocket.
- **Arquivos previstos:** `apps/web/src/ui/render/panel/{RenderPanel.tsx,RenderSection.tsx,QualitySection.tsx,OutputSection.tsx,fields.tsx}`;
  testes de painel (`panel.test.tsx`, `output-limits.test.ts`).
- **Depende de:** F1.5 (tipos) e F1.16 (`renderOf`/`setRender`) para o **esqueleto**; F1.12 (envio) e F1.13
  (classes/CSS) para a conclusão. O esqueleto publica props + corpo vazio e não edita CSS.
- **Testes que fecha:** `T-V1-009` (valor inválido → erro, sem clamp), `T-V1-051` (feature não anunciada fica
  desabilitada com motivo), `E3` na parte “settings em ≤300 ms”, `T-V1-050` na parte de UI que lê capacidades.
- **Risco:** painel gravar no projeto ao abrir (T-R3); slider gerar undo por tick; campo fora do `SCHEMAS`;
  prometer atmosfera que não existe; layout quebrar a 280 px.
- **Aceite:** abrir/navegar não grava `Project.render`; um slider = um comando = um undo; inválido não aplica;
  seções de fase futura desabilitadas com motivo; zero CSS inline; teclado alcança tudo.

---

### F1.16 — `Project.render`: modelo, comandos, migração e projeção

- **Frente:** D · **Dono sugerido:** ARQ/model (DS-F).
- **Escopo:** implementar o bloco **opcional** `Project.render` de `SCHEMAS §1.2`/`SPEC-PROJETO-RENDER §2`, sem
  semear em `createEmptyProject` e sem criar terceira forma. Funções `renderOf`, `renderSettingsOf(p, session)`,
  `renderIssues`, `seedRender`; comandos `setRender`/`resetRender` atômicos com um passo de undo; leitura tolerante
  (default + aviso, sem clamp) e projeção estrita para `settings` com hash BLAKE3 estável. Migração sem bump
  (`D-R-SCHEMA-BUMP = A`, salvo ratificação em contrário); `render.version` futura preservada crua com aviso;
  `RenderJSON` portátil no IFC (sem `output.dir`) conforme `D-R-IFC`.
- **Arquivos previstos:** `packages/model/src/{renderSettings.ts,renderCommands.ts,types.ts,migrate.ts,validate.ts,defaults.ts,index.ts}`;
  `packages/io/src/ifc/ifcHestia.ts`, `packages/io/src/ifcImport/hestia.ts`;
  `tests/render/contract/fixtures/{project.render.full.json,project.render.partial.json,project.render.legacy-v30.json,project.render.ifc.json}`;
  `tests/render/contract/invalid/project.render.out-of-range.json`; testes em `packages/model/src/*.test.ts`.
- **Depende de:** F0 ratificado (D-R-*).
- **Testes que fecha:** `T-V1-052`, `T-V1-053`, `T-V1-054`, `T-V1-055`, `T-V1-056`, `T-V1-057`; parte de
  `T-V1-007` (hash canônico).
- **Risco:** bump de schema sem decisão; sanitizador do editor descartar `render`; abrir a view sujar o projeto;
  override órfão sumir; IFC devolver caminho absoluto.
- **Aceite:** round-trip profundo com desconhecidos nos três níveis; v30 continua v30 e sem `render`; abrir/navegar/
  capturar não grava; comando inválido não altera o projeto; settings projetado valida no schema e o hash é estável
  nos dois lados; IFC preserva o subconjunto e não devolve `output.dir`.

---

### F1.17 — Worker WASM, WebGPU e prévia/still no web

- **Frente:** A/D · **Dono sugerido:** RENDER/web (DS-F).
- **Escopo:** `render-wasm` (cdylib, `wasm-bindgen`) sobre `render-service` com feature `web`; worker
  `type:'module'` recebendo `OffscreenCanvas` e os mesmos envelopes por `MessagePort`; gate de WebGPU (sem WebGPU =
  `unsupported`, sem WebGL2/CPU); limites conservadores anunciados no `hello` (`min(preset, 4096,
  maxTextureDimension2D)`); textura RGBA8 + mips com decode no worker, ≤2 uploads/frame, cache por `id+hash`,
  downscale **anunciado** acima do efetivo; degraus de fallback (escala → `draft` → `maxFps=30` → erro) com
  `stats.previewScale`/`effectivePreset`; `hello.render.web` com orçamento/canvas/escala/fps/memória/fallback e
  `hello.render.texture` com o efetivo (`maxDimension = limits.maxTextureDim`); still ≤4096 px/lado e 32 MP para
  OPFS/download (fumaça).
- **Arquivos previstos:** `crates/render/render-wasm/src/lib.rs`; `apps/web/src/render/worker/render.worker.ts`,
  `apps/web/src/render/worker/bridge.ts`, `apps/web/src/render/webgpu/{capabilities.ts,textures.ts}`;
  `tests/render/wasm/*.test.ts`; fixture de `hello.render.features`.
- **Depende de:** F1.1, F1.5, F1.10.
- **Testes que fecha:** `F1-W1…W3`, `F1-W5/W6`; `F1-W4` como fumaça (conclui no `deadlineMs`, hash estável em 2
  execuções do mesmo navegador; golden/3×/galeria são F4); `F1-T1`, `F1-T3`, `F1-T5`; `T-V1-050` no worker;
  `T-V1-046/049` variante web; `T-V1-042` **smoke** da metade “>4096 = `unsupported`” (o ID fecha em F4).
- **Risco:** adaptador sem WebGPU; `maxTextureDimension2D < 4096`; thread única competindo com decode; heap
  `wasm32`; `device.lost`; usar o web para “compensar” atraso do desktop.
- **Aceite:** worker sobe e desenha em WebGPU; `hello` anuncia limites efetivos; preview ≥30 fps com escala ≥0,67
  no `web-ref-1`; still 4K de fumaça dentro de `deadlineMs`; degraus visíveis em `stats`; KTX2 recusado; nenhum
  fallback WebGL2/CPU.

---

### F1.18 — Benchmark: cena de referência, casos, baselines e harness

- **Frente:** E · **Dono sugerido:** COORD/RENDER (MIMO + DS-F).
- **Escopo:** **F1.18a (onda 1)** = criar `tests/render/reference/scenes/REF-praca-v1.json` (piso, cubo, esfera,
  parede, cilindro), `shots.json` S1–S5, `CHANGELOG.md` e o esqueleto do harness; **F1.18b (onda 5)** = medir e
  registrar baselines. O harness lê `tests/render/benchmark/budgets.json` (nunca hardcode):
  `npm run perf:browser -- --view render --case REF-praca-v1@1/S1-frontal` (estender o
  `tests/e2e/perf-browser.mjs` existente), 5 warm-ups + 10 runs, mediana/p95, registro `§5.5`, saída em
  `tests/render/out/benchmark/`. Criar baselines por GPU em `baselines/` (desktop e `web-ref-1`). Medir
  `T-V1-049` com `scripts/medir-gpu-memoria.mjs`.
- **Arquivos previstos:** `tests/render/reference/**`; `tests/render/benchmark/{cases-perf.json,baselines/*}`;
  `tests/e2e/perf-browser.mjs` (extensão, comando de `BENCHMARK` Anexo A); `package.json` **não** (script npm é
  F1.19).
- **Depende de:** **F1.18a** só do gate F0 (cena/shots não dependem de código); **F1.18b** de F1.10, F1.13 e F1.14.
- **Testes que fecha:** `T-V1-046`, `T-V1-047`, `T-V1-049`; `F1-P1…P6`; `T-V1-048` **não** (F3).
- **Risco:** medir em llvmpipe/iGPU e chamar de “referência”; misturar GPUs no mesmo relatório; cena mudar sem bump;
  benchmark rodar com a view em segundo plano; números sem ambiente.
- **Aceite:** cena/shots versionados e determinísticos (sem asset do Enscape); harness lê `budgets.json`; relatório
  com GPU/driver/versão/preset/resolução/warm-ups/runs/mediana/p95; baseline separada por máquina; `F1-P4` reprova
  se houver UI na imagem.

---

### F1.19 — CI, contratos, fronteiras e fechamento da migração

- **Frente:** E · **Dono sugerido:** COORD (MIMO + DS-F).
- **Escopo:** ligar no workflow os passos de `CI.md §1` para o workspace novo (`cargo fmt/clippy/test
  --manifest-path crates/render/Cargo.toml`), o `wasm32` check, `npm run check:render-contracts --strict`,
  `npm run typecheck/lint/test/build` e o script de fronteiras; estender `check-render-contracts` para os caminhos
  reais (incluindo a divergência declarada entre `apps/web/src/render/**` citado no script e
  `apps/web/src/ui/render/**` da `UI §2.4` — resolver por decisão do coordenador, não por exceção silenciosa);
  garantir que “pendente” de `crates/render/**`/`params.rs` vire “ok” e que aviso novo reprove o `--strict`;
  remover `crates/hestia-renderer` **somente depois** de os mesmos testes de integração passarem no serviço novo
  (`ARQUITETURA §2.6`); atualizar `CI.md §1.1/§2` com o estado real **após** a F0.23 fechar.
- **Arquivos previstos:** `.github/workflows/ci.yml`; `scripts/check-render-contracts.mjs` (paths/checks);
  `package.json` (scripts); `docs/render/CI.md` (somente após F0.23, com o coordenador);
  remoção de `crates/hestia-renderer/**`.
- **Depende de:** F1.1–F1.18 (fechamento).
- **Testes que fecha:** nenhum `T-V1-*` novo; é o portão que **executa** todos os IDs das fases; `ARQUITETURA §9`
  #1–#10 (exceto #11–#13, que são F4/F5).
- **Risco:** check 4 reprovar `params.rs` recém-criado; workflow sem GPU falhar perf; remover o protótipo antes da
  paridade; `CI.md` atualizado em paralelo à F0.23 (dois donos); `--strict` com aviso isento órfão.
- **Aceite:** pipeline verde do zero em runner limpo (Rust fmt/clippy/test, wasm check, contratos `--strict`, TS,
  build); script de fronteiras no CI; nenhum aviso novo sem isenção documentada; protótipo removido só com
  paridade provada; relatório de conformidade da F1 anexado ao gate.

---

## 4. Ordem, paralelização e caminho crítico

### 4.1 Ondas de execução

As semanas abaixo são **relativas** (não promessa de calendário). O que importa é a ordem e o que pode rodar junto.

| Onda | Objetivo | Cards em paralelo | Slot ocupado | Saída que destrava |
|---|---|---|---|---|
| **0** | Fechar a F0 | F0.23 (`--strict`/`CI.md`), ratificações, F0.39–F0.41 | — | F1 autorizada |
| **1** | Fundação | **F1.1** (dono do workspace) · **F1.16** (modelo TS, não depende de Rust) · **F1.18a** (cena `REF-praca-v1` + `shots.json` + esqueleto do harness) | A, D, E | Workspace, `Project.render` e cena de referência |
| **2** | Contratos e núcleo | **F1.2** · **F1.3** · **F1.5** (começa quando F1.2 publica as formas) | A, B | Protocolo 1.2, cena/hash/câmera, paridade |
| **3** | Serviço | **F1.4** · **F1.6** · **F1.8** (após F1.6) · **F1.10** (após F1.3/F1.4 + cena) · **F1.9 spike** (após F1.6/F1.8) | A, B, C, E | Canal de cena, sidecar, supervisor, raster mínimo |
| **4** | Integração | **F1.7** · **F1.11** · **F1.9 produção** · **F1.12** · **F1.14** (esqueleto → canvas) · **F1.15** (esqueleto → painel) · **F1.17** (web) · **F1.13** (shell, após esqueletos) | A, B, C, D | Preview no canvas, job de fumaça, view integrada |
| **5** | Medição e fechamento | **F1.18b** (medição) · **F1.19** (CI/contratos/remoção) · revisão independente | E + revisor | Evidência do gate F1 |

> **Regra de slot:** a onda 1 começa com 3 frentes porque F1.2/F1.3 dependem do workspace e a view
> (F1.12–F1.15) depende do serviço. Não se abre card “de reserva” para ocupar slot: a `PLANO-EXECUCAO` manda
> reduzir, não inventar.

### 4.2 Dependências (quem bloqueia quem)

| Card | Depende de | Bloqueia | Observação |
|---|---|---|---|
| F1.1 | gate F0 | **todos os Rust** | Cria também os `params.rs` que o check 4 espera |
| F1.2 | F1.1 | F1.4, F1.5, F1.6, F1.7 | Formas antes de qualquer dispatch |
| F1.3 | F1.1 | F1.4, F1.7, F1.10 | Hash/câmera/settings são base do resto |
| F1.4 | F1.2, F1.3 | F1.7, F1.10 | Snapshot aplicado é pré-condição de frame |
| F1.5 | F1.2, F1.3 | F1.15, F1.17, F1.19 | Paridade antes da UI e do web |
| F1.6 | F1.1, F1.2 | F1.7, F1.8, F1.9 | Processo/token antes de dispatch/prévia |
| F1.7 | F1.4, F1.6 | F1.11 | Câmera/settings antes do job |
| F1.8 | F1.6 | F1.9, F1.12 | Supervisor antes da sessão |
| F1.9 | F1.6, F1.8 | F1.14 | Decisão do canal antes do canvas |
| F1.10 | F1.3, F1.4, F1.18a | F1.11, F1.14, F1.17, F1.18b | Raster antes de preview/still |
| F1.11 | F1.7, F1.10 | gate (still de fumaça) | Não bloqueia a view, mas bloqueia o item 10 do gate |
| F1.12 | F1.5, F1.8 | F1.13, F1.14 | Sessão antes da aba/canvas |
| F1.13 | F1.12 + esqueletos F1.14/F1.15 | F1.14/F1.15 (integração), F1.18b | Dono único do shell/CSS; esqueletos não dependem dele |
| F1.14 | F1.9, F1.10, F1.12 | F1.18b | Canvas/HUD antes da medição; esqueleto só precisa de F1.12 |
| F1.15 | F1.5, F1.16 (esqueleto); F1.12, F1.13 (integração/CSS) | gate (settings mínimos) | Publica o esqueleto antes de F1.13; final depois do CSS |
| F1.16 | F0 ratificado | F1.15 | Não depende de Rust; pode começar na onda 1 |
| F1.17 | F1.1, F1.5, F1.10 | gate web | Web não bloqueia desktop |
| F1.18 | F1.18a: gate F0; F1.18b: F1.10, F1.13, F1.14 | gate | Mede o que existe; a cena não espera código |
| F1.19 | F1.1–F1.18 | gate | Fechamento, não desenvolvimento |

### 4.3 Caminho crítico

```
F1.1 → F1.3 → F1.4 → F1.7 → F1.10 → F1.11 → F1.14 → F1.13 → F1.18 → F1.19 → gate F1
        ↑
      F1.2 ──────────────┘  (paralelo, mas no caminho de F1.4/F1.7)
```

- **10 elos** no caminho mais longo. Qualquer atraso em F1.1, F1.3, F1.4, F1.7, F1.10 ou F1.14 empurra o gate.
- **F1.14 também depende de F1.12** (sessão), que segue por F1.6→F1.8 num ramo mais curto. Se F1.12 atrasar, ela
  entra no caminho crítico e o gate anda junto — por isso a sessão não é “detalhe de UI”.
- **F1.2** corre em paralelo com F1.3, mas também é crítico para F1.4/F1.6: os dois precisam fechar na mesma onda.
- **F1.16** e **F1.18a** são a válvula de escape: começam na onda 1 e não dependem do workspace. Se o Rust atrasar,
  o modelo e a cena não param.
- **F1.17 (web)** pode andar em paralelo a partir da onda 3; ele **não** está no caminho crítico do desktop, mas é
  gate web na §1.4. Se o adaptador de referência faltar, o desvio é declarado no gate — não se usa o web para
  “segurar” a data do desktop.
- **F1.15 (painel)** não está no caminho crítico do preview: a view pode abrir com painel mínimo (qualidade/saída)
  e as seções desabilitadas. O gate aceita painel mínimo; o painel completo é F3/F4.

### 4.4 O que pode rodar junto (regra prática)

| Grupo | Cards | Por que não conflitam |
|---|---|---|
| G1 | F1.2 + F1.3 + F1.16 + F1.18a | Arquivos/crates distintos; F1.16 é TS/model, F1.18a é fixture |
| G2 | F1.4 + F1.6 + F1.5 | F1.4/F1.6 no serviço; F1.5 no `plugin-api`/fixtures |
| G3 | F1.7 + F1.8 + F1.10 | Serviço (dispatch), app (supervisor) e raster |
| G4 | F1.9 + F1.12 + F1.15 (esqueleto) + F1.17 | Prévia, sessão, painel e web em subpastas distintas |
| G5 | F1.11 + F1.14 + F1.13 + F1.18b | Job, canvas, shell e medição; F1.13 é o único dono do shell |
| G6 | F1.19 + revisão independente | CI e revisor não editam os mesmos arquivos |

**Nunca em paralelo:**

- dois cards editando o mesmo arquivo compartilhado da §3.0;
- F1.13 e qualquer outro card em `App.tsx`/`state.ts`/`ViewTabs`/`Ribbon`;
- F1.16 e outro card em `packages/model`/`packages/io`;
- F1.19 e alguém em `package.json`/workflow/`check-render-contracts`;
- duas medições de performance na mesma GPU ao mesmo tempo (contamina o número).

### 4.5 Ordem de merge sugerida

1. F1.1 (workspace) — sem ela, nada compila no CI.
2. F1.2, F1.3, F1.5, F1.16 — contratos e modelo; habilitam testes dos demais.
3. F1.4, F1.6, F1.8 — cena e processo.
4. F1.7, F1.10, F1.9 — dispatch, frame e prévia.
5. F1.12, F1.11 — sessão e job.
6. F1.14, F1.15, F1.13 — canvas, painel e shell (F1.13 pode ter um merge inicial de esqueleto e um final).
7. F1.17 — web.
8. F1.18, F1.19 — medição e CI.
9. Gate F1.

> O merge do esqueleto de F1.13 **não** é o merge da task: ele só existe para os imports compilarem e é marcado como
> “esqueleto” no relatório. O aceite de F1.13 só fecha no merge final, com a view funcionando.

### 4.6 Pontos de sincronização (obrigatórios)

| Ponto | Quando | O que se decide | Quem participa |
|---|---|---|---|
| **S0** | fim da onda 0 | Gate F0 fechado; contratos congelados; nenhum card aberto | Coordenador + dono |
| **S1** | fim da onda 1 | Workspace compila e fronteiras passam; cena `REF-praca-v1` publicada; `Project.render` com tipos | A, D, E |
| **S2** | meio da onda 3 | Spike shm × ws medido; decisão de manter/reverter registrada | C + coordenador |
| **S3** | fim da onda 3 | Snapshot 1 M tri e primeiro frame no serviço; protocolo/paridade verdes | A, B, C |
| **S4** | meio da onda 4 | Preview no canvas + job de fumaça; UI mínima instalada | C, D |
| **S5** | fim da onda 4 | Congelamento de código; só correção de gate | Todos |
| **S6** | onda 5 | Medição, revisão independente e decisão do dono | Coordenador + revisor + dono |

---

## 5. Contrato de não-desvio

### 5.1 Proibições (reprovam o card, não “viram dívida”)

| # | Proibição | Fonte | Como se detecta |
|---:|---|---|---|
| P1 | Still a partir de screenshot/`canvas.toBlob`/`toDataURL`/`captureStream`/`drawImage` | `SPEC-CENA §2.3`; `ARQUITETURA §3.9`; `CI.md` check 1 | check 1 + inspeção do job; re-render na resolução pedida |
| P2 | Pixel de cena/still no protocolo; `data:image/*`; campo `png/jpeg/image/frame/pixels/bitmap/screenshot` | `PROTOCOLO §1.1/§4.1`; `CI.md` check 2 | check 2 + `image_payload_forbidden`; `T-V1-010` |
| P3 | Reordenar, remover ou duplicar passe do frame graph | `render-frame-graph.json`; `SPEC-POST §9.2`; `CI.md` check 3 | check 3; grafo versionado; `T-V1-030` só em F4 |
| P4 | Fallback silencioso (WebGL2/CPU no web; WS sem anunciar quando `shm` falha; preset “efetivo” sem `stats`) | `ARQUITETURA §4.3/§4.4`; `DECISOES-TECNICAS-F1 §1.5/§3.5` | `welcome.preview`, `stats.preview_fallback`, `stats.effectivePreset`, `F1-W5` |
| P5 | Anunciar feature que não funciona ponta a ponta | `FEATURES §4.2`; `PROTOCOLO §2.1` | `T-V1-050/051`; revisão do `hello` contra a tabela de features |
| P6 | Clamp silencioso de settings/caminho/resolução | `SCHEMAS §1.3`; `CONTRATO §7.2` | `T-V1-009`; erro claro em vez de ajuste |
| P7 | Inventar campo de fio, mensagem, rota ou arquivo fora de `SCHEMAS`/`PROTOCOLO`/`ARQUITETURA` | `PLANO §“Regras de integração”` | paridade de fixtures + revisão de diff |
| P8 | Copiar shader/LUT/textura/binário/asset do Enscape ou de terceiros sem licença | `PLANO §“Não copiar”`; `BENCHMARK §8-R7` | revisão do gate; `NOTICE`; SHA-256 de origem |
| P9 | Dependência nova sem decisão (GPU, codec, compressão, rede) | `ARQUITETURA §2/§10` | revisão de `Cargo.toml`/`package.json`; “por que precisa” no relatório |
| P10 | Ajustar spec/doc para “fechar” código, ou editar arquivo de outro dono | §3.0; `CI.md §3` | revisão de diff; dono do arquivo aprova |
| P11 | Logar token, pixels, conteúdo de cena ou caminho absoluto em telemetria | `ARQUITETURA §3.6/§7.4` | inspeção de log; teste de token |
| P12 | Deixar o job alterar cena, câmera da sessão ou `Project.render` | `PROTOCOLO §5.2 #12`; `CONTRATO §4.7` | pins + teste de job; `T-R3` |

> “Dívida” só existe para o que a spec permite adiar (ex.: `shadows-csm` no-op na F1, painel de atmosfera
> desabilitado). **Atalho não é dívida**: é desvio, e desvio sem `DESVIOS.md` não passa no gate (`CI.md §3`).

### 5.2 Relatório de conformidade (por task e consolidado)

Cada task entrega um bloco curto, no template:

```md
### Conformidade — F1.x
- Escopo executado: ...
- Arquivos tocados: ...
- Testes: T-V1-xxx (verde; comando + saída), F1-Pn (se houver)
- Proibições P1–P12: OK / N/A / desvio (id)
- Placeholders declarados: nó → o que falta → fase de fechamento
- Números: (se houver) ambiente §5.5 + mediana/p95
- Desvios: nenhum / DV-xx (dono, fase, mitigação)
- Riscos abertos: ...
```

O consolidado da F1 é a soma dos blocos + tabela de placeholders + tabela de desvios + evidência do gate (§6).
**Nada de “conforme” sem comando.**

### 5.3 Placeholders permitidos na F1 (declarados, não escondidos)

| Nó/área | Implementação F1 | Fecha em | Evidência exigida |
|---|---|---|---|
| `shadows-csm` | no-op declarado (sem sombra projetada) | F2 | `SCHEMAS §3.2`; orçamento medido em F2 |
| `sky-atmosphere` | gradiente/sol simples, sem LUT/nuvens/névoa | F3 | `T-V1-015/016/018/019` ficam para F3 |
| `direct-lighting-materials` | um directional, sem BRDF PBR final | F2 | `T-V1-020…025` ficam para F2 |
| `ambient-ibl-ssao` | ambiente constante, sem IBL/GTAO | F2 | `T-V1-030/032` só em F4 (cor final) |
| `dof`/`bloom-*`/`sharpen` | no-op na ordem canônica | F3/F4 | check 3 continua verde |
| `render-atmosphere` crate | stub sem LUT | F3 | `ARQUITETURA §2.2` (folha não conhece serviço) |
| Painel Atmosfera/Sombras/Terreno | acordeão desabilitado com motivo/fase | F2/F3 | `UI §7.2` (desabilitado com motivo), `T-V1-051` |
| Web still 4K | fumaça até 4096/32 MP; sem EXR | F4/v2 | `T-V1-042` metade web; F4 completa |

**Regra:** placeholder sem linha nesta tabela é **implementação incompleta escondida** e reprova na revisão.

### 5.4 Revisor independente

- **Quem:** alguém que **não** implementou o card nem é dono do arquivo. Pode ser o coordenador (DS-F) ou outro
  subagente de revisão, mas nunca o autor. Não cria subagente dentro de subagente; o coordenador designa.
- **O que faz, nesta ordem:**
  1. roda o portão do card e confere os IDs de teste;
  2. inspeciona o **fio** (mensagens, `ws_preview_bytes`, `done.outputs[].path`, ausência de pixel);
  3. inspeciona a **imagem** do still (resolução real, sem UI, sem overlay);
  4. lê o diff contra a §5.1 (P1–P12) e a §3.0 (propriedade de arquivo);
  5. confere o relatório de conformidade (§5.2) e a tabela de placeholders (§5.3);
  6. emite **parecer**: `aprovado`, `aprovado com ressalva` (desvio registrado) ou `reprovado` (motivo + arquivo).
- **Poder de veto:** reprova merge que viole P1–P12, mesmo com testes verdes. “Teste passou” não absolve atalho.
- **Independência:** o revisor não conserta o código no mesmo card; aponta e devolve. Correção é do autor.
- **Frequência:** todo card tem revisão; o gate tem revisão consolidada com pelo menos um revisor que não tocou
  nos arquivos centrais (F1.1/F1.4/F1.10/F1.13).

### 5.5 Desvio: como registrar e quando parar

1. O autor **para** e escreve o desvio: o que a spec pede, o que o código faz, por que, impacto, dono, fase.
2. Se o desvio muda forma de dados, ele **não** entra no código antes de `DESVIOS.md` (regra de ouro do `CI.md §3`).
3. O coordenador decide: corrigir agora, aceitar com ressalva no gate, ou reverter.
4. Nada de “exceção no script” sem entrada no `DESVIOS.md`; isenção no check ⇔ débito com dono/fase.
5. Desvio de performance não vira “orçamento novo”; vira **reprovação** ou **redução de escopo** ratificada.

### 5.6 Cenários de bloqueio (o que NÃO fazer)

| Situação | Resposta correta | Resposta proibida |
|---|---|---|
| GPU do desktop não sustenta 1080p30 | medir, reduzir resolução/qualidade **declarada**, reportar; se não houver número, gate vermelho | “passa com 25 fps” ou medir em outra máquina sem registrar |
| WebGPU ausente na máquina de teste | view `unsupported`; gate web fica pendente com desvio datado | cair para WebGL2/CPU |
| `shm` falha/perde 25 % | reverter para WS, atualizar `welcome`, registrar `DESVIOS` | manter shm “porque o desenho previa” |
| Fixture não decodifica no Rust | corrigir contrato/implementação | “o TS é a fonte e o Rust ignora” |
| Check 4 reprova `params.rs` | comentar `fonte:`/`spec:` | remover o arquivo para o check não ver |
| Obra sem cena de referência | usar `REF-praca-v1` (F1.18a) | medir com cubo de demo e chamar de gate |
| Sem tempo para o still de fumaça | gate vermelho no item 10 | “still é F4, então não precisa” (o item 10 é da F1) |

---

## 6. Portão da F1

### 6.1 Demo (roteiro de 12 passos, apresentada pelo dono da fase)

1. Abrir um projeto com a `REF-praca-v1` (ou projeto real não vazio).
2. **Vista ▸ Renderizar** → exatamente uma aba Render; sem janela de SO; docks/opções/gizmos ausentes.
3. Primeiro feedback em ≤100 ms; etapas nomeadas (backend, cena, primeiro quadro), sem % falso.
4. HUD mostra modo, 1920×1080, fps real e backend (`nativo`); status mostra “Render ao vivo”.
5. Órbita com mouse; voo com `WASD/QE/Shift`; `W` não cria parede; `F` enquadra; `Home` repõe.
6. Câmera do render não altera a vista 3D nem marca o projeto como alterado.
7. Painel: mudar qualidade de prévia/escala (aplica ao vivo em ≤300 ms; um slider = um undo) e resolução de saída
   (atualiza o rascunho do job; não re-renderiza a prévia).
8. Abrir as seções de Atmosfera/Sombras/Terreno: desabilitadas com motivo e fase; nenhum campo “fantasma”.
9. **Capturar imagem** (1920×1080, samples 32): progresso por fase ≤10 Hz; `done`; abrir o PNG e mostrar
   resolução exata, sem HUD, sem overlay; conferir hash no `done`.
10. Cancelar uma segunda captura no meio: `.part` some; volta à prévia; galeria sem item.
11. Fechar a aba: backend encerra em ≤2 s no caminho limpo (kill em ≤5 s); `ps`/`/dev/shm` sem órfão; reabrir
    funciona.
12. (Se web) abrir a view no navegador de referência: worker sobe, WebGPU, preview e still de fumaça; sem WebGPU,
    estado `unsupported` claro.

### 6.2 Suíte automatizada (comandos e o que cada um prova)

| # | Comando | Prova |
|---:|---|---|
| 1 | `cargo fmt --check --manifest-path crates/render/Cargo.toml` | estilo do workspace |
| 2 | `cargo clippy --manifest-path crates/render/Cargo.toml -- -D warnings` | lints como erro |
| 3 | `cargo test --manifest-path crates/render/Cargo.toml` | unitários/integração Rust |
| 4 | `cargo check --manifest-path crates/render/Cargo.toml --target wasm32-unknown-unknown -p render-service --no-default-features --features web` | núcleo não puxa socket |
| 5 | `node scripts/check-render-boundaries.mjs` | regras da `ARQUITETURA §2.4` |
| 6 | `npm run typecheck` | contratos TS |
| 7 | `npm run lint` | eslint + checks existentes |
| 8 | `npx vitest run` | unitários TS (inclui paridade/modelo/sessão) |
| 9 | `npm run build` | bundle web |
| 10 | `node scripts/check-render-contracts.mjs --strict` | schemas, fixtures, pixels, passes, features, orçamentos |
| 11 | `npm run perf:browser -- --view render --case REF-praca-v1@1/S1-frontal --out tests/render/out/benchmark` | `F1-P1…P4` |
| 12 | `npm run test:perf` (caso `render-preview`) | p95 contra `budgets.json` × 1,2 |
| 13 | `node tests/e2e/orbit-fly.mjs` (a criar na F1) | `T-V1-037`, `E3`, `E6` |

**Ordem:** 10 → 1–9 → 11–13 (contrato antes de número). Falha curta para no primeiro vermelho.
**Fora do CI:** `cargo bench` é relatório, não gate (`ARQUITETURA §8.4`); `F1-P6` (5 min) roda no gate, não em todo
push.

### 6.3 Evidência de benchmark (o que o dono vê)

Para cada número: `BENCHMARK §5.5` completo (GPU, driver, SO, rustc, `gitRev`, preset, resolução, runs, warm-ups)
+ `medianFps`, `p95FrameMs`, `vramPeakMb`, `notes`. Anexos:

- `tests/render/out/benchmark/<case>_preview.json` (5 warm-ups, 10 runs, mediana/p95/p99);
- `..._sync.json` (1 M tri, TTF, boot);
- `..._mem.json` (VRAM/RSS; `scripts/medir-gpu-memoria.mjs`);
- `..._preview_shm.json` e `..._preview_ws.json` (A×C; só se o shm for mantido ou para provar a reversão);
- `baselines/<gpu>.json` e, se web, `baselines/web-ref-1.json`;
- relatório visual simples do preview/still (sem golden de imagem na F1).

**Regra:** número sem ambiente é inválido; número com a view em segundo plano é inválido; número de outra GPU
misturado no mesmo relatório é inválido.

### 6.4 O que o dono revisa (checklist de aceite)

| Área | O que olhar | Reprova se |
|---|---|---|
| Escopo | A F1 entrega preview + view + still de fumaça; nada de 4K/galeria/atmosfera final | Alguém apresentar F2/F3 como “já pronto” |
| Preview | 1080p, ≥30 fps mediano, p95 ≤33,3 ms, HUD honesto | Número sem ambiente, canvas CSS escalado, view em fundo |
| Imagem | Primeiro frame com a cena real; sem UI na captura | Cubo de demo; overlay/gizmo no PNG |
| Still | 1080p/32, re-render, path+hash, `.part` limpo | Screenshot, upscale de preview, arquivo sobrescrito |
| Protocolo | Nenhum pixel; `hello/welcome` 1.2; erros claros | `data:image`, campo de pixel, mensagem nova sem contrato |
| Auth | Token 0600, sem token em argv/log/tela; lockout | Token impresso/armazenado em `localStorage` |
| Ciclo de vida | Fechar ≤2 s, sem órfão; crash com 1 retry | Processo zumbi, segmento órfão, loop de restart |
| UI | Aba única, faixa, status, seções desabilitadas com motivo | Modal, overlay legado, campos mortos |
| Persistência | Abrir/navegar/capturar não grava; um slider = um undo | Projeto sujo ao abrir; `render` semeado |
| Conformidade | P1–P12, placeholders declarados, desvios com dono/fase | “Conforme” sem comando; desvio escondido |
| Web | `F1-W` medido no `web-ref-1`; `unsupported` sem WebGPU | Fallback WebGL2/CPU; escala <0,67 escondida |
| Repositório | Nenhum asset do Enscape; nenhuma spec editada | Shader/textura/LUT de terceiros; doc ajustada ao código |

### 6.5 Decisão do gate

| Resultado | Condição | Consequência |
|---|---|---|
| **Aprovado** | Itens 1–12 e 14 verdes; web verde ou desvio aceito; revisão independente sem veto | F1 fecha; F2 pode começar |
| **Aprovado com ressalva** | Só itens não bloqueantes (ex.: web pendente de máquina) e desvio escrito com dono/prazo | F1 fecha para desktop; ressalva entra no `ESTADO-ATUAL`/`DESVIOS` |
| **Reprovado** | Qualquer item 1–12/14 vermelho, P1–P12 violado, ou número sem evidência | Não abre F2; corrige e reavalia |

**Não existe “aprovado por cansaço”.** Se o gate não fecha, a resposta é reduzir escopo **antes** de começar (ou
declarar a F1 como “parcial”), não afrouxar o número.

### 6.6 Artefatos de saída do gate

- relatório consolidado da F1 (conformidade + placeholders + desvios + benchmark);
- tabela de IDs `T-V1-*` verdes com comando e saída;
- registro de ambiente de cada medição;
- lista de arquivos/crates removidos (protótipo) e o que ficou como referência;
- decisão assinada pelo dono (aprovado/ressalva/reprovado).

---

## 7. Riscos e mitigação

| # | Risco | Impacto | Sinal/limiar | Mitigação | Dono |
|---:|---|---|---|---|---|
| R1 | **Sidecar no Linux** não apresenta GPU na webview (WebKitGTK sem WebGPU) | Alto: preview “preto” mesmo com sidecar OK | Canvas sem frame; `device.lost`/`unsupported` no console | Render no sidecar; apresentação por WebGL2/Canvas2D (`putImageData`), que é só upload/desenho; `ARQUITETURA §3.8`; testar no primeiro dia da F1.9 | C/D |
| R2 | `/dev/shm` pequeno, `noexec` ou permissão | Alto: shm inválido, fallback constante | `shm_invalid`; `preview_tearing` | Validar tamanho/magic/stride antes do `mmap`; `0600`; nome com `pid+nonce`; fallback WS anunciado; `F1-S4/S5` | C |
| R3 | Órfão do sidecar/segmento | Médio: GPU presa, lixo em `/dev/shm` | `ps`/`ls /dev/shm` após fechar | `--parent-pid`; `Drop` do supervisor; unlink após o 1º frame; `F1-S4`; `E6` | C |
| R4 | **WebGPU/WASM** indisponível ou limitado | Alto para o gate web | `navigator.gpu` ausente; `maxTextureDimension2D < 4096`; `device.lost` | Anunciar limites efetivos; degraus (escala → `draft` → `maxFps=30` → erro); `unsupported` sem WebGL2; `F1-W/T` | D/A |
| R5 | Heap `wasm32` + thread única | Alto: still web estoura/atrasa | OOM/lentidão; `measureUserAgentSpecificMemory` | Teto 4096/32 MP; encode streaming; ≤2 uploads/frame; sem OPFS/KTX2 na v1; `deadlineMs` | A/D |
| R6 | **Auth**: token em stdout/log/argv, corrida de primeira execução | Alto (segurança) | Token visível; 401 intermitente | Remover print do token (F1.6); arquivo `0600`; Tauri lê; nunca `localStorage`; lockout; `T-V1-050` | C |
| R7 | `Origin`/`Host` frouxo ou dev mode esquecido | Alto (processo local lê cena) | Conexão aceita de origem estranha | Allowlist; `--no-require-token` só dev e avisado; teste de recusa antes do `hello`; `PROTOCOLO §8` | C |
| R8 | **Performance** do preview: readback + 2 cópias + upload | Alto: 30 fps difícil com PBR futuro | p95 >33,3 ms; CPU >1 core | Medir A×C cedo; *latest-wins*; ring 3; não compor no React; perfil de passes; F1 usa shading reduzido, F2 remede | C/A |
| R9 | iGPU/llvmpipe como “máquina de referência” | Alto: número irreal ou vermelho injusto | `F1-P1` varia muito; sem GPU no runner | Baseline por GPU; gate em máquina nomeada; CI só smoke; nunca misturar | E |
| R10 | Protocolo/blob: alocar antes de validar, ack travar, ordem | Médio/alto: crash/OOM | pico de memória; `bad_blob`; ack timeout | Limites antes do parse; hash no fim; canal bounded; `T-V1-005`; fuzz | B/A |
| R11 | **UI**: React re-render por frame, arquivos compartilhados | Médio: fps e conflitos | fps cai com HUD; merge quebrado | Sessão fora de `UiState`; canvas imperativo; um dono por arquivo; handshake §3.1 | D |
| R12 | Overlay legado (`LiveRenderOverlay`, WebGL2/`toBlob`) sobrevive | Alto: screenshot/fonte errada | check 1 isento não sai | F1.13 remove do caminho; F1.19 confirma isenção removida; `UI §14` | D/E |
| R13 | `Project.render`: terceira forma, bump sem decisão, projeto sujo | Alto: dados do usuário | round-trip falha; `serializeProject` com `render` | `SPEC-PROJETO-RENDER §2/§8.2`; sem semear; leitura tolerante; `T-V1-052…057` | D |
| R14 | **Escopo**: F1 virar F2/F3 (“já que estamos aqui”) | Alto: atrasa gate e cria dívida | cards com BRDF/LUT/galeria | §1.3/§8; placeholders declarados; revisor veta P5/P7 | Coordenador |
| R15 | CI: “pendente” virar erro ao criar diretório incompleto | Médio: pipeline vermelho | check 4/6/7 | F1.1 cria `params.rs` com fonte; F1.19 ajusta paths e ordem; `CI.md §3` | E |
| R16 | Gate sem máquina WebGPU de referência | Médio: gate web indefinido | `L-W1` aberto | Nomear `web-ref-1` na 1ª medição; se não houver, ressalva datada — não “web pronto” | Coordenador |
| R17 | Perda de contexto entre subagentes | Médio: retrabalho | cards repetindo decisão | Interfaces §2.2 + relatório de conformidade + handoff no branch | Coordenador |

### 7.1 Riscos que **não** se mitigam na F1 (e por quê)

- **Assinatura/antivírus no Windows** (`ARQUITETURA §10-A6`): não há Windows no ambiente; entra no gate Windows
  pós-F4. A mitigação agora é não depender de nada exclusivo do Linux no código.
- **Paridade visual com o Enscape** (`BENCHMARK §8-R1`): é portão de paridade, pós-F4, em Windows licenciado. A F1
  não tenta “aproximar” a imagem.
- **Determinismo cross-GPU**: comparar imagem, não hash (`PROTOCOLO §4.5`). A F1 só mede o mesmo build/GPU.

---

## 8. O que **não** entra na F1

| Item | Fase | Motivo (curto) |
|---|---|---|
| Still 4K, EXR, alpha, camadas, `objectIdMap` | F4/v2 | O gate da F1 é preview; still de fumaça é 1080p/32 e PNG. Camadas são recusadas na v1 (C16) |
| Galeria, miniaturas, persistência de capturas | F4 | Depende de still final e de IndexedDB; a F1 pode abrir o modo com estado vazio honesto |
| Atmosfera física (LUTs, sol/SPA, nuvens, névoa, IBL, horizonte) | F3 | Painel desabilitado com motivo; nó existe como stub declarado |
| PBR (BRDF/F0/normal/alpha blend), CSM/PCSS, tonemap ACES, bloom/grade | F2/F3/F4 | A F1 prova pipeline/câmera/perf; o shading final é F2 |
| Terreno, `terrain.plane`, LOD, fallback de piso | F2 | `terrain.plane` não é anunciada na F1; `ground.mode` fica desabilitado |
| Overrides de material **renderizados** | F2 | O contrato/mensagem existe; a F1 não anuncia a feature |
| Determinismo 3× do still, golden, SSIM/ΔE | F2/F4 | Sem shading final e sem golden; hash da F1 é informativo |
| Panorama, vídeo, áudio, motion blur | F5 | Contrato 1.2 existe; implementação é F5 (desktop) / v2 (web) |
| Walk/colisão, câmera ortográfica, two-point, estéreo, DOF | v2/F4/F5 | Fora do contrato v1; `UI §15` e `CONTRATO §3.7` |
| RT/BVH/ReSTIR, denoise, FSR/DLSS/XeSS, FXAA, TAA com histórico | F6/v2 | GI v1 é IBL+GTAO; captura v1 é sem AA (`SCHEMAS §3.2`) |
| KTX2/Basis, BC/ASTC/ETC2, OPFS no web | v2.1/v2.4 | `D-TEXTURA-WEB = A`; gatilho medido (`DECISOES-TECNICAS-F1 §2.3`) |
| Presets do usuário, restaurar câmera/settings da galeria, backend “morno” | v2/F4 | `D-PRESETS-USUARIO`, D7, D4; a v1 para o backend ao fechar |
| Split de painéis, segunda janela, mobile/Safari | v2 | Palco inteiro e um canvas na v1 (`FLUXO D2`, `UI §15`) |
| Paridade com Enscape e calibração de presets | pós-F4 (Windows) | `BENCHMARK §4.3.2`; não há Enscape no Linux |
| Migração/limpeza de todos os débitos de UI legada | F4 | A F1 remove o overlay do caminho; o restante da UI antiga é F4 |

> A lista acima é **escopo**, não “talvez”. Se um card precisar de um item dela para fechar o gate, o coordenador
> reduz o gate ou renegocia a fase — não antecipa silenciosamente.

---

## 9. Rastreabilidade, decisões abertas e próximo passo

### 9.1 De onde vem cada parte deste plano

| Seção deste plano | Fonte normativa |
|---|---|
| Meta e vertical slice | `PLANO-EXECUCAO §“Fases e portões”`; `FLUXO §2/§3`; `UI §2/§3` |
| Critério 1080p/30, TTF, sync, VRAM | `BENCHMARK §5.1/§5.3/§7 F1`; `MATRIZ T-V1-046/047/049` |
| Workspace, crates, features, fronteiras | `ARQUITETURA §2` |
| Sidecar, token, loopback, logs, crash | `ARQUITETURA §3`; `PROTOCOLO §8` |
| Prévia shm/ws, seqlock, fallback | `ARQUITETURA §3.8/§6.3/§6.4`; `DECISOES-TECNICAS-F1 §3` |
| Envelope, mensagens, erros, limites | `PROTOCOLO §1–§7/§9` |
| Cena, câmera, hashes, deltas | `CONTRATO-CENA §3–§5/§7` |
| Settings, output, presets, determinismo | `SCHEMAS §1–§4` |
| View, painel, HUD, estados, i18n | `UI §2–§12/§14`; `FLUXO §3/§9` |
| `Project.render` e migração | `SPEC-PROJETO-RENDER §2/§5/§7/§8` |
| Flags e features | `FEATURES-PENDENTES-HESTIA §3–§5` |
| Web (decisão A), régua e textura | `ARQUITETURA §4`; `DECISOES-TECNICAS-F1 §1/§2` |
| Contratos, checagens e gate | `CI.md §1–§5`; `MATRIZ §4`; `CHECKLIST §2` |
| Não copiar / licença | `PLANO §“Não copiar”`; `BENCHMARK §8-R7`; `INVENTARIO §7` |

### 9.2 Decisões que **continuam abertas** (e não podem ser resolvidas por código)

| ID | O que falta | Quando fecha | Dono |
|---|---|---|---|
| `L-W1`/`L-W6` | Qual é o adaptador/navegador web de referência e sua matriz de features | Primeira execução de `F1-W1`; baseline `web-ref-1` | RENDER/ARQ |
| `L-S1` | O shm realmente ganha ≥25 % e ≤0,25 core | Spike S2 (meio da F1) | ARQ |
| `D-R-SCHEMA-BUMP` | Manter 30 ou subir para 31 (recomendação A) | Gate F0 | DONO/ARQ |
| `D-R-OUTPUT` | Guardar `basenamePattern` ou só valores efetivos | Gate F0 | ARQ/UI |
| `D-CORES-STATUS`/`D-AJUDA`/`D-FPS` | Cores de status, ajuda, fps sempre visível | F1 (UI), mas não bloqueiam preview | UI |
| Divergência `apps/web/src/render/**` × `apps/web/src/ui/render/**` | Qual caminho o check da F0.23 passa a considerar | F1.19, com o coordenador | COORD |
| Gate web sem máquina | Ressalva datada ou bloqueio | Gate F1 | DONO |
| Escopo de `T-V1-050` na F1 | Consistência (`features ⊆ implementado`) ou as 11 flags da matriz já na F1 | Gate F0/F1 (este plano adota a consistência; a lista completa é fim da v1) | ARQ/COORD |

### 9.3 Definição de pronto **deste plano** (F0.42)

- [x] Meta, vertical slice e critério objetivo (desktop 1080p/30) separados do que é F2/F4.
- [x] Cinco frentes com missão, cards e saída.
- [x] 19 cards com escopo, arquivos, dependências, testes (`T-V1-*` ou justificativa de build), risco e aceite.
- [x] Um dono por arquivo compartilhado e handshake de interface para o trabalho paralelo.
- [x] Ordem, paralelização, caminho crítico e pontos de sincronização.
- [x] Contrato de não-desvio (P1–P12), placeholders declarados, revisor independente e desvio registrado.
- [x] Portão com demo, suíte, benchmark, checklist do dono e decisão.
- [x] Riscos (sidecar Linux, WebGPU/WASM, auth, performance) com mitigação e dono.
- [x] Lista do que não entra na F1, com motivo e fase.
- [x] Nenhum arquivo existente alterado por esta task; nenhum commit; nenhuma rota/campo inventado.

### 9.4 Próximo passo operacional

1. O dono fecha a F0 (aprovação formal; a F0.23 já está entregue) e ratifica §0.1.
2. O coordenador abre as branches `render/f1-*`, publica as interfaces da §2.2 e agenda o **S0**.
3. Onda 1: F1.1 + F1.16 + F1.18a. Nada de UI/serviço antes de o workspace e a cena existirem.
4. No **S1**, se o workspace não compilar ou a cena não estiver versionada, a F1 **para** e o gate F0 é reaberto.
5. No **S2**, a decisão do shm é tomada por número; a partir daí, F1.14 pode escolher o caminho de apresentação.
6. No **S5**, congelamento; no **S6**, revisão independente e decisão do dono.

> **Resumo em uma linha:** a F1 entrega o **vertical slice do preview** com contrato, sidecar, view e medição —
> e nada além disso. O que for de imagem bonita, still 4K, galeria ou atmosfera fica para a fase dona, com o número
> remedido, não herdado.

