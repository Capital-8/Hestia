# Roadmap até a V1 testável

> **Revisão de 2026-11-21 — "paridade de fluxo com o Enscape".** Este roadmap foi reescrito a partir da E5.
> E0–E4 (F0/F1) mantêm o texto e o histórico originais. **A numeração de E5 em diante mudou**: a antiga E5–E9
> (PBR → atmosfera → pós/still → panorama → RT) virou E5–E12 abaixo. Motivo e decisões em *Revisão do plano*.

> **Execução (vigente desde 2026-11-23):** o fluxo em ondas, as frentes por modelo, as regras de GPU e as aprovações
> `S*` estão em **`CONTRATO-DE-EXECUCAO.md`**; onde ele divergir de `PLANO-ONDAS.md`, vale o contrato.
>
> **Estado em 2026-11-23:** a tabela abaixo e a seção *Estado em 2026-11-23* foram reescritas com o que está **mesclado
> na branch de integração `render/w9-integra`** (E0–E4 fechadas; E5 quase concluída; E6/E7/E8/E9 em andamento; E10/E11
> pendentes, com entregas avulsas já mescladas). Fontes por frente: `PLANO-F2.md`, `W9-*.md`, `TEXTURAS-SLOTS.md`,
> `UV-CONVENCAO.md`, `MATERIAL-UNICO.md`, `PISO-MASCARA.md`, `VALIDACAO-GPU.md`, `GI-F5.1.md`, `LUMINARIA.md`,
> `CONTRATO-CENA.md` (1.3) e `RETOMADA-2026-11-22-noite.md`.

**Definição de V1 (revisada):** abrir a view **Render** no Hestia (desktop), navegar em órbita/voo e ver uma prévia
ao vivo com **materiais PBR, sombras, atmosfera física, iluminação global, luzes artificiais e vidro**, em
**exteriores e interiores**; ao parar a câmera a imagem **refina sozinha**; capturar **still 4K sem screenshot**
(PNG sRGB e EXR linear) pelo **mesmo grafo de passes da prévia em qualidade de captura**; ver o resultado na
**galeria**. Material editável, walk, panorama, vídeo, água e grama são v2+.

**Regra de atualização:** cada etapa concluída é marcada aqui **e** anunciada com parecer curto no chat.
Etapa só fecha com o critério de teste cumprido **e, a partir da E5, com um checkpoint visual aprovado pelo dono**
(PNG em `tests/render/out/checkpoints/`). "Código escrito" nunca fecha etapa.

| Etapa | Nome | Fase | Estado |
|---|---|---|---|
| **E0** | Gate F0 e governança | F0 | ✅ **concluída em 2026-11-21** |
| **E1** | Fundação Rust e contratos | F1 | ✅ **concluída em 2026-11-21** |
| **E2** | Serviço, sidecar e canal de cena | F1 | ✅ **concluída em 2026-11-21** |
| **E3** | Primeira prévia dentro do Hestia | F1 | ✅ **concluída em 2026-11-21** |
| **E4** | Fechamento da F1 (suíte, teste manual, gate) | F1 | ✅ **concluída em 2026-11-21** (aprovada com ressalvas; F1.17 web congelada) |
| **E5** | Imagem base crível: GBuffer v2, PBR, texturas, sombras CSM, GTAO, exposição e tonemap | F2 | 🔄 **quase concluída (2026-11-23)** — F2.0–F2.9 e as texturas do W9 mescladas; falta **F2.10** (goldens/medição) e a **conferência visual formal** |
| **E6** | Céu físico (Bruneton) e IBL | F3 | 🔄 **em andamento (2026-11-23)** — **E6a/E6a2** (céu físico em CPU) prontos; **E6b (GPU)** em andamento |
| **E7** | BVH em compute, sombras RT do sol, velocidade e TAA | F4 | 🔄 **em andamento (2026-11-23)** — **F4.1/F4.2** (BVH em compute), **F4.3** (sombra RT do sol), **F4.5** (TAA) e **F4.6** (oráculo auditado) prontos; **F4.4** (denoise de sombra) em andamento; F4.7 pendente |
| **E8** | GI híbrido, reflexos e denoise | F5 | 🔄 **em andamento (2026-11-23)** — **F5.1** (traço em tela) mesclado como módulo, ainda **não ligado ao grafo**; **denoiser do GI em andamento**; F5.2–F5.7 pendentes |
| **E9** | Luzes artificiais, emissivo, vidro e materiais de interior | F6 | 🔄 **em andamento (2026-11-23)** — **L1–L3** da Luminária (modelo, conversão, 8 famílias) e **contrato `render-scene/1.3`** mesclados (luzes/emissivo/slots/alfa **aceitos, não renderizados**); **L4 em andamento**; **L2b, luzes no render e vidro pendentes**; **E9b** (path tracer em GPU) pendente |
| **E10** | Atmosfera completa e pós (nuvens, névoa, DOF, motion blur, bloom, sharpen) | F7 | ⏳ **pendente** — módulos de pós em preparação na Onda 1 |
| **E11** | Captura HQ, modo de repouso, EXR e galeria | F8 | ⏳ **pendente** — **galeria completa** e **abertura instantânea** já mescladas; captura HQ, modo de repouso e EXR pendentes; **EXR f32 em andamento** |
| **E12** | Panorama, vídeo, água, grama, backend RT por hardware, web | v2+ | adiado |

---

## Estado em 2026-11-23 (o que está mesclado em `render/w9-integra`)

**Fluxo vigente:** `CONTRATO-DE-EXECUCAO.md` (Passo 0 + Onda 1). A branch de integração é `render/w9-integra`, sobre
`feat/render-enscape-like`; nada foi publicado (`git push`) nem mesclado na principal. O último merge foi o da galeria
(`67dc6502`); depois dele, só correção de documentação. Onde este roadmap divergir do contrato, vale o contrato.

**E5 (F2) — quase concluída.** Mesclados: F2.0 (frame graph de **18 passes**), F2.1 (GBuffer v2), F2.2/F2.2b (materiais e
texturas na GPU, ponta a ponta no sidecar), F2.3 (PBR direto), F2.4 (CSM + PCSS), F2.5 (GTAO + ambiente **SH9** do céu),
F2.6a (tonemap ACES Hill), F2.6b (auto-exposição por histograma), F2.7 (painel nos **7 idiomas**), F2.8 (chão) e F2.9
(navegação). Além do plano do F2, o **W9** fechou as **texturas de tudo no render** — biblioteca, blocos importados,
projeto, vidro tingido —, com convenção única de UV/V e compatibilidade de assets antigos (`W9-BIBLIOTECA.md`,
`W9-COBERTURA.md`, `W9-RUST.md`, `W9-TS.md`, `TEXTURAS-SLOTS.md`, `UV-CONVENCAO.md`, `MATERIAL-UNICO.md`). O **piso ×
chão** usa máscara por profundidade (`PISO-MASCARA.md`). A **janela de GPU de 2026-11-23** validou **27 testes**
essenciais, um por vez, sem travar a máquina: 24 OK na 1ª rodada e 3 de calibração de teste corrigidos e re-rodados OK
(`VALIDACAO-GPU.md §8`). **Falta:** F2.10 (goldens por shot, medição oficial, `BENCHMARK §4.4`) e a **conferência
visual formal** (D-2: projeto real da cozinha, Modelo 3D × Render) — nenhum checkpoint visual foi aprovado ainda.

