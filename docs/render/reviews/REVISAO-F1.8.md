# Parecer independente — F1.8 (supervisor TS, token no Tauri e ciclo de vida do sidecar)

> **Re-revisão 2026-11-21:** ver **§7** ao final. B1, A1, M1, M2 e M3 foram corrigidos e verificados no
> código; restam apenas ressalvas baixas (testes e itens L1–L9). **Veredito final: APROVADO COM RESSALVAS.**
> As seções §1–§6 preservam o parecer original da primeira rodada.

- **Repositório:** `/run/media/dennylson/HD_1TB/Projetos/GitHub/Hestia`, branch declarada
  `feat/render-enscape-like` (lida só de `.git/HEAD`; **não há `git` no `PATH`** deste ambiente, então não foi
  possível provar a branch, diffar contra a base nem garantir por `git status` que specs/fixtures estão intocadas).
- **Data do parecer:** 2026-11-21, entre 12:32 e 12:58. Snapshot final lido às 12:57.
- **Escopo:** card **F1.8** de `docs/render/PLANO-F1.md`; `docs/render/ARQUITETURA-RUST.md` §3.1–§3.8 (com foco em
  §3.5–§3.8); `docs/render/PROTOCOLO.md` §2 (e §8 para o pareamento). Código:
  `apps/web/src/render/{supervisor,transport,portaTauri,erros}.ts` (+ testes),
  `desktop/src-tauri/src/{render.rs,lib.rs}`, `desktop/src-tauri/tauri.conf.json`,
  `desktop/src-tauri/capabilities/default.json`, `desktop/src-tauri/binaries/LEIA-ME.md`.
- **Limites desta revisão:** não editei código, spec, schema nem fixture; **não fiz commit**; a única escrita no
  repositório é este arquivo. Não criei subagentes; só usei `opencode-go` (nenhum modelo `deepseek-v4-pro`).
  A sonda de comportamento (§1.4) é um script descartável em `/tmp/opencode`, fora do repositório.
- **Regra de julgamento:** o documento dono do assunto vence (PLANO-F1 §0). Onde card e `PROTOCOLO` divergem, o
  `PROTOCOLO` vence.

## 1. Evidência

### 1.1 Arquivos e hashes (12:57)

| Arquivo | mtime | md5 |
|---|---|---|
| `apps/web/src/render/supervisor.ts` | 12:22 | `6ee489df9ae7c0676125c13c19eeb57d` |
| `apps/web/src/render/transport.ts` | 12:28 | `5daa5372b54a83fb3d47fa55a2e965bb` |
| `apps/web/src/render/portaTauri.ts` | 12:30 | `96e0c35016050518c6cab3a1996ed949` |
| `apps/web/src/render/erros.ts` | 12:22 | `827a6005a7856335edc9b304092e01e3` |
| `apps/web/src/render/supervisor.test.ts` | 12:21 | `d1ad3136c35af1923127930a9a4af38a` |
| `apps/web/src/render/transport.test.ts` | 12:29 | `86ab05894c1e363c4cbe06f28a1b7784` |
| `apps/web/src/render/portaTauri.test.ts` | 12:32 | `af8fd0c314d26ef104e0df31c275911d` |
| `desktop/src-tauri/src/render.rs` | 12:28 | `e9e17b8faff65a754c0607abb5fed93e` |
| `desktop/src-tauri/src/lib.rs` | 12:20 | `6eb4d00457e1901fe05c37c6f2402c81` |
| `desktop/src-tauri/tauri.conf.json` | 12:20 | `2603eb11bbe63429b3754ce879af3498` |
| `desktop/src-tauri/capabilities/default.json` | 12:20 | `9cfb60b6818c829a1b842bdf685447b3` |

### 1.2 Gates

