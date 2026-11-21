# Parecer independente — F1.5 (protocolo TS, fixtures e paridade TS×Rust)

- **Repositório:** `/run/media/dennylson/HD_1TB/Projetos/GitHub/Hestia`.
- **Branch declarada:** `feat/render-enscape-like` (lida de `.git/HEAD`; **não há `git` no `PATH`** deste ambiente,
  então não foi possível diffar contra a base nem provar “specs intocadas” por `git status`).
- **Data do parecer:** 2026-11-21, primeiro snapshot às **12:37** e **re-revisão às 13:02** (o workspace mudou
  durante a revisão; ver §1.1, §5, §6 e §7). O veredito final é o da §7.
- **Escopo:** card **F1.5** de `docs/render/PLANO-F1.md`; `PROTOCOLO §1–§3`, `SCHEMAS §1–§2`; comparação com
  `crates/render/render-protocol` e `render-core::{settings,hash}`. Lido:
  `packages/plugin-api/src/{renderProtocol,renderProtocolCodec,index}.ts`,
  `tests/render/contract/{parity.test.ts,helpers.ts}`, `tests/render/contract/fixtures/*`,
  `scripts/check-render-contracts.mjs` e os módulos Rust correspondentes.
- **Limite de escopo:** não editei código, spec, schema nem fixture; **não fiz commit**. A única escrita é este
  arquivo.
- **Regra de julgamento:** prevalece o documento dono do assunto. Em forma de dados, `SCHEMAS` vence; em
  protocolo/sessão, `PROTOCOLO` vence; “o Rust faz assim” não corrige um erro compartilhado.

## 1. Evidência

### 1.1 Snapshot

| Arquivo | mtime | md5 (12 primeiros) |
|---|---|---|
| `packages/plugin-api/src/renderProtocol.ts` | 12:28:54 | `4fa76ae8cabd` |
| `packages/plugin-api/src/renderProtocolCodec.ts` | 12:33:05 | `d1d1190f399a` |
| `packages/plugin-api/src/index.ts` | 12:01:16 | `52313d776bf2` |
| `tests/render/contract/parity.test.ts` | 12:29:12 | `c99bbc464333` |
| `tests/render/contract/helpers.ts` | 12:05:53 | `b030f5404e87` |
| `tests/render/contract/fixtures/rust.oracle.json` | 12:06:27 | `6b2c57ba08a7` |
| `crates/render/render-protocol/src/envelope.rs` | 12:26:28 | — |
| `crates/render/render-protocol/src/hello.rs` | 12:29:25 | — |
| `crates/render/render-protocol/src/render.rs` | 12:29:25 | — |

> O autor editou `renderProtocolCodec.ts` às 12:33 e o lado Rust às 12:25–12:29, **depois** do primeiro contato.
> Os achados abaixo foram reconferidos nesse snapshot. `protocol.ts` (16/11) e `scene.ts` (17/11) estão com mtime
> antigo, compatível com “não editados”; sem `git` não há prova forte.

### 1.2 Comandos exigidos

| Verificação | Resultado |
|---|---|
| `npx vitest run tests/render/contract packages/plugin-api` | **exit 0**: 8 arquivos, **182 testes verdes**, 0 falhas (12:34; 51 testes em `parity.test.ts`) |
| `npx tsc --noEmit … renderProtocol.ts renderProtocolCodec.ts parity.test.ts helpers.ts` (opções do `tsconfig.base`, `allowImportingTsExtensions`) | **exit 0**, sem diagnóstico |
| `node scripts/check-render-contracts.mjs --strict` | **APROVADO**: 0 erros, 1 isento, 8 ok |
| `cargo test -p render-core --test settings_canonical` | **exit 0**: 7 testes |

> `npx tsc -p tsconfig.json --noEmit` (projeto inteiro) estoura o heap deste ambiente (OOM em ~2 GB); o tsc
> restrito exigido pelo card passou. Isso não é achado do F1.5.

### 1.3 Oráculo Rust — verificação independente

Montei um crate descartável **fora do repositório** (`/tmp/opencode/f15-oracle`) com dependências `path` para
`render-core`/`render-protocol` e comparei o resultado do Rust com `fixtures/rust.oracle.json`:

| Prova | Resultado |
|---|---|
| `settingsCanonical` do Rust × oráculo | **idêntico** |
| `settingsHash` do Rust × oráculo | **idêntico** (`blake3:59aec544…18f7`) |
| Re-encode tipado dos 5 fixtures reais + `settings.set` sintético | **idêntico** (deep-equal) |
| 16 `errorCases` do oráculo × códigos/fatal do Rust | **0 divergências** |
| `canonical_number`: `1.0`, `1e21`, `1e-7`, `1e-6` | `1`, `1e+21`, `1e-7`, `0.000001`; igual ao `canonicalJson` TS |

**Conclusão parcial:** o oráculo não é inventado; ele reproduz o Rust atual. O problema é de **cobertura** e de
**reprodutibilidade**, não de conteúdo (§3, M1).

### 1.4 Fixtures e canônico

- `case.example.json`, `settings.default.json`, `still.done.json`, `still.request.json`: **byte a byte** iguais a
  `docs/render/fixtures/` (`cmp`).
- `still-request.json`, `camera.json`, `scene-snapshot.small.json`: **byte a byte** iguais a `tests/render/fixtures/`.
- `hello.render.features.json`, `hello.render.minimal.json`, `hello.render.web.json`: presentes; `features` tem
  `texture`+`shm` e **não** tem `web`; `minimal` não tem bloco algum; `web` tem `texture.downscale:"announced"` e
  **não** tem `shm`.
- `1.0`/`1` e ordem de chaves produzem o mesmo hash; mutação de `timeOfDay` para `14.5` muda o hash (teste
  `T-V1-007`, executado e verde).
- Re-encode TS × oráculo usa `sortDeep` + conjunto de `leafPaths`; não é comparação de string solta. O ponto fraco
  é o *encoder* TS ser passthrough (§3, M2).

### 1.5 O que está correto

- `shm`+`web` é **recusado** (`renderProtocolCodec.ts:289-294`); `shm` sem `preview:"shm"` e `preview:"shm"` sem
  bloco também.