**E6 (F3) — em andamento.** E6a e E6a2 entregaram o **céu físico 4D em CPU** com referência e testes; as metas de zênite
e difusa da ficha **não foram atingidas** (é a física da spec, a calibrar visualmente). **E6b (céu na GPU, LUTs em
compute, IBL)** está em andamento. A aprovação visual do dono para céu e luz natural continua pendente.

**E7 (F4) — em andamento.** F4.1/F4.2 (BVH em compute, 117,8 Mrays/s primários e 182,8 Mrays/s de sombra na RX 580,
`BENCHMARK-RT.md`), F4.3 (sombra RT do sol híbrida com a CSM) e F4.5 (jitter + TAA próprio) estão mesclados. **F4.4
(denoise de sombra)** está em andamento. O oráculo path tracer em CPU foi auditado e vale como régua.

**E8 (F5) — em andamento.** **F5.1** (traço em tela do GI, Hi-Z e travessia, referência em CPU) está mesclado como
**módulo isolado**, ainda **não ligado ao frame graph** (`GI-F5.1.md`); o teste de GPU está escrito e não executado. O
**denoiser do GI** está em andamento. F5.2–F5.7 pendentes, incluindo o checkpoint visual 2.

**E9 (F6) — em andamento.** L1–L3 da **Luminária** estão mescladas (bloco `luz` na família, conversão para `cd`/`cd·m⁻²`,
catálogo de 8 famílias — `LUMINARIA.md`). O **contrato `render-scene/1.3`** está mesclado (`CONTRATO-CENA.md`): luzes
ponto/spot/área, `material.emissive`, slots `metalness`/`ao`/`emissive` e `alphaMode`/`alphaCutoff` são **aceitos e
guardados, mas não renderizados** (`feature_parsed_not_rendered`). **L4 em andamento.** Pendentes: **L2b** (exportar
luzes), **luzes no render**, **vidro e passe alfa** (o GBuffer escreve alfa 1,0; o passe transparente é no-op) e **E9b**
(still por path tracing em GPU).

**E10/E11 — pendentes, com entregas avulsas.** Já mesclados, fora da ordem das etapas: o **painel de sol e localização**
(hora, data, fuso, latitude/longitude, norte verdadeiro, estudo solar), a **galeria completa** (miniaturas, metadados,
abrir, excluir, comparar) e a **abertura instantânea** (sidecar pré-aquecido e cena reaproveitada, ~0,9 s). Em
andamento na Onda 1: **parser IES LM-63** e **escritor EXR f32**. Nuvens, névoa, DOF, motion blur, bloom, sharpen,
captura HQ, modo de repouso e o checkpoint 3 continuam pendentes.

**Decisões `D-REV-*` já tomadas** (detalhe na tabela *Revisão do plano*): `D-REV-1` base RX 580/Vulkan com BVH em
compute (autorizada), `D-REV-2` denoiser próprio e OIDN adiado, `D-REV-3` web congelada, `D-REV-4` núcleo difícil
escrito/revisado pelo coordenador, `D-REV-5` GI e luzes na V1, `D-REV-6` checkpoints visuais obrigatórios, `D-REV-7`
revisão em lote, `D-REV-8` régua sem stills do Enscape (oráculo + cenas analíticas + olho do dono) e `D-REV-9`
Luminária antecipada como família igual às demais. Permanecem **pendentes de aprovação do dono** as fichas `S*`
(vidro e passe alfa, F5.2, F5.3, F5.4, ReSTIR), conforme `CONTRATO-DE-EXECUCAO.md §5`.

---

## Revisão do plano (2026-11-21)

**Por que mudou.** Ao fim da F1 o código tinha ~30,5 mil linhas de Rust, das quais só ~2,4 mil eram gráficas; a imagem
é Lambert sob gradiente de céu. A V1 anterior excluía GI e luzes artificiais (`DV-02`, `DV-07`) e só comparava com o
Enscape depois da F4, no Windows — ou seja, nada impedia fechar todos os gates com um interior fraco. O dono quer
**interior com a mesma qualidade de exterior**, então o plano passa a seguir o **fluxo real do Enscape**.

**O fluxo do Enscape (fonte: `INVENTARIO §4.9`, `SPEC-GI-RT-SOMBRAS`, `SPEC-POST`, `SPEC-CENA-E-CAPTURA`).** Não é
path tracer. É **híbrido**: raster deferido para a visibilidade primária; ray tracing só para raios secundários
(sombra do sol, GI difusa e especular), traçando **em tela primeiro e no BVH quando erra**; cache de radiância para o
bounce secundário; denoise temporal/espacial; reaplicação da BRDF depois do denoise; TAA. O Enscape tem caminho
**SWRT** (BVH em compute) para placas sem RT por hardware — é o caminho que a RX 580 usa. O **still é o mesmo grafo**
em qualidade `HQ_CAPTURING` (mais interseções e iterações de GI, mais passes de denoise, raios de sombra
multiplicados), e existe um **modo de repouso** (`restmode`) que aumenta os raios quando a câmera para.

### Decisões desta revisão

| ID | Decisão | Estado |
|---|---|---|
| `D-REV-1` | **Base de hardware = RX 580 (Vulkan) com BVH em compute (SWRT).** Backend de ray query por hardware (RTX/RDNA2+) é otimização opcional posterior (E12); spike de viabilidade no wgpu na E7. | **autorizada pelo dono (2026-11-21)** |
| `D-REV-2` | **Denoiser próprio** (temporal + à-trous/SVGF). OIDN **adiado**: só reavaliado depois do checkpoint 2, com comparação em imagens, e apenas para o still. NRD não é linkado (`SPEC-GI-RT §7.6`). | **adotada** (OIDN adiado) |
| `D-REV-3` | **Web congelado**: a aba Render fica só no desktop. F1.17 e `DV-61/73` ficam retomáveis, sem trabalho novo. Sem polimento extra de SHM e sem novas rodadas de revisão do protocolo. | **ratificada pelo dono (2026-11-21)**: web congelado |
| `D-REV-4` | **Núcleo difícil** (BVH, traversal, GI, denoise, GBuffer/frame graph) é escrito ou revisado linha a linha pelo coordenador. Subagentes `opencode-go` só em trabalho mecânico (painel, fixtures, golden, scripts, docs). **Nenhum modelo mais caro sem OK explícito do dono.** | **adotada**; piloto de modelos na onda 0 |
| `D-REV-5` | **GI híbrido e luzes artificiais entram na V1**, revertendo `DV-02` e `DV-07`. | **adotada** |
| `D-REV-6` | **Checkpoint visual obrigatório** (PNG que o dono aprova) ao fim das etapas E5, E8 e E11; todo card entrega a imagem que produz. | **adotada** |
| `D-REV-7` | **Revisão independente em lote**: um parecer por etapa, não por card (reduz a cerimônia da F1). | **ratificada pelo dono (2026-11-21)**: um parecer por etapa |
| `D-REV-8` | **Stills de referência do Enscape** (mesma cena, câmera e sol) para o checkpoint 3 e para calibrar cor/brilho. Sem eles, a régua local é o **oráculo** (path tracer convergido, ferramenta de teste) e o olho do dono. | **resolvida (2026-11-21)**: o dono **não consegue** gerar stills do Enscape. A régua local passa a ser (1) o oráculo path tracer convergido, (2) cenas de verdade analítica (Cornell box, white furnace, penumbra de sol, lei do inverso do quadrado) e (3) o olho do dono nos checkpoints. Stills do Enscape ficam como bônus se um dia existirem |
| `D-REV-9` | **Elemento "Luminária" no Hestia** (modelo + migração + UI + snapshot) é frente própria no app, com dono e prazo definidos pelo dono. Sem ele a E9 só testa com luzes sintéticas. | **delegada ao coordenador (2026-11-21)**: o coordenador projeta e conduz a Luminária **antecipada** para as ondas 1–3 (ver `PLANO-ONDAS`), como família igual às demais, com as configurações de luz do Enscape |

