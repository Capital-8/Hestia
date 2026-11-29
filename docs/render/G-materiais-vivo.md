# G-materiais-vivo — Lateral em abas + edição de materiais ao vivo (v0.2.7)

> Tarefa **E** para a versão `0.2.7`, empilhada sobre `render/g-video` (`render/g-foto` → `render/g-ia-denoise` → `render/g-video` → `render/g-materiais-vivo`).

---

## 1. O que mudou

1. **Painel lateral em abas verticais com ícones** (`apps/web/src/ui/render/panel/RenderPanel.tsx` + `panelTabs.ts`):
   - Substitui os acordeões abertos/fechados por coluna vertical `.rp-rail` (`role="tablist"`, `aria-orientation="vertical"`) com 6 abas:
     1. **Qualidade e Imagem** (`quality`, `Alt+1`) — sessões de prévia/AA/FPS, refinamento em repouso, arestas, nitidez, IA denoise, **Imagem** (`g-foto`) e, em Avançado, **Câmera** e **Texturas**;
     2. **Céu e Sol** (`sky`, `Alt+2`) — **Sol**, **Atmosfera/Nuvens**, **Sombras**, **Terreno**;
     3. **Iluminação** (`lighting`, `Alt+3`) — ambiente e grupos de luminárias;
     4. **Materiais** (`materials`, `Alt+4`) — conta-gotas (`M`), **Na cena**, **Biblioteca** e editor ao vivo;
     5. **Cenas e Vídeo** (`scenes`, `Alt+5`) — acesso rápido, alternância da faixa inferior/vídeo e geração; a faixa de miniaturas (`<CenasLista />`) continua encaixada abaixo do `<RenderStage />`;
     6. **Saída** (`output`, `Alt+6`) — dimensões, formatos e captura.
   - Aba ativa salva em `localStorage` (`hestia.render.activeTab`), modo **Básico/Avançado** preservado, **↺ por aba** e **↺ global**, navegação por teclado (`ArrowUp`/`ArrowDown`/`Home`/`End` e `Alt+1..6`).

2. **Aba Materiais ao vivo + conta-gotas + arrastar-e-soltar**:
   - **Conta-gotas** (`M` para alternar, `Esc` para cancelar): clique no `<canvas>` dispara consulta não bloqueante `render.pick { x, y }` (fallback CPU BVH via `IndicePickCena` caso o backend esteja sem suporte `pick`) → retorna `{ entityId, materialId, origem }`, classifica o slot com `resolverSlotInstancia` e abre o editor ao vivo do material selecionado.
   - **Na cena**: grade de esferas PBR (`96 px`) apenas dos materiais realmente em uso no projeto, com busca, filtro por origem (`Todos`, `Arquitetura`, `Componentes`, `Blocos`) e contagem *"Usado em N elementos"*.
   - **Biblioteca**: grade de esferas arrastáveis (`96 px`) do catálogo CC0/padrão, filtros por categoria (`Madeiras`, `Pedras`, `Cerâmicas`, `Tecidos`, `Metais`, `Vidros`, `Pinturas`), zoom ampliado ao passar o mouse e arrastar-e-soltar direto sobre um objeto do palco.
   - **Editor ao vivo** (`MaterialLiveEditor.tsx`):
     - Prévia com esfera PBR grande (`~256 px`);
     - Cor, textura CC0 (`basica:*`) / campo de imagem personalizada, escala (m), rotação (°), variação anti-repetição, rugosidade, metalicidade, relevo (`normalEscala`), opacidade + IOR (`ior`) e emissão (`emissivo`);
     - Arraste envia pelo caminho rápido uniforme (`~10 Hz` na cena + `~5 Hz` na esfera `256 px`) sem criar passo intermediário de undo; ao soltar grava `upsertMaterial` (1 passo de undo) e atualiza em linha;
     - **Tornar único** (`comandosTornarMaterialUnico`): clona o material e reatribui **somente o elemento clicado** (parede, piso, laje, forro, telhado, viga, pilar, bloco ou componente).

