# Parecer independente — F1.1 (workspace/fronteiras) e F1.16 (`Project.render`)

- **Repositório:** `/run/media/dennylson/HD_1TB/Projetos/GitHub/Hestia`, branch `feat/render-enscape-like`.
- **Data do parecer:** 2026-11-21, snapshot ~11:27 (-03). F1.2/F1.3 estavam sendo editados em paralelo durante a revisão
  (mtime de `render-protocol` e `render-core` entre 11:06 e 11:22); o parecer registra o estado observado e separa o
  que é estável do que era transitório.
- **Escopo:** F1.1 (`crates/render`, fronteiras, `params.rs`, dívida fmt/clippy) e F1.16 (`Project.render`, comandos,
  migração, projeção, IFC), contra `PLANO-F1` (cards F1.1/F1.16), `ARQUITETURA-RUST §2`, `SCHEMAS §1.2`, `SPEC-PROJETO-RENDER`,
  `DECISOES-F0 §7.1` e `CONTRATO-CENA`.
- **Limitação:** `git` não existe no `PATH` deste ambiente. Não foi possível diffar a branch nem provar
  “nenhum arquivo de spec tocado”; isso precisa ser conferido no commit (`git status --short docs/render crates/render`
  vazio de specs). A revisão foi feita por leitura direta, execução dos gates e fixtures.
- **Adendo:** a re-revisão de 2026-11-21 (11:45) está na **§7**; o veredito final lá atualiza a §5 para
  **aprovado com ressalvas**.

## 1. Evidência executada

| Verificação | Resultado no snapshot |
|---|---|
| `cargo fmt --all --check` (crates/render) | **verde** às 11:27 (estava vermelho às 11:19, com 86 diffs, durante edição de F1.2/F1.3) |
| `cargo clippy --workspace --all-targets -- -D warnings` | **verde** às 11:27 (às 11:19: `approx_constant`, `manual_range_contains`, `is_multiple_of`) |
| `cargo test --workspace` | **verde**: 102 testes, 0 falhas (11:26) |
| `cargo check --target wasm32-unknown-unknown -p render-service --no-default-features --features web` | **verde** (11:27) |
| `node scripts/check-render-boundaries.mjs` | **VERMELHO**: regra 2/8 (`blake3`) — exit 1 |
| `node scripts/check-render-contracts.mjs --strict` | **APROVADO**: 0 erro, 1 isento, 1 pendente (`apps/web/src/render`) |
| `cargo fmt`/`clippy` em `crates/hestia-renderer` | **verdes** (a dívida dos 6 `result_large_err` foi silenciada com `#[allow]` local) |
| `vitest` render (model/io) | 36/36 verdes |
| `vitest packages/model packages/io` | 2372 verdes, 16 skip |
| `tsc -p tsconfig.json --noEmit` | verde com `--max-old-space-size=4096` (com o heap padrão, OOM do Node — ambiental) |
| `eslint` dos arquivos de F1.16 | verde |

**Dentes do script de fronteiras (teste de mutação em cópia em `/tmp`, sem tocar no repo):** injetar `render-core →
render-post`, `use wgpu::Device` em `render-protocol` e remover `default-features=false` do `render-wasm` fez as regras
1, 2, 6 e 7 falharem. As regras não são decorativas.

**Hash de settings:** o vetor `blake3:59aec54408d46a33605854ebc63dbfc89cf35424b3064639540e4c351b9718f7` foi
reproduzido de forma independente a partir de `docs/render/fixtures/settings.default.json` com canonicalizador próprio
+ `blake3OfText`. O BLAKE3 em TS passa vetores oficiais inclusive multi-chunk (1025/2048/2049/8193 B).

## 2. F1.1 — achados

### BLOQUEANTE

**B1. `render-protocol` declara `blake3`, violando a regra 2 da `ARQUITETURA §2.4`.**
`crates/render/render-protocol/Cargo.toml:13` (`blake3 = "1.8.7"`) e uso em
`crates/render/render-protocol/src/blob.rs:395` (`blake3::hash`). A regra permite só `render-core` e crates de
serialização; `blake3` não é serialização (a dependência já existe em `render-core`, que é a dona do hash).
O gate de aceite “nenhuma dependência proibida” está vermelho. **Correção:** usar `render_core::blake3_hex`
(exportado em `render-core/src/lib.rs:28-29`) em `blob.rs` e remover a dependência do manifest; reexecutar o script.

