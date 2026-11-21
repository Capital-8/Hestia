# Parecer independente — F1.18a (cena de referência, shots e esqueleto do harness)

- **Repositório:** `/run/media/dennylson/HD_1TB/Projetos/GitHub/Hestia`, branch declarada
  `feat/render-enscape-like`. **Não há `git` no `PATH`** deste ambiente: não foi possível provar a branch,
  diffar contra a base nem usar `git status` para garantir que nenhuma spec/fixture foi tocada.
- **Data do parecer:** 2026-11-21, entre 12:46 e 13:00.
- **Escopo:** card **F1.18** de `docs/render/PLANO-F1.md` (linhas 657–676), `docs/render/BENCHMARK.md`
  §0/§1/§3.2/§5.3/§5.5/§6, `docs/render/CONTRATO-CENA.md` §2.2–§2.4, §3.1–§3.6, §5.1/§5.3, §7.2,
  `docs/render/SCHEMAS.md` §3/§5/§9. Artefatos:
  `tests/render/reference/{scenes/REF-praca-v1.json,scenes/REF-praca-heavy.json,shots.json,CHANGELOG.md,generate-scenes.mjs}`,
  `tests/render/benchmark/harness.mjs` (+ `budgets.json` como fonte lida).
- **Limites:** não editei código, spec, schema nem fixture; **não fiz commit**; a única escrita no repositório é
  este arquivo. Não criei subagentes; só usei `opencode-go` (nenhum `deepseek-v4-pro`). Sondas descartáveis em
  `/tmp/opencode/f118a` (fora do repositório). **Reexecutar o gerador reescreveu as duas cenas com bytes
  idênticos** (mtime mudou às 12:50; SHA-256 antes = depois, ver §1.1) — é o teste pedido em §1.2, não edição.
- **Regra de julgamento:** o documento dono do assunto vence; onde card e `BENCHMARK`/`CONTRATO` divergem,
  o contrato vence. F1.18a é *fixture + esqueleto*; medição é F1.18b (não punida aqui, só cobrada na forma).
- **Verificação final:** 2026-11-21, 13:05–13:12 — correções de A1/M1–M3/L1–L7 conferidas **no código e por
  sonda**, com o veredito final no **§6**. O §5 é o veredito da revisão original (13:00).

## 1. Evidência

### 1.1 Arquivos (12:55)

| Arquivo | md5 | Linhas |
|---|---|---|
| `reference/scenes/REF-praca-v1.json` | `9fa600e174544485df6ab58ba04e05f1` | 321 |
| `reference/scenes/REF-praca-heavy.json` | `dd1836697d72384de5f689e49e774474` | 2600 |
| `reference/shots.json` | `b9a1fc9471eb62d79c8368c822fbf091` | 125 |
| `reference/CHANGELOG.md` | `6597bc2688c30b7bf43546b53feef070` | 61 |
| `reference/generate-scenes.mjs` | `c2ca4a339544c19f051c43aafa2ebf8b` | 520 |
| `benchmark/harness.mjs` | `0a93acdaa222bffb31e1cb6a560eb592` | 376 |
| `benchmark/budgets.json` | `ef6cffc4f259378e0c3d54cec83afbad` | 88 |

SHA-256 das cenas antes/depois de rodar o gerador: `e95d063b…ba6e3` (v1) e `cde10e45…5791b8` (heavy) —
**idênticos**.

### 1.2 Gates executados