- `shm` com `strideAlign` não múltiplo de 256, `slots ≠ 3`, `header ≠ HSPV` ou prévia > 1920×1080 é recusado.
- `welcome.render.preview:"shm"` só é aceito se o `hello` ofereceu `shm` (`validateWelcomeRender` + teste).
- Settings: faixas de `SCHEMAS §1.1`, sem clamp; `denoise:true` → `unsupported_feature`; `NaN` textual em JSON
  vira `bad_frame` (JSON inválido), como no Rust.
- `output` singular no pedido / `outputs[]` no `done`; `jpeg`/`webp` → `unsupported`; `layers`/`objectIdMap` →
  `unsupported_feature`; caminho/nome inválido → `bad_output` (alinhado ao Rust atual).
- Nada de pixels: chaves de imagem e `data:image/*` são varridas inclusive em arrays mistos; `frame` numérico é
  permitido **só** em `render.job.progress`, como no Rust.
- Códigos fatais e `retryable`/`effective` de job conferem com o Rust; `bad_output` foi adicionado dos dois lados.
- Reexport por `index.ts` não colide: não há segundo `Backend`, `ProtocolRange`, `RenderSettings`, `Phase` etc. no
  `plugin-api`; o tsc restrito compila.

## 2. Achados

### B1 — **Bloqueante** — limite de quadro em unidades UTF-16 e tipo de cena por regex

**Arquivo:** `packages/plugin-api/src/renderProtocolCodec.ts:418-422` (`frame.length`, regex nos 64 primeiros
caracteres).

`PROTOCOLO §1.3/§1.7` define os limites em **bytes** (1 MiB controle; 64 MiB cena) e o Rust mede
`frame.len()` (`envelope.rs:392-408`). O TS mede `String.length` (unidades UTF-16) e decide o limite por uma regex
que procura o texto `"scene.snapshot"`/`"scene.delta"` em qualquer lugar dos 64 primeiros caracteres.

Prova (mesmo quadro nos dois lados):

| Quadro | TS | Rust |
|---|---|---|
| `render.cancel` + `note:"á".repeat(700000)` (≈1,4 MB UTF-8, 700 k unidades) | **ok** | **`bad_frame` fatal** |
| controle de 2 MB com `"scene.snapshot"` no início de um `note` | **ok** (orcamento de 64 MiB) | **`bad_frame`** |

É um bypass do limite “antes do parse”, com custo de memória/CPU maior no lado TS. **Correção:** medir bytes
(`Buffer.byteLength`/`TextEncoder`), identificar o `t` de forma estrutural (como `scan_message_type` do Rust) e só
aplicar 64 MiB a `scene.snapshot`/`scene.delta` reais. Adicionar caso ao oráculo.

### B2 — **Bloqueante** — o codec TS não valida a forma obrigatória das mensagens 1.2

**Arquivo:** `packages/plugin-api/src/renderProtocolCodec.ts:448-476` (só valida alguns payloads; devolve o JSON
bruto como `RenderMessage`), `:309-321` (`welcome.render`), `:364-369` (conjunto de tipos).

O Rust desserializa cada mensagem em struct tipada (`envelope.rs:448-482`) e chama `validate` por tipo; o TS só
olha `settings`, `camera`, `still`, `done`, `progress` e, para `cancel/accepted/error`, valida `jobId` **apenas se
existir** (`:464-466`). Resultado: o mesmo inválido gera código diferente.

| Quadro | TS | Rust |
|---|---|---|
| `{"t":"render.cancel","seq":1}` (sem `jobId`) | **ok** | `bad_request` |
| `{"t":"render.job.progress"}` (sem `jobId`/`phase`) | **ok** | `bad_request` |
| `{"t":"render.job.accepted","seq":1}` | **ok** | `bad_request` |
| `render.job.error` sem `code`/`retryable` | **ok** | `bad_request` |
| `{"t":"hello","seq":1}` e `{"t":"welcome","seq":2}` | **ok** | `bad_request` |
| `cameraRev:"x"`, `settingsRev:"7"`, `sceneRevision:"42"`, `deterministic:"yes"`, `seed:"42"` | **ok** | `bad_request` |
| `render.panorama.request`/`render.video.request` mínimos | **ok** | **`unknown_type`** |
| `{"t":"ping"}` sem `n` / `{"t":"ack"}` sem `ack` | **ok** | `bad_request` |

O último item também expõe divergência de **conjunto de tipos**: `RENDER_MESSAGE_TYPES` inclui panorama/vídeo, e o
Rust `MessageKind` não os conhece (`envelope.rs:36-56` e `:104-124`; `render.rs:621` diz “panorama/vídeo são F5”). O card
pede “requests de job”; hoje o TS aceita uma forma que o oráculo recusa e nenhum teste cobre.

**Correção:** validar campo/tipo obrigatório por mensagem (tabela de forma ou schema runtime), com defaults
explícitos; alinhar o conjunto de tipos (implementar panorama/vídeo no Rust ou removê-los do TS até F5); adicionar
uma entrada de oráculo para cada mensagem acima.

### B3 — **Bloqueante** — `settingsHash` só é validado como formato, nunca contra o canônico

**Arquivos:** `packages/plugin-api/src/renderProtocolCodec.ts:240-242` e `:255`;
`tests/render/contract/fixtures/still.request.json:63` e `still.done.json:10` (hash
`blake3:000…0`); cópias em `docs/render/fixtures/`.

`SCHEMAS §1.3` (linha 226), `SCHEMAS §2.1` (linha 281) e `PROTOCOLO §3.6` (linha 514) são explícitos: “se presente e
não casar com o hash canônico, `bad_request`”. O TS (e o Rust) só testa `blake3:<64 hex>`. O fixture “válido” de
still carrega hash **zero**, e `T-V1-006` o declara decodificável — ou seja, o teste prova que os dois lados
aceitam um pedido que o schema manda recusar.

Prova: o mesmo pedido do fixture com `settingsHash:"blake3:aaaa…"` (hash errado) é **ok** no TS e **ok** no Rust;
sem o campo, ambos **ok**. O hash canônico correto do settings desse fixture é
`blake3:bfe7043b82f480df5aa7d29538feb60d6a5dcfef4c3f68c5de8a9010e70214e5`.