### BAIXOS

**L1. Check 4 de contratos cobre só 4 dos 7 `params.rs`.**
`scripts/check-render-contracts.mjs:318-321` lista `core/raster/atmosphere/post`; `protocol`, `service` e `wasm`
ficam fora. Hoje os três têm `spec:` reais (conferi), mas o gate não pega regressão neles. **Correção:** varrer
`crates/render/*/src/params.rs` (glob) em vez de lista fixa.

**L2. `#[allow(clippy::approx_constant)]` com justificativa incorreta.**
`crates/render/render-core/src/params.rs:63`: o comentário diz que `FRAC_PI_3` “divergiria na 8ª casa”, mas em `f32`
`1.0471976` e `math.pi/3` têm os mesmos bits (`0x3f860a92`); `std::f32::consts::FRAC_PI_3` não muda hash nem fixture.
**Correção:** usar a constante (ou corrigir o comentário, se o literal for intencional por legibilidade do wire).

**L3. Pins de versão inconsistentes no protocolo.** `serde 1.0.229`, `serde_json 1.0.154`, `blake3 1.8.7` fixos, contra
faixas (`"1"`, `"1.8"`) nas outras crates. `blake3` sai com B1; padronizar o resto.

**L4. `render-wasm` declara `crate-type = ["cdylib", "rlib"]`** (`crates/render/render-wasm/Cargo.toml`), embora a
`ARQUITETURA §2.1` peça `cdylib`. Inofensivo, mas `rlib` não é necessário.

### O que está correto em F1.1

- Os 7 membros existem, sem `render-rt`; features `desktop`/`web` em `render-raster`, `native`/`web` em
  `render-service`, bin `hestia-renderer` com `required-features = ["native"]`, e `render-wasm` só com
  `render-service/web` (`default-features = false`). `render-post`/`render-atmosphere` sem feature de plataforma.
- Workspace tem um único `Cargo.lock` (`crates/render/Cargo.lock`); não há `Cargo.toml`/`Cargo.lock` na raiz.
- `params.rs` dos 7: todos os números não estruturais têm `fonte:`/`spec:`, e os valores conferem com as fontes —
  `SCHEMAS §3.2` (orçamento de atmosfera 3/5/6/6/7 ms; nuvem 24/48/96/160; luz 4/8/12/16; névoa 8/16/32/64),
  `CONTRATO-CENA §7.1` (200k/50k entidades, 50M/10M triângulos, etc.), `PROTOCOLO §1.3/§1.4/§1.7/§6`
  (1/64/16 MiB, 32 B de cabeçalho, janela 8, 120 s, 30 Hz/20 s⁻¹/80 ms/10 Hz), `ARQUITETURA §3/§4.5/§8.1`
  (heartbeat 5 s, 2,5×, token 256 bits/64 hex, 0600, 3 falhas/10 s, log 10 MB×5, ring 3 slots/stride 256,
  cancelamento 100/500 ms, canvas 1920×1080, escala 0,5–1,0, 256/384 MiB, VRAM 512/1024 MB), `SCHEMAS §2.3`
  (saída 8192/4096, amostras 0/32/64/128/256) e `SCHEMAS §4` (`seed = 42`).
- A dívida de 6 `result_large_err` foi resolvida com `#[allow]` escopado e comentado (`session.rs:15/83/220/242/345/353`,
  `main.rs:209`), **sem** boxear nem mudar assinatura pública; `hestia-renderer` fmt/clippy verdes.

## 3. F1.16 — achados

### BLOQUEANTE