| Comando | Resultado |
|---|---|
| `node scripts/check-render-contracts.mjs --strict` | **exit 0**, `RESULTADO: APROVADO` (0 erro, 1 aviso isento, 8 ok). *Não inspeciona `reference/scenes/` nem `shots.json`* (escopo F1.19) |
| `node tests/render/reference/generate-scenes.mjs` (2×) | 1114/5/5 e 23804/135/18 em ambas; `sed`+`sha256sum`: **bytes idênticos** entre as corridas e iguais ao que estava no repo |
| `node tests/render/benchmark/harness.mjs` (dry-run) | **exit 0**, 0 erros/0 avisos, 8 shots, 2 cenas; relatório em `out/benchmark/harness-dry-run.json` |
| `node tests/render/benchmark/harness.mjs --measure` | **exit 2** (pendente declarado, MEDIÇÃO = F1.18b) |
| Corrupção de cena (JSON inválido / `triangleCount` mentindo / vértice movido sem rehash / id duplicado / câmera fora dos bounds) | **exit 1** em todos, com mensagem certa |
| Sondas que **passaram** indevidamente | `meshCount` mentindo (6 vs 5) → exit 0; `caseId` `…@9/S1-frontal` com cena v1 → exit 0; `snapshot.camera` em x=500 → exit 0; S8 rebaixado a 1080p → exit 0 (ver M1–M3, L3) |

### 1.3 Oráculos independentes (fora do código do autor)

1. **HSM1 contra o vetor do contrato.** Extraí `hsm1Hash` do `generate-scenes.mjs` e calculei o triângulo da
   fixture de `crates/render/render-core/tests/hash.rs`: `blake3:5990ca18…698eafec` — **bate** com o oráculo Rust.
   (O encoder do harness é a mesma gramática e o harness recomputa os 23 hashes inline sem erro.)
2. **Validação Rust do `CONTRATO-CENA §7.2`.** Crate descartável em `/tmp/opencode/f118a/rustcheck` com
   `render-core` por *path*: `validate_snapshot(desktop, RejectTooLarge)` → **0 erro / 0 aviso** nas duas cenas;
   `verify_mesh_hash` (HSM1 Rust) → **5/5 e 18/18 hashes OK**.
3. **`sceneHash` real (HSC1/SHA-256) já computável:** v1 = `cc065965…f574f3`; heavy = `2e13c289…bfaebc`.
   Os arquivos declaram 64 zeros.
4. **Winding.** Para toda malha: `dot(normal geométrica, normal de vértice) ≥ 0` em **todos** os triângulos e
   volume assinado positivo nos sólidos fechados. Sem face invertida.

## 2. Cena e shots — item a item

| Item pedido | Resultado |
|---|---|
| Geometria determinística, sem asset do Enscape | **OK.** 100% procedural, `textures: []`, `blobs: []`, sem URI externa; 2 corridas iguais byte a byte; nenhum timestamp no documento |
| Compatível com o contrato | **OK.** `scene.snapshot`/`render-scene/1.2`, eixos Z-up destros, `units` m/rad; passa o validador Rust (§1.3-2). `reference` é extensão de benchmark no envelope (campo desconhecido é ignorado, `PROTOCOLO §9.1`), tolerada pelos dois lados |
| Contagens declaradas == recalculadas | **Parcial.** `triangleCount` e `entityCount` conferem (1114/5, 23804/135); **`meshCount` não é conferido** (M1) |
| IDs únicos | **OK.** 5/135 entidades, sem colisão; materiais e malhas únicos |
| Câmeras dentro dos bounds | **OK nos 8 shots** (`cameraInBounds: true`); a câmera do snapshot não é checada (L3) |
| S1–S8, preset `capture`, seed 42, S8 4K | **OK nos dados** (S8 3840×2160, todos `capture`/42); o harness não pina S8-4K (M3) |
| `sceneVersion` e arquivo corretos | **OK** (1/1; `file` casa, `reference.scene` casa; cross-check via shots) |

## 3. Achados

### A1 (alto) — `sceneHash` zerado com justificativa **obsoleta**; já é computável hoje

`REF-praca-v1.json:39-41`, `REF-praca-heavy.json:39-41`, `generate-scenes.mjs:6-8,295,338,376`,
`CHANGELOG.md:24-26`, `harness.mjs:357` dizem que o formato byte a byte de `canonicalMaterial` “não está
fechado” e que se deve “calcular com render-core (F1.3)”. **F1.3 está concluída**: `crates/render/render-core/`
implementa `mesh_hash`, `scene_hash` e `canonical_material`, com oráculo externo em
`render-core/tests/hash.rs` (manifesto `SCENE_MANIFEST_ORACLE`), e a gramática foi movida para `CONTRATO §5.3`
(ROADMAP, 12:4x). A sonda §1.3-3 devolve os dois hashes reais em segundos. Consequência: um hash de 64 zeros
**não pina conteúdo algum** (as duas cenas ficariam “iguais” para qualquer consumidor) e `SCHEMAS §5` exige
`sceneSha256` no `case.json`; `BENCHMARK §1.5` reprova comparação quando o hash não casa.