**Correção:** no TS, quando `settingsHash` existir, calcular `renderSettingsHash(settings)` (já em `@hestia/model`)
e comparar; no `done`, comparar com o hash pinado do job (ou recusar o hash zero). Corrigir a fixture para o hash
real ou remover o campo; adicionar caso negativo ao oráculo. O mesmo ajuste precisa do dono Rust para a paridade
ficar verdadeira — os dois lados erram juntos hoje.

### A1 — **Alto** — `validateHelloRender` é uma fração do `HelloRender::validate` do Rust

**Arquivo:** `packages/plugin-api/src/renderProtocolCodec.ts:271-306`.
**Referência:** `crates/render/render-protocol/src/hello.rs:217-263`, `:286-302`, `:322-343`, `:409-437`.

O TS só valida `protocol`, formato do `contract`, inteiros positivos de `limits`, `texture.maxDimension`,
`compressed`, `mips/decode/cache`, `web.budget` e o bloco `shm`. Ficam de fora, entre outros:

- `contract` de **major ≠ 1** — `render-scene/2.0` é **ok** no TS, `unsupported_contract` no Rust
  (`hello.rs:222-224`); `PROTOCOLO §2.4` manda recusar.
- `texture.formats` vazio/inválido, `texture.downscale` fora do enum, `maxDimension` zero — **ok** no TS,
  `bad_request` no Rust (`hello.rs:322-343`).
- `web.canvas/scale/fps/memory/fallback/maxStillDim/maxStillMp` — canvas `0×0`, escala invertida, fallback
  inventado e `maxStillDim:9999` são **ok** no TS; o Rust valida tudo (`hello.rs:409-437`).
- `gpu.adapter`/`vendor` vazios e `features:[""]` — **ok** no TS, `bad_request` no Rust (`hello.rs:226-237`,
  `:259-262`).
- `limits.maxSnapshotBytes/maxDeltaBytes` acima do teto da sessão — **ok** no TS, `bad_request` no Rust
  (`hello.rs:286-302`).
- `features` ausente/não-array — **ok** no TS; o Rust exige `Vec<String>`.

**Correção:** portar cada checagem do `HelloRender::validate`, com os mesmos códigos, e cobrir com
`ORACLE.errorCases`/`ORACLE.featureCases` (hoje `featureCases` está morto no teste).

### A2 — **Alto** — o TS recusa defaults que o contrato e o Rust aceitam

**Arquivos:** `renderProtocolCodec.ts:185-187` (`orthoHeight/near/far` obrigatórios), `:218` (`samples`
obrigatório), `:246` (`deadlineMs` obrigatório).

- `CONTRATO-CENA §3.7` (linha 401): `near`/`far` ausentes → backend usa `0,1`/`1000`; o Rust tem
  `#[serde(default)]` em `orthoHeight` e `default_near`/`default_far` (`render.rs:72-78`) e aceita o pedido sem
  eles. O TS devolve `bad_request`.
- `SCHEMAS §2.3` (linha 338): `samples` é opcional, `0 = auto`; o Rust usa `#[serde(default)]`; o TS exige o campo.
- `PROTOCOLO §3.6` (linha 526): `deadlineMs` default `300000`; o Rust usa `default_deadline`; o TS devolve
  `invalid_settings` quando ausente.

Prova: o fixture de still sem `near/far/orthoHeight/samples/deadline` é **ok** no Rust e **recusado** no TS.
**Correção:** aplicar os defaults do schema antes de validar (ou aceitar ausência e só validar faixa quando
presente), espelhando o serde; adicionar fixture mínimo.

### A3 — **Alto** — ordem de validação, `seq` e `id` divergem do Rust

**Arquivo:** `renderProtocolCodec.ts:432-435`, `:475`.

- O TS valida **tipo conhecido antes da profundidade** (`:434` antes de `:435`); o Rust valida **profundidade
  antes do tipo** (`envelope.rs:448-458`). Um `{"t":"render.nope", deep:40}` dá `unknown_type` no TS e
  **`bad_frame` fatal** no Rust.
- `seq` é aceito como inteiro JS até `2^53`; o Rust converte para `u32` e, acima de `2^32-1`, perde o `seq` e
  devolve `bad_request`. `{"t":"render.cancel","seq":4294967296,"jobId":"j"}` é **ok** no TS e **`bad_request`**
  no Rust.
- `id` é medido em unidades UTF-16 (`:475`); o Rust usa `chars().count()`. `id` com 33 emojis é **`bad_request`**
  no TS e **ok** no Rust.

**Correção:** ordenar profundidade → tipo; limitar `seq` a `0..=u32::MAX`; contar code points (ou bytes) como o
Rust. Cobrir os três no oráculo.

### A4 — **Médio** — o mapa exportado de capacidades mente para `scene.delta`

**Arquivo:** `packages/plugin-api/src/renderProtocol.ts:78-88`.

`RENDER_REQUIRED_CAPABILITY['scene.delta']` é `'scene.read'`, mas `PROTOCOLO §3.2` e o Rust
(`hello.rs:590-596`) exigem **`scene.read` + `events.subscribe`**. O helper `checkRenderCapability` compensa com
um `if` em `renderProtocolCodec.ts:323-328`, mas qualquer consumidor que leia o mapa exportado (a razão de ele
existir) recebe a capacidade errada. **Correção:** mapear para `readonly string[]` e ajustar o helper/consumidores.

### A5 — **Médio** — “paridade” sem oráculo, oráculo sem gerador, `featureCases` morto

**Arquivos:** `tests/render/contract/parity.test.ts:295-356`, `helpers.ts:5-8`,
`fixtures/rust.oracle.json` (`featureCases`).

- O bloco `F1.2 (pós-revisão) — B1/A1/M3/M4 em paridade` valida **só o TS**: não compara com o oráculo Rust.
  Neste snapshot o comportamento até coincide (conferi `skybox` e progresso no Rust), mas o nome promete uma
  prova que o teste não faz.
- `rust.oracle.json` diz “gerado pelo lado Rust”, porém **não existe** script/teste gerador no repositório. O
  conteúdo está correto hoje (ver §1.3), mas não é reproduzível: uma mudança no Rust não regenera o oráculo.