**B2. A projeção aceita e emite valores que a `SCHEMAS §1.1` proíbe (enum de qualidade colapsado).**
`packages/model/src/renderSettings.ts:28` define um único `RenderQualityPreset` com `capture` e o reutiliza em
`quality.atmosphere` (l.128/139/575), `quality.shadows` (l.576) e `shadows.quality` (l.148/588). A tabela normativa
(`SCHEMAS.md:180-181/188`) e `docs/render/schemas/render-settings.schema.json` aceitam só
`draft|medium|high|ultra` nesses três campos; `capture` é exclusivo de `quality.capture`.
Consequência provada: `render: { version:1, quality:{ atmosphere:"capture", shadows:"capture" }, shadows:{ quality:"capture" } }`
abre **sem** `render-field-invalid` e `renderSettingsOf` emite `quality.atmosphere:"capture"`, `quality.shadows:"capture"`,
`shadows.quality:"capture"` — settings que o schema rejeita e que o Rust (`QualityLevel`, `settings.rs:493-501`) recusa
como `invalid_settings`. O `denoise:true` tem o mesmo problema (`renderSettings.ts:579/876`; `SCHEMAS.md:184` diz “v1
sempre false” e `settings.rs:577-579` recusa).
**Correção:** criar `RenderQualityLevel = 'draft'|'medium'|'high'|'ultra'` (usar em atmosphere/shadows/shadows.quality)
e manter `RenderQualityPreset` só para `quality.capture`; forçar `denoise=false` na leitura com aviso e recusar no
comando; teste de regressão que valide o settings projetado contra `render-settings.schema.json` e prove
`atmosphere:"capture"`/`denoise:true` fora do fio.

### ALTO

**A1. Bloco `render` sem `atmosphere` usa sentinela, não a semeadura do host.**
`renderSettings.ts:551-552` cai em `DEFAULT_RENDER_ATMOSPHERE` quando `raw.atmosphere` é ausente; esse default tem
`date:'2000-01-01'`, `timeZone:0`, `trueNorthOffset:0` (l.269). Provado: `render:{version:1,quality:{...}}` e
`render:{version:1,output:{...}}` produzem `date=2000-01-01`, `timeZone=0`, `trueNorthOffset=0` mesmo com host
`{date:'2026-03-21', timeZone:-3}` e `localizacao.norteVerdadeiro=π/2` (esperado `90`). Um `setRender` posterior
persiste a sentinela. `D-R-SEED`/`SPEC §3.2` mandam usar hoje/fuso do sistema/norte derivado.
**Correção:** semear a atmosfera com `seedRender(p, host).atmosphere` quando o subbloco `atmosphere` estiver ausente
(ou aplicar `host.date ?? todayIso()`/`host.timeZone ?? systemTimeZone()`/`trueNorthOffsetSeed(p)` quando o campo não
veio do cru); teste com bloco só de `output`/`quality`.

### MÉDIOS

**M1. `skybox.file` aceita caminho absoluto e extensão arbitrária.**
`renderSettings.ts:492-496` aceita qualquer string não vazia. `SCHEMAS §1.1` exige caminho relativo `.hdr`/`.exr`, e
`SPEC §2.3` item 3 diz que `output.dir` é a **única** dependência de máquina. Hoje `/home/u/x.hdr` ou `C:\x.hdr` passam
e viajam no IFC.
**Correção:** recusar/avisar caminho absoluto, unidade de disco, `..` e extensão fora de `.hdr/.exr`.

**M2. O subconjunto IFC remove só `output.dir`; `basename`/`basenamePattern` absolutos viajam.**
`packages/io/src/ifc/ifcHestia.ts:154-158` faz só `const { dir, ...output }`. `SPEC §6.2` item 2 manda não levar
`output.dir`/`basename` quando contiverem caminho absoluto. O import (`ifcImport/hestia.ts:219`) reaplica o mesmo
filtro, então um IFC externo com `basename:"/etc/..."` entra cru e é reexportado. O teste só prova `dir` ausente.
**Correção:** sanitizar `basename`/`basenamePattern` no `portableRenderOf` (separador, drive, `..`) e testar um IFC
com basename absoluto.

**M3. Saída acima do limite é resetada, e faltam os avisos `render-output-limit`/`render-output-unsupported`.**
`renderSettings.ts:624-631`: largura/altura >8192 ou >64 MP voltam a 1920×1080 com `render-field-invalid`. A
`SPEC §5.2` manda **manter** o valor, avisar `render-output-limit` e deixar o job recusar (T-R18: 8K no host web
preserva, avisa e o job recusa sem clamp). `renderIssues` (l.936-961) nunca emite `render-output-limit` nem
`render-output-unsupported`.
**Correção:** não resetar; acrescentar limites do host à API de issues (ou um `RenderHostLimits`) e emitir os códigos
da tabela §5.2; teste com `width:7680` em host web e `width:9000`.

