# Arquitetura Rust e protocolo do renderizador (F0.5)

**Task:** F0.5 · **Data:** 2026-11-20 · **Branch:** `feat/render-enscape-like`
**Status:** proposta para o gate F0.7. Nenhum código de produção foi criado ou alterado por esta task.
**Escopo:** workspace Rust, ciclo de vida do backend (desktop e web), fronteira TypeScript/Rust, concorrência,
zero-copy, segurança e orçamentos de performance. Os contratos de dados ficam em
[CONTRATO-CENA.md](CONTRATO-CENA.md) e as mensagens em [PROTOCOLO.md](PROTOCOLO.md).
**Documentos de contexto:** [PLANO-EXECUCAO.md](PLANO-EXECUCAO.md), [BENCHMARK.md](BENCHMARK.md),
[FLUXO.md](FLUXO.md), [UI.md](UI.md), [SCHEMAS.md](SCHEMAS.md) (forma canônica de settings/job),
`enscape-like/INVENTARIO.md`, `enscape-like/SPEC-ATMOSFERA-V2.md` + `enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md`
(**normativas para atmosfera**; a v1 é histórica), `enscape-like/SPEC-CENA-E-CAPTURA.md` (**F0.2 final**, comportamento
de captura).
**Regra de material:** este documento descreve **comportamento e arquitetura**. Nada de código, shader, LUT, textura,
modelo ou binário do Enscape é copiado ou reutilizado.

> **Integra F0.2 final, 2026-11-20.** A `SPEC-CENA-E-CAPTURA.md` foi concluída e é a fonte do **comportamento** de captura.
> Esta revisão ajusta jobs/arquivos para still, panorama e vídeo, encode PNG/EXR/FFmpeg, cancelamento e
> determinismo. **Forma de dados:** [SCHEMAS.md](SCHEMAS.md) §2 (C03). Onde a F0.2 e o protocolo divergirem em forma,
> vale o `SCHEMAS.md`; em comportamento, vale a F0.2.
>
> **Mudanças desta revisão:** §3.9 (saída e jobs), §6.1/§6.3 (threads e zero-copy de vídeo/panorama), §8.1
> (orçamentos F5) e §10 (riscos de FFmpeg/WebCodecs).

Legenda: **[C]** decidido no plano · **[P]** proposta desta task · **[v2]** fora da v1.

---

## 0. Resumo executivo

1. O renderizador é um **workspace Rust próprio** (`crates/render`) com sete crates: `render-core`,
   `render-protocol`, `render-raster`, `render-atmosphere`, `render-post`, `render-service` e `render-wasm`;
   `render-rt` entra na F6/v2. **[P]**
2. `render-core` concentra **dados, matemática, cena, settings e hashing** — sem GPU, sem socket, sem arquivo. É a
   única fonte dos tipos que atravessam a fronteira. **[P]**
3. `render-protocol` é a **única** definição do protocolo no lado Rust; `render-service` (nativo) e `render-wasm`
   (web) são duas cascas finas sobre o mesmo núcleo. **[P]**
4. **Desktop:** sidecar nativo iniciado pelo Tauri, WebSocket em loopback com token HMAC, supervisão por stdout,
   prévia por memória compartilhada + IPC do Tauri. **Web (decisão A):** worker WASM + WebGPU, prévia + still +
   galeria na v1, sem socket/filesystem; vídeo e camadas EXR/IDs web na v2. **[C]**
5. TypeScript fica com **UI, protocolo (envelope/validação), galeria, arquivos e ciclo de vida**; Rust fica com
   **tudo que é quente**. Nada de cena, pixel ou malha por frame no lado TS. **[C]**
6. O protocolo de controle é o **1.1 existente** (`docs/plugins/02-protocolo.md`) com um **perfil aditivo 1.2**
   (blobs binários + jobs `render.still/panorama/video`). O 1.1 continua negociável. **[P]**
7. Segurança: loopback, porta efêmera, `Origin`/`Host` validados, token de 256 bits em arquivo `0600`, sem token em
   `argv`, sem execução de binário pelo web, caminhos de saída em allowlist. **[C]/[P]**
8. Performance é medida com os mesmos números do [BENCHMARK.md](BENCHMARK.md): preview 1080p ≥ 30 fps (alvo 60),
   sync de 1 M triângulos ≤ 1,5 s (pior caso 3 s), still 4K ≤ 20 s (pior caso 60 s), panorama 4096 ≤ 40 s
   (pior caso 120 s), vídeo 1080p30 ≥ 30 fps de encode, VRAM de preview ≤ 512 MB. **No web a régua é própria**
   (`§4.5`): medida separadamente, normalizada por pixels (gate ≥30 fps com escala ≥0,67) e com teto de 2× o pior
   caso desktop; os números acima são só do desktop e não se aplicam ao navegador.

---

## 1. Decisões herdadas e consequências

| Decisão (PLANO §“Decisões congeladas”) | Consequência arquitetural |
|---|---|
| View `render` somente, sem janela separada | O backend **não** cria janela; desktop apresenta no canvas da webview; web usa `OffscreenCanvas`. |
| v1 still + galeria | `render-rt` e o pipeline de panorama/vídeo ficam fora do caminho crítico da v1. |
| Orbit + fly | A câmera é do host; o backend só aplica pose. Sem física/colisão na v1. |
| Materiais read-only + overrides | A cena é imutável no backend; overrides são um mapa separado aplicado no shading. |
| Worker nativo Rust no desktop | Sidecar é processo separado, com supervisão e token. Não é módulo in-process. |
| WASM no web (**decisão A**) | O mesmo núcleo compila para `wasm32-unknown-unknown`; a casca web não tem socket nem filesystem nativo. Web v1: prévia + still + galeria; vídeo/camadas EXR/IDs na v2. |
| Rust para tudo quente | Nenhum passe, malha, textura ou encode em TS. TS só orquestra e apresenta. |

---

## 2. Workspace e crates

### 2.1 Layout proposto

```
crates/
└── render/                      # workspace Cargo próprio (um Cargo.lock)
    ├── Cargo.toml               # [workspace] members = [...]
    ├── render-core/             # lib: cena, settings, math, hash, cache, validação
    ├── render-protocol/         # lib: envelope, mensagens, blobs, erros, limites
    ├── render-raster/           # lib: wgpu, device, GBuffer, sombras, PBR, uploads
    ├── render-atmosphere/       # lib: céu, sol, nuvens, névoa, LUTs
    ├── render-post/             # lib: exposição, tonemap, bloom, grade, encode de imagem
    ├── render-service/          # lib + bin `hestia-renderer`: frame graph, jobs, hosts
    ├── render-wasm/             # cdylib: ABI wasm-bindgen sobre `render-service` (feature web)
    └── render-rt/               # [v2/F6] BVH, raytracing, denoise, upscalers
```

O binário continua se chamando **`hestia-renderer`** para não quebrar `BENCHMARK.md`, scripts e
`docs/plugins/06-validacao-processo-rust.md`. O protótipo atual em `crates/hestia-renderer` é absorvido por
`render-service` na F1; até lá ele permanece como referência do protocolo 1.1. **[P]**

### 2.2 Grafo de dependências

```
                         ┌───────────────┐
                         │ render-core   │  (sem GPU, sem IO, sem rede)
                         └───────┬───────┘
              ┌──────────────────┼──────────────────┬─────────────────┐
              ▼                  ▼                  ▼                 ▼
     ┌────────────────┐  ┌───────────────┐  ┌──────────────┐  ┌──────────────┐
     │render-protocol │  │ render-raster │  │ render-rt    │  │ (futuros)    │
     └───────┬────────┘  └───────┬───────┘  │   [v2]       │  └──────────────┘
             │                   │          └──────┬───────┘
             │           ┌───────┴────────┐         │
             │           ▼                ▼         │
             │   ┌───────────────┐ ┌────────────┐   │
             │   │render-atmosf. │ │render-post │   │
             │   └───────┬───────┘ └─────┬──────┘   │
             │           └───────┬───────┘          │
             ▼                   ▼                  │
          ┌──────────────────────────────────┐      │
          │         render-service           │◄─────┘
          │  frame graph + jobs + hosts      │
          └───────────────┬──────────────────┘
                          ▼
                 ┌─────────────────┐
                 │  render-wasm    │  (feature `web`, sem host nativo)
                 └─────────────────┘
```

