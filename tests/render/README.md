# `tests/render/` — benchmark de referência (F1.18a)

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

# 3. Medição real (F1.18b): ainda pendente, sai com código 2
node tests/render/benchmark/harness.mjs --measure

# 4. Contratos do render (schemas/fixtures)
node scripts/check-render-contracts.mjs --strict
```

Códigos de saída do harness: `0` = validação ok (dry-run); `1` = cena/shots inválidos (cena
corrompida, hash errado, `meshCount`/`caseId`/resolução divergentes, câmera fora dos bounds etc.);
`2` = `--measure` ainda não implementado (F1.18b).

## Entradas versionadas

- `reference/scenes/*.json` — cenas procedurais (`scene.snapshot`), geradas por
  `reference/generate-scenes.mjs`; política de `sceneVersion` em `reference/scenes/README.md`.
- `reference/shots.json` — câmeras, resolução, preset e seed dos shots S1–S8; `caseId` =
  `<cena>@<sceneVersion>/<shot>`.
- `reference/CHANGELOG.md` — histórico de versões, hashes e re-capturas.
- `benchmark/budgets.json` — fonte única dos números de orçamento (§5.1/§5.4).

Saídas (`tests/render/out/`) são artefatos de run e **não** entram no git (§6). Nada de asset do
Enscape nesta pasta (§0, Anexo B).

## O que o dry-run confere (F1.18a)

Contagens declaradas (`triangleCount` por instância, `entityCount`, `meshCount`), IDs únicos,
hashes de malha HSM1/BLAKE3 e `sceneHash` HSC1/SHA-256 (recusa 64 zeros), câmera do snapshot
(pose e bounds), `caseId` amarrado à versão da cena, S8 em 4K, 5 warm-ups + 10 runs, presets no
enum e cena sem shot como erro.