**Bloqueia F1.18b?** A *medição* (fps/ms/VRAM) não lê `sceneHash` — o harness dry-run e a futura medição rodam.
Mas **bloqueia o entregável da F1.18b** (baseline/case como referência válida) e qualquer `case.json`.
**Correção:** calcular os dois valores com `render-core` (ou porte TS do manifesto já fechado), gravá-los no
gerador e no CHANGELOG, e trocar o texto da pendência. Se ficar para a F1.18b, o harness deve **reprovar**
`sceneHash` zerado no modo `--measure`/`--emitir-case`.

### M1 (médio) — `reference.meshCount` declarado nunca é conferido (contagem pode mentir)

`harness.mjs:259` lê `meshCount` do cálculo interno e o publica no relatório, mas a comparação em
`harness.mjs:172-173` cobre só `triangleCount` e `entityCount`. Sonda: `meshCount: 6` em cena de 5 malhas →
**exit 0**. O critério “contagens declaradas == recalculadas” fica sem dente para uma das três contagens.
**Correção:** `if (ref.meshCount != null && ref.meshCount !== hashesInline.size) push(...)`; registrar também
que `triangleCount` é *por instância* (soma por entidade), não geometria única — o heavy declara 23804 instanciado
vs. 6632 de malhas inline.

### M2 (médio) — `caseId` não é validado contra `sceneVersion`/formato (teste que só compara string)

`harness.mjs:203-207` só verifica unicidade de `id`/`caseId`. Sonda: `REF-praca-v1@9/S1-frontal` com
`sceneVersion: 1` → **exit 0**. Como o `caseId` é a chave de seleção do benchmark (`BENCHMARK Anexo A`,
`--case <cena>@<versão>/<shot>`), um id apontando para versão inexistente sobrevive ao gate.
**Correção:** exigir `/^<scene>@<sceneVersion>\/<shot>$/`, `caseId` string não vazia, e que `shot` == `id`.

### M3 (médio) — S8-4K e “5 warm-ups + 10 runs” não estão pinados: o harness valida o arquivo contra ele mesmo

`harness.mjs:213-217` valida só `resolution ≥ 1` e o enum de preset; `harness.mjs:291-294` valida só
`warmup/runs ≥ 1`. Sonda: S8 rebaixado a 1920×1080 → **exit 0**; `warmup: 3, runs: 3` também passaria.
A exigência “S8 4K” (card/`D-STILL-QUALIDADE`) e `BENCHMARK §5.3` (5+10) viram constantes de especificação, que
o harness pode pinar como já faz com `TOL_*`/`MAX_SEED`. **Correção:** declarar no `shots.json` a regra por shot
(ex.: `requireResolution: "4k"`) e comparar; validar `warmup === 5 && runs === 10` (ou ler a expectativa de um
oráculo versionado) e `defaults.preset` no enum.

### L1 (baixo) — S1 é sobre-determinado e o desvio de pitch não está registrado

`shots.json:39-40`: alvo exato `(0,5,5)` + olho 1,6 m + distância 25 m dão pitch **7,816°**, não os 8° da
`BENCHMARK §1.2`; honrar 8° daria distância 24,43 m (fora da tolerância de 0,1 m). A escolha (distância manda)
é legítima e passa na tolerância de 0,5°, mas só S2/S4/S5 foram registrados no CHANGELOG. **Correção:** uma linha
no CHANGELOG dizendo qual grandeza é autoritativa em S1 (ou corrigir a `BENCHMARK`).

### L2 (baixo) — câmera do snapshot: “fonte única” parcial e sem conferência