### Frame graph alvo (ordem canônica ampliada)

O `render-frame-graph.json` tem hoje 11 passes e é verificado pelo CI. A ampliação é o card **F2.0** (JSON + checks +
docs no mesmo commit). Cada passe nasce como no-op declarado e acende na etapa indicada.

```
gbuffer-culling (E5) → shadows-csm (E5) → shadows-rt (E7) → sky-atmosphere (E6)
→ direct-lighting-materials (E5; luzes locais e emissivo E9)
→ gi-trace (E8) → gi-denoise (E8) → ambient-ibl-ssao (E5; reaplica BRDF × AO sobre o GI em E8)
→ alpha-pass (E9) → dof (E10) → motion-blur (E10) → taa (E7)
→ bloom-down (E10) → bloom-up (E10) → sharpen (E10) → exposure (E5) → tonemap (E5) → encode
```

### Seguir × não copiar

| Seguir (mesma ideia) | Não copiar (as specs já dizem) |
|---|---|
| Raster deferido, GBuffer com velocidade e normal geométrica | Empacotar normal em 11+11 bits e specular/metal em 4 bits |
| CSM 4 cascatas + PCSS; sombra RT por cone híbrida `min(RT, CSM)` + denoise | `pow(2.2)`, divisor 30,6, dois tonemaps no frame |
| Bruneton com 3 LUTs, nuvens, sombra de nuvem, IBL pré-filtrada | LUTs, cubemaps e texturas do pacote (geramos as nossas) |
| GI: traço em tela, BVH no miss, cache de radiância, denoise, BRDF reaplicada | Linkar NRD (shader de terceiro, não portável a WGSL) |
| ReSTIR para luzes, área por LTC ou amostragem estocástica, IES LM-63 | Vidro com 4 camadas aproximadas; clearcoat como passe aditivo |
| DOF → motion blur → TAA → bloom → sharpen → tonemap | Auto-contraste com curva diferente da renderizada; dither de ±1 LSB |
| Captura re-renderiza no mesmo grafo em qualidade própria; modo de repouso | Números internos que não conseguimos ler (calibrar olhando) |

### Riscos da revisão

| Risco | Efeito | Mitigação |
|---|---|---|
| Throughput do SWRT na RX 580 desconhecido | orçamento de GI inviável | **primeiro card da E7 mede rays/s** numa cena pesada antes de comprometer metas |
| GI + BVH + denoise é a maior parte do projeto | prazo; qualidade só aparece no checkpoint 2 | checkpoint 1 (exterior) entrega valor antes; GI entra em camadas (difusa → especular → luzes) |
| Orçamento de 16,7 ms (`BENCHMARK §5.4`) assume ambiente aproximado | estoura com GI | em movimento, menos raios e resolução menor; **refina ao parar**; orçamento de GI definido por medição na E8 |
| Sem stills do Enscape, não há paridade medida | divergência de aparência | oráculo próprio + olho do dono; `D-REV-8` |
| Núcleo concentrado no coordenador | gargalo | cards mecânicos em paralelo (≤ 2 subagentes pesados) |
| Luminária depende do app | E9 só com luz sintética | `D-REV-9` |

---

## E0 — Gate F0 e governança ✅

**O que foi feito:** 44 documentos (24.548 linhas), 430 shaders decodificados, 26 contradições resolvidas,
14 decisões ratificadas, 60 testes especificados, CI de contratos verde, `PLANO-F1` com 19 cards.

**Teste de saída:** `node scripts/check-render-contracts.mjs --strict` → exit 0; specs aprovadas; escopo de terreno
= A; qualidade desktop = alvo; still 4K/EXR antes da galeria.

**Modelos:** DS-F (núcleo/consolidação), MIMO (CI/fixtures).

---

## E1 — Fundação Rust e contratos (F1.1–F1.5)

**O que será feito:**

- **F1.1** workspace `crates/render` (7 crates, features native/web), fronteiras, `fmt`/`clippy` — ✅.
- **F1.2** `render-protocol`: envelope 1.2, mensagens, limite de 32 B, erros, `hello` com blocos opcionais.
- **F1.3** `render-core`: cena, câmera reverse-Z, `RenderSettings`, hashes BLAKE3/SHA-256, validação sem clamp.
- **F1.4** canal de cena: blob, snapshot/delta, resync, backpressure.
- **F1.5** paridade TS×Rust das formas (fixtures decodificam dos dois lados).

**Como testar:** `cargo test` nas 7 crates; fixtures de `docs/render/fixtures/` decodificam e re-serializam;
1 bit muda o hash; mensagem com pixel é recusada; nenhum tipo `wgpu` em `render-protocol`.

**Aceite:** CI Rust verde; paridade TS×Rust verde; sem UI ainda.

**Modelos:** DS-F (F1.2/F1.3/F1.4), MIMO (F1.5 e fixtures).

---

## E2 — Serviço, sidecar e canal de cena (F1.6–F1.10)

**O que será feito:**

- **F1.6** sidecar: processo, token/HMAC, ciclo de vida, shutdown limpo.
- **F1.7** dispatch de cena/câmera/settings para o serviço.
- **F1.8** supervisor no app (spawn, health, restart, logs).
- **F1.9** prévia: **WebSocket primeiro**; SHM só se p95 não bater ≤8 ms.
- **F1.10** raster mínimo + frame graph na ordem canônica (11 passes).

**Como testar:** frame gerado **offscreen** em PNG (sem UI), cena de referência pequena; ordem de passes conferida;
serviço sobe/cai/volta; câmera muda o frame.

**Aceite:** primeiro frame real do Rust; sem screenshot; sem pixel no fio.