- `ORACLE.featureCases` (4 casos) não é lido por nenhum teste; a metade de features/capacidades fica só na
  autoafirmação TS.

**Correção:** commitar um gerador (ou `#[test]` Rust que escreve/compara o JSON) e consumir `featureCases` no
`parity.test.ts`; renomear o bloco “em paridade” para “TS” enquanto não houver comparação.

### M1 — **Médio** — `encodeRenderFrame` é passthrough e não prova o decode tipado

**Arquivo:** `renderProtocolCodec.ts:480-485`.

O “re-encode” é `JSON.parse(JSON.stringify(message))` com remoção de `$schema/$comment`; ele não reconstrói a
mensagem a partir dos tipos. A comparação com o oráculo só detecta campos extras porque o Rust os removeu, não
porque o TS tenha um decoder tipado. **Correção:** adicionar fixture com campo desconhecido e afirmar que o TS o
remove como o serde, ou construir a saída a partir dos campos tipados; caso contrário “re-serializar” não prova
forma.

### M2 — **Médio** — fixtures e casos que o oráculo não cobre

- O hash zero de `still.request.json`/`still.done.json` é o sintoma de B3.
- `ORACLE.fixtures['settings.set.json']` é sintético (não existe arquivo com esse nome); o valor confere com o Rust
  (deep-equal), mas o `_source` não explica como foi gerado.
- Não há casos de oráculo para `hello` inválido, `welcome` inválido, `cancel` sem `jobId`, `progress` sem `phase`,
  defaults de câmera/output, `seq` > u32 e `id` com emoji — exatamente onde B2/A2/A3 falham.

### Baixos

- `renderProtocol.ts:155`: `protocol: typeof RENDER_PROTOCOL_VERSION | string` colapsa para `string`; não há
  garantia de tipo para “1.2”.
- `renderProtocolCodec.ts:415-416`: o comentário diz “profundidade → tipo”, mas o código faz “tipo → profundidade”
  (`:434-435`).
- `RenderErrorCode` agora inclui `bad_output`; confere com o Rust atual, mas o comentário em `renderProtocol.ts:41`
  ainda o descreve como “códigos de protocolo/sessão” — `bad_output` nasce no job (`PROTOCOLO §3.13`).
- `encodeRenderFrame` remove `$schema/$comment` só no topo; metadado aninhado sobrevive, ao contrário do serde.

## 3. Atalhos procurados

| Suspeita | Resultado |
|---|---|
| Fixture copiada divergente de `docs/` | **Não**: 4/4 byte a byte; 3/3 compartilhadas byte a byte |
| Teste que valida o TS contra si | **Parcial**: o re-encode é passthrough (M1) e o bloco “em paridade” é TS-only (A5) |
| Hash hardcoded sem oráculo | **Não**: oráculo reproduzido de forma independente; o literal `59aec544…` também é coberto pelo Rust |
| Campo proibido aceito | **Sim**: `settingsHash` divergente/zero (B3); mensagens sem campos obrigatórios (B2) |
| `shm`+`web` aceito | **Não**: recusado nos dois lados |
| Limite contornável | **Sim**: limite em UTF-16 e tipo por regex (B1) |

## 4. Veredito do primeiro parecer (histórico)

**REPROVADO.**

O que está bem-feito é real: fixtures fiéis, hash/canônico idênticos ao Rust, oráculo independente e correto,
`shm`/`web` e pixels tratados, gates verdes. Mas o aceite central do card — “o mesmo inválido gera o mesmo
código” — **não** se sustenta: o codec TS aceita mensagens vazias/incompletas, tipos errados, `panorama/video` que
o Rust não conhece, `settingsHash` que não casa e quadros acima do limite em bytes. Os três primeiros são
bloqueantes; A1–A3 são altos e precisam entrar na mesma correção.

**Para reverter o veto:** corrigir B1–B3, A1–A3 e A4; regenerar/adicionar os casos de oráculo correspondentes;
**reexecutar** `vitest`, tsc restrito e `check-render-contracts --strict` no novo snapshot. Sem isso, o verde atual
prova apenas que os dois lados compartilham as mesmas omissões.

---

## 5. Re-revisão 2026-11-21 (fecho 13:02)

O autor reestruturou o pacote em `renderProtocol{Shape,Messages,Validators}.ts` + `renderHash.ts`, corrigiu as
fixtures de teste, tornou o oráculo regenerável e acrescentou os casos que faltavam. Esta seção substitui o
veredito da §4; os achados antigos ficam como histórico.

### 5.1 Snapshot e comandos

| Arquivo | mtime | md5 (12 primeiros) |
|---|---|---|
| `packages/plugin-api/src/renderProtocol.ts` | 12:46:41 | `cdc5fac1b966` |
| `packages/plugin-api/src/renderProtocolCodec.ts` | 12:56:40 | `1e940374b901` |
| `packages/plugin-api/src/renderProtocolShape.ts` | 12:48:15 | `6e4706e822b3` |
| `packages/plugin-api/src/renderProtocolMessages.ts` | 12:56:40 | `242dbfce34af` |
| `packages/plugin-api/src/renderProtocolValidators.ts` | 12:57:11 | `20de75acfdf2` |
| `packages/plugin-api/src/renderHash.ts` | 12:55:40 | `8042f21d6e24` |
| `tests/render/contract/parity.test.ts` | 12:56:46 | `0337405640e1` |
| `tests/render/contract/oracleCases.ts` | 12:57:23 | `48232980ed95` |
| `tests/render/contract/fixtures/rust.oracle.json` | 13:00:11 | `cdd75ce3312a` |
| `scripts/gen-render-oracle.mts` | 12:50:56 | `19dd3d87e638` |
| `scripts/render-oracle/main.rs` | 12:51:40 | `d20480a5f527` |

