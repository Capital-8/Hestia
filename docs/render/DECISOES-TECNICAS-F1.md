# Decisões técnicas da F1 — orçamento web, textura web e transporte desktop (F0.30)

**Task:** F0.30 (fechamento das decisões abertas da F1) · **Data:** 2026-11-21 · **Branch:** `feat/render-enscape-like`
**Fecha:** as três linhas de `REVISAO-FINAL-F0.md` §4 sem critério — `D-WEB-BUDGETS`, `D-TEXTURA-WEB`, `D-SHM-IPC`.
**Não substitui:** `DECISOES-F0.md` (registro único), `SCHEMAS.md` (forma de dados), `SPEC-QUALIDADE-PRESETS.md`
(presets), `BENCHMARK.md` (números de desktop), `PROTOCOLO.md` (mensagens), `CONTRATO-CENA.md` (cena e limites).
**Não aplica:** nenhum diff em outro arquivo. As alterações de status em `DECISOES-F0` e os casos novos em
`BENCHMARK §5/§7` estão **propostos** na §4 e ficam com o dono/F0.28.

---

## 0. Como ler

### 0.1 Convenção de número e confiança

| Marca | Significado |
|---|---|
| **[M]** | **número documentado** com fonte (`BENCHMARK §…`, `ARQUITETURA §…`); pode ser orçamento ou medição já registrada |
| **[D]** | **derivado** por aritmética de um número **[M]** (a conta aparece na linha) |
| **[C]** | decisão de **contrato/especificação** já ratificada em outro documento (não é medida) |
| **[P]** | **proposta** desta task; vira requisito quando o dono ratificar na §4 |
| **[?]** | **a medir** — sem fonte ainda; está listado na §5 e não pode ser usado como gate antes da medição |

Regra herdada de `BENCHMARK §5.3` e `ARQUITETURA §8.3`: 5 warm-ups descartados, 10 runs, **mediana e p95**, nunca o
melhor run. Nenhum número deste documento foi inventado "de cabeça": ou tem fonte, ou é conta explícita sobre uma
fonte, ou está marcado **[?]**.

### 0.2 O que estas decisões NÃO fazem

- Não mudam `settings`, `output`, `case.json`, `scene.snapshot/delta` nem qualquer campo de `SCHEMAS.md`.
- Não mudam os presets (`SCHEMAS §3.2`): quando o preset pedir 8K de textura e o alvo web anunciar 4096, vale o
  **menor** (`ARQUITETURA §4.2`, `CONTRATO §7.1`); o efetivo é registrado em `stats`.
- Não transformam o web em "desktop sem GPU": a decisão A (`ARQUITETURA §4.4`) continua valendo — sem WebGPU a view
  fica `unsupported`, sem WebGL2/CPU.
- Não mexem no canal de cena: câmera, settings, snapshot/delta e jobs continuam no WebSocket (`ARQUITETURA §6.4`).

### 0.3 Resumo das três decisões

| ID | Tema | Opções | Recomendação | Dono | Fase |
|---|---|---|---|---|---|
| `D-WEB-BUDGETS` | régua de fps/memória/tempo do alvo web | A paridade estrita · **B orçamento próprio normalizado por pixels** · C sem fps | **B** | RENDER | F1 (gate F1-W), F4 (still) |
| `D-TEXTURA-WEB` | formato/compressão de textura no web | **A RGBA8 + mips (v1)** · B KTX2/Basis já na v1 · C híbrido catálogo×projeto | **A**, com gatilho objetivo para C/B na v2 | ARQ | F1 (v1), v2.1 (KTX2) |
| `D-SHM-IPC` | transporte da prévia no desktop | **A SHM só prévia** · B SHM também para blobs de cena · C só WS | **A**, com regra de "manter ou reverter" medida no spike | ARQ | F1 (protótipo) |

**Leitura em uma frase:** o desktop mantém a régua que já tem (`BENCHMARK §5.1`); o web ganha régua **própria,
medida separadamente e normalizada por pixels** (`BENCHMARK §5.1`, nota web); a textura web fica em RGBA8 na v1
(contrato v1 é PNG/JPEG, `CONTRATO §3.5`) com downscale **anunciado**; a prévia desktop mantém SHM porque o
WebSocket a 1080p60 já passaria do teto de ~250 MB/s documentado (`ARQUITETURA §6.4`).

---

## 1. `D-WEB-BUDGETS` — orçamento do alvo web (WASM/WebGPU)

### 1.1 Contexto

O que já está decidido e não se reabre:

| Fato | Fonte |
|---|---|
| Web v1 = **prévia + still + galeria**; vídeo/panorama/camadas na v2 | `ARQUITETURA §4.4`; `PLANO` decisão 8 |
| Sem WebGPU a view é `unsupported`; **sem fallback** WebGL2/CPU | `ARQUITETURA §4.3/§4.4` |
| Still web até **4096 px/lado e 32 MP**; desktop até 8192/64 MP | `ARQUITETURA §4.3`; `CONTRATO §7.1`; `SCHEMAS §2.3` |
| Web: **uma thread** (sem `SharedArrayBuffer` garantido), heap `wasm32` | `ARQUITETURA §4.3`, `§6.1` |
| Orçamentos web são medidos **separadamente** e não substituem os de desktop | `BENCHMARK §5.1` (nota web) |
| Falha de desempenho **não** remove o web: reduz qualidade/resolução | `ARQUITETURA §4.4` |
| Qualidade se ajusta à GPU do navegador; limites anunciados no `hello` | `ARQUITETURA §4.4`; `CONTRATO §7.1`; `PROTOCOLO §2.1` |
| Números de desktop a bater: 1080p ≥60/≥30 fps, p95 ≤16,7/≤33,3 ms, TTF ≤1,0/≤2,0 s, VRAM ≤512 MB/≤1,0 GB, RSS ocioso ≤300/≤600 MB, still 4K ≤20/≤60 s, sync 1 M tri ≤1,5/≤3,0 s | `BENCHMARK §5.1` |
| Soma dos passes fecha 16,7 ms no desktop (atmosfera ≤6 ms em `high`) | `BENCHMARK §5.4`; `SCHEMAS §3.2` |

O que falta — e é o objeto desta decisão: **qual número vale no navegador**, em que resolução, com que memória e o
que acontece quando o adaptador não acompanha. O `CONTRATO §7.1` só dá limites de cena; o `BENCHMARK §5.1` dá
"medir separado" sem dizer a régua. Sem isso, o aceite "web still + galeria" (`REVISAO §5.4`) não tem como passar
nem falhar.

Restrições técnicas do alvo (não são números de produto, são do WebGPU):

- `timestamp-query` é **opcional** (`ARQUITETURA §4.2`): o profiling pode cair para CPU; logo o gate **não pode
  depender** de timestamp de GPU.
- WebGPU **não expõe VRAM** (nem `adapter.info` nem `limits`): não existe "consultar memória livre". O orçamento de
  memória é **autoimposto** e verificado por contadores nossos (`texture_bytes`, `target_bytes`, `preview_bytes`),
  com `device.lost` como único sinal externo.
- Buffer default ≤256 MB e textura limitada por `maxTextureDimension2D` (`ARQUITETURA §4.2`).
- A apresentação é `requestAnimationFrame` + `OffscreenCanvas` (`ARQUITETURA §4.1`): o fps observado é limitado pelo
  monitor (60/120 Hz) e sofre jitter do compositor; medir **frame time p95**, não só fps médio.

### 1.2 Opções

**A — Paridade estrita.** Web usa exatamente a linha desktop: preview 1080p ≥30 fps, p95 ≤33,3 ms, VRAM
≤512 MB/≤1,0 GB, still 4K ≤60 s.
*Prós:* uma régua só; fácil de explicar; alinhada ao "mesmo produto".
*Contras:* contradiz o que a decisão A já escreveu ("qualidade ajustada à GPU do navegador", `ARQUITETURA §4.4`);
  transforma qualquer Chromebook/iGPU em falha de gate; ignora que o web tem **uma thread** (`§4.3`) e paga
  `wasm32`; e o "web de referência" não está definido em lugar nenhum — a régua existiria sem sujeito.