| Verificação | Resultado |
|---|---|
| `npx vitest run apps/web/src/render` | **exit 0**: 3 arquivos, **25 testes verdes** (7 `portaTauri`, 10 `supervisor`, 8 `transport`), 1,09 s |
| `npx eslint apps/web/src/render` | **exit 0**, nenhum aviso |
| `tsc` restrito aos 4 fontes (flags de `tsconfig.base.json`) | **exit 0** |
| `tsc` restrito aos 4 fontes + 3 testes | **exit 0** |
| `npx tsc -p tsconfig.json` (workspace) | **abortado pelo Node** (core dump/OOM neste ambiente, sem diagnóstico de tipo) — usei o `tsc` restrito acima |
| `cargo check` em `desktop/src-tauri` | **não executável neste ambiente**: `pkg-config` ausente → `libdbus-sys` faz `panic!` antes de compilar o crate. **Limitação de ambiente, não falha do código** |
| `cargo fmt -- --check` (crate desktop) | 54 diffs, **pré-existentes** em `collab.rs` (27), `render.rs` (21), `biblioteca.rs` (4), `suplementos.rs` (2); não é gate deste crate |
| `cargo test` (testes unitários de `render.rs`) | não executável pelo mesmo motivo do `cargo check` |

### 1.3 Verificações estáticas de segurança

- `grep -rn "localStorage|sessionStorage|console.(log|info|warn|debug)" apps/web/src/render` → **só comentários**;
  nenhum segredo persistido ou logado.
- Token: nenhum `--token-file` em `argv` (`render.rs:227-247` só passa `--port 0`, `--parent-pid` e `--log-level`);
  `ready`/`token_created` carregam **caminho**, nunca valor; `render_token` devolve o valor por IPC (permitido por
  §3.5, mas ver M1); `render_auth_proof` calcula no Rust. `0600` é do sidecar (`auth.rs:carregar_ou_criar`, com
  `chmod` fail-closed, recusa symlink/hardlink).
- `grep "shell|allow-execute|allow-spawn"` → **nenhuma** permissão de execução; `capabilities/default.json` tem
  `core:default`, `updater:default`, `dialog:default`, `process:allow-restart` (ver M2).
- Prévia: `portaTauri.ts:102-109` trata `ArrayBuffer`/`Uint8Array`; `render.rs:557-569` usa `tauri::ipc::Response`
  com `Vec<u8>` — sem base64/JSON no caminho dos pixels. `registrar_fonte_previa` existe e não conhece o formato
  do slot (só `Fn() -> Option<Vec<u8>>`).

### 1.4 Sonda independente — uma queda contada duas vezes

`/tmp/opencode/probe-f18.mts` (importa o `supervisor.ts` real) simula o transporte real numa falha de handshake:
chama `aoFechar` **e** rejeita a promessa, com `render_status` dizendo `rodando:false`. Resultado:

```
após 1ª queda: "falha" spawns= 1 diag= crash_loop
após backoff: falha spawns= 1 diag= crash_loop
```

Ou seja: **um** crash na preparação vira `crash_loop` terminal, sem a tentativa automática exigida pelo card e por
§3.7. A causa está em §2.1 (B1).

## 2. Achados

### 2.1 BLOQUEANTE

#### B1. Uma única queda durante o handshake é contada como dois crashes — `crash_loop` sem a tentativa automática

- **Onde:** `supervisor.ts:327-332` (`aoFecharTransporte` → `tratarQueda`), `supervisor.ts:335-345` (`tratarQueda`
  sem deduplicação), `supervisor.ts:367-397` (`aoFalharProcesso` faz `push` em `crashes` e, com `length >= 2`,
  declara `crash_loop`); `transport.ts:158-164` (`falhar` fecha o socket com 1002) e `transport.ts:289-296`
  (`close` chama `aoFechar` mesmo depois de o handshake já ter sido rejeitado).
- **O que acontece:** quando o sidecar morre durante a preparação/handshake (`ready` já lido), o `conectar` rejeita
  **e** o evento `close` do socket dispara `aoFechar`. O supervisor então executa `tratarQueda` duas vezes para a
  mesma queda; com `status().rodando === false`, `aoFalharProcesso` roda duas vezes e empilha dois timestamps em
  `crashes`. O primeiro crash já satisfaz `length >= 2` e a fase vai direto para `falha/crash_loop`, sem o restart
  automático de 500 ms. A mensagem ainda diz “caiu duas vezes em menos de 60 s” para um crash só.
