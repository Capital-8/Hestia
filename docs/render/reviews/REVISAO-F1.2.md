# Parecer independente — F1.2 (`render-protocol`)

- **Repositório:** `/run/media/dennylson/HD_1TB/Projetos/GitHub/Hestia`, branch declarada `feat/render-enscape-like`.
- **Data do parecer:** 2026-11-21, leitura entre 12:00 e 12:18 (-03). O HEAD avançou por autosaves durante a revisão
  (`05f2228c` às 12:04 → `5345697e` às 12:17); o commit de F1.2 é `34bac80e` e **nenhum arquivo de `render-protocol/`
  mudou desde 11:31** (mtime de `src/*.rs` entre 11:18 e 11:31), então o parecer vale para o estado atual do crate.
- **Escopo:** card **F1.2** de `docs/render/PLANO-F1.md`; `PROTOCOLO §1`, `§2`, `§3`, `§7`, `§10`; `SCHEMAS §1/§2`;
  `ARQUITETURA-RUST §2.3/§2.4`; arquivos `crates/render/render-protocol/src/{lib,envelope,hello,render,scene,blob,limits,errors,params}.rs`
  e `tests/{decode,hello_blocks,blob_header,limits}.rs`.
- **Limitação:** `git` não está no `PATH` padrão; usei `/home/dennylson/.local/opt/git/usr/bin/git` apenas para HEAD/status.
  Não é possível garantir “specs intocadas” sem diff da base: o commit de F1.2 toca só `render-protocol` (14 arquivos),
  mas F1.3/F1.4/F1.5 estão editando `render-core`, `render-service`, `packages/plugin-api` em paralelo.
- **Escrita:** **nenhum código ou spec foi alterado e nenhum commit foi feito**; este arquivo é a única escrita no repo.
  As sondas rodaram em `/tmp/opencode/probe` (crate descartável que depende de `render-protocol` por path).
- **Veredito da 1ª revisão:** **REPROVADO** — 1 bloqueante, 1 alto, 8 médios, 9 baixos. O gate `fmt`/`clippy`/`test`
  estava verde, mas o bloqueante era uma invariante de contrato (T-V1-010) que os testes não cobriam.
- **Re-revisão 2026-11-21:** **APROVADO COM RESSALVAS** — B1, A1, M1–M4 e os extras pedidos fecham no código e nos
  testes; restam duas folgas de contrato e a paridade TS incompleta. Ver §5 (o §2–§4 fica como histórico).

## 1. Evidência executada

| Verificação | Resultado |
|---|---|
| `cargo fmt -p render-protocol --check` (em `crates/render`) | **verde** |
| `cargo clippy -p render-protocol --all-targets -- -D warnings` | **verde** |
| `cargo test -p render-protocol` | **verde: 58 testes** (10 unit + 9 blob_header + 18 decode + 13 hello_blocks + 8 limits), 0 falhas |
| `node scripts/check-render-contracts.mjs --strict` | **APROVADO**: 0 erro, 1 aviso isento, 1 pendente, 8 ok |
| Fixtures de `docs/render/fixtures/` | `still.request.json` e `still.done.json` decodificam e re-serializam; só `$schema` é descartado. `case.example.json` é recusado de propósito (não é mensagem do envelope) |
| Fixtures de F1.5 (`tests/render/contract/fixtures/hello.render.*.json`) | os três `hello` decodificam no Rust; `camera.json` não é mensagem (sem `t`) |
| Fuzz próprio (fora do repo) | 300.000 quadros aleatórios em `decode` + `BlobHeader::decode` com manifesto pendente: **0 panics** |
| Limite de quadro | `64 MiB + 1` é recusado em **14,6 µs** (`check_text_frame`, antes do parse); nenhuma reserva proporcional ao quadro |
| Blob acima do limite | `byteLength = 999_999_999_999` e `u64::MAX` → `scene_too_large` antes de `try_reserve_exact`; dois blobs de 300 MB → `scene_too_large` sem overflow |
| Sondas de contrato | ver §2 (pixels em array, `frame` de progresso, `skybox.file`, hello 1.1 + `render`, `retryable` incoerente) |
| Memória do parse | frame de cena de 7,5 MB (1,5 M números) tem pico de **~100–140 MB** no processo (13–19×) antes do gate de profundidade |

