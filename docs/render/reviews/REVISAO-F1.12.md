# Parecer independente — F1.12 (`RenderSession`: store, máquina, câmera e entrada)

**Revisor:** subagente independente (não autor do card)
**Data:** 2026-11-21 · **Re-revisão:** 2026-11-21 (B1/A1/A2/M1–M4; §0) · **Verificação final:** 2026-11-21 (R1–R3; §0.5)
**Repositório:** `/run/media/dennylson/HD_1TB/Projetos/GitHub/Hestia`
**Branch/revisão:** `feat/render-enscape-like` / `87b57af5a698b43cc54de4d7b62cf75b7abda1cb` (lido de
`.git/HEAD` e `.git/refs/heads/feat/render-enscape-like`). **Não há `git` no `PATH`** deste ambiente, então
não foi possível rodar `git status`, diffar contra a base nem provar por diff que arquivos de outros donos
estão intactos. Os arquivos avaliados estão **modificados no working tree** (mtime 13:51–15:12; as correções,
14:43–15:12) e o último commit do log é de 12:59:44 — ou seja, a revisão é do working tree não commitado, não
de um commit. Os gates rodaram às 14:59–15:21.
**Escopo:** card F1.12 de `PLANO-F1.md`; `FLUXO §3` (3.1–3.8) e `§9 E1/E2/E3`; `UI §6.3/§6.4`;
`packages/plugin-api/src/renderProtocol*.ts`; `apps/web/src/render/{supervisor,transport}.ts`.
**Arquivos revisados:** `apps/web/src/render/session/{types,machine,storeBase,store,boot,preparo,snapshot,
canalCena,cameraSender,controlePausas,job,jobController,transporteSessao,helpers}.ts` e
`apps/web/src/render/camera/{orbit,fly,input}.ts` (+ os 7 arquivos `*.test.ts`).
**Limites:** nenhum código/spec/fixture foi editado; nenhum commit; a única escrita é este arquivo.
Sem subagentes; nenhum modelo fora de `opencode-go`; `deepseek-v4-pro` não foi usado.

---

## 0. Re-revisão 2026-11-21 (correções de B1/A1/A2/M1–M4)

**Veredito vigente de F1.12: APROVADO** (verificação final de 2026-11-21, §0.5). Os sete itens da
re-revisão (B1/A1/A2/M1–M4) e os resíduos R1–R3 foram corrigidos e têm teste; o caminho
`start → preview` fecha (o host envia o `welcome`) e os gaps de allowlist/cache/`done`×`cancel` estão
fechados. Permanecem apenas observações declaradas: R4 é dívida de **gate** (e2e real, fora do card), a
normalização de caminho é lexical (o Rust é a autoridade) e três baixos ficam registrados com justificativa
em `CORRECOES-F1.12.md §3`.

### 0.1 Evidência desta re-revisão

| Verificação | Resultado |
|---|---|
| `npx vitest run apps/web/src/render/session apps/web/src/render/camera` | **exit 0** — 7 arquivos, **92 testes verdes** (era 76; +16), 1,95 s |
| `npx vitest run tests/e2e/orbit-fly.test.ts` | **exit 0** — 1 teste verde (`T-V1-037`, supervisor fake) |
| `npx eslint apps/web/src/render/session apps/web/src/render/camera tests/e2e/orbit-fly.test.ts` | **exit 0**, 0 erros; 1 aviso de arquivo ignorado (`tests/e2e/**` está no `ignores` do `eslint.config.*:7` — o e2e não é lintado por desenho) |
| `tsc` restrito (fontes + testes das duas pastas + `tests/e2e/orbit-fly.test.ts`, flags de `tsconfig.base.json`) | **exit 0** |
| `NODE_OPTIONS=--max-old-space-size=6144 npx tsc -p tsconfig.json --noEmit` | **exit 2**, **11 erros, nenhum em `apps/web/src/render/**` nem em `tests/e2e/**`**: `editor/controller.ts` (2), `editor/paneView.ts` (4), `ui/render/RenderView.tsx` (3), `ui/usePaneCanvas.ts` (2) — todos do `ViewKind:'render'`/shell da **F1.13 concorrente**, ignorados conforme instrução (registrados em §0.4) |

### 0.2 Correções verificadas

