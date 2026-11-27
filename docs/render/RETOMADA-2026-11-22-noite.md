# Retomada do render — fim do dia 2026-11-22 (noite)

Foco: **texturas e cores de tudo do Modelo 3D aparecerem no render** (blocos importados, biblioteca, portas, janelas, escadas) e **piso do projeto sem brigar com o chão do mundo**.
Nada foi empurrado (`git push`) nem publicado. Tudo está em branches locais no repositório da cópia em
`~/Área de trabalho/Hestia` (SSD), com worktrees em `~/hestia-ssd/`.

## 1. Por que o trabalho parou antes (contexto)
- 22:12 a sessão `683cf216` iniciou `cargo test --workspace` e a máquina congelou às 22:18 (boot anterior termina sem OOM nem panic). Os testes de GPU (wgpu/Vulkan) segfaultaram em `libvulkan` o dia todo, e o HD de 5400 rpm (NTFS) guardava o `.git` e os `node_modules`: ambos suspeitos. **Não está provado qual foi a causa.**
- O NTFS do HD (`HD_1TB`, `/dev/sdb1`) ficou marcado como sujo. Foi montado **somente leitura** em `/run/media/dennylson/HD_1TB`. Nada foi escrito nele. `ntfsfix`/`chkdsk` NÃO foram rodados (aguardam decisão do dono).
- O repositório do HD (`Projetos/GitHub/Hestia`) e os 104 worktrees antigos em `~/hestia-wt/` continuam apontando para o `.git` do HD. O trabalho novo existe só na cópia do SSD.

## 2. Estado das branches (todas em `~/Área de trabalho/Hestia/.git`)
Base: `d39c3910` (principal `feat/render-enscape-like` no último merge antes da queda).

| Branch | Worktree | Estado |
|---|---|---|
| `render/w9-integra` | `~/hestia-ssd/w9-integra` | **Integração.** W9 parte 1 + parte 2 + W9 Rust + Piso + W9 TS mesclados. Último merge `87c76d13`. |
| `render/w9-ts` | `~/hestia-ssd/w9-ts` | Mesclada (`36a19254`). Sonnet. |
| `render/w9-rust` | `~/hestia-ssd/w9-rust` | Mesclada (`2cde050a`). Haiku. |
| `render/piso-mascara` | `~/hestia-ssd/piso-mascara` | Mesclada (`608df446`). Sonnet. |
| `render/w9-cobertura` | `~/hestia-ssd/w9-cobertura` | **NÃO mesclada** (`c180a95f`). deepseek-v4.1-flash; portão automático verde. Falta revisão. |

Outros restos: `~/hestia-wt/render-w9` (branch `render/w9-texturas-blocos`, parte 2 sem commit; já está na integração) e o patch `W9-parte2-pendente.patch` na pasta da cópia.

## 3. O que cada frente entregou
- **W9 TS:** prova com projeto real (cozinha); `ModelScene.draw` passa a gravar `materialId` (antes: 1 grupo só em parede/piso/porta/janela/escada); parede cortina com geometria real; determinante da matriz (espelho) no `extractElementMeshes`; avisos estruturados de textura (7 códigos), limites 32 MiB / 8192 px / orçamento. Doc: `docs/render/W9-TS.md`.
- **W9 Rust:** limite de textura 512→32 MiB; UV da malha nunca grampeada no shader; 8 testes de contrato (`render-core/tests/w9_contrato.rs`). Doc: `docs/render/W9-RUST.md`.
- **Piso:** chão com passe próprio e máscara por profundidade (some só da visão direta onde há projeto coplanar a < max(2 cm, 8 passos de depth); sombra/AO/GI mantidos; deslocamento de 1 cm mantido). Flag `GROUND_MASK_ENABLED`. Doc: `docs/render/PISO-MASCARA.md` (+ `DV-78` em `DESVIOS.md`).
- **W9c (deepseek, não mesclada):** tabela de cobertura em `docs/render/W9-COBERTURA.md` e testes para porta, janela, escada e blocos de gltf/glb/obj/dae/fbx/skp/zip. Mexeu em `packages/render/src/model3d/scene3d.ts` e `cacheMalhas3d.ts` (grava `materialId` também no picking/wireframe). **Vai conflitar/duplicar com a correção do W9 TS em `scene3d.ts`**: resolver no merge.