**B — Orçamento próprio, normalizado por pixels, com piso e teto relativo.** Canvas de prévia fixo em 1920×1080,
  escala interna adaptativa em `[0,5; 1,0]`, gate em **≥30 fps com escala ≥0,67** (≈1280×720 internos) no adaptador
  web de referência; alvo de 60 fps a 1,0. Memória autoimposta. Still e sync com **teto relativo de 2× o pior caso
  desktop** e limite absoluto contratual (`deadlineMs`). Fallback em degraus, nunca para WebGL2/CPU.
*Prós:* dá régua testável hoje; usa a única variável que o web realmente controla (pixels); coerente com
  "reduzir qualidade/resolução" (`ARQUITETURA §4.4`); o piso 720p é justificável por aritmética, não por gosto.
*Contras:* duas réguas para manter; exige registrar a escala efetiva em todo relatório; um adaptador muito fraco
  falha no piso e a resposta é "indisponível", não "pior".

**C — Sem régua de fps.** Só limites de memória e "still termina". Preview best-effort.
*Prós:* zero risco de gate vermelho.
*Contras:* é exatamente o que a `REVISAO §4` chama de "sem régua"; "prévia" sem fps não é prévia; o dono não
  consegue distinguir "lento" de "quebrado". Rejeitada.

### 1.3 Recomendação

**B.** Razões, em ordem de peso:

1. **A aritmética dá o piso.** 1080p = 2.073.600 px; 720p = 921.600 px → **44,4 %** dos pixels **[D]**. Se o
   orçamento desktop é 16,7 ms a 1080p (`BENCHMARK §5.1`), o mesmo custo/pixel a 720p custa ~7,4 ms **[D]** — folga
   de ~4,5× sobre o pior caso de 33,3 ms. O piso 720p não é "generoso": é o ponto em que o web ainda tem margem para
   pagar a thread única e o overhead do browser.
2. **O teto de 2× é defensável.** Still 4K desktop ≤60 s no pior caso (`BENCHMARK §5.1`) → web ≤120 s **[D]** dá
   espaço para `wasm32`/uma thread sem prometer paridade que a arquitetura não tem; o limite duro continua sendo o
   `deadlineMs` do request (default 300 000 ms, `SCHEMAS §2.1`), que já existe e não precisa de campo novo.
3. **Nada disso depende de GPU específica.** O "adaptador web de referência" é um **slot nomeado** preenchido na
   primeira medição (F1-W1) e versionado em `tests/render/benchmark/baselines/` (`BENCHMARK §5.5/§6`). Até lá, o
   gate usa os critérios relativos e marca os absolutos como **[?]**.
4. **Coerência com o que o dono já aprovou:** "falha de desempenho não muda o alvo; a resposta é baixar
   qualidade/resolução" (`ARQUITETURA §4.4`) é, literalmente, a definição da opção B.

### 1.4 Orçamento proposto (web × desktop)

Coluna "status": **gate** = entra no aceite F1; **alvo** = mede e reporta, não reprova sozinho; **[?]** = só vira
gate depois de medido e ratificado (§5).

| Item | Desktop (`BENCHMARK §5.1`) | Web v1 — proposta | Base / status |
|---|---|---|---|
| Preview — fps no canvas 1920×1080 | ≥60 (alvo) / ≥30 (gate F1) | **≥30 com escala efetiva ≥0,67; alvo 60 a 1,0** | 720p = 44,4 % dos px **[D]** · gate |
| Preview — frame time p95 | ≤16,7 ms (alvo) / ≤33,3 ms | **≤33,3 ms** na escala efetiva | pior caso desktop **[M]** · gate |
| Preview — resolução interna máxima | 1080p de canvas real | **1920×1080**, DPR do canvas fixado em **1,0** | evita orçamento dependente de tela **[P]** · gate |
| Preview — escala efetiva mínima | n/a | **0,5** (960×540); abaixo disso, `unsupported` com motivo | piso de legibilidade **[P]** · gate |
| Time-to-first-frame após sync | ≤1,0 s / ≤2,0 s | **≤2,0 s alvo / ≤3,0 s gate** | pior caso desktop **[D]** · gate |
| Sync snapshot 1 M triângulos | ≤1,5 s / ≤3,0 s | **≤3,0 s alvo / ≤6,0 s gate** (2×) | pior caso desktop **[D]** · alvo (fora do gate F1) |
| Still 4K (3840×2160, `capture`) | ≤20 s / ≤60 s | **≤120 s alvo** (2×); duro = `deadlineMs` (default 300 s) | **[D]** + `SCHEMAS §2.1` · gate F1-W4 |
| Memória de GPU do renderer (working set) | ≤512 MB / ≤1,0 GB | **≤256 MiB alvo / ≤384 MiB gate** | alinhado ao `OrcamentoVram` de 256 MiB (`SPEC-ASSETS §6.1`) **[C]** · gate |
| Memória do worker/aba (RSS) | ≤300 MB ocioso / ≤600 MB | **≤300 MiB ocioso / ≤600 MiB pico** | mesma régua do desktop **[P]** · alvo |
| Snapshot / delta / blob | 512 / 32 / 512 MiB | **192 / 16 / 192 MiB** | `CONTRATO §7.1`; `PROTOCOLO §1.7` **[C]** · gate (já contratual) |
| Still máximo | 8192 px/lado, 64 MP | **4096 px/lado, 32 MP**; acima = `unsupported` | `CONTRATO §7.1`; `SCHEMAS §2.3` **[C]** · gate |
| Custo de CPU no preview | ≤1 core / ≤2 cores | **≤1 core** (thread única); p95 de frame já inclui tudo | `ARQUITETURA §4.3` **[C]** · alvo |
| Boot do worker até primeiro frame | ≤3,0 s / ≤6,0 s | **≤3,0 s / ≤6,0 s** (mesma régua; inclui compile de WGSL) | `BENCHMARK §5.1` **[P]** · alvo |

**Regra de teto relativo [P]:** nenhum item web pode ficar **pior que 2× o pior caso desktop equivalente** sem
ratificação explícita do dono. Onde o item não tem equivalente desktop (escala interna, DPR), vale o valor absoluto
da tabela. Essa regra é o que impede a opção B de virar opção C por omissão.

**Memória — por que 256 MiB e não "o que a GPU aguentar":** o WebGPU não informa VRAM (§1.1). O número tem que ser
um teto de projeto, verificável por contador. 256 MiB é o teto que o Hestia já usa para geometria
(`packages/render/src/gpu/orcamento.ts`, `SPEC-ASSETS §6.1`) e cabe no orçamento desktop de 512 MB com folga para
alvos/passes. Estourar o teto **não** derruba a sessão: aciona o degrau de LRU/`base_mip` (`SPEC-ASSETS §3.4/§7.6`)
e o contador fica visível em `stats`.

### 1.5 Fallback quando estoura (degraus, nesta ordem)

| # | Gatilho | Ação | Visível ao usuário? | Limite |
|---|---|---|---|---|
| 1 | p95 > 33,3 ms por 30 frames consecutivos | reduz **escala interna** 1,0 → 0,75 → 0,67 → 0,5, mantendo o canvas | sim: chip "Qualidade adaptativa" + `stats.previewScale` | não desce de 0,5 |
| 2 | ainda > 33,3 ms a 0,5 | aplica preset de prévia `draft` (`SCHEMAS §3.2`: atmosfera 24 passos, 4 cascatas, sem AA) | sim: o preset exibido muda | — |
| 3 | GPU não sustenta 60 fps | trava `quality.maxFps = 30` (campo existente) para estabilizar o frame time | sim | 30 é o piso |
| 4 | still acima de 4096/32 MP | **não** reduz em silêncio: `unsupported` com detalhe | sim | `CONTRATO §7.1` |
| 5 | memória acima do teto | LRU + aumento de `base_mip`; se persistir, reduz resolução-base de textura do preset | sim (`stats.texture_bytes`) | nunca `device.lost` por escolha nossa |
| 6 | `device.lost` | 1 recriação; se falhar de novo, `render.job.error{gpu_lost}` + estado "Renderizador web (WASM)" | sim | **sem** WebGL2/CPU (`ARQUITETURA §4.1/§4.4`) |

Observações de contrato:

- Nada aqui cria campo novo em `settings`. `quality.preview`, `quality.maxFps` e `quality.temporalAA` já existem
  (`SCHEMAS §1`). A **escala efetiva** é diagnóstico do backend e vai em `stats` (aditivo, ignorado por quem não
  conhece — `PROTOCOLO §9.1`).
