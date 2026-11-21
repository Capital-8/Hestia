# UI — view Render (F0.4)

**Task:** F0.4 · **Data:** 2026-11-20 · **Branch:** `feat/render-enscape-like`
**Status:** proposta para o gate F0.7. Documento de produto/UI; não altera código.
**Escopo:** layout, navegação, painel de settings, estados visuais, acessibilidade e i18n da view `render` na v1.
**Comportamento e persistência:** ver `docs/render/FLUXO.md`. **Campos de atmosfera:** `SCHEMAS.md` §1.1 (forma) e `docs/render/enscape-like/SPEC-ATMOSFERA-V2.md` + `SPEC-ATMOSFERA-V2-COMPLEMENTO.md` (modelo físico; a `SPEC-ATMOSFERA` v1 é **histórica**). **Metas de desempenho:** `docs/render/BENCHMARK.md`. **Presets:** `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md` (F0.16) e `SCHEMAS.md` §3.

Convenções: **[C]** decisão/evidência já registrada · **[P]** proposta desta task · **[v2]** fora da v1.

---

## Resumo executivo

1. **Uma view, um palco.** A aba Render toma o lugar do `PaneGrid`, esconde os docks laterais e mostra canvas + painel de settings. A barra de título, a faixa e as abas continuam. **[C]**
2. **Aba contextual Render** na faixa, no mesmo padrão da aba contextual verde já usada pelo app. **Sem** Propriedades, **sem** Navegador, **sem** Barra de Opções, **sem** Barra de Controle de Vista, **sem** ViewCube, **sem** gizmos. **[C]**
3. **Canvas com HUD discreto**: modo (Órbita/Voo), resolução/fps, renderizador e dicas de teclado. HUD não é painel de edição.
4. **Painel direito de settings** com 8 seções e dois níveis (Básico/Avançado), largura 320 px, redimensionável, com presets no topo. **[P]**
5. **Navegação v1: órbita e voo livre.** Sem walk, gravidade ou colisão. **[C]**
6. **Materiais somente leitura + overrides** de cor/brilho/opacidade/mapeamento de textura. Editar o material do projeto é v2. **[C]**
7. **Estados explícitos**: vazio, carregando, prévia, renderizando, pausado, concluído, erro, GPU/permissão indisponível, renderizador web (WASM).
8. **Acessibilidade e teclado desde o desenho**: foco visível, atalhos sem conflito com o editor, progresso anunciado, contraste AA.
9. **i18n com chave nova por texto** (`rv_`) nos 7 idiomas do app; PT/EN são o par canônico, com termos do Revit em inglês quando existirem.
10. **Zero cópia de assets/código do Enscape**; a referência é comportamento e vocabulário, não implementação.

---

## 1. Princípios de desenho

1. **O render é apresentação, não edição.** Nada que sugira alterar o modelo aparece na tela.
2. **Uma decisão por região:** faixa = comandos; painel = ajustes; HUD = estado/navegação; status = mensagem.
3. **Silêncio visual.** Fundo neutro, pouca cor, uma única cor de destaque; o conteúdo é a imagem.
4. **Nada de janela dentro de janela.** Sem modal para settings; só confirmações destrutivas e a ajuda de atalhos.
5. **Consistência com o app.** Tokens, tipografia, alturas de barra e padrão de abas existentes; classes novas com prefixo `rv-`.
6. **Sem CSS inline.** O protótipo atual usa estilo inline; a view definitiva usa folha própria e tokens (`--panel`, `--line`, `--fg`, `--accent`, `--sheet`, `--shadow`).
7. **Tudo rotulado e alcançável por teclado.** Nenhum controle só por hover.
8. **Estado nunca é só cor.** Ícone + texto + `aria`.

---

## 2. Estrutura da tela

### 2.1 Wireframe amplo (≥1100 px)

```
┌────────────────────────────────────────────────────────────────────────────────────────────────┐
│ Hestia — Residencial Aurora                                ─    □    ×                         │
├────────────────────────────────────────────────────────────────────────────────────────────────┤
│ Arquivo  Arquitetura  Estrutura  Inserir  Anotar  Vista  Gerenciar  Modificar │  Render        │
│ Navegação              Captura                     Galeria       Sessão                        │
│ [Órbita][Voo][Enquadrar][Repor]  [Capturar imagem]  [Galeria]  [Pausar][Fechar]                │
├────────────────────────────────────────────────────────────────────────────────────────────────┤
│ ▣ Planta Térreo   │   ▣ 3D   │   ● Render ×                              +    »                │
├──────────────────────────────────────────────────────────────┼─────────────────────────────────┤
│                                                              │ Render      [Básico|Avançado]   │
│                                                              │ Preset [Fim de tarde ▾]         │
│                                                              │ ─────────────────────────────   │
│                 CANVAS — RENDER AO VIVO                      │ ▾ Atmosfera                     │
│                                                              │   Hora   14:30    ◐             │
│  ┌────────────────────────────────┐                          │   Data   20/11/2026             │
│  │ ÓRBITA · 1920×1080 · 32 fps    │                          │   Nuvens ●──────  40%           │
│  └────────────────────────────────┘                          │ ▸ Iluminação                    │
│                                                              │ ▸ Sombras                       │
│                                                              │ ▸ Texturas e materiais          │
│                                                              │ ▸ Terreno e contexto            │
│                                                              │ ▸ Câmera e exposição            │
│                                                              │ ▸ Qualidade                     │
│  ┌────────────────────────────────┐                          │ ▸ Saída                         │
│  │ Arraste: orbitar · direito: pan │                         │                                 │
│  │ roda: zoom · 1/2: modo · F: fit │                         │                                 │
│  └────────────────────────────────┘                          │                                 │
├──────────────────────────────────────────────────────────────┼─────────────────────────────────┤
│ Render ao vivo · Sol 14:30 · 3.412 elementos · Renderizador: nativo · Still 4K pronto          │
└────────────────────────────────────────────────────────────────────────────────────────────────┘
```

Observações:

- A aba Render é a única aba de render e mostra um ponto de "ao vivo" quando a prévia está rodando.
- O painel direito **não é** o dock de Propriedades: é um painel próprio (`rv-panel`), com cabeçalho, presets, seções e rolagem independente.
- O canvas ocupa toda a área restante; o HUD flutua sobre ele sem reservar espaço.

### 2.2 Wireframe estreito (<900 px)

```
┌──────────────────────────────────────────┐
│ Hestia — Aurora                 □   ×    │
├──────────────────────────────────────────┤
│ ▣ Planta  │  ▣ 3D  │  ● Render ×         │
├──────────────────────────────────────────┤
│                                          │
│              CANVAS                      │
│                                          │
│  ┌ ÓRBITA · 30 fps · Nativo ──────────┐  │
│  └─────────────────────────────────────┘  │
│                                          │
│  ┌ Painel                          ▲  ┐  │
│  └─────────────────────────────────────┘  │
├──────────────────────────────────────────┤
│ Sol 14:30 · Nativo · Still 4K pronto     │
└──────────────────────────────────────────┘
```

- Abaixo de 900 px, o painel vira **folha inferior** (45vh padrão, arrastável até 75vh), com puxador e o mesmo conteúdo.
- A faixa pode estar recolhida (`ribbonMin` já existe); o HUD continua acessível.
- Os botões do HUD viram uma linha única: modo, pausar, galeria, capturar.

### 2.3 Regiões, medidas e comportamento

| Região | Altura/largura | Comportamento |
|---|---|---|
| Barra de título | 32 px (existente) | Inalterada |
| Abas da faixa + faixa | 22 + 84 px (existentes) | Aba contextual Render selecionada por padrão |
| Abas de vistas | ~30 px (existente) | Aba Render única, fechável |
| Canvas | resto | Redimensiona com a janela; preserva aspecto da câmera |
| Painel | 320 px (280–420) | Redimensionável; largura salva na sessão |
| HUD | flutuante | Não intercepta clique fora dos botões |
| Barra de status | 26 px (existente) | Conteúdo de render, sem edição |

### 2.4 Componentes novos

| Componente | Classe | Responsabilidade |
|---|---|---|
| `RenderView` | `.rv-root` | Palco inteiro da view |
| `RenderCanvas` | `.rv-canvas` | Canvas + lifecycle do backend |
| `RenderHud` | `.rv-hud` | Modo, fps, resolução, dicas, botões |
| `RenderPanel` | `.rv-panel` | Settings em seções |
| `RenderSection` | `.rv-section` | Acordeão acessível (`aria-expanded`) |
| `RenderProgress` | `.rv-progress` | Barra/fases/ETA/cancelar |
| `RenderState` | `.rv-state` | Vazio/erro/indisponível |
| `RenderGallery` | `.rv-gallery` | Grade + detalhe |
| `MaterialOverrides` | `.rv-materials` | Lista + editor de override |