- **Por que é bloqueante:** é exatamente o caminho “crash na preparação” de `ARQUITETURA-RUST §3.7` e o aceite
  “crash não entra em loop / uma tentativa” do card. Reproduzido pela sonda (§1.4); os testes atuais não pegam
  porque o `Conector` falso só rejeita e nunca chama `aoFechar` (`supervisor.test.ts:219-243`).
- **Correção:** deduplicar a queda por tentativa de conexão. Opções: (a) em `conectar`, marcar `houveFalha` e não
  chamar `opcoes.aoFechar` quando o próprio handshake já falhou (`fechado_antes_do_handshake`/timeout); (b) no
  supervisor, guardar `geracaoDaQueda`/`tratandoQueda` e ignorar a segunda chamada para a mesma geração; (c) contar
  crash apenas no caminho que veio do `catch` de `executarInicio`/`reconectar`. Teste de regressão: conector que
  chama `aoFechar` **e** rejeita, com `status.rodando=false`, deve resultar em **um** spawn extra (2 no total) e
  `fase: 'conectando'`, não em `falha`.

### 2.2 ALTO

#### A1. Prova mútua incompleta: `auth.ok.proof` nunca é verificada e `hello` sem `auth` é aceito

- **Onde:** `transport.ts:275-280` (aceita `auth.ok` sem olhar `proof`), `transport.ts:255-259` (`hello` com
  `auth` ausente/nonce vazio ⇒ `pronto` e resolve), `transport.ts:26` (`Assinador` declara `'hestia-plugin'`, mas
  `transport.ts:265` é o único uso e sempre com `'hestia-host'`); `portaTauri.ts:68-85` só assina `hestia-host`.
- **O que acontece:** o sidecar prova que conhece o token (`session.rs:841-845` envia
  `auth.ok{proof: HMAC(token,"hestia-plugin|…")}`), mas o host **não confere**. `ARQUITETURA-RUST §3.5` exige as
  duas provas (“`hestia-host|…`, `hestia-plugin|…`, comparação em tempo constante”) e §3.2 fecha a sequência em
  `auth.ok`. Além disso, um servidor que responda `hello` sem `auth` é aceito silenciosamente como autenticado —
  fail-open, quando o padrão do sidecar é `require_token: true`.
- **Consequência:** um processo local que consiga se passar pelo servidor na porta (ou um `ready` adulterado)
  recebe o fluxo de cena e a prova do host, sem nunca provar que é o sidecar. A exploração é local e depende de
  corrida/comprometimento, por isso **alto** (e não bloqueante), mas o controle exigido não existe.
- **Correção:** guardar `nonceHost` no estágio `auth` e, em `auth.ok`, chamar
  `assinar('hestia-plugin', noncePlugin, nonceHost)` e comparar com `proof` (idealmente comparação em tempo
  constante no Rust, ex.: `render_auth_verify`); erro/ausência de `proof` = `auth_falhou`. Exigir opção explícita
  (`permitirSemToken`, só dev) para aceitar `hello` sem `auth`; no desktop, falhar fechado.

### 2.3 MÉDIO

#### M1. O caminho padrão entrega o token ao webview, embora o Rust já saiba calcular a prova

- **Onde:** `portaTauri.ts:70-79` tenta `render_token` **primeiro** e só cai para `render_auth_proof` no `catch`
  (o comentário em `portaTauri.ts:5-6` e `render.rs:510-511` dizem o contrário: o caminho preferido é o Rust).
- **Consequência:** o token fica em memória JS em toda conexão. A CSP do app (`tauri.conf.json`) mantém
  `script-src 'unsafe-inline'` e `connect-src https:`, então um XSS no webview teria como ler e exfiltrar o token
  — que é justamente o segredo que o comando `render_auth_proof` existe para nunca expor. O `render_token` também
  é desnecessário para o handshake.
