# CHANGELOG — referências de benchmark (`tests/render/reference/`)

Histórico de versões das cenas, shots e re-capturas. Regras de congelamento e bump:
`docs/render/BENCHMARK.md §1.5` — mudança de geometria/material/topologia **exige** bump de
`sceneVersion` **e** re-captura de todas as referências dessa cena; mudança de câmera/hora **não**
bumpa a cena (novo shot ou case). Nada de asset do Enscape em nenhum artefato desta pasta
(`BENCHMARK §0`, Anexo B).

## 2026-11-21 — F1.18a (onda 1)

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
- **Pendência:** `sceneHash` gravado com zeros — o formato byte a byte de `canonicalMaterial`
  (`CONTRATO-CENA §5.3`) ainda não está fechado; calcular com `render-core` (F1.3) e atualizar aqui
  **antes** da F1.18b. Hashes de malha já são BLAKE3 reais sobre a codificação HSM1 (§5.1).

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
- **Pendência:** `sceneHash` com zeros, pelo mesmo motivo de `REF-praca-v1`.
- Baseline de performance própria **depois** (F1.18b); `budgets.json` não foi alterado.

### `shots.json` — version **1**

- **Motivo:** S1–S5 de `BENCHMARK §1.2` (frontal, baixa, alto, sol-contra, interior) para
  `REF-praca-v1@1`; S6–S8 pela decisão `D-STILL-QUALIDADE` para `REF-praca-heavy@1`
  (S6 ampla 1080p, S7 próxima 1080p, **S8 herói 4K 3840×2160**). Todos com preset `capture`,
  seed `42` (`BENCHMARK §3.2`) e medição 5 warm-ups + 10 runs (`§5.3`).
- **Escolhas registradas:** S2 mira o chão em `(0, −2, 0)` (olho 0,8 m + pitch −3° é incompatível
  com o alvo padrão `(0, 5, 5)`); S4 usa yaw 292° como aproximação do azimuth solar do case base
  (21/mar 15:00, tz −3) — o `case.json` recalcula o valor exato (T-V1-016); S5 fica dentro do cubo
  olhando para a parede (faces internas são backfaces e ficam recortadas, `CONTRATO-CENA §2.3`).
- Câmeras validadas dentro de `reference.cameraBounds` de cada cena; desvio tolerado entre `spec`
  e a pose derivada: 0,5° (yaw/pitch) e 0,05 m (olho).

### `generate-scenes.mjs` + harness (`tests/render/benchmark/harness.mjs`)

- Gerador determinístico das duas cenas (hash de malha BLAKE3/HSM1 real, via `packages/model`).
- Esqueleto do harness F1.18a: lê `tests/render/benchmark/budgets.json` (nunca hardcode), valida
  cenas/shots e emite relatório de exemplo em dry-run em `tests/render/out/benchmark/`. **Sem
  medição** — performance é F1.18b.
