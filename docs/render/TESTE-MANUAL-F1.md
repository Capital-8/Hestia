# Teste manual da view Render (V1) — roteiro do dono

- **Objetivo:** abrir o Hestia, um projeto, clicar em **Render** e ver o preview — e registrar o que
  viu em um relatório curto que dê para agir.
- **Escopo:** view Render integrada (`reviews/INTEGRACAO-F1.13-F1.14.md`), F1.13/F1.14.
- **Quem testa:** o dono, pessoalmente, nesta máquina (Linux, AMD RX 580 / Vulkan, app Tauri).
- **Referências:** `docs/render/UI.md`, `docs/render/FLUXO.md`, `docs/render/DESVIOS.md`,
  `docs/render/BENCHMARK.md §5.1`, `docs/desktop.md`.
- **Regra:** não alterar código durante o teste. O que for defeito entra no relatório (§7) e vira card.
- **Fase atual:** **só o Caminho B (desktop/Tauri) é testável.** O **Caminho A (navegador) está
  bloqueado até a F1.17** (worker WASM/WebGPU) — ver §1 e §5.

---

## 0. Antes de tudo

```bash
cd /run/media/dennylson/HD_1TB/Projetos/GitHub/Hestia
node scripts/dev/check-render-env.mjs            # relatório do ambiente (exit 0 = sem FALHA)
node scripts/dev/check-render-env.mjs --desktop  # idem, mas exige o caminho desktop pronto
```

Copie a saída para o relatório. **FALHA** impede o teste; **AVISO** só bloqueia o caminho indicado
(web × desktop). Nesta máquina o script já aponta o que falta: `vulkaninfo`, `pkg-config`/`libdbus-1`,
`git` no PATH, `desktop/node_modules` e o sidecar `hestia-renderer-*`.

Nesta fase use **`--desktop`** (é o caminho que dá para testar): ele promove a AVISO→FALHA só nas
checagens do caminho desktop (GPU, pkg-config/libdbus, sidecar, `apps/web/dist`). Sem FALHA, o
roteiro dos §1–§4 segue; com FALHA, corrija antes de abrir o app.

## 1. Pré-requisitos

### Caminho A — navegador — ⛔ BLOQUEADO até a F1.17

> **Não teste o caminho navegador nesta fase.** A F1.17 (worker WASM/WebGPU no browser) **ainda não
> foi implementada**: no navegador a sessão entra em `preparing` → `timeout` com o canvas escuro
> (`docs/render/reviews/REVISAO-INTEGRACAO.md`; ver também `DV-61`, readback síncrono que trava no
> WebGPU). O que o `npm run dev` mostra hoje **não** é o render da view Render — não prometa nem
> anote resultado de render pelo navegador.

```bash
# F1.17 (prevista, ainda não entregue) — deixe pronto, mas não use para avaliar o render:
npm ci        # 1ª vez
npm run dev   # http://localhost:5173
```

- Voltar a ser testável quando a **F1.17** fechar (caminho não crítico, `docs/render/ROADMAP-V1.md §E4`).
- Quando isso acontecer, retome aqui: `npm run dev`, worker WASM/WebGPU, sem Vulkan nem Tauri.
- Se `npm run dev` reclamar de porta ocupada: `npm run dev -w @hestia/web -- --port 5174 --strictPort`.

### Caminho B — desktop (Tauri) — ✅ único testável nesta fase

**1) Dependências de build do Tauri no Debian/Ubuntu** (listadas só aqui; **não execute dentro do
teste** — rode uma vez, no preparo, com sudo):

```bash
sudo apt install build-essential curl wget file pkg-config libdbus-1-dev \
  libwebkit2gtk-4.1-dev libappindicator3-dev libayatana-appindicator3-dev \
  librsvg2-dev libxdo-dev libssl-dev patchelf vulkan-tools pciutils
```

