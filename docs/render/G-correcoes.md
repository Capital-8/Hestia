# G-correcoes — Correções da v0.2.7 na aba Render

Branch empilhada sobre `render/g-cena-binaria` com quatro correções funcionais e de desempenho solicitadas após a verificação inicial da interface v0.2.7.

## a) Vidro ao vivo (`scene.materials.update`, cor, opacidade e IOR)

- **Causa raiz**: `SceneMaterial` ainda não transportava `ior`; o shader transparente (`alpha.wgsl` / `alpha_ssr.wgsl` / `alpha_cpu.rs`) mantinha `diffuse_weight` baixo (`0.04`) e transmitância pouco sensível ao slider de opacidade/tinta; `enviarMateriaisRapido` enviava apenas o id base sem expandir variantes `#ds` / `#nu` / `#<vidro>` ou alvos explícitos; e o `FrameGraph` não invalidava os caches de sombra/path/TAA em atualizações de materiais sem troca de `scene_hash`.
- **Correções**:
  - Campo aditivo opcional `ior?: number` em `SceneMaterial` (`packages/plugin-api/src/scene.ts`, `crates/render/render-core/src/scene.rs` + `validate.rs`) e propagation em `MaterialUnico` / `MaterialGpu::offset[3]` + `material_signature`.
  - Fresnel dielétrico parametrizado por `dielectric_f0_from_ior(ior)`, atenuação progressiva de transmissão e aumento do peso difuso de tinta com a opacidade/fosco em `alpha_cpu.rs`, `shaders/alpha.wgsl` e `shaders/alpha_ssr.wgsl`.
  - Invalidação automática de `shadow_cache_key`, `path_tracer` e `taa_valid` em `frame_graph.rs` por dobra determinística de `upload.materials`.
  - `expandirMateriaisParaScene` em `apps/web/src/render/materiais/paraSceneMaterial.ts` + suporte em `IntegracaoRenderView.atualizarMaterialAoVivo` para atualizar base, variantes `#*` presentes na cena e ids de alvo ativos no editor ao vivo.

## b) Conta-gotas e edição por instância em componentes e blocos

- **Correções**:
  - Botão do conta-gotas trocado para ícone SVG dedicado (`eyedropper` em `apps/web/src/ui/Icon.tsx`) com `title` e `aria-label` acessíveis mantendo atalho `M`.
  - Preservação do `rawMaterialId` aditivo em `render.pick.result` (`render-protocol`, `pick.rs`, `session.rs`, `renderProtocol.ts`, `renderProtocolShape.ts`, `sessaoView.ts`), classificação de entidades `component` / `luminaire` / `lamp` / `lighting` / `decor` e `furniture` (`Bloco`) com detecção de slot `c:<comp>` em componentes.
  - Correção de `resolverSlotInstancia` (`packages/model/src/materialUso.ts`) para casar também `fm.id` nos assets de blocos importados.
  - Adição de `comandosEditarMaterialNaInstancia` e fallback de clonagem em `packages/model/src/materialAplicar.ts`, além de `resolverMaterialParaEdicao` (`apps/web/src/ui/render/panel/materialTarget.ts`): editar componente da biblioteca ou bloco importado cria/atualiza **exclusivamente a sobreposição da instância clicada (`setSobreposicao` ref)** sem alterar a família, o asset importado nem outras instâncias compartilhadas.

## c) Lateral do render sem travamento (virtualização e memoização)

- **Correções**:
  - `VirtualMaterialGrid` (`apps/web/src/ui/render/panel/VirtualMaterialGrid.tsx`): janelamento por altura visível (`overscan = 2`, throttling por `requestAnimationFrame`), cache `WeakMap` `hashEsferaMemoizado` (elimina BLAKE3 síncrono durante render/scroll) e pedido de esferas `96 px` debounced apenas para o trecho visível.
  - `FilaEsferasMaterial` (`apps/web/src/render/materiais/filaEsferas.ts`): pausa imediata da drenagem durante rolagem (`notificarRolagem`) e coalescimento das notificações à UI.
  - Isolamento de `sphereUrls` em `useRenderViewMaterials.ts` (assinado apenas quando `activeTab === 'materials'`), extração de `useRenderViewCenasCeu.ts` para manter `RenderView.tsx` compacto e memoizado, e envolvimento de `RenderPanel`, `RenderPanelTabBody`, `MaterialsTab`, `MaterialSphereThumb`, `MaterialLiveEditor` e todas as seções em `React.memo`.

## d) Componentes opcionais: erros amigáveis nos 7 idiomas e instalação por arquivo local

- **Correções**:
  - Backend (`desktop/src-tauri/src/optional_components.rs` + `lib.rs`): registra detalhes técnicos em `eprintln!` e retorna apenas códigos estáveis (`err:unavailable`, `err:network`, `err:checksum`, `err:archive`, `err:cancelled`, `err:install_failed`) — sem nunca exibir `"HTTP 404"` ou URLs ao usuário.
  - Novo comando `optional_component_install_from_file` + `install_component_from_local_file` para instalar pacotes `.tar.gz`/`.tgz`/`.zip` locais com verificação SHA-256 (quando fixado no build/ambiente) e extração atômica.
  - Diálogo e ponte TS (`optionalComponents.ts`, `OptionalComponentsDialog.tsx`, `shell-chrome.ts`): mapeamento defensivo em `chaveErroComponenteOpcional`, botão secundário `"Instalar de arquivo…"` e chaves traduzidas nos **7 idiomas** (`pt`, `en`, `es`, `de`, `fr`, `it`, `pl`).

## Testes unitários e validação executados

- **Rust (`crates/render`)**: `cargo fmt --all --check` ok, `cargo clippy --all-targets -- -D warnings` ok (0 avisos/erros), `cargo test -p render-core -p render-protocol -p render-raster -p render-service --lib`: `render-core` **74**, `render-protocol` **14**, `render-raster` **328**, `render-service` **276** aprovados (2 ignorados por marcação GPU).
- **Desktop Tauri (`desktop/src-tauri`)**: `cargo test --lib optional_components` **7/7** aprovados (`classificacao_erro_nunca_expoe_http_404`, `instalar_de_arquivo_local_tar_gz_valida_e_rejeita_extensao` e testes existentes); `cargo clippy --all-targets` limpo em `optional_components.rs` e `lib.rs` (1 aviso pré-existente em `render.rs:1349` fora do escopo).
- **TS, Contratos, Lint e Vitest**: `npm run -s typecheck` aprovado (`0` erros); `node scripts/check-render-contracts.mjs --strict` aprovado (`8 ok`, `0` erros/avisos); `eslint` nos arquivos tocados com `0` erros e `0` avisos; `vitest run` aprovado nos **10 arquivos** afetados (**55** testes: `renderSceneBinary.test.ts`, `materialUso.test.ts`, `cacheExtracaoCena.test.ts`, `canalCena.incremental.test.ts`, `vidroLive.test.ts`, `filaEsferas.test.ts`, `materials-tab.test.ts`, `sidebar-memo.test.ts`, `panel.test.ts`, `OptionalComponentsDialog.test.ts`).
- **Verificação GPU (`cena_still --quadros 60`)**: shaders WGSL compilados sem erros (`alpha.wgsl`, `alpha_ssr.wgsl`); `v3-cena1` prévia `110,5/255` / captura `110,7/255` (`ev=-4.50`); `v3-cena2` prévia `162,0/255` / captura `167,0/255` (`ev=-2.03`).