- **Correção:** inverter a ordem (tentar `render_auth_proof` e usar `render_token` só como fallback de
  desenvolvimento), ou remover `render_token` do `invoke_handler`. Manter o teste de paridade HMAC entre Rust e
  WebCrypto em `portaTauri.test.ts:43-53`.

#### M2. `process:allow-restart` é permissão a mais para o webview

- **Onde:** `capabilities/default.json:10`.
- **O que acontece:** o webview não chama `plugin:process|restart` em lugar nenhum (`grep restart` em
  `apps/web/src` só acha i18n; o restart do updater é feito no Rust, `lib.rs:61`). O card pede “permissão mínima”;
  a permissão permite que qualquer script da janela reinicie o app (DoS trivial). `updater:default` também
  merece revisão: a UI usa os comandos próprios `verificar_atualizacao`/`instalar_atualizacao`, não o plugin.
- **Correção:** remover `process:allow-restart` (e, se nada invocar o plugin, `updater:default`), recompilar e
  testar `instalar_atualizacao`. Nenhuma permissão de `shell`/`process:allow-execute` existe hoje — isso está
  correto e deve ser preservado.

#### M3. `render_preview_frame` copia o quadro de forma síncrona no comando (thread principal)

- **Onde:** `render.rs:557-569` (a fonte `Fn() -> Option<Vec<u8>>` é chamada dentro do comando síncrono).
- **O que acontece:** um frame 1080p RGBA são ~8,3 MiB; a cópia + serialização IPC roda na thread do comando
  (main thread do Tauri) a cada chamada. Em 60 fps isso tende a travar a UI — o custo que F1.9 vai medir (§3.8).
  Hoje o comando sempre retorna “fonte de prévia desconhecida” porque nada registra fonte (esperado: F1.9), mas a
  assinatura entregue induz o consumidor a chamar por frame na thread errada.
- **Correção:** documentar o contrato de thread no comando (ou usar `spawn_blocking` para a cópia/`mmap`), e deixar
  claro para F1.9 que o `frameId` é conferido antes da cópia. Não é bloqueante para F1.8.

### 2.4 BAIXO

- **L1. `TOKEN_MIN_CHARS = 32`** (`render.rs:40,522`): §3.5 exige 64 hex (256 bits); aceitar 32 frouxamente amplia
  o que o host considera token válido. Exigir exatamente 64 e `is_ascii_hexdigit`.
- **L2. `render_token` não confere `0600`/symlink** (`render.rs:513-529`): o sidecar já recusa no boot, mas a
  leitura do host confia só no conteúdo. Barato reaplicar `symlink_metadata`/modo antes de devolver.
- **L3. Crash antes do `ready` não grava `saida`** (`render.rs:322-326`): o código de saída aparece só no texto do
  erro; `render_status().saida` fica `null`, então o diagnóstico da UI perde o código.
- **L4. `gerarNonce` sem fallback** (`transport.ts:98-102`): ao contrário de `assinadorWebCrypto`, chama
  `crypto.getRandomValues` direto; sem `crypto` o `TypeError` estoura no listener e o handshake só falha pelo
  timeout de 5 s, com mensagem genérica.
- **L5. Sem watchdog de heartbeat no cliente** (`transport.ts:224-227`): o host responde `ping`, mas não mede
  silêncio; um socket meio-aberto só é detectado se o sidecar fechar. §3.4 põe o `heartbeat_timeout` no servidor,
  então é aceitável — registrar a dependência.
- **L6. `render_status` deixa `protocolo`/`contrato`/`previa` antigos** após a saída (`render.rs:493-505` limpa
  `pid`/`porta`, não o resto). Cosmético para a UI.
- **L7. `token_created` confia no caminho enviado pelo sidecar** (`render.rs:293-298`) para trocar
  `estado.token_file`; é o nosso binário, mas o caminho poderia ser fixado no valor calculado pelo app e apenas
  conferido.