| Pacote | Para que |
|---|---|
| `build-essential`, `curl`, `wget`, `file` | toolchain C/C++ e utilitários do `tauri build` |
| `pkg-config`, `libdbus-1-dev` | detectar `libdbus-1` (o `check-render-env.mjs` falha sem eles) |
| `libwebkit2gtk-4.1-dev` | WebView2GTK — sem ela o `cargo build` do `src-tauri` falha |
| `libappindicator3-dev` / `libayatana-appindicator3-dev` | bandeja/systray do app |
| `librsvg2-dev` | ícones SVG no bundle |
| `libxdo-dev` | `tauri` global shortcut/clipboard (dependência do crate) |
| `libssl-dev` | TLS (updater) |
| `patchelf` | `tauri build` corrige o ELF dos binários externos (sidecar) |
| `vulkan-tools`, `pciutils` | conferir GPU Vulkan (`vulkaninfo`, `lspci`) no teste |

**2) Frontend + sidecar + app:**

```bash
npm ci
npm run build                                  # gera apps/web/dist (frontendDist do tauri.conf.json)

# sidecar do renderizador (obrigatório antes de tauri dev/build) — script idempotente:
./scripts/dev/build-render-sidecar.sh          # build + cópia para o triple correto
./scripts/dev/build-render-sidecar.sh --check  # só verifica (exit 1 se faltar)

cd desktop && npm ci && npx tauri dev
```

- **Tempo de build:** sidecar `render-service` ~ poucos minutos (incremental: ~s); **1ª compilação do
  Tauri ≈ 47 min** (`desktop/src-tauri/target`); recompilações seguintes ~1–3 min. `npm run build`
  do front ~1 min.
- `npx tauri dev` **não** tem `beforeDevCommand`: ele embute `apps/web/dist`. Depois de mexer no
  front, rode `npm run build` na raiz **antes** de reiniciar o `tauri dev` (sem isso, o app mostra a
  versão velha do `dist`). Não existe servidor vite no caminho desktop.
- **Alternativa pontual ao sidecar:** `HESTIA_RENDERER_BIN=/caminho/hestia-renderer npx tauri dev`
  (o `render_spawn` lê essa variável; serve para testar um binário novo sem recopiar).
- O binário **não** entra no git (`desktop/src-tauri/binaries/LEIA-ME.md`).

**3) Se o evento `ready` não aparecer** (barra de status fica em `Preparando renderizador…` ou vira
`Renderizador: indisponível`), nesta ordem:

1. `node scripts/dev/check-render-env.mjs --desktop` — corrige toda FALHA (sidecar, `pkg-config`,
   `libdbus-1`, `apps/web/dist`, `desktop/node_modules`).
2. `./scripts/dev/build-render-sidecar.sh --check` — se exit 1, rode sem `--check`. Confirme o
   nome `hestia-renderer-<triple>` (`rustc -vV | sed -n 's/^host: //p'`) e o `externalBin`
   `binaries/hestia-renderer` no `tauri.conf.json`.
3. Confirme que `apps/web/dist` existe e é nova (`npm run build` na raiz) e reinicie o `tauri dev`.
4. Abra o DevTools (`F12`/atalho WebKitGTK) e procure `render`/`error`/`uncaught`; o `stderr` do
   sidecar fica no ring de 200 linhas do diagnóstico do app.
5. Cheque processo e porta: `pgrep -af hestia-renderer` e as portas 40767/45897/49374 (restos de
   sidecar antigo) — mate o resto (`pkill -f hestia-renderer`) e tente de novo.
6. Ainda sem `ready`? **É bloqueante** (§6): pare o teste e registre no relatório (§7).

## 2. O que abrir

1. **Projeto simples (primeiro):** em **Novo ▸ Abrir projeto**, abra
   `packages/engine/src/fixtures/casa-2-quartos.hestia.json`. Serve para isolar defeito de cena ×
   defeito de render.
2. **Projeto real (depois):** um projeto seu, com paredes/portas/janelas e materiais — o caso de uso
   de verdade.
3. Confirme que a vista 3D já abriu ao menos uma vez no projeto (evita `DV-72`, ver §5).

## 3. Checklist (faça nesta ordem e anote OK/defeito)

> Executado **no Caminho B (desktop/Tauri)**. O item `Renderizador: WASM` só faz sentido quando a
> F1.17 existir; nesta fase o esperado é `nativo`.