Todos usam tokens; nenhum estilo inline. A folha nova é `apps/web/src/ui/render/renderView.css` (a criar na implementação).

---

## 3. Barra superior, abas e status

### 3.1 Barra de título

- Inalterada. Título do app + nome do projeto.
- Indicador de alterações não salvas continua válido: mudar settings do render **suja** o projeto (é uma alteração de projeto); capturar uma imagem **não** suja.
- Nenhum botão novo na barra de título.

### 3.2 Faixa contextual "Render"

A faixa existente ganha a aba contextual `Render`, no mesmo verde suave das abas contextuais atuais. Ela é o **destino padrão** ao entrar na view; o usuário pode clicar em outra aba, mas as ferramentas de modelagem ficam indisponíveis enquanto o Render estiver ativo (U1).

| Painel | Item | Tipo | Atalho | v1 |
|---|---|---|---|---|
| **Navegação** | Órbita | alternador (pressionado quando ativo) | `1` | Sim |
| | Voo | alternador | `2` | Sim |
| | Enquadrar | ação | `F` | Sim |
| | Repor câmera | ação | `Home` | Sim |
| **Captura** | Capturar imagem | ação grande | `Ctrl+Enter` | Sim |
| | Panorama | ação desabilitada com selo "v2" | — | v2 |
| | Vídeo | ação desabilitada com selo "v2" | — | v2 |
| **Galeria** | Abrir galeria | alternador | `G` | Sim |
| **Sessão** | Pausar prévia | alternador | `P` | Sim |
| | Fechar render | ação pequena | — | Sim |

Regras:

- "Capturar imagem" fica desabilitado quando `rendering-still` ou quando o backend não está pronto, com tooltip do motivo.
- "Panorama"/"Vídeo" aparecem **desabilitados** (não escondidos): comunicam o roteiro sem prometer capacidade.
- Não há painel de "Aparência" na faixa: tudo que é ajuste vive no painel direito, para não duplicar.
- A faixa mantém o comportamento de recolher (`ribbonMin`) e de overflow (`FitRow`).

### 3.3 Barra de Opções

**Oculta** na view Render. Ela é contextual à ferramenta de edição e não há ferramenta de edição aqui. O espaço vai para o canvas.

### 3.4 Abas de vistas

- A aba Render entra em `openViews` como `{kind:'render'}`, com chave estável `render`.
- Rótulo: **"Render"** nos dois idiomas (nome do produto); tooltip: "Render — <nome do projeto>".
- Ícone: câmera (novo ícone `render`), consistente com a linha de ícones.
- Ponto de status: cheio enquanto a prévia roda; vazio quando pausada; spinner discreto durante preparo/still.
- Fechar (`×`): se houver still, confirma; senão fecha direto.
- **Singleton:** nunca duplica; "Renderizar" de novo ativa a mesma aba.
- Trocar de aba mantém a sessão e o backend vivos; a prévia pausa e retoma ao voltar. Fechar (`×`) encerra a sessão.
- O `PaneGrid` não é usado com render ativo: a view é de palco inteiro na v1. Split com render é v2 (D2 do FLUXO).

### 3.5 Barra de status

Conteúdo permitido:

| Elemento | Exemplo | Observação |
|---|---|---|
| Mensagem | "Render ao vivo · Sol 14:30" / "Renderizando 4K…" | `aria-live="polite"` |
| Job | "Still 62% · ~12 s · [Cancelar]" | Só durante job; clicar foca o cartão de progresso |
| Cena | "3.412 elementos" | Contagem do snapshot |
| Backend | "Renderizador: nativo" / "WASM" | Substitui o badge WebGL2/WebGPU da edição |
| Aviso | "Qualidade ajustada (WASM)" | Quando a GPU do navegador limita a qualidade |

Conteúdo **removido** na view Render: coordenadas, snap, ortogonal, gravidade, encaixes, filtro de seleção, orçamento de móveis, issues, badge de GPU de edição.

---

## 4. O que desaparece (e o que permanece)

| Elemento | Na view Render | Por quê |
|---|---|---|
| Dock de Propriedades | **Oculto** (não recolhido) | Não há edição de instância/tipo |
| Dock do Navegador | **Oculto** | Não há árvore de projeto no render |
| Barra de Opções | **Oculta** | Sem ferramenta de edição |
| Barra de Controle de Vista | **Oculta** | Escala/detalhe/estilo não se aplicam |
| ViewCube | **Oculto** | Navegação é órbita/voo, não vistas ortogonais |
| NavBar (zoom/fit do canto) | **Oculta** | Substituída por HUD + `F`/`Home` |
| Gizmos, alças, cotas temporárias | **Ocultos** | Sem seleção/edição |
| Contornos de seleção e destaques | **Ocultos** | Idem |
| Marcadores de snap e guias | **Ocultos** | Idem |
| Cursor de colaboração / presença | **Oculto** | Render não é colaborativo na v1 (D12) |
| Caixa de digitação de medida | **Oculta** | Sem ferramenta |
| Menu contextual do canvas | **Removido** | Só o menu do app (se houver) |
| Painéis de suplementos | **Ocultos** | São painéis de edição |
| Coordenadas/status de edição | **Removidos** | Substituídos por estado de render |
| Faixa de título / faixa / abas | **Permanecem** | Decisão congelada |
| Tema claro/escuro | **Permanece** | Canvas pode ter fundo próprio de apresentação |
| Tutorial / dicas de edição | **Oculto** | Não compete com a imagem |

**Regra de implementação:** o que "desaparece" sai do DOM (ou fica `hidden`), não apenas transparente. Nada invisível pode receber foco ou clique.

---

## 5. Canvas, HUD e progresso

### 5.1 HUD

Canto inferior esquerdo, sobre o canvas, com fundo quase opaco (nunca só opacidade):

```
┌──────────────────────────────────────────────────────────────┐
│ ● ÓRBITA   1920×1080   32 fps   Nativo                       │
│ Arraste: orbitar · direito: deslocar · roda: zoom            │
│ 1/2: modo · F: enquadrar · Home: repor · ?: atalhos          │
└──────────────────────────────────────────────────────────────┘
```

- **Linha 1 (estado):** modo, resolução da prévia, fps (média móvel de 1 s), backend.
- **Linha 2 (dica contextual):** muda com o modo:
  - Órbita: arrastar orbitar · direito deslocar · roda zoom.
  - Voo: `WASD` mover · `Q/E` descer/subir · `Shift` acelerar · mouse olhar · `Esc` sair.
- **Linha 3 (atalhos gerais):** `1/2` modo · `F` enquadrar · `Home` repor · `?` ajuda.
- Em repouso por 6 s, as linhas 2–3 somem e fica só a linha 1; qualquer movimento/tecla volta. Preferência "sempre mostrar" na sessão? Não na v1 (U2).
- Botões do HUD (canto inferior direito): pausar/retomar, abrir galeria, capturar. 32×32 px, `aria-label`, foco visível.
- O HUD **não** recebe o clique do canvas; apenas os botões são interativos.
- Em modo Voo, um pequeno indicador de velocidade (m/s) aparece na linha 1.

### 5.2 Indicador de orientação (não é gizmo)

- Pequeno chip no canto superior direito: `N` com uma rosa dos ventos estática + hora do sol (`14:30 · 52°`).
- Não é clicável, não gira com o mouse, não substitui o ViewCube. Serve para orientação e para conferir o sol.
- Em telas estreitas, o chip encolhe para `14:30`.

### 5.3 Quadro de captura (safe frame)

- Quando o aspecto da saída difere do canvas, o quadro da captura é desenhado com linha fina `--accent` e máscara fora dele (25% de escurecimento).
- Rótulo: `3840×2160 · 16:9` no canto do quadro.
- Por padrão aparece automaticamente nessa situação; pode ser desligado em Saída ▸ "Mostrar quadro de captura" (sessão).

### 5.4 Progresso

Sobre o canvas, centralizado na base, sem mudar o layout:

```
┌────────────────────────────────────────────────────────────────┐
│ Renderizando 3840×2160 · PNG + EXR                             │
│ ████████████████████████░░░░░░░░░░░░░░  62%                    │
│ Renderizando · 40/64 amostras · faltam ~12 s        [Cancelar] │
└────────────────────────────────────────────────────────────────┘
```