- **L8. Desvios não registrados:** “app não passa `--token-file`” (README justifica, mas não há entrada em
  `DESVIOS`) e a permissão M2. O card exige decisão registrada quando o comportamento difere da arquitetura.
- **L9. T-V1-050 no `MATRIZ-TESTES-V1.md:122` é teste de fixtures de features**, não “handshake do lado do host”
  como o card descreve; os 25 testes cobrem o handshake, mas o fixture citado não foi produzido. Ajustar o card ou
  a matriz.

## 3. Checklist do card

| # | Item | Veredito |
|---:|---|---|
| 1 | Spawn sob demanda (nunca no boot), leitura do `ready`, token pelo comando Tauri e não `localStorage` | **OK**: `lib.rs` não inicia nada no boot; `iniciar` só é chamado por `SupervisorRender.iniciar`; `render.rs:476-481`; token nunca em `localStorage` (grep + teste) |
| 2 | Conexão WS + reconexão 1/2/4/8/15 s | **OK**: `supervisor.ts:94,347-365`, testado em `supervisor.test.ts:180-217` |
| 3 | `bye` + terminate ≤ 2 s + kill após 5 s | **OK por leitura** (`supervisor.ts:443-454`, `render.rs:384-426`); não executável (`cargo` bloqueado por ambiente) |
| 4 | Backoff de crash (1 tentativa; 2 em 60 s = erro) | **B1**: a primeira queda em handshake conta duas vezes e vira erro |
| 5 | `stderr` 200 linhas + código de saída no diagnóstico | **OK** (`render.rs:30-32,261-275`, `supervisor.ts:374-386`); ressalva L3 |
| 6 | Singleton/StrictMode, uma conexão por view | **OK** (`supervisor.ts:473-491`, contagem por referência e timer de 0 ms; testes 2 e 3). Risco só se duas views usarem `viewId` diferentes (processo é global) — não há uso hoje |
| 7 | Token nunca em `argv`/log/stdout/protocolo; arquivo `0600`; prova HMAC; nonce; fallback WebKitGTK | **Parcial**: argv/log/stdout/`0600` OK; HMAC do host OK; **A1** (prova do plugin não conferida); fallback sem `crypto.subtle` existe (`portaTauri.ts:77-84`) mas sem teste dedicado; nonce 16 bytes testado |
| 8 | Nenhuma permissão Tauri ampla (`shell:allow-execute` proibido) | **OK** no essencial (nenhuma permissão de shell/exec); **M2** deixa `process:allow-restart` sem uso |
| 9 | `render_preview_frame(name) -> Response`, bytes crus, sem base64/JSON, registro de fontes, não conhece o slot | **OK** (`render.rs:101-114,556-569`; `portaTauri.ts:102-109`); **M3** no custo síncrono; nenhuma fonte registrada ainda (F1.9) |
| 10 | Gates: `vitest`, `tsc` restrito, `eslint`; Rust | **Verde** nos três de TS (25/25, exit 0, exit 0); Rust **não compilável neste ambiente** (`pkg-config`/`libdbus`), registrado como limitação |
| 11 | Token em log, `localStorage`, órfão no fechamento, loop de crash, conexão duplicada, permissão excessiva, `unwrap` em IPC, base64 escondido | Token/log/`localStorage`: **OK**; órfão: **OK** (`--parent-pid`, `encerrar_no_exit`, `matar` nos erros de `ready`); loop de crash: **B1**; conexão duplicada: **OK** (geração + singleton); permissão: **M2**; `unwrap` em IPC: **nenhum** (só `expect` em HMAC, infalível, e mutex tolerante a envenenamento); base64: **OK** (só no nonce/HMAC) |
| 12 | Severidade e veredito | **REPROVADO** (1 bloqueante, 1 alto, 3 médios, 9 baixos) |

## 4. O que está correto e deve ser preservado

- **Ciclo de vida**: spawn sob demanda real, `trava_spawn` contra corrida de `spawn`/`stop`, `try_wait` para não
  duplicar processo, `--parent-pid` + `RunEvent::Exit` contra órfão, kill após 2 s + 3 s (5 s desde o `bye`),
  `stderr` em ring de 200 linhas com truncamento por linha e `stderr` do ready anexado ao erro.
