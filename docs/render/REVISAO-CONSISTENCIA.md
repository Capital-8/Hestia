# Revisão de consistência — gate F0 (F0.19)

**Data do snapshot:** 2026-11-20, ~23:56 (−03)  
**Branch:** `feat/render-enscape-like`  
**Escopo:** todos os documentos de `docs/render/` e `docs/render/enscape-like/` (16 documentos técnicos + plano, fluxo, UI, protocolo, contrato, benchmark e validação).  
**Método:** leitura integral, verificação de links Markdown e de caminhos citados, confronto campo a campo entre specs e verificação dos artefatos do repositório. Nenhum documento revisado foi alterado; este é o único arquivo criado por esta task.  
**Natureza:** revisão de consistência para decisão do gate F0. Não substitui as specs; aponta o que precisa ser decidido antes da F1.

> **Aviso de snapshot.** Os documentos estavam sendo editados durante esta revisão: `PLANO-EXECUCAO.md` mudou às 23:54 (decisão 11) e `SPEC-QUALIDADE-PRESETS.md` (F0.16) apareceu às 23:55. As referências de linha abaixo correspondem ao snapshot acima. Se um documento mudar depois, o número de linha pode deslocar; a seção e o excerto continuam válidos.

---

## Resumo executivo

1. **O conteúdo técnico está substancialmente pronto, mas o gate F0 ainda não é fechável.** Existem 16 documentos com análise profunda, confiança declarada e lacunas explícitas; o que falta é **consolidação normativa, fechamento de decisões e um contrato único de dados**.
2. **O maior risco não é falta de spec, é excesso de versões concorrentes.** `SPEC-ATMOSFERA` × `SPEC-ATMOSFERA-V2` × `COMPLEMENTO`, `INVENTARIO` × `SHADER-CODEC`, `BENCHMARK` × `VALIDACAO` e quatro variações do request de still descrevem o mesmo objeto de formas incompatíveis. Nenhum documento declara qual vence.
3. **O contrato de dados (settings, output, limits) não está congelado.** O protocolo usa `…` para `atmosphere` e `settings`; a UI usa camelCase; a V2 usa snake_case; o `Project.render` tem uma terceira forma. Isso bloqueia a paridade TS/Rust exigida pela própria arquitetura.
4. **O request de still do `BENCHMARK` não é válido pelo protocolo 1.2.** Ele não envia `sceneRevision`, `camera` e `settings` pinados e usa `scenePath`/`atmosphere`/`quality`/`output.path`, que o protocolo não define. Um harness escrito a partir dele seria recusado.
5. **O gate de imagem F2/F3 é impossível no ambiente atual.** `BENCHMARK` exige SSIM/ΔE contra o Enscape em F2/F3 como **[O]**, mas `VALIDACAO` e o `PLANO` adiam a paridade para o gate Windows após F4. É preciso separar “gate local” de “gate de paridade”.
6. **Escopo de terreno/vegetação/água está em três estados ao mesmo tempo.** `VALIDACAO` diz v2; `SPEC-TERRENO` diz água mínima e alpha-test de grama na v1; o `CONTRATO-CENA` não tem campos de água/grama e marca `mask` como v2. Não há fase nem gate que valide esse “v1” — a cena de benchmark exclui vegetação/água em F1–F4.
7. **A taxonomia de qualidade continua ambígua.** Convivem `capture`, `ultra`, `high`, `medium`, `draft` e `low`; a tabela canônica da F0.16 usa `capture`, a UI oferece “Rascunho/Alta/Ultra”, o protocolo usa cinco valores e o benchmark usa `ultra` como preset de still. Além disso, a própria F0.16 conflita com a F0.13 (3×4 cascatas, 1–4×8 taps de PCSS, GI ligada/desligada, FXAA v1/v2).
8. **A governança anunciada na decisão 11 do plano ainda não existe.** `TRACEABILITY.md`, `DESVIOS.md`, `CHECKLIST-IMPLEMENTACAO.md` e o check de CI de contratos são exigidos “no gate F0, antes da F1” e não foram criados.
9. **O que pode começar em paralelo é limitado, mas real:** esqueleto do workspace Rust, fronteiras de crate, envelope/auth/ciclo de vida do sidecar, shell da view e harness de benchmark. O que depende de schema (settings, output, presets) deve esperar 1–2 dias de consolidação.
10. **Veredito:** **F0 não aprovado ainda**. Recomendo uma “F0.20 — consolidação normativa” curta (1–2 dias) com os 10 itens da §7 antes de liberar F1; sem isso, F1 vai codificar pelo menos três schemas que serão refeitos.

---

## 1. Contradições

Legenda de severidade: **B** = bloqueante para F1/gate; **A** = alto (retrabalho em F1–F2); **M** = médio (F2–F4); **b** = baixo (polish).

### C01 — Qual spec de atmosfera é normativa? (B)

| Onde | O que diz |
|---|---|
| `PROTOCOLO §3.5` (l. 349, 368) | `atmosphere` é o `AtmosphereSettings` da **SPEC-ATMOSFERA** (§3/§4.2) |
| `UI §7.4` (l. 6 e 423–460) | campos e faixas vêm da **SPEC-ATMOSFERA** §3 |
| `FLUXO §5.2` (l. 426) e §11 (l. 834) | `AtmosphereSettings` e faixas vêm da **SPEC-ATMOSFERA** §3.1–3.2 |
| `ARQUITETURA §5.4` (l. 455) | tipos de settings vêm de `SPEC-ATMOSFERA`/`FLUXO` |
| `SPEC-ATMOSFERA-V2 §1.9` (l. 114–125) | corrige a v1 em LUTs, formato, LUT de view, estrelas, tonemap, névoa, `NUM_PLANES`, IBL |
| `SPEC-ATMOSFERA-V2-COMPLEMENTO §6` (l. 443–461) | corrige a V2 em mais 15 pontos (névoa, sky cache, glare, IBL, horizonte) |

**Problema:** todos os documentos de produto apontam para a v1, que a V2 e o Complemento corrigem. A v1 diz “LUTs provavelmente half”, “estrelas procedurais”, “tonemap desconhecido”, “`Fog.glsl` é a cor da névoa”; a V2 prova o contrário. Não há nota de “substituído por” nem versão normativa.  
**Impacto:** o painel da UI, o schema do protocolo e a implementação WGSL seriam escritos sobre a spec errada.  
**Correção:** declarar `SPEC-ATMOSFERA-V2` + `COMPLEMENTO` como normativas para modelo/física; manter a v1 apenas como histórico; atualizar as referências de `PROTOCOLO`, `UI`, `FLUXO`, `CONTRATO`, `ARQUITETURA` e `BENCHMARK`.

### C02 — Codec dos shaders: resolvido ou bloqueante? (A)

| Onde | O que diz |
|---|---|
| `INVENTARIO §2.1` nota F0.3 (l. 162) | conteúdo “codificado (stream 0x00–0x73…)”; “não tratar como texto legível até reverter o codec” |
| `INVENTARIO §6 L6` (l. 559) | `SkyAtmosphere.glsl` “é texto — legível sem Ghidra” |
| `SPEC-ATMOSFERA` resumo 8 (l. 20) e §6 #4 (l. 594) | shaders “codificados”; lacuna **bloqueante** |
| `SHADER-CODEC` resumo (l. 13–36) | “O codec foi resolvido”: `CR` + `byte+0x0A`; lacuna bloqueante **fechada** |

**Problema:** o próprio `INVENTARIO` se contradiz (§2.1 × §6-L6), e a `SPEC-ATMOSFERA` continua marcando como bloqueante algo resolvido pela F0.9.  
**Impacto:** retrabalho de leitura e risco de bloquear F0 por engano.  
**Correção:** riscar/atualizar a nota F0.3 e a lacuna 4 da `SPEC-ATMOSFERA`, com link para `SHADER-CODEC §4`.

### C03 — Quatro formas de pedir um still (B)

| Documento | Forma do request |
|---|---|
| `SPEC-CENA-E-CAPTURA §5.2` (l. 574) | `output{path, format, layers}` |
| `PROTOCOLO §3.6` (l. 397–407) | `output{dir, basename, width, height, formats[], samples, alpha, layers, layerFormat, objectIdMap}` |
| `BENCHMARK §3.1` (l. 204) | `output{width, height, formats:["png","exr"], path}` + `caseId`, `scenePath`, `atmosphere`, `quality` no topo |
| `FLUXO §6.1` (l. 538) | `render.still.request { jobId, camera, settings, outputs }` |