| # | O que fazer | O que é esperado |
|---|---|---|
| 1 | Aba **Vista ▸ Apresentação ▸ Renderizar** (repita a ação) | Abre **exatamente uma** aba Render (singleton); repetir ativa a mesma; nenhuma janela de SO |
| 2 | Olhe a tela | Docks (Propriedades, Navegador), Barra de Opções, Barra de Controle de Vista, ViewCube/NavBar e gizmos **somem**; barra de título, faixa e abas continuam |
| 3 | Olhe a faixa | Faixa contextual de Render: **Órbita, Voo, Enquadrar, Repor, Capturar imagem, Galeria, Pausar/Retomar, Fechar render**; **Panorama** e **Vídeo** aparecem **desabilitados** (v2), não escondidos |
| 4 | Olhe a barra de status (rodapé) | `Preparando renderizador…` → `Render ao vivo` + `Renderizador: nativo` (desktop) + `N elementos`; o evento `ready` (porta/pid/versão do sidecar) aparece no DevTools |
| 5 | Arraste no canvas / botão direito / roda | Órbita: orbita, desloca e dá zoom; HUD mostra `Arraste: orbitar · direito: deslocar · roda: zoom` |
| 6 | Tecle `2` (Voo), use `WASD`/`Q/E`, depois `Esc` | Voo entra e o `Esc` volta a Órbita; `W` **não** desenha parede |
| 7 | Tecle `F` e depois `Home` | `F` enquadra, `Home` repõe a câmera inicial; `1`/`2` alternam o modo; `?` abre a ajuda de atalhos |
| 8 | Clique em **Pausar prévia** no HUD e depois **Retomar** | Frame congela, status vira `Prévia pausada` (chip no HUD); retomar volta ao vivo |
| 9 | Clique em **Capturar imagem** (`Ctrl+Enter`) | Progresso/ETA; PNG gravado em `<projeto>/Renderizacoes` (ajustável em **Saída ▸ Pasta de destino**); galeria da sessão abre com a miniatura |
| 10 | Volte para a aba do projeto e retorne ao Render | Docks/barra de controle voltam intactos; ao voltar a prévia **retoma** sem reenviar a cena |
| 11 | Feche a aba (`×` ou **Fechar render**) e reabra por **Renderizar** | Sessão nova, mas câmera e painel restaurados (`sessionStorage`); com still em andamento, há confirmação |
| 12 | Com a aba Render aberta, tecle **F5** | Recarrega e restaura câmera/painel/estado da aba; **não** retoma um still em andamento |
| 13 | Repita 1–12 no projeto real | Mesmos resultados; anote fps e qualquer diferença (cena grande é onde aparece lentidão) |

## 4. Como medir fps e coletar logs

**fps (medição visual, sem ferramenta):**

- HUD do canvas (linha de estado): modo, resolução da prévia, **fps** e backend — leia em três
  momentos: (a) parado, (b) orbitando, (c) durante a captura.
- Anote também o que a barra de status mostra (`Renderizador: …`, `N elementos`).
- Referência de orçamento F1 (`BENCHMARK.md §5.1`): **preview 1080p ≥ 30 fps (alvo 60)**, frame time
  p95 ≤ 33,3 ms, primeira imagem ≤ 2 s, VRAM ≤ 1 GB. **Abaixo de 30 fps parado é defeito a relatar.**

**Logs:**

- Abra o DevTools (**no Tauri:** atalho do devtools do WebKitGTK — `F12` ou `Ctrl+Shift+I`) e filtre
  por `render`. (No navegador isso só faz sentido depois da F1.17.)
- Events que interessam: `ready` (porta/pid/versão do sidecar), `stats` (frames/latência) e qualquer
  `error`/`uncaught` da sessão. Se `ready` não vier, siga o roteiro de §1.3. O `stderr` do sidecar
  fica no ring de 200 linhas exposto no diagnóstico do app (não vai para o log do app).
- Guarde a saída de `node scripts/dev/check-render-env.mjs --desktop` junto com o relatório.
- Anexe o PNG capturado (§9) — ele é a evidência de imagem.

## 5. O que esperar (limitações conhecidas da F1 — `DESVIOS.md`)

Nada abaixo é defeito; é o que a F1 entregou por decisão declarada:

| Esperar | Desvio |
|---|---|
| **Caminho navegador sem render (bloqueado)**: a F1.17 (worker WASM/WebGPU) ainda não foi implementada — no web a sessão vai `preparing` → `timeout` com canvas escuro; **não avalie o render pelo navegador nesta fase** | `F1.17`, `DV-61` |
| **Sem sombra projetada** (nada escurece o chão) | `DV-50` (fecha em F2) |
| **Sem PBR/GGX**: só uma luz direcional Lambert | `DV-52` |
| **Sem textura amostrada**: material texturizado vira cor chapada | `DV-59` |
| Ambiente simples (hemisférico), sem IBL/SSAO | `DV-53` |
| **Céu = gradiente analítico + disco solar**, sem nuvens/física | `DV-51` |
| Sem bloom/DOF/sharpen; tonemap ACES com exposição manual | `DV-54`, `DV-57` |
| Captura com **1 amostra** (`samples` efetivo = 1) | `DV-65` |
| Sem grama/água, sem GI, sem luz artificial, Panorama/Vídeo desabilitados | `DV-01/02/07/05` |
| **Backend do canal de prévia: `ws`** no desktop (ponte Tauri para SHM ainda não existe, `DV-71`) e, no navegador, `ws` (`perfil_web`, válido só quando a F1.17 existir); `none` nunca aparece | `DV-71` |
| **Abertura fria direto no Render**: cena sem malha — só o ambiente aparece até a vista 3D montar (`DV-72`). Contorne abrindo a vista 3D antes | `DV-72` |
| Galeria mostra só as capturas da sessão (a completa é F4) | `UI §7` |
| Captura desktop exige **pasta de saída** configurada em **Saída** | contrato de `output.dir` |

## 6. Falha bloqueante × limitação conhecida

**Bloqueante (reprova o teste — parar e relatar):**

- A aba Render não abre, abre **duas**, ou abre janela de SO.
- Docks/opções/gizmos continuam visíveis na aba Render.
- Canvas **preto/vazio** sem mensagem, ou estado `error` sem diagnóstico.
- Nenhum backend (`Renderizador: indisponível`) **no Caminho B (desktop)**. No navegador isso é
  esperado até a F1.17 — não reprova; nem entra no relatório como defeito.
- Captura não grava PNG, grava fora da pasta do projeto, ou a app trava durante o job.
- `W` desenha parede, ou qualquer atalho do editor dispara na view Render.
- F5 fecha a aba Render, perde a câmera ou apaga o painel.
- Queda do processo (app ou sidecar) ao abrir/fechar a aba, ou processo órfão depois de fechar.
- fps **abaixo de 30 com a cena parada** em projeto simples.

**Limitação conhecida (não reprova — citar o `DV-NN` no relatório):**

- Caminho navegador sem render até a **F1.17** (`DV-61`) — o teste desta fase é desktop.

- Ausência de sombra, textura, PBR, bloom/DOF, nuvens; céu em gradiente (§5).
- Backend `ws` em vez de `shm`; captura lenta no 4K (`DV-66`); 1 amostra no still (`DV-65`).
- Cena sem malha na abertura fria (`DV-72`); cache de malha sem evicção em trocas de cena (`DV-67`).
- Textos de algumas seções do painel ainda em PT (dívida F1.15).
- Queda de fps **durante** a órbita (a qualidade reduz por desenho e refina ao parar).

## 7. Template de relato (copie e preencha)

```text
Teste manual view Render — V1
Data:            2026-11-__
Caminho:         desktop (tauri dev)   [navegador: bloqueado até F1.17]
Projeto:         <caminho do .hestia.json>  (simples / real)
Ambiente:        <saída de node scripts/dev/check-render-env.mjs --desktop>

O que viu (passo a passo do §3):
  1. OK — aba única, docks somem, faixa contextual correta
  2. OK — status "Render ao vivo · Renderizador: nativo · 128 elementos"
  3. DEFETO: <o que era, o que apareceu, como reproduzir em 1 linha>

fps:             parado __ · orbitando __ · capturando __   (orçamento: >= 30 parado)
Backend:         ws / shm   (conforme HUD e barra de status; só `ws` nesta fase)
Erros no console: <trecho ou "nenhum" — eventos ready/stats/error>
PNG capturado:   <caminho do arquivo> (anexar)
Limitações (DV): <DV-71, DV-72, ...>   ou  "nenhuma vista"
Veredito:        APROVADO PARA A PRÓXIMA FASE / REPROVADO — bloqueante: <...>
```