## 2. Achados

### BLOQUEANTE

**B1. `find_image_payload` pula qualquer array cujo primeiro elemento é número — e com isso aceita chaves proibidas
  e `data:image/*` dentro do array.** `src/envelope.rs:545-553`: `if items.first().is_some_and(Value::is_number) {
  return None; }`. Sondado fora do repo:
  `{"t":"ping","n":1,"x":[0,{"png":"AAAA"}]}` → **aceito**; `{"t":"ping","n":1,"x":[0,{"screenshot":"data:image/png;base64,AAAA"}]}`
  → **aceito**; sem o `0` na frente, ambos são recusados com `image_payload_forbidden`. Isso viola `PROTOCOLO §1.1`
  (“as chaves `png`, `jpeg`, … continuam valendo”), o aceite do card (“`image_payload_forbidden` dispara para …
  `data:image/*`”) e **T-V1-010** (“em qualquer profundidade”); o teste `tests/decode.rs:261-275` só cobre objeto/valor,
  nunca array. **Correção:** não abandonar o array; iterar os elementos e só pular o **escalar numérico** (sem
  `format!` de caminho para número), recursando em objeto/array. Teste novo: `[0,{"png":…}]`, `[0,{"x":"data:image/…"}]`,
  `[0,[{"bitmap":…}]]`. O codec TS de F1.5 tem o mesmo atalho (`renderProtocolCodec.ts:357`) — corrigir os dois e
  pôr o caso na fixture de paridade.

### ALTO

**A1. `render.job.progress` com `frame`/`totalFrames` (§3.10, vídeo) é sempre recusado como payload de imagem.**
`src/envelope.rs:526` inclui `"frame"` em `IMAGE_KEY_HINT` e `:468` varre **toda** mensagem sem exceção por tipo;
`src/render.rs:713-716` declara `frame`/`total_frames` justamente no progresso. Sondado: um
`JobProgressMsg` construído pelo próprio crate com `frame:1,totalFrames:150` serializa e, ao voltar para `decode`,
falha com `image_payload_forbidden ($.frame)`. **O conflito não está documentado como reservado até F5**: `PROTOCOLO §3.10`
(l. 743) apresenta os campos como forma corrente, o card F1.2 fecha `render.job.progress`, e não há nota em `DESVIOS.md`
nem em `DECISOES-TECNICAS-F1.md` dizendo que `frame` fica reservado. Sem correção, o vídeo de F5 nasce sem progresso
decodificável. **Correção:** permitir `frame`/`totalFrames` **numéricos** quando `kind == JobProgress`
(exceção explícita no scanner, nunca para `data:image`/string), ou remover os campos do tipo e registrar a reserva em
`PROTOCOLO §3.10` + `DESVIOS`; teste de ida-e-volta do progresso de vídeo. O TS repete o mesmo bloqueio.

### MÉDIO

**M1. `MAX_CHUNKS = 32` é um limite inventado que recusa chunking legal.** `src/blob.rs:57`, aplicado em `:158-160`,
`:263-265` e `BlobManifest::validate`. `PROTOCOLO §1.4` só limita `payloadLen ≤ 16 MiB`; não há teto de `chunkCount`.
Um blob de 192 MiB web em chunks de 4 MiB (48 chunks) — chunking plausível para progresso/latência — é recusado com
`bad_request`; um de 512 MiB com 32 chunks de 8 MiB também (a checagem `byteLength ≤ chunks × 16 MiB` exige chunks
cheios). **Correção:** derivar o teto de `byteLength`/tamanho mínimo de chunk, ou fixar o teto em `PROTOCOLO §1.7` e
alinhar manifesto/header/teste. Teste com 48 chunks e `byteLength` válido.