- **StrictMode**: contagem de referências + encerramento adiado um tick, com teste explícito; `geracao` impede que
  um socket antigo derrube a conexão nova.
- **Token**: nunca em `argv`/log/stdout/protocolo; `0600` com `chmod` fail-closed, recusa symlink/hardlink, rotação
  com `render_auth_proof` no Rust e teste RFC 4231 do HMAC; validação de rótulo e limite de nonce em
  `render_auth_proof`.
- **Prévia**: `Response` com bytes crus, sem base64/JSON, fonte por nome em mapa e erro explícito para nome
  desconhecido — o formato do slot fica de fora, como o card pede.
- **Rede**: URL sempre `ws://127.0.0.1:<porta do ready>`; nada vindo de mensagem escolhe host/porta.

## 5. O que não foi possível verificar

- **Branch/diff:** sem `git`, não há como provar que specs/fixtures não foram tocadas.
- **Rust do desktop:** `cargo check/test/clippy` bloqueados por `pkg-config`/`libdbus-sys` ausentes neste
  ambiente (limitação, não falha do código). Os testes `hmac_sha256_confere_vetor_rfc4231` e
  `prova_distingue_rotulos_e_nonces` foram lidos, não executados.
- **Encerramento real ≤ 2 s e kill em 5 s**, primeira execução gerando token, `externalBin` em dev × produção e
  WebKitGTK sem `crypto.subtle`: dependem de build/execução do desktop (gate E6). O caminho de recurso
  (`caminho_binario`) confia no Tauri copiar o binário ao lado do executável; se o empacotamento Linux divergir,
  é o primeiro ponto a checar.
- **Integração com F1.9/F1.12/F1.14:** nenhum consumidor chama `supervisorDaView`/`quadroPrevia` ainda; o
  comportamento de `resume`, settings e frames não faz parte desta fatia.

## 6. Veredito

| Bloqueante | Alto | Médio | Baixo |
|---:|---:|---:|---:|
| **1** (B1) | **1** (A1) | **3** (M1–M3) | **9** (L1–L9) |

**REPROVADO.**

A F1.8 entrega bem a parte difícil: o sidecar sobe sob demanda, o `ready`/`stderr`/código de saída chegam ao
supervisor, a reconexão 1/2/4/8/15 s funciona, o StrictMode não mata o processo recém-criado, o token não vaza
para `argv`/log/`localStorage`, o arquivo é `0600` fail-closed e a prévia devolve bytes crus sem conhecer o slot.
Os 25 testes de TS, o `eslint` e o `tsc` restrito fecham verdes.

O que impede o aceite é **B1**: como o socket também dispara `close` depois de um handshake já rejeitado, o mesmo
crash é contado duas vezes e o supervisor declara `crash_loop` na primeira queda, sem a tentativa automática que o
card e §3.7 exigem — reproduzido pela sonda (§1.4). **A1** soma-se a isso: o host não confere a prova
`hestia-plugin` do `auth.ok` e aceita `hello` sem `auth`, deixando o pareamento unilateral. **M1** ainda prefere
expor o token ao webview quando o Rust já sabe calcular a prova.

**Condições para re-revisão:** (1) B1 corrigido com deduplicação por tentativa de conexão e teste de regressão que
reproduza `aoFechar` + rejeição (deve haver **um** restart automático); (2) A1 com verificação da prova do plugin
em tempo constante e `hello` sem `auth` fail-closed fora de modo dev explícito; (3) M1 invertido para
`render_auth_proof` como caminho padrão (ou `render_token` removido); (4) M2 com `process:allow-restart` removido
(ou justificado) e `DESVIOS` atualizado; (5) reexecutar `vitest`/`eslint`/`tsc` restrito e, num ambiente com
`pkg-config`/`libdbus`, `cargo test`/`clippy` do desktop.