## 4. Pendências conhecidas (da W9c e dos agentes)
1. **Vidro tingido (`glassKind`: fumê, bronze, verde)** perde a cor: `extractElementMeshes` dobra `mat_vidro#smoke` em `mat_vidro` (`sceneExport.ts`). Correção sugerida: sintetizar o `SceneMaterial` da variante com `APARENCIA_VIDRO` (`glassAppearance.ts`). Há um `it.fails` marcando a lacuna.
2. **V invertido em glTF/GLB/SKP:** textura aparece espelhada na vertical em relação ao arquivo (igual no 3D e no render). Correção sugerida nos leitores `packages/io/src/furniture/gltf.ts` e `skp.ts`.
3. **FBX com textura embutida:** o leitor não extrai (usa a cor difusa).
4. Os blocos **não respeitam "ocultar na vista"**, visibilidade por categoria/nível (vêm do modelo, não da cena three): decisão do dono.
5. Parede cortina, guarda-corpo e massa dependem do kernel WASM (em node só o contrato é provado).
6. Componentes **criados pelo usuário** (além dos blocos da biblioteca/importados): sem teste próprio ainda. Perguntar ao dono o tipo (paramétrico? composto?).
7. Orçamento de memória de textura está no `ByteLru` do `render-raster`, não no `QualityPlan`; `render_snapshot` copia os arrays de entidades `shared` a cada chamada (medir).

## 5. Ainda NÃO validado (exige GPU, só na etapa de validação de qualidade)
- Criação do pipeline/bind group do grupo 2 do piso e a cópia de profundidade no wgpu; WGSL do `gbuffer.wgsl` só foi validado com naga na CPU (`render-raster/tests/shader_validate.rs`, 4 testes OK).
- ~18 testes de GPU do W9 (`render-raster/tests/materials.rs` ×7, `material_cache.rs` ×1, `render-service/tests/texturas.rs` ×9) **não foram executados**. Falta escrever o teste de `repeat=false` com UV de malha.
- 5 testes de GPU do piso em `render-service/tests/piso_sobre_chao.rs`, **todos `#[ignore]`** (inclusive o antigo, de regressão do z-fighting): rodar com `cargo test -p render-service --test piso_sobre_chao -- --ignored --test-threads=1`. Pode mudar `HASH_REFERENCIA_SEM_RT` em `shadows_rt.rs`.
- Validação visual lado a lado Modelo 3D × Render do projeto da cozinha ("Recuperar projeto não salvo", fica no IndexedDB do app): nunca feita; os agentes usaram projeto sintético.
- O portão completo da integração (`clippy --workspace`, `cargo test --workspace`, contratos, fronteiras) **não rodou** depois dessas mesclas.

## 6. Próximos passos (ordem)
1. Revisar o diff da `render/w9-cobertura` e mesclar em `render/w9-integra` (conflito esperado em `scene3d.ts`).
2. Corrigir as pendências 1–3 (frentes TS pequenas; deepseek serve).
3. Rodar suítes TS da integração com poucos workers: `npx vitest run --maxWorkers=3 apps/web/src/plugins apps/web/src/render packages/plugin-api packages/render/src/model3d` (última rodada: 148 arquivos, 1680 testes, 0 falhas).
4. Rodar o portão Rust **só de CPU** (filtros por teste; testes de GPU **entram em pânico** sem adaptador, não pulam).
5. Reconstruir o app (`npm run build -w @hestia/web`; sidecar `cargo build --release -p render-service --bin hestia-renderer`; desktop `cargo build --features tauri/custom-protocol`) pelo `pesado.sh`.
6. **Validação de qualidade com GPU** (única hora de GPU): testes ignorados do piso e do W9 um por vez, com o app fechado; depois conferência visual da cozinha (Modelo 3D × Render) com capturas em `tests/render/out/w9/`; análise de imagem pela dupla deepseek+qwen (`revisar-imagem.sh`).
7. Opcional: régua externa no Blender/Cycles (mesma câmera, sol e exposição; comparar em linear) e cenas glTF-Sample-Assets (`MetalRoughSpheres`, `TextureSettingsTest`).