**Problema:** o `PROTOCOLO §9.4` registra a divergência e adota `output` singular, mas o cabeçalho do mesmo documento diz “onde houver conflito, a F0.2 vence” — e a F0.2 usa `output.path/format`. A autoridade é circular.  
**Impacto:** o request é o contrato central da F1/F4; quatro formas = quatro implementações.  
**Correção:** uma única tabela normativa (recomendo a do `PROTOCOLO §3.6`, com `output.dir/basename/formats[]`), atualizar F0.2, FLUXO e BENCHMARK e remover a cláusula “F0.2 vence” ou reescrevê-la como “F0.2 define o comportamento; 1.2 define o fio”.

### C04 — O exemplo de benchmark não passa no protocolo (B)

| Onde | O que diz |
|---|---|
| `BENCHMARK §3.1` (l. 204) | request com `{ caseId, scenePath, camera, atmosphere, quality, output, deterministic }` |
| `PROTOCOLO §3.6` (l. 418) | `sceneRevision` é obrigatório; `settings`/`settingsRev` e `camera` são pinos |
| `PROTOCOLO §3.6` (l. 437) | validação antes de aceitar; pins inválidos = `render.job.error` |

**Problema:** o harness de benchmark documentado não envia `sceneRevision`, não envia `settings` no formato 1.2 e usa campos que o protocolo não tem. Ele seria recusado como `stale_scene`/`bad_request`.  
**Impacto:** F1-P3 e F4-S1 não podem ser implementados “como escrito”.  
**Correção:** reescrever o exemplo do `BENCHMARK §3.1` com o schema do 1.2 (`jobId`, `sceneRevision`, `cameraRev`, `camera`, `settingsRev`, `settings`, `output`, `deterministic`, `seed`) e manter `case.json` apenas como metadado de referência.

### C05 — `capture` × `ultra` × `medium`: a taxonomia de qualidade não fecha (B)

| Onde | Enumeração |
|---|---|
| `PROTOCOLO §3.5` (l. 370) | `draft \| low \| medium \| high \| capture` |
| `FLUXO §5.2` (l. 435) | `draft \| high \| ultra` para `still.quality` |
| `UI §7.11` (l. 608) | “Rascunho · Alta · Ultra” para `captureQuality` |
| `BENCHMARK §3.1` (l. 197) e §5.1 (l. 298) | `draft/medium/high/ultra`; still 4K “preset `ultra`” |
| `SPEC-QUALIDADE-PRESETS §7` (l. 425–444) | cinco colunas: `draft/medium/high/ultra/capture`; §6 (l. 401) admite “unificação `Capture` × `ultra` pendente” |
| `FLUXO §6.3` (l. 561) | “o benchmark usa `ultra`; o contrato do F0.2 usa `Capture` — o F0.5 unifica” (não unificou) |

**Problema:** a F0.16 criou uma tabela canônica, mas não a propagou. O `PROTOCOLO` tem 5 valores, a UI 3, o `Project.render` 3 e o benchmark 4.  
**Impacto:** sliders, presets, protocolo e benchmark falam línguas diferentes; o still de referência pode usar um preset que o backend não reconhece.  
**Correção:** adotar a tabela da F0.16 como única e definir o mapeamento explícito `ultra` (benchmark) ↔ `capture` (still) — ou eliminar `ultra` do still e usar `capture` em todos os casos; atualizar UI, FLUXO e PROTOCOLO.

### C06 — A tabela canônica da F0.16 contradiz a F0.13/F0.14 (B)

| Tema | F0.16 (`SPEC-QUALIDADE-PRESETS §7`) | F0.13/F0.14 |
|---|---|---|
| Cascatas de sombra | **3** (l. 433, citando `BENCHMARK:344`) | **4** (`SPEC-GI §1.1`, l. 81; §6.1, l. 616) |
| PCSS | **1 tap @512² / 1 @1024² / 2 @1024² / 4 @2048²** (l. 432) | **8 taps de bloqueador + 8 espirais** (`SPEC-GI §6.1`, l. 617) |
| GI na v1 | `high` = “indireta amortecida”, `ultra` = “indireta + especular” (l. 436) | “GI/ReSTIR/path tracing **não** na v1” (`SPEC-GI §6.1`, l. 621) |
| FXAA | `draft` = FXAA (l. 439) | “FXAA ❌ v1” (`SPEC-POST §7.3`, l. 450); FXAA mapeado para v2 (`§8`, l. 470) |

**Problema:** a F0.16 é a mais nova e se apresenta como tabela final, mas foi escrita sem reconciliar com as specs de GI e pós.  
**Impacto:** os presets de F2/F4 não têm um comportamento definido; a implementação escolherá um dos lados.  
**Correção:** uma reunião de 1 h entre F0.13/F0.14/F0.16 para fixar: 4 cascatas (recomendo 4, como o Enscape), taps de PCSS por preset, GI desligada na v1 (IBL+SSAO) e FXAA apenas como fallback v2; atualizar a tabela §7.

### C07 — O gate F2/F3 é impossível sem o Enscape (B)

| Onde | O que diz |
|---|---|
| `BENCHMARK §4.3` (l. 261–274) | F2 e F3 exigem SSIM ≥0,90/0,85 **vs Enscape**, ΔE, IoU etc. como **[O]** |
| `BENCHMARK §8 R1` (l. 477) | Enscape não roda no Linux; mitigação (b) usa golden interno **enquanto não houver** referência |
| `VALIDACAO §1` (l. 5–18) | durante a implementação **não** se valida paridade; só gosto/artefato |
| `VALIDACAO §2.3` (l. 41–47) | paridade é do **gate final Windows**, após F4 |
| `PLANO` decisão 10 (l. 18) | paridade fica para o gate final após F4 |

**Problema:** o `BENCHMARK` transforma paridade em gate obrigatório já em F2/F3, o que contraria a decisão do dono e é fisicamente impossível no Linux.  
**Impacto:** F2/F3 nunca “passam”; o time ou ignora o gate (perdendo disciplina) ou trava.  
**Correção:** separar duas colunas: **gate local** (golden interno + revisão visual + orçamento) e **gate de paridade** (Windows, após F4). Trocar **[O]** por **[P]** (paridade, adiada) nas colunas F2/F3.

### C08 — `r_captureOriginalRes` com valores opostos (A)

| Onde | Valor |
|---|---|
| `BENCHMARK §2.1` item 8 (l. 124) | `r_captureOriginalRes 0` |
| `SPEC-ATMOSFERA §5.3` (l. 557) | `r_captureOriginalRes 1` |
| `SPEC-CENA-E-CAPTURA §2.3` (l. 273) | “se true, usa a resolução da tela” |

**Problema:** um protocolo de captura manda usar a resolução de captura; o outro manda usar a tela. O segundo invalida a comparação 1920×1080 e o determinismo.  
**Impacto:** capturas de referência com resolução errada.  
**Correção:** fixar `r_captureOriginalRes 0` em todos os protocolos; corrigir `SPEC-ATMOSFERA §5.3`.

### C09 — Quem faz sRGB→linear? (A)

| Onde | O que diz |
|---|---|
| `CONTRATO-CENA §2.4` (l. 109–110) | “O backend lineariza na **ingestão**; uniforms e shaders trabalham em linear” |
| `SPEC-MATERIAIS-PBR §8.1` (l. 418) | `g0_albedo` = “albedo **sRGB-encoded** (linearizar no **shader**, como o original)” |

**Problema:** duas arquiteturas de cor incompatíveis. A primeira é mais simples e evita repetir a conversão; a segunda economiza banda no GBuffer, mas exige conversão em todo consumidor e muda a semântica do contrato.  
**Impacto:** correção de cor errada em materiais, IBL e GI; difícil de detectar sem referência.  
**Correção:** decidir uma. Recomendo: **ingestão converte para linear** e o GBuffer guarda linear (ou `Rgba16Float` se a banda permitir); se a banda apertar, documentar explicitamente que o GBuffer é sRGB e que **todo** consumidor lineariza.

### C10 — Still determinístico × exposição automática (A)

| Onde | O que diz |
|---|---|
| `UI §7.9` (l. 581) | “A exposição do still usa o mesmo estado da prévia; não há exposição de captura separada” |
| `CONTRATO-CENA §4.7` (l. 583) | vídeo: “exposição automática desligada ou fixa por job” |
| `PROTOCOLO §4.5` (l. 874–875) | vídeo: exposição automática desligada/fixada; still não explicita |
| `BENCHMARK §3.2` item 4 (l. 215) | exposição manual no comparativo; se auto, convergir N frames e registrar |
| `F0.2 R5` (l. 843) | exposição automática pode gerar flicker; fixar por job |

**Problema:** a UI promete que o still herda a exposição da prévia (que pode estar em auto), mas o determinismo exige EV fixo. Se o auto estiver ligado, duas capturas iguais podem divergir.  
**Impacto:** falha no portão de determinismo (3× mesmo hash) e no comparativo.  
**Correção:** no still, forçar `autoExposure=false` com EV derivado do estado da prévia no momento do clique **ou** congelar a exposição convergida e registrá-la no `done`; a UI deve mostrar “exposição fixada para captura”.