| Verificação | Resultado |
|---|---|
| `npx vitest run tests/render/contract packages/plugin-api` | **exit 0**: 8 arquivos, **266 testes verdes**, 0 falhas; `parity.test.ts` com **135** testes |
| `npx tsc --noEmit --strict …` nos 6 módulos novos + `parity.test.ts` + `helpers.ts` + `oracleCases.ts` | **exit 0**, sem diagnóstico |
| `node scripts/check-render-contracts.mjs --strict` | **APROVADO**: 0 erros, 1 isento, 8 ok |
| `npx vite-node scripts/gen-render-oracle.mts` | **exit 0**: 78 casos de erro, 6 de feature; arquivo gerado **byte a byte idêntico** ao anterior (`cdd75ce3312a`) |

O gerador é real: compila um crate descartável contra `render-protocol`/`render-core` por `path`, usa
`decode_str` + `settings_hash` e grava o JSON; rodar de novo não produziu diff. Os `featureCases` deixaram de ser
mortos: `parity.test.ts:295-305` percorre os 6 e compara `validateStillAgainstHello` com o Rust.

### 5.2 Situação dos achados anteriores

| Achado | Situação no código atual |
|---|---|
| **B1** limite em bytes/scene type | **Corrigido no caminho coberto**: `utf8ByteLength` (`shape.ts:258-271`), `scanTopLevelType` (`:273-380`), ordem bytes→JSON→profundidade→tipo (`codec.ts:101-124`); testes com `á`, emoji, `scene.snapshot` real e texto de cena em `ping` passam. Resta **R1** (chave `t` duplicada). |
| **B2** forma obrigatória | **Corrigido no topo**: `validateMessageShape` (`messages.ts:123-230`) cobre hello/welcome/cancel/progress/accepted/job.error/ack/ping/bye/error e still/done; `panorama/video` são `unknown_type` (`codec.ts:50-55`). Resta **R2** (tipos opcionais de `done`). |
| **B3** hash canônico | **Corrigido no TS**: `validateSettingsHash` (`validators.ts:154-168`) recalcula com `renderHash.ts`; hash errado/zero e fixture de `docs/` com zero são recusados (`parity.test.ts:378-416`). Resta **R3** no Rust. |
| **A1** hello estrito | **Corrigido**: contract major, `texture.formats/downscale`, web canvas/scale/fps/memory/fallback/maxStill*, gpu, features vazias, teto de sessão (`validators.ts:329-431`); casos no oráculo. |
| **A2** defaults | **Corrigido na validação/encode**: câmera (0, 0.1, 1000), samples 0, deadline 300000 são aceitos; `clean*` materializa (`shape.ts:64-105`, `218-220`). Resta **R5** no objeto devolvido pelo decode. |
| **A3** profundidade/seq/id | **Corrigido**: profundidade antes do tipo (`codec.ts:120-123`), `seq` u32 (`:124`), `id` em code points (`:144-146`); testes `unknownDeep`, `seqAboveU32`, `idEmoji33/65`. |
| **A4** capacidades | **Corrigido**: mapa em listas, `scene.delta` exige `scene.read`+`events.subscribe`; helper usa a lista inteira (`renderProtocol.ts:81-91`, `codec.ts:158-162`). |
| **A5/M1/M2** oráculo/re-encode | **Corrigido**: gerador reproduzível, `featureCases` exercitados, `encodeRenderFrame` projeta por allowlist e `still.request.unknown.json` prova o descarte de `future*` (`shape.ts:169-256`, `parity.test.ts:167-174`). |

### 5.3 Achados remanescentes

#### R1 — **Bloqueante** — `t` duplicado contorna o limite de controle de 1 MiB

`scanTopLevelType` devolve o **primeiro** `t`; `JSON.parse` (e o serde) ficam com o **último**. O TS não reaplica
o limite de controle depois do parse (`codec.ts:101-124`), enquanto o Rust chama `check_control_frame` com o tipo
já desserializado (`envelope.rs:448-465`). Prova (mesmo quadro nos dois lados):

| Quadro de ~1,2 MB | TS | Rust |
|---|---|---|
| `{"t":"scene.snapshot","note":"x…","t":"ping","n":1}` | **ok** | `bad_frame` fatal |
| `{"t":"scene.snapshot","note":"x…","t":"render.cancel","seq":1,"jobId":"j"}` | **ok** | `bad_frame` fatal |

É o mesmo veto de B1, agora pela chave duplicada: um controle de 1,2 MB ganha o orçamento de cena de 64 MiB.
**Correção:** depois do parse, se `bytes > RENDER_MAX_CONTROL_FRAME` e o `t` desserializado não for
`scene.snapshot`/`scene.delta`, recusar `bad_frame`; adicionar os dois quadros ao `oracleCases.ts`.

#### R2 — **Alto** — `render.job.done` ainda aceita tipo inválido em campo opcional

`validateJobDone` (`validators.ts:281-320`) valida `kind`, `settingsHash`, `outputs` e `stats.ms/backend`, mas não
`stats.preset`, `outputs[].mime/colorSpace/fps/frames/durationMs` nem os tipos de `outputs[].path/handle`. Prova:

| Campo alterado no `still.done.json` | TS | Rust |
|---|---|---|
| `stats.preset:"invented"` | **ok** | `bad_request` |
| `outputs[0].mime:5` | **ok** | `bad_request` |
| `outputs[0].fps:"x"` | **ok** | `bad_request` |
| `outputs[0].colorSpace:42` | **ok** | `bad_request` |
| `outputs[0].frames:"x"` | **ok** | `bad_request` |

O aceite “mesmo inválido, mesmo código” ainda não vale para o terminal `done`. **Correção:** validar os enums e
tipos opcionais que o serde já rejeita (preset, strings opcionais, u32/u64 opcionais), com casos no oráculo.

#### R3 — **Alto (paridade, dono F1.2/F1.3)** — o Rust aceita `settingsHash` errado

O TS agora recusa hash errado/zero; o Rust continua só conferindo o formato (`StillRequest::validate`,
`render.rs:646-660`). Prova: o mesmo `still.request` com `blake3:aaaa…` é `bad_request` no TS e **ok** no Rust; o
fixture de `docs/` com hash zero também é **ok** no Rust. Não há caso de hash errado no oráculo, então o teste não
expõe a divergência.