Regra de ouro: **as folhas não conhecem o serviço**. `render-raster` não importa `render-atmosphere`; `render-post`
não importa `render-atmosphere`; `render-core` não importa `wgpu`; `render-protocol` não importa `wgpu`.

### 2.3 Responsabilidades

| Crate | Tipo | Contém | Não contém | Depende de |
|---|---|---|---|---|
| `render-core` | lib | `Vec3/Mat4`, câmera, `RenderScene`, `RenderSettings` (tipos), overrides, hash canônico, validação, limites, cache de conteúdo (CPU, LRU), `FrameIndex`, `Seed` | `wgpu`, socket, arquivo, threads, logging | `serde`, `bytemuck`, `thiserror`, `blake3`, `sha2` |
| `render-protocol` | lib | envelope, `hello/welcome`, mensagens `scene.*`, `camera.*`, `render.settings.set`, `render.*`, cabeçalho binário, negociação, códigos de erro, limites | regras de render, GPU, paths | `render-core`, `serde`, `serde_json` |
| `render-raster` | lib | instância/adaptador/device/queue, `GpuContext`, pipeline cache, buffers, texturas, GBuffer, CSM, PBR direto, upload de malha, culling CPU | céu, pós, jobs, protocolo | `render-core`, `wgpu`, `bytemuck` |
| `render-atmosphere` | lib | LUTs de transmitância/inscatter/irradiância, modelo solar, nuvens, cloud shadow, fog/aerial, IBL do céu | tonemap, encode, janela | `render-core`, `render-raster` |
| `render-post` | lib | auto-exposição por histograma, tonemap, bloom, grade, dithering, encode PNG/EXR (e camadas) | céu, cena, protocolo | `render-core`, `render-raster`, `png`, `exr` |
| `render-service` | lib + bin | frame graph, orquestração de passes, estado de cena, jobs still/panorama/vídeo, cancelamento, host nativo (socket, token, logs, arquivos, FFmpeg) e host web (feature) | UI, React, IndexedDB | todos os anteriores, FFmpeg (feature `native`/F5) |
| `render-wasm` | cdylib | ABI `wasm-bindgen`, `postMessage`, `OffscreenCanvas`, tratamento de `device.lost` | socket, filesystem, token | `render-service` (feature `web`) |
| `render-rt` **[v2]** | lib | BVH, traversal, ray queries, GI, RT shadows, denoise, upscalers | UI, protocolo | `render-core`, `render-raster` |

### 2.4 Regras de dependência (verificáveis)

1. `render-core` não pode depender de nenhum outro crate do workspace.
2. `render-protocol` só pode depender de `render-core` (e de crates de serialização).
3. `render-raster`, `render-atmosphere` e `render-post` não podem depender de `render-service`.
4. `render-atmosphere` e `render-post` não podem depender um do outro; compartilham apenas tipos de `render-core`
   e o `GpuContext` de `render-raster`.
5. `render-service` é o único que conhece **todos** os passes e o único que fala com o host.
6. Nenhum tipo de `wgpu` aparece em `render-protocol`; handles de GPU nunca cruzam o protocolo.
7. `render-wasm` não habilita a feature `native` de `render-service`.
8. `render-rt` não é dependência obrigatória da v1; entra por feature `rt` na F6.

**[P]** Um script `scripts/check-render-boundaries.mjs` (F1) deve falhar o CI se essas regras forem violadas,
do mesmo jeito que `scripts/check-boundaries.mjs` já faz para o resto do repositório.

### 2.5 Features

| Crate | Feature | Efeito |
|---|---|---|
| `render-service` | `native` (padrão) | socket, token, arquivos, logs em disco, supervisão |
| `render-service` | `web` | sem `std::net`, sem filesystem; entrada por `postMessage`; saída por handles |
| `render-service` | `rt` **[v2]** | liga `render-rt` no frame graph |
| `render-service` | `ffmpeg` **[F5]** | encode de vídeo nativo (FFmpeg como biblioteca) |
| `render-raster` | `desktop` (padrão) | limites altos (8K, mais VRAM) |
| `render-raster` | `web` | limites conservadores (4K, buffers menores) |
| `render-wasm` | — | sempre `web` + `cdylib` |

`render-service` com `--no-default-features --features web` precisa compilar em `wasm32-unknown-unknown`; esse é o
teste de arquitetura que impede alguém de “puxar” socket para dentro do núcleo. **[P]** O `render-wasm` habilita
`render-service/web` e `render-raster/web` e nunca a feature `native`; `render-post` não tem feature de plataforma
(o encode é o mesmo, só a escrita muda de destino).

### 2.6 Estado atual e migração

Hoje existe `crates/hestia-renderer` com `auth.rs`, `security.rs`, `session.rs`, `state.rs` e `main.rs`: ele já
implementa loopback, `Origin`/`Host`, token HMAC, `hello/welcome`, snapshot/delta, câmera e overrides — mas **não
desenha**. A migração para a F1 é:

1. `state.rs` e a validação de cena → `render-core` (com tipos tipados, não `serde_json::Value`).
2. `session.rs`, `auth.rs`, `security.rs`, `main.rs` → `render-service` (host nativo).
3. `render-protocol` nasce dos tipos de `packages/plugin-api/src/protocol.ts` e `scene.ts`, com teste de paridade.
4. `render-raster`/`atmosphere`/`post` entram como crates novos, sem tocar no protocolo.
5. O diretório antigo só é removido quando o binário novo passar os mesmos testes de integração.

---

## 3. Desktop (sidecar nativo)

### 3.1 Empacotamento

- Tauri v2, binário empacotado como **`externalBin`** (`bundle.externalBin: ["binaries/hestia-renderer"]`), ao lado
  de `apps/web/dist`. **[P]**
- O binário é **nosso**, compilado na mesma versão do app; não há download, `PATH`, nem execução arbitrária.
- Shaders WGSL são embutidos no binário (`include_str!`) para não haver assets soltos nem drift entre app e
  sidecar. LUTs e ruído procedural são **gerados** em runtime; o cache fica em `app_cache_dir/hestia-renderer/`.
- O sidecar **não** abre janela, não cria ícone e não registra protocolo de URL. Ele só escuta loopback e desenha
  offscreen.
- **FFmpeg** (vídeo, F5) é dependência oficial do Hestia, compilada/linkada como biblioteca em build LGPL (sem
  componentes GPL/nonfree), com avisos de licença no `NOTICE`. Nunca copiar `avcodec-*.dll`/FFmpeg do Enscape. **[P]**

### 3.2 Ciclo de vida

```
[view render aberta]
  → app define --token-file (o sidecar gera o token na primeira execução)
  → spawn sidecar (porta efêmera, token-file, log-file, shm)
  → sidecar imprime {"t":"ready", port, pid, protocol, version}
  → app lê o arquivo de token (mesmo usuário) para o pareamento
  → app conecta ws://127.0.0.1:<port>
  → hello → auth → auth.ok → welcome
  → scene.snapshot → primeira imagem → preview
[view fechada]
  → bye → espera 2 s → terminate → kill após 5 s → remove shm
```

| Evento | Ação |
|---|---|
| Primeira preparação | Sobe o processo sob demanda (nunca no boot do app). |
| Fechar a view | `bye`, encerra o processo e libera a GPU; não mantém “morno” na v1 (FLUXO §3.6). |
| Reabrir | Processo novo; cache de LUTs/ruído em disco acelera o boot. |
| App fecha/Ctrl+C | `Drop` do supervisor mata o processo; o sidecar detecta `--parent-pid` e sai sozinho. **[P]** |
| Atualização do app | Sidecar e app na mesma versão; incompatível = `error` antes da cena. |

### 3.3 Argumentos e canal de supervisão

O CLI existente (`--port`, `--state-file`, `--control-stdin`, `--allow-origin`, `--require-token`,
`--no-require-token`, `--token-file`, `--lock-seconds`) é preservado. A F1 acrescenta:

| Argumento | Uso |
|---|---|
| `--port 0` | Porta efêmera (padrão em produção); o Tauri descobre a porta pelo `ready`. |
| `--parent-pid <pid>` | Encerra se o pai morrer (evita órfão). |
| `--log-file <path>` | JSONL de log; rotação por tamanho. |
| `--log-level <error\|warn\|info\|debug\|trace>` | Também aceita `RUST_LOG`. |
| `--preview-shm <name>` | Nome do segmento de prévia (criado pelo app). **[P]** |
| `--headless` | Sem prévia; só jobs (benchmark/F4). |
| `--bench` | Modo benchmark do BENCHMARK §3.1. |
| `--scene-file <path>` | Cena procedural/JSON para benchmark headless. |
| `--max-frame-mb <n>` | Limite de quadro (testes de robustez). |