### C11 — Alinhamento do blob binário: regra × exemplo (M)

| Onde | O que diz |
|---|---|
| `CONTRATO-CENA §3.3` (l. 241) | offsets em bytes, **alinhados a 16**, sem sobreposição |
| `CONTRATO-CENA §9.1` (l. 830–831) | `positions` offset 0, `indices` offset **36**, `byteLength` 48 |

**Problema:** 36 não é múltiplo de 16. O exemplo viola a própria regra.  
**Impacto:** fixtures de contrato e validação do backend divergem; um teste pode aceitar o exemplo e outro recusar.  
**Correção:** alinhar o exemplo (posições 0–35, padding até 48, índices em 48) ou relaxar a regra para “4 bytes” e justificar; atualizar o teste de paridade.

### C12 — `events.subscribe` não aparece no `granted` do exemplo (M)

| Onde | O que diz |
|---|---|
| `docs/plugins/02-protocolo.md` (l. 18–20) | `scene.delta` exige `events.subscribe`; `camera.update` também |
| `PROTOCOLO §2.2` (l. 204–205) | `granted` lista `scene.read`, `camera.read`, `camera.write`, `overrides.write`, `render.control`, `render.still`, `render.panorama`, `render.video` — **sem** `events.subscribe` |
| `PROTOCOLO §3.2` (l. 287) | `scene.delta` exige `scene.read + events.subscribe` |

**Problema:** o exemplo de `welcome` não concede a capacidade que o próprio protocolo exige para deltas e câmera.  
**Impacto:** um host que siga o exemplo à risca não recebe deltas; o backend recusa por `permission_denied`.  
**Correção:** incluir `events.subscribe` (e, quando aplicável, `render.preview`) no exemplo e na tabela de concessões.

### C13 — Orçamento de atmosfera: 6 ms ou 7 ms? (M)

| Onde | Valor |
|---|---|
| `BENCHMARK §5.1` (l. 305) e §5.4 (l. 347) | **< 6 ms** |
| `ARQUITETURA §8.1` (l. 636) | **< 6 ms** |
| `SPEC-ATMOSFERA §4.5` (l. 522) | **< 6 ms** |
| `SPEC-ATMOSFERA-V2 §8.6` (l. 633) | **< 7 ms** (total) |

**Problema:** a implementação proposta na V2 (mais cara: nuvens 96 passos full-res, sombra 4 taps) estoura o orçamento que o gate usa.  
**Impacto:** F3 falha por orçamento ou a V2 é cortada às pressas.  
**Correção:** definir o orçamento por preset (draft/medium/high/ultra) e um teto único; se o teto for 6 ms, ajustar os passos da V2 para caber.

### C14 — Ordem de pós: sharpen antes ou depois de bloom/TAA? (M)

| Onde | Ordem |
|---|---|
| `SPEC-POST §1.1` (l. 43–46) | DOF → MotionBlur → TAA → Bloom → **Sharpen** → ToneMapping → FXAA |
| `SPEC-POST §9.2` v1 (l. 509) | DOF → **Bloom.down/up → Sharpen** → ToneMapping → FXAA |
| `SPEC-POST §9.2` v2 (l. 516) | DOF → MotionBlur → TAA → **Sharpen → Bloom** → ToneMapping → FXAA |

**Problema:** três ordens diferentes; a v2 inverte sharpen e bloom em relação ao Enscape e à v1.  
**Impacto:** halos e “wash” de bloom diferentes do esperado; difícil calibrar.  
**Correção:** fixar uma ordem por fase e documentar o porquê; se a intenção é “sharpen no HDR antes do tonemap”, manter bloom antes do sharpen em todas as fases.

### C15 — Panorama/vídeo: shapes diferentes entre FLUXO e PROTOCOLO (M, v2/F5)

| Campo | `FLUXO §8.1/§8.2` (l. 681, 691) | `PROTOCOLO §3.7/§3.8` (l. 474–492, 533–570) |
|---|---|---|
| Panorama | `{jobId, camera, width, stereo, format, outputs}` | `panorama{width, height, stereo, yawOffsetDeg, format, pixelCopyRatio}` + `output{...}` |
| Vídeo | `{jobId, path, fps, bitrate, settings, output}` | `path{fps, durationSeconds, bitrate, format, codec, keyframes}` + `output{...}` |

**Problema:** F5 está longe, mas o contrato 1.2 já é declarado “final”; se o FLUXO for implementado depois, cria dívida.  
**Impacto:** retrabalho em F5.  
**Correção:** marcar o FLUXO como pseudocódigo e apontar o PROTOCOLO como normativo; ou alinhar os shapes agora.

### C16 — Camadas: contrato v1 ou produção v2? (M)

| Onde | O que diz |
|---|---|
| `CONTRATO-CENA §0` (l. 33) | camadas entram em **v2** |
| `FLUXO §6.6` (l. 606) e D9 (l. 814) | camadas **v2** |
| `ARQUITETURA §3.9` (l. 311) | still grava “camadas EXR/PNG; JSON de IDs” sem qualificar fase |
| `ARQUITETURA §4.3` (l. 374) | “contrato 1.2; UI v1 desabilita (F0.2)” |
| `PROTOCOLO §4.4` (l. 851) | “contrato 1.2; UI v1 desabilita, produção v2” |

**Problema:** a formulação “contrato pronto, UI desabilita, produção v2” é ambígua: o backend da v1 implementa ou não?  
**Impacto:** escopo de F4 incerto e teste 20 do PROTOCOLO (“Still com layers/objectIdMap”) pode ser exigido na v1.  
**Correção:** escrever “**contrato aceito, implementação v2**; na v1 o backend recusa `layers` não vazio com `unsupported_feature`” e remover o teste 20 do gate F1/F4.

### C17 — Terreno/vegetação/água: v1 em uma spec, v2 em outra, ausente no contrato (B)

| Onde | O que diz |
|---|---|
| `VALIDACAO §4` (l. 62) | “Terreno/vegetação/água (F0.15/v2, conforme escopo)” |
| `BENCHMARK §1.1` (l. 43) | “Vegetação/água **ausente** em F1–F4” |
| `SPEC-TERRENO §7` (l. 600–609) | terreno **v1 sim**; grama alpha-tested **v1 sim**; água mínima **v1 sim**; caustics/POM/horizonte **v2** |
| `CONTRATO-CENA §3.4` (l. 291) | `alphaMode: mask` é **v2** |
| `CONTRATO-CENA §6.2` (l. 688–704) | features não incluem `water`, `vegetation`, `terrain.layers` |
| `SPEC-TERRENO §8.1` (l. 620–623) | propõe adicionar `grassMask` e `terrainLayers[]` ao snapshot |

**Problema:** a spec mais nova promete um “v1 mínimo” de água e grama que (a) não tem campos no contrato, (b) depende de `mask` que o contrato marca v2, (c) não tem fase nem gate que o valide e (d) está explicitamente fora da cena de benchmark.  
**Impacto:** ou a F1–F4 entrega algo não validado, ou a promessa “v1 sim” vira dívida.  
**Correção:** escolher uma das duas: (i) **remover** água/grama da v1 e marcá-las v2/F6 no SPEC-TERRENO §7; ou (ii) criar a fase/gate, adicionar `water` + `vegetation` + `terrain.layers` ao contrato/features e incluir um caso de benchmark. Não deixar como está.

### C18 — Nome da cena de referência: `.hip` × `.json` (b/M)

| Onde | O que diz |
|---|---|
| `BENCHMARK §3.1` (l. 194) | “projeto `ref-praca.hip`” |
| `BENCHMARK §6` (l. 369) | `tests/render/reference/scenes/REF-praca-v1.json` |
| `FLUXO §1.3` (l. 73) | projeto é `.hestia.json` |

**Problema:** `.hip` (Houdini) não é formato do Hestia e não é o JSON citado na estrutura de pastas.  
**Correção:** usar `ref-praca.hestia.json` ou `REF-praca-v1.json` em todos os lugares.

### C19 — Opções de horizonte na UI × assets reais (b)

| Onde | O que diz |
|---|---|
| `INVENTARIO §2.3` (l. 235) | 8 texturas: `desert, forest, mountains, site, town, urban, white, whiteGround` |
| `UI §7.4` (l. 454) | “Desligada / branca / deserto / floresta / montanhas / obra / cidade” (6 + off) |

**Problema:** faltam `urban` e `whiteGround`; “obra” não é nome de asset.  
**Correção:** alinhar o enum ao conjunto de 8 (ou declarar que o Hestia terá apenas 6 e remover as outras do inventário de produto).

### C20 — Estados “vazio” × `idle` (b)