### 7.1 Relato do teste de 2026-11-21 (conduzido pelo coordenador, janela real via XTest)

```text
Teste manual view Render — V1
Data:            2026-11-21
Caminho:         desktop (tauri dev); navegador: bloqueado (F1.17 congelada)
Projeto:         projeto de casa do próprio dono (aberto da lista, sem salvar) — não o fixture casa-2-quartos
Ambiente:        RX 580 / RADV / Mesa 26.0.8; front reconstruído às 21:40; sidecar de 20:30 (commit 0d746584)
Método:          teclado e mouse injetados por XTest; imagens por captura XCB; verificação por diferença de pixels
                 (ferramenta: ~/hestia-tools/gui-hestia.py). Sem DevTools.

O que viu (passos do §3):
  1.  OK       — Vista ▸ Renderizar abre a aba Render (uma só).
  2.  OK       — docks (Propriedades, Navegador), barra de opções e gizmos somem; título, faixa e abas permanecem.
  3.  OK       — faixa Render: Navegação (órbita/enquadrar/voo), Capturar imagem, Galeria, Sessão (×);
                 Panorama e Vídeo aparecem desabilitados com selo v2.
  4.  PARCIAL  — status "Prévia · Renderizador pronto · Render ao vivo"; HUD "nativo". Não foi possível
                 conferir "N elementos" nem o evento `ready` (sem DevTools).
  5.  OK       — arrastar orbita (7,3 % dos pixels mudam), roda aproxima (16 %), botão direito desloca (7,8 %).
  6.  OK       — tecla 2 entra em Voo (HUD "Voo"), W/A/S/D/Q/E movem (4,5 %), Esc volta a "Órbita"; W não desenha parede.
  7.  OK       — F enquadra (10,2 %); Home repõe a câmera inicial com diferença exata de 0,00.
  8.  OK       — Pausar congela (diferença 0,00 mesmo mexendo a câmera); Retomar volta ao vivo (7,4 %).
  9.  DEFEITO  — "Capturar imagem" com "Pasta de destino" vazia → "Erro · pasta de saída obrigatória no desktop"
                 (D1). Com a pasta preenchida (/tmp/rend, depois caminho longo) o erro persistiu e nenhum PNG foi
                 gravado (D3). Não houve job no sidecar.
  10. PARCIAL  — ir para a aba do projeto: docks e faixa do editor voltam (OK). Voltar à aba Render: canvas PRETO,
                 sem sidecar vivo por > 25 s (D2). Possível relação com o estado de erro do passo 9; não isolado.
  11. NÃO EXECUTADO (ficou dependente do D2).
  12. OK       — F5 recarrega, restaura aba Render, painel e câmera (diferença 0,8 %); a prévia reaparece.
  13. —        — o projeto usado já era um projeto real do dono; o fixture simples não foi aberto.

fps:             parado 0 (o HUD mostra 0 porque a prévia só renderiza quando algo muda — `PreviewGate`); orbitando
                 e capturando: NÃO medido (sem leitura confiável do HUD durante o arraste).
Backend:         ws
Erros no console: não observável (sem DevTools).
PNG capturado:   nenhum (D1/D3).
Limitações (DV): DV-50/52/53/59 (imagem sem sombra/PBR), DV-71 (WS), DV-65.
Veredito:        REPROVADO PARA FECHAR O GATE F1 — bloqueante: passo 9 (captura não grava PNG) e passo 10 (prévia
                 não retoma após trocar de aba).
```

**Defeitos encontrados (viram o card F1.20, antes da F2):**