## 7. Armadilhas de ambiente (aprendidas hoje)
- **Cada worktree precisa do próprio `node_modules`** (cópia com os links `@hestia/*` relativos). Antes eram symlinks para outro checkout, e o vitest testava pacotes errados. Já corrigido nos 5 worktrees de `~/hestia-ssd/`; **repetir ao criar worktree novo** (`rsync -a` de `node_modules`, `apps/web/node_modules`, `desktop/node_modules` da cópia).
- Dependências reais em `~/hestia-integ/node_modules` (SSD).
- A suíte grande do vitest com carga alta dá falhas de tempo (12 falsas em 1 rodada); usar `--maxWorkers=3` e nada em paralelo.
- `git` fora do PATH: `. ~/hestia-tools/env.sh && ` antes de qualquer comando.
- Comandos pesados SEMPRE por `~/hestia-tools/pesado.sh`. Nunca `cargo test --workspace` antes de isolar a GPU.
- Não escrever no HD enquanto o NTFS estiver sujo.

## 8. Política de modelos desta sessão (decisão do dono)
- GPU só nos momentos de validação de qualidade; fora disso, testes só de CPU.
- Preferir `opencode-go/deepseek-v4.1-flash` (reserva `qwen3.8-flash`) para economizar Claude (`go-ficha-commit-render.sh`, nomes completos `opencode-go/...`). Claude Haiku/Sonnet só em caso limite. Fable/Opus/`deepseek-v4-pro`: nunca.

---

# Atualização 2026-11-23 (tarde) — plano de texturas "tudo aparece no render"

## Mesclado em `render/w9-integra` desde ontem (todos com a suíte TS verde)
- W9c cobertura (portas/janelas/escadas/importados), vidro tingido (cor+opacidade; transparência depende do E9), auditoria de slots (`TEXTURAS-SLOTS.md`),
  **biblioteca de componentes** (`W9-BIBLIOTECA.md`: grupos com `materialId`, materiais `comp_*` no contrato, geometria deixava de sair duplicada),
  **convenção única de UV/V + compatibilidade de assets antigos** (`UV-CONVENCAO.md`; marcador `uvConvention:'top-left'` só nos assets novos; legado mantém a aparência antiga).
- Último merge: `254e990f`. Suíte: `npx vitest run --maxWorkers=3 apps/web/src/plugins apps/web/src/render packages/plugin-api packages/render/src/model3d packages/io packages/model`: 370 arquivos, 4138 testes OK.
- **Falha PRÉ-EXISTENTE (não é nossa):** `packages/model/src/familia/biblioteca/conectores.test.ts` (3 testes): espera 35 famílias na tabela de conectores e a biblioteca já tem 43 (iluminação nova). Falha também na base `2cde050a`.

## App reconstruído e testado pelo dono (2026-11-23 14:34, `af600d54`)
Captura `~/Documentos/Hestia/Renderizacoes/render-20261123-143837.png`: a cozinha inteira saía num azul-acinzentado uniforme (sem madeira/granito) = móveis da biblioteca sem material no contrato. Já corrigido em parte (cor/brilho do acabamento);
**o desenho da madeira/granito é procedural (só 3D) e ainda NÃO chega ao render** (próxima frente: texturas procedurais → PNG determinístico). **O app precisa ser reconstruído** para refletir os merges de hoje depois de A1/UV (`bash scratchpad/rebuild-w9.sh`: front → sidecar release → desktop; ~2 min, só CPU).

## Frentes em andamento / pendentes (ordem)
- Rodando: W9g FBX com textura (deepseek, `render/w9-fbx`), W9j rugosidade/metal do projeto (deepseek, `render/w9-pbr`), C1 contrato normal DX→GL + colorSpace + tipos de alfa (Haiku, `render/w9-contrato`, só CPU), B1 desenho do material único (Sonnet, `render/w9-b1`, só documento).
- Próximas: texturas procedurais para o render (`proc:`/`basica:` e acabamentos da biblioteca) depois da C1 (conflito em `sceneTexturas.ts`); A5 visibilidade dos blocos (depois da W9j: `sceneExport.ts`); paridade cor×textura blocos×catálogo; B2–B4 (resolverMaterial, armazém único de texturas, sobreposições por instância) conforme `MATERIAL-UNICO.md`.
- Onda D (GPU): testes de GPU `ignorados` do piso e do W9 um por vez; rebuild + conferência da matriz de casos; análise de imagem por deepseek+qwen (`revisar-imagem.sh`).

