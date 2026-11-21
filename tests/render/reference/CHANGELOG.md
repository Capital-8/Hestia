# CHANGELOG — referências de benchmark (`tests/render/reference/`)

Histórico de versões das cenas, shots e re-capturas. Regras de congelamento e bump:
`docs/render/BENCHMARK.md §1.5` — mudança de geometria/material/topologia **exige** bump de
`sceneVersion` **e** re-captura de todas as referências dessa cena; mudança de câmera/hora **não**
bumpa a cena (novo shot ou case). Nada de asset do Enscape em nenhum artefato desta pasta
(`BENCHMARK §0`, Anexo B).

## 2026-11-21 — F1.18a (onda 1 + correções da revisão)

### `REF-praca-v1` — sceneVersion **1**

- **Motivo:** cena base do benchmark de todas as fases (`BENCHMARK §1.1`); criação inicial (F1.18a,
  gate F0 ratificado). Geometria procedural fixa: piso 60×60, cubo 10³, esfera r=2, parede 20×6,
  cilindro r=1 h=8 — **1.114 triângulos**, 5 entidades, 5 malhas, 5 materiais, sem texturas e sem
  nenhum asset do Enscape. Gerada por `generate-scenes.mjs` (execução determinística: duas corridas
  produzem bytes idênticos).
- **Interpretação registrada:** o “em `z = −15`” da parede (`BENCHMARK §1.1`) é lido como
  **x = −15 (oeste)**, porque `+Z` é o eixo para cima (`CONTRATO-CENA §2.2`); a parede fica a oeste,
  onde a sombra longa dos cases de 08:00 a alcança. Espessura da parede (0,3 m) e roughness do
  cilindro (gloss 0,2 = difuso áspero) não são fixados na §1.1 — escolhas desta task.
- **Cores:** albedos lineares convertidos para sRGB exato (`CONTRATO-CENA §2.4`): 0,25 → `#898989`;
  0,5 → `#BCBCBC`.
- **`sceneHash` (HSC1/SHA-256, `CONTRATO-CENA §5.3`):**
  `cc06596577b0ac524373b9184b4561d160aeacd7fd9eb8e34998467f86f574f3`. Calculado por
  `scene-manifest.mjs` a partir do manifesto canônico e **conferido contra o oráculo** `scene_hash()`
  do `render-core` (mesmo valor nas duas vias; ver `crates/render/render-core/tests/hash.rs`).
  Hashes de malha são BLAKE3 reais sobre HSM1 (§5.1).

### `REF-praca-heavy` — sceneVersion **1**

- **Motivo:** cena pesada de benchmark, acréscimo aprovado pelo dono na decisão
  **`D-STILL-QUALIDADE`** (2026-11-21), escopo F1.18a — geometria determinística e realista para
  medir o renderer. **23.804 triângulos** (faixa 20k–50k), 135 entidades, 18 malhas distintas
  (instância por `mesh.shared`), 6 materiais. Conteúdo: piso 60×60 segmentado 20×20; núcleo da
  praça (bloco 10³, cilindro); 4 paredes perimetrais; **grelha de 35 colunas** (base+fuste+capital)
  com **30 arcos** em meia-circunferência e **28 vergas**; 2 fachadas de vidro (`alphaMode: blend`,
  opacity 0,35, dupla face); 3 esferas metálicas (`metalness` 1,0); treliça suspensa; escada de 12
  degraus instanciados; 6 bancos; 4 grades metálicas. Sem textura/asset externo, sem luz artificial
  (`lights: []`, v1) e nada do Enscape.
- **`sceneHash` (HSC1/SHA-256):** `2e13c289b693d1d88271f984ddd47556b9f4370fc3606a2ce3b9e3305bbfaebc`
  (mesmo cálculo e mesma conferência contra `render-core` de `REF-praca-v1`).
- **Faixa “20k–50k triângulos”:** escolha desta task (23.804 instanciados), não uma exigência
  numérica de `D-STILL-QUALIDADE`/`BENCHMARK` — o que a decisão pede é uma “cena pesada”.
- Baseline de performance própria **depois** (F1.18b); `budgets.json` não foi alterado.

### `shots.json` — version **2**

- **Motivo:** S1–S5 de `BENCHMARK §1.2` (frontal, baixa, alto, sol-contra, interior) para
  `REF-praca-v1@1`; S6–S8 pela decisão `D-STILL-QUALIDADE` para `REF-praca-heavy@1`
  (S6 ampla 1080p, S7 próxima 1080p, **S8 herói 4K 3840×2160**). Todos com preset `capture`,
  seed `42` (`BENCHMARK §3.2`) e medição 5 warm-ups + 10 runs (`§5.3`).
- **v2 (revisão F1.18a):** S6 e S8 reposicionados para o olho ficar **dentro do piso 60×60**
  (y = −29,5 em vez de −53,37/−33,88), eliminando o primeiro plano de `planeFallback` no still
  herói; distâncias revistas (S6 30,4 m; S8 34,8 m) mantendo yaw/pitch e o alvo. Mudança só de
  câmera → **não** bumpa `sceneVersion` (política `BENCHMARK §1.5`).
- **S1:** a **distância de 25 m é a grandeza autoritativa**; o pitch derivado é **7,816°** (alvo
  `(0, 5, 5)`, olho 1,6 m), 0,184° abaixo do nominal 8° e dentro da tolerância de 0,5°. Honrar 8°
  exigiria 24,43 m, fora da tolerância de 0,1 m da distância.
- **Escolhas registradas:** S2 mira o chão em `(0, −2, 0)` (olho 0,8 m + pitch −3° é incompatível
  com o alvo padrão `(0, 5, 5)`); S4 usa yaw 292° como aproximação do azimuth solar do case base
  (21/mar 15:00, tz −3) — o `case.json` recalcula o valor exato (T-V1-016); S5 fica dentro do cubo
  olhando para a parede (faces internas são backfaces e ficam recortadas, `CONTRATO-CENA §2.3`).
- Câmeras validadas dentro de `reference.cameraBounds` de cada cena; desvio tolerado entre `spec`
  e a pose derivada: 0,5° (yaw/pitch) e 0,05 m (olho). `caseId` = `<cena>@<sceneVersion>/<shot>`
  conferido pelo harness; S8-4K e 5+10 são constantes de especificação pinadas no harness.

### `generate-scenes.mjs` + `scene-manifest.mjs` + harness (`tests/render/benchmark/harness.mjs`)

- Gerador determinístico das duas cenas (hash de malha BLAKE3/HSM1 real, via `packages/model`;
  `sceneHash` HSC1/SHA-256 via `scene-manifest.mjs`, conferido contra o `render-core`).
- Câmera do snapshot lida do primeiro shot (`camera` de `shots.json`: pos/target/up/fovYDeg/near/
  far; `fovY = fovYDeg·π/180`), sem hardcode no gerador.
- Harness F1.18a: lê `tests/render/benchmark/budgets.json` (fonte única dos números de orçamento),
  valida cenas/shots e emite relatório de exemplo em dry-run em `tests/render/out/benchmark/`.
  Confere `meshCount`, `caseId`×`sceneVersion`, `sceneHash` (recusando zeros), câmera do snapshot
  contra o primeiro shot e seus bounds; cena sem shot é erro; S8-4K e 5+10 pinados. Relatório
  reprodutível (`generatedAt` só com `SOURCE_DATE_EPOCH`). **Sem medição** — performance é F1.18b.