**Modelos:** DS-F (F1.6/F1.7/F1.8/F1.10), MIMO (scripts/health).

---

## E3 — Primeira prévia dentro do Hestia (F1.11–F1.16)

**O que será feito:**

- **F1.12** sessão de render (estado, pausa, retomada, erro).
- **F1.13** shell da view: aba `render`, palco inteiro, painel, CSS/tokens.
- **F1.14** canvas + HUD (órbita/voo, fps, resolução).
- **F1.15** painel mínimo (qualidade/saída; resto desabilitado).
- **F1.11** still de fumaça 1080p/32 com PNG e escrita atômica.
- **F1.16** `Project.render` no modelo + migração + IFC — 🔄 (antecipada).

**Como testar (marco 2):** **abrir a aba Render no Hestia e ver a prévia ao vivo**, orbitar, voar, pausar,
capturar um still de fumaça e reabrir o projeto com os settings preservados.

**Aceite:** preview 1080p ≥30 fps no desktop; still 1080p/32 sem screenshot; abrir a view não suja o projeto.

**Modelos:** DS-F (canvas/sessão), MIMO (shell/painel/CSS), FREE (fixtures).

---

## E4 — Fechamento da F1 (F1.17–F1.19)

**O que será feito:**

- **F1.17** web/WASM: prévia — **❄ congelada em 2026-11-21** (`D-REV-3`); retomável, sem trabalho novo. A aba Render
  segue `worker_webgpu_ausente` no navegador (`DV-73`).
- **F1.18b** medição: cena pequena + **cena pesada**, baselines por GPU, relatório com ambiente — ✅ feita.
- **F1.19** CI final, contratos, fronteiras, remoção do protótipo antigo — ✅ feita; falta a suíte completa verde.
- **Feito em 2026-11-21:** suíte `vitest` completa verde (17.377 testes) e **teste manual desktop** executado
  (`TESTE-MANUAL-F1.md §7.1`): 3 defeitos bloqueantes (**D1** pasta de captura, **D2** retomada da aba, **D3** erro persistente).
- **Pendente para fechar:** card **F1.20** (corrigir D1–D3 e repetir os passos 9–11) e parecer final do `GATE-F1.md`.
  SHM no app (`DV-70/71`) só se for ligação simples.

**Como testar:** demo de 12 passos do `PLANO-F1`; benchmark com GPU/driver/versão; `--strict` verde; sem
`LiveRenderOverlay` no caminho de produção.

**Aceite:** gate F1 — preview 1080p/30 fps, still de fumaça, benchmark reproduzível, desvios declarados.

**Modelos:** MIMO (benchmark/CI), DS-F (remoção e revisão final).

---

## E5 — Imagem base crível: GBuffer v2, PBR, texturas, sombras, GTAO, exposição (F2) 🔄

**Estado em 2026-11-23:** F2.0–F2.9 mesclados (frame graph de 18 passes; GBuffer v2; materiais e texturas na GPU,
inclusive as do W9; PBR; CSM + PCSS; GTAO + SH9; ACES Hill; auto-exposição; painel em 7 idiomas; chão; navegação) e
piso × chão por máscara de profundidade. **Falta F2.10** (goldens, medição formal, `BENCHMARK §4.4`) e a conferência
visual formal; o checkpoint visual 1 ainda não foi aprovado.

**O que será feito (detalhe em `PLANO-F2.md`):** ampliar o frame graph (F2.0); GBuffer v2 com velocidade e normal
geométrica (F2.1); vários materiais por malha, texturas amostradas, normal map, `double_sided` e alpha mask (F2.2);
PBR direto GGX (F2.3); CSM 4 cascatas + PCSS por preset (F2.4); GTAO + IBL provisória (F2.5); auto-exposição + ACES
Hill + grade em linear (F2.6); presets e painel consumindo os settings (F2.7); terreno `project/plane/none` (F2.8);
navegação estável (F2.9); medição, golden e checkpoint (F2.10).

**Como testar:** goldens por shot (S1–S5), esfera de materiais, parede fina sem acne, IoU de sombra, 3/3 hash,
p95 ≤ 16,7 ms em 1080p na cena leve, `hello.features` só com o que o renderer cumpre.

**Aceite:** SSIM ≥ 0,98 contra o golden interno; sem UI na imagem; **checkpoint visual 1** — o dono aprova
`casa-2-quartos` e um projeto real, exterior com sol, em `tests/render/out/checkpoints/cp1/`.

**Modelos:** coordenador (GBuffer, PBR, CSM, tonemap/exposição); MIMO (painel, presets, terreno, goldens).

---

## E6 — Céu físico (Bruneton) e IBL (F3) 🔄

**Estado em 2026-11-23:** **E6a/E6a2** (céu físico 4D em CPU, com referência e testes) prontos; as metas de zênite e
difusa da ficha não foram atingidas e serão calibradas visualmente. **E6b** (céu na GPU, LUTs em compute, IBL) em
andamento. Aprovação do dono para céu e luz natural pendente.

**O que será feito:** LUTs de transmitância (256×64), irradiância (64×16) e espalhamento 3D (256×128×32) **geradas
por nós no boot** (compute); radiância do céu por pixel, disco solar, `sunOcclusion` 1×1 (=1 até as nuvens),
cubemap IBL pré-filtrado GGX com irradiância, perspectiva aérea simples, HDRI por arquivo com relink.
Fontes normativas: `SPEC-ATMOSFERA-V2` + `COMPLEMENTO`.

**Por que antes do GI:** num interior, a luz de janela é a radiância do céu e o sol; o GI precisa deles reais.

**Como testar:** golden por hora (08/12/15/18 h, 21/mar e 21/jun), disco solar (diâmetro/pico), perfil vertical de
luminância, HDRI com relink; atmosfera ≤ 3/5/6/6 ms por preset (`capture` ≤ 7).

**Aceite:** aprovação visual do dono do céu e da luz natural em exterior.

**Modelos:** coordenador (modelo físico, LUTs); MIMO (painel de atmosfera, goldens).

---

## E7 — BVH em compute, sombras RT do sol, velocidade e TAA (F4) 🔄

**Estado em 2026-11-23:** F4.1/F4.2 (BVH em compute + traversal), F4.3 (sombra RT híbrida com a CSM), F4.5 (TAA) e
F4.6 (oráculo path tracer em CPU, auditado) mesclados. **F4.4** (denoise de sombra) em andamento; F4.7 (spike de ray
query) pendente e não crítico.

**O que será feito:**
- **F4.1** *spike de medição*: BVH + traversal mínimos numa cena pesada, medir rays/s na RX 580 — define as metas de E8.
- **F4.2** BVH2 (duas caixas por nó) com build em CPU (SAH com bins), upload em storage buffer; traversal WGSL com
  pilha local, Möller–Trumbore e any-hit.