3. **Caminho rápido uniforme no renderizador (sem remontar geometria)**:
   - Protocolo aditivo em `render-protocol` & `packages/plugin-api`:
     - `scene.materials.update`
     - `render.pick` / `render.pick.result`
     - `render.materialPreview` / `render.materialPreview.result` (`thumbBase64`, livre de chaves bloqueadas por `envelope.rs::find_image_payload`)
   - `render-service`:
     - `SceneState::update_materials_in_place` incrementa `material_rev` sem reconstruir vértices, BVH ou céu (`PreviewKey.materials_revision`);
     - `MaterialUpdateClass::Uniforme` reutiliza a filosofia da W72 e reinicia a acumulação de repouso com suavidade;
     - `pick.rs` lê `gbuffer_material`/entidade em consulta de 1 pixel;
     - `material_preview.rs` renderiza a cena fixa de estúdio (esfera PBR iluminada) em fila de baixa prioridade;
     - `examples/material_spheres.rs` gera em lote esferas de catálogo (`96`/`256 px`).

4. **Cache em disco + fila em segundo plano (`FilaEsferasMaterial`)**:
   - IPC Tauri `render_sphere_cache_get` / `render_sphere_cache_put` (`desktop/src-tauri/src/material_cache.rs`) em `<app_data_dir>/cache/material-spheres/<hash>_<size>.png`, indexado por `hashCacheEsferaMaterial(material)` (16 hex BLAKE3 de aparência + cor);
   - Enquanto não há PNG em cache, `MaterialSphereThumb` renderiza uma esfera CSS PBR leve (sem readback de canvas);
   - A fila pausa imediatamente enquanto a câmera se move e retoma após `250 ms` de repouso, priorizando esferas `256 px` do editor sobre a grade `96 px`.

---

## 2. Limitação intencional da `v0.2.7` e ganchos para `v0.2.8`

- **Blocos importados (`furniture`) e componentes da biblioteca (`component`)**: nesta entrega `v0.2.7`, tanto **"Tornar único"** quanto **aplicar material da biblioteca por clique/arraste** atuam **exclusivamente sobre a instância clicada** por meio de `setSobreposicao` (`{ tipo: 'ref', materialId }`), preservando intactos o asset do bloco e a família do componente.
- **Ganchos para `v0.2.8`**: a interface `OpcoesEscopoMaterial` em `packages/model/src/materialUso.ts` reserva `substituirEmTodosBlocos?: boolean` e `substituirEmTodosElementos?: boolean` para oferecer na `v0.2.8` o diálogo de escopo global (*esta instância vs todas as instâncias / todo o projeto*).

---

## 3. Como validar quando receber `"pode compilar"`

> Durante a preparação desta entrega, compilação, testes e uso de GPU ficaram pausados pela regra de limite de RAM da máquina. Execute os comandos abaixo na worktree `~/hestia-ssd/g-foto` quando a máquina estiver liberada:

```bash
cd ~/hestia-ssd/g-foto

# 1. Rust (render workspace) + Tauri check
(cd crates/render && CARGO_TARGET_DIR=$HOME/.cache/hestia-target-gemini nice cargo fmt --all --check)
(cd crates/render && CARGO_TARGET_DIR=$HOME/.cache/hestia-target-gemini nice cargo clippy --all-targets -- -D warnings)
(cd crates/render && CARGO_TARGET_DIR=$HOME/.cache/hestia-target-gemini nice cargo test -p render-protocol -p render-core -p render-raster -p render-service --lib)
(cd desktop/src-tauri && CARGO_TARGET_DIR=$HOME/.cache/hestia-target-gemini nice cargo test material_cache)

# 2. TypeScript / Web / Contratos
NODE_OPTIONS="--max-old-space-size=6144" npm run -s typecheck
npx vitest run packages/model/src/materialUso.test.ts \
  apps/web/src/render/materiais/filaEsferas.test.ts \
  apps/web/src/ui/render/panel/panel.test.ts \
  apps/web/src/ui/render/panel/project-sections.test.ts \
  apps/web/src/ui/render/panel/materials-tab.test.ts \
  apps/web/src/editor/i18n/areas/render.test.ts
npx eslint apps/web/src/ui/render/panel apps/web/src/ui/render/RenderView.tsx apps/web/src/ui/render/RenderStage.tsx apps/web/src/render/materiais packages/model/src/materialUso.ts
node scripts/check-render-contracts.mjs --strict

# 3. GPU & geração de esferas PBR (com o app Hestia FECHADO)
mkdir -p ~/hestia-tools/gemini/g-materiais-vivo/{antes,depois}
(cd crates/render && CARGO_TARGET_DIR=$HOME/.cache/hestia-target-gemini nice cargo run -p render-service --example material_spheres -- --out ~/hestia-tools/gemini/g-materiais-vivo/depois/spheres)
# Conferir também cenas v3-cena1 (dia) e v3-cena2 (noite) via cena_still / orcamento após ajuste de material ao vivo.
```