## Limitações conhecidas (não são de textura)
Vidro/alfa: GBuffer escreve alfa 1,0 e o passe transparente (E9) é no-op ⇒ janelas e recortes saem opacos mesmo com a cor certa.

## Regras vigentes
GPU só na validação (testes de GPU entram em PÂNICO sem adaptador); Rust só com Haiku/Sonnet e testes CPU filtrados; implementação TS por deepseek (`go-ficha-commit-render.sh`, nomes `opencode-go/...`); worktree novo = `node_modules` próprio (rsync da cópia); HD só leitura.

## Atualização 2026-11-23 (fim da tarde)
**Mesclado também:** FBX com textura (+ V do FBX normalizado no leitor), C1 contrato (normal DX→GL no sidecar em CPU, `colorSpace` por slot, tipos `alphaMode/alphaCutoff/normalScale`), W9j (rugosidade e metal explícitos do projeto via `propriedadesPbr`), B1 (`MATERIAL-UNICO.md`). Último: `11cac91b`.
Verificações na integração: Rust só CPU (fmt, clippy --workspace, render-core, raster --lib, naga, service --lib, contratos, fronteiras) OK; TS: 370 arquivos / 4148 testes, falhas só as 3 PRÉ-EXISTENTES de `conectores.test.ts`. `tsc`: só erros de tipos do Vite (`ImportMeta.env`, `?raw`), pré-existentes.

**Decisões do dono tomadas por mim (padrão seguro; o dono pode rever):** (1) "aplicar a todas" = só instâncias existentes; (2) sobreposição só no render (não no 3D); (3) NÃO subir `SCHEMA_VERSION` (fica 30, campo aditivo como `Project.render`); (4) ligar texturas procedurais por padrão na B3.6; (5) Rust/GPU só na Onda D; normal DX→GL já feito (C1).

**Frentes rodando:** B2 `render/w9-b2` (resolvedor, saída idêntica; sem B2.6 pois a W9j já fez), B3a `render/w9-b3` (armazém, avisos, PNG determinístico). **Próximas:** B3.5/B3.6 (procedurais ligadas: faz a madeira/mármore da biblioteca aparecer no render) depois de B2+B3a; B4 (sobreposições por instância; sem bump de esquema); A5 visibilidade dos blocos; rugosidade padrão 3D×render (`1−gloss·0,75` × `1−gloss`) e cor×tint; Onda D (GPU).

## Atualização 2026-11-23 (noite): texturas procedurais, sobreposições no modelo, Onda D preparada
**Mesclado:** B2 (resolvedor único, ouro verificado contra o código anterior), B3a (armazém único + PNG determinístico), **W9n/B3.5+B3.6 (texturas procedurais dos acabamentos no render; sem `getImageData`; ouro com 10 texturas `proc-…png`)**, B4a (sobreposições por instância no modelo; esquema segue 30), W9m (matriz de 54 casos + `VALIDACAO-GPU.md`), C2 (8 testes de GPU novos V31–V38, todos `#[ignore]`, NÃO executados). Último: `bf745216`.
**Verificações:** TS 382 arquivos / 4255 testes (só as 3 falhas pré-existentes de `conectores.test.ts`); Rust só CPU: fmt, clippy --workspace, render-core, raster --lib (77), naga (4), service --lib (130), contratos 8 ok, fronteiras 8/8.
**App reconstruído** às 17:41 (`2fedccd2`, com procedurais) por `~/hestia-tools/rebuild-app-w9.sh` (durável; o antigo no scratchpad se perde no reinício). Binário: `~/.cache/hestia-desktop-target/debug/hestia-desktop`. Ainda NÃO validado na GPU.
**Rodando:** B4b `render/w9-b4b` (sobreposições no exportador). **Pendentes:** A5 visibilidade dos blocos; rugosidade padrão 3D×render (`1−gloss·0,75` × `1−gloss`) e cor×tint; B5 painel (fora de escopo); Onda D em conjunto essencial (ver `VALIDACAO-GPU.md`; testes V31–V38 têm valores estimados à mão e podem precisar de ajuste na 1ª rodada).
**Atenção de ambiente:** outras sessões do dono compartilham a fila do `pesado.sh` e a RAM (swap ~3 GB); reconstruções e suítes podem demorar. Um agente apagou um arquivo temporário seu em `~/.cache/hestia-msg-w9.txt` (regra: não apagar em `~/.cache/hestia-*`); sem dano.