**M2. `BlobReassembler::new` reserva o `byteLength` inteiro (até 512 MiB) a partir de um manifesto de ~200 B.**
`src/blob.rs:302-315` valida e depois faz `try_reserve_exact(capacity)`; o teste `tests/blob_header.rs:161` até pina
`buffer_capacity() == data.len()`. Isso cumpre “validar antes de reservar”, mas cria amplificação de **capacidade**:
um único JSON pequeno reserva 512 MiB (192 MiB no web) antes de qualquer chunk; no desktop é virtual (só vira RSS ao
escrever), mas no wasm a reserva conta no teto de memória e pode falhar antes de o blob chegar. Fica contra o risco
“memória do blob estourar” e o §10 #16 (“sem alocação absurda”). **Correção:** reservar incrementalmente (`reserve` pelo tamanho do chunk, com teto
`byteLength`) ou limitar a reserva inicial a um chunk; ajustar o teste para provar que o teto nunca é ultrapassado,
sem exigir a reserva antecipada.

**M3. `settings.atmosphere.sky.skybox.file` aceita caminho absoluto, `..` e URI, embora `SCHEMAS §1.1` exija
  “caminho relativo `.hdr`/`.exr`”.** `src/render.rs:409-414` só confere a extensão (case-insensitive). Sondado:
  `/etc/passwd.hdr`, `../../secret.hdr`, `file:///etc/x.hdr` e `C:\Windows\x.exr` passam na validação e viram
  `render.still.request` válido. É fail-open para quem for abrir o HDRI (F1.4/F1.7). **Correção:** recusar `\`, `:`
  (esquema/unidade), prefixo `/`, segmentos `..` e NUL; exigir relativo e extensão minúscula; testar os quatro casos.

**M4. A validação de `output` devolve `invalid_settings` para o que o contrato chama de `bad_output`/`unsupported`,
  e ignora o perfil (desktop exige `dir`).** `src/render.rs:532-539` mapeia `basename` inválido (inclusive `../escape`)
  para `invalid_settings`; `tests/decode.rs:228-230` pina esse código. `MATRIZ-TESTES-V1` T-V1-009 e `PROTOCOLO §7.2`
  pedem `bad_output` para path traversal/nome inválido, e `SCHEMAS §2.3`/`§3.6` pedem `unsupported` para resolução
  acima do teto web. Além disso `output.dir` é `Option` e `src/render.rs:564-568` aceita ausência mesmo no perfil
  desktop (`ProtocolLimits.profile == Desktop`), embora `SCHEMAS §2.3` o exija no desktop. **Correção:** separar
  validação estrutural de admissão de job: `OutputSpec::validate(profile)` com `dir` obrigatório no desktop e erros
  `bad_output`/`unsupported` no ponto que emite `render.job.error`; no decode, no mínimo não rotular traversal como
  `invalid_settings`.

**M5. `json_depth_exceeds` empilha todo escalar e faz o pico de memória crescer com o número de nós, não com a
  profundidade.** `src/limits.rs:200-221` faz `stack.push` de cada filho, inclusive números de geometria. Medido:
  frame de cena de 7,5 MB (1,5 M números) → **~100–140 MB** de RSS (13–19×) antes de chegar ao gate; extrapolando o
  teto de 64 MiB, ~1 GB. O card exige limite **antes de alocar** e o §10 #16 fala em “sem alocação absurda”.
  **Correção:** empilhar só `Array`/`Object` (escalar não aumenta profundidade) e/ou fazer o gate com iteradores;
  adicionar teste de RSS/orçamento com array numérico grande. Observação: `serde_json::Value` + `from_value` ainda
  duplicam a representação — vale medir e documentar o pico, ou decodificar direto no tipo.

**M6. `hello`/`welcome` não conferem coerência com a versão negociada nem com o backend.** `src/hello.rs:212-257`
  valida `render.protocol == "1.2"` isoladamente: um `hello` com `protocol{min:1.1,max:1.1}` **e** bloco `render` 1.2
  é aceito (sondado), contrariando `PROTOCOLO §2.4` (1.1/1.1 = sem `render.*`). `src/hello.rs:519-531` aceita
  `welcome.protocol:"1.1"` com `render` (sondado). O bloco `web` também não exige backend WASM (`gpu.backend:"webgpu"`),
  e `texture.downscale:"announced"` é aceito num hello desktop sem `web` (`:225-238`), embora `PROTOCOLO §2.1` diga
  `reject` no desktop e `announced` no web (sondado). **Correção:** validar `render.protocol ≤ protocol.max`,
  `welcome.render` só com protocolo 1.2, `web` ⇔ `gpu.backend == webgpu`, `shm` ⇒ backend desktop, e
  `downscale == reject` quando não há `web`; testar cada incoerência.

**M7. Tipos de fio duplicam `render-core` com precisão e tabela de faixas próprias.** `src/render.rs:41-72`
  reimplementa `Vec3`/`Camera` em `f64`; `:350-358` reimplementa `RenderSettings` (e `:372-444` repete as faixas).
  `render-core/src/camera.rs:40` e `settings.rs:22` já têm os mesmos tipos em `f32`. Hoje há conversão em
  `render-service/src/settings.rs:114`, com risco de drift entre as duas tabelas e de `f64` válido virar `inf` em
  `f32` (ex.: posição `1e300` passa no protocolo). O card fala em “única definição Rust do perfil 1.2” e F1.3 em
  “tipos tipados”; a divisão DTO×modelo é defensável, mas precisa ser declarada e ter um teste de equivalência de
  faixas/campos. **Correção:** usar `render_core::{Camera, RenderSettings}` na borda (com `serde` já camelCase) ou
  congelar a conversão com teste de campo a campo e checar representabilidade em `f32`.

**M8. `check_capability` de `scene.delta` só exige `scene.read`, mas `PROTOCOLO §3.2` exige também
  `events.subscribe`.** `src/hello.rs:570-578` devolve uma única capacidade por mensagem; um delta com apenas
  `scene.read` concedido passa. `required_capability` não modela a conjunção. **Correção:** devolver
  `&'static [&'static str]` (ou checar o caso delta explicitamente) e testar delta sem `events.subscribe`.

### BAIXO

**L1. `Message::scene_blob_bytes` soma `u64` com `.sum()`.** `src/envelope.rs:310-311`: no caminho de `decode` a
  validação dos manifestos vem antes, então não estoura; mas a função é pública e um chamador com mensagem não
  validada pode entrar em panic de overflow em debug. Usar `saturating_add`/`try_fold`.

**L2. Datas impossíveis passam.** `src/render.rs:461-473` checa forma e `mês 1..12`/`dia 1..31`; `2026-02-31` é aceito,
  embora `SCHEMAS §1.1` diga “data válida”. Validar dias por mês/bissexto ou trocar a mensagem para “forma”.

**L3. Checagens de feature em `validate_against_hello` são inalcançáveis pelo fio.** `src/envelope.rs:326-334`
  testa `layers`/`objectIdMap`/`denoise`, mas `src/render.rs:430-431` e `:555-560` já recusam esses valores antes
  (`unsupported_feature`). O teste `tests/hello_blocks.rs:307-327` só consegue exercitar mutando o struct depois do
  decode; T-V1-051 “feature não anunciada” não é provado por uma mensagem real. Ou remover a duplicata, ou deixar a
  recusa de `layers` para a camada de job e manter a checagem de feature no decode.

**L4. Serialização “canônica” é só do Rust e não normaliza número.** `src/envelope.rs:297-305` é compacto, ordena
  campos de struct, ordena chaves de `Value` (BTreeMap) e remove `$schema`, mas `1000` (f64) vira `1000.0` e o fixture
  não volta byte a byte; o TS `JSON.stringify` emite `1000` e preserva ordem de inserção. Se F1.5 comparar bytes, vai
  divergir. Definir “canônico” (semântico × byte) e, se for byte, usar o mesmo formatador de número dos dois lados.

**L5. `unsupported_contract` não é fatal no Rust, embora `§7.1` o liste na camada de sessão fatal.** `src/errors.rs:84-87`
  e `tests/hello_blocks.rs:239` fixam `fatal:false`. É coerente com `§2.4` (“fatal para a view, não para o app”) e com
  o TS, mas os dois documentos divergem; registrar a interpretação em `PROTOCOLO §7.1`.

**L6. `preview:"shm"` exige o bloco `shm`, embora `§2.1` diga que a ausência dos blocos é válida.** `src/hello.rs:248-250`
  recusa `preview:"shm"` sem `shm.preview`; `§2.1` diz “ausência = … canal só por `preview`” e `§2.2` só confirma shm se
  o bloco veio. Decidir: ou a ausência com `preview:"shm"` é válida e o host confirma `ws`, ou o texto de §2.1 precisa
  dizer que `shm` é obrigatório nesse caso.

**L7. `render.job.progress` aceita `seq` e `output.dir` não tem perfil; campos de vídeo do `done` não são exigidos.**
  `src/envelope.rs:508-510` só exige `seq` para numeradas, mas não proíbe em transiente; `src/render.rs:564-568` deixa
  `dir` opcional (ver M4); `OutputFile` não exige `fps`/`frames`/`durationMs` para `kind:"video"` nem proíbe `path` e
  `handle` juntos. São folgas de F5/F1.4; documentar ou apertar.

**L8. Cobertura de borda/fuzz é determinística e não roda no CI.** Os fuzz de `tests/limits.rs:102-118` (10 mil) e
  `tests/blob_header.rs:250-279` (20 mil) usam PRNG fixo e não exercitam 64 MiB/512 MiB nem JSON estruturado profundo;
  a sonda desta revisão (300 mil) não achou panic, mas não é gate. Adicionar um alvo `cargo-fuzz` (ou aumentar e
  versionar o corpus) para `decode` e `BlobHeader::decode`, incluindo arrays numéricos com objeto no meio (B1).

**L9. `retryable` é livre e não é conferido contra a tabela de §3.13.** `src/render.rs:912-921` valida só `message`;
  `errors.rs:299-314` já tem `default_retryable()`. Sondado: `{code:"invalid_settings", retryable:true}` é aceito,
  embora a tabela diga `não`. Como `§7.2` chama `retryable` de dica e a UI decide, aceitar não é violação dura; mas o
  campo contraditório pode fazer a UI repetir um job inválido. Decidir: derivar do código (remover do fio) ou validar
  a coerência e documentar as exceções contextuais (`io`).

## 3. Respostas objetivas ao pedido

1. **Envelope 1.2:** `t`, `seq`/`id`/`re` e os 18 `MessageKind` estão completos para o escopo do card; `ack`/`ping`/
   `pong`/`bye`/`error` e `render.job.progress` não exigem `seq`; campo desconhecido é ignorado e some na
   re-serialização. Ressalvas: `frame` (A1) e a definição de “canônico” (L4).
2. **Handshake:** `hello`/`welcome`, negociação por major, `render-scene/1.x`, `check_capability` e os blocos
   `texture`/`web`/`shm` opcionais existem; a ausência é válida (`tests/hello_blocks.rs:178-185`) e a união
   `web`+`shm` é recusada (`:196-205`). Ressalvas: coerência de versão/backend (M6) e `events.subscribe` (M8).
3. **Decodificação:** a ordem é tamanho → tipo (scan acima de 1 MiB) → JSON → profundidade → tipo → limite de controle
   → pixels → settings → payload; o quadro de 64 MiB+1 é recusado antes do parse (14,6 µs) e o manifesto de blob é
   validado antes de reservar. Ressalvas: o pico do `Value`/profundidade (M5) e a reserva antecipada do blob (M2).
4. **Pixels:** a lista inclui `png/jpeg/jpg/webp/image/frame/pixels/bitmap/screenshot` e `data:image/*`, em qualquer
   profundidade de objeto — **exceto** dentro de array iniciado por número (B1, bloqueante) e exceto o falso positivo
   `frame` de progresso (A1).
5. **Erros:** a tabela de `§3.13` está completa em `JobErrorCode` (23 códigos + `Other`), com `default_retryable`
   correto; `bad_request`/`bad_frame`/`invalid_settings`/`unsupported_feature` são emitidos. Ressalvas: `retryable`
   livre (L9), `bad_output`/`unsupported` colapsados em `invalid_settings` (M4) e `unsupported_contract` (L5).
6. **Blob 32 B:** `HSR1`, versão 1, kind 1/2, flags, `seq`, `blobId`, `chunkIndex`/`chunkCount`, `payloadLen` e
   `reserved` batem com §1.4; remontagem em ordem, BLAKE3 no fim e `bad_blob` não fatal estão testados. Ressalvas:
   teto de 32 chunks (M1) e reserva cheia (M2).
7. **Testes/gates:** `fmt`, `clippy -D warnings` e `test` verdes (58); fuzz próprio sem panic; nenhuma fixture de
   `docs/` recusada. O panic/`unwrap` do código de produção não existe (`unwrap` só em `#[cfg(test)]`), e não há
   tipo `wgpu` nem I/O no crate. O que falha é a **cobertura** das invariantes de B1/A1.
8. **Conflito `frame` × progresso de vídeo:** **não está documentado como reservado até F5**. `PROTOCOLO §3.10`
   (l. 743) o apresenta como campo corrente, `JobProgressMsg` o implementa, e não há nota em `DESVIOS.md`/
   `DECISOES-TECNICAS-F1.md`; hoje o próprio crate não decodifica o que serializa. Precisa de decisão explícita
   antes de F5 (A1).

## 4. Veredito

**REPROVADO (1ª revisão).** O bloqueante B1 quebrava uma invariante explícita de T-V1-010/`PROTOCOLO §1.1` e não era
pego pela suíte. Corrigindo B1 e A1 (e, no mínimo, M1–M4), o parecer poderia migrar para **aprovado com ressalvas**.
Nenhum arquivo de código ou spec foi tocado e nenhum commit foi criado.

## 5. Re-revisão 2026-11-21

- **Snapshot:** leitura entre 12:32 e 12:46 (-03), com o working tree em autosaves (`2ed9631a`…); `render-protocol/`
  tem mtime de 12:25–12:31. Nenhum código/spec foi editado nesta re-revisão; as sondas ficaram em
  `/tmp/opencode/f12-probe` e `/tmp/opencode/f12-ts-check.mts` (fora do repo).
- **O que mudou:** `src/envelope.rs`, `src/render.rs`, `src/blob.rs`, `src/hello.rs`, `src/limits.rs`, `src/errors.rs`
  e os quatro arquivos de teste; `packages/plugin-api/src/renderProtocolCodec.ts` também foi ajustado (B1/A1/M3/M4),
  mas há itens que ficaram só no Rust (ver R1/R2).

### 5.1 Evidência executada

| Verificação | Resultado |
|---|---|
| `cargo fmt -p render-protocol --check` (em `crates/render`) | **verde** |
| `cargo clippy -p render-protocol --all-targets -- -D warnings` | **verde** |
| `cargo test -p render-protocol` | **verde: 67 testes** (10 unit + 11 blob_header + 22 decode + 15 hello_blocks + 9 limits), 0 falhas |
| `npx vitest run tests/render/contract packages/plugin-api` | **verde: 8 arquivos, 182 testes**, 0 falhas |
| `node scripts/check-render-contracts.mjs --strict` | **APROVADO**: 0 erro, 1 aviso isento, **0 pendente**, 8 ok |
| Fuzz próprio | 300.000 quadros aleatórios (`decode` + `BlobHeader::decode`) e 100.000 JSONs estruturados (arrays/objetos/`data:image`/`frame`): **0 panics** |
| Sondas de comportamento | B1, A1, M1–M4 e extras abaixo; `scene.snapshot` com blob `u64::MAX` continua `scene_too_large` sem overflow |

### 5.2 Item a item (código, não relatório)

| Item | Estado | Prova |
|---|---|---|
| **B1** arrays mistos/aninhados | **fechado** | `find_image_payload_inner` (`envelope.rs:543-579`) percorre arrays e só pula o escalar numérico; `[0,{png}]`, `[0,{screenshot}]`, `[0,[{bitmap}]]`, `[[0,{image}]]`, `[0,"data:image/…"]`, `[0,1,2,[3,{pixels}]]` → `image_payload_forbidden`; geometria numérica pura continua aceita. Rust `tests/decode.rs:281-300`; TS `renderProtocolCodec.ts:380-398` e `parity.test.ts:296-311` |
| **A1** `frame`/`totalFrames` no progresso | **fechado para `frame`** | `find_image_payload_for_kind` (`envelope.rs:539-541`) só libera `frame` numérico quando `kind == JobProgress` (`:566`); progresso de vídeo decodifica e faz round-trip (`tests/decode.rs:302-323`); `frame` textual, `frame` em `ping` e em `done` continuam recusados. Ver R3 para `totalFrames` fora do progresso |
| **M1** `MAX_CHUNKS` derivado | **fechado no nível manifesto/header** | `MAX_CHUNKS = 512 MiB / 1 B` (`blob.rs:57-65`); manifesto/header de 48 chunks × 4 MiB web validam (`tests/blob_header.rs:193-221`); o limite de 32 não existe mais. Ver R5 para o caminho ponta a ponta |
| **M2** reserva incremental | **fechado** | `BlobReassembler::new` não reserva (`blob.rs:314-327`); `push` reserva só `payload.len()` (`:373`) depois de conferir `total ≤ byteLength`; teste `capacity 0 → 1024` e `< 512 MiB` (`tests/blob_header.rs:223-246`). Ver R4 para o custo de recópia |
| **M3** `skybox.file` relativo | **fechado** | `validate_skybox_file` (`render.rs:457-474`) recusa vazio/espaço, NUL, `/` inicial, `\`, `:` (drive/UNC/esquema) e segmento `..`; exige `.hdr/.exr`. Sondado `/etc/x.hdr`, `../`, `..\`, `hdri/../../x.hdr`, `file:`, `C:\`, `C:`, `\\server`, `""`, `"   "` → `invalid_settings`; `hdri/praca.hdr`, `x.hdr` → OK. Rust `tests/decode.rs:325-350`; TS `parity.test.ts:323-338` |
| **M4** `bad_output`/`unsupported` e `dir` | **fechado** | `OutputSpec::validate_for(profile)` (`render.rs:560-616`): `basename`/`dir` inválido → `bad_output`, web acima do teto → `unsupported`, `dir` obrigatório no desktop; `StillRequest::validate` usa `limits.profile` (`:661`). Sondado: traversal e ausência de `dir` no desktop → `bad_output`; web sem `dir` → OK; web 8192×4096 → `unsupported`. Rust `tests/decode.rs:352-373`; TS `parity.test.ts:340-360` |
| **Extras** | **fechados** | `json_depth_exceeds` não empilha escalares (`limits.rs:203-237`; teste `profundidade_nao_empilha_escalares`); `hello`/`welcome` 1.1 com bloco `render` → `bad_request` (`hello.rs:174-181`, `:527-533`; teste `render_1_2_nao_viaja…`); `downscale:"announced"` no desktop → `bad_request` (`hello.rs:230-236`; teste `desktop_recusa_downscale_announced`); `scene.delta` exige `scene.read` **e** `events.subscribe` (`hello.rs:582-611`; teste `capacidades_bloqueiam_render_sem_concessao`) |

### 5.3 Ressalvas que impedem “aprovado” pleno

**R1 (MÉDIO — paridade TS incompleta).** As três coerções de `hello`/`welcome` acima fecham no Rust, mas **não no
TS**: `decodeRenderFrame`/`validateHelloRender`/`validateWelcomeRender` (`renderProtocolCodec.ts:271-330`, `:418-455`)
não olham o `protocol` do envelope nem o backend. Sondado com `vite-node` no código atual:
`hello` 1.1 + `render` → **OK**, `welcome` 1.1 + `render` → **OK**, `downscale:"announced"` no desktop → **OK**;
no Rust os três são `bad_request`. Não há teste de paridade para esses casos. É exatamente um item “só no Rust/
teste”; fechar em F1.5 (mesma checagem no TS + casos em `parity.test.ts`) antes do gate de paridade.

**R2 (MÉDIO — coerência de backend do `hello` ainda não fechada).** `web` + `gpu.backend:"vulkan"` continua aceito
em Rust e TS (sondado nos dois); `PROTOCOLO §2.1` diz que `web` só aparece no worker WASM. `shm` também não exige
backend desktop. Foi a parte do M6 que não entrou nesta rodada; corrigir com `web ⇒ backend == webgpu` e
`shm ⇒ backend desktop` (ou declarar `gpu` como puramente diagnóstico e retirar a regra do §2.1).

**R3 (BAIXO — `totalFrames` fora do progresso).** O critério literal “`frame`/`totalFrames` só no progresso” não
fecha: `{"t":"ping","totalFrames":150}` é aceito em Rust e TS, porque `totalFrames` nunca esteve em
`IMAGE_KEY_HINT`; só `frame` é chave proibida (`envelope.rs:526`). `totalFrames` textual com `data:image` é pego
pelo scan de valor. Se a intenção é proibir os dois nomes fora do progresso, incluir `totalFrames` na lista com a
mesma exceção numérica e testar `ping.totalFrames` nos dois lados; senão documentar que a regra é só `frame`.

**R4 (BAIXO/MÉDIO — recópia do M2).** A reserva incremental é `try_reserve_exact(payload.len())` a cada chunk
(`blob.rs:373`); para muitos chunks pequenos, o `Vec` pode realocar e copiar o acumulado a cada `push`, com custo
O(n²) em bytes. Não é regressão de memória, mas o teste só envia um chunk. Preferir crescimento geométrico limitado
por `byteLength` (ex.: `max(payload, min(byte_length, capacity*2))`) e um teste de 48/128 chunks com tempo/capacidade.

**R5 (BAIXO — M1 só no manifesto/header).** O teste de 48 chunks valida `BlobManifest::validate` e
`BlobHeader::decode`, não um `scene.snapshot` completo: um blob de 192 MiB web com qualquer JSON de manifesto continua
recusado por `check_scene_total` (`json_len + blob > max_snapshot_bytes`). O limite de total é anterior a esta
correção, mas o cenário “48 chunks de 4 MiB” de ponta a ponta não está provado; usar um blob de 191 MiB ou ajustar a
semântica de total no §1.7.

**R6 (BAIXO — `dir` no web).** `validate_for(Web)` aceita `dir` presente (só exige no desktop), embora `SCHEMAS §2.3`
diga “omitido no web”. Não afeta o desktop; decidir se é erro (`bad_output`) ou campo ignorado.

**R7 (BAIXO — `bad_output` como erro de sessão).** `decode` devolve `ProtocolError{code:"bad_output"}` (novo em
`errors.rs:52-53`), mas `§7.1` lista `bad_output` apenas em `render.job.error`. A borda precisa mapear para
`render.job.error`; hoje isso está só no comentário. Um teste de borda (ou um tipo de erro job-scoped) evitaria
que o host emitisse `error{bad_output}` no fio.

### 5.4 Veredito final

**APROVADO COM RESSALVAS.** Os bloqueantes da 1ª revisão e os itens pedidos (B1, A1, M1–M4 e extras) estão
implementados e verificados no comportamento, não só nos testes; fmt, clippy, 67 testes Rust, 182 testes TS e
`--strict` estão verdes, e as duas fuzzes não encontraram panic. As ressalvas R1/R2 são de contrato/paridade e devem
entrar em F1.5/F1.6 antes dos gates correspondentes; R3–R7 são folgas pequenas. Nenhum código/spec foi editado nesta
re-revisão e nenhum commit foi feito.