| Onde | O que diz |
|---|---|
| `FLUXO §3.2` (l. 150) | `idle` também é o estado do projeto vazio |
| `UI §9.1` (l. 702) e §9.9 (l. 820) | lista `vazio` como estado separado de `idle` |

**Problema:** dois nomes para o mesmo estado; a matriz de estados da UI tem 9 linhas, a máquina do FLUXO tem 7.  
**Correção:** `idle` é o estado; “vazio” é a **variante visual** de `idle` (`emptyReason: noGeometry | projectionEmpty`). Remover a linha extra da matriz.

### C21 — “1 amostra” no critério de aceite × enum de amostras (b)

| Onde | O que diz |
|---|---|
| `ARQUITETURA §9` critério 7 (l. 685) | “still de fumaça (1080p, **1 amostra**) grava PNG” |
| `PROTOCOLO §3.6` (l. 428) | `samples`: `0` = auto, ou `32/64/128/256` |

**Problema:** 1 não é um valor válido; o teste não pode ser enviado.  
**Correção:** usar `samples: 32` (ou `0` com preset `draft`) e ajustar o critério.

### C22 — Não existe schema JSON canônico de settings (B)

| Onde | O que diz |
|---|---|
| `PROTOCOLO §3.5` (l. 348–368) | `settings` com `atmosphere: { "…": "SPEC-ATMOSFERA §3/§4.2" }`, `quality`, `shadows`, `ground`, `preview` |
| `FLUXO §5.2` (l. 424–446) | `ProjectRender` com `atmosphere`, `quality{atmosphere,shadows,textures}`, `still{...}`, `materialOverrides` |
| `UI §7.4–7.11` | campos camelCase (`cloudDensity`, `fogHeight`, `exposureEv`, `previewQuality`…) |
| `SPEC-ATMOSFERA-V2 §8.2` (l. 519–530) | campos snake_case (`cloud_base_height`, `sun_intensity`, `fog_density`…) |
| `ARQUITETURA §5.4` (l. 450–456) | TS e Rust devem decodificar as **mesmas fixtures** |

**Problema:** o objeto mais importante do protocolo é um `…`. Não há lista de campos, tipos, unidades, faixas e defaults em JSON; cada documento usa uma convenção.  
**Impacto:** a paridade TS/Rust (exigida na arquitetura) não é implementável; o painel e o backend vão divergir.  
**Correção:** criar `docs/render/SETTINGS-SCHEMA.md` (ou seção normativa única) com JSON Schema, camelCase, unidades, faixas, defaults e mapeamento para `Project.render`; V2 e UI passam a referenciá-lo.

### C23 — `SPEC-QUALIDADE-PRESETS` está órfã (M)

- Nenhum outro documento de `docs/render/` referencia a F0.16 ou o arquivo (verificado por busca).
- O `PLANO` não lista F0.16 na primeira onda nem nas fases; a tabela de tasks para em F0.8.
- A tabela §7 se declara “alvo canônico”, mas não é citada por UI/FLUXO/PROTOCOLO/BENCHMARK.

**Impacto:** a correção mais importante de presets não entra no fluxo de aprovação.  
**Correção:** adicionar F0.9–F0.16 ao plano (ver C24) e referenciar a F0.16 como normativa de presets em UI/FLUXO/PROTOCOLO.

### C24 — Plano desatualizado em relação às tasks executadas (A)

| Onde | O que diz |
|---|---|
| `PLANO` “Primeira onda” (l. 46–52) | só F0.1–F0.3; F0.4–F0.6 “depois”; F0.7 gate; F0.8 “reverter codec” |
| `PLANO` decisão 11 (l. 19) | `TRACEABILITY.md`, `DESVIOS.md`, `CHECKLIST-IMPLEMENTACAO.md` e check de CI entram no gate F0 |
| Realidade | F0.9–F0.16 existem; F0.8 ficou obsoleto (codec resolvido sem Ghidra); os 4 artefatos de governança **não existem** |

**Problema:** o plano não reflete o que foi feito e exige artefatos que não foram criados.  
**Correção:** atualizar a tabela de tasks (F0.1–F0.19), marcar F0.8 como “absorvida pela F0.9”, e criar os artefatos da decisão 11 antes de declarar o gate fechado.

### C25 — Fórmula da métrica M2 (b)

`BENCHMARK §4.1` (l. 240): “RGB→linear→sRGB→XYZ D65→Lab→ΔE2000”. Converter para sRGB e depois para XYZ é redundante/errático; o correto é RGB→linear→XYZ D65→Lab.  
**Correção:** corrigir a definição operacional para não introduzir erro sistemático.

### C26 — Resíduos editoriais (b)

- `UI §10.2` (l. 845): “Fechar: `Tab` até a aba, `Delete`? Não: usar o `×`…” — pergunta deixada no texto.
- `INVENTARIO §2.2` (l. 164): diferença de caixa `CubePreprocess.glsl` × `cubePreprocess.glsl` é conhecida, mas não corrigida.
- `SPEC-ATMOSFERA §2.3` (l. 265) e `INVENTARIO §3.1` (l. 294): descrições de `r_cloudOffsetX/Z` trocadas (“Y axis” para X/Z), já anotado mas não resolvido.

---

## 2. Decisões abertas

### 2.1 Backlog por documento

| Documento | IDs | Quantidade | Situação |
|---|---|---:|---|
| `FLUXO §10.2` | D2–D14 (D1 resolvido) | 13 | todas com “recomendação”, nenhuma fechada |
| `UI §13` | U1–U14 | 14 | todas “abertas para o gate F0.7” |
| `CONTRATO-CENA §10` | C2–C10 (C1 resolvido) | 9 | abertas |
| `ARQUITETURA §10` | A1–A15 | 15 | riscos/decisões sem dono |
| `SPEC-QUALIDADE-PRESETS §8` | G1–G10 | 10 | lacunas de pesquisa |
| `INVENTARIO §6` | L1–L10 | 10 | L9 resolvida; L1/L3/L6 ainda relevantes |
| `SPEC-CENA-E-CAPTURA §7` | 1–11 | 11 | várias já respondidas por F0.9/F0.10 |
| `SPEC-ATMOSFERA §6` | 1–12 | 12 | 1–7 respondidas pela V2/Complemento |
| `SPEC-ATMOSFERA-V2 §10` | 1–12 | 12 | 1–8 respondidas pelo Complemento; 9–12 abertas |
| `SPEC-ATMOSFERA-V2-COMPLEMENTO §7` | 1–9 | 9 | mapeamento CPU e validação visual abertos |
| `SPEC-GI-RT-SOMBRAS §8` | 1–20 (confiança) | 20 | muitas são lacunas de análise, não decisões |
| `SPEC-MATERIAIS-PBR §9` | L1–L9 | 9 | L4 (roughness) é decisão nossa |
| `SPEC-POST-AA-LENTE §10` | L1–L10 | 10 | L1/L3/L6 afetam F4 |
| `SPEC-TERRENO-VEGETACAO-AGUA §9` | L1–L12 | 12 | L6/L11/L12 afetam escopo |

### 2.2 Decisões que precisam fechar **no gate F0** (não podem esperar F1)

| ID | Tema | Por que bloqueia | Recomendação |
|---|---|---|---|
| D2 / U13 | Aba Render em palco inteiro × split | layout e `PaneGrid` | palco inteiro na v1; split v2 |
| D3 / D11 | Still sobrevive a trocar de aba / segundo plano | máquina de estados e ciclo de vida | cancela com confirmação; sem segundo plano |
| D4 | Backend “morno” por 60 s | arquitetura do sidecar e orçamento de boot | parar na v1; medir no F1 |
| D9 / C? | Camadas na v1 | escopo de F4 e contrato | contrato aceito, implementação v2; v1 recusa |
| D10 | Câmera persiste no F5 | `sessionStorage` e retomada | sim, como já recomendado |
| D14 / D5 | HDRI no arquivo compartilhado | persistência e migração | caminho relativo + hash; embutir v2 |
| U1 | Ferramentas de edição no Render | DOM, atalhos, foco | desabilitar com “Volte à edição” |
| U2 | HUD auto-ocultar | UX e acessibilidade | 6 s para dicas; linha de estado sempre |
| U3 | Painel no estreito | layout responsivo | folha inferior |
| U4 | Galeria em tela cheia | navegação | tela cheia na view |
| U6 | Ordem dos materiais | lista de overrides | uso na cena, depois nome |
| U9 | Seletor de HDRI | arquivos e relink | seletor + chip + “Religar…” |
| U11 | Safe frame automático | captura | automático com toggle |
| C2 | Terreno: entidade × bloco | contrato de cena e terreno | entidade `kind:"terrain"` (como o exemplo) |
| C3 | Textura no web (bytes/OPFS) | decisão A e F1 web | definir na F1, mas marcar como risco |
| C8 | Limites exatos por GPU | `hello.render.limits` | anunciar; calibrar no F1/F2 |
| A3/A4 | WebGPU: limites e qualidade | escopo web v1 | anunciar limites; sem fallback; medir cedo |
| G1 | Rótulo de `RenderQuality=2` e mapa dos 4 presets | tabela de presets | fechar por leitura de IL/execução; ou adotar 4 nomes nossos |
| G4 | Tabela preset→CVars | implementação dos presets | definir nossa própria tabela (F0.16 §7) |

