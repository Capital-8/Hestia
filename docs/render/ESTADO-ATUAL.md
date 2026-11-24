# Estado atual — renderer dentro do Hestia

**Data:** 2026-11-23
**Branch de integração:** `render/w9-integra` (sobre `feat/render-enscape-like`) — trabalho local, **sem `git push`** e
sem merge na principal. Último merge: `67dc6502` (galeria); depois dele, só correção de documentação.
**Fluxo vigente:** **`CONTRATO-DE-EXECUCAO.md`** (Passo 0 + Onda 1). Onde este documento divergir do contrato, vale o
contrato.
**Resumo:** E0–E4 fechadas (F0 ratificado e F1 aprovada com ressalvas em 2026-11-21). **E5 quase concluída** (falta
F2.10 e a conferência visual formal). **E6, E7, E8 e E9 em andamento.** **E10 e E11 pendentes**, com entregas avulsas já
mescladas.

## 1. Visão geral

| Etapa | Estado | O que já está mesclado | O que falta |
|---|---|---|---|
| **E5** (F2) | 🔄 quase concluída | F2.0–F2.9; texturas de tudo (W9); piso × chão por máscara; 27 testes de GPU validados | **F2.10** (goldens/medição) e **conferência visual formal** (checkpoint 1) |
| **E6** (F3) | 🔄 em andamento | E6a/E6a2: céu físico em CPU | **E6b**: céu na GPU (LUTs em compute, IBL) e aprovação visual |
| **E7** (F4) | 🔄 em andamento | F4.1/F4.2 BVH em compute; F4.3 sombra RT do sol; F4.5 TAA; F4.6 oráculo auditado | **F4.4** (denoise de sombra) em andamento; F4.7 (spike, não crítico) |
| **E8** (F5) | 🔄 em andamento | F5.1 traço em tela do GI, **como módulo** (não ligado ao grafo) | **denoiser do GI** em andamento; F5.2–F5.7; checkpoint 2 |
| **E9** (F6) | 🔄 em andamento | L1–L3 da Luminária; contrato `render-scene/1.3` (aceito, não renderizado) | **L4** em andamento; L2b, luzes no render, vidro/alfa, L5/L6, **E9b** |
| **E10** (F7) | ⏳ pendente | módulos de pós em preparação (Onda 1) | nuvens, névoa, DOF, motion blur, bloom, sharpen |
| **E11** (F8 = V1) | ⏳ pendente | galeria completa; abertura instantânea | captura HQ no mesmo grafo, modo de repouso, EXR f32 (em andamento), checkpoint 3 |

## 2. O que está mesclado e como foi validado

### 2.1 Imagem base (E5 / F2)

- **F2.0** frame graph canônico de **18 passes** (`render-frame-graph.json`, conferido pelo CI), com os passes novos
  nascendo no-op.
- **F2.1** GBuffer v2 (normal f16, material, normal geométrica octaédrica, velocidade).
- **F2.2 / F2.2b** materiais por grupo e **texturas na GPU**, de ponta a ponta no sidecar; **F2.3** PBR direto (GGX).
- **F2.4** CSM + PCSS; **F2.5** GTAO + ambiente **SH9** do céu.
- **F2.6a** tonemap ACES Hill; **F2.6b** auto-exposição por histograma (recalibrada).
- **F2.7** painel de presets nos **7 idiomas**; **F2.8** terreno/chão; **F2.9** navegação estável.
- **Piso × chão** por máscara de profundidade (`PISO-MASCARA.md`): o chão some só da visão direta onde há projeto
  coplanar a menos de `max(2 cm, 8 passos de depth)`; sombra, AO e GI são mantidos.

### 2.2 Texturas e materiais de tudo (W9)

O W9 fechou o caminho de **textura e cor de tudo no render**: biblioteca de componentes, blocos importados, projeto e
vidro tingido.

| Documento | O que cobre |
|---|---|
| `W9-BIBLIOTECA.md` | componentes da biblioteca: grupos com `materialId`, materiais `comp_*`, geometria sem duplicar |
| `W9-COBERTURA.md` | portas, janelas, escadas e blocos de gltf/glb/obj/dae/fbx/skp/zip |
| `W9-RUST.md` | lado Rust/contrato: UV de malha, limite de textura (32 MiB), testes de CPU |
| `W9-TS.md` | prova com projeto real (cozinha), `materialId` no `ModelScene.draw`, avisos de textura |
| `TEXTURAS-SLOTS.md` | auditoria de slots, da fonte ao shader |
| `UV-CONVENCAO.md` | convenção única de UV/V (topo-esquerda) e compatibilidade de assets antigos |
| `MATERIAL-UNICO.md` | um modelo, um `resolverMaterial`, um armazém de texturas (B1–B4) |

