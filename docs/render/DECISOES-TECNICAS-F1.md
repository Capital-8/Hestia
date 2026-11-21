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
| **[M]** | **medido** e registrado; a fonte é citada (`BENCHMARK §…`, `ARQUITETURA §…`) |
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
   desktop fecha 16,7 ms a 1080p (`BENCHMARK §5.1`), o mesmo custo/pixel a 720p custa ~7,4 ms **[D]** — folga de
   ~4,5× sobre o pior caso de 33,3 ms. O piso 720p não é "generoso": é o ponto em que o web ainda tem margem para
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
| Sync snapshot 1 M triângulos | ≤1,5 s / ≤3,0 s | **≤3,0 s alvo / ≤6,0 s gate** (2×) | pior caso desktop **[D]** · alvo |
| Still 4K (3840×2160, `capture`) | ≤20 s / ≤60 s | **≤120 s alvo** (2×); duro = `deadlineMs` (default 300 s) | **[D]** + `SCHEMAS §2.1` · gate |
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
alvos/passes. Estourar o teto **não** derruba a sessão: aciona o degrau de LRU/`base_mip` (SPEC-ASSETS §3.4) e o
contador fica visível em `stats`.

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
  (`SCHEMAS §1`, l. 179–186). A **escala efetiva** é diagnóstico do backend e vai em `stats` (aditivo, ignorado por
  quem não conhece — `PROTOCOLO §9.1`).
- A UI já expõe "Escala da prévia 50/75/100 %" (`UI §7.11`, l. 590) como campo de **sessão**. Se o produto quiser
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

<!-- F0.30:CONTINUA -->
