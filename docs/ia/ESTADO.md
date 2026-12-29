# Estado do canal de IA

Atualizado: 2026-11-22 21:00 UTC. **MCP fechado; chat nativo em execução.**

## Fase 1 — MCP: fechado

- 53 ações registradas, 682 testes verdes somando as áreas (por pasta; a rodada única de 692 foi morta por carga, sem
  falha reproduzível), build de produção ok e **E2E verde** com 6 imagens (planta, 3D, 3D com câmera, planta com bbox,
  corte e prancha).
- Lacunas documentadas como pós-MCP: `etiqueta.todos`, `abertura.numerar`, lote de `addViewSheet`, concessões V2 na tela
  de Ferramentas externas e derivação massa→pisos/paredes.

## Fase 2 — chat nativo (em execução)

- Contrato em `packages/action-api/src/chat.ts` (`ChatThread`, `ChatMessage`, `ChatEvent`, limites, `fitChatHistory`).
- `c1-chat-bridge`: **concluído** — `chat.info/send/cancel`, streaming SSE, `chat.event` no WS 1.2, chave só no
  bridge, imagens `image_url`; 59 testes em `tests/mcp`, tsc/eslint limpos. Tool calling fica para 2.5.
- `c2-chat-panel`: **concluído** — painel host-owned com histórico por projeto (IndexedDB + fallback), streaming,
  parar/limpar/exportar `.md`, conexão ao bridge; 81 testes em `chat`+`session`, tsc/build ok.
- `c3/c4` (config pelo painel): `chat.configure` + wizard/auto-conexão; chave só no bridge, base/model lembrados.
- `c5` (lista de modelos): **concluído** — `chat.models` no bridge (OpenAI/Ollama, dedupe, ordem, 500, timeout,
  chave redigida); 71 testes em `tests/mcp`.
- `c6` (seletor): **concluído** — campo pesquisável (`datalist`) + “Buscar modelos”/“Atualizar”, contagem e fallback
  manual; 106 testes em `chat`+`session`.
- `c7/c8` (**tool calling**): **validado no app real** — o chat criou uma sala 4×5: 4 paredes, piso, forro,
  ambiente, porta, janela e **22 cotas** (rev 43), tudo por `hestia_action` com `apply:true` e um desfazer por lote.
  83 testes em `tests/mcp` + 117 em `chat`+`session`. Ajustes que destravaram: sistema prompt, `sessionId` no RPC,
  confirmação de sessão antes de reusar e limite de 12 rodadas.
- **Fase 2.5** (depois): tool calling (ações com prévia) e subagentes por sessão.

## Fase 3 — plugin produto: entregue

- `plugins-exemplo/assistente-ambientes` (`com.hestia.assistente`): manifesto 2.x, diálogo, faixa e ação contribuída
  `ambiente.criar`; constrói sala/cozinha/banheiro/escritório chamando `parede.criar` ×4, superfícies, ambiente,
  aberturas e cotas do host — sem geometria própria.
- **7 testes** em `tests/plugins` (total 15), eslint limpo, `.hestiapkg` gerado (3 arquivos).
- Aberturas no mesmo lote resolvidas com `hostWall` (`id`/`a`/`b`) em `abertura.criar`, coberto por teste e pelo
  próprio plugin; `hostId` continua válido para paredes já aplicadas.
- Fase 2.5 (depois): tool calling (ações com prévia) e subagentes por sessão.

## Resultado

| Item | Estado |
|---|---|
| Contrato | `packages/action-api` — 33 testes |
| Ações do host | **45** + terreno/lote/massa/materiais (a6 em execução) |
| Suplementos | `ctx.actions`/`session`/`capture` + `contributes.actions[]` — 154 testes em `plugin-api` |
| Sessões/cursor | 56 testes; painel `?agent=1` |
| Bridge MCP | stdio + WS 1.1 + RPC 1.2 — 49 testes |
| Prancha em PNG | ✅ compositor canônico (moldura, carimbo, viewports), E2E com `prancha.png` |
| Câmera e recorte | ✅ `camera` (eye/target/up/fov) no 3D e `bbox` na planta; `hide/isolate` e section box ficam para depois |
| Runtime externo | ✅ RPC 1.2 (`actions.*`, `session.*`, `capture.run`); falta só a tela de concessões V2 |
| **G4 (ponte)** | cotas automáticas, etiquetar (planta de área) e prancha migrados ao registro; 119 testes do ribbon. Ferramentas interativas e UI pura ficam fora (documentado); PEDIDOs: `etiqueta.todos`, `abertura.numerar`, lote de viewports |
| **G5 (app real)** | `tests/e2e/agent-app.mjs`: casa térrea, 22 cotas, corte, prancha, 4 capturas e undo — **PASSOU** (rev 1→45) |
| **G6 (ecossistema)** | `assistente-ia` consome `ctx.actions`; `cotas-por-lado` contribui `cotas.lado`; 8 testes |
| **G7 (terceiro)** | `docs/ia/09-*`, `10-*`, `sdk/actions` com exemplo que roda |
| **Plugin produto** | `plugins-exemplo/assistente-ambientes` (`com.hestia.assistente`): diálogo + ação `ambiente.criar`, 7 testes, `.hestiapkg` gerado; aberturas no mesmo lote via `hostWall` |
| **Chat nativo** | painel + histórico por projeto + streaming + `.md` + wizard com **lista pesquisável de modelos** (`chat.models`); 106 testes |