### 2.3 Decisões que podem ser adiadas, mas precisam de dono e fase

| ID | Tema | Fase sugerida |
|---|---|---|
| D5 | Onde vive o HDRI | F3 |
| D6 | Galeria web sem quota | F4 |
| D7 | Restaurar câmera/settings da galeria | v2 |
| D8 / U5 | Presets do usuário | v2 |
| D12 | Colaboração no render | v2 |
| D13 | Áudio no vídeo | F5/v2 |
| U7/U8 | Date picker e fuso | F3 |
| U10 | FPS sempre visível | F1 |
| U12 | Cores de status | F1 |
| U14 | Overlay de ajuda | F1 |
| C4 | `metalness` na UI | v2 |
| C5 | Patch parcial de entidade | v2 |
| C6 | Instancing por hash | v2 |
| C7 | Categorias de visibilidade | v2 |
| C9 | `doubleSided`/`normalScale` na UI | v2 |
| C10 | Cena > 512 MiB | v2 |
| A1/A2 | Shm/IPC e protocolo binário | F1 (protótipo) |
| A5–A15 | Determinismo, antivírus, FFmpeg, panorama, vídeo, camadas | F4/F5/F6 |

### 2.4 Duplicidades e IDs conflitantes

- **Presets do usuário:** `U5` = `D8` (ambos v2).
- **Split de painel:** `U13` = `D2` (ambos v2).
- **Restaurar câmera/settings:** `D7` e a ação “Restaurar” da galeria (`UI §8.2`) descrevem a mesma decisão.
- **HDRI:** `D5`, `D14` e `U9` tratam do mesmo ativo por ângulos diferentes.
- **Camadas:** `D9`, `C?` (contrato) e `PROTOCOLO §4.4` precisam de um único ID.
- **Qualidade:** `D4` (morno) não é presets; `G1/G4` são presets; `U10` é FPS. Não misturar.

**Ação:** consolidar em um único `DECISOES.md` com IDs estáveis (`D-xx`), dono, fase e status. Os IDs atuais podem ser mantidos como aliases para rastreabilidade.

---

## 3. Links e referências

### 3.1 Links Markdown

- **0 links Markdown quebrados** nos 16 documentos (verificação automática de todos os `[texto](alvo)`).
- **1 falso positivo** em `SPEC-CENA-E-CAPTURA §2.2` (l. 237): `IEnscape::[vtable+0xb0](comando, false, true)` dentro de code span — não é link real.

### 3.2 Caminhos de código citados

Todos os caminhos de código existentes foram verificados e **existem**:

| Caminho | Usado em |
|---|---|
| `docs/plugins/02-protocolo.md` | PROTOCOLO §Base |
| `packages/plugin-api/src/scene.ts` | CONTRATO, FLUXO, ARQUITETURA |
| `packages/plugin-api/src/protocol.ts` | PROTOCOLO, ARQUITETURA |
| `crates/hestia-renderer/src/state.rs` | CONTRATO, FLUXO, ARQUITETURA |
| `apps/web/src/editor/openViews.ts` | FLUXO, UI |
| `apps/web/src/editor/sessao.ts` | FLUXO |
| `apps/web/src/ui/render/LiveRenderOverlay.tsx` | UI §14 |
| `apps/web/src/editor/renderLive.ts` | UI §14 |
| `tests/integration/rustRenderer.integ.ts` | PROTOCOLO §10 |
| `scripts/medir-gpu-memoria.mjs` | BENCHMARK §5.2 |
| `tests/e2e/perf-browser.mjs` | BENCHMARK §5.2 |
| `vitest.perf.config.ts` | BENCHMARK §5.2 |
| `packages/render/src/gpu/backend.ts` | SPEC-POST §9.8 |
| `docs/plugins/06-validacao-processo-rust.md` | ARQUITETURA §2.1 |
| `crates/hestia-renderer/README.md` | SPEC-MATERIAIS §7.1 |
| `scripts/check-boundaries.mjs` | ARQUITETURA §2.4 |
| `docs/terreno/ESTADO.md` | SPEC-TERRENO §7 |

### 3.3 Caminhos citados que ainda não existem (planejados, não “quebrados”)

| Caminho | Onde é citado | Observação |
|---|---|---|
| `crates/render/**` (7 crates) | ARQUITETURA §2.1 | proposta; F1 |
| `scripts/check-render-boundaries.mjs` | ARQUITETURA §2.4 | F1 |
| `tests/render/**` (reference, benchmark, golden, out) | BENCHMARK §6 | F1/F4 |
| `tests/render/benchmark/budgets.json` | BENCHMARK §5.1, ARQUITETURA §8.4 | fonte única; F1 |
| `tests/render/contract/fixtures/` | ARQUITETURA §5.4, PROTOCOLO §9.1 | F1 |
| `scripts/compare-render.mts` | BENCHMARK §4 | F2+ |
| `apps/web/src/ui/render/renderView.css` | UI §2.4 | F1 |
| `apps/web/src/editor/i18n/areas/render-view.ts` | UI §11.1 | F1 |
| `renderSession.ts` / `render.worker.ts` | FLUXO §3.1, ARQUITETURA §4.1 | F1 |
| `tests/render/golden/<case>.png` | BENCHMARK §6 | F2+ |
| `docs/render/TRACEABILITY.md` | PLANO decisão 11 (l. 19) | **exigido no gate F0** |
| `docs/render/DESVIOS.md` | PLANO decisão 11 | **exigido no gate F0** |
| `docs/render/CHECKLIST-IMPLEMENTACAO.md` | PLANO decisão 11 | **exigido no gate F0** |

**Distinção importante:** os itens de `tests/render` e `crates/render` são planejados para F1/F2 e não são erros. Os três documentos de governança, porém, são exigidos **no gate F0** pela decisão 11 e não existem — isso é uma pendência de gate, não de implementação.

### 3.4 Documento órfão

`SPEC-QUALIDADE-PRESETS.md` (F0.16) não é citado por nenhum outro documento e não aparece no plano. É o único documento com tabela canônica de presets; ficar órfão é um risco de governança (C23).

### 3.5 Evidência em `/tmp` (reprodutibilidade)

Os documentos citam artefatos em `/tmp/opencode/enscape`, `/tmp/opencode/f09`, `/tmp/opencode/f011`, `/tmp/opencode/f012`, `/tmp/opencode/f13`. Eles existem nesta máquina, mas:

- `/tmp` é volátil e tmpfs pequeno (a própria `SPEC-CENA-E-CAPTURA §6.5` relata falha de Ghidra por falta de espaço em `/tmp`);
- `solid_full.bin` tem 1,25 GB e não é versionado;
- os dumps decodificados não são versionados (correto por licença), mas isso significa que **nenhuma citação de linha pode ser reconferida** após reboot/limpeza.

**Mitigação:** versionar apenas os scripts de extração e um `EVIDENCIAS.md` com hashes/consultas reproduzíveis (não os conteúdos), e mover o cache de trabalho para o HD (como já feito no Ghidra).

---

## 4. Escopo v1/v2

### 4.1 Matriz de conflitos

| Tema | PLANO | FLUXO | UI | PROTOCOLO | CONTRATO | Outras specs | Situação |
|---|---|---|---|---|---|---|---|
| Still + galeria | v1 (dec. 3) | v1 | v1 | v1 | v1 | F0.2/F4 | **consistente** |
| Panorama | v2 (dec. 3) | v2 (F5) | v2 | contrato 1.2/F5 | — | F0.2 §3 | **ambíguo** (contrato v1.2, produto v2) |
| Vídeo | v2 | v2 (F5) | v2 | contrato 1.2/F5 | — | F0.2 §4 | **ambíguo** |
| Web | v1 prévia+still+galeria | v1 | v1 | 1.2 | — | ARQ §4.4 | **consistente**, mas sem budgets |
| Walk/colisão | v2 | v2 | v2 | — | — | — | **consistente** |
| Edição de material | v2 | v2 | v2 | — | — | F0.12 | **consistente** |
| Luzes artificiais | v2 | v2 | v2 | array vazio | v2 | F0.13 | **consistente** |
| Emissivo | v2 | v2 | v2 | — | v2 | F0.12 | **consistente** |
| `alphaMode: mask` | — | — | — | — | v2 | F0.15 diz grama v1 | **conflito** |
| Terreno | — | v1 (project/plane/none) | v1 | — | v1 | F0.15 v1 | **consistente**, mas C2 aberto |
| Vegetação/grama | — | — | — | — | — | F0.15 v1 (infra) | **conflito** (sem fase/gate) |
| Água | — | — | — | — | **sem campos** | F0.15 v1 mínima; VALIDACAO v2 | **conflito** |
| Camadas EXR/IDs | — | v2 | v2 (desabilitado) | contrato 1.2 | v2 | ARQ ambíguo | **ambíguo** |
| GI/RT/denoise | F6 | F6 | F6 | — | v2 | F0.13 v2 | **consistente**, exceto F0.16 |
| Upscalers | F6 | v2 | F6 | — | v2 | F0.14 v2 | **consistente** |
| Presets do usuário | — | v2 | v2 | — | — | — | **consistente** |
| Split de painel | — | v2 | v2 | — | — | — | **consistente** |