`generate-scenes.mjs:305-308` lê `pos/target` do shot, mas **fixa** `fovY: 1.0471976`, `near: 0.1`, `far: 1000`
no código, apesar do comentário em `:9` dizer que a câmera vem do `shots.json`; o harness não compara a câmera do
snapshot com o shot (`harness.mjs:174-179`). Drift silencioso se o FOV/near/far de um shot mudar.
**Correção:** ler `fovYDeg/near/far` do shot e comparar com o snapshot no harness.

### L3 (baixo) — `snapshot.camera` não é checada contra `cameraBounds`

`harness.mjs:174-179` valida forma da câmera, não posição. Sonda: `position.x = 500` → **exit 0**. Hoje é seguro
por construção (deriva de S1/S6, que são validados), mas o invariante não tem teste.

### L4 (baixo) — cena sem bloco em `shots.json` passa

`harness.mjs:271` itera sobre `shotsDoc.scenes`; uma cena presente em `scenes/` e ausente de `shots.json` não
gera erro (nem é contada como sem cobertura). **Correção:** diferença de conjuntos `scenes/` × `shots.json` e
erro para cena sem shot.

### L5 (baixo) — relatório de dry-run não é reprodutível byte a byte

`harness.mjs:309` grava `generatedAt` com relógio de parede. Para `tests/render/out/` (não versionado,
`BENCHMARK §6`) é aceitável, mas impede comparar dois dry-runs por hash; se algum dia virar artefato de CI,
precisa de `SOURCE_DATE_EPOCH`/remoção. `gitRev` sai `null` neste host (sem git) — declarado.

### L6 (baixo) — composição do heavy e origem do “20k–50k”

- `shots.json:96,116`: S6 (y = −53,4) e S8 (y = −33,9) têm o **olho fora do piso 60×60** (y ∈ [−30, 30]); o
  primeiro plano é o `planeFallback` do terreno. Dentro de `cameraBounds`, mas é 23 m/4 m de chão vazio no still
  herói — risco de composição para o S8, não de contrato.
- Treliça (z = 8,0/8,4) cruza arcos (z 6,1–10,1) em pelo menos as fileiras y = 0/±12/±24 e as vigas Y em x = ±18.
  Interpenetração visível em vista próxima (S7), sem efeito na medição.
- A faixa “20k–50k triângulos” (`CHANGELOG.md:32`) não tem fonte em `DECISOES`/`BENCHMARK`; `D-STILL-QUALIDADE`
  autoriza “cena pesada”, não a faixa. Registrar como escolha da F1.18a.

### L7 (baixo) — READMEs de `BENCHMARK §6` ausentes

`tests/render/README.md` (como rodar) e `reference/scenes/README.md` (política de bump) não existem; o CHANGELOG
absorve a política. Pode ficar para F1.19, mas `§6` os lista como commitados.

## 4. Pontos que **não** são problema (verificados para não gerar falso positivo)

- Hashes de malha são reais, não “pinados sem oráculo”: encoder do gerador bate com o vetor Rust (§1.3-1) e o
  harness recomputa os 23 sem erro. `blake3.ts` tem vetor cruzado com Rust (`59aec544…`).
- Números de `budgets.json` não estão hardcoded no harness: ele lê `preview["1080p"]` e `passesMs1080p`, e o
  relatório mostra `fpsGate=30`/`frameMsP95Worst=33.3` vindos do arquivo; a soma dos passes fecha 16,7.
- Câmera interna ao cubo (S5) é intencional e documentada; backfaces recortadas (`CONTRATO §2.3`).
- Parede “em z = −15” é contradição da `BENCHMARK §1.1` (Z é para cima); a leitura x = −15 está registrada e
  não oculta S1. A correção definitiva é do dono da `BENCHMARK`.
- Contagens do CHANGELOG (35 colunas, 30 arcos, 28 vergas, 12 degraus, 6 bancos, 4 grades, 6 materiais, 18
  malhas) conferem uma a uma; 23804 triângulos e 135 entidades conferem.