**M4. T-V1-057 não prova a metade negativa nem a paridade TS↔Rust.**
`check-render-contracts` só valida instâncias que devem passar (8/8); não há “prova de dente” de que uma fixture
inválida é recusada. O vetor fixo de hash existe só no TS (`renderSettings.test.ts:248`); o próprio teste diz que a
paridade Rust fecha na F1.5, mas o card F1.16 lista T-V1-057. **Correção:** uma fixture inválida para o validador
estrito e um vetor canônico compartilhado (JSON + hash) consumido pelos dois lados.

### BAIXOS

**L5. `schemaVersion`/migração:** corretos (`migrate.ts:307-347`; `SCHEMA_VERSION = 30`, sem migração 30→31, sem
semear). `render.version` futura preservada crua e `renderSettingsOf` lança — OK.
**L6. Forma:** `ProjectRender` (`renderSettings.ts:192-200`) tem exatamente `version/atmosphere/quality/shadows/ground/
output/materialOverrides`; sem `still`, sem `presets`, sem `skybox` de topo, sem `quality.preview`; overrides com os
quatro campos do `CONTRATO §3.10`. Fixtures conferem.
**L7. `basenamePattern` e `skybox.hash` estão no código e nas fixtures, mas ainda não foram propagados ao
`SCHEMAS §1.1/§1.2`** (D-R-OUTPUT/D-R-HDRI-HASH). Não é defeito de código; é dívida documental do dono do SCHEMAS.
**L8. Cosméticos:** `renderSettings.test.ts:189` tem duas instruções na mesma linha; `renderSettings.ts:1` desliga
`max-lines`. Sem impacto funcional.

## 4. Atalhos procurados (resultado)

- **Clamp:** não há `Math.min/max` no caminho de leitura; os inválidos caem no default (correto), exceto o reset de
  largura/altura (M3), que é default e não clamp, mas contraria a tabela §5.2.
- **`as any`/`@ts-ignore`:** nenhum nos arquivos de F1.16; `as never` só em testes para forçar tipo inválido.
- **Teste que passa sem provar:** os testes de `params.rs` são comparações entre constantes (declarado), aceitáveis;
  o problema real é a ausência de teste do caminho “bloco sem atmosphere” (A1) e da enumeração estreita (B2).
- **Hash dependente de ordem:** `canonicalJson` ordena chaves; `renderSettingsHash` é estável (reproduzido). Para
  chaves não-ASCII o `.sort()` do JS é UTF-16, enquanto o `hash.rs` ordena bytes UTF-8; o settings só tem chaves ASCII,
  então não afeta o fio hoje (baixo, mas vale documentar no canonicalizador genérico).
- **IFC devolvendo caminho absoluto:** `output.dir` nunca volta (bom); `basename`/`basenamePattern` absolutos ainda
  passam (M2).
- **Campo hardcoded:** `date:'2000-01-01'` como default de atmosfera é o caso A1.

## 5. Veredito

**Reprovado no estado atual.**

- **F1.1: reprovado** — única pendência de gate é B1 (regra 2 do script de fronteiras); fmt/clippy/test/wasm estão
  verdes e a dívida legada está resolvida sem mudar assinatura.
- **F1.16: reprovado** — B2 viola a `SCHEMAS §1.1` e produz settings que o backend recusa; A1 produz dados errados
  silenciosos; M1–M4 são correções obrigatórias antes de considerar o card fechado (M1/M2 tocam portabilidade/segurança).

### Antes do próximo commit (ordem sugerida)

1. **B1:** remover `blake3` de `render-protocol` e usar `render_core::blake3_hex`; `node scripts/check-render-boundaries.mjs`
   tem de sair 0/8.
2. **B2:** separar `RenderQualityLevel` de `RenderQualityPreset`; `denoise` só `false`; teste do settings projetado
   contra `render-settings.schema.json`.