- `role="progressbar"` com `aria-valuemin=0`, `aria-valuemax=100`, `aria-valuenow` e `aria-valuetext` ("Renderizando, 62%, faltam 12 segundos").
- Fase + contagem quando o backend informar; senão só fase + %.
- **Cancelar** é o único botão; não há "pausar captura" na v1.
- O progresso aparece em ≤100 ms após o pedido; se o backend ainda não aceitou, o rótulo é "Preparando captura…".
- No estreito, o cartão ocupa a largura toda, acima do HUD/folha do painel.
- A barra não anima com `prefers-reduced-motion` (transição instantânea).

---

## 6. Navegação

### 6.1 Órbita (padrão)

| Gesto | Ação |
|---|---|
| Arrastar botão esquerdo | Orbitar em torno do pivô |
| Arrastar botão direito | Deslocar (pan) |
| Roda / pinça | Zoom (dolly) |
| Arrastar botão do meio | Pan (alternativa) |
| `←↑→↓` | Pan (teclado) |
| `+` / `-` | Zoom (teclado) |
| Duplo clique | **v2** (definir pivô por picking) |
| `F` | Enquadrar todo o modelo |
| `Home` | Repor a câmera inicial da sessão |

- Pivô inicial: centro da caixa do modelo.
- Zoom limitado para não atravessar o near plane; sem colisão.
- Sem gravidade, sem altura de olho fixa.

### 6.2 Voo livre

| Gesto | Ação |
|---|---|
| Arrastar botão esquerdo (ou direito) | Olhar (yaw/pitch) |
| `W` / `S` | Frente / trás no eixo da câmera |
| `A` / `D` | Esquerda / direita |
| `Q` / `E` | Descer / subir (mundo) |
| `Shift` | 3× velocidade |
| `Alt` | 0,3× velocidade |
| Roda | Ajusta a velocidade base (mostrada no HUD) |
| `←↑→↓` | Olhar pelo teclado (alternativa ao mouse) |
| `Esc` | Volta para Órbita |
| `F` / `Home` | Enquadrar / repor |

- Velocidade base padrão: 3 m/s; aceleração suavizada em ~150 ms; sem inércia após soltar.
- Sem colisão, sem pisar no terreno, sem walk. **[C]**
- **`Ctrl` não é modificador de velocidade**: `Ctrl+W` fecha a aba do navegador e não deve ser sequestrado. Acelerar é `Shift`; desacelerar é `Alt`.
- Em campos de texto do painel, `WASD` não move a câmera e os atalhos de navegação não disparam.

### 6.3 Tabela de atalhos

| Atalho | Onde | Ação | Observação |
|---|---|---|---|
| `1` | Canvas | Órbita | Também na faixa |
| `2` | Canvas | Voo | |
| `F` | Canvas | Enquadrar tudo | |
| `Home` | Canvas | Repor câmera | |
| `P` | Canvas | Pausar/retomar prévia | |
| `G` | Canvas | Abrir/fechar galeria | |
| `Ctrl+Enter` | View | Capturar imagem | Evita captura acidental |
| `Esc` | Voo | Voltar a Órbita | |
| `Esc` | Galeria | Fechar galeria | |
| `Esc` | `done` | Voltar à prévia | |
| `?` | View | Ajuda de atalhos | Overlay curto, fechável |
| `Tab` / `Shift+Tab` | View | Navegação de foco normal | **Nunca** prender o foco |
| `←↑→↓` | Órbita | Pan | Alternativa sem mouse |
| `←↑→↓` | Voo | Olhar | |
| `+` / `-` | Órbita | Zoom | |

Fora da v1: `Space` para "mão livre", `Shift+F` para "primeira pessoa", gravação de caminho.

### 6.4 Dono do teclado e conflitos

- Enquanto a view Render está ativa, o handler global do editor **não** deve interpretar teclas de ferramenta (`w`, `d`, etc.). A view registra o próprio handler no canvas e para a propagação.
- Teclas globais do app continuam: `Ctrl+S` (salvar projeto), `Ctrl+Z`/`Ctrl+Y` (desfazer/refazer settings), `Ctrl+Shift+Z`, `?` (ajuda), `F1` (se existir).
- Se o foco está em `input`, `select`, `textarea` ou num slider, as teclas de navegação não disparam.
- O canvas só captura teclas quando está focado; ao abrir a view, o foco vai para o canvas (intenção explícita do usuário) e o anel de foco aparece.
- `Esc` **não** fecha a view (evita perder a sessão por engano).

### 6.5 Toque e trackpad

| Gesto | Ação |
|---|---|
| Um dedo | Orbitar (Órbita) / olhar (Voo) |
| Dois dedos | Pan |
| Pinça | Zoom |
| Trackpad: dois dedos | Pan; pinça zoom; `⌘`/`Ctrl` + dois dedos = zoom do navegador (não interceptar) |

- Botões do HUD têm alvo mínimo de 32×32 px (44×44 no toque).
- Sem voo por gesto na v1; o modo Voo exige teclado.

---

## 7. Painel de settings

### 7.1 Estrutura

```
┌ Render ────────────────────────────────┐
│ [Básico] [Avançado]              [↺]   │
│ Preset  [Fim de tarde ▾]               │
├────────────────────────────────────────┤
│ ▾ Atmosfera                       [↺]  │
│   …                                    │
│ ▸ Iluminação                      [↺]  │
│ ▸ Sombras                         [↺]  │
│ ▸ Texturas e materiais            [↺]  │
│ ▸ Terreno e contexto              [↺]  │
│ ▸ Câmera e exposição              [↺]  │
│ ▸ Qualidade                       [↺]  │
│ ▸ Saída                           [↺]  │
└────────────────────────────────────────┘
```

- **Básico/Avançado** é global (um segmented control no topo), não por seção. Em Básico, campos avançados ficam ocultos; em Avançado, aparecem dentro da mesma seção.
- **Preset** no topo: 4 presets embutidos (§7.3). Aplicar é um passo de desfazer.
- **Reset da seção** (`↺`) e **reset do campo** (ícone no hover/foco) voltam ao padrão do projeto. O `↺` do topo restaura todos os settings do render (com confirmação, um passo de desfazer).
- Seções são acordeões acessíveis; "Atmosfera" aberta por padrão. Estado salvo na sessão.
- Cabeçalho fixo; conteúdo com rolagem própria; sem rolagem horizontal a 280 px.
- Rodapé fixo (opcional): "Alterações salvas no projeto" + indicador de alterações não salvas.
- Largura: 320 px; arrastar a divisória entre 280 e 420 px. Largura salva na sessão.

### 7.2 Convenções dos campos

| Convenção | Regra |
|---|---|
| Rótulo | PT/EN curtos, sentence case, unidade no sufixo |
| Controle | Slider + campo numérico para faixas; select para enums; toggle para bool; date/time picker nativo estilizado |
| Unidade | `°`, `m`, `s`, `K`, `EV`, `px`, `%` |
| Default | Mostrado no tooltip e no reset |
| Faixa | Validada no commit; sem clamp silencioso |
| Desfazer | Um passo por arrasto (transação), um por digitação confirmada |
| Erro | Abaixo do campo, texto curto + ícone; `aria-describedby` |
| Desabilitado | Cadeado + motivo no tooltip; `aria-disabled="true"`; nunca só opacidade |
| Ajuda | Ícone `?` com uma linha de explicação; sem links externos |
| Persistência | Indicada por "projeto" (padrão) ou "sessão" (chip discreto) |

### 7.3 Presets

| Preset | Hora | Nuvens | Cirros | Névoa | Exposição | Cor | Status |
|---|---:|---:|---:|---:|---|---|---|
| Meio-dia claro | 12:00 | 0,20 | 0,10 | 0 | Auto | 6500 K · 0 | **[P]** |
| Nublado | 10:00 | 0,80 | 0,40 | 0,10 | Auto | 6500 K · 0 | **[P]** |
| Fim de tarde | 17:30 | 0,35 | 0,20 | 0,05 | Auto | 5200 K · 0,25 | **[P]** |
| Noite | 21:30 | 0,25 | 0,10 | 0,10 | Auto | 6500 K · 0 | **[P]** |

- Aplicar um preset **substitui** os campos que ele define e preserva os demais; um único passo de desfazer ("Aplicar preset Fim de tarde").
- Presets do usuário e "Salvar como…" são v2 (D8 do FLUXO); o campo `presets` já fica reservado no projeto.

### 7.4 Atmosfera

**Básico**