### 4.2 Leitura

- **v1 “still + galeria” está claro** em todos os documentos de produto.
- **Panorama/vídeo são v2**, mas o contrato 1.2 os define “final” e o `BENCHMARK` os trata como fase F5 com gate. Isso não é errado (contrato pode preceder produto), mas o nome “v1.2” e a fase “F5” sugerem que fazem parte da v1. **Recomendação:** renomear a fase para “v2/F5” em todos os lugares e dizer explicitamente “contrato pronto, produto v2”.
- **Terreno** é v1 e está no contrato, mas a decisão C2 (entidade × bloco) continua aberta.
- **Vegetação e água** são o ponto mais inconsistente: a F0.15 criou um “v1 mínimo” que nenhum outro documento reconhece. **Recomendação:** cortar da v1 (v2/F6) ou criar fase/gate e campos de contrato. Não deixar “v1 sim” sem validação.
- **Camadas** devem ser declaradas “contrato aceito, implementação v2” para não contaminar F4.

---

## 5. Riscos

### 5.1 Riscos sem mitigação ou sem dono

| ID | Risco | Impacto | Estado da mitigação | Dono |
|---|---|---|---|---|
| R01 | Schema de settings/output/presets muda depois do início da F1 | retrabalho de protocolo, UI e Rust | **sem mitigação**; C03/C05/C22 | **sem dono** |
| R02 | Paridade com Enscape exigida em F2/F3 sem Enscape | gate impossível; atraso | `BENCHMARK R1` reconhece, mas o gate não muda | **sem dono** |
| R03 | Cena de benchmark não tem vegetação/água, mas a F0.15 promete v1 | feature não validada | **sem mitigação** | **sem dono** |
| R04 | WebGPU indisponível/instável; budgets web ausentes | web v1 não entrega | decisão A diz “sem fallback”; não há orçamento | **sem dono** |
| R05 | Still não determinístico por auto-exposição/tempo/vento | falha no portão 3× hash | C10; nenhuma decisão | **sem dono** |
| R06 | Contrato de cena muda (terreno/água/grama) depois da F1 | migração de snapshot/delta | C17; C2 aberto | **sem dono** |
| R07 | Evidência em `/tmp` se perde | specs não reconferíveis | scripts existem, mas não versionados | **sem dono** |
| R08 | FFmpeg: licença, build, codecs | F5 bloqueada | ARQ A11 descreve, sem tarefa | **sem dono** |
| R09 | iGPU não cabe 4K/32 MP | F4 falha | limites existem, sem baseline real | **sem dono** |
| R10 | Presets/qualidade divergem do Enscape por permutações desconhecidas | paridade visual | F0.16 G1/G4 abertos | **sem dono** |
| R11 | Governança (decisão 11) não existe no gate | F0 não fecha | artefatos ausentes | **sem dono** |
| R12 | Documentos sendo editados em paralelo durante a revisão | linha/IDs mudam; retrabalho | snapshot desta revisão | coordenador |

### 5.2 Riscos que já têm mitigação razoável

- **Sidecar bloqueado por antivírus** (`A6`): assinar/notarizar, testar cedo — precisa de dono e data.
- **Shm com permissão errada** (`A7`): nome com nonce, `0600` — desenho bom; falta teste.
- **Cena grande no wasm** (`A8`): limites + chunks — desenho bom; falta medir.
- **Protocolo binário** (`A2`): fixtures + fuzz — planejado; falta implementar.
- **Determinismo cross-GPU** (`A5`): comparar imagem, não byte — correto.

### 5.3 Riscos de escopo (não técnicos)

- **“v1” com água/grama** aumenta a superfície de F1–F4 sem gate; o dono deve escolher entre prazo e escopo.
- **F0.16 órfã** pode ser ignorada na aprovação; é a única tabela que resolve presets.
- **Excesso de IDs** (D/U/C/A/G/L) sem um registro único torna o gate uma revisão de 100+ itens; consolidar.

---

## 6. Checklist do gate F0

### 6.1 O que está pronto

- [x] **Inventário e análise do Enscape**: `INVENTARIO`, `ANALISE-INSTALADOR`, `SHADER-CODEC`.
- [x] **Cena e captura**: `SPEC-CENA-E-CAPTURA` (comportamento, still/panorama/vídeo, re-render).
- [x] **Atmosfera**: `SPEC-ATMOSFERA` + `V2` + `COMPLEMENTO` (modelo, constantes, LUTs, nuvens, névoa, tonemap, exposição, IBL).
- [x] **Materiais/PBR**: `SPEC-MATERIAIS-PBR` (GBuffer, BRDF, texturas, alpha, água como material).
- [x] **GI/RT/sombras**: `SPEC-GI-RT-SOMBRAS` (CSM, PCSS, BVH, ReSTIR, denoise, TAA).
- [x] **Pós/AA/lente**: `SPEC-POST-AA-LENTE` (ordem, bloom, DOF, MB, TAA, tonemap, outlines).
- [x] **Terreno/vegetação/água**: `SPEC-TERRENO-VEGETACAO-AGUA` (análise completa; escopo a decidir).
- [x] **Presets/qualidade**: `SPEC-QUALIDADE-PRESETS` (tabela canônica; falta adoção).
- [x] **Fluxo/UI**: `FLUXO`, `UI` (jornada, estados, painel, galeria, acessibilidade, i18n).
- [x] **Arquitetura/protocolo**: `ARQUITETURA-RUST`, `PROTOCOLO`, `CONTRATO-CENA`.
- [x] **Benchmark/validação**: `BENCHMARK`, `VALIDACAO` (metas e estratégia).
- [x] **Decisões de produto 1–11** registradas no `PLANO` (incluindo decisão A e governança).
- [x] **Modelo de segurança** (loopback, token, Origin, limites, allowlist de caminhos).
- [x] **Orçamentos de performance desktop** (preview, still, sync, VRAM, atmosfera).

### 6.2 O que falta para fechar o gate

- [ ] **Aprovação formal das specs pelo dono.** Todos os documentos dizem “proposta para o gate F0.7”; não há registro de aprovação.
- [ ] **Hierarquia normativa.** Declarar V2+Complemento como normativas de atmosfera; SHADER-CODEC como resolvido; F0.16 como normativa de presets. (C01/C02/C23)
- [ ] **Schema único de settings.** JSON Schema com campos, tipos, unidades, faixas, defaults e mapeamento para `Project.render`. (C22)
- [ ] **Schema único de output/job.** `output` no request, `outputs[]` no done, com `dir/basename/formats[]`; atualizar F0.2/BENCHMARK/FLUXO. (C03/C04)
- [ ] **Taxonomia de qualidade.** `capture` × `ultra` resolvido; 4 cascatas; taps de PCSS; GI v1; FXAA v1/v2. (C05/C06)
- [ ] **Gate F2/F3 compatível com a ausência do Enscape.** Separar gate local de paridade. (C07)
- [ ] **Decisões de gate fechadas.** D2/D3/D4/D9/D10/D14, U1–U4/U6/U9/U11, C2/C3/C8, A3/A4, G1/G4. (§2.2)
- [ ] **Escopo de terreno/vegetação/água.** Decidir v1 × v2 e, se v1, adicionar contrato/features/gate. (C17)
- [ ] **Artefatos de governança da decisão 11.** `TRACEABILITY.md`, `DESVIOS.md`, `CHECKLIST-IMPLEMENTACAO.md`, check de CI.
- [ ] **Artefatos de benchmark.** `budgets.json`, `case.json` schema, fixtures de contrato, cena de referência, golden inicial.
- [ ] **Orçamentos web.** Números separados para preview/still web e limite 4096/32 MP no protocolo.
- [ ] **Plano atualizado.** F0.9–F0.19 na tabela; F0.8 marcada como absorvida. (C24)
- [ ] **Limpeza de links/órfãos.** F0.16 referenciada; paths planejados marcados como “a criar”; `/tmp` com plano de reprodutibilidade.