3. **A1:** semear `atmosphere` ausente com host (`date`, `timeZone`, `trueNorthOffset`); teste com bloco só de `output`.
4. **M2/M1:** sanitizar caminhos no `portableRenderOf` e no `skybox.file`; testes de IFC com basename absoluto.
5. **M3/M4:** manter largura/altura acima do limite + `render-output-limit`; prova de dente da fixture inválida e vetor
   de hash compartilhado TS↔Rust.
6. Reexecutar os gates e confirmar, no commit, `git status` sem specs alteradas (não verificável aqui por falta de `git`).

## 6. Observações de processo

- O estado Rust mudou durante a revisão: às 11:19 fmt/clippy estavam vermelhos (86 diffs e 3 erros de clippy); às 11:27
  estavam verdes. O parecer usa 11:27, mas o commit deve reexecutar tudo — a branch está com trabalho concorrente de
  F1.2/F1.3.
- O `check-render-contracts --strict` continua “APROVADO” porque o pendente de `apps/web/src/render` é esperado na F1;
  isso não cobre os defeitos de F1.16 acima (o script valida forma/fixtures, não o modelo TS).
- A fixture `tests/render/contract/invalid/project.render.out-of-range.json` é usada apenas para leitura tolerante; ela
  **não** substitui o teste negativo de fio exigido por T-V1-057.

## 7. Adendo — Re-revisão 2026-11-21 (11:45)

Re-revisão feita no código, não no relatório do subagente. Snapshot 11:40–11:45; F1.3/F1.4 ainda editavam
`render-core`/`render-service` em paralelo.

### 7.1 Evidência executada agora

| Verificação | Resultado |
|---|---|
| `node scripts/check-render-boundaries.mjs` | **8/8 regras ok**, exit 0 |
| `node scripts/check-render-contracts.mjs --strict` | **APROVADO**, 0 erro; `1/1 inválida(s) recusada(s) (prova de dente)` |
| `cargo test -p render-protocol` | **58 testes**, 0 falhas (10 lib + 9 blob_header + 18 decode + 13 hello_blocks + 8 limits) |
| `cargo clippy -p render-protocol --no-deps --all-targets -- -D warnings` | **verde** |
| `cargo check --target wasm32 ... -p render-service --no-default-features --features web` | **verde** |
| `vitest packages/model packages/io` | **2376 passed**, 16 skipped (213 arquivos) |
| `vitest` render (4 arquivos) | **40 passed** |
| `tsc -p tsconfig.json --noEmit` (4 GB heap) | **verde** |
| `eslint` dos arquivos de F1.16 | **verde** |
| `cargo fmt --all --check` / `cargo clippy --workspace` / `cargo test --workspace` | **vermelhos** só em F1.3/F1.4 em edição (ver §7.4) |

### 7.2 Correções verificadas

- **B1 — resolvido.** `crates/render/render-protocol/Cargo.toml` não tem mais `blake3`; `blob.rs:25` faz
  `pub use render_core::blake3_hex;` e não há `blake3::hash` próprio. Fronteiras 8/8 e 58 testes do protocolo verdes.
- **B2 — resolvido.** `RenderQualityLevel` (l.28-33) restringe `quality.atmosphere`, `quality.shadows`,
  `shadows.quality`; `capture` ficou só em `quality.capture`. `denoiseOf` (l.626-631) força `false` + aviso, e a projeção
  (l.926-933) grava `denoise:false`. Sonda: arquivo com `capture/denoise:true` gera 4 `render-field-invalid`, projeta
  `high/high/high`, `capture`, `denoise:false`; comando `setRender` recusa (`renderCommands.test.ts:66-69`); o settings
  projetado valida contra o schema real (`schemaErrors(settings) === []`).
- **A1 — resolvido.** `normalizeAtmosphere` usa `seedAtmosphere(p, host)` (l.361-369/605-607). Sonda com `render` só de
  `output` ou só de `quality`: `date=2026-03-21`, `timeZone=-3`, `trueNorthOffset=90` (host fixo + norte π/2).
