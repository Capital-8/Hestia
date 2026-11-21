# CI e portão F0 — contratos do renderizador

**Task:** F0.23 (fechamento) · **Data:** 2026-11-21 · **Branch:** `feat/render-enscape-like`
**Papel:** dizer, em um só lugar, quais comandos compõem o gate, o que cada um pega, o que é
**erro × aviso × pendente** no `check-render-contracts`, e como rodar local e em CI.

Não é documento normativo de forma/comportamento: quem manda é `SCHEMAS.md`, `PROTOCOLO.md`,
`BENCHMARK.md` e as specs de `enscape-like/`. Este documento só descreve **como verificar**.

---

## 1. Comandos do gate

Ordem recomendada (falha curta: pare no primeiro vermelho):

| # | Comando | O que pega | Origem |
|---:|---|---|---|
| 1 | `cargo fmt --check --manifest-path crates/hestia-renderer/Cargo.toml` | Rust não formatado | `PLANO-EXECUCAO` §Regras de integração |
| 2 | `cargo clippy --manifest-path crates/hestia-renderer/Cargo.toml -- -D warnings` | lints do Rust como erro | idem; `ARQUITETURA-RUST §9` #1 |
| 3 | `cargo test --manifest-path crates/hestia-renderer/Cargo.toml` | testes unitários do sidecar | idem |
| 4 | `npm run typecheck` | contratos TS (`tsconfig.json`, inclui `tests/`) | idem |
| 5 | `npm run lint` | eslint + `check-boundaries` + `check-parity` + `check-props-density` + `check-units` | idem |
| 6 | `npx vitest run` | suíte unitária (`vitest.config.ts`) | idem |
| 7 | `npm run build` | bundle do web (`build -w @hestia/web`) | idem |
| 8 | `node scripts/check-render-contracts.mjs --strict` | contratos do renderizador (§2) | `TAREFAS-F0-PENDENTES` §F0.23 |

Atalho do passo 8: `npm run check:render-contracts` (mesmo comando, `--strict` embutido).

Notas:

- `crates/geom-wasm` e `desktop/src-tauri` têm manifest próprio; rode `cargo fmt/clippy/test` neles
  também quando mexer neles. Quando existir o workspace `crates/render` (F1), os passos 1–3 passam a
  rodar também com `--manifest-path crates/render/Cargo.toml`.
- O `.github/workflows/ci.yml` de hoje roda `npm run check` (lint + typecheck + test) e `npm run build`
  nos PRs; os passos 1–3 e 8 **ainda não estão no workflow**. Para entrar quando o gate F0 for assinado:

  ```yaml
        - run: cargo fmt --check --manifest-path crates/hestia-renderer/Cargo.toml
        - run: cargo clippy --manifest-path crates/hestia-renderer/Cargo.toml -- -D warnings
        - run: cargo test --manifest-path crates/hestia-renderer/Cargo.toml
        - run: npm run check:render-contracts
  ```

- `cargo bench` **não** é gate (ruidoso): é relatório (`ARQUITETURA-RUST §9`, tabela de orçamentos).
- **Memória local:** `npm run typecheck` e `npm run build` estouram o heap padrão nesta máquina;
  use `NODE_OPTIONS=--max-old-space-size=8192` (typecheck) e `10240` (build). No `ci.yml` o build já
  roda com `NODE_OPTIONS: --max-old-space-size=4096`.
- **`git` no PATH:** `tests/contratoLixo.test.ts` e o relatório de evidência (`git rev-parse`) exigem
  `git` no `PATH`; nesta máquina ele está em `/home/dennylson/.local/opt/git/usr/bin` (em CI existe).

### 1.1 Estado conhecido no fechamento da F0.23 (2026-11-21)