| Rótulo PT / EN | Campo | Controle | Faixa / default | Origem |
|---|---|---|---|---|
| Data / Date | `date` | date picker | hoje | [C] |
| Hora / Time | `timeOfDay` | hora `HH:MM` + slider | 00:00–24:00 · 14:00 | [C] `g_hour` |
| Fuso / Time zone | `timeZone` | select | −12…+14 · sistema | [C] `g_timezone` |
| Latitude / Latitude | `latitude` | número | −90…90 · 0 | [C] |
| Longitude / Longitude | `longitude` | número | −180…180 · 0 | [C] |
| Norte verdadeiro / True north | `trueNorthOffset` | número | −180…180° · projeto | [C] |
| Nuvens / Clouds | `cloudDensity` | slider | 0–1 · 0,40 | [C] |
| Variedade / Variety | `cloudVariety` | slider | 0–1 · 0,50 | [C] |
| Cirros / Cirrus | `cirrusAmount` | slider | 0–1 · 0,30 | [C] |
| Trilhas / Contrails | `contrails` | stepper | 0–8 · 0 | [C] |
| Vento / Wind | `windStrength` | slider | 0–1 · 0,30 | [C] |
| Direção do vento / Wind direction | `windDirection` | ângulo | 0–360° · 0 | [C] |

**Avançado**

| Rótulo PT / EN | Campo | Controle | Faixa / default | Origem |
|---|---|---|---|---|
| Base das nuvens / Cloud base | `cloudBaseHeight` | número | 200–5000 m · 1200 | [C] |
| Espessura das nuvens / Cloud thickness | `cloudThickness` | número | 100–3000 m · 800 | [C] |
| Deslocamento X / Z | `cloudOffsetX/Z` | número | m · 0 | [C] |
| Névoa / Fog | `fogDensity` | slider | 0–1 · 0 | [C] |
| Altura da névoa / Fog height | `fogHeight` | número | 1–500 m · 50 | [C] |
| Passos da névoa / Fog steps | `fogSteps` | select + número | Auto / 8–96 · Auto | [C] |
| Modo do céu / Sky mode | `skyMode` | select | Cubemap / Tela / Alta · Cubemap | [C] |
| Atualização do céu / Sky update | `skyUpdateInterval` | número | 0–2 s · 0,10 | [C] |
| Placa de horizonte / Horizon plate | `horizonPlate` | select | Desligada / branca / deserto / floresta / montanhas / obra (`site`) / cidade (`town`) / urbano (`urban`) / chão branco (`whiteGround`) | [C] |
| Rotação do horizonte / Horizon rotation | `horizonRotation` | slider | 0–1 (=2π) · 0 | [C] |
| HDRI / Skybox file | `skyboxFile` | seletor de arquivo | `.hdr`/`.exr` · — | [C] |
| Rotação do HDRI / HDRI rotation | `skyboxRotation` | ângulo | 0–360° · 0 | [C] |
| Sol do ponto mais brilhante / Sun from brightest | `skyboxSunFromBrightest` | toggle | ligado | [C] |
| Brilho do HDRI / HDRI brightness | `skyboxBrightness` | slider | 0–2 · 1 | [C] |

- O HDRI mostra o nome do arquivo, o tamanho e um botão "Religar…" quando ausente.
- `skyMode` "Tela" e "Alta" podem reduzir fps: o campo mostra uma dica de custo.
- Mudanças pesadas (HDRI, modo do céu) mostram spinner na seção, sem bloquear a navegação.

### 7.5 Iluminação

| Rótulo PT / EN | Campo | Controle | Faixa / default | Nível | Origem |
|---|---|---|---|---|---|
| Intensidade do sol / Sun intensity | `sunIntensity` | slider | 0–2 · 1,0 | Básico | [C] |
| Intensidade da lua / Moon intensity | `moonIntensity` | slider | 0–2 · 1,0 | Básico | [C] |
| Tamanho da lua / Moon size | `moonSize` | slider | 0,5–5× · 1,0 | Básico | [C] |
| Brilho das estrelas / Star brightness | `starBrightness` | slider | 0–3× · 1,0 | Básico | [C] |
| Azimute do sol / Sun azimuth | `sunAzimuth` | leitura | ° | Avançado | [C] |
| Elevação do sol / Sun elevation | `sunElevation` | leitura | ° | Avançado | [C] |
| Posição manual do sol / Manual sun | `manualSun` | desabilitado | — | Avançado | v2 |
| Luzes artificiais / Artificial lights | — | desabilitado | — | Avançado | quando houver luminárias |

- Azimute/elevação são **somente leitura** na v1; o sol vem de data/hora/local. Override manual é v2.
- "Luzes artificiais" fica desabilitado com o motivo: "O modelo ainda não tem luminárias". Quando o modelo passar a ter elementos de luz, a seção liga sem redesenho; a edição de luzes é fase posterior.
- A leitura do sol acompanha a hora com uma linha "Nascer 05:42 · Pôr 18:31" (calculado no backend) — se o backend não fornecer, omitir. **[P]**

### 7.6 Sombras

| Rótulo PT / EN | Campo | Controle | Faixa / default | Nível | Origem |
|---|---|---|---|---|---|
| Sombras / Shadows | `shadowsEnabled` | toggle | ligado | Básico | [P] |
| Qualidade / Shadow quality | `shadowQuality` | select | Rascunho / Média / Alta / Ultra · Alta | Básico | [C] `r_sunShadowResolution` |
| Nitidez / Shadow sharpness | `shadowSharpness` | slider | 0–1 · 0,50 | Avançado | [C] `r_sunShadowSharpness` |
| Sombra das nuvens / Cloud shadow | `cloudShadow` | toggle | ligado | Avançado | [C] |
| Sombras por ray tracing / RT shadows | `rtShadows` | desabilitado | — | Avançado | F6 |
| Oclusão de contato / Contact shadows | `contactShadows` | desabilitado | — | Avançado | v2 |

- Desligar sombras deixa o campo de qualidade desabilitado.
- Ray tracing e oclusão de contato aparecem desabilitados com selo "Qualidade alta (F6)" / "v2".

### 7.7 Texturas e materiais

**Lista (somente leitura)**

```
Materiais do projeto                          [buscar…]
┌──────────────────────────────────────────────────────┐
│ ■ Concreto aparente                    [Substituir]  │
│ ■ Vidro incolor                        [Substituir]  │
│ ■ Madeira freijó                       ● substituído │
└──────────────────────────────────────────────────────┘
```

- Mostra apenas materiais usados pela cena, na ordem do projeto.
- Cena sem materiais: a lista mostra "Nenhum material na cena" e o editor de override fica indisponível.
- Selo "somente leitura" + texto: "Editar o material do projeto fica para uma próxima versão."
- "Substituir" abre o editor de override **inline** (não modal):

| Rótulo PT / EN | Campo | Controle | Faixa / default |
|---|---|---|---|
| Cor / Color | override `color` | cor | cor do material |
| Brilho / Gloss | override `gloss` | slider | 0–1 · valor do material |
| Opacidade / Opacity | override `opacity` | slider | 0–1 · valor do material |
| Escala da textura / Texture scale | override `textureMapping.scaleMeters` | número | m · valor do material |
| Rotação da textura / Texture rotation | override `textureMapping.rotationDeg` | ângulo | 0–360° · valor do material |
| Deslocamento / Texture offset | override `textureMapping.offsetMeters` | par X/Y | m · 0/0 |
| Repetir / Repeat | override `textureMapping.repeat` | toggle | valor do material |
| Remover substituição / Remove override | ação | — | — |

- O override não altera o **material do projeto**; é salvo em `Project.render.materialOverrides` (com desfazer).
- "Remover todas as substituições" no rodapé da seção, com confirmação.
- Material removido do projeto: o override fica órfão e é mostrado numa linha "Substituições sem material" com ação de limpar.
- "Editar material do projeto" desabilitado com selo v2.

**Qualidade**

| Rótulo PT / EN | Campo | Controle | Faixa / default | Nível | Origem |
|---|---|---|---|---|---|
| Qualidade de textura / Texture quality | `textureQuality` | select | Auto / 2K / 4K / 8K · Auto | Avançado | [P] |
| Filtro anisotrópico / Anisotropic filter | `anisotropy` | select | Auto / 1× / 4× / 8× / 16× · Auto | Avançado | [P] |
| Deslocamento / Displacement | `displacement` | desabilitado | — | Avançado | v2 |

### 7.8 Terreno e contexto