- JSON inline 371 KB << 64 MiB; malhas inline ≤ 441 vértices (limite sugerido 4096).
- Sem luz artificial (`lights: []`), sem textura, sem asset do Enscape em nenhum artefato.

## 5. Veredito da revisão original (13:00) — superado pelo §6

| Bloqueante | Alto | Médio | Baixo |
|---:|---:|---:|---:|
| **0** | **1** (A1) | **3** (M1–M3) | **7** (L1–L7) |

**APROVADO COM RESSALVAS.**

Os artefatos centrais da F1.18a estão corretos: cena determinística (2 corridas → bytes idênticos), sem nada do
Enscape, contrato-validada pelo próprio `render-core` (0 erro/0 aviso), hashes HSM1 reais e batendo com o oráculo
Rust, IDs únicos, 8 câmeras dentro dos bounds, S1–S8 com `capture`/seed 42 e S8 em 4K, harness que lê
`budgets.json`, roda sem GPU em dry-run, sai 2 em `--measure` e 1 em cena corrompida, com relatório que carrega
os campos de ambiente de `§5.5` (nulos e marcados como exemplo, como deve ser no esqueleto).

**Condições para o “aprovado” pleno / antes da F1.18b:**
1. **A1**: gravar `sceneHash` real (valores em §1.3-3) no gerador/CHANGELOG e substituir a justificativa
   obsoleta; se adiar, o harness deve reprovar hash zerado quando emitir baseline/case.
2. **M1/M2/M3**: conferir `meshCount`; amarrar `caseId` a `sceneVersion`/`shot`; pinar S8-4K e 5+10 (e o enum de
   `defaults.preset`) como constantes de especificação.
3. **L2/L3/L4**: câmera do snapshot vinda do shot e comparada; bounds da câmera do snapshot; cena sem shot = erro.

**Observações de processo:** `docs/render/ROADMAP-V1.md:185` já registra “F1.18a concluída” antes deste parecer —
com as ressalvas acima, a linha deveria dizer “concluída, aguardando revisão”. `check-render-contracts --strict`
não cobre `reference/scenes/`/`shots.json`; a inclusão é F1.19 e não foi cobrada aqui.

## 6. Verificação final — 2026-11-21 (13:05–13:12)

Reconferência das correções pedidas no §5, **no código e por sonda** (não no relatório do autor). Nada foi
editado no repositório além deste arquivo; sondas em `/tmp/opencode/f118a` (cópia isolada da árvore).

### 6.1 Arquivos no snapshot final

| Arquivo | md5 | mtime |
|---|---|---|
| `reference/scenes/REF-praca-v1.json` | `791dc4b08a0dbd2b85a3e40ceab525fa` | 13:06 |
| `reference/scenes/REF-praca-heavy.json` | `0d77c81daee7d5a0eea12841206105d0` | 13:06 |
| `reference/shots.json` (v2) | `9d35d84e463165d728a4b7c57cc8b169` | 13:04 |
| `reference/generate-scenes.mjs` | `1fe1eec787a2a3cc554dee85483cc54a` | 13:01 |
| `reference/scene-manifest.mjs` (novo) | `55ee9020bf634e59cd6b3a7c636a9c58` | 13:04 |
| `benchmark/harness.mjs` | `ddc63853ea4bcfb83db6a7ffcd9a2e1e` | 13:04 |
| `reference/CHANGELOG.md` | `76d6582ba5efeb838aa92e607823e8b8` | 13:04 |
| `tests/render/README.md` + `reference/scenes/README.md` | `05f2c8be…` / `2827044b…` | 13:04 |

### 6.2 Gates (todos reexecutados)