`stdout` é **canal de supervisão**, não protocolo de cena: uma linha JSON por evento
(`ready`, `log`, `fatal`, `stats`). O protocolo real é o WebSocket. `stderr` é capturado para diagnóstico.

### 3.4 Socket de controle

- WebSocket em `127.0.0.1`, porta efêmera (1024–65535). `0.0.0.0` e interfaces externas são proibidos.
- O **plugin é o servidor** e fala primeiro (`hello`), como no protocolo 1.1. O app é o cliente.
- Uma conexão por vez. Reconexão com recuo 1, 2, 4, 8, 15 s (já especificado no 1.1).
- Texto JSON para controle; binário apenas para blobs de cena e, no fallback, prévia (PROTOCOLO §1).
- `Host` e `Origin` são conferidos no handshake; a allowlist padrão inclui a origem do app Tauri e o dev server.
- Heartbeat de 5 s; silêncio > 2,5× = `heartbeat_timeout`.

### 3.5 Token

- 256 bits aleatórios, 64 caracteres hex, arquivo `app_config_dir/hestia-renderer/token` com permissão `0600`
  (Windows: ACL do usuário). O **sidecar** gera na primeira execução (e emite `token_created`); o **app** lê o
  mesmo arquivo para calcular a prova HMAC. **[C]**
- O token **nunca** trafega e **nunca** vai em `argv` (argv é visível em `ps`); vai por `--token-file`.
- No desktop, o shell Tauri lê o arquivo e entrega o token ao protocolo TS por um comando interno; **não** usa
  `localStorage` para o sidecar nativo. No web não há token.
- Pareamento: HMAC-SHA256 sobre dois nonces (`hestia-host|…`, `hestia-plugin|…`), comparação em tempo constante,
  3 falhas = bloqueio de 10 s (já implementado em `crates/hestia-renderer/src/auth.rs`).
- Rotação manual na v2; cofre do sistema é **[v2]** (hoje o desktop não tem comando de cofre).
- Token nunca é logado; se o usuário apagar o arquivo, o app reinicia o sidecar e ele gera outro.

### 3.6 Logs

- JSONL, um objeto por linha: `ts`, `level`, `target`, `span`, `msg`, `pid`, `sessionId`, `jobId`, `frameId`.
- Rotação: 10 MB × 5 arquivos, em `app_log_dir/hestia-renderer/`.
- **Proibido logar**: pixels, buffers de cena, conteúdo de materiais, token, caminho absoluto do projeto em
  telemetria. Caminhos de saída podem aparecer em log local de job (necessário para suporte), com nível `info`.
- Nível padrão `info`; `debug` liga spans de frame e passes; `trace` só em diagnóstico manual.
- `stderr` do processo vai para `sidecar.stderr.log` (últimas 200 linhas anexadas ao erro da UI).

### 3.7 Crash e reinício

| Situação | Comportamento |
|---|---|
| Saída limpa (`bye`/código 0) | Sem reinício. |
| Crash na preparação | **Uma** tentativa automática; se falhar de novo em < 60 s, `error` de sessão. |
| Crash durante preview | Uma tentativa; ao reconectar, `hello.resume` com `lastRevision`; se não casar, snapshot. |
| Crash durante job | Job vira `error backend_lost` (sintetizado pelo host); parciais removidos na próxima abertura. |
| Crash loop (2 em 60 s) | Sem reinício; UI mostra diagnóstico + “Tentar de novo” manual. |
| GPU perdida (`device.lost`) | Tenta recriar device uma vez; se persistir, `error gpu_lost` (não reinicia o processo). |

O supervisor guarda as últimas 200 linhas de `stderr` e o código de saída para o relatório de erro. Backoff entre
tentativas: 0,5 s e 2 s. **[P]**

### 3.8 Canal de prévia do desktop (fora do protocolo de cena)

O sidecar desenha offscreen; a webview precisa ver o frame. A v1 usa **memória compartilhada + IPC do Tauri**:

```
sidecar (render) → shm ring (3 slots) → comando Tauri `render_preview_frame` → ArrayBuffer → WebGPU/Canvas
```

- **Escopo:** o shm transporta **só frames de prévia**. Cena, câmera, settings, jobs, progresso, `stats` e logs
  continuam exclusivamente no WebSocket (`§6.4`); still/panorama/vídeo continuam em arquivo (`§3.9`).