Já mesclados também: resolvedor único de material (B2), armazém único com **PNG determinístico** (B3a), **texturas
procedurais dos acabamentos** no render (B3.5/B3.6, sem `getImageData`), **sobreposições por instância** no modelo (B4a) e
no exportador (B4b), **rugosidade padrão 3D×render** e **visibilidade dos blocos** (A5). O esquema do projeto **segue 30**
(campos aditivos).

### 2.3 Validação de GPU (Onda D)

A janela de 2026-11-23 rodou o **conjunto essencial de 27 testes, um por vez, sem travar a máquina**: 24 OK na 1ª rodada e
3 falhas de **calibração do teste** corrigidas e re-rodadas OK (`VALIDACAO-GPU.md §8`). Prova: cor por material e por
grupo, EOTF sem quantização grosseira, cache de material, determinismo 3×, UV de malha e `repeat=false`, cor × textura
embutida, instância espelhada/girada, rugosidade (canal G), normal DirectX convertido, metal, vidro tingido, faces sem
vazamento e o piso estável com e sem TAA.

**Fora do conjunto essencial** (não rodados): V05, V06, V08–V11, V14, V16, V17, V24 e V25. **Não há validação visual**:
a conferência lado a lado Modelo 3D × Render do projeto real (cozinha) depende do app com o projeto do dono
(`VALIDACAO-GPU.md §8.3`).

### 2.4 Céu, BVH e sombras (E6/E7)

- **E6a/E6a2:** céu físico 4D com referência em CPU e testes. As metas de zênite e difusa da ficha **não foram
  atingidas** — é a física da spec, a calibrar visualmente na E6b.
- **F4.1/F4.2:** BVH em compute com traversal; medição de **117,8 Mrays/s primários e 182,8 Mrays/s de sombra** na RX 580
  (`BENCHMARK-RT.md`).
- **F4.3:** sombra RT do sol híbrida com a CSM. **F4.5:** jitter + TAA próprio.
- **Oráculo** path tracer em CPU auditado: vale como régua (junto de cenas analíticas), já que não há stills do Enscape
  (`D-REV-8`).

### 2.5 GI, luzes e contrato (E8/E9)

- **F5.1** (traço em tela do GI, Hi-Z e travessia, com referência em CPU) está **mesclado como módulo isolado**, ainda
  **não ligado ao frame graph** — a ligação é do coordenador. Validado só em CPU; o teste de GPU está escrito e não foi
  executado (`GI-F5.1.md`).
- **Luminária L1–L3:** bloco `luz` na família, conversão para `cd`/`cd·m⁻²` (lm só na importação) e catálogo de **8
  famílias** (`LUMINARIA.md`).
- **Contrato `render-scene/1.3`** aditivo (`CONTRATO-CENA.md`): luzes ponto/spot/área, `material.emissive`, slots
  `metalness`/`ao`/`emissive` e `alphaMode`/`alphaCutoff`. O sidecar **aceita e guarda**, mas **nada disso é renderizado
  ainda** (aviso `feature_parsed_not_rendered`, uma vez por tipo). Cena sem luz mantém o `sceneHash` antigo.

### 2.6 App e interface já mesclados

- **Painel de sol e localização:** hora, data, fuso, latitude/longitude, norte verdadeiro e estudo solar, com campo de
  local no projeto.
- **Galeria completa:** miniaturas, metadados, abrir, excluir e comparar.
- **Abertura instantânea:** sidecar pré-aquecido e cena reaproveitada (a cena enviada não leva textura provisória); a
  abertura caiu para ~0,9 s.
- **Painel Render nos 7 idiomas** (F2.7) e **diagnóstico persistente** da abertura (`render-diag.log`).

## 3. Em andamento

| Frente | Escopo | Onde acompanhar |
|---|---|---|
| **E6b** céu em GPU | LUTs de transmitância/irradiância/espalhamento em compute, IBL, `sunOcclusion` | `CONTRATO-DE-EXECUCAO.md` (Onda 1); spec em `SPEC-ATMOSFERA-V2` |
| **F4.4** denoise de sombra | variância → bilateral separável → composição por razão | `ROADMAP-V1.md` §E7 |
| **Denoiser do GI** | temporal + espacial próprio, difuso e especular separados | `ROADMAP-V1.md` §E8 (F5.4) |
| **L4** Luminária no app | menu Sistemas ▸ Elétrico ▸ Luminária, Biblioteca, painel Fotometria, 7 idiomas | `LUMINARIA.md §4–5` |
| **Parser IES LM-63** | perfil fotométrico normalizado (máximo 1) | `CONTRATO-DE-EXECUCAO.md` (Onda 1) |
| **Escritor EXR f32** | EXR linear sem clamp, prova de pico > 1,0 | `CONTRATO-DE-EXECUCAO.md` (Onda 1) |

## 4. Pendências e lacunas conhecidas