**Julgamento:** **não bloqueia o código TS da F1.5** (ele está correto e mais restritivo que o contrato), mas
**bloqueia declarar a paridade fechada**. Dono: `crates/render/render-protocol` (F1.2), com o hash de F1.3; fase:
correção imediata da F1.2, antes do gate que aceitar “mesmo inválido”. O oráculo deve ganhar `stillWrongHash` e
`stillZeroHash` quando o Rust corrigir.

#### R4 — **Médio (dívida de spec, não bloqueia F1.5)** — `docs/render/fixtures` ainda tem hash zero

As fixtures normativas `docs/render/fixtures/still.request.json:63` e `still.done.json:10` seguem com
`blake3:000…0`. O F1.5 corrigiu **as cópias de teste** (`bfe7043b…`) e o teste prova que a única diferença é o
hash (`parity.test.ts:149-161`), além de recusar a cópia de docs (`:378-392`). Isso é aceitável para fechar o
F1.5, mas não para o exemplo normativo: qualquer consumidor que copie `docs/` recebe um fixture que o próprio
schema manda recusar. Dono: docs/F0.22 (ou F1.2 se preferir alinhar com o Rust); fase: antes de publicar exemplos
ou de rodar validação externa dos fixtures. **Não copiar o zero de volta para `tests/`.**

#### R5 — **Médio** — o objeto devolvido por `decodeRenderFrame` não materializa defaults

`decodeRenderFrame` devolve o JSON bruto (`codec.ts:147`), enquanto `encodeRenderFrame` projeta/defaulta
(`shape.ts:64-105`). Num `still` sem `near/far/orthoHeight/samples/deadline`, o teste A2 só verifica o **encode**;
o `message` devolvido ainda tem esses campos `undefined`, violando o próprio tipo `StillRequest`. O Rust tipado
devolve `0.1/1000/0/…`. **Correção:** devolver `projectRenderMessage(value)` (ou aplicar `clean*`) no `ok` do
decode, e afirmar isso no teste A2.

#### R6 — **Baixo/Médio** — `null` em campo opcional: TS recusa, Rust aceita

`texture:null`, `shm:null`, `auth:null`, `settingsHash:null`, `cameraRev:null` e `settingsRev:null` são **ok** no
Rust (`Option<T>` do serde) e `bad_request` no TS. O contrato fala em **ausência**, não em `null`; o TS está mais
próximo da letra, mas a paridade não é total. Decidir no `SCHEMAS`/`PROTOCOLO` se `null` é válido; se não for,
corrigir o Rust (dono F1.2); se for, aceitar no TS e adicionar ao oráculo.

#### R7 — **Baixo** — `scene.snapshot`/`scene.delta` são validados só no envelope

`validateMessageShape` exige `snapshot` objeto e `delta.ops[]` não vazio (`messages.ts:141-150`), mas não valida
o conteúdo da cena; o Rust delega a `SceneSnapshotMsg/SceneDeltaMsg` (F1.4). Não é regressão do F1.5 (a cena tem
dono), mas o comentário “tabela de forma por `t`” não deve sugerir cobertura total. Dono: F1.4.

#### R8 — **Baixo** — comentários/exportação

- O cabeçalho de `renderProtocol.ts:14-16` ainda diz que canônico/hash “NÃO são reimplementados aqui”; agora
  `renderHash.ts` os implementa. Atualizar o comentário ou reexportar `renderHash` (hoje ele não está no
  `index.ts`, embora `validateSettingsHash` o use).
- O BLAKE3 duplicado em `renderHash.ts` foi conferido contra o Rust em blocos de 0…3000 bytes (hash idêntico),
  mas não há teste público/exportado dessa função; a paridade de `settingsHash` cobre um único settings de 1098
  bytes (dois chunks). Um vetor no teste evita regressão futura.
- `renderProtocol.ts:158` mantém `typeof RENDER_PROTOCOL_VERSION | string`, que colapsa para `string`; não há
  garantia de tipo para “1.2”.

### 5.4 Resposta às duas lacunas declaradas

1. **Rust aceita `settingsHash` errado:** **não bloqueia a entrega TS da F1.5**, mas **bloqueia a afirmação de
   paridade** e o critério “mesmo inválido, mesmo código”. Fica como **ressalva alta com dono F1.2/F1.3 e fase
   imediata**; o TS não deve ser afrouxado para acompanhar o Rust.
2. **`docs/render/fixtures` com hash zero:** **não bloqueia a F1.5**; o código e as cópias de teste recusam o
   zero, e o teste documenta a divergência. Fica como **ressalva média com dono docs/F0.22**, fase “antes de
   publicar exemplos/validação externa”; corrigir a fonte, nunca a cópia de teste.

### 5.5 Veredito final

**REPROVADO (estreito).** O núcleo que o card pede está implementado e os gates estão verdes: B1, B2, B3, A1–A5
foram corrigidos no caminho coberto; o oráculo é regenerável e reproduz o Rust; as fixtures de teste estão
corretas. O veto remanescente é objetivo:

- **R1 (bloqueante):** `t` duplicado ainda transforma um controle de 1,2 MB em quadro “de cena” e passa no TS;
  é a mesma classe de bypass do B1 original. Correção localizada e caso de oráculo.
- **R2 (alto):** `done` com `preset`/`mime`/`fps`/`colorSpace`/`frames` inválido passa no TS e falha no Rust;
  “mesmo inválido, mesmo código” ainda não vale para o terminal.

R3 e R4 são ressalvas com dono/fase, **não** o motivo do veto. Depois de R1/R2 (e, idealmente, R3/R4/R5), rodar
novamente `vitest`, tsc restrito, `--strict` e o gerador; nesse estado o parecer passa a **aprovado com
ressalvas**.

---

## 6. Re-revisão final 2026-11-21

Esta seção fecha o parecer no snapshot de **13:22**. O autor corrigiu R1–R3 e R5, reexportou `renderHash` e
acrescentou os casos de oráculo; R6 ficou parcial.

### 6.1 Snapshot e comandos

