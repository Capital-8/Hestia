# Integração ponta a ponta da view Render (F1.13/F1.14)

- **Escopo:** ligar `RenderSessionStore` real à `RenderView`, capacidades/`nomeShm`, ações/HUD, A2/A3,
  médios da F1.13 e correções restantes da F1.14 (A2/M2/M4/M5). Sem commit; `git` ausente no ambiente.
- **Arquivos novos:** `render/integracao/{sessaoView.ts,cenaHost.ts,planoPrevia.ts}` (+ testes),
  `editor/renderViewSessao.ts` (+ teste).
- **Alterados:** `App.tsx`; `editor/renderView.ts`; `editor/i18n/areas/render.ts`; `render/transport.ts`;
  `render/supervisor.ts`; `render/session/{types,boot,storeBase,store}.ts`;
  `ui/render/{RenderView,RenderStage,RenderHud}.tsx`; `ui/render/renderView.css`;
  `ui/render/panel/RenderPanel.tsx`; `ui/StatusBar.tsx`; `docs/render/DESVIOS.md`.

## O que foi ligado

1. **Sessão:** `IntegracaoRenderView` abre a sessão no efeito da aba (supervisor → `hello`/`welcome` →
   snapshot/settings/câmera → primeiro frame), espelha o snapshot na casca (`state`/`backend`/`paused`/
   `capacidades`) e fecha com `bye`. Captura só habilita em `backend: ready`.
2. **Capacidades:** `hello` passou a carregar `features`/buffer/`webgpu` em `transport` → `supervisor` →
   `backendInfo` → `capacidadesDaSessao`; `previa` nunca é `none` (`planoPrevia` anuncia `ws` com motivo).
3. **Ações/HUD:** Enquadrar/Repor/Capturar/Pausar/Galeria vão à sessão; HUD mostra `pausado` real e backend
   pelo perfil; galeria pausa com motivo `gallery` (pausa manual preservada).
4. **A2:** `atalhoGlobalNaViewRender` deixa `Ctrl/Cmd+S/Z/Y`, `F1` e `?` chegarem ao `editor.key` e
   `preventDefault` em `Ctrl+S` (sem “Salvar página”).
5. **A3:** painel, navegação e câmera em `sessionStorage` (`renderViewSessao`), restaurados ao reabrir/F5.
6. **Médios:** galeria cita **F4**; HUD/painel consomem `rv_*`/`rv_panel_*`; botões 32 px (44 no toque) no
   canto direito; `message` só carrega erro real; abrir/fechar galeria não retoma pausa manual.
7. **F1.14:** `frameId` aceito por geração nova (reset quando o supervisor volta a `pronta`), `nomeShm` nas
   dependências do canal, chip de orientação e repouso de 6 s do HUD.

## Desvios registrados

- `DV-71`: não há comando Tauri para criar/registrar o segmento SHM (`registrar_fonte_previa`/
  `configurar_ambiente_previa` seguem sem comando); a view anuncia `ws` com motivo. Dono ARQ/APP, F1.14.
- `DV-72`: numa abertura fria direto no Render a cena 3D não está montada; o snapshot vai sem malha
  (`mesh: null`) até a cena viver. Dono APP/RENDER, F1.14 → F2.

## Gates

| Comando | Resultado |
|---|---|
| `npx vitest run apps/web/src/editor apps/web/src/ui apps/web/src/render --maxWorkers=2` | **exit 0** — 392 arquivos, **3336** verdes, 2 ignorados |
| `npx eslint` (arquivos tocados, `render/`, `ui/render/`) | **exit 0**, sem avisos |
| `NODE_OPTIONS=--max-old-space-size=8192 npx tsc -p tsconfig.json --noEmit` | **exit 0** |
| `tsc --strict --noUncheckedIndexedAccess --noUnused*` no escopo novo | **exit 0** |
| `node scripts/audit-i18n-hardcoded.mjs` | HUD/RenderPanel limpos; resta `panel/OutputSection.tsx` (dívida F1.15) |

## Pendências

- `DV-71`: ponte Tauri para o SHM (comando + criação antes do spawn).
- `DV-72`: snapshot com malha na abertura fria (cena 3D sob demanda para o Render).
- Captura desktop exige `output.dir` no projeto (comportamento do contrato; o painel já o expõe).
- Textos internos de `OutputSection`/seções do painel seguem em PT (dívida F1.15, fora deste card).
- Confirmação de fechamento com still vivo não é perguntada na UI; fechar a aba cancela o job.