| Comando | Estado nesta máquina | Observação |
|---|---|---|
| `cargo fmt --check` (hestia-renderer) | **REPROVA** | formatação pendente em `src/auth.rs` e `src/main.rs`; a F0.23 não altera código de produção |
| `cargo clippy -- -D warnings` | **REPROVA** | 6 erros `result_large_err` (`src/session.rs:345`, `src/main.rs:203`, …) |
| `cargo test` | PASSA | 8 testes |
| `npm run typecheck` | PASSA | local precisa de `NODE_OPTIONS=--max-old-space-size=8192`; sem isso o `tsc` estoura o heap desta máquina |
| `npm run lint` | **REPROVA** | eslint + `check-boundaries` + `check-parity` + `check-props-density` passam; reprova em `scripts/check-units.mjs`: `apps/web/src/ui/render/LiveRenderOverlay.tsx` tem 1 formatação solta (base 0). Arquivo **não tocado** pela F0.23 (`git diff` vazio nele) — dívida pré-existente |
| `npx vitest run` | **REPROVA (local)** | 16.902 testes: 20–24 arquivos reprovando (números variam entre execuções) em áreas alheias à F0.23 — `packages/engine` (junções/fuzz), `packages/render` (plano/3D), `ifc-export`, escadas, atalhos, prévias de aberturas. `tests/contratoLixo.test.ts` reprova por `spawnSync git ENOENT` (o `git` desta máquina está fora do PATH; em CI existe). **Nenhum teste referencia** `tests/render/*`, `docs/render/*` ou o script |
| `npm run build` | PASSA com heap ampliado | sem `NODE_OPTIONS` o `vite build` aborta (exit 134, heap); com `NODE_OPTIONS=--max-old-space-size=10240` → `✓ built in 52.64s` + wasm copiado |
| `check-render-contracts` (relatório) | PASSA — exit 0 | 0 erro, 1 aviso isento, 6 pendentes, 7 ok |
| `check-render-contracts --strict` | PASSA — exit 0 | mesma saída; política em §3 |

> Os vermelhos (`fmt`, `clippy`, `check-units`, `vitest`, `build` sem heap) são **dívida/ambiente
> pré-existentes ao F0.23** e ficam registrados aqui para o dono decidir no gate: ou o gate F0 manda
> formatar/limpar (fora do escopo desta task, que não toca código de produção), ou ele é assinado com
> ressalva escrita. Este documento não os esconde.

<a id="sec-1-1a"></a>

#### §1.1a — JS/TS (execução do fechamento)

| Comando | Exit | Resumo |
|---|---:|---|
| `npm run lint` | 1 | ver a linha acima: só `check-units` reprova |
| `npx vitest run` | 1 | 20–24 arquivos / 27–34 testes em áreas alheias + `contratoLixo` sem `git` no PATH (16.835 passando) |
| `npm run build` | 0 | só com `NODE_OPTIONS=--max-old-space-size=10240` (ver §1.1) |

---

## 2. O que o `check-render-contracts` verifica

`scripts/check-render-contracts.mjs` — Node puro (`fs`/`path`/`url`), **sem dependências novas**.
Sete verificações, nesta ordem:

| # | Check | Pega | Erro (reprova) | Aviso |
|---:|---|---|---|---|
| 1 | `fonte-da-cena` | `toDataURL`/`toBlob`/`captureStream`/`getImageData`/`drawImage` no caminho de render | still nascendo de canvas | isento: overlay legado (§3) |
| 2 | `protocolo-sem-pixels` | `png/jpeg/image/frame/pixels/bitmap/screenshot` como campo de schema/fixture, `data:image/*` | qualquer payload de imagem no fio | — |
| 3 | `ordem-de-passes` | `render-frame-graph.json` × lista canônica (SPEC-POST §9.2) | ordem, duplicata, `stages` ≠ `passes[]` | grafo sem `stages.scene/post` |
| 4 | `constantes-com-proveniencia` | número mágico sem `fonte:`/`spec:` em `crates/render/**/params.rs` | número sem proveniência | — |
| 5 | `features-e-flags` | `hello.render.features` × `REQUIRED_FEATURES`; tabela `FEATURES-PENDENTES-HESTIA.md` | flag faltando; feature `renderer-only` sem flag | formato de tabela não reconhecido |
| 6 | `fixtures-e-budgets` | JSON válido, campos mínimos, espelho `docs × tests`, **soma dos passes = `totalPreview`** | JSON inválido, campo ausente, drift, soma errada | seção faltando no espelho |
| 7 | `validacao-de-schemas` | `$ref` quebrado, instância × JSON Schema, forma canônica `SCHEMAS §2`, cópias `docs × tests` | fixture inválida, `outputs` no pedido, `output` no done, cópia divergente | schema sem `$schema` draft 2020-12 |