| Arquivo | mtime | md5 (12 primeiros) |
|---|---|---|
| `packages/plugin-api/src/renderProtocolCodec.ts` | 13:11:55 | `a95a367d2a53` |
| `packages/plugin-api/src/renderProtocolValidators.ts` | 13:17:36 | `9de8c4adf0fa` |
| `packages/plugin-api/src/renderProtocolDone.ts` (novo) | 13:17:33 | `24f9859a03f9` |
| `packages/plugin-api/src/index.ts` | 13:11:55 | `225504828cc3` |
| `tests/render/contract/parity.test.ts` | 13:16:30 | `f4fc422131df` |
| `tests/render/contract/oracleCases.ts` | 13:13:21 | `5bf2fe2c6f58` |
| `tests/render/contract/fixtures/rust.oracle.json` | 13:22:18 (regenerado idêntico) | `8c5f3bb7cf50` (89 erros / 6 features / 7 fixtures) |
| `crates/render/render-protocol/src/render.rs` | 13:14:43 | — (hash canônico em `StillRequest::validate`) |

| Verificação | Resultado |
|---|---|
| `npx vite-node scripts/gen-render-oracle.mts` | **exit 0**: 89 casos de erro, 6 de feature; JSON gerado **byte a byte idêntico** ao anterior (`8c5f3bb7cf50`) |
| `npx vitest run tests/render/contract packages/plugin-api` | **exit 0**: 8 arquivos, **285 testes verdes**, 0 falhas; `parity.test.ts` com **154** |
| `npx tsc --noEmit --strict …` (6 módulos + `renderProtocolDone.ts` + testes) | **exit 0**, sem diagnóstico |
| `cargo test -p render-protocol -p render-core` | **exit 0**: **123 testes verdes**, 0 falhas |
| `node scripts/check-render-contracts.mjs --strict` | **exit 1 / REPROVADO**: 1 erro **externo ao F1.5** — `crates/render/render-post/src/params.rs:49` tem literal `2.0` sem `fonte:`/`spec:` (arquivo editado às 13:21:36 por outra frente). Os checks de fixtures/schemas do F1.5 estão ok. |

### 6.2 R1–R3 e R5–R8

| Item | Verificação no código | Resultado |
|---|---|---|
| **R1** | `codec.ts:146-151` reaplica `RENDER_MAX_CONTROL_FRAME` com o `t` de `JSON.parse`; scan pré-parse continua em `:125-132`; `oracleCases.ts:139-140` tem os dois quadros duplicados. Prova: 1,2 MB `scene.snapshot`→`ping`/`render.cancel` é `bad_frame` fatal nos dois lados; cena real de 1,2 MB é `ok`. | **Fechado** |
| **R2** | `renderProtocolDone.ts:53-64` valida `path/handle/mime/colorSpace/icc` strings, `fps` u32, `frames/durationMs` ≥0 e `preset` no enum (`:71`). Casos `doneBadPreset/Mime/Fps/ColorSpace/Frames` no oráculo; probes dão `bad_request` nos dois lados. | **Fechado** (falta só caso explícito de `durationMs`, que o código cobre) |
| **R3** | Rust `render.rs:664-676` compara com `self.settings.canonical_hash()`; TS `validators.ts:154-168` recalcula com `renderHash`. `stillWrongHash`/`stillZeroHash` no oráculo dão `bad_request` nos dois lados. | **Fechado** |
| **R5** | `codec.ts:174-176` devolve `projectRenderMessage(value)`; `parity.test.ts:592-600` confirma `near=0.1/far=1000/ortho=0/samples=0/deadline=300000` no **decode**, não só no encode. | **Fechado** |
| **R6** | `codec.ts:95-107` remove `null` de `still`/`hello`/`welcome`; testes cobrem `stillNullOptionals` e `helloNullOptionals`. Porém `done`/`progress`/`job.error`/`accepted` e `hello.render.gpu:null` **não** foram cobertos: `done.stats.wallMs:null` e `exposureEv:null` são `ok` no Rust e `bad_request` no TS; `outputs[0].path:null` é `ok` no TS e `bad_request` no Rust (`renderProtocolDone.ts:61` usa `=== undefined`, não `present`). `NULLABLE_OPTIONALS` também tem a chave morta `'render.camera.update'` (`:99`), que não existe (o tipo é `camera.update`; nesse caso `cameraRev` é obrigatório, então não muda o resultado). | **Parcial** — ressalva média |
| **R7** | `messages.ts:141-150` exige `snapshot` objeto e `delta.ops[]` não vazio; é exatamente o `SceneSnapshotMsg/SceneDeltaMsg::validate` do Rust (`scene.rs:71-93`). A validação profunda da cena é F1.4. | **Sem ação no F1.5** |
| **R8** | `index.ts:12` reexporta `renderHash`; comentário de `renderProtocol.ts:14-17` corrigido; `parity.test.ts:622-626` cobre os vetores BLAKE3 vazio/`"abc"`. O BLAKE3 de 0…3000 bytes também foi conferido contra o Rust. | **Fechado** (a chave morta de R6 fica como limpeza) |

### 6.3 R4 — `docs/render/fixtures` com hash zero

`docs/render/fixtures/still.request.json:63` e `still.done.json:10` continuam com `blake3:000…0`. As cópias de
teste estão corrigidas (`bfe7043b…`), o teste prova que a única diferença é o hash (`parity.test.ts:149-161`) e o
codec recusa a cópia de docs (`:378-392`).

**Julgamento:** **não é bloqueante para o F1.5** — o artefato de teste está correto e a divergência está
explicitamente testada. É **ressalva obrigatória para o coordenador**, dono `docs/`/F0.22, fase “antes de
publicar exemplos ou rodar validação externa”: um fixture normativo que o próprio schema manda recusar é uma
armadilha. Corrigir a fonte (hash canônico ou remover o campo), nunca voltar o zero para `tests/`.

### 6.4 Veredito final da F1.5

**APROVADO COM RESSALVAS.**

O escopo F1.5 está entregue: R1, R2, R3, R5 e R8 fechados no código e no oráculo; o gerador reproduz o Rust
byte a byte (89/6); `vitest` 285/285, tsc restrito e `cargo test` 123/123 verdes. As ressalvas são:

1. **R6 parcial (média, dono F1.5):** `null` como ausência só está implementado para `still`/`hello`/`welcome`;
   `done` (timings/`exposureEv`), `progress`, `job.error`, `accepted` e `hello.render.gpu` ainda divergem do
   serde. Não afeta o caminho nominal, mas o comentário “como no serde” é mais amplo que o código. Corrigir com
   `present()`/remoção de `null` nos `Option<T>` restantes e casos no oráculo.