- **M1 — resolvido, com ressalva.** `isRelativeSkyboxPath` (l.452-463) recusa absoluto, drive, `..` e extensão fora de
  `.hdr/.exr/.ktx2`; inválido vira `null` + `render-field-invalid` (sonda: `/etc/x.hdr`, `C:\x.hdr`, `../x.hdr`, `.png`).
  **Ressalva:** `.ktx2` não está na `SCHEMAS §1.1` (`.hdr`/`.exr`) e KTX2 é v2; o teste l.308/314 até canoniza `.ktx2`.
  Ou sai da allowlist, ou o dono do SCHEMAS ratifica o aditivo.
- **M2 — resolvido.** `portableRenderOf` (l.153-169) remove `dir` e também `basename`/`basenamePattern` quando não são
  nomes portáteis; teste novo exporta/importa com `/etc/passwd` e `C:\...` e prova que não voltam.
- **M3 — resolvido.** `pixelOf` (l.430-434) mantém >8192/>64 MP; `renderIssues` (l.1000-1031) emite
  `render-output-limit` e `render-output-unsupported` conforme `host.limits` (desktop/web). Sonda: 9000 px preservado +
  aviso; 7680×4320 com `RENDER_WEB_LIMITS` + EXR gera os dois avisos sem alterar o valor.
- **M4 — resolvido.** `tests/render/contract/invalid/render-settings.invalid-quality.json` entrou em
  `INVALID_INSTANCE_PAIRS` (`check-render-contracts.mjs:628-632`) e o gate reporta “1/1 inválida recusada”; o teste
  `renderSettings.test.ts:292` valida a mesma fixture contra o schema real e exige erro.

### 7.3 Ressalvas remanescentes (não bloqueiam o card)

- **R-A (baixa/média) — `.ktx2` no skybox:** `SKYBOX_EXT_RE` (`renderSettings.ts:452`) aceita `.ktx2`, contra
  `SCHEMAS.md:146` (`.hdr`/`.exr`) e a decisão de v1 sem KTX2. Remover a extensão ou ratificar no SCHEMAS.
- **R-B (baixa) — IFC e `skybox.file` absoluto:** `portableRenderOf` filtra `basename`/`basenamePattern`, mas não
  `atmosphere.sky.skybox.file`; um `RenderJSON` externo com `/etc/x.hdr` é reexportado (sonda confirmou). O modelo
  sanitiza na leitura, então o risco é só de portabilidade até F1.11. Filtrar no mesmo ponto.
- **R-C (baixa) — dívidas anteriores:** o check 4 continua cobrindo só 4 `params.rs` (L1), e o
  `#[allow(clippy::approx_constant)]` segue com justificativa incorreta (L2). Não foram pedidos nesta rodada.
- **R-D (processo) — gate Rust do workspace:** `cargo fmt` (12 diffs em `render-core/src/{scene,validate}.rs` e
  `render-service/src/*`, `tests/sidecar.rs`), `cargo clippy` (`manual_is_multiple_of` em
  `render-core/src/validate.rs:619`) e `cargo test` (`t_v1_001_material_textura_e_transform`, webp, em
  `render-core/tests/validate.rs:193`; e `ErrorMessage.code/message/fatal` em `render-service`) estão vermelhos por
  trabalho de F1.3/F1.4 em edição (mtime 11:41–11:43), fora de F1.1/F1.16. Nenhum diff está em `params.rs` ou no
  protocolo; o protocolo isolado está verde. Reexecutar o workspace quando F1.4 fechar.
- A limitação de `git` da §1 continua: não foi possível provar “specs não tocadas”; conferir no commit.

### 7.4 Veredito final

**Aprovado com ressalvas.**

- **B1, B2, A1, M1–M4: resolvidos e provados** por código, testes e sondas independentes.
- As ressalvas R-A/R-B são correções pequenas e não invalidam a forma nem o fio; R-C é dívida já registrada; R-D é
  trabalho concorrente de F1.3/F1.4 e precisa fechar antes do gate do workspace.
- F1.1 e F1.16 podem seguir; antes do próximo commit, o mínimo é tirar `.ktx2` da allowlist (ou ratificar no SCHEMAS)
  e filtrar `skybox.file` no `portableRenderOf`. Reexecutar fmt/clippy/test do workspace quando F1.4 fechar.