A forma canônica coberta pelo check 7 (`SCHEMAS.md §2`):

- **pedido** (`render.still.request`): `t`, `seq`, `jobId`, `sceneRevision`, `camera`, `settings`,
  **`output` singular** (+ pins opcionais `cameraRev`/`settingsRev`/`settingsHash`); `outputs` é proibido;
  no still, `output.formats` é obrigatório (jpeg é v2).
- **resposta** (`render.job.done`): **`outputs[]`** com ≥ 1 item e `kind/format/width/height/bytes/hash`;
  `output` singular é proibido.
- fixtures validadas contra o schema do par: `settings.default.json`, `still.request.json`,
  `still.done.json`, `case.example.json` (docs) e `still-request.json` (tests), além dos dois
  `budgets.json` contra `budgets.schema.json`.

---

## 3. Erro × aviso × pendente — e a política do `--strict`

| Severidade | Significado na F0 | Reprova? |
|---|---|---|
| **erro** | violação de contrato **hoje**: forma errada, ordem errada, JSON inválido, drift, `$ref` quebrado, número sem proveniência | **sim**, sempre (`exit 1`) |
| **aviso (não isento)** | problema real, mas ainda sem contrato fechado (ex.: schema fora do draft 2020-12) | não no relatório; **sim em `--strict`** |
| **aviso (isento)** | **débito declarado**: já revisado, com dono/fase, registrado no script (`SCENE_SOURCE_ALLOW`) e nesta seção | não; continua visível no relatório |
| **pendente** | artefato planejado que ainda não existe (`crates/render/**`, `apps/web/src/render/**`, `params.rs` da F1/F2) | **nunca** na F0; vira erro/ok quando o artefato existir |
| **ok** | verificação executada e passou | — |

**Política explícita do `--strict` (a escolhida para o gate F0):** *0 avisos novos **ou** isenção
documentada*. Esta F0.23 adotou a **isenção documentada**, porque remover o aviso exigiria alterar
código de produção (fora do escopo):

- **Isento hoje (1):** `apps/web/src/ui/render/LiveRenderOverlay.tsx:293` — `toBlob` no overlay legado
  de prévia. Não é fonte de still; a F1 substitui o overlay pela view `render` e **o isento sai sozinho**
  (o check passa a reprovar se sobrar `toBlob` fora da allowlist).
- Qualquer aviso **novo** reprova o `--strict`. Verificado: um schema com `$schema` draft-07 gera
  `exit 0` no relatório e `exit 1` em `--strict`.
- **Regra de ouro:** isento no check ⇔ débito com dono/fase no `DESVIOS.md` (ou item do
  `CHECKLIST-IMPLEMENTACAO.md`). Débito sem entrada lá não pode virar isento.

Saída esperada hoje (relatório e `--strict` são iguais; só muda quem reprova):

```
Resumo: 0 erro(s), 1 (isento 1) aviso(s), 6 pendente(s), 7 ok.
RESULTADO: APROVADO
```

---

## 4. Como rodar

**Local (sequência do gate, do mais barato ao mais caro):**

```bash
node scripts/check-render-contracts.mjs            # relatório rápido (segundos)
npm run check:render-contracts                     # gate: --strict, exit 0/1
cargo fmt --check --manifest-path crates/hestia-renderer/Cargo.toml
cargo clippy --manifest-path crates/hestia-renderer/Cargo.toml -- -D warnings
cargo test --manifest-path crates/hestia-renderer/Cargo.toml
npm run typecheck
npm run lint
npx vitest run
npm run build
```

Modos do check: sem flag = relatório (avisos não reprovam) · `--strict` = gate ·
`--json` = relatório + JSON com `counts` e todos os `results` (para colar no relatório da task) ·
`--help`.

**CI:** os mesmos comandos, na mesma ordem, com `set -e` (ou `fail-fast` do runner). O passo 8 é o
único que já existe como entrada npm — é ele que deve estar no workflow assim que o gate F0 for
assinado (snippet em §1). O `npm run check` atual do `ci.yml` (lint + typecheck + test) **não** cobre
os passes 1–3 nem o 8.

**Evidência:** em todo relatório de task, colar o bloco `Resumo: … / RESULTADO: …` do `--strict`
(ou a saída de `--json`) junto com a data e o `git rev-parse --short HEAD`.

---