2. **R4 (média, coordenador/docs):** hash zero em `docs/render/fixtures`; não bloqueia F1.5, mas deve ser
   corrigido antes de publicar/externalizar os fixtures.
3. **Gate global (externo):** `--strict` está vermelho por `crates/render/render-post/src/params.rs:49`
   (`2.0` sem proveniência), arquivo de outra frente editado durante esta revisão. Não é achado F1.5; o
   coordenador precisa corrigir e reexecutar o gate antes da integração. Se o critério de merge exigir
   `--strict` verde no mesmo commit, este é um **bloqueio de integração**, não do código F1.5.

Com R6 completado e o gate global verde, o parecer passa a **aprovado** sem ressalvas técnicas do F1.5.

---

## 7. Verificação final 2026-11-21

Snapshot de fecho: **13:45**. A §6 é o snapshot anterior (13:22); esta seção substitui o veredito.

### 7.1 Comandos

| Verificação | Resultado |
|---|---|
| `npx vitest run tests/render/contract packages/plugin-api` | **exit 0**: 8 arquivos, **301 testes verdes**, 0 falhas; `parity.test.ts` com **170** |
| tsc restrito (6 módulos + `renderProtocolDone.ts` + `parity.test.ts`/`helpers.ts`/`oracleCases.ts`) | **exit 0**, sem diagnóstico |
| `cargo test -p render-protocol` | **exit 0**: **68 testes verdes** (10 unit + 11 blob + 23 decode + 15 hello + 9 limits), 0 falhas |
| `npx vite-node scripts/gen-render-oracle.mts` | **exit 0**: **102 casos de erro / 6 de feature / 7 fixtures**; duas execuções seguidas produziram o **mesmo arquivo** (`41609460b20b5b8ba1095e2b4a8dc95c`) |
| `node scripts/check-render-contracts.mjs --strict` | **APROVADO**, exit 0: 0 erros, 1 isento, 8 ok |

> O gerador agora tem 102 casos, não 89: os casos R6 (`doneNull*`, `progress*Null`, `jobErrorNull*`, etc.) foram
> acrescentados depois do snapshot em que o número 89 foi informado. O conteúdo é reprodutível e o Rust é o
> emissor (`decode_str` + `canonical_hash`), não um JSON escrito à mão.

### 7.2 R6 — confirmado no código

`NULLABLE_OPTIONALS` agora é uma tabela **por caminho** (`renderProtocolCodec.ts:102-124`) e
`dropNullablePath` desce por objetos e por `[]` (`:127-150`). Cobertura conferida:

| Caminho | Evidência |
|---|---|
| envelope `seq`/`id`/`re` | remoção global em `:147-148`; `envelopeNullOptionals` é `ok` nos dois lados |
| `hello.render.gpu:null` | `hello: … 'render.gpu'`; `helloGpuNull` é `ok` e o objeto final não tem `gpu` |
| `still.output.dir:null` | `'output.dir'`; vira ausência e o desktop recusa com `bad_output` (igual ao Rust) |
| `accepted.estimatedMs:null` | `'estimatedMs'`; caso `acceptedNullOptionals` é `ok` |
| `progress` (`unit/done/total/fraction/etaMs/...`) | lista em `:113`; `progressNullOptionals` é `ok` |
| `job.error` (`jobId/phase/detail`) | lista em `:121`; `jobErrorNullOptionals` é `ok` |
| `done` (`exposureEv`, `stats.*`, `outputs[].*`) | lista em `:115-120`; `doneNullOptionals` é `ok`; `path:null` + `handle` preserva o handle |
| `bye.reason`, `error.detail`, `scene.*.blobs` | listas em `:122-123`, `:105-106`; casos `ok` |
| `frame:null` | **não** é ausência: `frame` ficou fora da lista (`:110-112`); `progressFrameNull` é `image_payload_forbidden` nos dois lados |
| `path:null` sem `handle` | `donePathNullNoHandle` é `bad_request` nos dois lados (`renderProtocolDone.ts:61` usa `present()`) |
| `seed` ausente em `done` | `doneNoSeed` é `bad_request` nos dois lados (Rust `JobDoneMsg.seed` é obrigatório) |
| `stats.ms:null` / `seed:null` em `done` | `bad_request` nos dois lados; `#[serde(default)]` não é `Option` |

O teste `R6` cobre esses caminhos (`parity.test.ts:602-669`) e todos os casos correspondentes estão no oráculo.
Não restou divergência conhecida de `null` em `Option<T>` neste escopo.

### 7.3 R4 — confirmado no código

- `docs/render/fixtures/still.request.json:63` e `still.done.json:10` agora têm
  `blake3:bfe7043b82f480df5aa7d29538feb60d6a5dcfef4c3f68c5de8a9010e70214e5`.
- `cmp` confirma **byte a byte** iguais às cópias de `tests/render/contract/fixtures/` (request e done), assim como
  `settings.default.json`/`case.example.json`; as 3 fixtures compartilhadas também conferem.
- A prova de dente está em `tests/render/contract/invalid/still.request.zero-hash.json`: é o fixture válido com
  **apenas** o hash trocado por zero, e `parity.test.ts:392-394` exige `bad_request`. O caso `stillZeroHash` do
  oráculo confirma o mesmo no Rust.

**R4:** considerado **resolvido**; não é bloqueante nem ressalva pendente.

### 7.4 Veredito final da F1.5

**APROVADO.**

R1, R2, R3, R5, R6 e R8 estão fechados no código e no oráculo; R4 está corrigido na fonte e a prova de dente
existe; R7 é validação de cena de F1.4 e está alinhado ao Rust. O gerador é reprodutível (102/6, duas execuções
idênticas), `vitest` 301/301, `cargo test -p render-protocol` 68/68, tsc restrito e `--strict` verdes. O único
aviso do gate é o `toBlob` isento já declarado em `apps/web/src/ui/render/LiveRenderOverlay.tsx`, fora do F1.5.
Não há achado bloqueante, alto ou médio aberto neste escopo.