### 6.3 O que pode começar em paralelo (F1)

| Frente | Pode começar? | Depende de | Observação |
|---|---|---|---|
| Workspace `crates/render` + `render-core` (tipos, math, hash) | **Sim** | nada além da ARQ | começar pelos tipos de cena/settings **provisórios**, marcados como “schema pendente” |
| `scripts/check-render-boundaries.mjs` | **Sim** | ARQ §2.4 | barato e evita dívida |
| `render-protocol` envelope/auth/ack/heartbeat | **Sim** | protocolo 1.1 | não depende de settings/output |
| Sidecar: spawn, token, logs, `ready`, crash/restart | **Sim** | ARQ §3 | independente de render |
| View shell: `OpenView{kind:'render'}`, ribbon, status, `RenderSession` | **Sim, com cautela** | U1–U3 | U1–U3 precisam fechar antes do layout final |
| Harness de benchmark (scaffolding + `budgets.json`) | **Sim** | BENCHMARK | o **request** precisa de C04 antes de rodar |
| Raster: GBuffer + CSM + PBR direto + tonemap | **Sim, com cautela** | C09 (sRGB) e C06 (taps/cascatas) | protótipo pode usar 4 cascatas e GBuffer linear |
| Atmosfera: LUTs + céu + nuvens | **Não** | C01 (V2 normativa) e C13 (orçamento) | esperar consolidação |
| Still job + encode PNG/EXR | **Não** | C03/C04/C10 | schema e determinismo |
| Painel de settings | **Não** | C22 e C05 | nomes/faixas |
| Web still + OPFS | **Não** | budgets web + C03 | sem orçamento não há aceite |
| Terreno/vegetação/água | **Não** | C17 | escopo indefinido |
| Panorama/vídeo | **Não** | F5/v2 | fora da v1 |

### 6.4 Sequência recomendada

1. **F0.20 (1–2 dias):** consolidação normativa e schemas (itens 1–5 e 9 do Top 10).
2. **F0.21 (1 dia):** governança e artefatos de benchmark (itens 8 e 10).
3. **Gate F0:** aprovação formal com checklist §6.2.
4. **F1:** começar pelas frentes “Sim” da §6.3; bloquear as “Não”.

---

## 7. Top 10 correções antes de iniciar F1

Ordenadas por impacto (maior primeiro). Cada item deve virar uma tarefa com dono e definição de pronto.

1. **Declarar a hierarquia normativa e aposentar as versões antigas.**
   - V2 + Complemento normativas para atmosfera; `SPEC-ATMOSFERA` como histórico.
   - `SHADER-CODEC` resolve a lacuna 4; atualizar `INVENTARIO §2.1` e `SPEC-ATMOSFERA §6`.
   - F0.16 normativa para presets.
   - **Pronto quando:** nenhum documento de produto apontar para uma seção corrigida sem nota de “substituído”.

2. **Congelar um único schema de request/response de job.**
   - `render.still.request { jobId, sceneRevision, cameraRev, camera, settingsRev, settings, settingsHash, output{dir,basename,width,height,formats[],samples,alpha,layers?}, deterministic, seed, deadlineMs }`.
   - `render.job.done { outputs[] }`.
   - Atualizar F0.2, BENCHMARK, FLUXO e PROTOCOLO; remover a cláusula circular “F0.2 vence”.
   - **Pronto quando:** um fixture único decodifica nos dois lados (Rust/TS).

3. **Congelar o schema de settings (JSON) e a taxonomia de qualidade.**
   - JSON Schema canônico, camelCase, unidades/faixas/defaults, mapeamento para `Project.render`.
   - `capture` como preset de still; `ultra` como preset de comparação (ou alias documentado); 4 cascatas; taps de PCSS por preset; GI desligada na v1; FXAA v2.
   - **Pronto quando:** UI, PROTOCOLO, FLUXO, BENCHMARK e F0.16 usam os mesmos nomes e valores.

4. **Reconciliar os gates com a realidade sem Enscape.**
   - Coluna “gate local” (golden interno + revisão + orçamento) e coluna “paridade” (Windows, após F4).
   - Trocar **[O]** por **[P]** em F2/F3 para métricas contra o Enscape.
   - **Pronto quando:** F2/F3 podem ser aprovados sem o Enscape, sem baixar a régua de imagem.

5. **Resolver o escopo de terreno/vegetação/água.**
   - Opção A (recomendada): v1 = terreno apenas; grama/água v2/F6; remover “v1 sim” da F0.15.
   - Opção B: adicionar `water`, `vegetation`, `terrain.layers` ao contrato/features, criar fase/gate e caso de benchmark.
   - **Pronto quando:** uma das opções está escrita no PLANO, CONTRATO e VALIDACAO, sem contradição.

6. **Corrigir o protocolo de benchmark.**
   - `sceneRevision`/`camera`/`settings` pinados; sem `scenePath`/`atmosphere`/`quality` no topo; `output` no schema 1.2.
   - `r_captureOriginalRes 0` em todos os protocolos.
   - `ref-praca.hestia.json` (não `.hip`).
   - **Pronto quando:** o exemplo do BENCHMARK é aceito por um validador 1.2.

7. **Resolver a arquitetura de cor e o GBuffer.**
   - Decidir ingestão linear × GBuffer sRGB; documentar uma vez.
   - Alinhar `CONTRATO-CENA §2.4` com `SPEC-MATERIAIS §8.1`.
   - Corrigir o exemplo de offsets alinhados a 16.
   - **Pronto quando:** um patch de cinza 18% e uma textura sRGB produzem o mesmo resultado no preview e no still.

8. **Fechar o determinismo da captura.**
   - Still: `autoExposure=false` ou EV congelado e registrado; TAA/upscaler desligados; tempo/vento congelados.
   - `seed` e `frameIndex` explícitos; exposição no `done`.
   - **Pronto quando:** 3 execuções iguais geram 1 hash por arquivo, com auto-exposure ligado ou desligado.

9. **Fechar o backlog de decisões do gate.**
   - Consolidar D/U/C/A/G em um registro único com dono, fase, status e critério.
   - Resolver duplicidades (U5/D8, U13/D2, D5/D14/U9, D9/camadas).
   - **Pronto quando:** nenhuma decisão marcada “gate F0” está aberta sem data/dono.

10. **Criar os artefatos de governança e de benchmark exigidos pelo próprio plano.**
    - `TRACEABILITY.md`, `DESVIOS.md`, `CHECKLIST-IMPLEMENTACAO.md`, check de CI de contratos.
    - `budgets.json`, fixtures de contrato, `case.json` schema, cena de referência, golden inicial.
    - Orçamentos web e limite 4096/32 MP no protocolo.
    - **Pronto quando:** `npm run`/`cargo` do gate executa o check de contratos e o benchmark mínimo sem placeholders.

---

## 8. Evidências (documento:seção)

> Linhas do snapshot de 2026-11-20 ~23:56. Excertos condensados; consulte o documento para o texto integral.