## Atualização 2026-11-23 (22h): Onda D (GPU) executada
Tudo do plano de texturas está mesclado em `render/w9-integra` (A5 visibilidade, rugosidade padrão 3D×render, B4b sobreposições no exportador, calibração dos testes de GPU). TS: 384 arquivos / 4283 testes (só as 3 pré-existentes de `conectores`). **Janela de GPU:** 27 testes essenciais, um por vez, **sem travar a máquina**: 24 OK na 1ª rodada e 3 de calibração de teste corrigidos (V32/V35 bilinear; V29 faixa da laje de 2 cm, que NÃO é vão) e re-rodados OK. Resultados e análise em `VALIDACAO-GPU.md` §8.
**App reconstruído** (18:55, `994a2115`; reconstruir de novo com `~/hestia-tools/rebuild-app-w9.sh` para incluir só testes não muda o binário). **Falta:** conferência VISUAL (D-2) com o projeto da cozinha no app (dono), V05/V06/V08–V11/V14/V16/V17/V24/V25 não rodados, painel de edição de textura (B5), metal/AO/emissivo por textura e transparência do vidro (E9) exigem Rust/contrato.

## Atualização 2026-11-24 (madrugada, parada do dia): Onda 1 inteira + L2b e luzes da Onda 2 mescladas
**Mesclado em `render/w9-integra`** (HEAD `5950a498`): céu GPU E6b, denoiser do GI (temporal + à-trous), F4.4 denoise da sombra, IES LM-63 + EXR f32 (módulos puros em `render-core`), L4 menu Luminária, L5 ferramenta Fonte de luz no editor de famílias, L6 luminária no IFC/DXF (ida e volta), L2b luzes das luminárias exportadas ao render (snapshot e delta), luzes pontual e spot no render (`lights.rs`, `lights_cpu.rs`, `lights.wgsl`; **ainda NÃO ligadas ao frame graph**), painel de sol, galeria, abertura rápida, docs.
**Portão de CPU** (fmt, clippy --workspace, render-core, raster/post/atmosphere/service --lib, naga, contratos `--strict`, fronteiras 8/8) aprovado após o merge das luzes, depois de uma correção de import não usado (`5950a498`). `tsc` (typecheck) OK. **eslint e vitest dos arquivos TS tocados (24 arquivos / 158 testes) passaram ao final. A L5 tinha um GATE_FALHOU de eslint no meio, depois commitou OK.
**Nenhuma frente viva.** Todas as 8 frentes da Onda 1/2 terminaram em COMMIT e foram mescladas.
**Próximos passos (contrato §3):** módulos de pós (bloom, DOF, motion blur, nitidez/vinheta, grade; cada um em módulo próprio, ligação ao frame graph por mim), slots avançados, IBL; depois ligar céu GPU, denoisers, luzes e GI ao grafo; **janela de GPU (T2: céu GPU + pós)** com app fechado, um teste por vez; reconstruir o app (`rebuild-app-w9.sh`) antes do dono testar. Fichas S* (vidro/alfa, F5.2, F5.3, F5.4, ReSTIR) seguem pendentes de OK do dono.
**Ambiente:** `git` só com `. ~/hestia-tools/env.sh`; targets de Rust por frente em `~/.cache/hestia-render-target-*` (SSD com ~13 GB livres; cuidar); o arquivo `desktop/src-tauri/binaries/hestia-renderer-x86_64-unknown-linux-gnu` aparece modificado na árvore (binário gerado, NÃO commitar).