- A UI já expõe "Escala da prévia 50/75/100 %" (`UI §7.10`) como campo de **sessão**. Se o produto quiser
  esse controle no fio, é campo aditivo em `settings.quality` — **decisão do dono do `SCHEMAS`, não desta task**
  (registrado em §5).
- Sem "clamp silencioso" em resolução de still: o comportamento é erro claro (`CONTRATO §7.1`). Em textura a regra
  é diferente e está na §2 (downscale **anunciado**).

### 1.6 Como medir (web)

| O que | Como | Registro |
|---|---|---|
| fps e frame time | `requestAnimationFrame` + `performance.now()` no worker; média, p50, p95, p99 | `tests/render/out/benchmark/<case>_web.json` |
| Passes de GPU | `timestamp-query` **se** o adaptador tiver; senão, tempo de CPU do submit (nunca fingir timestamp) | ms/passe, opcional |
| Memória da aba | `performance.measureUserAgentSpecificMemory()` + CDP `Performance.getMetrics` | pico em preview e still |
| Memória de GPU | contadores do renderer (`texture_bytes`, `target_bytes`, `preview_bytes`) somados | pico e ponto de LRU |
| Still ponta a ponta | cronômetro `request → done`; hash do arquivo em OPFS/download | s por resolução/preset |
| Escala efetiva | `stats.previewScale` + `stats.effectivePreset` no `done`/`ready` | obrigatório em todo relatório |

Protocolo: `BENCHMARK §5.3` sem atalho (5 warm-ups, 10 runs, mediana + p95), com o registro de ambiente de
`BENCHMARK §5.5` **estendido** com: `browser`, `browserVersion`, `adapterVendor`, `adapterFeatures[]`,
`devicePixelRatio`, `canvasCss`, `effectiveScale`, `effectivePreset`. Navegadores do gate: Chrome/Edge estáveis
(Chromium) e Firefox com WebGPU habilitado; Safari fica **[?]** até haver build de referência (`ARQUITETURA §10-A3`).

### 1.7 Critério de aceite testável (F1-W)

| ID | Teste | Passa se |
|---|---|---|
| F1-W1 | `REF-praca-v1@1/S1-frontal`, canvas 1080p, `preview=balanced`, 120 s de órbita | mediana ≥30 fps **e** p95 ≤33,3 ms **e** `effectiveScale ≥0,67`, no adaptador web de referência |
| F1-W2 | abrir a view 5× (frio) | TTF p95 ≤3,0 s; nenhum `device.lost` |
| F1-W3 | 5 min de órbita | GPU working set ≤384 MiB, aba ≤600 MiB, RSS estável ±5 % (`BENCHMARK F1-P6`), `device.lost == 0` |
| F1-W4 | still 3840×2160 `capture`, `deadlineMs=300000` | `done` com arquivo em OPFS/download ≤300 s; 2 execuções no **mesmo** navegador/GPU → mesmo hash (`SCHEMAS §4`) |
| F1-W5 | forçar orçamento impossível (hook de teste: p95 alvo = 1 ms) | degraus 1→2→3 aparecem, `stats.previewScale` desce até 0,5, preset vira `draft`; **nunca** troca para WebGL2/CPU |
| F1-W6 | still 5000×3000 e 4096×4096 | 5000 px → `unsupported` com detalhe; 4096² (16,8 MP) → aceito e concluído |

F1-W4 assume que o still web usa a mesma cena/câmera/settings de referência e os mesmos limites de imagem
(`BENCHMARK §5.1`, nota web). A comparação de imagem continua par a par (Enscape × Hestia) e **não** mistura GPUs
no mesmo relatório.

### 1.8 Custo e risco

| Risco | Impacto | Mitigação |
|---|---|---|
| Adaptador web de referência "fraco demais" e o piso 720p virar gate impossível | alto (bloqueia web v1) | escolher o adaptador **na primeira medição** (F1-W1) e versioná-lo; se nenhum adaptador comum fecha 720p/30, o problema é de renderer, não de régua — reportar antes de afrouxar |
| Escala adaptativa "esconder" regressão | médio | `effectiveScale` obrigatório no relatório; gate exige ≥0,67, não média |
| Duas réguas divergirem com o tempo | médio | toda mudança em `BENCHMARK §5.1` desktop obriga revisar esta tabela (regra de teto relativo) |
| `measureUserAgentSpecificMemory` indisponível/ruidoso | baixo | usar CDP como fallback e comparar tendência, não valor absoluto |
| Still web 4K sem EXR (v1 é PNG/alpha) | baixo | fora do escopo: `ARQUITETURA §4.4` já fixa PNG/alpha no web v1 |

### 1.9 Dono e fase

**Dono:** RENDER. **Fase:** F1 (gate F1-W1…W4). O still (F1-W4) pode começar em paralelo ao raster (é o mesmo job
do `ARQUITETURA §9`, critério 9) mas só fecha com F1-W1/W3 medidos. Revisão na F4 quando o still 4K web entrar no
mesmo fluxo da galeria.

---

## 2. `D-TEXTURA-WEB` — formato, compressão e cache de textura no web

### 2.1 Contexto

| Fato | Fonte |
|---|---|
| v1 aceita **PNG/JPEG**; `image/webp` e `image/ktx2` são **v2** (allowlist de `mime`) | `CONTRATO §3.5`; `CONTRATO §6.2` (feature `ktx2` = v2) |
| Bytes ficam **fora do protocolo** (`uri` + `hash` BLAKE3); web por blob/OPFS — este último marcado "a confirmar" | `CONTRATO §3.5`, l. 327; `PROTOCOLO §1.3` |
| Cache por `texture.id + hash`; dois ids com o mesmo hash compartilham a textura de GPU | `CONTRATO §4.3` |
| v1 = PNG/JPEG + cache por hash; **KTX2 é v2** | `DESVIOS §DV-21`; `SPEC-ASSETS §6.3` (v2.1) |
| Limites (**estado anterior à decisão desta seção**, pré-F0.44): desktop 10.000 texturas / 8192 px; web 2.000 / 4096 px; cena web > limite = erro | `CONTRATO §7.1` (hoje: §7.1.1 — ver §2.5) |
| Presets pedem base de textura 512 / 2K / 4K / 8K / 4K–8K | `SCHEMAS §3.2` |
| `OrcamentoVram` hoje conta **só geometria**, teto 256 MiB | `SPEC-ASSETS §6.1` |
| KTX2+Basis reduz memória de GPU em até 4× (BC7) / 8× (BC1), estimativa da própria spec | `SPEC-ASSETS §6.3` |
| Cena de referência **não tem texturas em F1–F2**; F3 usa xadrez procedural 1 m para filtro/mip | `BENCHMARK §1.1` |

O que falta decidir: **com o que a GPU web é alimentada** (RGBA8 ou bloco comprimido), **quando** converter,
**quanto custa** decodificar, **se** o decode vai para OPFS, **qual** é o limite efetivo de lado e **o que
acontece** com textura acima dele. A `REVISAO §4` é precisa: "critério 'teste de textura web' é vago; falta
decidir bytes/OPFS × handle, orçamento de memória e o que acontece com textura > 4096/lado".

Restrições do alvo (WebGPU, não números de produto):

- Compressão de textura é **feature opcional** do adaptador: `texture-compression-bc`, `texture-compression-etc2`,
  `texture-compression-astc` (especificação WebGPU; `wgpu` expõe em `adapter.features()`). **BC não é núcleo** —
  existe no D3D12/Vulkan de desktop, mas não é garantido; ETC2/ASTC variam por plataforma. Nenhum formato comprimido
  pode ser pré-requisito.
- `rgba8unorm`/`rgba8unorm-srgb` são núcleo e filtráveis. `rgba16float` é filtrável no núcleo; `rgba32float` exige
  `float32-filterable` (não assumido) — por isso HDR no web v1 fica restrito a alvos internos, não a material.
- `maxTextureDimension2D` é consultável e pode ser **menor** que 4096; o anúncio no `hello` deve ser o **efetivo**,
  não a constante (`PROTOCOLO §2.1`; `ARQUITETURA §4.2`).
- Sem threads (`SharedArrayBuffer` não garantido, `ARQUITETURA §4.3`): decode e upload competem com o frame no
  mesmo event loop do worker.