| Verificação | Resultado |
|---|---|
| Gerador 2× → `sha256sum` das cenas | **bytes idênticos** entre as corridas **e iguais ao estado do repo** (`9ca06cce…` v1, `493f5dca…` heavy) |
| Harness dry-run 2× (`--out` distintos) | **exit 0** nas duas; `diff` dos `harness-dry-run.json` → **idênticos** (`generatedAt: null`) |
| `SOURCE_DATE_EPOCH=1700000000` 2× | relatórios **idênticos**; `generatedAt` = `2023-11-14T22:13:20.000Z` |
| `harness.mjs --measure` | **exit 2** |
| `check-render-contracts.mjs --strict` | **exit 0**, `RESULTADO: APROVADO` |
| `sceneHash` conferido pelo Rust (crate descartável, `render-core`) | v1 `cc065965…f574f3`; heavy `2e13c289…bfaebc` — **iguais aos gravados e estáveis 2×** |
| Porte JS × oráculo Rust da fixture | manifesto da fixture **byte-idêntico** ao `SCENE_MANIFEST_ORACLE`; SHA-256 `b9d827d5…f9f83d4` = `SCENE_HASH_ORACLE` |

### 6.3 Item a item

1. **A1 — fechado.** `scene-manifest.mjs:1-97` implementa o HSC1 (escape, `f32::to_bits()` em 8 hex, ordem
   por bytes UTF-8, `canonicalMaterial`/`canonicalTerrain`); `generate-scenes.mjs:15,286,305` **calcula**
   `sceneHashField(snapshot)` — nenhum literal `cc0659…`/`2e13c2…` em `.mjs`; `harness.mjs:187-195` recomputa e
   **reprova 64 zeros** (`:193`) e divergência (`:195`). Valores idênticos ao `scene_hash()` do Rust e às
   fixtures de `render-core/tests/hash.rs`. Sondas 17 (zero) e 18 (1 hex trocado) → exit 1.
2. **M1 — fechado.** `harness.mjs:184-185` exige `reference.meshCount` e compara com as malhas inline
   recalculadas. Sonda 04 (`6` vs `5`) → exit 1; sonda 27 (ausente) → exit 1.
3. **M2 — fechado.** `harness.mjs:254-258` exige `caseId === <cena>@<sceneVersion>/<shot>`. Sonda 09 (`@9`) →
   exit 1; sonda 14 (bloco com `sceneVersion` 2) → exit 1; sonda 20 (`file` inexistente) → exit 1.
4. **M3 — fechado.** `harness.mjs:36-39` pina `MEDICAO_PIN {5,10}` e `S8-hero` 3840×2160; `:355` valida
   `defaults.preset` no enum. Sondas 12 (S8→1080p), 13 (3+3), 19 (`cinema`) → exit 1.
5. **Baixos — fechados, com uma exceção.**
   - Pitch de S1: registrado em `shots.json:40` e `CHANGELOG.md:57-59` (distância autoritativa; 7,816° → dentro
     de 0,5°).
   - FOV/near/far: `generate-scenes.mjs:277-299` lê do shot (`fovY = fovYDeg·π/180`, sem hardcode);
     `harness.mjs:232-246` compara pose, `fovY`, `near`/`far` do snapshot com o 1º shot (sondas 21, 28b, 29,
     31 → exit 1; **`up` não é comparado**, ver R1).
   - Câmera do snapshot × bounds: `harness.mjs:202-204` (sonda 11 com x=500 → exit 1).
   - Cena sem shot: `harness.mjs:325-329` (sonda 10 → exit 1); isso também fecha o antigo L4 (toda cena precisa
     de bloco, e o bloco é conferido contra `reference.scene`).
   - `generatedAt`: `harness.mjs:372-380` só com `SOURCE_DATE_EPOCH` (§6.2).
   - S6/S8 dentro do piso: y = −29,5 ∈ [−30, 30]; derivados batem (S6 yaw 0/pitch −14/30,403 m; S8 yaw 30/
     pitch −12/34,825 m) e CHANGELOG §“v2” registra a mudança só de câmera (sem bump).
   - READMEs: `tests/render/README.md` e `reference/scenes/README.md` existem e descrevem saídas 0/1/2 e bump.
   - “20k–50k”: registrado como escolha da task em `CHANGELOG.md:43-45`.