| Rótulo PT / EN | Campo | Controle | Faixa / default | Nível | Origem |
|---|---|---|---|---|---|
| Terreno / Ground | `groundMode` | select | Terreno do projeto / Plano neutro / Nenhum | Básico | [P] |
| Cor do piso / Ground color | `groundColor` | cor | `#9d9c96` (só plano) | Básico | [P] |
| Rugosidade do piso / Ground roughness | `groundRoughness` | slider | 0–1 · 0,95 (só plano) | Avançado | [P] |
| Contexto do entorno / Surroundings | `surroundings` | desabilitado | — | Avançado | v2 |

- "Terreno do projeto" usa o terreno modelado; se não houver, cai em "Plano neutro" com aviso no campo.
- "Nenhum" deixa o modelo flutuando sobre o céu; útil para still de produto.
- A placa de horizonte fica em Atmosfera ▸ Avançado (§7.4) para seguir a SPEC.

### 7.9 Câmera e exposição

**Câmera**

| Rótulo PT / EN | Campo | Controle | Faixa / default | Nível | Origem |
|---|---|---|---|---|---|
| Campo de visão / Field of view | `fov` | slider | 20–120° · 60° | Básico | [C] `r_fov` |
| Projeção / Projection | `projection` | select | Perspectiva (Ortográfica v2) | Básico | [C] |
| Distância mínima/máxima | `near`/`far` | leitura | automático | Avançado | [P] |

**Exposição e cor**

| Rótulo PT / EN | Campo | Controle | Faixa / default | Nível | Origem |
|---|---|---|---|---|---|
| Exposição automática / Auto exposure | `autoExposure` | toggle | ligado | Básico | [C] |
| Alvo / Target | `exposureTarget` | slider | 0,05–0,95 · 0,18 (auto) | Básico | [C] |
| Exposição / Exposure | `exposureEv` | slider | −5…+5 EV · 0 (manual) | Básico | [C] |
| Adaptação / Adaptation speed | `adaptationSpeed` | slider | 0,1–10 /s · 2,0 | Básico | [C] |
| Contraste automático / Auto contrast | `autoContrast` | toggle | desligado | Avançado | [C] |
| Saturação / Saturation | `saturation` | slider | 0–2 · 1,0 | Avançado | [C] |
| Temperatura de cor / Color temperature | `colorTemperature` | número | 2000–12000 K · 6500 | Avançado | [C] |
| Força da temperatura / Temperature strength | `colorTemperatureStrength` | slider | 0–1 · 0 | Avançado | [C] |
| Vinheta / Vignette | `vignette` | slider | 0–1 · 0 | Avançado | [C] |
| Bloom / Bloom | `bloom` | slider | 0–1 · 0,10 | Avançado | [C] |
| Lens flare / Lens flare | `lensFlare` | slider | 0–1 · 0,10 | Avançado | [C] |
| Aberração cromática / Chromatic aberration | `chromaticAberration` | slider | 0–1 · 0 | Avançado | [C] |
| Mostrar quadro de captura / Safe frame | `showSafeFrame` | toggle (sessão) | automático | Avançado | [P] |

- O campo de exposição **troca de rótulo e faixa** com o modo: auto → "Alvo"; manual → "Exposição (EV)".
- O valor manual não é sobrescrito ao alternar; cada modo guarda o seu.
- Com `deterministic:true`, a exposição do still é **fixada para captura**: se `autoExposure` estiver ligado, o backend
  converge antes do frame 0 e registra o `exposureEv` no `done`; a UI mostra “exposição fixada para captura” e o EV
  efetivo ao lado do campo. Fora do still determinístico, a exposição da prévia segue o mesmo estado.

### 7.10 Qualidade

| Rótulo PT / EN | Campo | Controle | Faixa / default | Nível | Escopo |
|---|---|---|---|---|---|
| Qualidade da prévia / Preview quality | `previewQuality` | select | Rascunho / Equilibrada / Alta · Equilibrada | Básico | Sessão |
| Escala da prévia / Preview scale | `previewScale` | select | 50% / 75% / 100% · 100% | Avançado | Sessão |
| Qualidade da atmosfera / Atmosphere quality | `atmosphereQuality` | select | Rascunho / Média / Alta / Ultra · Alta | Básico | Projeto |
| Acumulação temporal / Temporal accumulation | `temporalAA` | toggle | ligado | Avançado | Sessão |
| Limite de fps / FPS cap | `maxFps` | select | 30 / 60 / Ilimitado · 60 | Avançado | Sessão |
| Ray tracing / GI | `rtGi` | desabilitado | — | Avançado | F6 |
| Denoise | `denoise` | desabilitado | — | Avançado | F6 |

- "Qualidade da prévia" afeta só a interação; o still usa o preset de captura do backend + as amostras definidas em Saída.
- Ao parar a câmera, a prévia refina sozinha (rascunho → equilibrada) e mostra "Ajustando qualidade…" no HUD por no máximo 1 s.
- Campos de F6 mostram o selo "Qualidade alta (F6)".

### 7.11 Saída

| Rótulo PT / EN | Campo | Controle | Faixa / default | Nível |
|---|---|---|---|---|
| Resolução / Resolution | `resolutionPreset` | select | HD · QHD · 4K · Personalizada | Básico |
| Largura / Width | `width` | número | 320–8192 · 1920 | Básico |
| Altura / Height | `height` | número | 320–8192 · 1080 | Básico |
| Travar proporção / Lock aspect | `aspectLock` | toggle | ligado | Básico |
| Proporção / Aspect | `aspect` | select | 16:9 · 4:3 · 1:1 · 9:16 | Básico |
| Qualidade / Quality | `captureQuality` | select | Rascunho · Alta · Ultra · **Captura** (default **Captura**) | Básico |
| Formatos / Formats | `formats` | checkboxes | PNG + EXR | Básico |
| Amostras / Samples | `samples` | select | Auto · 32 · 64 · 128 · 256 · 64 | Básico |
| Alpha / Alpha | `alpha` | toggle | ligado | Avançado |
| Pasta de destino / Output folder | `folder` | seletor | `<projeto>/Renderizacoes` | Básico |
| Nome do arquivo / File name | `pattern` | texto | `<projeto>_<data>_<L>x<A>` | Avançado |
| Abrir pasta ao concluir / Reveal after save | `revealAfterSave` | toggle | ligado (desktop) | Avançado |
| Denoise | `denoise` | desabilitado | — | Avançado |
| Camadas (profundidade/IDs) / Layers | `layers` | desabilitado | — | Avançado |
| JPEG | `jpeg` | desabilitado | — | Avançado |
| Cor / Color space | `colorSpace` | leitura | PNG sRGB · EXR linear | Avançado |

- Pelo menos um formato; desmarcar o último é impedido com mensagem.
- A escolha de resolução preenche largura/altura e desabilita os campos; "Personalizada" libera.
- `captureQuality` mapeia para `draft`/`high`/`ultra`/`capture` (SCHEMAS §3.1); default **`capture`**. `medium` existe
  no schema, mas não é oferecido neste select (F0.16/`SPEC-QUALIDADE-PRESETS` §7).
- O resumo abaixo dos campos usa o **preset efetivo**, não um rótulo fixo: `3840×2160 · 16:9 · Captura · PNG + EXR ·
  64 amostras · 8,3 MP`; se o usuário escolher Ultra, o resumo mostra `Ultra`.
- Acima de 32 MP, aviso amarelo; acima de 64 MP, bloqueio com explicação.
- O botão "Capturar imagem" da faixa usa estes valores.
- Não há "captura do viewport" na v1: até o preset Rascunho re-renderiza na resolução pedida; só muda a qualidade (amostras/efeitos).

### 7.12 Comportamento do painel

| Evento | Comportamento |
|---|---|
| Arrastar slider | Prévia atualiza com debounce (~80 ms); um passo de desfazer ao soltar |
| Digitar e `Enter` | Valida, aplica, um passo de desfazer |
| Digitar e sair | Igual a `Enter` |
| `Esc` no campo | Reverte o valor em edição (não fecha a view) |
| Reset do campo | Volta ao default; um passo de desfazer |
| Reset da seção | Confirma se houver mais de 3 campos alterados; um passo |
| Aplicar preset | Um passo; mostra "Preset aplicado" no status |
| Campo inválido | Borda de erro + texto; não aplica |
| Backend ocupado (`rendering-still`) | Painel desabilitado com faixa "Captura em andamento" |
| Backend ausente | Campos desabilitados com "Renderizador indisponível" |
| Recolher seção | Estado salvo na sessão |
| Redimensionar painel | Largura salva na sessão; sem reflow do canvas além do esperado |
| Trocar Básico/Avançado | Mantém a posição da seção; não fecha a atual |

---

## 8. Galeria (UI)