### 2.2 Opções

**A — RGBA8 + mips na v1 (sem compressão).** PNG/JPEG → decode no worker → `rgba8unorm-srgb` (cor) ou
`rgba8unorm` (linear/normal) → mips gerados no upload → cache em memória por hash.
*Prós:* zero dependência de feature; um caminho só; casa com o contrato v1 e com `DV-21`; testável hoje; a cena de
referência nem tem textura em F1–F2 (`BENCHMARK §1.1`).
*Contras:* memória alta (4096² + mips = **85,3 MiB** **[D]**, ver §2.4); o teto de 256 MiB limita a ~12 texturas 2K
**[D]**; decode de PNG no worker custa CPU e pode atrasar o primeiro frame.

**B — KTX2 + Basis Universal já na v1.** Pré-comprimir no catálogo, transcode no load para BC7/BC1/ASTC/ETC2
conforme `adapter.features()`, com RGBA8 como último recurso.
*Prós:* melhor memória (até 4–8× segundo `SPEC-ASSETS §6.3`); tira o decode zlib do runtime.
*Contras:* exige mudar o contrato v1 (`image/ktx2` é v2), subir o transcoder para o `.wasm`, criar 4 caminhos de
formato + fallback e um modo de falha novo ("transcode failed"); nada disso é preciso para passar F1-W1…W6.

**C — Híbrido:** RGBA8 para textura de projeto (contrato intacto) + KTX2 **só** para assets do próprio Hestia
(catálogo/horizontes) e **só** quando o adaptador anunciar o formato.
*Prós:* ganha memória onde o Hestia controla o asset; não mexe no contrato do projeto.
*Contras:* dois pipelines de upload; o asset do catálogo precisa de build KTX2 e versionamento; ainda é trabalho de
v2.

### 2.3 Recomendação

**A na v1**, com **C como caminho de v2.1** e B rejeitada para a v1. Motivos:

1. **Contrato:** `image/ktx2` está declarado v2 em dois lugares (`CONTRATO §3.5` e `§6.2`) e a v1 é PNG/JPEG
   (`DV-21`). Aceitar KTX2 na v1 seria redefinir forma de dados — fora do escopo desta task e sem ganho de gate.
2. **Nenhum gate de F1 depende de compressão:** a cena de referência não tem textura em F1–F2 e F3 usa xadrez
   procedural (`BENCHMARK §1.1`). A compressão é otimização de memória para projeto grande, que é caso de **F4/v2**
   (o próprio `D-ASSETS-STREAMING` põe o caso de benchmark de textura na F4).
3. **Custo/benefício desfavorável agora:** o pipeline comprimido precisa de 4 formatos + fallback + teste de
   transcode, num alvo de thread única, para resolver um problema que só aparece com muitas texturas. O risco de
   regressão supera o ganho antes de existir medição de memória real.
4. **Gatilho objetivo para mudar** (não é "quando doer"): adotar C (e depois B) quando **qualquer** condição for
   medida e registrada:
   - (a) o working set de textura da cena de referência em `high` passar de **256 MiB** (teto de §1.4);
   - (b) o tempo de primeira abertura gasto em decode/upload passar de **25 % do orçamento de TTF** (F1-W2);
   - (c) o projeto de referência passar de **200 texturas** distintas;
   - (d) mobile/Android virar alvo de v1 (onde ETC2/ASTC são o caminho natural).
   Quando (a)–(d) disparar, a ordem é **C → B**, nunca "B direto".

### 2.4 Orçamento de memória por textura (por que 4096 dói)

Bytes de uma textura 2D com cadeia completa de mips = `w · h · 4 · 4/3` (RGBA8 + ~33 % de mips) **[D]**:

| Lado | Sem mips | Com mips (4/3) | Quantas cabem em 256 MiB |
|---:|---:|---:|---:|
| 512² | 1,0 MiB | 1,33 MiB | ~192 |
| 1024² | 4,0 MiB | 5,33 MiB | ~48 |
| 2048² | 16,0 MiB | 21,33 MiB | ~12 |
| 4096² | 64,0 MiB | **85,33 MiB** | **~3** |
| 8192² | 256,0 MiB | 341,33 MiB | 0 (acima do teto e do limite web) |

