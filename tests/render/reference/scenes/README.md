# `reference/scenes/` — política de `sceneVersion`

Cenas de referência do benchmark (`scene.snapshot`, `render-scene/1.2`), **geradas** por
`../generate-scenes.mjs` — não edite o JSON à mão. Regra dona: `docs/render/BENCHMARK.md §1.5`.

## Bump de versão

- **Bumpa `sceneVersion`** (e exige re-captura de todas as referências da cena): mudança de
  geometria, material, topologia, visibilidade ou terreno. `sceneHash` (HSC1/SHA-256) muda; o
  `caseId` (`<cena>@<sceneVersion>/<shot>`) muda junto.
- **Não bumpa**: mudança de câmera, hora do dia, resolução, preset ou seed — isso cria/edita um
  **shot** em `../shots.json` (e, na captura, um novo `case.json`).
- Toda mudança entra no `../CHANGELOG.md` com motivo, contagens e hashes antes/depois.

## Regenerar e conferir

```sh
node tests/render/reference/generate-scenes.mjs          # determinístico: 2 corridas = bytes iguais
node tests/render/benchmark/harness.mjs                  # valida cena, shots e sceneHash
```

Os hashes de malha são BLAKE3 sobre a codificação HSM1 (`CONTRATO-CENA §5.1`); o `sceneHash` é
SHA-256 do manifesto HSC1 (`§5.3`), calculado por `../scene-manifest.mjs` — porte conferido contra
`scene_hash()` do crate `render-core`, que é o oráculo. Nunca grave `sceneHash` zerado: o harness
recusa (não pina conteúdo).

`REF-praca-v1` (1.114 tri, 5 entidades) é a cena base de `BENCHMARK §1.1`; `REF-praca-heavy`
(23.804 tri, 135 entidades) é a cena pesada da decisão `D-STILL-QUALIDADE`. Nenhum asset do
Enscape é usado ou redistribuído aqui.