### 8.1 Entrada e layout

- Abrir pela faixa (Galeria), pela ação "Galeria de renderização" da aba Vista, pelo HUD ou pelo estado `done`; a prévia pausa.
- Tela cheia dentro da view (sem janela nova), com "Voltar à cena".

```
┌ Galeria ───────────────────────────────────────────────────────────── [Voltar à cena] ┐
│ [Todas ▾]  Stills  (Panoramas v2)  (Vídeos v2)          [buscar…]                     │
│ ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐                                   │
│ │  thumb   │ │  thumb   │ │  thumb   │ │  thumb   │                                   │
│ │ 4K · PNG │ │ 4K · EXR │ │ 1080p    │ │ 4K · PNG │                                   │
│ └──────────┘ └──────────┘ └──────────┘ └──────────┘                                   │
│ ┌ Detalhe ──────────────────────────────────────────────────────────────────────────┐ │
│ │ 3840×2160 · PNG + EXR · 20/11/2026 14:32 · 12,4 s · 64 amostras                   │ │
│ │ Câmera: 1,6 m · FOV 60° · Sol 14:30 · revisão 42                                   │ │
│ │ [Abrir] [Revelar na pasta] [Renomear] [Excluir]                                    │ │
│ └───────────────────────────────────────────────────────────────────────────────────┘ │
└──────────────────────────────────────────────────────────────────────────────────────┘
```

- Grade responsiva (4 colunas em ≥1200, 3 em ≥900, 2 em ≥600, 1 no estreito).
- Miniatura 16:9 (ou o aspecto da captura) com selo de formato e resolução.
- Seleção com contorno `--accent`; detalhe fixo abaixo da grade (ou lateral em telas largas).
- Filtros: projeto atual (fixo), tipo, formato, período; busca por nome.
- Ordenação: mais recente primeiro (padrão), mais antiga, nome.
- Estado vazio com CTA "Capturar imagem"; estado de erro com "Tentar de novo".
- Card de arquivo ausente: miniatura esmaecida + selo "arquivo ausente"; ações "Religar…" (desktop) / "Re-renderizar".
- Excluir: confirmação; no desktop, segunda confirmação para apagar o arquivo do disco.
- A galeria usa as mesmas classes/tokens do painel; sem modal.

### 8.2 Ações

| Ação | Efeito |
|---|---|
| Abrir | Visualiza a imagem em tamanho de tela, com zoom 100% e ajuste |
| Revelar na pasta | Só desktop; abre o gerenciador de arquivos |
| Baixar | Só web; salva o blob |
| Renomear | Edição inline do nome (não do arquivo) |
| Excluir | Remove o item; confirmação; arquivo só com segunda confirmação |
| Re-renderizar | Volta à cena com a câmera/settings atuais (não restaura os da captura na v1) |
| Restaurar câmera e ajustes | **v2** (D7) |

### 8.3 Acessibilidade da galeria

- Grade com `role="list"` e itens `role="listitem"`; cada card é um botão com `aria-label` completo.
- Seleção anunciada (`aria-selected`).
- Detalhe com `<dl>` (rótulo/valor).
- Ações destrutivas com confirmação focada no botão "Cancelar" por padrão.

---

## 9. Estados visuais

### 9.1 Vazio (`idle` + `emptyReason`)

```
┌──────────────────────────────────────────────────────────────┐
│                                                              │
│                         [ícone]                              │
│                  Nada para renderizar                        │
│        O projeto não tem geometria visível.                  │
│                                                              │
│              [Voltar à edição]  [Tentar novamente]           │
│                                                              │
└──────────────────────────────────────────────────────────────┘
```

- Dois casos de `emptyReason`: `noGeometry` (projeto vazio, sem CTA de tentar) e `projectionEmpty` (com "Tentar novamente").
- Nenhum backend é iniciado.
- O painel fica visível, mas desabilitado, para o usuário entender o que existirá.

### 9.2 Carregando (`preparing`)

```
┌──────────────────────────────────────────────────────────────┐
│                    Montando a cena…                          │
│  ✓ Iniciando renderizador                                    │
│  ✓ Enviando cena (3.412 elementos)                           │
│  ● Preparando atmosfera e sombras                            │
│  ○ Primeiro quadro                                           │
│                                                              │
│                       [Cancelar]                             │
└──────────────────────────────────────────────────────────────┘
```

- Etapas com `role="list"` e `aria-live="polite"`; a etapa atual usa `aria-current="step"`.
- Sem percentual inventado; se o backend informar, mostrar barra fina abaixo.
- Cancelar para o backend; depois, estado `idle` com "Iniciar".

### 9.3 Prévia (`preview`)

- Canvas ao vivo + HUD + painel.
- Mensagem de status: "Render ao vivo · Sol 14:30".
- Refinamento ao parar: chip "Ajustando qualidade…" no HUD, no máximo 1 s.

### 9.4 Renderizando (`rendering-still`)

- Canvas congela o último quadro (sem animação), com máscara de 25%.
- Cartão de progresso (§5.4) na base.
- Navegação desabilitada (cursor `not-allowed` no canvas não é necessário; basta não reagir).
- Painel desabilitado com faixa "Captura em andamento".
- Cancelar disponível; fechar a aba confirma.

### 9.5 Pausado (`paused`)

```
┌───────────────────────────────────────────────┐
│                                               │
│              [último quadro]                  │
│                                               │
│   ┌ Prévia pausada            [Retomar] ┐     │
│   └─────────────────────────────────────┘     │
└───────────────────────────────────────────────┘
```

- Painel continua editável; mudanças aparecem ao retomar (texto no HUD).
- Pausa automática por aba oculta ou por troca de aba mostra "Pausada ao sair da aba"; retoma sozinha ao voltar.
- Capturar a partir de `paused` é permitido.

### 9.6 Concluído (`done`)

- Canvas mostra a imagem final (ajustada à tela), com selo "Still 3840×2160".
- Barra inferior: "Salvo em … · PNG + EXR" + ações "Voltar à prévia", "Nova captura", "Abrir na galeria", "Revelar/Baixar".
- Se a cena mudou durante a captura: chip "Captura de uma revisão anterior".
- Qualquer navegação/ajuste volta à prévia.

### 9.7 Erro (`error`)

```
┌ Não foi possível renderizar ──────────────────────────────────┐
│ Código: gpu_unavailable                                       │
│ O dispositivo gráfico não está disponível para o render.      │
│                                                              │
│ [Tentar de novo]  [Copiar diagnóstico]  [Fechar render]       │
└──────────────────────────────────────────────────────────────┘
```

- Erro de **job** usa banner sobre a prévia (não tela cheia): "A captura falhou: disco cheio." + "Tentar de novo"/"Detalhes".
- Erro de **sessão** usa cartão central com as ações acima.
- O código é sempre visível em texto pequeno (suporte); a mensagem é humana.
- "Copiar diagnóstico" copia backend, versão, GPU, revisão, código e últimas fases — **sem imagem**.
- Nunca um estado morto: sempre há "Tentar de novo" ou "Fechar".

### 9.8 GPU/permissão/renderizador web (WASM)

| Situação | Cartão | Ações |
|---|---|---|
| GPU indisponível | "A aceleração gráfica não está disponível." | Requisitos · Copiar diagnóstico · Fechar |
| GPU perdida | "O dispositivo gráfico foi reiniciado." | Tentar de novo |
| Permissão de render negada | "A renderização não foi autorizada." | Detalhes · Fechar |
| Sidecar ausente (desktop) | "O componente de renderização não foi encontrado." | Reinstalar · Copiar diagnóstico |
| Navegador sem o backend web | "Este navegador não oferece o renderizador." | Abrir no app desktop · Copiar diagnóstico |
| Renderizador web (WASM) | Banner "Renderizando no navegador (WASM). Qualidade ajustada à GPU deste dispositivo." | Dispensar |
| IndexedDB bloqueado | Aviso na galeria "As capturas não serão guardadas neste navegador." | Baixar ao concluir |

- O banner web não bloqueia prévia nem still; o cartão bloqueia só o que não funciona.
- Nada de "modo CPU" silencioso: se a qualidade cai, o HUD/status diz.
- A captura web existe na v1 (até 4096 px/lado, 32 MP); não é só prévia e não exige o app desktop.

### 9.9 Matriz de estados