| ID | Documento:seção (linha) | Excerto / fato |
|---|---|---|
| C01 | `PROTOCOLO §3.5` (l. 368) | “`atmosphere` é o `AtmosphereSettings` da SPEC-ATMOSFERA” |
| C01 | `SPEC-ATMOSFERA-V2 §1.9` (l. 114–125) | tabela “Correções às specs anteriores” (LUTs, estrelas, tonemap, névoa) |
| C01 | `SPEC-ATMOSFERA-V2-COMPLEMENTO §6` (l. 443–461) | 15 correções à V2 |
| C02 | `INVENTARIO §2.1` (l. 162) | “conteúdo … codificado … Não tratar como texto legível até reverter o codec” |
| C02 | `INVENTARIO §6 L6` (l. 559) | “`SkyAtmosphere.glsl` … é texto — legível sem Ghidra” |
| C02 | `SHADER-CODEC` resumo (l. 13–36) | “O codec foi resolvido … `ASCII − 0x0A` … lacuna bloqueante nº 4 … fechada” |
| C03 | `SPEC-CENA-E-CAPTURA §5.2` (l. 574) | `output{path, format, layers}` |
| C03 | `PROTOCOLO §3.6` (l. 397–407) | `output{dir, basename, width, height, formats[], …}` |
| C03 | `BENCHMARK §3.1` (l. 204) | `output{width, height, formats, path}` + `scenePath` |
| C03 | `FLUXO §6.1` (l. 538) | `render.still.request { jobId, camera, settings, outputs }` |
| C04 | `PROTOCOLO §3.6` (l. 418) | “`sceneRevision` precisa ser exatamente a revisão aplicada; senão `stale_scene`” |
| C04 | `BENCHMARK §3.1` (l. 204) | request sem `sceneRevision` e sem `settings`/`settingsRev` |
| C05 | `PROTOCOLO §3.5` (l. 370) | `draft \| low \| medium \| high \| capture` |
| C05 | `FLUXO §5.2` (l. 435) | `quality: 'draft' \| 'high' \| 'ultra'` |
| C05 | `UI §7.11` (l. 608) | “Rascunho · Alta · Ultra” |
| C05 | `BENCHMARK §5.1` (l. 298) | “Still 4K (preset `ultra`)” |
| C05 | `SPEC-QUALIDADE-PRESETS §6` (l. 401) | “unificação `Capture` × `ultra` pendente” |
| C06 | `SPEC-QUALIDADE-PRESETS §7` (l. 432–439) | 1/1/2/4 taps; 3 cascatas; GI indireta em high/ultra; FXAA em draft |
| C06 | `SPEC-GI-RT-SOMBRAS §1.1` (l. 81) | `NUM_CASCADES 4` |
| C06 | `SPEC-GI-RT-SOMBRAS §6.1` (l. 616–621) | “CSM 4 cascatas”; “8 taps de bloqueador + 8 espirais”; GI **não** na v1 |
| C06 | `SPEC-POST §7.3` (l. 450) | FXAA “❌” na v1 |
| C07 | `BENCHMARK §4.3` (l. 261–274) | F2/F3 com SSIM/ΔE vs Enscape **[O]** |
| C07 | `VALIDACAO §1` (l. 18) | “O que não se valida aqui: … paridade …” |
| C07 | `PLANO` decisão 10 (l. 18) | paridade no gate final Windows, após F4 |
| C08 | `BENCHMARK §2.1` (l. 124) | `r_captureOriginalRes 0` |
| C08 | `SPEC-ATMOSFERA §5.3` (l. 557) | `r_captureOriginalRes 1` |
| C09 | `CONTRATO-CENA §2.4` (l. 109) | “O backend lineariza na ingestão” |
| C09 | `SPEC-MATERIAIS-PBR §8.1` (l. 418) | “albedo sRGB-encoded (linearizar no shader)” |
| C10 | `UI §7.9` (l. 581) | “A exposição do still usa o mesmo estado da prévia” |
| C10 | `CONTRATO-CENA §4.7` (l. 583) | “exposição automática desligada ou fixa por job” |
| C11 | `CONTRATO-CENA §3.3` (l. 241) | offsets “alinhados a 16” |
| C11 | `CONTRATO-CENA §9.1` (l. 830–831) | `indices.offset = 36` |
| C12 | `docs/plugins/02-protocolo.md` (l. 18–20) | `scene.delta`/`camera.update` exigem `events.subscribe` |
| C12 | `PROTOCOLO §2.2` (l. 204) | `granted` sem `events.subscribe` |
| C13 | `BENCHMARK §5.1` (l. 305) | atmosfera **< 6 ms** |
| C13 | `SPEC-ATMOSFERA-V2 §8.6` (l. 633) | total **< 7 ms** |
| C14 | `SPEC-POST §1.1` (l. 43–46) | Bloom → Sharpen → Tonemap |
| C14 | `SPEC-POST §9.2` (l. 516) | Sharpen → Bloom → Tonemap |
| C15 | `FLUXO §8.1/§8.2` (l. 681/691) | `render.panorama.request { … width, stereo, format, outputs }` |
| C15 | `PROTOCOLO §3.7` (l. 474–492) | `panorama{width,height,stereo,yawOffsetDeg,format,pixelCopyRatio}` |
| C16 | `CONTRATO-CENA §0` (l. 33) | camadas em v2 |
| C16 | `ARQUITETURA §3.9` (l. 311) | still grava camadas sem qualificar fase |
| C17 | `VALIDACAO §4` (l. 62) | terreno/vegetação/água v2 |
| C17 | `BENCHMARK §1.1` (l. 43) | vegetação/água ausente em F1–F4 |
| C17 | `SPEC-TERRENO §7` (l. 600–609) | terreno/grama/água v1 |
| C17 | `CONTRATO-CENA §3.4` (l. 291) | `alphaMode: mask` v2 |
| C18 | `BENCHMARK §3.1` (l. 194) | `ref-praca.hip` |
| C18 | `BENCHMARK §6` (l. 369) | `REF-praca-v1.json` |
| C19 | `INVENTARIO §2.3` (l. 235) | 8 horizontes |
| C19 | `UI §7.4` (l. 454) | 6 + off |
| C20 | `FLUXO §3.2` (l. 150) | `idle` cobre projeto vazio |
| C20 | `UI §9.9` (l. 820) | linha “vazio” separada |
| C21 | `ARQUITETURA §9` (l. 685) | “1 amostra” |
| C21 | `PROTOCOLO §3.6` (l. 428) | `samples`: 0/32/64/128/256 |
| C22 | `PROTOCOLO §3.5` (l. 349) | `atmosphere: { "…": … }` |
| C22 | `UI §7.4–7.11` | camelCase (`cloudDensity`, `fogHeight`, `exposureEv`) |
| C22 | `SPEC-ATMOSFERA-V2 §8.2` (l. 519–530) | snake_case (`cloud_base_height`, `fog_density`) |
| C22 | `ARQUITETURA §5.4` (l. 450–456) | paridade por fixtures compartilhadas |
| C23 | busca no repo | nenhuma referência a `SPEC-QUALIDADE-PRESETS`/F0.16 fora do próprio arquivo |
| C24 | `PLANO` primeira onda (l. 46–52) | só F0.1–F0.3; F0.8 “reverter codec” |
| C24 | `PLANO` decisão 11 (l. 19) | governança exigida no gate F0 |
| C24 | `ls docs/render` | `TRACEABILITY.md`, `DESVIOS.md`, `CHECKLIST-IMPLEMENTACAO.md` ausentes |
| C25 | `BENCHMARK §4.1` (l. 240) | “RGB→linear→sRGB→XYZ D65→Lab” |
| C26 | `UI §10.2` (l. 845) | “`Delete`? Não” |
| C26 | `INVENTARIO §2.2` (l. 164) | `CubePreprocess.glsl` × `cubePreprocess.glsl` |
| C26 | `SPEC-ATMOSFERA §2.3` (l. 265) | descrição de `r_cloudOffsetX/Z` trocada |

---

## Anexo A — Documentos cobertos

| Documento | Task | Papel |
|---|---|---|
| `PLANO-EXECUCAO.md` | — | decisões congeladas, fases, portões |
| `VALIDACAO.md` | — | estratégia de validação visual |
| `INVENTARIO.md` | F0.1 | inventário do Enscape |
| `ANALISE-INSTALADOR.md` | — | origem do frame, formato Solid |
| `SPEC-CENA-E-CAPTURA.md` | F0.2 | cena, still, panorama, vídeo |
| `SPEC-ATMOSFERA.md` | F0.3 | atmosfera (v1; histórica) |
| `SHADER-CODEC.md` | F0.9 | codec dos shaders |
| `SPEC-ATMOSFERA-V2.md` | F0.10 | atmosfera a partir dos shaders |
| `SPEC-ATMOSFERA-V2-COMPLEMENTO.md` | F0.11 | névoa, sky cache, glare, IBL |
| `SPEC-MATERIAIS-PBR.md` | F0.12 | GBuffer, BRDF, texturas, alpha |
| `SPEC-GI-RT-SOMBRAS.md` | F0.13 | sombras, GI, BVH, denoise, TAA |
| `SPEC-POST-AA-LENTE.md` | F0.14 | pós, AA, lente |
| `SPEC-TERRENO-VEGETACAO-AGUA.md` | F0.15 | terreno, grama, água, contexto |
| `SPEC-QUALIDADE-PRESETS.md` | F0.16 | presets, resolução, limites |
| `FLUXO.md` | F0.4 | jornada, sessão, persistência |
| `UI.md` | F0.4 | layout, painel, estados, i18n |
| `CONTRATO-CENA.md` | F0.5 | contrato de cena |
| `PROTOCOLO.md` | F0.5 | protocolo 1.2 |
| `ARQUITETURA-RUST.md` | F0.5 | workspace, ciclo de vida, concorrência |
| `BENCHMARK.md` | F0.6 | cena, casos, métricas, orçamentos |

## Anexo B — O que **não** foi feito nesta revisão

- Não executei o renderer, o app nem o Enscape.
- Não validei visualmente nenhuma das specs; não há captura nesta máquina.
- Não reconferi os números de linha de `install.xml`/`renderer.strings.txt` (artefatos de `/tmp`); as citações são as dos documentos.
- Não alterei nenhum documento revisado; não criei código de produção.
- Não decidi as questões abertas; apenas as consolidei e recomendei.