## 5. Relação com `CHECKLIST-IMPLEMENTACAO.md` e `DESVIOS.md`

**`CHECKLIST-IMPLEMENTACAO.md` (índice operacional do gate):**

- **Item 15** (“Script de CI de contratos — roda schemas + fixtures”): fecha com este documento +
  `npm run check:render-contracts` + o check 7 (`validacao-de-schemas`), que valida
  `docs/render/fixtures/*` contra `docs/render/schemas/*.schema.json` e compara as cópias
  `docs/` × `tests/`.
- **Item 13** (`budgets.json` como fonte única): **fecha em parte** com o check aritmético do check 6 —
  a soma de `passesMs1080p` tem de bater com `totalPreview`. Foi essa regra que pegou
  `uiCompositionSubmit: 1,0` × `totalPreview: 16,7` (soma 17,0) e obrigou a reconciliar para
  **0,7** em `schemas/budgets.json` e no espelho de `tests/`, com a nota do `BENCHMARK §5.4` ajustada.
  A conferência *linha a linha* de `BENCHMARK §5.1`/`§5.4` contra as seções do JSON continua **manual**
  (§4 item 4 abaixo).
- **§4** (“F0.23 — check de CI, escopo”) é o contrato do script. Onde estamos:
  - item 1 (fixtures × schemas) → **implementado** (check 7);
  - item 2 (`budgets.json` × `budgets.schema.json`) → **implementado** (check 6/7);
  - item 4 (`SCHEMAS §3` × `budgets.atmosphereMs1080p` × `BENCHMARK §5.1`) → **não implementado**:
    exigiria parsear tabela markdown normativa dentro do script, o que quebra a cada revisão do doc;
    o que foi implementado em compensação é a **aritmética de `passesMs1080p`** (soma = `totalPreview`),
    que é a parte numérica do mesmo item;
  - item 3 (fixtures TS × Rust por decodificação) → **não implementado**: depende da F1 (ainda não existe
    `crates/render` nem código de contrato para decodificar);
  - item 5 (links relativos de `docs/render/*.md`) → **não implementado**: é verificação de documentação,
    não de contrato (o papel é de `REVISAO-*`/`AUDITORIA-*`).
- **Item 7/16** (ratificação do dono) e a F0.24 seguem fora do alcance deste portão técnico.

**`DESVIOS.md` (débitos com dono/fase):** cada desvio que muda forma tem eco direto num check —
`DV-30` (`output` × `outputs[]`) → check 7; `DV-11`/`DV-12` (GBuffer sRGB, 4 cascatas) e `DV-18`
(bloom → sharpen → tonemap) → notas/ordem do `render-frame-graph.json` no check 3; `DV-44`
(orçamento de atmosfera por preset) → seção `atmosphereMs1080p` no check 6. Um desvio novo que mude
forma de dados tem de entrar no `DESVIOS.md` **antes** de virar isento ou exceção no script
(`DESVIOS §5`).

---

## 6. Arquivos lidos pelo check

| Arquivo | Papel |
|---|---|
| `docs/render/render-frame-graph.json` | ordem canônica dos passes (fonte: SPEC-POST §9.2; reconciliação com BENCHMARK §5.4 no próprio JSON) |
| `docs/render/schemas/*.schema.json` | fonte de forma (F0.22); `$ref` e `required` conferidos |
| `docs/render/fixtures/*.json` | instâncias validadas contra os schemas |
| `tests/render/benchmark/{budgets,case.schema,request.schema}.json` | cópias de benchmark; espelho comparado com `docs/` |
| `tests/render/fixtures/*.json` | fixtures do harness; `still-request.json` validado contra `request.schema.json` |
| `docs/render/{SCHEMAS,PROTOCOLO,FEATURES-PENDENTES-HESTIA}.md` | listas/features que o check lê (não escreve) |
| `crates/hestia-renderer/src/**`, `apps/web/src/ui/render/**`, `packages/plugin-api/src/*.ts` | varredura de fonte da cena (read-only) |

**Fora do alcance do check:** paridade de imagem com o Enscape (`[P]`, Windows pós-F4), orçamentos de
GPU medidos (harness da F2) e a validação dos documentos normativos (é o papel de
`REVISAO-CONSISTENCIA`/`AUDITORIA-*`, não de um script de CI).
