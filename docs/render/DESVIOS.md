# Desvios conscientes — Hestia × Enscape × plano (F0.22)

**Task:** F0.22 · **Data:** 2026-11-21 · **Branch:** `feat/render-enscape-like`
**Papel:** registrar, em um só lugar, o que o Hestia faz **diferente de propósito** do Enscape ou do plano original,
com motivo, dono e fase. Um desvio sem entrada aqui é dívida não declarada.

**Regra:** nada de código, shader, LUT, textura ou binário do Enscape. Desvio é decisão de produto/arquitetura,
não cópia parcial.

---

## 1. Desvios de escopo (produto)

| ID | Desvio | Por que | Fase | Dono |
|---|---|---|---|---|
| `DV-01` | **Sem grama/água na v1** (só terreno) | sem campos no contrato, sem gate e fora da cena de benchmark; C17 | v2/F6 | DONO |
| `DV-02` | **Sem GI/ReSTIR/path tracing na v1** | custo e escopo; ambiente = IBL + GTAO + bent normal | v2/F6 | RENDER |
| `DV-03` | **Sem FXAA na v1** | TAA cobre a prévia; FXAA é fallback de v2 | v2 | RENDER |
| `DV-04` | **Sem camadas EXR/IDs na v1** | contrato aceito, implementação v2; v1 recusa | v2 | ARQ |
| `DV-05` | **Panorama/vídeo fora da v1** | contrato 1.2 completo, produto F5 | F5 | RENDER |
| `DV-06` | **Walk/colisão, material editável, presets de usuário** | decisões de produto já congeladas | v2 | DONO |
| `DV-07` | **Sem luz artificial na v1** | o modelo do Hestia ainda não tem luminárias | v2 | DONO |

## 2. Desvios técnicos (imagem e dados)

| ID | Desvio | Enscape | Hestia | Motivo | Fase |
|---|---|---|---|---|---|
| `DV-10` | **Working space e escala HDR** | linear em `radiance/30,6` | **linear-sRGB, 1.0 = 1 cd/m²** | evitar calibração arbitrária; simplifica exposição | v1 |
| `DV-11` | **GBuffer** | albedo sRGB em word0, decode `pow(2.2)` | `Rgba8Unorm` com albedo sRGB, decode **EOTF exata**, tint em linear | correta e uma vez; C09 | v1 |
| `DV-12` | **CSM** | 4 cascatas + mapa global | **4 cascatas**, sem mapa global na v1 | orçamento e simplicidade | v1 |
| `DV-13` | **PCSS** | 4/8 taps por `QUALITY_MODE` | **4+4 a 8+8** por preset, 1024²–4096² | qualidade por preset; C06 | v1 |
| `DV-14` | **Nuvens e céu** | passos por modo (80/120/220) | passos por preset (24–160) | orçamento interativo vs still | v1 |
| `DV-15` | **Tonemap** | ACES Hill com tweaks e `/30,6` | **ACES Hill**, mesma curva, sem `/30,6` | manter look, remover escala opaca | v1 |
| `DV-16` | **Exposição** | histograma + `1/(1,2·2^EV)` | mesma família; no still **auto off ou EV congelado** | determinismo; C10 | v1 |
| `DV-17` | **IBL** | cubemap 7 mips + GGX | cubemap pré-filtrado equivalente, **sem SH** | comportamento, não implementação | v1 |
| `DV-18` | **Ordem de pós** | bloom → sharpen → tonemap | **bloom → sharpen → tonemap** em v1 e v2 | consistência; C14 | v1 |
| `DV-19` | **Cor do horizonte/placa** | 8 assets + placa | **8 assets + `off`**, sem placa panorâmica na v1 | escopo; C19 | v1 |
| `DV-20` | **Terreno** | TIN + grama + água | TIN + material composto (v1); grama/água v2 | DV-01 | v1/v2 |
| `DV-21` | **Texturas** | array/streaming proprietário | PNG/JPEG + cache por hash; KTX2 v2 | simplicidade e licença | v1 |
| `DV-22` | **Denoise** | NRD | denoiser próprio (SVGF/à-trous) na v2 | não linkar NRD | v2/F6 |

## 3. Desvios de protocolo/forma

| ID | Desvio | Antes (rascunho) | Agora | Motivo | Fase |
|---|---|---|---|---|---|
| `DV-30` | **`output` singular / `outputs[]` plural** | quatro formas concorrentes | pedido `output`, resposta `outputs[]` | C03/C04 | v1 |
| `DV-31` | **Settings camelCase no fio** | mistura camelCase/snake_case | camelCase no fio, snake_case interno | paridade TS/Rust; C22 | v1 |
| `DV-32` | **Cinco presets** | 3/4/5 valores por documento | `draft/medium/high/ultra/capture` | C05 | v1 |
| `DV-33` | **`queued` transitório** | fase só v2 | admissão na v1, sem fila | máquina de estados estável | v1 |
| `DV-34` | **`accepted` opcional** | mensagem própria | opcional; progresso implica aceite | compatibilidade | v1 |
| `DV-35` | **Settings completo (replace)** | patch | replace na v1; patch v2 | evita merge ambíguo | v1 |
| `DV-36` | **`layers` vazio na v1** | “contrato 1.2, UI desabilita” | backend **recusa** não vazio | C16 | v1 |

## 4. Desvios de governança

| ID | Desvio | Antes | Agora | Fase |
|---|---|---|---|---|
| `DV-40` | **Benchmark protocol** | request com `scenePath/atmosphere/quality` | pins + `settings` + `output` 1.2 | v1 |
| `DV-41` | **Gate de imagem** | SSIM vs Enscape **[O]** em F2/F3 | gate local **[O]**; paridade **[P]** | v1 |
| `DV-42` | **`r_captureOriginalRes`** | 0 e 1 em documentos diferentes | **0** sempre | v1 |
| `DV-43` | **Cena de referência** | `ref-praca.hip` | `REF-praca-v1.json` | v1 |
| `DV-44` | **Orçamento de atmosfera** | 6 ou 7 ms | por preset; gate F3 em `high` = 6 ms | v1 |
| `DV-45` | **F0.16 órfã** | não citada | normativa e citada por UI/FLUXO/PROTOCOLO/BENCHMARK/PLANO | F0 |

---

## 5. Como registrar um novo desvio

1. Abrir linha com ID `DV-NN` (não reutilizar).
2. Preencher **Hestia × referência × motivo × fase × dono**.
3. Se o desvio muda forma de dados, atualizar `SCHEMAS.md` e as fixtures **antes** do código.
4. Se o desvio é temporário, indicar a fase de convergência; se é permanente, dizer “permanente”.
5. Citar o `Cxx`/decisão que o autoriza, quando houver.

> Desvio não é licença para “quase implementar”: ou está aqui com dono/fase, ou é bug.
