# Correções da re-revisão F1.12

**Data:** 2026-11-21 · **Branch:** `feat/render-enscape-like` · **Sem commit**
**Base:** `docs/render/reviews/REVISAO-F1.12.md` §0 (veredito COM RESSALVAS)
**Escopo:** R1, R2 e os baixos de R3 que cabiam sem decisão de fluxo.
Nenhum arquivo de `apps/web/src/editor/**`, `ui/**`, `crates/**`, `preview/**` ou `panel/**` foi editado.
Sem subagentes; nenhum modelo fora de `opencode-go`.

## 1. R1 — pasta de saída e allowlist

| Ponto | Correção | Teste |
|---|---|---|
| Canonicalização | `helpers.ts` ganhou `normalizarCaminhoSaida` (resolve `.`/`..`/barras, exige absoluto, recusa `..` acima da raiz e NUL) e `pastaDentroDaRaiz` (fronteira de separador, case-insensitive em volume Windows). | `store.test.ts` — “canonicaliza a raiz do welcome e a pasta do pedido” |
| Abertura | `store.ts:abrir` canonicaliza `captureDraft.dir`; `storeBase.ts:iniciarPreparo` recusa raiz relativa com `bad_output` **antes** de `backend.iniciar()` e envia `welcome.render.outputRoots` já canonicalizado. | “raiz relativa na abertura vira bad_output de sessão e não sobe backend”; “`..` acima da raiz do caminho também é recusado” |
| Troca depois de abrir | `iniciarStill({dir})` normaliza e confere contra `this.outputRoots` (as raízes negociadas); fora da allowlist → `error` escopo `job`, `code:'bad_output'`, sem `render.still.request`. Dentro → atualiza o rascunho canonicalizado. | “troca de pasta fora das raízes vira bad_output sem pedido no fio”; “troca dentro da raiz é aceita e canonicalizada” |

Limite declarado: a canonicalização é **lexical** (não resolve symlinks); o backend continua a autoridade
(`std::fs::canonicalize` + `starts_with(root)`). Um symlink dentro da raiz que aponte para fora ainda é
recusado pelo Rust com `bad_output`, como antes.

## 2. R2 — cache no snapshot pendente

- `canalCena.ts:aplicarPendentes` passou a chamar `caixaDaCena(snapshot, this.caixas)`; o caminho
  “snapshot durante `preparing`/still/`done`/`error`” não revarre mais a cena inteira.
- `CanalCena.estatisticasCaixas()` expõe `acertos`/`faltas` só para diagnóstico/teste.
- `canalCena.test.ts` (novo): snapshot pendente reusa a caixa (`acertos:1`, `faltas:1`) e, com uma malha
  de hash novo, só ela é varrida (`faltas:2`).

## 3. R3 — baixos

**Corrigido**

- **`done` após `cancelled`:** o controlador guarda o último `jobId` cancelado; um `render.job.done`
  imediatamente seguinte é descartado com `console.debug` (registro) em vez de sumir em silêncio. Teste
  “done que chega depois de cancelled é descartado com registro e não muda o estado”.

**Registrado (não corrigido — decisão ou risco maior que o baixo)**

- **Pausa `hidden` só em `preview`** (`controlePausas.ts`): armar em `preparing` exige a transição
  `preparing → paused(hidden)`, que não existe em `FLUXO §3.3`. É decisão do dono do fluxo, não código.
- **`cameraRev` do pin**: o pin usa a pose nova com a revisão do último envio. Incrementar em
  `definirCamera` faria o pin pedir uma revisão que o backend ainda não aceitou/pendeu
  (`CameraGate::accepts_revision`) e poderia trocar um falso “pose antiga” por `stale_camera` real; a
  correção certa é reservar a revisão no envio ou forçar `camera.update` antes do pedido. Fica para o
  dono da câmera/F1.14.
- **`fechar` fora da máquina** (`store.ts`): duplica a transição, mas o efeito observável (cancelar job,
  `bye`+terminate, limpar canal/sinal) está correto e testado. Migrar para `aplicarEvento({tipo:'fechar'})`
  mexeria em ordem de efeitos assíncronos sem ganho funcional; registrado como dívida de refatoração.

## 4. Comandos e exit codes

| Comando | Exit | Resultado |
|---|---:|---|
| `npx vitest run apps/web/src/render/session apps/web/src/render/camera` | **0** | 8 arquivos, **100 testes** (era 92; +8) |
| `npx vitest run apps/web/src/render` (extra) | **0** | 12 arquivos, **150 testes** |
| `npx vitest run tests/e2e/orbit-fly.test.ts` (extra) | **0** | 1 teste |
| `npx eslint apps/web/src/render/session apps/web/src/render/camera` | **0** | 0 erro, 0 aviso |
| `tsc` restrito (fontes+testes das duas pastas + `tests/e2e/orbit-fly.test.ts`) | **0** | — |
| `NODE_OPTIONS=--max-old-space-size=6144 npx tsc -p tsconfig.json --noEmit` | **0** | 0 erro (nesta rodada a F1.13 concorrente já fechou) |

## 5. Arquivos tocados

`apps/web/src/render/session/{helpers,storeBase,store,canalCena,jobController}.ts`,
`apps/web/src/render/session/{store.test,canalCena.test}.ts`,
`docs/render/reviews/CORRECOES-F1.12.md`.

Sem commit. `git` não está no `PATH` deste ambiente; a evidência é do working tree, não de um diff.