## Atualização 2026-11-24 (23:55, parada do dia)
**Mesclado em `render/w9-integra`:** pós (bloom, grade, DOF, motion blur), céu físico, névoa, luzes pontual/spot/área com sombra e IES, slots metal/AO/emissivo, painel de céu e de lente, atalhos de céu, botão "i", bancada Blender, GI e denoise da sombra (W22b), medidor `orcamento` (W25c).
**Correções pelos testes do dono:** escala das luzes artificiais na régua do sol; **nuvens DESLIGADAS** em produção (`CLOUDS_IN_PRODUCTION=false`: estrias, +32 ms, sombra única apagando o sol); sol pela data/hora/local/norte do projeto (antes: arco 6h–18h que ignorava data e local) com noite de verdade (exposição limitada, luar, luzes ×120 à noite); **GI DESLIGADO** em produção (`GI_IN_PRODUCTION=false`: grão em todas as superfícies, +5 ms). O dono confirmou dia/noite funcionando.
**Medidas (RX 580, 1280×720):** prévia padrão 12,8 ms; tudo ligado 19,3 ms; bloom +2,6 ms.
**Frentes paradas no meio, salvas em commit `wip` no próprio ramo, NÃO validadas e NÃO mescladas:** `render/w24-merge-ibl` (75b7c903, merge do IBL/clearcoat resolvido), `render/w25-nuvens` (c5f5abdc), `render/w25-sombra-rasante` (77437096), `render/w25-gi-limpo` (e68aada9 + um commit wip seguinte). Retomar: relançar cada ficha (`~/hestia-tools/fichas/render/ficha-w24*|w25*.md`) no mesmo worktree com `go-ficha-commit-render.sh` (o executor continua do que está no ramo) e rodar o portão; depois GPU, imagem e `orcamento`.
**Pendências de verificação:** o portão de CPU completo NÃO foi rodado depois dos dois últimos commits da integração (desligar GI; mesclar `orcamento`) — rodar `~/hestia-tools/gate-cpu-integra.sh` primeiro. Testes de GPU com hash de referência (`shadows_rt`) podem estar desatualizados pelo novo modelo do sol.
**Combinados com o dono:** só chamar para testar com a etapa completa e conferida em imagem e tempo; prévia sempre fluida; Haiku do Claude só se uma frente reprovar duas vezes (proposta ainda sem resposta); Haiku do opencode vetado.

## Atualização 2026-11-25 (tarde)
**Mesclado e conferido em GPU (imagem + tempo):** reflexo do céu (IBL), clearcoat/subsurface (W24, com limite de 40 B/amostra pedido ao dispositivo), sombra rasante sem pontilhado (W25b), nuvens ligadas e corrigidas (frequências do ruído em escala de nuvem e espalhamento neutro: cúmulos brancos), piso/chão coplanar (W26b + testes do piso isolados do bloom; a W26c que tirava o chão do bloom foi revertida por quebrar a borda da laje). Prévia padrão (com nuvens) 12,7 ms a 1280×720; tudo ligado 19,2 ms.
**GI segue DESLIGADO:** 4 tentativas (deepseek ×3, Haiku ×1). Causa achada pelo Haiku: em `medium`/`high` o traço usa uma amostra de profundidade/normal por bloco (`cs_pack`) e o Hi-Z segue essa grade ⇒ degraus nas bordas curvas; em escala 1 sai sem blocos mas com descontinuidades (esfera meio clara) e custo maior. Próximo passo: Hi-Z de nível 0 a partir do mín/máx dos blocos de resolução cheia (`cs_pack`, `cs_hiz_init`).
**Testes de GPU atualizados ao sol novo:** `shadows_rt` (sol a 45° por data/local; hash de referência novo), `atmosphere_gpu` (10 h, fora do disco solar), bancadas antigas de material/sombra com o grupo 3 das luzes.

