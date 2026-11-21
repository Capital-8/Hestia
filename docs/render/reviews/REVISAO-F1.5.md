# Parecer independente — F1.5 (protocolo TS, fixtures e paridade TS×Rust)

- **Repositório:** `/run/media/dennylson/HD_1TB/Projetos/GitHub/Hestia`.
- **Branch declarada:** `feat/render-enscape-like` (lida de `.git/HEAD`; **não há `git` no `PATH`** deste ambiente,
  então não foi possível diffar contra a base nem provar “specs intocadas” por `git status`).
- **Data do parecer:** 2026-11-21, snapshot fechado às **12:37** (o workspace mudou durante a revisão; ver §1.1).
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
| Re-encode tipado dos 5 fixtures reais (`settings.set` sintético incluído) | **idêntico** (deep-equal) |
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

## 4. Veredito

**REPROVADO.**

O que está bem-feito é real: fixtures fiéis, hash/canônico idênticos ao Rust, oráculo independente e correto,
`shm`/`web` e pixels tratados, gates verdes. Mas o aceite central do card — “o mesmo inválido gera o mesmo
código” — **não** se sustenta: o codec TS aceita mensagens vazias/incompletas, tipos errados, `panorama/video` que
o Rust não conhece, `settingsHash` que não casa e quadros acima do limite em bytes. Os três primeiros são
bloqueantes; A1–A3 são altos e precisam entrar na mesma correção.

**Para reverter o veto:** corrigir B1–B3, A1–A3 e A4; regenerar/adicionar os casos de oráculo correspondentes;
**reexecutar** `vitest`, tsc restrito e `check-render-contracts --strict` no novo snapshot. Sem isso, o verde atual
prova apenas que os dois lados compartilham as mesmas omissões.