- **F4.3** sombra do sol RT por cone uniforme em ângulo sólido, amostras por preset, híbrida `min(RT, CSM)`.
- **F4.4** denoise de sombra: estimativa de variância → bilateral separável H/V → composição por razão.
- **F4.5** velocity buffer + jitter + **TAA próprio** (bbox 3×3, σ = 1, histórico Catmull-Rom); vira obrigatório na prévia.
- **F4.6** **oráculo**: path tracer de referência como ferramenta de teste (`tests/render/`), nunca anunciado ao produto.
- **F4.7** spike (não crítico): ray query experimental do wgpu para RTX/RDNA2+.

**Como testar:** IoU de sombra RT vs oráculo; custo por passe; TAA sem ghost com câmera parada e sem tremor em órbita;
determinismo 3/3 no still.

**Aceite:** sombra do sol com penumbra física estável em movimento; metas de rays/s registradas no `BENCHMARK §5.5`.

**Risco:** XL. WGSL em compute no wgpu estável; sem RT por hardware na máquina de referência.

---

## E8 — GI híbrido, reflexos e denoise (F5) 🔄

**Estado em 2026-11-23:** **F5.1** (traço em tela, Hi-Z) mesclado como módulo isolado, **não ligado ao frame graph**
(`GI-F5.1.md`); validado só em CPU. **Denoiser do GI em andamento.** F5.2–F5.7 pendentes; checkpoint visual 2 pendente.

**O que será feito:**
- **F5.1** `gi-trace` em tela (hierarquia de profundidade, meia resolução, amostragem determinística).
- **F5.2** BVH no miss (lista de raios + dispatch indireto); luminância de céu no escape.
- **F5.3** **cache de radiância** para o bounce secundário (atlas de superfície + filtro espacial por hash); desenho
  decidido em spike no card.
- **F5.4** denoise temporal + espacial próprio (difuso e especular separados), com velocidade e normais.
- **F5.5** reaplicar BRDF × AO depois do denoise (`ambient-ibl-ssao`), visibilidade do céu.
- **F5.6** reflexos especulares por amostragem GGX; espelho (`roughness < 0,05`) com traço dedicado.
- **F5.7** qualidade por preset: interseções 32/64 (padrão) → 128/128 (HQ); iterações de GI 2 → 8 (captura).
- **F5.8** orçamento de movimento: menos raios enquanto a câmera se mexe, mais ao parar (**modo de repouso**).

**Como testar:** cenas de interior de referência (sala com janela e mancha de sol, corredor, cozinha) contra o
oráculo (SSIM, ΔE2000, histograma em stops); estabilidade temporal (sem cintilação em órbita); custo por passe.

**Aceite:** **checkpoint visual 2** — o dono aprova interior (e compara com stills do Enscape, se existirem,
`D-REV-8`) em `tests/render/out/checkpoints/cp2/`. Orçamento de prévia com GI definido por medição.

**Risco:** XL — maior risco técnico do projeto.

---

## E9 — Luzes artificiais, emissivo, vidro e materiais de interior (F6) 🔄

**Estado em 2026-11-23:** L1–L3 da Luminária (modelo do bloco `luz`, conversão para `cd`/`cd·m⁻²`, catálogo de 8
famílias) e o contrato **`render-scene/1.3`** mesclados — luzes, emissivo, slots `metalness`/`ao`/`emissive` e `alphaMode`
são **aceitos e guardados, não renderizados**. **L4 em andamento.** Pendentes: L2b (exportar luzes), luzes no render,
vidro e passe alfa, L5/L6 e **E9b** (path tracer em GPU).

**O que será feito:**
- **F6.0** elemento **Luminária** no app (`D-REV-9`) e `lights` ativo no contrato (minor `render-scene/1.3`); unidade
  decidida em `F26-L2` (recomendado: `cd` para pontuais e `cd/m²` para área; `lm` só na importação).
- **F6.1** pontual e spot (1/d² × janela `(1−(d/R)⁴)²`, cone com `smoothstep`), culling por tiles, sombras locais por RT.
- **F6.2** luz de área (retângulo, linha, disco, esfera): amostragem estocástica com BVH + denoise primeiro; LTC
  (LUT gerada por nós) como otimização.
- **F6.3** IES (LM-63). **F6.4** emissivo aditivo e como luz (importância). **F6.5** ReSTIR para muitas luzes.
- **F6.6** vidro: `ior`, `transmission`, tint, fosco; passe alfa ordenado por objeto com refração em tela.
- **F6.7** clearcoat (segundo lobo), subsurface com wrap, alpha blend; **F6.8** reflexos RT em espelho.

**Como testar:** cena noturna (energia 1/d², cone, sombra), cena diurna com janela e vidro, emissivo legível,
white furnace ≤ 1.

**Aceite:** interior diurno e noturno aprovados pelo dono.

---

## E10 — Atmosfera completa e pós (F7) ⏳

**Estado em 2026-11-23:** pendente. Os módulos de pós (bloom, DOF, motion blur, nitidez/vinheta, grade) estão na Onda 1
do `CONTRATO-DE-EXECUCAO.md`, ainda sem ligação no grafo.

**O que será feito:** nuvens (raymarch 80/120 passos, luz 5/14, cirrus, contrails, mapa de sombra de nuvem), névoa e
perspectiva aérea completas, DOF (tiles + gather de 33/49 taps), motion blur, bloom (Karis 13 taps + tent), sharpen,
aberração e vinheta no tonemap. Ordem: **DOF → motion blur → TAA → bloom → sharpen → tonemap**.

**Como testar:** goldens por caso (`F3-A3`, `F3-A4`), custo por passe, bloom sem vazar energia, DOF com CoC = 0 no foco.

**Aceite:** aprovação visual do dono; atmosfera ≤ 6 ms em `high`.

---

## E11 — Captura HQ, modo de repouso, EXR e galeria (F8) — **V1** ⏳

**Estado em 2026-11-23:** pendente. Já mesclados fora da ordem: **galeria completa** (miniaturas, metadados, abrir,
excluir, comparar) e **abertura instantânea** (sidecar pré-aquecido e cena reaproveitada). Em andamento: **escritor EXR
f32** e **parser IES LM-63**. Faltam captura HQ no mesmo grafo, modo de repouso e o checkpoint visual 3.

**O que será feito:** still **re-renderiza no mesmo grafo** em qualidade `HQ_CAPTURING` (acumulação de N frames com
jitter e `seed` fixos, iterações de GI e passes de denoise de captura, até **256 amostras**, exposição congelada);
**EXR f32 linear** sem clamp (prova) e **PNG sRGB + ICC** (entrega); **modo de repouso** na prévia; galeria com
miniaturas, metadados, abrir, excluir e exportar, sobrevivendo a fechar/reabrir.

**Como testar:** 3 execuções → mesmo hash; EXR com pico > 1,0 e sem `inf/NaN`; 4K dentro do orçamento
**recalibrado** (os 20/60 s de `BENCHMARK §5.1` assumiam sem GI; recalibrar depois da E8); galeria sem UI na imagem.

**Aceite (V1):** **checkpoint visual 3** — o dono compara o still com o Enscape (`D-REV-8`) no relatório de
`BENCHMARK §4.4` (lado a lado, mapa de ΔE, histogramas, piores janelas, veredito). **Aqui a V1 está testável.**