1. **F2.10** — goldens por shot (S1–S5), medição oficial e relatório `BENCHMARK §4.4`; **checkpoint visual 1**.
2. **Conferência visual formal (D-2)** do projeto real da cozinha, Modelo 3D × Render, com análise pela dupla
   deepseek+qwen (`revisar-imagem.sh`); o coordenador fecha o parecer e o dono aprova o checkpoint.
3. **Vidro e alfa:** o GBuffer escreve alfa 1,0 e o passe transparente (E9) é no-op ⇒ janelas e recortes saem opacos,
   mesmo com a cor certa.
4. **Luzes no render** e **L2b** (exportar luzes da família): o contrato 1.3 já aceita, o render ainda não consome.
5. **Metal/AO/emissivo por textura** e **painel de edição de textura (B5)** exigem Rust/contrato.
6. **GI:** F5.2–F5.7 (BVH no miss, cache de radiância, denoise, BRDF × AO, reflexos, presets) e checkpoint 2.
7. **E9b** (still por path tracing em GPU) e **E10/E11** (pós, captura HQ, modo de repouso, EXR/PNG+ICC, checkpoint 3).
8. **Testes de GPU:** só rodam em janela própria, um por vez, com o app fechado; sem ICD Vulkan eles **entram em pânico**
   (não pulam) e sem adaptador pulam com mensagem — por isso o portão rotineiro de Rust é **só de CPU**.
9. **Falha pré-existente:** `packages/model/src/familia/biblioteca/conectores.test.ts` (3 testes) espera 35 famílias na
   tabela de conectores e a biblioteca já tem 43 — falha também na base, não é regressão do render.
10. **Checkpoints visuais 1, 2 e 3**: nenhum aprovado pelo dono até aqui.

## 5. Como retomar

```sh
# Regra: todo comando começa com o ambiente; comando pesado sempre pelo guarda.
. ~/hestia-tools/env.sh
cd crates/render
export CARGO_TARGET_DIR=$HOME/.cache/hestia-render-target

~/hestia-tools/pesado.sh cargo fmt --check
~/hestia-tools/pesado.sh cargo clippy -p render-core --all-targets
~/hestia-tools/pesado.sh cargo test -p render-core          # CPU; um crate por vez
~/hestia-tools/pvitest.sh apps/web/src/plugins              # vitest por arquivos/pastas

node scripts/check-render-contracts.mjs --strict
node scripts/check-render-boundaries.mjs
```

- **Reconstruir o app** (front → sidecar release → desktop): `~/hestia-tools/rebuild-app-w9.sh` (~2 min, só CPU).
  Binário em `~/.cache/hestia-desktop-target/debug/hestia-desktop`.
- **Worktree novo exige `node_modules` próprio** (cópia com os links `@hestia/*` relativos; symlink para outro checkout
  faz o vitest testar o pacote errado).
- **Fila e memória:** máquina de 7,7 GB; `pesado.sh` serializa, exige ≥ 2,5 GB livres e aborta com 99; o vigia encerra
  trabalho do Hestia abaixo de 500 MB. Nada de `cargo test --workspace` fora do portão
  (`-- --test-threads=4`).

## 6. Onde está cada assunto

| Assunto | Documento |
|---|---|
| Fluxo vigente, ondas, modelos, regras de GPU, aprovações `S*` | `CONTRATO-DE-EXECUCAO.md` |
| Etapas E0–E12, decisões `D-REV-*`, registro histórico | `ROADMAP-V1.md` |
| Plano detalhado do F2 (F2.0–F2.10) | `PLANO-F2.md` |
| Contrato de cena (1.3: luzes, slots, alfa) | `CONTRATO-CENA.md`, `SCHEMAS.md` |
| Texturas e materiais | `TEXTURAS-SLOTS.md`, `UV-CONVENCAO.md`, `MATERIAL-UNICO.md`, `W9-*.md` |
| Piso sobre o chão | `PISO-MASCARA.md` |
| Validação com GPU (matriz e resultados) | `VALIDACAO-GPU.md`, `TEXTURAS-MATRIZ.md` |
| GI F5.1 | `GI-F5.1.md` |
| Luminária | `LUMINARIA.md` |
| Retomada detalhada de 22/11 e diário de merges | `RETOMADA-2026-11-22-noite.md` |
| Protocolo do sidecar, fronteiras e CI | `PROTOCOLO.md`, `CI.md` |

## 7. Histórico

O **protótipo antigo** foi removido em 2026-11-21 (`crates/hestia-renderer`, `rustRenderer.integ.ts`,
`LiveRenderOverlay.tsx`); ficou só o registro em `docs/plugins/06-validacao-processo-rust.md`. O diário de merges e as
armadilhas de ambiente estão em `RETOMADA-2026-11-22-noite.md`; o registro por etapa, em `ROADMAP-V1.md`.