| Estado | Canvas | HUD | Painel | Faixa | Status |
|---|---|---|---|---|---|
| `idle` | vazio/neutro | oculto | desabilitado | Capturar off | "Render não iniciado · {emptyReason}" |
| `preparing` | etapas | oculto | desabilitado | Capturar off | "Montando a cena…" |
| `preview` | ao vivo | completo | ativo | tudo | "Render ao vivo" |
| `rendering-still` | congelado + progresso | reduzido | desabilitado | Cancelar | "Renderizando 4K…" |
| `paused` | congelado | chip | ativo | Capturar on | "Prévia pausada" |
| `done` | resultado | mínimo | ativo (volta à prévia ao editar) | Capturar on | "Still pronto" |
| `error` (sessão) | cartão | oculto | desabilitado | Retry/Fechar | mensagem curta |
| `error` (job) | último quadro + banner | reduzido | desabilitado | Retry/Detalhes | mensagem curta |

> `idle` é **um** estado; o “vazio” é a variante `emptyReason` (`noGeometry` ou `projectionEmpty`) exibida no canvas e
> no status. Não existe uma nona linha “vazio” na matriz (C20).

---

## 10. Acessibilidade e teclado

### 10.1 Foco e leitura de tela

- Ao abrir a view, o foco vai para o canvas (`tabIndex=0`, `role="region"`, `aria-label="Render ao vivo"`), com anel visível.
- O canvas tem uma descrição textual sempre atualizada (visualmente oculta): "Câmera a 12 m do centro, FOV 60°, sol às 14:30, 3.412 elementos".
- `Tab` percorre canvas → HUD → painel → status; **não** prende o foco.
- Ocultar docks/overlays remove seus controles da ordem de foco (não usar `visibility` sem `display`).
- Mudanças de estado usam `aria-live="polite"`; erros usam `assertive`.
- Progresso: `role="progressbar"` com `aria-valuetext` em linguagem natural, atualizado no máximo a cada 500 ms para não inundar o leitor.
- Sliders: `aria-valuemin/max/now/valuetext`; setas ±1 passo, `Shift` ±10, `Home`/`End` extremos.
- Acordeões: `<button aria-expanded aria-controls>`; `Enter`/`Espaço` alternam.
- Toasts/avisos têm tempo de leitura e podem ser dispensados por teclado.

### 10.2 Teclado sem mouse

- Abrir: faixa (Tab + Enter) ou atalho de comando.
- Navegar: setas (pan/olhar), `+/-` (zoom), `1/2`, `F`, `Home`.
- Ajustar: `Tab` até o campo, setas, `Enter`.
- Capturar: `Ctrl+Enter`; cancelar: `Tab` até "Cancelar", `Enter`.
- Galeria: `G`, setas entre cards, `Enter` para abrir, `Esc` para voltar.
- Fechar: `Tab` até a aba e `Enter` no `×` focável, ou `Tab` até a faixa e `Enter` em "Fechar render".

### 10.3 Movimento e contraste

- `prefers-reduced-motion`: sem easing de câmera, sem pulsar de HUD, sem transição de barra; o refinamento de qualidade é instantâneo.
- Contraste mínimo AA (4,5:1) para texto e 3:1 para ícones/limites; status nunca depende só de cor (ícone + texto).
- Fundos do HUD são sólidos (não só `rgba` sobre a imagem) para manter contraste em céu claro e escuro.
- Alvos de toque ≥44×44 px; mouse ≥32×32 px.
- Zoom do navegador a 200%: painel sem corte, sem rolagem horizontal; o canvas pode reduzir, mas o HUD não sobrepõe os botões.

### 10.4 Atalhos × editor

- Com a view Render ativa, atalhos de ferramenta do editor são suspensos.
- `Ctrl+Z`/`Ctrl+Y` continuam desfazendo/refazendo settings do render (é uma alteração de projeto).
- `Ctrl+S` salva o projeto com os settings.
- `Ctrl+W`/`Ctrl+T`/`F5` ficam com o navegador/app; a view não intercepta.
- `Esc` não fecha a view; só sai de Voo/Galeria/resultado.

---

## 11. i18n

### 11.1 Regras

- Toda string nova entra numa área própria, ex.: `apps/web/src/editor/i18n/areas/render-view.ts`, com prefixo **`rv_`** (o `rn_` já é de `packages/render`; `rl_` é do protótipo e será aposentado).
- PT e EN no mesmo arquivo, com paridade de tipos; os outros 5 idiomas do app (ES, DE, FR, IT, PL) recebem as mesmas chaves.
- Fallback EN → PT já existe; nunca mostrar chave crua.
- Interpolação só com placeholders nomeados (`{n}`, `{width}`, `{height}`, `{phase}`), iguais nos idiomas.
- Plural com `_one`/`_many` quando necessário.
- Termos do Revit em inglês quando existirem: Render, Camera, Exposure, Shadows, Materials, Output, Quality, Field of View.
- "Still" é termo interno; na UI PT: **"Capturar imagem"**, EN: **"Capture image"**. "Panorama" e "Vídeo" iguais.
- Unidades e números por `fmtNum`/`fmtDate`; hora em 24h nos dois idiomas (evita ambiguidade em ficha técnica).
- Não traduzir: nomes de projeto, materiais, arquivos, caminhos, códigos de erro.
- Textos de erro têm duas camadas: mensagem humana traduzida + código estável.

### 11.2 Chaves de exemplo

| Chave | PT | EN |
|---|---|---|
| `rv_tab_render` | Render | Render |
| `rv_nav_orbit` | Órbita | Orbit |
| `rv_nav_fly` | Voo | Fly |
| `rv_nav_fit` | Enquadrar | Fit |
| `rv_nav_reset` | Repor câmera | Reset camera |
| `rv_capture_still` | Capturar imagem | Capture image |
| `rv_capture_panorama` | Panorama | Panorama |
| `rv_capture_video` | Vídeo | Video |
| `rv_gallery_open` | Abrir galeria | Open gallery |
| `rv_session_pause` | Pausar prévia | Pause preview |
| `rv_session_close` | Fechar render | Close render |
| `rv_panel_basic` | Básico | Basic |
| `rv_panel_advanced` | Avançado | Advanced |
| `rv_sec_atmosphere` | Atmosfera | Atmosphere |
| `rv_sec_lighting` | Iluminação | Lighting |
| `rv_sec_shadows` | Sombras | Shadows |
| `rv_sec_materials` | Texturas e materiais | Textures & materials |
| `rv_sec_site` | Terreno e contexto | Site & context |
| `rv_sec_camera` | Câmera e exposição | Camera & exposure |
| `rv_sec_quality` | Qualidade | Quality |
| `rv_sec_output` | Saída | Output |
| `rv_field_time` | Hora | Time |
| `rv_field_clouds` | Nuvens | Clouds |
| `rv_field_fov` | Campo de visão | Field of view |
| `rv_state_preparing` | Montando a cena… | Preparing scene… |
| `rv_state_preview` | Render ao vivo | Live render |
| `rv_state_rendering` | Renderizando {width}×{height} | Rendering {width}×{height} |
| `rv_state_paused` | Prévia pausada | Preview paused |
| `rv_state_done` | Imagem pronta | Image ready |
| `rv_err_gpu` | O dispositivo gráfico não está disponível. | The graphics device is unavailable. |
| `rv_err_io` | Não foi possível gravar o arquivo. | Could not write the file. |
| `rv_phase_rendering` | Renderizando | Rendering |
| `rv_phase_writing` | Gravando arquivo | Writing file |
| `rv_aria_canvas` | Render ao vivo | Live render |
| `rv_aria_progress` | Progresso da captura | Capture progress |

### 11.3 Layout e texto

- Painel de 280 px precisa acomodar o EN mais longo sem quebrar linha em três; rótulos têm no máximo ~28 caracteres.
- Tooltips podem ser mais longos; não são a única fonte do rótulo.
- Mensagens de status têm versão curta (barra) e longa (detalhe).
- Nada de concatenar frases; usar chaves completas com placeholders.

---

## 12. Critérios de aceite visuais

### 12.1 Estrutura

- [ ] A view Render não cria janela do sistema operacional; barra de título, faixa e abas continuam as do app.
- [ ] Existe **uma** aba Render; segundo clique em Renderizar não duplica.
- [ ] Ao entrar, docks de Propriedades e Navegador, Barra de Opções, Barra de Controle de Vista, ViewCube, NavBar, gizmos e overlays de edição **não estão no DOM** (ou estão `hidden` e fora da ordem de foco).
- [ ] Ao sair, todos os elementos de edição voltam exatamente como estavam (sem perda de estado).
- [ ] O canvas ocupa ≥65% da largura útil com o painel em 320 px numa janela de 1366×768.
- [ ] O layout não salta ao alternar prévia/pausa/progresso (medida do retângulo do canvas antes/depois).
- [ ] Em 1024×768 o painel vira folha inferior e o canvas continua utilizável.
- [ ] A faixa contextual Render é selecionada automaticamente; outra aba pode ser escolhida.
- [ ] Ferramentas de modelagem não executam no Render (desabilitadas ou com convite para sair — U1).