## Regra de concorrência (dono, 2026-11-22)

**No máximo 2 subagentes ativos.** Acima disso a máquina trava. Quando um termina, **não se rotaciona outro na vaga**;
a próxima frente só começa quando a onda atual drenar (ou quando o dono pedir). O vigia foi ajustado para teto 2.

## Pendências conhecidas

1. **G4 residual** — migrados cotas, etiquetar (planta de área) e prancha; ficam `etiqueta.todos`, `abertura.numerar` e
   o lote de viewports (`addViewSheet`) como PEDIDO. Ferramentas interativas (parede/pilar/viga/sapata/terreno por
   ponteiro) e UI pura (painéis, zoom, vistas, publicação) ficam fora por decisão.
2. **Concessões V2 na tela** — o RPC 1.2 do externo já confere `actions.*`/`session.own`/`view.capture`, mas a tela de
   Ferramentas externas ainda mostra/persiste só as 5 capacidades 1.x.
3. **Bateria completa** — `npm run check` da raiz estoura memória; a verificação foi por pastas + `tsc` escopado + build.
4. Pequenas divergências documentadas: dois pareamentos 1.1 (agente em hex/único; plugin-api base64/mútuo) e mock com
   limites menores que o host.
5. **Câmera/recorte** — entregues `camera` e `bbox` (43 testes do capture/bridge); o E2E novo dessas duas capturas
   ainda não foi rodado por carga da máquina. `hide/isolate`/section box ficam para depois.
6. **a6 em execução** — `actions/site/terreno.test.ts` acusou `material inexistente: "mat_grama"` em rodada ampla;
   conferir e corrigir antes de registrar as ações de terreno/massa.

## Como repetir a prova

```
node tests/e2e/agent-app.mjs          # app real + bridge + casa térrea (G5)
npx vitest run tests/mcp tests/plugins
npx vitest run apps/web/src/actions apps/web/src/session apps/web/src/plugins
```

O vigia de RAM (`scripts/ia/ram-vigia.mjs`) foi encerrado ao fim da execução; para retomar:
`node scripts/ia/ram-vigia.mjs --watch 5000` (estado em `/tmp/opencode/hestia-ram.json`).

## Ambiente medido

| Item | Valor |
|---|---|
| RAM total | 7.769 MiB (piso D11: 500 MiB; reserva: 600 MiB por agente) |
| Núcleos | 24 |
| Node / npm | 26.13.1 / 11.20.0 |
| git | **ausente** (sem worktree/branch/commit; integração por dono de arquivo) |

## Observações de ambiente

- **`npx tsc -p tsconfig.json` estoura a memória** (OOM em ~2 GB de heap). Usar `tsc` escopado por pasta.
- O servidor reiniciou duas vezes durante a execução: o vigia foi religado e os agentes retomados por follow-up; nada
  gravado em disco foi perdido.
- Sem git: nenhuma frente usou worktree; `ui/ribbon/actions.ts` teve dono único (w1).

## Histórico da execução (frentes)

| Frente | Entrega principal |
|---|---|
| c0/i1 | contrato `action-api`, registro, ADR 0060, vigia de RAM, integração e correções de fechamento |
| a1-projeto | ações de projeto (níveis, unidades, defaults, renomear) |
| a2-documentacao | cotas automáticas, seção, prancha/viewport, texto, etiqueta, planta de área, tabelas |
| a4-modelo | parede, abertura, laje, piso, forro, cobertura, ambiente, editar/apagar |
| a3-conteudo | móveis, pilares/vigas/sapatas, famílias/componentes, grades, face paint, inclinação, cortina |
| a5-circulacao | escada (lance reto), rampa (reta), guarda-corpo (caminho) |
| q1 | consultas, revisão/conflito, captura planta/3D/corte, diff do ensaio |
| s1 | sessões, cursor ghost, lock, auditoria, painel, cliente WS |
| s1-rpc | handlers RPC (action/apply/query/capture/selection/cursor/schema/undo) |
| t1 | bridge MCP (stdio, 10 tools, mock) |
| t1-ws | servidor WebSocket RFC 6455, pareamento 1.1, `WsTransport` |
| s2 | `ctx.actions`/`session`/`capture` e ação contribuída |
| w1 | faixa dividida por área e ligada ao registro |
| e1/e2 | testes do mock e prova E2E no app real (G5) |
| d1 | guia do autor, referência e SDK |
| p1 | exemplos reais: assistente consumindo ações e `cotas-por-lado` contribuída |