Leitura: no web, **uma** textura 4K de cor ocupa 1/3 do orçamento de 256 MiB. Um material PBR típico com
cor+normal+roughness em 2K custa **64 MiB** (3 × 21,33) **[D]** — só cabem 4 materiais texturizados. É por isso que
o teto de resolução do preset (`SCHEMAS §3.2`) importa mais no web que no desktop, e por que o degrau de memória da
§1.5 (#5) reduz `base_mip` antes de derrubar a sessão.

### 2.5 Regras de formato e upload

| Item | Regra | Base |
|---|---|---|
| Cor (albedo/emissivo) | `rgba8unorm-srgb`; amostragem decodifica sRGB→linear no hardware | `DECISOES-F0 §2` (`D-COR-GBUFFER`); `SPEC-COLOR-MANAGEMENT §7.2` |
| Normal / roughness / metalness / máscara | `rgba8unorm` (linear, sem transferência) | `CONTRATO §3.5` (`colorSpace`) |
| HDR/IBL de material | **não** na v1 web; `rgba16float` só para alvo/LUT interno | `ARQUITETURA §4.2/§4.3` |
| `rgba32float` | proibido como material (exigiria `float32-filterable`) | spec WebGPU |
| Mips | gerados no upload (box filter), cadeia completa: `floor(log2(max(w,h))) + 1` níveis | `SPEC-ASSETS §7.3` (box) |
| Anisotropia | pedir 8 (`SPEC-ASSETS §2.4`); se o backend não expuser, efetivo = 1 e **registrar em `stats`** | **[?]** no web |
| NPOT | aceito (WebGPU não exige potência de 2); mips seguem a fórmula acima | spec WebGPU |
| Formato comprimido | rejeitado na v1 (mime fora da allowlist); o código exato do erro é do `CONTRATO` | `CONTRATO §3.5` |

**Limite efetivo de lado — web [P]:**

```
efetivo = min(teto_do_preset, 4096, adapter.limits.maxTextureDimension2D)
```

- O valor vai no `hello.render.limits.maxTextureDim` (campo já existente, `PROTOCOLO §2.1`) para o host validar
  **antes** de enviar.
- `ultra`/`capture` pedem 8K (`SCHEMAS §3.2`) e no web caem para o efetivo; o preset **nominal** continua
  `ultra`/`capture`, mas o efetivo de textura é registrado em `stats` (é o "qualidade ajustada à GPU do navegador"
  de `ARQUITETURA §4.4`).

**Textura acima do efetivo — política (assimétrica e explícita):**

| Alvo | Fonte > limite | Ação | Registro |
|---|---|---|---|
| Desktop | > 8192 px | `asset_too_large` (erro) | `render.job.error`, detalhe id/dimensão/limite |
| Web | > efetivo | **downscale anunciado** para o efetivo (uma vez por hash) | `stats.textures.downscaled[] = {id, hash, from, to}` + aviso na UI ao abrir o projeto |

Por que não o mesmo comportamento: recusar a cena inteira no web por uma textura 8K tornaria o projeto
"desktop-only" — o oposto da decisão A (`ARQUITETURA §4.4`: "não há desktop-only como fallback de escopo"). O
downscale preserva o projeto; o anúncio + `stats` preservam a explicabilidade do still. **Nunca** é silencioso e
**nunca** altera o `hash` do arquivo (o hash é dos bytes, `CONTRATO §3.5`); o registro é do **efetivo** usado.

### 2.6 Decode, custo e cache

| Item | v1 | v2 |
|---|---|---|
| Onde decodifica | **worker**, nunca na main thread (`ARQUITETURA §5.3` #10) | idem |
| Caminho | `File/ArrayBuffer` → `decode` → mips → `Queue::write_texture` (`ARQUITETURA §6.3`) | idem |
| Crítico para o 1º frame? | **não**: o 1º frame usa o `color` do material como placeholder; a textura entra depois | idem |
| Ritmo | no máximo **2 uploads por frame**; frame nunca espera decode | ajustável |
| Pronto | cena de referência 100 % texturizada ≤ **2× o TTF alvo** (≤4 s) **[P]** | idem |
| Cache GPU | por `texture.id + hash`, em memória (`CONTRATO §4.3`) | idem |
| Cache de bytes | cache HTTP do browser (o `uri` é o mesmo) | — |
| Cache OPFS | **não** | `<hash>/<decoderVersion>/<formato>/<mips>`, LRU por bytes, quota via `navigator.storage.estimate()` |

Por que OPFS fica para v2: guardar RGBA8 decodificado é 3–5× o PNG e estoura quota; guardar o PNG duplica o cache
HTTP sem ganho medido; e o ganho real (abertura de projeto grande) só existe com KTX2 — que é v2.1
(`SPEC-ASSETS §6.3`, itens v2.1/v2.4). O gatilho de OPFS é o mesmo (b): tempo de abertura acima de 25 % do TTF.

**Custo de decode:** **[?]** — medir `ms` por textura em 1K/2K/4K no worker (decode + mips + upload), com a cena
de textura de F4 (`D-ASSETS-STREAMING`). O que já é critério hoje: decode **não** pode bloquear frame (F1-T1) e o
conjunto não pode estourar F1-W2.

### 2.7 Critério de aceite testável (F1-T)

| ID | Teste | Passa se |
|---|---|---|
| F1-T1 | cena web com **8** texturas 2K (cor+normal+roughness; 8 × 21,33 = 170,7 MiB **[D]**, cabendo alvos/buffers nos 256 MiB) | 8 uploads únicos; working set ≤256 MiB **sem** evicção; **0 ms** de decode na main thread (contador); 1º frame não espera textura; TTF ≤3,0 s (F1-W2) |
| F1-T2 | texturas 8192² e 9000² no projeto | web: 8192² → downscale para 4096 com entrada única em `stats.textures.downscaled` e aviso; 9000² → também downscale no web (política da §2.5). Desktop: 8192² carrega; 9000² → `asset_too_large` |
| F1-T3 | dois `texture.id` com o **mesmo** hash | `texture_uploads == 1` e `texture_cache_hits == 1` (cache por hash, `CONTRATO §4.3`) |
| F1-T4 | textura ausente no disco | preview cai para `color`, 1 aviso por hash; still → `asset_missing` (`CONTRATO §3.5`) |
| F1-T5 | textura NPOT 1000×700 | renderiza sem artefato; `mipLevelCount = 10` (`floor(log2(1000)) + 1`); sem validação de `wgpu` |
| F1-T6 | pressão: 20 texturas 2K (426 MiB **[D]**) | sem `device.lost`; `base_mip`/LRU atuam até `stats.texture_bytes` ≤256 MiB; frame p95 ≤33,3 ms (F1-W1) |
| F1-T7 | KTX2 enviado na v1 | erro de contrato com detalhe (mime fora da allowlist), sem panic; o **código exato** do erro fica com o `CONTRATO`, o teste exige rejeição determinística |

F1-T1/T3/T5 rodam no worker web; F1-T2/T4 têm a metade desktop no teste de contrato (Rust) e a metade web no
harness de F1. Nenhum teste exige imagem de referência: são contadores e erros de contrato.

### 2.8 Custo e risco

| Risco | Impacto | Mitigação |
|---|---|---|
| 4K RGBA8 derruba o orçamento de 256 MiB | alto (web lento/instável) | teto de preset + `base_mip` + downscale anunciado; medir F1-T6 |
| Downscale mascarar diferença desktop×web no still | médio | registrar `from/to` por hash em `stats`; o relatório de still web lista os downscales |
| Decode no worker competir com o frame (thread única) | médio | fila com limite de 2 uploads/frame + placeholder; medir F1-T1 |
| OPFS virar requisito cedo | baixo | explicitamente v2; gatilho (b) |
| `maxTextureDimension2D < 4096` em algum adaptador | baixo | anunciar o efetivo, não a constante; teste F1-T2 com limite forçado |

### 2.9 Dono e fase

**Dono:** ARQ (contrato e limites) com RENDER na implementação do upload. **Fase:** decisão fechada na F1 (A);
KTX2/OPFS são v2.1/v2.4 com gatilho medido. O caso de benchmark de textura é da F4 (`D-ASSETS-STREAMING`,
`DECISOES-F0 §3.1`).

---

## 3. `D-SHM-IPC` — transporte desktop entre app e sidecar (shared memory × socket × pipe)

### 3.1 Contexto

| Fato | Fonte |
|---|---|
| Controle e cena **sempre** por WebSocket; prévia desktop por **shm + IPC**; prévia web direto no canvas | `ARQUITETURA §6.4` (decisão **[P]**) |
| Desenho do canal: ring de **3 slots**, cabeçalho `HSPV` (magic/version/width/height/stride/format/colorSpace/frameId/timestampNs/flags/`writeSeq` seqlock) | `ARQUITETURA §3.8` |
| Nome `hestia-render-preview-<pid>-<nonce>`, criado pelo **app**, tamanho fixo, permissão do usuário | `ARQUITETURA §3.8` |
| *Latest-wins*: sem fila, sem ack; prévia atrasada é prévia perdida | `ARQUITETURA §3.8`; `PROTOCOLO §1.6` |
| Fallback WS binário existe e é anunciado em `welcome.render.preview = shm\|ws\|none` | `ARQUITETURA §3.8`; `PROTOCOLO §2.2` |
| WS a 1080p30 RGBA ≈ **250 MB/s** | `ARQUITETURA §6.4` |
| Custo real do caminho: **1 readback + 2 cópias + 1 upload** por frame; "zero-copy" entre processos não existe | `ARQUITETURA §6.3` |
| Riscos registrados: complexidade (A1), permissão errada (A7) | `ARQUITETURA §10` |
| Orçamento de latência input→frame: p95 ≤80 ms (alvo), ≤150 ms (pior) | `BENCHMARK §5.1` |
| Custo de CPU no preview: ≤1 core (alvo), ≤2 (pior) | `BENCHMARK §5.1` |

O que falta — e é o que a `REVISAO §4` cobra: **critério de aceite** (latência, fallback, plataformas) e a regra
explícita de **quando SHM compensa** e **quando se reverte** para WS. A `ARQUITETURA §6.4` desenha; não fecha o
"pronto".

Conta que ancora a discussão **[D]**: 1920×1080×4 B = 7,91 MiB/frame (8,29 MB); a 30 fps = **237 MiB/s**
(≈249 MB/s), a 60 fps = **474 MiB/s** (≈497 MB/s). O teto documentado do WS é ~250 MB/s (`ARQUITETURA §6.4`) — ou
seja, o WS comporta **um** preview 1080p30 e **não** comporta 1080p60 (≈2× o teto) nem 1440p60 (~844 MiB/s
≈ 885 MB/s). Isso não prova que SHM é necessária (o WS pode ser otimizado), mas mostra que o caminho de socket é o
gargalo previsível do preview desktop quando o alvo é 60 fps.

### 3.2 O que trafega (e o que nunca trafega)

| Dado | Canal | Por quê |
|---|---|---|
| Frames de prévia (RGBA8/BGRA8, 1 frame por slot) | **SHM** (desktop) | alto volume, descartável, tolera perda |
| Câmera, settings, `scene.snapshot/delta`, blobs de malha | **WebSocket** | precisa de ordem, ack, hash e auditoria |
| Progresso, erros, `stats`, logs | **WebSocket** | baixo volume, numerado |
| Still/panorama/vídeo (arquivo) | **fora dos dois** (disco/handle + hash) | `PROTOCOLO §4.1` |
| Pixels de cena/`data:image` | **nunca** (nem WS nem SHM) | `PROTOCOLO §1.1`; `ARQUITETURA §7.4` |

O SHM **não** elimina o readback: o frame nasce na GPU do sidecar, é lido para CPU, copiado para o segmento, lido
pelo app e reenviado ao canvas (`ARQUITETURA §6.3/§3.8`). O ganho vem de **enquadramento, cópia e fila** do
WebSocket, não de "zero-copy". Prometer zero-copy seria falso e está vetado (`ARQUITETURA §6.3`).

### 3.3 Opções

**A — SHM só para a prévia; cena/controle no WS (como desenhado).**
*Prós:* mantém o protocolo intacto; remove o canal de maior volume do socket; fallback WS já existe e é anunciado;
  é o desenho que o `ARQUITETURA §6.4` já escolheu.
*Contras:* complexidade média (nome, permissão, seqlock, limpeza); só funciona com sidecar na mesma máquina
  (sempre é o caso no desktop); mais um modo de falha (segmento inválido/permissão).

**B — SHM também para blobs de cena (malha).**
*Prós:* elimina a cópia do snapshot de 1 M triângulos (que tem orçamento de 1,5 s/3,0 s, `BENCHMARK §5.1`).
*Contras:* muda o contrato do blob (o manifesto teria que referenciar um segmento, hoje `blobId` + chunks,
  `PROTOCOLO §1.4/§1.5`); dois canais para o mesmo dado; `ack`/hash teriam que ser redefinidos. É mudança de
  protocolo, não otimização local.

**C — Sem SHM: prévia por WS binário (`kind=2`, `ARQUITETURA §6.5`).**
*Prós:* um caminho só; depuração trivial; nenhuma permissão de SO.
*Contras:* joga 237–474 MiB/s no socket; o teto de ~250 MB/s fica colado no requisito; perde o *latest-wins* barato
  (o WS tem framing e backpressure próprios).

> **Pipe (named pipe / Unix socket) é variante de C**, não uma quarta opção: é *stream* como o WS, sem enquadramento
> JSON, mas ainda paga cópia e serialização no SO; não muda a conta de 237 MiB/s e não tem canal de anúncio no
> `welcome`. Se o spike quiser comparar, entra como **C2** no mesmo benchmark, com o mesmo critério de F1-S2.

### 3.4 Recomendação

**A**, com uma **regra de decisão medida** no spike do início da F1 (`ARQUITETURA §10-A1`):

- **Manter SHM** se, no benchmark A×C (mesma máquina, 1080p, 120 frames), `p95` de entrega do frame
  (`readback → presente no canvas`) for **≤ 0,75 × o p95 do WS** (≥25 % melhor) **e** o custo de CPU do **mecanismo**
  for **≤ 0,25 core** (o **pipeline total** de prévia tem orçamento separado de **≤1,0 core**, incluindo as cópias
  obrigatórias; leitura ratificada em 2026-11-21, `DV-68`).
- **Reverter para C** se SHM não atingir os 25 % **ou** se o spike produzir um defeito bloqueante de classe
  "frame rasgado", "segmento órfão" ou "permissão negada" sem correção simples. Reverter é barato: o `welcome` já
  anuncia `preview: "ws"` e a UI não muda.
- **B fica fora da v1.** Só entra como estudo de v2 se o sync de cena estourar o pior caso (`>3,0 s`) com ≥30 % do
  tempo em cópia de socket **e** blob >192 MiB (limite web, `CONTRATO §7.1`) — e aí é mudança de protocolo, com
  negociação de versão (`PROTOCOLO §9`).

Justificativa curta: o único número que importa é entrega ponta a ponta. O SHM pode ganhar mesmo sem eliminar
cópias, porque o WS paga enquadramento, buffer e *backpressure* — mas só a medição decide. A regra acima impede
tanto "SHM por dogma" quanto "WS por preguiça".

### 3.5 Ciclo de vida e formato (o que a decisão acrescenta ao `ARQUITETURA §3.8`)

Não se redefine o cabeçalho: valem `magic "HSPV"`, `version`, `width`, `height`, `stride`, `format`, `colorSpace`,
`frameId`, `timestampNs`, `flags` e `writeSeq` do `ARQUITETURA §3.8`. O que esta decisão fecha:

1. **Criação (app, antes do spawn).** O app calcula o tamanho para a prévia máxima da sessão (1080p):
   `3 × (1920 × 1080 × 4) + 3 × header` = **23,7 MiB + headers** **[D]**. Tamanho **fixo** por sessão; mudar a
   resolução da prévia exige segmento novo (v1: restart do sidecar; redimensionar a quente é **v2**).
2. **Stride alinhado a 256.** `stride = ceil(width × 4 / 256) × 256` **[D]**, para o consumidor poder usar
   `copyBufferToTexture` (que exige `bytesPerRow` múltiplo de 256) além de `writeTexture`. O `stride` já está no
   cabeçalho; 1920×4 = 7680 = 30 × 256 (sem padding), 1366×4 = 5464 → 5632.
3. **Passagem do nome.** Nome vai ao sidecar por **variável de ambiente** (`HESTIA_PREVIEW_SHM`), **nunca** por
   `argv` — `argv` é visível em `ps` e a regra de segredo em `argv` já vale para o token (`ARQUITETURA §7.2` #4).
   O nome carrega `pid` + `nonce` de 128 bits (`ARQUITETURA §3.8`) e **não** é dado de protocolo: o backend recusa
   qualquer nome que não seja o esperado (nada de nome vindo de mensagem).
4. **Attach e unlink.** O app cria; o sidecar abre e valida tamanho/magic/versão **antes** de mapear; o
   **escritor (sidecar)** dá `unlink` no nome após o **primeiro frame publicado** (POSIX mantém o mapeamento
   válido). Dono decidido na revisão F1.9 (MÉDIO-1): o `DV-37` permite que o sidecar crie o segmento, e nesse
   caminho só ele sabe que o 1º frame existiu; o app que criou apenas mantém o handle. O leitor precisa anexar
   antes do primeiro `publish` (o supervisor garante a ordem); attach tardio por nome é recusado por desenho. Não
   há mensagem nova de protocolo: o sinal de attach é o primeiro frame com `frameId` válido, e o canal de
   supervisão por `stdout` já existe (`ARQUITETURA §3.3`). Resultado: não fica segmento órfão em `/dev/shm`, mesmo
   com crash (Windows: o named mapping morre com o último handle).
5. **Publicação.** Escritor: `writeSeq` ímpar → barreira `Release` → escreve pixels/header → barreira `Release` →
   `writeSeq` par (a barreira fica **antes** do marcador par; em aarch64 sem ela o leitor poderia ver o par antes
   dos pixels). Leitor: lê `writeSeq` antes/depois com `fence(Acquire)` nas duas pontas, descarta se ímpar ou
   mudou (seqlock); usa o **último** `frameId`, ignora os intermediários. Frame **perdido** (duas passadas
   rasgadas) incrementa `preview_tearing`; passada rasgada recuperada incrementa `preview_torn_attempts` — os
   dois são expostos no `stats` do leitor e nenhum derruba a sessão.
6. **Teardown.** Fechar a view ou o sidecar encerra a escrita; o app fecha os handles; o supervisor (`ARQUITETURA
   §3.7`) garante que o sidecar não sobrevive à sessão. Sem `Drop` implícito: a limpeza é o unlink do passo 4.
7. **Security.** Permissão `0600`/DACL só-dono; tamanho conferido contra o esperado (rejeita antes do `mmap`);
   `stride == ceil(w×4/256)×256`; `w×h` dentro do limite de 1080p; `format ∈ {RGBA8, BGRA8}`; `colorSpace ∈
   {srgb, linear}`. Segmento inválido = fallback WS + `stats.preview_fallback = "shm_invalid"`. Nunca abrir
   segmento de outro usuário/processo (`ARQUITETURA §10-A7`).
8. **Fallback (gatilhos explícitos).** `welcome` anuncia `shm`; vira `ws` se: criação falhar; o **primeiro frame**
   não for publicado em **2 s**; header/tamanho divergir; **≥3 frames rasgados em 5 s**; ou `HESTIA_PREVIEW=ws`
   (debug). `none` é headless. O caminho escolhido é sempre visível (`welcome.render.preview` + `stats`).

### 3.6 Critério de aceite testável (F1-S)

| ID | Teste | Passa se |
|---|---|---|
| F1-S1 | preview 1080p, 10 min orbitando | `preview_tearing == 0`; nenhum frame servido com idade >2 frames; RSS/VRAM estáveis ±5 % (`BENCHMARK F1-P6`) |
| F1-S2 | benchmark SHM × WS (mesma máquina, mesmo caso, 120 frames, 5 warm-ups) | SHM `p95` de entrega **≤ 0,75 ×** WS `p95`; CPU do **mecanismo** ≤ 0,25 core e **pipeline total** ≤1,0 core; MB/s registrado — senão a decisão reverte para C |
| F1-S3 | preview = `shm` | **0 byte** de pixel de prévia no WebSocket (`ws_preview_bytes == 0`), verificado por contador e por inspeção do fio |
| F1-S4 | fechar a view e matar o sidecar com `SIGKILL` durante o preview | nenhum `hestia-render-preview-*` remanescente (Linux) / handle 0 (Windows); reabrir cria nome novo e funciona |
| F1-S5 | apontar o sidecar para um segmento de tamanho errado e para um nome fora do padrão | rejeita **antes** do `mmap`, cai para WS, `stats.preview_fallback = "shm_invalid"`, sem panic |
| F1-S6 | sync de 1 M triângulos com preview SHM ligado | sync ≤3,0 s (pior caso `BENCHMARK §5.1`) — prova que a prévia não roubou o caminho de controle |
| F1-S7 | `HESTIA_PREVIEW=ws` | mesmo frame entregue (byte-a-byte, é o mesmo readback), só o transporte muda; UI não muda de estado |
| F1-S8 | latência adicionada pelo canal | ≤ **8 ms** p95 (**10 %** do orçamento de 80 ms de input→frame, `BENCHMARK §5.1`) **[D]** |

F1-S2 é o teste que **fecha a decisão**: se falhar, o resultado não é "ajustar o número", é adotar a opção C e
registrar o motivo em `DESVIOS`.

### 3.7 Como medir

- Marcas de tempo nos dois lados: `timestampNs` no cabeçalho do slot (escrita) e `performance.now()` no consumidor
  (leitura + presente). Reportar `p50/p95/p99` de entrega, não só média.
- 5 warm-ups descartados, 10 runs, 120 frames por run (`BENCHMARK §5.3`); mesmo preset e resolução; registro de
  ambiente de `BENCHMARK §5.5` (+ `transport: shm|ws`, `slots`, `stride`, `previewScale`).
- Comparação A×C no **mesmo build** e na mesma máquina; nunca comparar SHM de uma máquina com WS de outra.
- Custo de CPU: medir o processo do app **e** o sidecar; o **mecanismo** do canal ≤0,25 core e o **pipeline total** de prévia ≤1,0 core (`DV-68`, ratificado em 2026-11-21).
- Saída em `tests/render/out/benchmark/<case>_preview_shm.json` e `_preview_ws.json` (`BENCHMARK §6`).

### 3.8 Custo e risco

| Risco | Impacto | Mitigação |
|---|---|---|
| Frame rasgado lido pelo consumidor | alto (artefato visual) | seqlock + validação antes/depois; contador `preview_tearing`; F1-S1 |
| Segmento órfão após crash | médio (lixo em `/dev/shm`) | unlink após attach; F1-S4 |
| Permissão frouxa (outro usuário lê a cena) | alto (segurança) | `0600`/DACL dono; nonce 128 bits; F1-S5 |
| Complexidade atrasa a F1 | alto (`ARQUITETURA §10-A1`) | spike curto no início; fallback WS pronto; regra de reversão |
| Windows: antivírus/ACL bloqueiam o mapping | médio | testar cedo no Win; fallback WS anunciado |
| `stride` errado quebra o upload | médio | padding 256 + teste unitário de `ceil` (1366, 1920, 1000) |

### 3.9 Dono e fase

**Dono:** ARQ (transporte e segurança) com o dono do app no lado Tauri. **Fase:** protótipo no **início da F1**
(spike de 1–2 dias), decisão ratificada no meio da F1 com F1-S2 medido; o resto do aceite (S1, S3–S8) fecha junto
com o preview. B é estudo de v2, não tarefa.

---

## 4. Entradas para o gate

### 4.1 Texto pronto para o dono ratificar

> **Ratificação `D-WEB-BUDGETS` = B.** O alvo web tem orçamento **próprio**, medido separadamente
> (`BENCHMARK §5.1`, nota web), normalizado por pixels: canvas de prévia 1920×1080, escala interna adaptativa em
> `[0,5; 1,0]`, **gate ≥30 fps com escala ≥0,67** e p95 ≤33,3 ms; alvo 60 fps a 1,0. Still e sync têm **teto de 2×
> o pior caso desktop** (still 4K ≤120 s alvo; duro = `deadlineMs`), still até 4096 px/32 MP. Memória autoimposta
> (≤256 MiB alvo / ≤384 MiB gate de working set; ≤600 MiB de aba), porque o WebGPU não informa VRAM. Quando estoura:
> escala → preset `draft` → `maxFps=30` → erro claro; **nunca** WebGL2/CPU. Critério: `§1.7` (F1-W1…W6).
>
> **Ratificação `D-TEXTURA-WEB` = A na v1.** Textura web é **RGBA8 + mips** (`rgba8unorm-srgb` em cor,
> `rgba8unorm` em linear/normal), PNG/JPEG, decode no worker, cache por `texture.id + hash` em memória; **sem**
> KTX2/BC/ASTC/ETC2 e **sem** OPFS na v1. Limite efetivo = `min(teto do preset, 4096, maxTextureDimension2D)`,
> anunciado no `hello`; textura acima do efetivo sofre **downscale anunciado** (web) e é registrada em `stats`;
> desktop acima de 8192 continua `asset_too_large`. KTX2/Basis + OPFS são v2.1/v2.4, com gatilho objetivo medido
> (working set >256 MiB, decode >25 % do TTF, >200 texturas, ou mobile na v1). Critério: `§2.7` (F1-T1…T7).
>
> **Ratificação `D-SHM-IPC` = A.** Shared memory transporta **só frames de prévia** no desktop; cena, câmera,
> settings, jobs e logs continuam no WebSocket. Ring de 3 slots e cabeçalho do `ARQUITETURA §3.8`, com nome por
> env (nunca `argv`), `0600`/DACL dono, `stride` múltiplo de 256, seqlock e *latest-wins*. Fallback WS anunciado no
> `welcome` (`preview: "shm"|"ws"|"none"`), com gatilhos explícitos. A decisão **se mantém medida**: fica SHM se
> p95 de entrega ≤0,75× o do WS, CPU do **mecanismo** ≤0,25 core e **pipeline total** ≤1,0 core; senão reverte para WS. Critério: `§3.6` (F1-S1…S8).

### 4.2 O que a ratificação autoriza (e o que não autoriza)

| ID | Autoriza | **Não** autoriza |
|---|---|---|
| `D-WEB-BUDGETS` | medir e gatear o web com a régua de `§1.4`; UI mostrar escala adaptativa; preset cair para `draft` | mudar `BENCHMARK §5.1` desktop; prometer 60 fps no web; trocar WebGPU por WebGL2/CPU |
| `D-TEXTURA-WEB` | aceitar PNG/JPEG, decodificar em RGBA8, downscalar acima do efetivo com registro | aceitar `image/ktx2` na v1; alterar `hash`/`mime` do contrato; criar cache OPFS na v1 |
| `D-SHM-IPC` | criar segmento, mapear, publicar prévia, reverter para WS | transportar cena/pixels de still pelo SHM; mudar mensagens do protocolo 1.2; abrir segmento fora do padrão |

### 4.3 Diff proposto em `DECISOES-F0.md` (não aplicado nesta task)

Como a F0.28 é dona da propagação em `DECISOES`, o diff abaixo é **entrada**, não edição:

| Onde | Hoje | Proposta |
|---|---|---|
| `DECISOES-F0 §1` (`D-TEXTURA-WEB`) | status `ADIADA (F1)`; critério "teste de textura web" | status **`FECHADA (v1 = RGBA8; KTX2 v2.1)`**; critério **`DECISOES-TECNICAS-F1 §2.7` (F1-T1…T7)** |
| `DECISOES-F0 §3` (`D-SHM-IPC`) | `F1 (protótipo)`; sem critério | **`FECHADA (ratificar)`**; dono ARQ; critério **`§3.6` (F1-S1…S8)**; regra de reversão em `§3.4` |
| `DECISOES-F0 §3` (`D-WEB-BUDGETS`) | `F1`; "orçamentos web" | **`FECHADA (ratificar)`**; dono RENDER; critério **`§1.7` (F1-W1…W6)** |
| `REVISAO-FINAL-F0 §4` e `§5.4` | três decisões "sem critério"; web still bloqueado | remover as três da lista de bloqueio **após** a ratificação; `§5.4` passa a apontar `DECISOES-TECNICAS-F1 §1.7/§2.7` |

> Referência por **ID/seção**, não por linha: a F0.28 está propagando `DECISOES-F0` em paralelo e as linhas mudam.

> Enquanto o diff não for aplicado, este documento é a **fonte do critério**; o `DECISOES-F0` continua sendo o
> registro único de status.

### 4.4 Entradas propostas para `BENCHMARK.md` (F0.28 aplica)

1. **`§5.1`**: acrescentar a tabela web de `§1.4` (ou uma nota remetendo a ela), mantendo a regra "medido separado,
   não substitui desktop" que já está na nota atual.
2. **`§5.5`**: estender o registro com `browser`, `browserVersion`, `adapterVendor`, `adapterFeatures[]`,
   `devicePixelRatio`, `canvasCss`, `effectiveScale`, `effectivePreset`, `transport` (`shm|ws`).
3. **`§7` (F1)**: acrescentar `F1-W1…W6` (`§1.7`) e `F1-S1…S8` (`§3.6`); marcar que números `[?]` **não** entram no
   gate antes da medição.
4. **`§6`**: `tests/render/benchmark/baselines/` passa a aceitar `<browser>-<adapter>.json` além das baselines de
   desktop.
5. **`§9`**: checklist de F1 ganha "web: F1-W1/W3 medidos no adaptador de referência; F1-W4 verde".
6. **`§7` (F4)**: caso de textura (`F4-TX`) apontando para `D-ASSETS-STREAMING`/`SPEC-ASSETS §7.8`.

### 4.5 Entradas propostas para `PROTOCOLO`/`SCHEMAS` (aditivas; dono aplica)

| Item | Proposta | Por quê é aditivo |
|---|---|---|
| `stats` de prévia | `previewScale`, `effectivePreset`, `texture_bytes`, `texture_uploads`, `preview_tearing`, `preview_fallback`, `textures.downscaled[]` | `stats` é diagnóstico e campo novo é ignorado por quem não conhece (`PROTOCOLO §9.1`) |
| Aviso de downscale por job | **não** criar campo agora; se o produto exigir, `done.warnings[]` é aditivo e fica com o dono do `SCHEMAS` | evita inventar forma de dados nesta task |
| `settings.quality.previewScale` | **não** criar; a escala efetiva é do backend e a UI já tem `previewScale` de sessão (`UI §7.10`) | mudança de `SCHEMAS` não é escopo da F0.30 |
| Mensagem nova de SHM | **nenhuma**; o attach é o primeiro frame e o canal de supervisão já existe (`ARQUITETURA §3.3`) | protocolo 1.2 fica intacto |

---

## 5. Lacunas `[?]` que dependem de medição real

Nenhuma linha abaixo pode virar gate antes de medida e ratificada; enquanto isso, o gate usa apenas os critérios
relativos/contratuais das §1.7, §2.7 e §3.6.

| ID | Lacuna | Por que depende de medição | Como medir | Dono |
|---|---|---|---|---|
| `L-W1` | Qual é o **adaptador web de referência** (e o navegador) | não há número de GPU web no projeto; a régua precisa de sujeito | primeira execução de F1-W1; nomear `web-ref-1` em `baselines/` | RENDER |
| `L-W2` | Headroom real de 1080p60 no web | depende de driver/browser; o alvo 60 é aspiração | F1-W1 a 1,0 de escala, 10 runs | RENDER |
| `L-W3` | Tempo de still 4K web (alvo 120 s) | `wasm32` + thread única + encode PNG no browser | F1-W4, 3 resoluções | RENDER |
| `L-W4` | Memória de aba confiável | `measureUserAgentSpecificMemory` é ruidoso e não universal | comparar com CDP; 5 runs | RENDER |
| `L-W5` | Custo de decode/mips/upload por textura (1K/2K/4K) | nenhum número no repositório | worker bench; F4-TX | RENDER |
| `L-W6` | Matriz de features do adaptador (`texture-compression-bc/astc/etc2`, `maxTextureDimension2D`, `maxAnisotropy`) | varia por SO/navegador/GPU; decide se C/B é viável | `adapter.features()`/`limits` em Chrome/Edge/Firefox; planilha no relatório | ARQ |
| `L-W7` | Se `maxTextureDimension2D < 4096` aparece em algum alvo real | só a matriz responde | idem L-W6 | ARQ |
| `L-S1` | Ganho real SHM × WS (p95 de entrega, CPU, MB/s) | é a própria regra de manutenção da decisão | F1-S2 | ARQ |
| `L-S2` | Custo do readback+cópias a 1080p e 1440p | `ARQUITETURA §6.3` só descreve, não mede | F1-S2/S8; 1080p e 1440p | ARQ |
| `L-S3` | Comportamento do named mapping no Windows (ACL/antivírus) | não há Windows neste ambiente | spike no Win, cedo | ARQ |
| `L-S4` | Latência adicionada de 8 ms (10 % de 80 ms) é atingível | derivada de orçamento, não medida | F1-S8 | ARQ |
| `L-C1` | Se `previewScale` precisa ir para `settings` | é decisão de produto/forma de dados | discutir com o dono do `SCHEMAS` após F1-W5 | UI/ARQ |
| `L-C2` | Se o aviso de downscale precisa de `done.warnings[]` | depende de UX e de auditoria de still | F1-T2 + revisão de UI | UI/ARQ |
| `L-C3` | Status do WebGPU no Safari como alvo | fora do conjunto testado hoje | smoke manual quando houver build | ARQ |

---

## 6. Rastreabilidade e pronto

### 6.1 Quem consome este documento

| Consumidor | O que usa | Seção |
|---|---|---|
| `BENCHMARK §5.1/§5.5/§6/§7/§9` | tabela web, registro de ambiente, baselines, casos F1-W/F1-S | §1.4, §1.6, §3.6, §4.4 |
| `ARQUITETURA §4.3/§4.4/§6.4/§10` | régua web, política de textura, regra de manter/reverter SHM | §1, §2, §3.4 |
| `CONTRATO §3.5/§4.3/§7.1` | downscale anunciado vs `asset_too_large`, cache por hash, limite efetivo | §2.5, §2.6 |
| `PROTOCOLO §2.1/§2.2/§9.1` | `limits.maxTextureDim` efetivo, `preview` anunciado, `stats` aditivo | §1.4, §2.5, §3.5, §4.5 |
| `SPEC-ASSETS §6.3/§7.3/§7.8` | v1 RGBA8, mips no upload, gatilho KTX2/OPFS | §2.3, §2.6 |
| `UI §7.10` | escala de prévia, aviso de qualidade adaptativa/downscale | §1.5, §2.5 |
| `FLUXO §3` | prévia pausada em job, canal `shm\|ws\|none` | §3.2, §3.5 |
| `REVISAO-FINAL-F0 §4/§5.4` | fecha as três decisões sem critério | §4.1, §4.3 |

### 6.2 Critério de pronto deste documento

- [x] Cada uma das três decisões tem contexto, opções A/B/C, recomendação, custo/risco, dono, fase e critério
      **testável** com ID.
- [x] Todo número tem fonte (`BENCHMARK §…`, `ARQUITETURA §…`, `CONTRATO §…`, `SCHEMAS §…`) ou conta explícita
      marcada **[D]**; o que não tem, está em **[?]** (§5).
- [x] Nenhuma forma de dados canônica foi redefinida; `SCHEMAS`, presets e `CONTRATO` são citados, não alterados.
- [x] Existe texto de ratificação (§4.1) e diff proposto, sem aplicar (§4.3).
- [x] Existe lista de lacunas que dependem de medição real (§5), sem transformá-las em gate prematuro.
- [ ] **Ratificação do dono** (§4.1) — pendente por definição.
- [ ] **Aplicação do diff** em `DECISOES-F0` e das entradas em `BENCHMARK` — dono/F0.28, fora desta task.

### 6.3 O que este documento **não** fecha

`D-FPS`, `D-CORES-STATUS`, `D-AJUDA` (UI, F1), `D-ESCOPO-TERRENO` e `D-APROVACAO-SPECS` (dono), `D-ASSETS-STREAMING`
(F0.24) e a integração de câmera/lente no `SCHEMAS` (F4). Continuam exatamente como estão em `DECISOES-F0` e
`REVISAO-FINAL-F0 §4`.