### 12.2 Painel

- [ ] As 8 seções aparecem na ordem: Atmosfera, Iluminação, Sombras, Texturas e materiais, Terreno e contexto, Câmera e exposição, Qualidade, Saída.
- [ ] Em Básico, os campos avançados estão ocultos; em Avançado, visíveis na mesma seção.
- [ ] Nenhuma rolagem horizontal a 280 px, em PT e em EN.
- [ ] Todos os campos têm rótulo, unidade, tooltip e reset; nenhum depende só de cor.
- [ ] Alterações viram **um** passo de desfazer por arrasto/confirmação.
- [ ] Campos desabilitados têm motivo visível (tooltip/cadeado) e não recebem foco indevido.
- [ ] Presets aplicam valores esperados e mostram confirmação no status.
- [ ] Overrides de material mostram "substituído", permitem remover e não alteram o material do projeto.
- [ ] Estado de erro de campo aparece inline, sem modal e sem perder o valor digitado.

### 12.3 Canvas, HUD e estados

- [ ] HUD mostra modo, resolução, fps e backend; dicas mudam entre Órbita e Voo.
- [ ] HUD não bloqueia o arrasto do canvas fora dos botões.
- [ ] Progresso tem fase, %, ETA e Cancelar; atualiza ≤10 Hz; `aria-valuetext` correto.
- [ ] `prefers-reduced-motion` remove animações de HUD/barra e o easing da câmera.
- [ ] Estados vazio, carregando, prévia, renderizando, pausado, concluído, erro e indisponível têm texto, ícone e ação (ou motivo).
- [ ] Nenhum estado é uma tela morta: sempre há "Voltar", "Tentar de novo" ou "Fechar".
- [ ] Erro de job aparece como banner e mantém a prévia; erro de sessão usa cartão central.
- [ ] O cartão de GPU/permissão tem "Copiar diagnóstico" e não promete fallback inexistente.
- [ ] Trocar para outra aba e voltar retoma a prévia sem reenviar a cena nem perder a câmera.

### 12.4 Navegação e teclado

- [ ] Órbita e Voo funcionam só com teclado (setas, `+/-`, `WASD`, `Q/E`, `F`, `Home`).
- [ ] `W` não desenha parede; nenhum atalho do editor dispara no Render.
- [ ] `Esc` sai de Voo/Galeria/resultado sem fechar a view.
- [ ] Foco visível em todos os controles; ordem de tabulação lógica; nada invisível recebe foco.
- [ ] Leitor de tela anuncia estado, progresso e erro; o canvas tem descrição textual.
- [ ] Toque: alvos ≥44 px; pinça e dois dedos funcionam; sem gesto destrutivo.

### 12.5 Aparência e i18n

- [ ] Tema claro e escuro passam AA; HUD legível sobre céu claro e escuro.
- [ ] Nenhum estilo inline; apenas tokens e classes `rv-`.
- [ ] Nenhuma chave crua aparece em PT/EN; os 7 idiomas compilam com paridade.
- [ ] Textos EN não quebram o painel de 280 px nem os botões da faixa.
- [ ] Números, datas e unidades formatados por `fmtNum`/`fmtDate`; hora em 24h.
- [ ] Nenhum asset, ícone ou shader do Enscape é usado.

### 12.6 Fluxo completo (teste manual roteirizado)

1. Abrir um projeto com geometria; **Vista ▸ Renderizar**.
2. Ver etapas de preparação; cancelar; reabrir e deixar concluir.
3. Orbitar, voar, enquadrar, repor; conferir HUD.
4. Ajustar hora, nuvens e exposição; aplicar preset; desfazer (`Ctrl+Z`).
5. Capturar 4K PNG+EXR; cancelar uma captura; capturar de novo; ver progresso e ETA.
6. Abrir a galeria; renomear; abrir; excluir com confirmação; voltar.
7. Alternar tema e idioma; repetir os passos 3–5 sem quebrar layout.
8. Fechar a aba com um still em andamento; confirmar cancelamento; verificar que não sobrou processo/worker.
9. F5 com a view aberta; conferir restauração de câmera e settings.
10. Abrir no modo estreito; conferir folha inferior e HUD.

---

## 13. Decisões abertas de UI

**Decisão do dono (2026-11-20):** manter a **aba contextual Render** e a **barra de status** na view Render. As demais decisões U1–U14 continuam abertas para o gate F0.7.

| ID | Decisão | Opções | Recomendação |
|---|---|---|---|
| U1 | Ferramentas de edição no Render | desabilitar / sair com confirmação / permitir | **Desabilitar** com tooltip "Volte à edição"; o botão "Fechar render" é a saída |
| U2 | HUD auto-ocultar | 6 s / sempre / preferência | **6 s** para as dicas; linha de estado sempre |
| U3 | Painel no estreito | folha inferior / drawer lateral / modal | **Folha inferior** com puxador |
| U4 | Galeria | tela cheia na view / drawer / diálogo | **Tela cheia na view** |
| U5 | Presets do usuário | v1 / v2 | **v2** (embutidos na v1) |
| U6 | Ordem dos materiais | projeto / uso na cena / alfabética | **Uso na cena**, depois nome |
| U7 | Data | date picker nativo / campos | **Nativo estilizado**, com fallback de três campos |
| U8 | Fuso | lista fixa / busca | Lista fixa com busca simples |
| U9 | HDRI | seletor do app / caminho digitado | **Seletor** + chip do arquivo + "Religar…" |
| U10 | Mostrar fps | sempre / só em modo diagnóstico | **Sempre** no HUD (é informação de qualidade) |
| U11 | Safe frame | sempre que o aspecto diferir / manual | **Automático**, com toggle |
| U12 | Cores de status | verde/amarelo/vermelho / ícone + texto | Ícone + texto + cor (daltonismo) |
| U13 | Aba Render em split | v1 / v2 | **v2**; palco inteiro na v1 |
| U14 | Overlay de ajuda (`?`) | modal / faixa | **Modal curto** com atalhos, fechável por `Esc` |

---

## 14. Migração do protótipo atual

O que existe hoje (`apps/web/src/ui/render/LiveRenderOverlay.tsx` + `editor/renderLive.ts`) diverge do alvo:

| Hoje | Alvo | Ação na implementação |
|---|---|---|
| Overlay `position: fixed` | Aba `OpenView {kind:'render'}` no palco | Substituir o overlay pela view |
| WebGL2 in-process (`three`) | Backend Rust (sidecar/WASM) | Remover o renderer in-process do caminho de produção |
| Salva PNG via `canvas.toBlob` | Still re-renderizado pelo backend | Não usar screenshot como saída |
| Só sol/exposição/qualidade | 8 seções, presets, overrides | Painel completo |
| Sem galeria | Still + galeria IndexedDB | Implementar F4 |
| Estilos inline | Tokens + `renderView.css` | Refatorar |
| `rl_*` no dicionário | `rv_*` em área própria | Migrar chaves |
| `useRenderLive` abre/fecha | `RenderSession` + aba | Aposentar o store do protótipo |
| "Renderizar" abre o overlay | Abre a aba Render | Reapontar a ação da aba Vista |
| "Galeria de renderização" é `soon` | Abre a view no modo Galeria | Habilitar a ação na v1 |

O que pode ser reaproveitado como referência de **comportamento** (não de arquitetura):

- enquadramento inicial pela caixa do modelo;
- céu de apresentação e piso neutro (viram `groundMode`/atmosfera);
- órbita/pan/zoom e o laço sob demanda;
- ideia de "só desenhar quando algo muda" (no backend, com controle de frames).

---

## 15. Limites

- Nada neste documento copia código, shaders, texturas, LUTs ou assets do Enscape; nomes e conceitos são usados como referência de produto.
- Walk, colisão, panorama, vídeo, edição de material, camadas, denoise, ray tracing, presets do usuário, câmeras salvas e split de painéis são **[v2]** ou fases posteriores; a UI os mostra desabilitados ou simplesmente não os oferece.
- A **decisão A (2026-11-20)** fixa o web/WASM na v1 para prévia + still + galeria; vídeo e camadas EXR/IDs no web são v2. Os números de desempenho web são medidos separadamente na GPU do navegador; o estado "renderizador web (WASM)" existe para a UI não mentir sobre a qualidade disponível.