| Item | Onde | Evidência |
|---|---|---|
| **B1** `welcome` host→plugin | `boot.ts:218-243` monta e **envia** o `welcome` (granted de `PROTOCOLO §2.3`, `cameraMode:'follow-hestia'`, `heartbeatMs:5000`, `resumed:false`, `render:{contract, sceneRevision, settingsRev, outputRoots, preview}`) logo após `hello`; `boot.ts:245-259` segue direto para snapshot/settings/câmera e espera **só o primeiro frame**; `boot.ts:198-212` rejeita apenas `error` fatal/queda. Sem root de saída, `shm` cai em `ws` (`boot.ts:222-224`). Fakes corrigidos (`store.test.ts:63-67`, `boot.test.ts:48-55` **recebem** o welcome); ordem provada em `boot.test.ts:104-125` (`['welcome','scene.snapshot','render.settings.set','camera.update']`), ausência de espera em `:133-140`, fallback `ws` em `:152-158`. |
| **A1** fila de cena | `canalCena.ts:60-77` (`definir`) e `:80-104` (`aplicarDelta`) enfileiram em **qualquer** estado que não `preview`/`paused`: `preparing`, still, `done` e `error`; `idle` aplica local (`:82-84`, `:106-114`); `aplicarPendentes` (`:116-138`) esvazia com snapshot vencendo deltas. Testes `store.test.ts:447-495` (preparing, error, `definirCena` em error). |
| **A2** fixtures/e2e/stale/busy | `tests/render/fixtures/job.pins.json` e `protocol.pixels.json` criados e consumidos (`store.test.ts:13`, `job.test.ts:152-167`); `stale_scene`/`stale_camera`/`stale_settings` e `busy` local em `store.test.ts:536-573`; `tests/e2e/orbit-fly.test.ts` com supervisor fake verde. |
| **M1** galeria em `done` | `machine.ts:175-193`: `done` não tem mais `galeria-abre` → `paused`; default mantém `done` (comentário no local). Testes `machine.test.ts:89-91` e `store.test.ts:575-585` (estado `done`, `result` preservado). |
| **M2** sinal do 1º frame | `storeBase.ts:216-224` cria o sinal **antes** de notificar a transição para `preparing`; `:251-253` reutiliza o sinal; `:301-303` anula depois de consumido; `store.ts:71-79` ignora frame fora de `preparing`/`preview`. Teste de frame precoce em `store.test.ts:497-512`. |
| **M3** cache de bbox | `orbit.ts:107-147` (`chaveDaMalha` = `mesh.hash` + `transform`, LRU de 512, contadores) e `:150-167`; `canalCena.ts` injeta o cache em `substituir`/`definir`/`aplicarDelta` e também no snapshot de `aplicarPendentes` (`:128`, R2 fechado). Teste `orbit.test.ts:39-59` prova acerto em delta e uma falta nova por hash novo. |
| **M4** reenvio e `Math.max` | `storeBase.ts:254-256` pina hash/pose; `:275-294` aplica `Math.max` nas revisões, reenvia `render.settings.set` se o hash/rev mudou e `envioCamera.forcar()` se a pose mudou. Teste `store.test.ts:514-534`. |
| bônus **b3/b5** | `transporteSessao.ts:39-41` projeta todo envio por `projectRenderMessage`; `machine.ts:144-146` força `pausa:'user'` no `pausar` sobre pausa automática. |

### 0.3 Ressalvas da re-revisão — status em 2026-11-21

| Item | Status |
|---|---|
| **R1** pasta de saída e allowlist | **Fechado** (detalhe em §0.5). `normalizarCaminhoSaida`/`pastaDentroDaRaiz` normalizam no `abrir` e na preparação; raiz relativa ou `..` acima da raiz vira `bad_output` **antes** de `backend.iniciar()`; troca de `dir` em `iniciarStill` é conferida contra `outputRoots`. Limite declarado: normalização **lexical** (symlink continua julgado pelo Rust, que é a autoridade). |
| **R2** cache do snapshot pendente | **Fechado**: `aplicarPendentes` passa `this.caixas` e há teste de acerto (`canalCena.test.ts`). |
| **R3** baixos | **Fechado no que cabia**: `done` após `cancelled` é descartado com registro do `jobId` e sem mudar estado; os outros três ficam **registrados com justificativa** em `docs/render/reviews/CORRECOES-F1.12.md §3` (pausa `hidden` exige transição que `FLUXO §3.3` não tem; `cameraRev` do pin pode virar `stale_camera` real; `fechar` fora da máquina é dívida de refatoração sem ganho funcional). |
| **R4** IDs no gate | **Aberto (fora do card)**: `T-V1-008/010/037` cobertos no recorte de código; e2e real no serviço e confirmação de `previa:'ws'` em F1.9/F1.14 seguem como dívida de gate. |