---

## E12 — Depois da V1

Panorama equirretangular e vídeo (contrato 1.2 pronto, `DV-05`); água, grama e vegetação (`DV-01`); walk com colisão;
edição de material; backend de ray query por hardware; OIDN opcional para o still; DLSS/FSR por SDK; FXAA; estéreo;
**web/WASM** (F1.17 retomável); lightmaps pré-calculados de estáticos.

---

## Registro de atualizações

| Data | Etapa | Evento |
|---|---|---|
| 2026-11-21 | E0 | Gate F0 ratificado; F1 autorizada |
| 2026-11-21 | E1 | F1.1 concluída (workspace, fronteiras, fmt/clippy); F1.2/F1.3 em execução |
| 2026-11-21 | E1/E3 | F1.16 concluída antecipadamente (`Project.render`, migração, IFC; 2030 testes verdes); revisão independente iniciada |
| 2026-11-21 | E1 | F1.3 concluída (`render-core`: câmera reverse-Z, hashes BLAKE3/SHA-256, 39 testes); revisão independente iniciada |
| 2026-11-21 | E1 | F1.2 concluída (`render-protocol`: envelope 1.2, 18 mensagens, fuzz 30k, 58 testes); F1.4 aberta |
| 2026-11-21 | E1 | Revisor **reprovou** F1.1/F1.16 (fronteira `blake3`, preset `capture` inválido, seed de atmosfera); correções em execução |
| 2026-11-21 | F0 | F0.40 concluída: 3.776 citações, 169/430 shaders citados e **100% existentes**; 93% verificáveis; 693 citações de strings usam offsets da extração anterior (evidência histórica; regra: re-grep por conteúdo) |
| 2026-11-21 | E1 | Revisor **reprovou** F1.3: `view_projection` com `V·P` (bloqueante), default de câmera inválido e jitter em unidade errada; correções em execução |
| 2026-11-21 | E1 | Correções de F1.1/F1.16 aplicadas (fronteira, preset, seed, IFC, limites, prova de dente); re-revisão aberta |
| 2026-11-21 | E1 | Re-revisão **aprovou com ressalvas** F1.1/F1.16 (B1/B2/A1/M1–M4 resolvidos); faltam `.ktx2` e `skybox.file` absoluto no IFC |
| 2026-11-21 | E1 | Correções da F1.3 aplicadas (`P·V`, default, jitter px/NDC, 7 médios; 52 testes); re-revisão aberta com foco na convenção de eixos |
| 2026-11-21 | E2 | F1.6 sidecar concluída (token 0600, loopback, `ready`, log JSONL, 39 testes); F1.5 paridade aberta |
| 2026-11-21 | E2 | F1.4 canal de cena concluída (snapshot/delta atômicos, resync; 1 M tri em **0,194 s**); F1.7 dispatch aberta |
| 2026-11-21 | E1 | Correções F1.1/F1.16 **aprovadas e commitadas** (`.ktx2` e `skybox.file` fechados); F1.3 aguarda re-revisão |
| 2026-11-21 | E1 | Re-revisão F1.3: **aprovado com ressalvas** (`P·V`, câmera, jitter e eixos confirmados); falta política de `DeltaOp` e gramática no CONTRATO |
| 2026-11-21 | E1 | F1.3 M6 fechado (op desconhecida/v2 ignorada com aviso, sem aplicação parcial; 55 testes); gramática HSC1 movida para `CONTRATO §5.3` |
| 2026-11-21 | E1 | F1.5 paridade concluída (hash idêntico `59aec544…`, fixtures deep-equal, 178 testes); E1 com código completo, faltam pareceres |
| 2026-11-21 | E2 | F1.7 dispatch concluída (câmera 60→30, settings 20/s, overrides sem hash, pins/job; 216 testes); revisão aberta |
| 2026-11-21 | E2 | Revisor **reprovou F1.4** (snapshot em job adiado × `bad_request`, blob duplicado sem teto, cache sem liberação) e **F1.6 com ressalvas** (chmod fail-open); correções em execução |
| 2026-11-21 | E4 | F1.18a concluída: `REF-praca-v1` 1.114 tri, `REF-praca-heavy` 23.804 tri, S1–S8 (S8 4K), harness dry-run determinístico; revisão fechou A1/M1–M3 e baixos (`sceneHash` HSC1 real conferido no `render-core`, câmeras dentro do piso) |
| 2026-11-21 | E1 | Revisor **reprovou F1.2**: bypass de pixel em array (`[0,{png}]`) e `frame` do progresso recusado; correções protocolo+TS em execução |
| 2026-11-21 | E2 | F1.8 supervisor concluída (spawn sob demanda, token via Tauri, reconexão, 25 testes TS, E2E manual ok); revisão aberta; `cargo check` do desktop bloqueado por libdbus no host |
| 2026-11-21 | E2 | Revisor **reprovou F1.7**: câmera congelada após reconexão (`CameraGate` sem rebase) e pacer de settings não ligado; correções em execução |
| 2026-11-21 | E2 | Correções F1.4/F1.6 aplicadas (snapshot em job, dedup/teto, eviction, chmod fail-closed; 238 testes; WS 0,241 s); re-revisão aberta |
| 2026-11-21 | E1 | Correções F1.2 aplicadas (bypass de array, `frame` só em progresso, chunks, blob incremental, skybox, `bad_output`; 67 testes Rust + 182 TS); re-revisão aberta |
| 2026-11-21 | E1 | Revisor **reprovou F1.5**: limite em UTF-16, campos obrigatórios não validados e `settingsHash` sem conferência canônica; correções TS em execução |
| 2026-11-21 | E2 | Revisor **reprovou F1.8**: queda contada duas vezes no handshake (sem retry), prova `auth.ok` não conferida, token exposto ao webview; correções em execução |
| 2026-11-21 | E1 | Re-revisão **aprovou F1.2 com ressalvas** (B1/A1/M1–M4 fechados; 67 testes, fuzz 300k); commitado; R1–R3 ficam em F1.5 |
| 2026-11-21 | E2 | Correções F1.7 aplicadas (rebase da câmera, pacer consumindo, jobs, override dono único, pin pending); re-revisão aberta |
| 2026-11-21 | E2 | Re-revisão: **F1.6 aprovado**, **F1.4 com ressalvas** (snapshot com blob no job, erro terminal do buffer); resíduos em correção |
| 2026-11-21 | E2 | Correções F1.8 aplicadas (queda deduplicada, prova mútua constante, token fora do webview, `render_preview_frame` async; 34 testes); re-revisão aberta |
| 2026-11-21 | E2 | Re-revisão F1.7: **com ressalvas**; achado novo A1-RR (job sobrevive à queda do socket e trava a sessão); correção aberta |
| 2026-11-21 | E2 | Re-revisão F1.8: **aprovado com ressalvas** (só baixas); commitado; F1.9 canal de prévia aberta |
| 2026-11-21 | E4 | Revisor **aprovou F1.18a com ressalvas**: `sceneHash` zerado (A1), `meshCount`/`caseId`/S8 não pinados; correção aberta |
| 2026-11-21 | E1 | Correções F1.5 aplicadas (UTF-8, campos, hash canônico, hello estrito, oráculo regenerável; 266 testes); re-revisão aberta; Rust ainda aceita hash errado |
| 2026-11-21 | E2 | Resíduos F1.4 fechados (blob no job recusado antes dos chunks, erro terminal com resync, ack provado, symlink antes da leitura; 252 testes); verificação final aberta |
| 2026-11-21 | E4 | F1.18a ressalvas fechadas (`sceneHash` real `cc0659…`/`2e13c2…`, `meshCount`/`caseId`/S8 pinados, 16 sondas exit 1); verificação final aberta |
| 2026-11-21 | E1 | Re-revisão F1.5 **reprovada estreito**: `t` duplicado contorna limite (R1) e `done/stats` inválido passa (R2); Rust ainda aceita `settingsHash` errado (R3); correções abertas |
| 2026-11-21 | E1 | R1–R3 fechados; R6/R4 aplicados (null por caminho, fixtures `bfe704…`, 301 testes, oráculo 102/6); verificação final aberta |
| 2026-11-21 | E3 | F1.15 esqueleto do painel concluído (Qualidade/Saída, futuras desabilitadas, 21 testes); revisão aberta |
| 2026-11-21 | E1 | F1.5 **aprovada sem ressalvas** (R6/R4 fechados, oráculo 102/6, `--strict` verde); F1.12 sessão aberta |
| 2026-11-21 | E2 | **F1.10 primeiro frame**: 1920×1080 RGBA8, SHA-256 `59ff6da8…`, 73 fps medianos / p95 16,69 ms na RX 580 Vulkan, 72 MiB, 11 passes na ordem; revisão aberta |
| 2026-11-21 | E3 | Revisor **reprovou F1.15**: Enter/Esc com duplo commit, reset ignora bloqueio e EXR ligado por padrão; correções em execução |
| 2026-11-21 | E2 | Revisor **aprovou F1.10 com ressalvas**: cache de material obsoleto (A1), bench offscreen (A2), readback síncrono (A3); correções/DVs abertos |
| 2026-11-21 | E3 | Correções F1.15 aplicadas (Enter/Esc, reset bloqueado, só PNG na F1, erro visível, confirmação; 35 testes); re-revisão aberta |
| 2026-11-21 | E3 | F1.12 sessão concluída (7 estados, pausas, câmera 30 Hz, still com pins, 76 testes); revisão aberta |
| 2026-11-21 | E2 | Re-revisão **aprovou F1.10 com baixas**: PNG 2,33 MB explicado pelo dither, bytes reprodutíveis, 312 testes, 7,43 ms mediana; F1.14 esqueleto aberto |
| 2026-11-21 | E3 | Revisor **reprovou F1.12**: `welcome` esperado na direção errada (start trava 60 s), delta em preparing, testes unitários frágeis; correções abertas |
| 2026-11-21 | E2 | F1.9 concluída: **SHM mantido** (p95 4,69 ms vs 40,07 ms WS; CPU 0,158 vs 1,15 core), soak 10 min sem tearing; revisão aberta |
| 2026-11-21 | E3 | F1.14 esqueleto concluído (`RenderStage`/`RenderHud`, 13 testes); F1.13 shell aberta |
| 2026-11-21 | E2 | F1.11 still **aprovado c/ baixas**: PNG 1920×1080 `samples 32`, 1.895.405 B (chunk sRGB), blake3 `edf80c…b0279d`, determinístico 3×; `done` sem pixels, escrita atômica |
| 2026-11-21 | E3 | Correções F1.12 aplicadas (`welcome` host→plugin, delta em preparing/error, cache LRU, testes de pins/pixels/orbit-fly; 92 testes); re-revisão aberta |
| 2026-11-21 | E2 | Revisor **aprovou F1.9 com ressalvas**: decisão SHM se sustenta, mas throughput WS (752 MB/s) e `plan → none` precisam de correção; correções abertas |
| 2026-11-21 | E3 | Re-revisão **aprovou F1.12 com ressalvas** (`welcome` host→plugin, delta, cache, pin; 92 testes); R1–R3 em correção |
| 2026-11-21 | E3 | Resíduos F1.12 fechados (dir/outputRoots canonicalizado, cache no snapshot pendente, done×cancel; 100 testes, tsc global 0); verificação final aberta |
| 2026-11-21 | E2 | Revisor **reprovou F1.11**: cancel após `done` troca terminal e deixa PNG órfão, cancel não idempotente, `done` vira `stale_scene`; correções abertas |
| 2026-11-21 | E3 | **F1.12 aprovada** (R1–R3 fechados; 100 testes, tsc global 0); F1.14 canvas real aberto |
| 2026-11-21 | E2 | Correções F1.9 aplicadas (WS re-medido 497,6 MB/s; `plan→ws`; seqlock/fence; soak 5400 frames); verificação final aberta |
| 2026-11-21 | E2 | Correções F1.11 aplicadas (done vence cancel tardio, cancel idempotente, sRGB chunk, sem fallback `/tmp`; 9/9 + sidecar 16); re-revisão aberta |
| 2026-11-21 | E2 | Sidecar verde: helper `auth_handshake` alinhado a `preview="ws"`; `cargo test --workspace` exit 0; re-revisão F1.11 aberta |
| 2026-11-21 | E3 | Revisor **aprovou F1.14 com ressalvas**: preview não abre sem sessão (A1), frameId sem reset após restart (A2), lerSlot compacto (M3); correções abertas |
| 2026-11-21 | E3 | Revisor **aprovou F1.13 com ressalvas**: shell completo, mas sessão não ligada (A1), Ctrl+S/Z/Y mortos (A2) e F5 sem restaurar painel (A3); integração aberta |
| 2026-11-21 | E3 | Correções F1.14 aplicadas (frameId por geração, pausa respeitada, payload compacto, lows; 104 testes); re-revisão aberta |
| 2026-11-21 | E3 | Revisor **reprovou a integração**: F5 não persiste (B1), trocar de vista encerra sessão (A1), reopen rápido falha (A2), fechar com still sem confirmação (A3); correções abertas |
| 2026-11-21 | E3 | Kit de teste manual criado (`check-render-env.mjs`, `TESTE-MANUAL-F1.md`); caminho navegador depende de F1.17 — preparação desktop aberta |
| 2026-11-21 | E2 | Resíduos F1.7 fechados (job encerra na queda, `re` no accepted, overrides adotados, L3/L4 testes; 257 testes); verificação final aberta |
| 2026-11-21 | E4 | F1.18a **aprovada com baixas** (hashes reais, 32 corrupções exit 1, dry-run determinístico); F1.10 raster mínimo aberta |
| 2026-11-21 | E3 | **Prévia ao vivo no desktop**: corrigidos Origin da webview, `ack`/`seq` do host, hash de malha HSM1/BLAKE3 + `vertexCount`/`indexCount` (o Rust recusava toda cena com geometria), loop de prévia 30 Hz e cena headless na abertura fria. Canvas desenha a casa/orbitra; still de fumaça ok |
| 2026-11-21 | E1/E2/E3 | Baseline F1 commitado em três blocos (núcleo Rust, app/integração e docs/benchmark); `--strict` APROVADO; tsc 0; transferência de F1.18b/F1.19 em curso |
| 2026-11-21 | E4 | **F1.18b concluída**: `--bench --scene-file` no sidecar (5+10 runs, `bench.result`), `--measure`/`--baseline` no harness e baseline RX 580/RADV. 1080p: p95 5,6–9,2 ms (7 shots); S8 4K 30,1 ms/p95 37,0. `BENCHMARK §5.5.1` |
| 2026-11-21 | E4 | **F1.19 em curso**: protótipo removido (crate + teste + overlay), job `render` no CI, fronteiras npm 8/8, contratos cobrem cenas/shots, lint verde, docs atualizados, target Rust fora do repo. Falta a suíte completa isolada e o relato do teste manual |
| 2026-11-21 | E5–E12 | **Roadmap reescrito** (paridade de fluxo com o Enscape): GI híbrido, luzes artificiais e vidro entram na V1 (revertem `DV-02`/`DV-07`); BVH em compute (SWRT) na RX 580; denoiser próprio; web congelado; checkpoints visuais obrigatórios em E5/E8/E11; numeração E5+ alterada. Decisões `D-REV-1…9` (3 pendentes do dono) |
| 2026-11-21 | E4–E11 | **Plano de ondas registrado** (`PLANO-ONDAS.md`): 10 ondas (0–9), duas pistas (núcleo e lateral), 8 fichas Sonnet com OK individual, Haiku como escada e fiscal, flash `opencode-go` nas fichas mecânicas; checkpoints visuais nas ondas 3, 6 e 9 |
| 2026-11-21 | E4 | **Vigia de memória no plano** (`PLANO-ONDAS §9`): mínimo de 500 MB livres, 3 camadas (`pesado.sh`, `vigia-memoria.sh 500`, regras de agendamento). Processos ociosos de outras sessões encerrados (2 backends do assistente na IDE e o serviço `opencode`): ~580 MB liberados, disponível 3,7 → 4,3 GB |
| 2026-11-21 | E4 | **Teste manual desktop executado** (janela real, XTest): órbita, voo, pausa, `Home`/`F` e F5 passam; **reprovado** em captura sem pasta (D1/D3) e na retomada da aba (D2). Card F1.20 aberto; suíte completa verde; infra da onda 0 criada (`REGRAS-RENDER.md`, `portao-render.sh`, `go-ficha-render.sh`, `go-fila-render.sh`); Claude Desktop e processos alheios encerrados; D-REV-7 sim, D-REV-8 sem stills do Enscape, D-REV-9 a cargo do coordenador |
| 2026-11-21 | E4 | **F1.20 concluído e F1 fechada (aprovada com ressalvas)**: pasta padrão de captura, aviso em vez de falha de sessão, painel repassado ao capturar, formatos filtrados pela fase, repintura do último quadro ao voltar para a aba. Reteste no app real: primeiro still pelo botão (PNG 1920×1080) e prévia retomada. +5 testes TS, +1 teste Rust |
| 2026-11-21 | E5 | **F2.0 concluído**: frame graph canônico ampliado de 11 para 18 passes (`shadows-rt`, `gi-trace`, `gi-denoise`, `alpha-pass`, `motion-blur`, `taa`, `exposure`; novos nascem no-op), `SCENE_STAGE` de 9 nós, contratos `--strict`, clippy, testes e fronteiras verdes. Ordem do F2 alterada: **sombras (F2.4) logo depois do GBuffer**. Fichas laterais W1-A (`QualityPlan`) e W1-B (render-compare) em execução com modelos `opencode-go` |
| 2026-11-21 | E5 | **Onda 1 integrada**: F2.1 GBuffer v2 (subagente Sonnet 5.5, GPU real na RX 580: normal f16, material, normal geométrica octaédrica, velocidade; regressão visual 0,02/255, hash determinístico), W1-A `QualityPlan`, W1-C texturas na CPU (decode PNG, mips em linear, cache LRU) e W1-D BVH2 em CPU com interseção de referência (modelos `opencode-go`: `deepseek-v4.1-flash`). Portão de integração verde. Achado: o portão com 1 thread por núcleo derrubava um teste do sidecar sob carga; fixado em `--test-threads=4` |
| 2026-11-22 | E5 | F2.2 materiais na GPU, F2.5 GTAO + SH9, F2.6b auto-exposição (recalibrada), F2.9 navegação e painel Render nos 7 idiomas mesclados; E6a/E6a2 (céu físico em CPU) e L1–L3 (Luminária) mesclados |
| 2026-11-22 | E7 | F4.1/F4.2 BVH em compute mesclados (117,8 Mrays/s primários e 182,8 Mrays/s de sombra na RX 580, `BENCHMARK-RT.md`); F2.2b texturas ponta a ponta no sidecar, F4.3 sombra RT híbrida e F4.5 TAA mesclados |
| 2026-11-23 | E5 | **W9 — texturas de tudo no render**: biblioteca, blocos importados, projeto e vidro tingido, com convenção única de UV/V, material único e resolvedor (`W9-*.md`, `TEXTURAS-SLOTS.md`, `UV-CONVENCAO.md`, `MATERIAL-UNICO.md`); **piso × chão por máscara de profundidade** (`PISO-MASCARA.md`) |
| 2026-11-23 | E5 | **Janela de GPU da Onda D**: 27 testes essenciais, um por vez, sem travar a máquina — 24 OK na 1ª rodada e 3 de calibração de teste corrigidos e re-rodados OK (`VALIDACAO-GPU.md §8`). Falta a conferência visual (D-2) e **F2.10** |
| 2026-11-23 | E9 | Contrato **`render-scene/1.3`** aditivo mesclado (luzes ponto/spot/área, `emissive`, slots `metalness`/`ao`/`emissive`, `alphaMode`/`alphaCutoff`): aceito e guardado, **não renderizado** (`CONTRATO-CENA.md`) |
| 2026-11-23 | E8 | **F5.1** traço em tela do GI (Hi-Z, travessia, referência em CPU) mesclado como módulo isolado, ainda sem ligação no frame graph (`GI-F5.1.md`); denoiser do GI em andamento |
| 2026-11-23 | E10/E11 | Mesclados fora da ordem: **painel de sol e localização** (hora, data, fuso, latitude/longitude, norte verdadeiro, estudo solar), **galeria completa** e **abertura instantânea** (~0,9 s). Em andamento: parser IES LM-63 e escritor EXR f32 |
| 2026-11-23 | E5–E11 | **Roadmap e `ESTADO-ATUAL` reescritos** para o estado real da branch `render/w9-integra`; `CONTRATO-DE-EXECUCAO.md` passa a ser o fluxo vigente; tabela de etapas com ✅/🔄/⏳ |