**Sondas de corrupção:** 32 execuções (31 classes) — JSON inválido; `triangleCount`/`entityCount`/`meshCount` mentindo (e
ausente); vértice movido sem rehash; hash de malha adulterado; id duplicado; câmera de shot fora dos bounds;
`caseId @9`; `sceneVersion` divergente; `file` inexistente; cena sem bloco; `snapshot.camera` fora dos bounds,
pos==target e `fovY`/`near`/`far` divergentes do shot; S8→1080p; 3+3; `defaults.preset`/preset de shot fora do
enum; seed não inteira; grupo com material inexistente; grupos não contíguos; índice fora de `[0,vc)`; normals
com tamanho errado; `sceneHash` zerado/errado; S6 removido; cena sem `materials` → **todas exit 1**.

### 6.4 Ressalvas residuais (novas, todas baixas)

- **R1 (baixo) — `up` da câmera não é conferido.** `generate-scenes.mjs:295` lê `defaults.up`, mas
  `harness.mjs:232-246` compara só pos/target/`fovY`/`near`/`far`. Sonda: `defaults.up = [0,1,0]` + cena
  regerada → **exit 0** (o `axes.up: "z"` do snapshot fica contraditório com a câmera). Correção: comparar
  `snapshot.camera.up` com `defaults.up` (e exigir `up` não paralelo à visada).
- **R2 (baixo) — o pin do S8 é por nome; apagar o S8 não falha.** `REQUISITOS_SHOT` (`harness.mjs:37-39`) só
  dispara se `S8-hero` existir; sonda removendo S8 → **exit 0** (a cena perde o 4K sem erro). O conjunto S1–S8
  não é exigido em lugar nenhum. Correção: exigir o conjunto de shots por cena (ou marcar `required: true`).
- **R3 (baixo) — o porte HSC1 não tem teste-oráculo no repo.** `scene-manifest.mjs` é importado **pelo gerador
  e pelo harness** (`:15` e `harness.mjs:19`): um erro no porte muda os dois lados de forma consistente e o
  dry-run continua verde. Os valores atuais foram provados **externamente** (fixture `b9d827…` e as duas cenas
  contra o `render-core`, §6.2), mas falta o teste commitado (ex.: `sceneHashHex(fixture) === b9d827…`).
- **R4 (baixo) — o relatório não publica `sceneHash` por cena.** `harness.mjs:314` registra
  `scene`/`sceneVersion`/contagens, não o hash; a baseline da F1.18b vai precisar dele para provar identidade
  de conteúdo.
- **R5 (baixo) — cena sem `materials`/`entities` aborta com `TypeError`** (`harness.mjs:132`): exit 1 correto,
  mas o diagnóstico é stack trace em vez de erro de validação. Vale um guard antes de montar os `Set`.

Nenhuma delas reabre A1/M1–M3 nem bloqueia a F1.18b; são acabamento de teste e de relatório.

### 6.5 Veredito final — F1.18a

| Bloqueante | Alto | Médio | Baixo |
|---:|---:|---:|---:|
| **0** | **0** | **0** | **5** (R1–R5) |

**APROVADO COM RESSALVAS (só baixas).**

As correções pedidas estão no código, não no relatório: `sceneHash` real HSC1/SHA-256 calculado por
`scene-manifest.mjs` e **idêntico ao oráculo Rust** (`cc0659…f574f3` / `2e13c2…bfaebc`), estável em duas
corridas; `meshCount`, `caseId`×`sceneVersion`, S8-4K, 5+10, `defaults.preset`, pose/FOV/near/far do snapshot,
bounds, cena sem shot e `generatedAt` reprodutível **todos reprovam por sonda**; gerador e harness continuam
determinísticos (bytes e relatório idênticos 2×); `--measure` = 2, `--strict` = 0. Restam cinco baixos de
cobertura (R1 up, R2 conjunto de shots, R3 teste-oráculo do porte, R4 `sceneHash` no relatório, R5 guard de
estrutura), que podem fechar na F1.18b/F1.19 sem reabrir o aceite desta task.

**Condições (não bloqueantes):** (1) conferir `up` e exigir o conjunto S1–S8 no harness; (2) commitar o teste
do oráculo HSC1 (`b9d827…`) para o porte JS; (3) incluir `sceneHash` em `scenes[]` do relatório antes de gravar
baselines.