### 0.4 Nota de ambiente (F1.13 concorrente)

O `tsc` do workspace falhou **só** em arquivos da F1.13 em andamento (`editor/state.ts` mudou às 14:54;
`controller.ts`, `paneView.ts`, `usePaneCanvas.ts` e `ui/render/RenderView.tsx` ainda não acompanhavam
`ViewKind:'render'`/`RenderHud`). Nenhum erro em `apps/web/src/render/session/**`, `camera/**` ou
`tests/e2e/**`; o `tsc` restrito da F1.12 fechou verde. Não era regressão deste card. **Na verificação final
(15:19) a F1.13 fechou e o `tsc` global passou a exit 0/0 erro** — ver §0.5.

### 0.5 Verificação final 2026-11-21 (R1–R3)

| Verificação | Resultado |
|---|---|
| `npx vitest run apps/web/src/render/session apps/web/src/render/camera` | **exit 0** — 8 arquivos, **100 testes** (era 92; +8, incluindo `canalCena.test.ts`) |
| `npx vitest run apps/web/src/render` | **exit 0** — 12 arquivos, **150 testes** |
| `npx vitest run tests/e2e/orbit-fly.test.ts` | **exit 0** — 1 teste |
| `npx eslint apps/web/src/render/session apps/web/src/render/camera` | **exit 0**, 0 erro, 0 aviso |
| `npx eslint apps/web/src/render` (pasta inteira) | **exit 0**, 0 erro, 0 aviso |
| `tsc` restrito (fontes+testes das duas pastas + e2e) | **exit 0** |
| `NODE_OPTIONS=--max-old-space-size=6144 npx tsc -p tsconfig.json --noEmit` | **exit 0**, 0 erro — a F1.13 concorrente fechou desde a re-revisão |

#### R1 — fechado