- Nome do segmento: `hestia-render-preview-<pid>-<nonce>` (nonce de 128 bits); criado pelo **app** e passado ao
  sidecar por variável de ambiente (`HESTIA_PREVIEW_SHM`), **nunca** por `argv` (visível em `ps`; `§7.2` #4).
  O backend recusa nome que não seja o esperado: nada de nome vindo de mensagem. Permissão `0600`/DACL só-dono.
  Tamanho **fixo por sessão**: `3 × (w × h × 4) + 3 × header` (1080p = 23,7 MiB + headers); mudar a resolução da
  prévia exige segmento novo (v1: restart do sidecar; redimensionar a quente é **[v2]**).
- Cabeçalho de slot: `magic "HSPV"`, `version u8`, `width u32`, `height u32`, `stride u32`, `format u8`
  (`RGBA8`/`BGRA8`), `colorSpace u8` (`srgb`/`linear`), `frameId u64`, `timestampNs u64`, `flags u16`,
  `writeSeq u32` (seqlock), `reserved`.
- `stride = ceil(width × 4 / 256) × 256` — múltiplo de **256** para o consumidor poder usar
  `copyBufferToTexture` (que exige `bytesPerRow` alinhado) além de `writeTexture`. 1920×4 = 7680 (sem padding);
  1366×4 = 5464 → 5632. O `stride` do cabeçalho é validado contra essa fórmula antes do `mmap`.
- O sidecar escreve no slot livre com `writeSeq` **ímpar**, grava pixels/header, fecha com `writeSeq` **par** e
  publica `frameId` (`Release`). O app lê `writeSeq` antes/depois e descarta o slot se ímpar ou mudou; usa o
  **último** `frameId` e ignora os intermediários (*latest-wins*). Não há fila nem ack: prévia atrasada é prévia
  perdida. Frame descartado incrementa `preview_tearing` em `stats` e não derruba a sessão.
- O comando Tauri devolve `tauri::ipc::Response` com bytes crus (sem base64/JSON). A UI compara `frameId` e só
  reenvia ao canvas quando mudou.
- **Unlink:** o **escritor (sidecar)** dá `unlink` no nome após o **primeiro frame publicado** (POSIX mantém o
  mapeamento válido). A decisão de dono é a da revisão F1.9 (MÉDIO-1): com a ponte `DV-37`, o sidecar pode ser o
  criador, e é ele que sabe que o 1º frame existiu; o app que criou apenas mantém o handle. O leitor tem de
  anexar **antes** do primeiro `publish` (o supervisor garante a ordem). Resultado: não fica segmento órfão em
  `/dev/shm`, mesmo com crash; no Windows o named mapping morre com o último handle. Sem mensagem nova de
  protocolo: o sinal de attach é o primeiro frame com `frameId` válido.
- **Cabeçalho:** 256 B por slot (`HEADER_BYTES`), não ~40 B: o slot e o `stride` ficam múltiplos de 256 e os
  bytes restantes são reserva até a v2; os offsets dos campos são o contrato com `channel.ts`.
- Fallback: se o shm não estiver disponível (ex.: navegador comum + sidecar externo), a prévia usa quadros
  binários no WebSocket (PROTOCOLO §1.4; formato em `§6.5`). O caminho é escolhido no `welcome`
  (`preview: "shm"|"ws"|"none"`).
- **Gatilhos explícitos de fallback:** vira `ws` se a criação do segmento falhar; se o primeiro frame não for
  publicado em **2 s**; se header/tamanho divergirem; se houver **≥3 frames rasgados em 5 s**; ou com
  `HESTIA_PREVIEW=ws` (debug). `none` é headless. O caminho e o motivo ficam em `welcome.render.preview` e em
  `stats.preview_fallback` (`"shm_invalid"` quando o segmento é recusado).
- **Apresentação não é render:** a webview do desktop pode não ter WebGPU (ex.: WebKitGTK). Nesse caso, o canvas
  apresenta o buffer por WebGL2 ou Canvas2D (`putImageData`) — só upload/desenho, sem passes de render. O render
  continua no sidecar nativo; WebGPU só é pré-requisito do renderer **WASM** no web.
- **[v2]** interop de memória de GPU (D3D12/Vulkan external memory → WebGPU) para eliminar o readback; hoje a
  WebGPU não expõe import de textura externa de forma portátil. Até lá, o custo é 1 readback + 1 cópia + 1 upload
  por frame, medido no F1.

**Regra de manter ou reverter (medida, não dogmática) [P]:** o spike do início da F1 compara A (shm) × C (WebSocket
binário) na mesma máquina, 1080p, 120 frames, 5 warm-ups descartados. **Mantém-se o shm** se o `p95` de entrega
(`readback → presente no canvas`) for **≤ 0,75 × o p95 do WS** (≥ 25 % melhor) **e** o custo de CPU do **mecanismo**
for **≤ 0,25 core** (com **pipeline total ≤1,0 core**; `DV-68`, ratificado em 2026-11-21). **Reverte-se para C** se qualquer um falhar, ou se aparecer defeito bloqueante de classe "frame
rasgado", "segmento órfão" ou "permissão negada" sem correção simples — reverter é barato, porque o `welcome` já
anuncia `preview: "ws"` e a UI não muda. Critério medido: F1-S2 (`DECISOES-TECNICAS-F1 §3.6`).

### 3.9 Jobs, encode e arquivos (F0.2 final)

O sidecar executa três tipos de job, **um por instância**, com a mesma máquina de estados e o mesmo contrato de
arquivo (PROTOCOLO §5):

| Job | O que faz | Encode | Saída |
|---|---|---|---|
| **Still** | re-renderiza a cena na resolução/qualidade `capture`; não é screenshot/upscale | PNG 8-bit sRGB + ICC; EXR half/float linear; camadas **v2** (v1 recusa `layers` não vazio) | `.png`, `.exr`; camadas/JSON só na v2 |
| **Panorama** (F5) | 6 faces de cubemap (12 estéreo), normaliza e costura equiretangular 2:1 | PNG/EXR | `pano.png`/`pano.exr`, 2048/4096 de largura |
| **Vídeo** (F5) | avalia a spline em `t=frame/fps`, renderiza cada frame, lê por PBO, codifica em streaming | FFmpeg (H.264/HEVC) no sidecar nativo | `.mp4`/`.mov`, bitrate Email…Lossless |

Regras de arquitetura:

- **Captura re-renderiza.** Still/panorama/vídeo alocam o alvo no tamanho pedido e refazem a cena; o preview pode
  usar `previewScale`/upscale, a captura não (F0.2 §2.3, R1). O job nunca lê o framebuffer do canvas.
- **Encode:** `render-post` codifica PNG/EXR (libpng/OpenEXR ou crates equivalentes); o host nativo chama FFmpeg
  **como biblioteca** para vídeo, sem shell, com codec/bitrate em allowlist. Nada de binário/asset do Enscape;
  FFmpeg é dependência oficial do Hestia (ver §10, licença).
- **Vídeo sem frames em disco:** GPU → PBO → encoder → container `.part`; no máximo um frame em voo (ou um
  pequeno ring), sem materializar a sequência (F0.2 §4).
- **Escrita atômica:** `<nome>.part` → `fsync` → `rename`; vídeo fecha o container antes do rename; camadas e JSON
  entram no mesmo `done`; nunca sobrescreve sem confirmação.
- **Cancelamento:** para de submeter trabalho em ≤ 100 ms, aborta o encoder/faces, remove `.part` e frames
  temporários; responde `render.job.error{cancelled}`. Nada parcial entra em `outputs[]` (F0.2 §5.4).
- **Determinismo:** `seed` fixa, `frameIndex=0` no still, sem TAA/upscaler na captura, exposição automática
  desligada ou fixa por job de vídeo; mesmo `t` ⇒ mesmo frame (F0.2 R5). Cross-GPU não é byte-a-byte.
- **Headless:** `--headless` não abre prévia; o job grava direto e reporta `outputs[]`. É o modo do benchmark.
- **Caminhos:** `output.dir` sob raiz permitida (projeto, `Renderizacoes`, pasta escolhida, temp do app),
  canonicalizado, sem `..`/symlink; o sidecar não abre diálogo, não “revela” e não baixa.
- **Nada de pixels no protocolo:** só caminho/handle + metadados + hash; a única exceção é a prévia (canal
  separado, §3.8).
- O job **não altera a cena, a câmera da sessão nem `Project.render`**; só lê a tupla pinada
  `(sceneRevision, camera, settings)` e grava arquivos (CONTRATO-CENA §4.7).

---

## 4. Web (worker WASM)

### 4.1 Worker

- `render.worker.ts` cria o worker (`type: 'module'`), transfere o `OffscreenCanvas` e inicializa o módulo
  `render-wasm` (`wasm-bindgen`). **[P]**
- O worker é o “plugin”: recebe os mesmos envelopes do protocolo por `postMessage` (sem WebSocket) e responde
  `hello/welcome` logicamente. O transporte é um `MessagePort`, mas o contrato é o mesmo (PROTOCOLO §1.2).
- Nada de DOM no worker; entrada de arquivo vem por `File`/`ArrayBuffer` transferido; saída de still (e de
  panorama/vídeo na v2) vai para OPFS/File System Access ou download.
- `device.lost` é tratado no worker: tenta recriar uma vez; se falhar, manda `render.job.error{gpu_lost}` e a UI mostra
  o estado “Renderizador web (WASM)”.

### 4.2 WebGPU/WGSL

- `wgpu` com backend `BROWSER_WEBGPU`; shaders em **WGSL** (não GLSL/SPIR-V). Nada de WebGL2 no renderer.
- Sem `shaderc`, sem `spirv-cross`, sem `naga` em runtime além do que o `wgpu` já faz para validar WGSL.
- Recursos: `timestamp-query` é opcional (se o adaptador não tiver, o profiling cai para CPU); `shader-f16` não é
  pré-requisito; `subgroups` não é usado na v1.
- Limites conservadores: textura ≤ **`min(teto do preset, 4096, adapter.limits.maxTextureDimension2D)`** (o efetivo
  anunciado no `hello`, não a constante), buffer ≤ 256 MB (default da WebGPU), 1 fila, sem `push constants` (usar
  uniform buffer), sem `storage` em vertex stage quando o adaptador não permitir.

### 4.3 Limitações e o que muda

| Item | Desktop | Web v1 (decisão A) |
|---|---|---|
| Still máximo | 8192 px/lado, 64 MP (aviso > 32 MP) | 4096 px/lado, 32 MP |
| Memória de cena | limitada pela VRAM/RAM | limitada pelo wasm32 + heap do browser |
| Threads | várias | uma (sem `SharedArrayBuffer` garantido) |
| Filesystem | direto | OPFS/File System Access/download |
| Token/socket | sim | não (mesma origem) |
| Vídeo | FFmpeg nativo (H.264/HEVC) na F5 | **v2** via WebCodecs/MediaRecorder |
| Panorama | F5 | **v2** |
| Camadas EXR/IDs | contrato 1.2; UI v1 desabilita (F0.2) | **v2**; no v1 web, still em PNG/alpha |
| Denoise/RT | F6 | não na v1 |
| Determinismo | mesmo GPU/driver | mesmo browser/GPU; não é byte-a-byte contra o desktop |

- Web nunca recebe caminho absoluto, nunca executa binário e nunca abre socket. Se o navegador não tiver WebGPU,
  a view `render` fica **indisponível** com motivo claro (`unsupported`), não cai para WebGL2.
- LUTs/ruído no web são gerados no boot do worker (custo único); cache em OPFS/IndexedDB é **[v2]** e não é
  pré-requisito da v1. Sem cache, o primeiro frame depois de abrir a view paga a geração.
- Fallback CPU/WebGL2 é **[v2]** e não faz parte do contrato; a v1 web exige WebGPU.

### 4.4 Decisão A (2026-11-20): desktop sidecar + web WASM

**Aprovado pelo dono:** o desktop usa **sidecar nativo**; o web usa **worker WASM + WebGPU**. O web é alvo da
**v1** para **prévia + still + galeria**, com a mesma cena/settings e a mesma referência de still, mas com a
qualidade ajustada à GPU do navegador. Não há “desktop-only” como fallback de escopo.

| Item | Web v1 | Web v2 |
|---|---|---|
| Prévia | sim (WASM/WebGPU, `OffscreenCanvas`) | — |
| Still | sim, até **4096 px/lado e 32 MP** | — |
| Galeria | sim (IndexedDB + OPFS/File System Access/download) | — |
| Vídeo | não | sim (WebCodecs/MediaRecorder) |
| Panorama | não | sim (F5) |
| Camadas EXR/IDs | não; still em PNG/alpha | sim |
| Socket/filesystem | não; `postMessage` + OPFS/File System Access | — |

Limites e regras:

- **Sem socket e sem filesystem nativo:** o web não inicia processo, não fala WebSocket e não recebe caminho absoluto;
  entrada por `File`/`ArrayBuffer`, saída por handle OPFS/File System Access ou download.
- **WebGPU é pré-requisito** do renderer web. Sem WebGPU, a view fica indisponível com motivo claro
  (`unsupported`); não há fallback WebGL2/CPU na v1.
- **Qualidade por GPU:** a prévia reduz resolução/amostras conforme o adaptador; o still web mantém a referência
  de imagem, mas com teto de 4096/32 MP. Performance web é medida separadamente (BENCHMARK §5).
- **Vídeo/camadas v2:** `render.video.request` e `output.layers` EXR/IDs existem no contrato 1.2, mas a
  implementação web só entra na v2; no desktop seguem F5/F0.2.
- **Falha de desempenho** não muda o alvo: a resposta é baixar qualidade/resolução no web, não remover o web.

### 4.5 Orçamento web e textura web (`D-WEB-BUDGETS` = B; `D-TEXTURA-WEB` = A v1)

**Orçamento próprio, medido separado, normalizado por pixels.** O web **não** herda a régua de desktop do `§8.1`;
ele tem a sua, medida separadamente (BENCHMARK §5.1, nota web) e normalizada por pixels — porque o web controla
pixels, uma thread e `wasm32`, não a GPU do usuário.

| Item | Web v1 | Status |
|---|---|---|
| Canvas de prévia | **1920×1080**, DPR fixado em **1,0** | gate |
| Escala interna | adaptativa em **[0,5; 1,0]** (`stats.previewScale`) | gate |
| fps / frame time | **≥30 fps com escala ≥0,67**; alvo 60 a 1,0; **p95 ≤33,3 ms** na escala efetiva | gate |
| Teto relativo | nenhum item pior que **2× o pior caso desktop** equivalente | regra |
| TTF após sync | ≤2,0 s alvo / ≤3,0 s gate | gate |
| Sync snapshot 1 M tri | ≤3,0 s alvo / ≤6,0 s gate (2×) | alvo |
| Still 4K `capture` | ≤120 s alvo (2×); duro = `deadlineMs` (default 300 s) | gate |
| Working set de GPU | ≤**256 MiB** alvo / ≤**384 MiB** gate (contadores do renderer) | gate |
| Memória da aba | ≤300 MiB ocioso / ≤600 MiB pico | alvo |
| Still máximo | **4096 px/lado, 32 MP**; acima = `unsupported` | gate (contratual) |
| CPU no preview | ≤1 core (thread única) | alvo |

- **Memória é autoimposta.** WebGPU não informa VRAM: o teto é verificado por `texture_bytes`, `target_bytes` e
  `preview_bytes`, com `device.lost` como único sinal externo. Estourar o teto aciona LRU/`base_mip`; nunca
  `device.lost` por escolha nossa.
- **Degraus de fallback, nesta ordem:** (1) reduzir a **escala interna** 1,0 → 0,75 → 0,67 → 0,5 mantendo o canvas;
  (2) aplicar o preset de prévia **`draft`** (SCHEMAS §3.2); (3) travar **`quality.maxFps = 30`** (campo existente);
  (4) se ainda assim não sustentar (ou still acima de 4096/32 MP), **erro claro** (`unsupported` com detalhe).
  **Nunca** trocar para WebGL2/CPU. Nada disso cria campo novo em `settings`; a escala efetiva e o preset efetivo
  vão em `stats` (aditivo).
- **Medição:** `requestAnimationFrame` + `performance.now()` no worker (5 warm-ups, 10 runs, mediana e p95);
  `timestamp-query` só se o adaptador tiver, senão tempo de CPU do submit — nunca fingir timestamp de GPU.
  Critérios: F1-W1…W6 (`DECISOES-TECNICAS-F1 §1.7`); adaptador web de referência é um slot nomeado, preenchido na
  primeira medição e versionado em `tests/render/benchmark/baselines/`.

**Textura web na v1 = RGBA8 + mips, sem compressão.**

| Item | Regra |
|---|---|
| Formato | cor/emissivo `rgba8unorm-srgb`; normal/roughness/metalness/máscara `rgba8unorm`; `rgba32float` proibido como material; HDR/IBL de material fora da v1 web |
| Entrada | **PNG/JPEG** apenas (allowlist do contrato v1); `image/ktx2`/WebP continuam **v2** |
| Mips | gerados no upload (box), cadeia completa `floor(log2(max(w,h))) + 1`; NPOT aceito |
| Decode | no **worker**, nunca na main thread; **≤2 uploads por frame**; o 1º frame usa o `color` do material como placeholder e não espera textura |
| Cache | por **`texture.id + hash`** em memória: dois ids com o mesmo hash compartilham uma textura de GPU |
| Fora da v1 | **KTX2/Basis, BC/ETC2/ASTC e cache OPFS** — nenhum é pré-requisito |
| Limite efetivo | `min(teto do preset, 4096, maxTextureDimension2D)`, **anunciado no `hello`** (`render.texture.maxDimension` = `render.limits.maxTextureDim`) |
| Acima do efetivo | **downscale anunciado** (uma vez por hash) + aviso na UI; registro em `stats.textures.downscaled[] = {id, hash, from, to}`; o `hash` dos bytes **não** muda. Desktop acima do efetivo (`min(8.192, maxTextureDimension2D)`) continua `asset_too_large` |

- **Gatilhos de v2** (KTX2/Basis e OPFS só entram com medição registrada): (a) working set de textura > 256 MiB;
  (b) decode/upload > 25 % do orçamento de TTF; (c) projeto de referência > 200 texturas distintas; ou (d) mobile na
  v1. Ordem: híbrido (catálogo em KTX2) → KTX2 pleno, nunca "KTX2 direto". Critérios: F1-T1…T7
  (`DECISOES-TECNICAS-F1 §2.7`).
- **Fonte normativa da política de textura:** `CONTRATO-CENA §7.1.1` (registrada na F0.44). Desktop:
  `min(8.192, maxTextureDimension2D)` com `asset_too_large` acima do efetivo; web: `min(teto do preset, 4.096,
  maxTextureDimension2D)` com **downscale anunciado** — os mesmos números das tabelas desta seção, que permanecem
  como orçamento web. Esta seção segue como a **referência técnica** do limite efetivo, do downscale e de
  `stats.textures.downscaled[]` (é o que `§7.1.1` cita); o `hash` e o `mime` dos bytes não mudam em nenhum dos dois
  casos.

---

## 5. Fronteira TypeScript/Rust

### 5.1 O que fica em TypeScript

| Área | Responsabilidade |
|---|---|
| UI | view `render`, painel de settings, HUD, safe frame, progresso, galeria (React) |
| Protocolo | envelope, `encode`/`decode`, validação de forma, negociação de versão, capacidades |
| Transporte | WebSocket (desktop) / `MessagePort` (web), reconexão, heartbeat, ack |
| Ciclo de vida | supervisor do sidecar, spawn/kill, leitura do `ready`, retry, logs na UI |
| Projeto | store, undo/redo, `Project.render`, persistência, migração |
| Galeria | IndexedDB, metadados, miniaturas, filtros, exclusão |
| Arquivos | diálogos, pasta de destino, “revelar”, download (web), File System Access |
| i18n | rótulos, mensagens de erro, estados |

### 5.2 O que fica em Rust

Tudo que roda por frame ou por job: ingestão/validação de cena, hash, upload de malha/textura, BVH **[v2]**, passes
de raster, sombras, atmosfera, névoa, exposição, tonemap, encode PNG/EXR, escrita de arquivo (desktop), estado do
job, progresso, cancelamento, métricas e logs do backend.

### 5.3 Proibido no hot path

1. `JSON.stringify`/`JSON.parse` de malha, textura ou cena por frame.
2. `setState`/render de React por frame de prévia; a prévia é canvas, não árvore React.
3. Base64, `data:` URL ou string hexadecimal para pixel/geometria.
4. `structuredClone`, `Array.from`, spread ou `map` sobre arrays de vértices.
5. IPC síncrono ou `await` no laço de frame; nada de bloquear o render thread.
6. Alocação de buffers novos por frame; reutilizar (ring de prévia, staging belt).
7. `console.log` por frame; log é amostrado e no backend.
8. `f64` em WGSL (não existe); matemática de cena em `f32` com atenção a precisão perto da origem.
9. `HashMap` com iteração não determinística no caminho de render; usar índices estáveis.
10. Decodificar textura na main thread; decode é do backend/worker.

### 5.4 Contratos compartilhados e paridade

- `render-protocol` (Rust) e `packages/plugin-api/src/protocol.ts`/`scene.ts` (TS) são **duas implementações do
  mesmo contrato**. A paridade é garantida por fixtures JSON compartilhadas em `tests/render/contract/` (F1):
  cada fixture é decodificada pelos dois lados e o resultado é comparado.
- O TS é dono do **envelope** e da negociação; o Rust **revalida** tudo e nunca confia no host. Mensagem inválida
  do host vira `bad_request`, não panic.
- Tipos de settings vêm de `docs/render/SCHEMAS.md §1` (camelCase no fio; snake_case interno) e do `FLUXO`; o Rust
  não inventa campo que a UI não conhece. Campo novo é aditivo e ignorado por quem não conhece (PROTOCOLO §9).
- Os fixtures de `docs/render/fixtures/` são a base do teste de paridade; na F1 eles são copiados para
  `tests/render/contract/fixtures/` e decodificados pelos dois lados (C22).
- O `hello` da F1 tem fixture com os blocos `texture`/`web`/`shm` **e** fixture sem eles: a ausência é válida
  (aditivo) e o host 1.2 não pode exigir campo novo de plugin antigo.

---

## 6. Concorrência, zero-copy e formato de frame

### 6.1 Threads (desktop)

| Thread | Dono | Faz | Não faz |
|---|---|---|---|
| `control` | `render-service` | accept, handshake, leitura/escrita WS, heartbeat, ack | desenhar, bloquear em GPU |
| `render` | `render-raster` | frame graph, submit, present/readback, timestamps | parse de JSON grande, IO de disco |
| `ingest` | `render-service` | validação de cena, hash, staging de malha/textura | submit de GPU (entrega via canal) |
| `io` | `render-service` | decode de textura, escrita de PNG/EXR, `fsync` | tocar em estado de cena |
| `encode` | `render-service` | FFmpeg (vídeo), PNG/EXR de camadas, mux/finalize | bloquear o render thread |
| `job` | `render-service` | máquina de estados de still/panorama/vídeo, progresso, cancelamento | rodar em paralelo com preview |
| `log` | `render-service` | JSONL, rotação | bloquear o render |

- Canais **bounded** (`crossbeam-channel`), tamanho pequeno (ex.: 8–64). Produtor nunca bloqueia o render thread:
  se o canal de log enche, descarta amostra (com contador), não o frame.
- O device `wgpu` é compartilhado; o **submit** é serializado no render thread. Não há duas filas na v1.
- Durante um job, a prévia é pausada (FLUXO §3.3); o job usa o mesmo device/render thread. O **encoder de vídeo**
  roda em `encode` com um ring pequeno de frames; o render thread não espera o FFmpeg.
- Panorama reusa o frame graph do still por face; a costura roda em `encode`/GPU e não bloqueia o render thread.
- `render-wasm` não tem threads na v1: um único event loop, `requestAnimationFrame` para preview, job em
  `async` com `yield` entre tiles/frames para não travar a aba.

### 6.2 Assíncrono

- **Sem Tokio na v1.** Uma conexão WS, poucos jobs e IO simples não justificam runtime assíncrono; `std::thread` +
  `recv_timeout` é mais previsível e já é o que o protótipo usa. **[P]**
- Se a F5 (panorama/vídeo) ou o host web exigirem muita concorrência, Tokio entra como feature interna de
  `render-service`, sem mudar o protocolo.
- Timeouts são explícitos: handshake 5 s, ack 5 s (120 s para cena com blobs), job 5 min (still/panorama) e
  15 min (vídeo, configurável), cancelamento 500 ms para parar, 2 s para `bye`.

### 6.3 Zero-copy (o que dá e o que não dá)

| Dado | Caminho | Cópias |
|---|---|---|
| Malha (blob binário) | WS binário → `Vec<u8>`/`Arc<[u8]>` → `Queue::write_buffer` | 1 cópia para o buffer de staging/GPU (inevitável no `wgpu`) |
| Textura | arquivo → decode (worker) → `Queue::write_texture` | 1 decode + 1 upload; cache por hash |
| Câmera | JSON pequeno → uniform buffer | 1 escrita pequena por update |
| Prévia desktop | textura GPU → readback → shm → IPC → upload WebGPU | 2 cópias + 1 readback (medido; v2 elimina) |
| Prévia web | textura GPU → `OffscreenCanvas` | 0 cópias de CPU |
| Still | GPU → readback → encode → arquivo | 1 readback + encode; nunca passa pelo protocolo |
| Panorama | GPU (6/12 faces) → costura → readback → arquivo | faces em GPU + 1 readback/costura; nunca passa pelo protocolo |
| Vídeo | GPU → PBO → ring → FFmpeg → `.mp4.part` | 1 readback/frame + encode; sem todos os frames em disco |

- `bytemuck::cast_slice` para `f32`/`u32`; alinhamento de 4 bytes; nenhuma conversão por vértice no CPU.
- Buffers são reutilizados por frame (staging belt, ring de prévia); `Vec::with_capacity` e `clear()` em vez de
  realocar.
- Não há “zero-copy” real entre processos sem memória compartilhada; o protocolo é explícito sobre onde a cópia
  acontece para não prometer o que não entrega.

### 6.4 Memória compartilhada vs WebSocket

| Critério | WebSocket (loopback) | Shared memory + IPC |
|---|---|---|
| Latência de controle | baixa (ms) | não se aplica (controle fica no WS) |
| Throughput de prévia | ~250 MB/s a 1080p30 RGBA, com framing e cópia | alto; cópia só no IPC para o JS |
| Portabilidade | qualquer runtime, inclusive web | depende de SO (POSIX shm / Win32 mapping) |
| Complexidade | baixa (já existe) | média (nome, permissão, seqlock, limpeza) |
| Segurança | token + Origin | permissão do SO + nome não adivinhável |
| Depuração | excelente (texto/binário visível) | pior (fora do fio) |
| Uso na v1 | controle, cena, fallback de prévia | prévia no desktop |

**Decisão [P]:** controle e cena sempre por WebSocket; prévia no desktop por shm + IPC; prévia no web direto no
canvas. O shm carrega **só** frames de prévia — câmera, settings, `scene.snapshot/delta`, jobs e logs nunca passam
por ele (`§3.8`). O fallback WS para prévia existe para navegador comum e para testes, mas não é o caminho de
produção. O F1 mede o custo real do readback+IPC (A×C, mesma máquina): mantém-se o shm com `p95` de entrega
≤ 0,75 × o do WS **e** CPU do **mecanismo** ≤ 0,25 core (**pipeline total ≤1,0 core**); senão reverte-se para WS binário (`§3.8`, F1-S2).

### 6.5 Formato de frame

**Blob de cena (binário, WebSocket opcode binary):** cabeçalho de 32 bytes, little-endian.

| Offset | Tam. | Campo | Regra |
|---:|---:|---|---|
| 0 | 4 | `magic` | bytes `H S R 1` (`0x48535231`) |
| 4 | 1 | `version` | `1` |
| 5 | 1 | `kind` | `1` = blob de cena, `2` = prévia (fallback) |
| 6 | 2 | `flags` | bit 0 = último chunk; demais reservados (0) |
| 8 | 4 | `seq` | `seq` da mensagem JSON que referencia o blob |
| 12 | 4 | `blobId` | id do blob no manifesto JSON (1..n) |
| 16 | 4 | `chunkIndex` | 0-based |
| 20 | 4 | `chunkCount` | total de chunks do blob |
| 24 | 4 | `payloadLen` | bytes do payload neste quadro |
| 28 | 4 | `reserved` | 0 |

- Payload começa no offset 32, alinhado a 4 bytes; cada array dentro do blob começa em múltiplo de 16.
- O blob é remontado na ordem dos chunks; `payloadLen` soma o `byteLength` declarado; hash BLAKE3 confere no fim.
- Limite por quadro: 16 MiB; blob ≤ 512 MiB; snapshot total ≤ 512 MiB (desktop) / 192 MiB (web).
- Sem compressão na v1 (dados já são densos). Compressão zstd é **[v2]** e só com flag negociada.

**Prévia (fallback WS / shm):** cabeçalho de 32 bytes com `kind=2`; `blobId` vira `frameId`; `chunkCount=1`;
payload = pixels crus `RGBA8`/`BGRA8`, `stride = width*4`. Sem ack; *latest-wins*.

**Arquivo de saída:** nunca trafega pixels; ver PROTOCOLO §4. PNG/EXR são escritos pelo backend e anunciados por
caminho + hash.

### 6.6 Backpressure

- **Cena:** o host coalesce mudanças por ~300 ms e nunca envia delta vazio. Um snapshot/delta com blobs só é
  enviado quando o anterior foi acked; o ack de cena com blobs tem timeout de 120 s.
- **Câmera:** no máximo 30 Hz; o host descarta poses antigas e envia só a última. O backend ignora `cameraRev`
  menor ou igual.
- **Settings:** debounce de 80 ms; no máximo 20/s; o backend aplica o último.
- **Progresso:** no máximo 10 Hz; se o consumidor atrasar, o backend coalesce (não enfileira).
- **Prévia:** ring de 3 slots; se o consumidor não acompanha, o frame é sobrescrito. Contador
  `preview_dropped` exposto em `stats`.
- **Job:** um por instância na v1; segundo pedido recebe `busy`. Fila de 1 é **[v2]**.
- **Vídeo:** ring de 2–3 frames entre render e encoder; se o encoder atrasar, o render espera (não descarta frame,
  para não quebrar o determinismo). Progresso por frame ≤ 10 Hz.
- **Log:** descarta amostras se o canal encher; nunca bloqueia o render.

---

## 7. Segurança

### 7.1 Modelo de ameaça

| Ativo | Ameaça | Mitigação |
|---|---|---|
| Cena do usuário | processo local malicioso se conecta ao sidecar | token HMAC + Origin + loopback + lockout |
| Máquina | execução de binário a partir da web | web não tem socket/exec; CSP; worker same-origin |
| Arquivos | path traversal / sobrescrita | allowlist de raízes, canonicalização, `.part` + rename, sem overwrite |
| GPU/driver | shader malicioso | shaders são nossos (WGSL embutido), não vêm da cena |
| Privacidade | log/telemetria com cena/pixels | proibido logar conteúdo; paths só em log local |
| DoS | quadro gigante, cena absurda, loop de jobs | limites antes do parse, validação, 1 job, rate limit |

### 7.2 Controles obrigatórios

1. Bind exclusivo em `127.0.0.1` (e opcionalmente `::1`); nunca `0.0.0.0`.
2. `Origin` e `Host` conferidos no handshake; origem desconhecida = `403` sem `hello`.
3. Token de pareamento obrigatório em produção (`--require-token` é o padrão); `--no-require-token` só em dev.
4. Token em arquivo `0600`, nunca em `argv`, nunca em log, nunca no protocolo.
5. Limite de quadro **antes** do parse: texto 1 MiB (controle) / 64 MiB (cena inline, exceção), binário 16 MiB.
6. Validação de cena: floats finitos, índices dentro dos limites, grupos válidos, contagens máximas, URIs
   permitidas (sem `data:`, sem `..`).
7. Caminhos de saída: raiz permitida + canonicalização + recusa de symlink que escape.
8. Sem `eval`, sem shell, sem `Command::new` a partir de dados do protocolo, sem download.
9. Uma conexão e um job por instância; rate limit de câmera/settings/progresso.
10. Versão do sidecar confere com a do app; binário só é executado do diretório de recursos do app.
11. Segmento de prévia: `0600`/DACL só-dono, nome com `pid`+`nonce` recebido por env (nunca por mensagem),
    tamanho e `stride` validados **antes** do `mmap`, `unlink` após o primeiro frame; segmento inválido = fallback
    WS + `stats.preview_fallback`, nunca `panic` (`§3.8`, A7).

### 7.3 Web

- Sem token e sem socket: o worker é same-origin, criado pelo próprio app; a CSP já permite
  `worker-src 'self' blob:` e `wasm-unsafe-eval`.
- Nenhum binário é baixado ou executado; o `.wasm` é servido junto com o app e verificado pelo cache HTTP.
- Saída de arquivo via File System Access/OPFS; o worker nunca recebe caminho absoluto.
- `postMessage` valida o mesmo envelope e os mesmos limites; mensagem inválida = `bad_request`, sem panic.

### 7.4 O que nunca acontece

- Web iniciar/descobrir processo nativo (docs/plugins/04).
- Pixel como sincronização de cena (`image_payload_forbidden` continua valendo).
- Shader, textura ou LUT vindos do Enscape (ver Anexo B).
- Sidecar escutando fora de loopback, mesmo em dev.
- Job escrevendo fora da pasta escolhida pelo usuário.

---

## 8. Performance

### 8.1 Orçamentos desktop (fonte: BENCHMARK §5.1)

**Esta tabela é do desktop.** O web tem régua própria (`§4.5`), medida separadamente e normalizada por pixels; os
números abaixo não valem para navegador.

| Item | Alvo | Pior caso | Dono |
|---|---|---|---|
| Preview 1080p — fps médio | ≥ 60 | ≥ 30 (portão F1) | serviço + raster + atmosfera + pós |
| Frame time p95 | ≤ 16,7 ms | ≤ 33,3 ms | idem |
| Latência input→frame p95 | ≤ 80 ms | ≤ 150 ms | host + protocolo + render |
| Time-to-first-frame após sync | ≤ 1,0 s | ≤ 2,0 s | serviço + raster |
| Sync de snapshot 1 M tri | ≤ 1,5 s | ≤ 3,0 s | protocolo + core + raster |
| Sync de delta ≤ 10 % | ≤ 50 ms p95 | ≤ 150 ms | core + raster |
| Still 4K `capture` | ≤ 20 s | ≤ 60 s (iGPU) | todos |
| Still 1080p `high` | ≤ 5 s | ≤ 15 s | todos |
| Panorama 4096 (F5) | ≤ 40 s | ≤ 120 s | serviço + raster + pós |
| Vídeo 1080p30 — encode (F5) | ≥ 60 fps | ≥ 30 fps | encode + io |
| VRAM preview 1080p | ≤ 512 MB | ≤ 1,0 GB | raster + atmosfera |
| RSS do worker idle | ≤ 300 MB | ≤ 600 MB | serviço |
| Boot até primeiro frame | ≤ 3,0 s | ≤ 6,0 s | serviço |
| Atmosfera (LUTs+nuvens+fog+tonemap) | ≤ 3/5/6/6 ms por preset (`draft`…`ultra`) | ≤ 10 ms; `capture` ≤ 7 ms | atmosfera + pós |

**Web (WASM/WebGPU) tem régua própria**, medida separadamente e normalizada por pixels — os números acima são
**desktop** e não se aplicam ao navegador. Resumo: canvas 1920×1080 com DPR 1,0, escala interna `[0,5; 1,0]`,
**gate ≥30 fps com escala ≥0,67** e p95 ≤33,3 ms; alvo 60 fps a 1,0; TTF ≤2,0/3,0 s; still 4K ≤120 s (duro =
`deadlineMs`); working set ≤256 MiB alvo / ≤384 MiB gate; aba ≤300/600 MiB; nenhum item pior que **2×** o pior
caso desktop. Tabela completa e degraus de fallback: `§4.5`; critérios F1-W1…W6 em
`DECISOES-TECNICAS-F1 §1.7`.

### 8.2 Instrumentação

- `tracing` com spans: `render.frame`, `render.pass.gbuffer`, `render.pass.shadow`, `render.pass.sky`,
  `render.pass.fog`, `render.pass.post`, `render.job`, `render.job.phase`, `render.job.panorama.face`,
  `render.job.video.frame`, `render.encode`, `render.io`, `scene.apply`, `scene.upload`.
- Contadores: `frame_time_ms`, `gpu_pass_ms{pass}`, `vram_bytes`, `blob_bytes`, `preview_dropped`,
  `preview_tearing`, `preview_scale`, `preview_fallback`, `texture_bytes`, `texture_uploads`, `texture_downscaled`,
  `scene_triangles`, `draw_calls`, `job_ms{phase}`, `video_frames`, `video_encode_ms`, `panorama_faces`.
- GPU timestamps por passe quando `timestamp-query` existir; senão, tempo de CPU do submit + estimativa.
- `stats` no `ready`, no `job.done` e a cada 5 s em `debug` (nunca por frame no protocolo).

### 8.3 Como medir

Seguir **BENCHMARK §5.2–§5.5** sem atalho:

| Tipo | Ferramenta | Registro |
|---|---|---|
| Passes de GPU | timestamps `wgpu`/WebGPU | ms/passe, mediana de 120 frames |
| Frame CPU→presente | `FrameTiming`/`rAF` | média, p50, p95, p99 |
| Rust puro (hash, validação, encode, LUTs) | `criterion` (`cargo bench -p render-core`, `-p render-post`) | ns/op + variação |
| Sync de cena | cronômetro no `scene.apply` + bytes | ms e MB/s por 1 M tri |
| Still fim a fim | request→done | s por resolução/preset |
| Panorama fim a fim | request→done | s por 2048/4096 e estéreo |
| Vídeo fim a fim | request→done | fps renderizado, fps de encode, ms/frame |
| Memória | `wgpu` + RSS; web via `measureUserAgentSpecificMemory` | pico por fase |

Protocolo: 5 warm-up descartados, 10 runs, **mediana e p95**, nunca o melhor run; mesma GPU/driver/preset;
registro §5.5 em todo relatório.

### 8.4 Regressão

- `tests/render/benchmark/budgets.json` é a fonte única dos números; o teste `render-preview` falha se
  p95 > orçamento × 1,2.
- Baseline por GPU em `tests/render/benchmark/baselines/`; nada de misturar GPUs no mesmo relatório.
- `cargo bench` não é gate de CI (ruidoso); é relatório. O gate de CI é `cargo test` + budgets do teste de perf.

---

## 9. Critérios de aceite (F1; F4/F5 anotados)

| # | Critério | Como verificar |
|---:|---|---|
| 1 | Workspace compila com `cargo fmt --check`, `clippy -D warnings`, `test` | portão do PLANO |
| 2 | `render-service --no-default-features --features web` compila para `wasm32` | `cargo check --target wasm32-unknown-unknown` |
| 3 | Nenhuma dependência proibida (§2.4) | script de fronteiras |
| 4 | Sidecar sobe, faz handshake com token e aplica snapshot | teste de integração (já existe base) |
| 5 | Sync de 1 M triângulos dentro do orçamento | BENCHMARK F1-P3 |
| 6 | Preview 1080p ≥ 30 fps e sem UI | BENCHMARK F1-P1/P4 |
| 7 | Job de still de fumaça (1080p, `samples: 32`) grava PNG e não põe pixels no protocolo | teste de job + inspeção do fio (still completo é F4); `1 amostra` não é valor válido (C21) |
| 8 | Cancelamento e crash/restart não deixam arquivo parcial | teste de caos |
| 9 | Web v1 abre worker, desenha em WebGPU e grava still em OPFS/download | smoke manual + teste wasm |
| 10 | Nenhum artefato do Enscape no repositório | revisão do gate |
| 11 | Still re-renderiza 4K (sem upscale de preview) | job 4K + comparação de resolução (F4) |
| 12 | Panorama 4096 PNG/EXR fecha com costura e `done` | teste F5 |
| 13 | Vídeo 1080p30 MP4 fecha com progresso por frame e sem frames em disco | teste F5 |

---

## 10. Riscos e decisões abertas

| # | Risco/decisão | Impacto | Encaminhamento |
|---|---|---|---|
| A1 | Prévia desktop via shm + IPC é complexa | alto no F1 | protótipo mínimo no início da F1; fallback WS binário; regra medida de manter/reverter em `§3.8`/`§6.4` (F1-S2) |
| A2 | Protocolo binário adiciona casos de borda | médio | fixtures + fuzz do cabeçalho; ack com timeout longo |
| A3 | WebGPU/limites variam por navegador | alto se web for mantido | anunciar os limites **efetivos** no `hello` (`render.limits`/`render.texture`, PROTOCOLO §2.1) e confirmar o canal no `welcome`; testar Chrome/Edge/Firefox |
| A4 | Web com limites de GPU/adaptação | médio | decisão A; limites efetivos no `hello`; qualidade ajustada por adaptador (`§4.5`); sem desktop-only |
| A5 | Determinismo cross-GPU não é byte-a-byte | médio | comparar imagem, não byte; hashes só no mesmo ambiente |
| A6 | Sidecar bloqueado por antivírus/assinatura no Windows | médio | assinar/notarizar; testar instalador cedo |
| A7 | Shm com permissão errada | alto (segurança) | nome com nonce, `0600`, validação de tamanho, limpeza no crash |
| A8 | Cena grande estoura memória do wasm | alto no web | limites + snapshot em chunks + erro claro |
| A9 | Tokio vs threads | baixo na v1 | threads; reavaliar na F5 |
| A10 | Cache de LUTs/ruído entre versões | baixo | versionar o cache; invalidar por hash do gerador |
| A11 | FFmpeg: licença, empacotamento e codecs | alto na F5 | dependência oficial LGPL, sem GPL/nonfree; build reprodutível; testar em Win/mac/Linux |
| A12 | Vídeo no web (WebCodecs/MediaRecorder) | médio na v2 | decidido v2; provar no F5; se indisponível, vídeo web continua v2 |
| A13 | Panorama: costura/VRAM em 4096/estéreo | médio na F5 | fatiar por `pixelCopyRatio`, medir pico de VRAM |
| A14 | Vídeo determinístico (exposição/encoder) | médio na F5 | exposição fixa por job; acumulação explícita; hash só no mesmo build |
| A15 | Camadas EXR/IDs no wasm | baixo na v2 | decidido v2; v1 web em PNG/alpha |

---

## Anexo A — Glossário

| Termo | Significado |
|---|---|
| Sidecar | processo nativo `hestia-renderer` iniciado pelo app desktop |
| Worker | worker web que carrega `render-wasm` |
| Blob | payload binário de cena referenciado por um JSON |
| Snapshot | cena completa em uma revisão |
| Delta | mudança incremental sobre uma revisão |
| Preview | imagem interativa, descartável, fora do protocolo de cena |
| Still | job de captura que grava arquivo (PNG/EXR) |
| Panorama | job que renderiza faces e costura equiretangular |
| Vídeo | job que renderiza frames e codifica em streaming (FFmpeg/WebCodecs) |
| Override | substituição de aparência por material, sem alterar o projeto |
| Frame graph | ordem de passes do serviço |
| `GpuContext` | device/queue/limits de `render-raster` compartilhados pelos passes |

## Anexo B — O que não copiar

Vale o §7 do `INVENTARIO.md` e o §“Não copiar” do `PLANO-EXECUCAO.md`. Em resumo: nada de código, shader, LUT,
textura, modelo, binário ou asset do Enscape; a referência é **comportamento e decomposição**, não implementação.
A arquitetura acima é original: WGSL/Rust próprios, LUTs geradas pelo nosso código, protocolo definido por nós.

---

> **Fonte:** `DECISOES-TECNICAS-F1.md` §1 (`D-WEB-BUDGETS`), §2 (`D-TEXTURA-WEB`) e §3 (`D-SHM-IPC`), aplicadas pela
> **F0.41**. Elas fecham, respectivamente: orçamento web próprio e normalizado por pixels (`§4.5`, `§8.1`), textura
> web RGBA8 + mips na v1 com downscale anunciado (`§4.5`) e shm só para prévia com regra medida de manter/reverter
> (`§3.8`, `§6.4`). Nenhum número de desktop (`§8.1`) foi alterado; a forma de dados continua no `SCHEMAS.md` e o
> handshake no `PROTOCOLO.md §2.1`.
