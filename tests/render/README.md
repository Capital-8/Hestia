# `tests/render/` — benchmark de referência (F1.18)

Como rodar e o que é versionado. Dono do assunto: `docs/render/BENCHMARK.md` (§1 cenas/shots,
§5 medição, §6 estrutura de pastas); contrato da cena em `docs/render/CONTRATO-CENA.md`.

## Rodar

```sh
# 1. (Re)gerar as cenas determinísticas (bytes idênticos a cada corrida)
node tests/render/reference/generate-scenes.mjs

# 2. Validar cenas + shots + orçamento (dry-run, sem GPU) — sai 0/1
node tests/render/benchmark/harness.mjs
node tests/render/benchmark/harness.mjs --scene REF-praca-v1
node tests/render/benchmark/harness.mjs --out tests/render/out/benchmark

# 3. Medição real (F1.18b): sidecar headless, 5 warm-ups + 10 runs por cena/shot
#    O binário sai fora do repo (regra 5): scripts/dev/build-render-sidecar.sh usa
#    ${XDG_CACHE_HOME:-~/.cache}/hestia-render-target. O harness procura lá primeiro;
#    HESTIA_RENDER_TARGET_DIR (ou --bin) fixa outro alvo.
bash scripts/dev/build-render-sidecar.sh
node tests/render/benchmark/harness.mjs --measure
node tests/render/benchmark/harness.mjs --measure --scene REF-praca-v1 --shot S1-frontal
node tests/render/benchmark/harness.mjs --measure --baseline   # + baselines/<gpu>.json

# 4. Testes do harness (exit codes, relatório) — sem GPU
node --test tests/render/benchmark/harness.test.mjs

# 5. Contratos do render (schemas/fixtures)
node scripts/check-render-contracts.mjs --strict
```

Códigos de saída do harness: `0` = validação ok (dry-run) ou medição dentro do orçamento;
`1` = cena/shots inválidos, sidecar ausente/falhou, `bench.result` inválido ou orçamento de
preview 1080p estourado (p95 ≤ 33,3 ms e ≥ 30 fps, lidos de `budgets.json`); `2` = uso
incorreto de `--shot`.

## Entradas versionadas

- `reference/scenes/*.json` — cenas procedurais (`scene.snapshot`), geradas por
  `reference/generate-scenes.mjs`; política de `sceneVersion` em `reference/scenes/README.md`.
- `reference/shots.json` — câmeras, resolução, preset e seed dos shots S1–S8; `caseId` =
  `<cena>@<sceneVersion>/<shot>`.
- `reference/CHANGELOG.md` — histórico de versões, hashes e re-capturas.
- `benchmark/budgets.json` — fonte única dos números de orçamento (§5.1/§5.4).
- `benchmark/baselines/<gpu>.json` — baseline 1080p por GPU (gravada por `--measure --baseline`).

Saídas (`tests/render/out/`) são artefatos de run e **não** entram no git (§6): medição grava
`run-<gpu>-<cena>-<shot>.json` (bruto + ambiente) e `report.md` (mediana/p95/fps × `budgets.json`). Nada de asset do
Enscape nesta pasta (§0, Anexo B).

## O que o dry-run confere (F1.18a)

Contagens declaradas (`triangleCount` por instância, `entityCount`, `meshCount`), IDs únicos,
hashes de malha HSM1/BLAKE3 e `sceneHash` HSC1/SHA-256 (recusa 64 zeros), câmera do snapshot
(pose e bounds), `caseId` amarrado à versão da cena, S8 em 4K, 5 warm-ups + 10 runs, presets no
enum e cena sem shot como erro.