- `helpers.ts:41-78` (`normalizarCaminhoSaida`) resolve `.`/`..`/barras, exige absoluto (POSIX, `C:\`,
  UNC), recusa vazio/NUL e `..` acima da raiz; `helpers.ts:81-90` (`pastaDentroDaRaiz`) usa fronteira de
  separador e caixa baixa em volume Windows. É normalização **lexical**; symlink continua julgado pelo Rust
  (`std::fs::canonicalize` + `starts_with`), que é a autoridade — limite declarado, não regressão.
- `store.ts:49-53` normaliza `captureDraft.dir` já no `abrir`; `storeBase.ts:223-241` (`raizesSaidaAtuais`)
  devolve as raízes normalizadas e `iniciarPreparo` (`:261-277`) converte falha em `bad_output` de sessão
  **antes** de `backendInfo:'iniciando'`/`transport.obter()` — teste prova `iniciarChamadas === 0`.
- `store.ts:166-183` (`iniciarStill`) normaliza a troca e confere `pastaSaidaPermitida`
  (`storeBase.ts:234-237`); fora das raízes → `error` escopo `job`/`bad_output`, sem `render.still.request`
  no fio. Testes `store.test.ts:608-650` cobrem raiz canônica, fora/dentro, relativa e `/../etc`.

#### R2 — fechado

- `canalCena.ts:122-133` passa `this.caixas` ao snapshot pendente; `estatisticasCaixas()` (`:41-43`) expõe
  os contadores para diagnóstico. `canalCena.test.ts:27-60` prova `acertos:1/faltas:1` no snapshot pendente
  e `faltas:2` quando uma malha de hash novo entra.

#### R3 — fechado no que cabia

- `done` após `cancelled`: `jobController.ts:155-165` guarda `ultimoCancelado` (`:44`, limpo em `:64`/`:137`)
  e registra o `jobId` em `console.debug` em vez de sumir; teste `store.test.ts:588-605` confirma estado
  `preview`, `result:null` e o registro. Escopo `cancelled` (`:196-202`).
- Os três baixos restantes estão **registrados com justificativa** em
  `docs/render/reviews/CORRECOES-F1.12.md §3`: pausa `hidden` só em `preview` (exige transição
  `preparing → paused` que `FLUXO §3.3` não tem — decisão do dono do fluxo); `cameraRev` do pin (incrementar
  em `definirCamera` trocaria falso “pose antiga” por `stale_camera` real do `CameraGate`); `fechar` fora da
  máquina (duplica transição, mas efeitos observáveis corretos e testados — dívida de refatoração). Confirmei
  no código que os três continuam como descritos (`controlePausas.ts:35-42`, `store.ts:90-96`,
  `store.ts:226-246`).

**Veredito final de F1.12: APROVADO**, com as observações de §0.3 (R4 é dívida de gate fora do card;
normalização lexical + os três baixos registrados).

---

## 1. Evidência da 1ª passada (2026-11-21, histórico)

> A evidência vigente é a de §0.1 (92 testes + e2e; `tsc` restrito verde). A tabela abaixo fica como registro
> do que foi executado antes das correções.

| Verificação | Resultado |
|---|---|
| `npx vitest run apps/web/src/render/session apps/web/src/render/camera` | **exit 0** — 7 arquivos, **76 testes verdes** (20 `store`, 10 `machine`, 11 `job`, 4 `boot`, 10 `fly`, 9 `orbit`, 12 `input`), 3,40 s |
| `npx eslint apps/web/src/render/session apps/web/src/render/camera` | **exit 0**, nenhum aviso |
| `tsc` restrito (fontes + testes das duas pastas; flags de `tsconfig.base.json`) | **exit 0** |
| `NODE_OPTIONS=--max-old-space-size=6144 npx tsc -p tsconfig.json --noEmit` (workspace) | **exit 0**, 0 erros (sem `NODE_OPTIONS` o processo estoura o heap de 2 GB — limitação do ambiente, não do código) |
| Inspeção cruzada `PROTOCOLO §2.1/§2.2` × `transport.ts` × `render-service/src/session.rs` | ver **B1** |

### 1.1 Limitações de ambiente

- Sem `git` no `PATH` (o mesmo já registrado em `REVISAO-F1.8.md`/`REVISAO-F1.10.md`): não há como provar
  que os arquivos de outros donos não foram tocados nem comparar com a base.
- `tsc` do workspace consome >2 GB e estoura o heap sem `NODE_OPTIONS`; com 6 GB terminou **exit 0, 0
  erros**. O `tsc` restrito às duas pastas (o gate do card) também está verde.
- Nenhum teste toca o sidecar real: a borda TS→Rust é validada por contrato (`renderProtocol*`), não por e2e.

---

## 2. Veredito da 1ª passada (histórico — superado por §0)

**REPROVADO.** O caminho de produção `start → preview` não fecha: o handshake espera um `welcome`
**que ninguém envia** (**B1**), contra `PROTOCOLO §2.2` e contra o próprio backend Rust. Os 76 testes passam
porque os dois `BackendFalso` fabricam o `welcome` como se ele viesse do backend, espelhando o defeito em
vez do protocolo. Além disso há uma falha de sincronização de cena (**A1**), um card que declara testes
fechados sem o e2e (**A2**) e desvios de máquina/UI/perf (**M1**–**M4**), mais seis baixos. O que está
correto — store fora do editor, 7 estados, pausas, câmera silenciosa, request sem pixel, progresso
monotônico, timeout e corrida `done`×`cancel` — está bem coberto por teste (§3).

> **Status em 2026-11-21:** B1, A1, A2, M1–M4 corrigidos em §0 e R1–R3 fechados na verificação final (§0.5).
> **Veredito vigente: APROVADO.**

---

## 3. O que está correto (com evidência)

1. **Store fora de `UiState`/`DialogKind`.** Nenhum arquivo de `session/` ou `camera/` importa o store do
   editor, React ou `zustand` (`grep` só encontra as menções em comentário). Os 7 estados estão em
   `types.ts:25` e a máquina é pura (`machine.ts`), testável sem DOM. ✓ `FLUXO §3.1 [P]`.
2. **7 estados e pausas.** `machine.ts:70-218` cobre as transições de `FLUXO §3.3`, inclusive
   `hidden`/`inactive`/`gallery` retomando só pelo evento correspondente (`machine.ts:134-139`) e `user` não
   retomando sozinha (`machine.ts:135,137`; teste `machine.test.ts:55-67` e `store.test.ts:233-242`). O
   `pausar` sobre pausa automática vira `user` (`machine.ts:140-142`). ✓
3. **Still.** Pins cena/câmera/settings/output em `storeBase.ts:289-310`; request montado com allowlist
   (`projectRenderMessage` + `validateMessageShape`) em `job.ts:191-218`; zero pixel/`data:image`
   (`job.ts:161-179`, `213-214`) — teste `job.test.ts:72-79`; progresso ≤10 Hz e monotônico
   (`job.ts:99-126`, teste `job.test.ts:95-121`); watchdog de timeout + `render.cancel`
   (`jobController.ts:204-215`, teste `store.test.ts:410-418`); `done` vence `cancel` quando chega antes
   (`jobController.ts:151-176` + guarda `terminal`, teste `store.test.ts:345-360`). ✓
4. **Boot/close.** Ordem hello → snapshot → settings → câmera → primeiro frame está em `boot.ts:203-235`
   (quanto ao `welcome`, ver B1). `close` repassa `bye`+terminate pelo supervisor (`transporteSessao.ts:168-176`
   → `supervisor.ts:470-477`), confirmação com job ativo em `store.ts:198-223` (`E6`). Snapshot/delta
   reutilizam `applyDelta` de `sceneSync.ts` (`canalCena.ts:80,101`); não há segunda forma de snapshot. ✓
5. **Câmera/entrada.** `definirCamera` não notifica (`store.ts:81-87`) e o envio é coalescido a 33 ms
   (`cameraSender.ts:87-125`); teste mede 0 notificações em 60 frames e ≤32 `camera.update`
   (`store.test.ts:263-283`). `W` é consumido com `preventDefault`+`stopPropagation`+
   `stopImmediatePropagation` em fase de captura (`input.ts:224-228`, teste `input.test.ts:76-86`);
   `input`/`textarea`/`select`/`contenteditable`/`role=slider` não movem (`input.ts:98-107`, teste
   `input.test.ts:96-107`); `F`/`Home`/`Esc` em `input.ts:200-207`; `Ctrl+S/Z/Y` passam e `Ctrl+Enter`
   captura (`input.ts:186-195`); a matemática de `orbit.ts`/`fly.ts` não importa projeto nem câmera 3D
   (só `@hestia/plugin-api`). ✓ `T-V1-037` na parte unitária.
6. **Estado de cena.** `sceneRevision` e `pendingDeltas` no snapshot vêm de `canalCena`
   (`storeBase.ts:140-142`); delta durante o still é enfileirado e aplicado ao voltar (`canalCena.ts:69-75`,
   `92-113`), sem resetar a câmera (teste `store.test.ts:284-291,377-388`). ✓

---

## 4. Achados da 1ª passada (histórico — status em §0.2)

> B1, A1, A2 e M1–M4 foram corrigidos e verificados na re-revisão de 2026-11-21 (§0); o texto abaixo é o
> registro do diagnóstico original. Os baixos marcados em §0.3/R3 continuam abertos.

### B1 — BLOQUEANTE: o handshake espera `welcome` do backend, mas `welcome` é host→plugin

**Onde:** `apps/web/src/render/session/boot.ts:185-201` (assinatura que resolve `welcomePromessa`),
`boot.ts:211-216` (`await` do `welcome`) e `boot.ts:198-201` (falha de backend). Fato complementar: em
`apps/web/src/render/**` **não existe** nenhum `enviar({t:'welcome',…})`; o `transport.ts:152-240` só faz
`hello → auth → auth.ok`; o supervisor só repassa mensagens.

**Por que é bloqueante:** `PROTOCOLO §2.1` define `hello` como plugin→host e `§2.2` define `welcome` como
**host→plugin** (com `granted`, `heartbeatMs`, `cameraMode`, `outputRoots`, `render.preview`). O backend Rust
confirma: `crates/render/render-service/src/session.rs:546-563` trata `Message::Welcome` como mensagem
**recebida** e só então preenche `peer.granted`/`peer.output_roots`. Logo, na produção:
`prepararSessao` nunca recebe `welcome` → espera 60 s (`timeoutPreparoMs`) → `error` `timeout`; a view nunca
chega a `preview`. Mesmo que não houvesse timeout, nunca haveria `welcome.render.outputRoots`, e o still
desktop cairia em `bad_output` (allowlist de pasta do still, `PROTOCOLO §3.6`).

**Por que os testes não pegam:** `boot.test.ts:40-80` e `store.test.ts:63-77` fazem o `BackendFalso` emitir
`welcome` em `iniciar()`. O fake modela o backend como remetente do `welcome`, exatamente o inverso do
protocolo — o teste espelha o defeito. Pior, `boot.test.ts:139` ("falha com timeout quando o welcome não
chega") **fixa** o comportamento errado: contra o serviço real, o `welcome` nunca chega por desenho do
protocolo, então esse caminho de timeout é o caminho normal.

**Correção:** depois de `backend.iniciar()` e do `hello` (que já vem pelo transporte), **enviar** o `welcome`
com `projectRenderMessage`/`validateMessageShape` (novo tipo `enviarConferindo(backend, {t:'welcome', …})`),
com `cameraMode:'follow-hestia'` (é o que o Rust espera, `dispatch.rs:574`), `granted` das capacidades
`render.*`/`scene.read`/`camera.*`/`events.subscribe`, `heartbeatMs:5000`, `resumed:false`,
`render:{contract, sceneRevision, settingsRev, outputRoots (F1.8/F1.16), preview: hello.previa}`; só depois
mandar snapshot/settings/câmera. Ajustar os fakes para **receberem** o welcome e falharem se ele não chegar
(ordem `welcome` < `scene.snapshot`), e registrar o `welcome` enviado no relatório do card. Se a decisão for
que o `welcome` pertence ao supervisor (F1.8), o card F1.12 **não** pode se declarar fechado antes disso e a
dependência tem de constar no relatório — hoje nenhum dos dois o envia.

### A1 — ALTO: delta de cena em `preparing`/`error` é aplicado localmente e nunca chega ao backend

**Onde:** `canalCena.ts:69-89` — `aplicarDelta` só enfileira em `rendering-still`/`done`
(`:69-75`); nos demais estados aplica em `this.cena` e só envia se `preview`/`paused` (`:87`). Em
`preparing` (e em `error` de job) o delta é **descartado do fio**. Contraste com `definir` (`:55-66`), que
enfileira em `preparing`/`rendering-still`/`done` mas **não** em `error`.
`storeBase.ts:271` só esvazia pendências quando `temPendentes()`.

**Consequência:** durante ~1 s de `preparing` (ou enquanto o banner de erro de job está aberto), uma edição
avança `sceneRevision` local sem avisar o backend; depois da volta a `preview`, o backend fica em revisão
anterior e o próximo `scene.delta` é recusado (`stale_base_revision`), até um `scene.resync` forçar o
snapshot. Fere `FLUXO §3.8` ("Deltas… enfileirados") e `E2/E3` (delta aplicado com revisão correta).

**Correção:** enfileirar sempre que o estado **não** for `preview`/`paused`/`idle`, nos dois caminhos
(`definir` e `aplicarDelta` — incluir `error`), e esvaziar em toda transição que volte a desenhar (hoje só
`job-cancelado`/`voltar-previa`/`dispensar-erro` chamam `aplicar-deltas`). Teste: delta em `preparing` →
depois do primeiro frame, um único `scene.snapshot`/`scene.delta` com a revisão nova.

### A2 — ALTO (de teste/cobertura): `T-V1-008`/`T-V1-010`/`T-V1-037` não fecham, só o recorte unitário

**Onde:** `MATRIZ-TESTES-V1.md:80,82,109` exige e2e com `job.pins.json`, `protocol.pixels.json` e
`e2e/orbit-fly`; no repo não existem esses fixtures/testes, e o card diz "fecha no host". O que existe é
unitário contra fake: `store.test.ts:304-432`, `job.test.ts:54-145`, `input.test.ts`. Não há nenhum caso de
`stale_scene`/`stale_camera`/`stale_settings` (o backend devolve `stale_*`) nem de "1 job ativo → 2º pedido
recusado" no fio.

**Correção:** não declarar `T-V1-008`/`010`/`037` fechados no relatório do card; marcar como "recorte
unitário verde, e2e pendente (F1.x/gate)" e adicionar ao menos o caso de `stale_*` no store (erro de job com
`code:'stale_scene'` → `error` escopo job, cena preservada). Isto não bloqueia o merge por si, mas o card
não pode se declarar "testes que fecha" sem eles.

### M1 — MÉDIO: `done` + galeria sai de `done` por uma transição que não existe em `FLUXO §3.3`

**Onde:** `machine.ts:185-186` (`done` + `galeria-abre` → `paused`/`gallery`). A tabela `FLUXO §3.3` não
tem linha `done → paused`; ela lista `back`/`navigate`/`settings-change` → `preview`, `still-request` e
`close`. Ao fechar a galeria (`galeria-fecha`) o estado vai para `preview`, não volta a `done`, perdendo o
foco no resultado (que `§3.2` promete manter em `done`).

**Correção:** ou abrir a galeria como sobreposição sem mudar o estado em `done`, ou registrar a transição
`done → paused(gallery)` no dono de `FLUXO` (decisão, não código) e testar o retorno a `done`. Enquanto
não houver decisão, manter a tabela como está e não inventar a transição.

### M2 — MÉDIO: sinal do primeiro frame é criado **depois** de notificar; frame fora de hora pode travar a preparação

**Onde:** `storeBase.ts:247` (`notificar()` do `preparing`) e `:248` (`this.primeiraFrame = …`), resolvido por
`store.ts:71-77`. Um assinante que reaja ao snapshot `preparing` chamando `primeiroFrameApresentado()` (ou
qualquer frame do canvas antes da hora) incrementa `frames`, marca `firstFrameAt` e **não** resolve o sinal
que ainda não existe; `prepararSessao` então espera o `timeoutMs` inteiro e termina em `error` `timeout`.

**Correção:** criar o sinal antes do `notificar()` do `preparing`; em `primeiroFrameApresentado`, ignorar
(o sinal) quando o estado não for `preparing`/`preview`, e anular o sinal após resolver.

### M3 — MÉDIO: `caixaDaCena` varre todos os vértices a cada snapshot/delta na thread da UI

**Onde:** `orbit.ts:84-121` (transforma cada posição de cada malha para a bbox) chamado em
`canalCena.ts:44,63,86,97,107,111`. Para a cena de referência (1 M triângulos ≈ 3 M vértices) isso é dezenas
de ms por delta, na thread principal, no meio da prévia — um engasgo a cada delta (cadência de até 1,5 s,
`E3`). A bbox só é usada para a câmera inicial e para `F` (`input.ts:335-338`).

**Correção:** calcular sob demanda (`F`/`Home`) e/ou cachear por `mesh.hash` (recalcular só malhas novas);
nunca no caminho de `aplicarDelta`/`definir`.

### M4 — MÉDIO: settings/câmera alterados durante `preparing` não são reenviados; revisões regridem em `aoConcluir`

**Onde:** `storeBase.ts:249-257` captura `settings`/`camera` no início; `store.ts:132-143` só envia
`render.settings.set` quando o estado já é `preview`/`paused`; `cameraSender.ts:101-107` descarta a pose fora
de `preview`. Em `storeBase.ts:267-268`, `settingsRev`/`cameraRev` são sobrescritos pelos valores do boot. Se
o painel mudar algo nesse intervalo, o backend fica com os valores antigos e as revisões regridem sem
`set` correspondente.

**Correção:** ao concluir a preparação, comparar `settingsHash`/pose com o que foi enviado e reenviar se
divergirem (ou simplesmente `envioCamera.forcar()` + `settings.set` quando `settingsRev` mudou desde o
início); nunca reduzir os contadores (`Math.max` com o valor atual).

### Baixos

- **b1 — `abaOculta` só arma em `preview`** (`controlePausas.ts:36-42`): aba ocultada durante `preparing`
  entra em `preview` sem pausar e segue desenhando. A tabela `FLUXO §3.3` também não tem `preparing →
  paused`; decisão do dono do fluxo + reavaliar visibilidade ao entrar em `preview`.
- **b2 — `cameraRev` pode ficar atrás da pose pinada** (`store.ts:82-87` vs `storeBase.ts:302`): o pin usa a
  pose mais nova com a revisão do último envio (até 33 ms). Incrementar a revisão no `definirCamera` e só
  coalescer o envio.
- **b3 — `fio` não é projetado fora do boot** (`canalCena.ts:87,108,117`; `storeBase.ts:127`): `scene.delta`,
  `camera.update` e `scene.snapshot` vão crus, sem `projectRenderMessage`. O `T-V1-010` cobre o request, mas
  a regra "fio estrito" devia valer para toda saída.
- **b4 — `fechar` não passa pela máquina** (`store.ts:203-223`): duplica a transição e não aplica efeitos;
  hoje funciona, mas cria um segundo caminho para `idle`. Preferir `aplicarEvento({tipo:'fechar',
  confirmado:true})` + limpeza.
- **b5 — comentário ≠ código em `paused`+`pausar`** (`machine.ts:140-142`): o comentário diz que vira `user`,
  o código devolve `evento.motivo`. Hoje só `pausar()` chama com `'user'`, mas a guarda devia forçar `user`.
- **b6 — `done` só vence se chegar primeiro** (`jobController.ts:178-193`): `error cancelled` zera `this.job`,
  e um `done` posterior do mesmo `jobId` é ignorado em silêncio. O protocolo manda um único terminal e só a
  ordem `done`→`cancel` está testada (`store.test.ts:345-360`); registrar o `jobId` cancelado e aceitar um
  `done` imediatamente seguinte (ou logar o descarte) fecha a corrida nos dois sentidos.

---

## 5. Avaliação dos IDs do card (1ª passada — atualizada por §0.2/A2 e R4)

> Atualização de 2026-11-21: `job.pins.json`, `protocol.pixels.json`, os casos `stale_*`/`busy` e o e2e
> `orbit-fly` com supervisor fake agora existem e estão verdes; resta o e2e real no serviço para o gate (R4).

| ID | Situação nesta revisão |
|---|---|
| `T-V1-037` | **Recorte unitário verde** (0 notificação por frame, ≤30 Hz, `W` consumido, delta não reseta câmera, nada toca o projeto). E2E `e2e/orbit-fly` e "não suja o projeto" no app real **pendentes** (F1.13/F1.14). |
| `T-V1-008` (host) | **Parcial.** Pins/1 job/progresso/cancel/timeout/done×cancel cobertos por unitário; `stale_*`, `busy` no fio e "cancelar sem `.part`" dependem do serviço real (F1.10) e do e2e — e B1 hoje impede o fluxo real. |
| `T-V1-010` no request | **Verde no recorte**: request passa pela allowlist e o teste procura `data:image`/campos proibidos. O restante do ID (preview em canal separado) é de F1.9/F1.19. |
| `E1` | Estados da sessão (vazio não sobe backend, abertura, cancelamento) cobertos; aba/faixa/status são F1.13. |
| `E2` | Feedback imediato, etapas nomeadas e timeout cobertos; "backend ausente ≤5 s" mapeia para `backend_unavailable` (`boot.ts:208-209`), mas depende do supervisor e de B1 para chegar a `preview`. |
| `E3` | Navegação, pausas hidden/inactive/user e delta sem resetar câmera cobertos no unitário; fps/HUD e integração são F1.14. |

---

## 6. Recomendação (1ª passada — status em 2026-11-21)

> Status: itens 1–3 **atendidos** (B1/A1/A2/M1–M4 corrigidos e verdes em §0.2); o item 4 segue como próximo
> passo de gate (R4).

1. Corrigir **B1** (enviar `welcome`, ajustar fakes e ordem no teste) — sem isso o card não tem caminho de
   produção e nada de still pode ser verificado no serviço real.
2. Corrigir **A1** (fila de cena em todos os estados que não desenham) e encerrar **A2** declarando os IDs
   como recorte unitário, com o caso `stale_*` no store.
3. Tratar **M1** como decisão de fluxo (não como código inventado), **M2/M4** como correções de estado e
   **M3** como dívida de perf com dono/fase.
4. Só então rodar `T-V1-008`/`037` no app real e reexecutar `vitest`/`eslint`/`tsc` restrito + workspace.

**Veredito da 1ª passada: REPROVADO** (B1 bloqueante; A1/A2 altos; M1–M4 médios; seis baixos).
**Veredito vigente (verificação final 2026-11-21): APROVADO** — B1/A1/A2/M1–M4 fechados (§0.2) e R1–R3
fechados (§0.5); R4 é dívida de gate fora do card e os três baixos estão registrados com justificativa.