| ID | Defeito | Evidência | Correção esperada |
|---|---|---|---|
| **D1** | A interface diz "Vazio deixa o host escolher a pasta", mas `montarOutputSpec` (`render/session/job.ts:141`) **exige** `dir` no desktop; projeto não salvo não tem pasta padrão | erro "pasta de saída obrigatória no desktop" | no desktop, resolver a pasta padrão (`<projeto>/Renderizacoes`, ou a pasta de projetos do app para projeto sem arquivo) e **alinhar o texto da UI** |
| **D2** | Depois do erro de captura e de uma troca de aba, a volta à aba Render deixa o canvas preto e **nenhum sidecar** rodando | `ps` sem `hestia-renderer`; captura de tela preta | erro de `bad_output` de um job **não** pode derrubar a sessão nem impedir a retomada; garantir `retomar` ao reativar a aba (teste de sessão) |
| **D3** | Com a pasta digitada o erro de pasta continuou | status inalterado, sem job no log | investigar se o campo grava no rascunho (`commit.ts`) e se o erro anterior fica "pegajoso" na sessão |
| **D4** | Critério do roteiro "≥ 30 fps parado" não se aplica: o HUD mostra 0 fps com cena parada (a prévia só renderiza ao mudar) | HUD "0 fps" parado | reescrever o critério do §4/§6 para "fps ao orbitar" e medir de forma automática |

### 7.2 Reteste após o card F1.20 (2026-11-21)

Mesmo método do §7.1 (janela real, XTest, diferença de pixels), com o front e o app reconstruídos.

| Passo | Resultado |
|---|---|
| 9 — capturar sem pasta | **OK.** O still sai em `<Documentos>/Hestia/Renderizacoes/render.png` (aqui `~/Documentos/...`, locale pt-BR): PNG 1920×1080 RGBA de 2,3 MB; status "Concluído". Primeiro still gerado pelo botão do app |
| 9 — pasta digitada no painel | **OK** em teste unitário (`capturar` repassa o `output` atual do projeto); fora das raízes da sessão vira **aviso** e a prévia continua |
| 10 — trocar de aba e voltar | **OK.** Ao voltar, a prévia reaparece (casa visível, HUD "20 fps", "Prévia · Render ao vivo"); antes o canvas ficava preto |
| 12 — F5 | OK (do §7.1) |
| 11 — fechar e reabrir | não repetido (coberto por `store.test.ts`/`sessaoView.test.ts`) |

**Causas e correções:** D1/D3 — a pasta só valia se estivesse nas raízes do `welcome` e o botão ignorava o painel; agora há
pasta padrão do app (comando Tauri `render_pasta_saida_padrao`), o painel é repassado ao capturar e qualquer recusa de
captura é aviso (`rejeitarCaptura`), não falha de sessão. **D5 (novo)** — a captura pedia EXR (default do schema) e o
sidecar da F1 só produz PNG; `formatosDaCaptura` filtra pelos formatos anunciados. **D2** — o sidecar estava vivo; o
canvas era recriado e a prévia só publica quadro quando algo muda; o controlador repinta o último quadro (`esquecerUltimoQuadro`
limpa ao fechar a sessão). **Correção do §7.1:** meu `ps` procurava `hestia-renderer-x86…` e o processo se chama
`hestia-renderer`, então a afirmação "sem sidecar vivo" estava errada.

## 8. Referências rápidas

| Assunto | Onde |
|---|---|
| Passo a passo do fluxo (entrada → still → galeria) | `docs/render/FLUXO.md §2.2` |
| Layout, atalhos, estados, seções do painel | `docs/render/UI.md` (§3.2, §6.3, §7) |
| Placeholders e desvios da F1 | `docs/render/DESVIOS.md` §2.1 |
| Orçamentos de fps/frame time | `docs/render/BENCHMARK.md §5.1` |
| Integração que está sendo testada | `docs/render/reviews/INTEGRACAO-F1.13-F1.14.md` |
| Build desktop e sidecar | `docs/desktop.md`, `desktop/src-tauri/binaries/LEIA-ME.md` |
| Script do sidecar (build + cópia, idempotente) | `scripts/dev/build-render-sidecar.sh` (`--check` só verifica) |
| Checagem do ambiente do teste | `scripts/dev/check-render-env.mjs --desktop` |
| Por que o navegador está bloqueado (F1.17) | `docs/render/ROADMAP-V1.md §E4`, `docs/render/reviews/REVISAO-INTEGRACAO.md`, `DESVIOS.md DV-61` |