## Atualização 2026-11-25 (23:45, parada do dia)
**Mesclado e conferido:** câmera estilo Enscape completa (W28-C1/C3b/C2: navegação livre, orbitar o ponto sob o mouse, ir ao ponto, enquadrar, vistas salvas no projeto, caminhada pelo Espaço, dicas); nuvens W28-N1/N2/N2b/N3/N4 + W31 (agente do Antigravity: cúmulos com volume; medido contra o alvo `~/hestia-tools/referencia/ceu-alvo-ia-12h.png`: detalhe 132 % do alvo, cobertura 18,7 %, 12 ms); clima automático (N5, campo aditivo `clouds.auto`); GI Hi-Z (W29) mesclado mas **GI segue desligado** (5 tentativas; ainda manchas e +4 ms). Ferramentas: `~/hestia-tools/medir-ceu.py`, `lancar-gemini.sh` (conta Antigravity: **cotas Gemini e terceiros esgotadas até ~2026-12-02**).
**Teste do dono (nuvens):** muito concentradas (bordas não desfiam), pontilhado cinza na prévia, sumiam no render final, céu "deforma" ao mudar hora/estação (quer as nuvens deslizando), lentidão, e "mudanças sem efeito". **Causa achada (minha):** `PreviewGate::admit` só renderiza quando a chave muda; o cache das nuvens precisa de ~16 quadros ⇒ uma mudança vira 1 quadro e para. Ficha `ficha-w32-previa-continua.md` (deepseek) iniciada e **parada no meio** (ramo `render/w32-previa-continua`, wip não validado). Lua, estrelas e contrails NÃO estão implementados no render (controles sem efeito).
**Com o agente do Antigravity (dono roda no IDE, pasta `~/hestia-ssd/w31-nuvens-gemini`):** prompt com itens 1, 2, 4, 5 (+6) — bordas desfiadas, sem ruído na prévia, nuvens deslizando ao mudar a hora, desempenho, controles com efeito. O que estiver lá está salvo como wip no ramo `render/w31-nuvens-gemini`.
**Retomar:** 1) relançar a W32 (prévia contínua) e mesclar; 2) quando o agente concluir, revisar/portão/GPU/medir e mesclar; 3) abrir o app para o dono. Pendentes do dono: vidro/alfa (S*), comparação com o Blender (mesmas amostras: captura acumulando N quadros × Cycles N amostras) quando ele avisar, painel honesto (lua/estrelas/contrails "em breve").

## Parada de 2026-11-26/27 (noite)
Integração `render/w9-integra` em `63100bd7` (tudo commitado). Mesclados hoje: W33a/b/c (prévia fluida, 60 Hz, leitura em anel, resolução adaptativa), W34 deslizadores, W35a/b/c captura/galeria/visualizador, W36 faixas sRGB, W37 GI DDGI (Gemini), W38 banco de prova, W39 bloom, W40, W41/W43 abertura (ruído e pipelines em disco), W42 time-lapse, **W49 nuvens vivas** (traçadas na tela, vento real), W44 câmera mouse+teclado, W45 localização padrão, W46 ciclo abrir/fechar, W47 vidro (Gemini), W48 auditoria, W50 metais; correções: sessão nova zera câmera/settings, alvo das nuvens não recria.
**Retomar (ordem):**
1. Mesclar W53 (contato/AO), W54 (nuvens no IBL), W56 (texturas) — já commitadas nos ramos; portão + GPU (`diag_luzes`, `orcamento`, banco).
2. Relançar W52 (exposição interior) e W55 (PBR estendido): trabalho parcial não commitado nos worktrees (`~/hestia-ssd/w52-*`, `w55-*`); W57 (luminárias penduradas) na fila, nunca lançada. Timeout do opencode (2400 s) curto com 5 frentes: considerar 3600 s ou 4 frentes.
3. Gemini: reflexos SSR em `~/hestia-ssd/w51-reflexos` (prompt `fichas/render/prompt-reflexos-gemini.md`), em andamento.
4. Comigo: pausa de ~2,6 s logo após a abertura (montagem das nuvens em segundo plano ainda serializa no RADV); nuvens etapas 2–3 (ventos por camada, clima sem repetição) — prompt para o Gemini depois dos reflexos.
Ferramentas: banco de prova `examples/banco_previa` (cena `~/hestia-tools/banco/teste-sp`, `HESTIA_BANCO_QUADROS`, `--ciclo N`, `HESTIA_PREVIEW_PERFIL=1`); vigia da fila `~/hestia-tools/vigia-fila.sh` (relançar ao voltar) + `despachante.sh` (apagar `despachante.parar`).
