# F0.6 — Plano de benchmark e referência (render estilo Enscape)

**Task:** F0.6 · **Data:** 2026-11-20 · **Branch:** `feat/render-enscape-like`
**Escopo:** apenas este documento. Nenhum script, código de produção ou asset é criado por esta task.
**Documentos irmãos:** `PLANO-EXECUCAO.md` (fases/portões), `enscape-like/INVENTARIO.md` (CVars e passes),
`enscape-like/SPEC-CENA-E-CAPTURA.md` (captura no Enscape), `SCHEMAS.md` §5/§6 (forma do `case.json` e do request),
`enscape-like/SPEC-QUALIDADE-PRESETS.md` (F0.16 — presets e orçamento por preset), `enscape-like/SPEC-ATMOSFERA-V2.md`
+ `enscape-like/SPEC-ATMOSFERA-V2-COMPLEMENTO.md` (matriz e métricas de atmosfera; a `SPEC-ATMOSFERA` v1 é
**histórica** e não é fonte deste documento).
**Regra de material:** nada de shaders, LUTs, texturas, código ou binários do Enscape. As *capturas de referência*
são imagens geradas pelo próprio Enscape em máquina do projeto, usadas **somente** para comparação numérica;
ver §6 (o que é commitado) e §8 (risco legal/operacional).

Legenda de status: **[O]** obrigatório no portão **local** da fase (golden interno, Linux) · **[P]** paridade com o
Enscape (Windows, pós-F4; **não** bloqueia F1–F4) · **[R]** recomendado (relatório) · **[F]** futuro (v2).

---

## 0. Princípios

1. **Comparar é comparar o mesmo:** mesma cena, mesma câmera, mesmo sol, mesma resolução, mesmo OETF, sem UI,
   dos dois lados. Qualquer desses parâmetros divergente invalida a métrica.
2. **Referência é versionada; saída é descartável.** A cena e os metadados das capturas vivem no git; os PNG/EXR
   gerados (nossos e do Enscape) são regeneráveis e ficam fora do git (§6).
3. **Métrica automática + olho humano.** Nenhum gate é só visual; nenhuma fase fecha só com número (§4.4).
4. **Determinismo antes de precisão.** Um still que não se repete não é comparável (§3.3).
5. **Uma GPU de referência por fase.** Números de performance só valem com o par (GPU, driver, versão do
   Hestia) registrado (§5.5).

---

## 1. Cena(s) de referência

### 1.1 Cena base `REF-praca-v1` (todas as fases)

Geometria procedural fixa, gerada por código próprio (sem import de CAD, sem assets do Enscape):

| Elemento | Especificação |
|---|---|
| Piso | 60 × 60 m, albedo difuso 0,25, roughness 0,8, metal 0 |
| Cubo | 10 × 10 × 10 m, centro em (0, 5, 5), albedo 0,5, roughness 0,6 |
| Esfera | r = 2 m, centro em (8, 0, 2), albedo 0,5, roughness 0,25, metal 0 (referência especular) |
| Parede | 20 × 6 m, albedo 0,5, roughness 0,9, em z = −15 (recebe sombra longa) |
| Cilindro | r = 1 m, h = 8 m, em (−10, 0, 4), albedo 0,5 (sombra fina/contorno) |
| Luz artificial | **nenhuma** em F1–F3; 1 point light 1000 lm em (5, 3, 4) só nos casos F2-L |
| Vegetação/água | ausente em F1–F4 |

Materiais: apenas quatro BRDFs (difuso liso, difuso áspero, especular médio, metálico 1.0 opcional em F2).
Nada de texturas em F1–F2; em F3 texturas procedurais próprias (xadrez 1 m) para medir filtro/mip.

### 1.2 Câmera (fixa por shot)

| Campo | Valor padrão |
|---|---|
| Altura do olho | 1,60 m |
| Alvo | centro do cubo (0, 5, 5) |
| FOV vertical | 60° (perspectiva; sem ortho no benchmark v1) |
| near/far | 0,1 m / 1000 m |
| Roll | 0° |

Cada *shot* tem ID `REF-<cena>-<id>` e congela câmera+FOV. Shots da cena base:

| Shot | Câmera | Uso |
|---|---|---|
| `S1-frontal` | yaw 0°, pitch +8°, distância 25 m do cubo | caso principal de comparação |
| `S2-baixa` | yaw 45°, pitch −3°, altura 0,8 m | sombra no chão, contato |
| `S3-alto` | yaw 30°, pitch −25°, distância 35 m | céu dominante (atmosfera) |
| `S4-sol-contra` | yaw apontado ao sol (azimuth do sol ± 0°), pitch +15° | flare, disco solar, silhuetas |
| `S5-interior` | dentro do cubo olhando para a parede | sombra suave, GI (F2/F6) |

### 1.3 Sol / data / hora / local

Parâmetros congelados por caso (campos de `SCHEMAS §1.1`; modelo físico em `SPEC-ATMOSFERA-V2` + `COMPLEMENTO`;
o painel segue `UI §7.4`):

| Campo | Valor padrão | Observação |
|---|---|---|
| Data | 21/mar/2026 (equinócio) e 21/jun/2026 | duas estações |
| Hora | 08:00, 12:00, 15:00, 18:00 (decimal, fuso −3) | 4 pontos por data |
| Latitude/longitude | −23,55 / −46,63 (São Paulo) | e 0,0 / 0,0 nos casos “equador” |
| Norte verdadeiro | 0° | fixo |
| `sunIntensity` | 1,0 (físico) | |
| `autoExposure` | **off** (EV manual 0) no comparativo principal; 1 caso `on` de sanidade | evita mascarar erro de céu (R3 da SPEC-ATMOSFERA-V2) |
| Nuvens | 0 % no caso base; 30 % e 60 % nos casos F3 | `cloudDensity` 0 / 0,3 / 0,6 |
| Névoa | `fogDensity` 0 no base; 0,3 / altura 30 m em caso F3 | |

### 1.4 Resolução e formato

| Uso | Resolução | Formato |
|---|---|---|
| Comparativo de referência (Enscape ↔ Hestia) | 1920×1080 | PNG 8-bit sRGB **+** EXR linear (HDR) |
| Still 4K (F4) | 3840×2160 | PNG + EXR |
| Preview (medida de fps, não de imagem) | 1920×1080 de canvas | — |

Sem supersampling, sem upscaler (DLSS/FSR), sem TAA na captura de referência.

### 1.5 Versionamento

- **Cena:** `sceneVersion` inteiro crescente (`REF-praca-v1`, `v2`, …). Mudança de geometria, material ou
  topologia **exige** bump de versão **e re captura de todas as referências** dessa cena. Mudança de câmera ou
  hora **não** bumpa a cena: cria um novo *shot* ou *case*.
- **Case:** `<cena>@<sceneVersion>/<shot>/<data>_<hora>_<nuvens>_<exposicao>` — ex.
  `REF-praca-v1@1/S1-frontal/2026-03-21_15:00_nuv30_evmanual`.
- **Registro:** todo case tem um `case.json` (§2.4) com SHA-256 da cena e dos PNG/EXR; o comparativo falha se o
  hash da cena não casar com o `case.json`.
- **Congelamento:** referências são re-capturadas só em (a) bump de versão de cena, (b) correção de bug de
  color management, (c) troca documentada de GPU de referência — e sempre com entrada nova no `CHANGELOG` de
  `tests/render/reference/`.

---

## 2. Protocolo de captura no Enscape

> O Enscape **não roda neste ambiente Linux** (risco R1, §8). Este protocolo é executado em uma máquina Windows
> do projeto (ou manualmente) e os arquivos são transferidos para `tests/render/reference/` locais.

### 2.1 O que precisa estar fixo (checklist antes de qualquer captura)

| # | Item | Como fixar | Verificação |
|---|---|---|---|
| 1 | Cena | Modelo CAD dedicado `ref-praca.skp`/`.rvt` **apenas** com a geometria da §1.1; não reusar projeto de trabalho | contagem de entidades no relatório do Enscape |
| 2 | Câmera | View favorita `S1-frontal`…`S5-sol-contra` criada no modelo; nunca orbitar antes de capturar | print da UI de vistas (sem UI na imagem final) |
| 3 | FOV | `FieldOfView` = 60 (vertical) nos settings | screenshot dos settings |
| 4 | Sol/data/hora | `SetDateTime` + `SetProjectLocation` + `SetNorthAngleOffsetRadians` pelo CAD; ou gizmo de sol com hora digita**da**, não arrastada | gravar hora exata no `case.json` |
| 5 | Exposição | `r_autoExposure 0`, `r_exposureBrightness 0` (EV manual) para o comparativo principal | — |
| 6 | Qualidade | `r_forceQualityMode` no mesmo preset do Hestia (ver §4) ; `r_dlss 0`, `r_fsr 0`, `r_subsample*` off | — |
| 7 | Amostragem | Desligar TAA/amostragem temporal variável: fixar índice de frame (`r_fixFrameSampleIndex` se disponível) e esperar “assentar” 3 s parado antes de atirar | 3 capturas seguidas idênticas (hash) = ok |
| 8 | Resolução | `r_captureResolution 1920 1080` (ou 3840 2160) e `r_captureOriginalRes 0` | — |
| 9 | Safe frame | `r_showCaptureSafeFrame 1` só para compor; **desligar** na imagem final | — |
| 10 | HDR | `r_screenshotRawHdr 1` (gera `.exr` ao lado do PNG) | presença do `.exr` |
| 11 | Camadas | `r_screenshotLayered 1` **somente** nos cases que precisam de máscara de profundidade/IDs (F2/F3) | — |
| 12 | UI | Captura via `r_screenshot <path>` / `EnscapeAPI_CaptureImage`; nunca PrintScreen. Sem cursor, sem gizmos, sem minimapa, sem HUD | inspeção visual: 0 pixels de UI |
| 13 | Vento/nuvens | `g_windStrength 0` e offsets de nuven fixos (scrolling parado) durante a captura | duas capturas 3 s aparte idênticas |
| 14 | Skybox custom | Casos com HDRI usam o **mesmo** `.hdr` próprio do Hestia nos dois lados (arquivo nosso, não do Enscape) | SHA-256 no `case.json` |

### 2.2 Sequência por case

1. Abrir modelo dedicado, carregar vista do shot, aguardar 3 s (GI/temporal assentar).
2. Aplicar hora/local/exposição/nuvens; aguardar 1 s.
3. `r_screenshot <dir>\<caseId>_enscape` → gera PNG (+ EXR com `r_screenshotRawHdr`).
4. Repetir 3×; se os hashes diferirem, investigar (temporal/vento) antes de aceitar.
5. Guardar o **primeiro** PNG/EXR + os 2 restantes para checagem de ruído (opcional: ficar só com 1 e apagar os outros).
6. Preencher `case.json` (§2.4).

### 2.3 Comandos CVars usados (referência: INVENTARIO §3.4, SPEC-CENA-E-CAPTURA §2)

```
r_captureResolution <w> <h>
r_captureOriginalRes 0
r_screenshotRawHdr 1
r_screenshotLayered <0|1>
r_forceQualityMode <preset>
r_autoExposure 0
r_exposureBrightness 0
r_dlss 0
r_fsr 0
g_windStrength 0
r_screenshot <path-sem-extensao>
```

### 2.4 Metadados (`case.json` — mesmo schema dos dois lados)

```json
{
  "caseId": "REF-praca-v1@1/S1-frontal/2026-03-21_15:00_nuv0_evmanual",
  "scene": "REF-praca-v1",
  "sceneVersion": 1,
  "sceneSha256": "0000000000000000000000000000000000000000000000000000000000000000",
  "shot": "S1-frontal",
  "renderer": "enscape",
  "rendererVersion": "4.21.0.1088",
  "gitRev": "be360461",
  "capturedAt": "2026-11-20T14:03:11-03:00",
  "camera": { "pos": [12, -8, 1.6], "target": [0, 5, 1.6], "fovYDeg": 60, "near": 0.1, "far": 1000 },
  "sun": { "date": "2026-03-21", "hour": 15.0, "lat": -23.55, "lon": -46.63, "tz": -3, "trueNorthDeg": 0 },
  "atmosphere": { "cloudDensity": 0.0, "fogDensity": 0.0, "autoExposure": false, "exposureEv": 0.0 },
  "preset": "capture",
  "seed": 42,
  "frameIndex": 0,
  "output": { "width": 1920, "height": 1080, "png": "…_enscape.png", "exr": "…_enscape.exr",
              "pngSha256": "0000000000000000000000000000000000000000000000000000000000000000",
              "exrSha256": "0000000000000000000000000000000000000000000000000000000000000000" },
  "cvars": { "r_forceQualityMode": "high", "r_dlss": 0, "r_fsr": 0, "r_screenshotRawHdr": 1 },
  "machine": { "os": "Windows 11", "gpu": "…", "driver": "…", "cpu": "…" },
  "cvarsExtra": []
}
```

O `case.json` é **o artefato versionado**; as imagens apontadas por ele são regeneráveis (§6). O exemplo acima é
**válido contra `schemas/case.schema.json`**: `preset`, `seed`, `frameIndex` e `gitRev` são os campos do schema que
faltavam na versão antiga deste documento (os SHA-256 são placeholders de 64 dígitos; o valor real é calculado no
caso). O `preset` do lado Hestia é `capture` (§3.1); o do Enscape é o preset equivalente registrado em `cvars`.

---

## 3. Protocolo de captura no Hestia

### 3.1 Comando / rota / estado

O render view é `render` (sem Propriedades/Navegador); a captura é um **job**, não um “print da tela” —
mesmo contrato descrito na SPEC-CENA-E-CAPTURA (`render.still.request` → arquivo em disco, nunca pixels no
protocolo). Estado congelado durante o job:

| Estado | Origem | Durante o benchmark |
|---|---|---|
| Cena | `scene.snapshot` de `tests/render/reference/scenes/REF-praca-v1.json` (formato Hestia; **nunca** `.hip`), pinada por `sceneRevision` | imutável |
| Câmera | par do job (§1.2), pinada por `cameraRev` | imutável (navegador desligado) |
| Atmosfera | `settings.atmosphere` do caso (`SCHEMAS §1.1`; V2 + Complemento), pinada por `settingsRev`/`settingsHash` | imutável |
| Qualidade | `settings.quality.capture` — `draft`/`medium`/`high`/`ultra`/`capture`; o caso usa **`capture`** (§5.1) | imutável |
| UI | — | **ausente**: nenhum overlay, gizmo, grade ou cursor na saída |
| Sessão | — | sem câmera de sessão, sem estado salvo influenciando |

Fluxo (contrato; implementação vem em F1/F4 — esta task não escreve código):

1. Subir worker (`hestia-renderer` sidecar) em modo benchmark: `--headless --bench`.
2. Enviar `render.still.request` **na forma canônica de `SCHEMAS §6`** — pins `sceneRevision`/`cameraRev`/`settingsRev`,
   `settings` inline, `output{dir,basename,width,height,formats[],samples,alpha,layers?}`,
   `deterministic`/`seed`/`deadlineMs`:

   ```json
   {
     "t": "render.still.request",
     "seq": 1,
     "id": "bench_REF-praca-v1_S1-frontal",
     "jobId": "bench_REF-praca-v1_S1-frontal",
     "sceneRevision": 1,
     "cameraRev": 1,
     "camera": { "…": "shot S1-frontal; CONTRATO §3.7" },
     "settingsRev": 1,
     "settings": { "…": "SCHEMAS §1, com quality.capture = capture" },
     "settingsHash": "blake3:…",
     "output": {
       "dir": "tests/render/out/still",
       "basename": "REF-praca-v1@1_S1-frontal_2026-03-21_15-00",
       "width": 1920,
       "height": 1080,
       "formats": ["png", "exr"],
       "samples": 64,
       "alpha": false,
       "layers": []
     },
     "deterministic": true,
     "seed": 42,
     "deadlineMs": 300000
   }
   ```

   **Não há** `scenePath`, `atmosphere`, `quality` nem `caseId` no topo do request: a cena está no
   `sceneRevision`, atmosfera/qualidade vão em `settings`, e o destino é `output.dir` + `output.basename`
   (`strings`, nunca um caminho único); `caseId` é metadado do `case.json` (SCHEMAS §6).
3. Worker responde `render.job.progress`… e `render.job.done` com caminho do arquivo + `case.json` preenchido.
4. Nada de interação humana entre 1 e 3.

### 3.2 Determinismo (requisitos verificáveis)

| # | Requisito | Verificação |
|---|---|---|
| 1 | `frameIndex` explícito = 0 no still; sem TAA obrigatório no still | rodar 3× → SHA-256 idênticos |
| 2 | Seed fixa para blue-noise/jitter/ruído procedural (constante `BENCH_SEED = 42`) | idem |
| 3 | Nuvens/vento congelados (`windStrength 0` no caso base) | 2 execuções 5 s aparte idênticas |
| 4 | Exposição manual (EV 0) no comparativo; se `autoExposure on`, convergir N frames antes (registrar N) | EV gravado no `case.json` |
| 5 | Sem upscaler, sem dithering variável, sem ordenação não determinista de primitivas | idem item 1 |
| 6 | Encode PNG sRGB sem metadados de tempo (ou metadados removidos) | hash estável |
| 7 | Mesmo preset de qualidade nos dois lados | `case.json` |

**Portão de determinismo (todas as fases):** 3 execuções → 1 hash único por arquivo de saída.

### 3.3 Saídas

- `<caseId>_hestia.png` + `.exr` (mesma resolução/OETF do lado Enscape).
- `case.json` idêntico em schema ao §2.4, com `renderer: "hestia"`, `gitRev`, `preset`, `seed` e `frameIndex`.
- Em preview (F1): não há arquivo de referência; a saída é a medição de fps/latência (§5).

---

## 4. Métricas

Todas calculadas **pares a pares** (Enscape vs Hestia) sobre os mesmos PNG (LDR) e, quando existir, os EXR (HDR).
Ferramenta planejada (F1+, fora desta task): `scripts/compare-render.mts` + lib de imagem; aqui só o contrato.

### 4.1 Lista

| # | Métrica | Definição operacional | Onde |
|---|---|---|---|
| M1 | **SSIM** | 11×11 janela gaussiana, canal Y (BT.709), média global e por região (céu/chão) | imagem inteira |
| M2 | **ΔE 2000** | RGB→linear→XYZ D65→Lab→ΔE2000; reportar **média, P95, máx** | por região |
| M3 | **Histograma de luminância** | 64 bins log2 de `L = 0.2126R+0.7152G+0.0722B` (linear); distância de Bhattacharyya + diferença de percentis P1/P50/P99 (em stops) | imagem inteira |
| M4 | **Máscara de céu** | céu = pixels acima do horizonte; no Enscape derivado por limiar + morfologia sobre o EXR/luminância; no Hestia por buffer de profundidade/ID exportado (`r_screenshotLayered` ↔ camada `depth` do Hestia) | IoU entre as duas máscaras |
| M5 | **Máscara de sombra** | sombra direta = região onde `L < τ · mediana(L)` na área iluminada do piso (τ = 0,45) + fronteira | IoU + ΔE na interseção |
| M6 | **Diferença visual** | heat map ΔE2000 (escala fixa 0–10) + painel lado a lado + recorte das 3 piores janelas 64×64 | relatório humano |
| M7 | **Perfil vertical de luminância** | coluna central, elevação 0–90° em passos de 2°, erro relativo | `SPEC-ATMOSFERA-V2` §5.4 |
| M8 | **Disco solar** | diâmetro em px (½ do limiar de saturação) e pico de luminância | caso `S4-sol-contra` |
| M9 | **EV convergido** | valor de exposição em 60 frames após mudança de 4 stops | caso de adaptação (F3) |

### 4.2 Regiões fixas (máscaras versionadas com a cena)

`sky` (céu), `ground` (piso), `litWall` (parede iluminada), `shadowWall` (parede em sombra),
`sunDisc` (32×32 px em torno do sol), `sphereSpec` (esfera). Regiões derivadas de M4 + geometria projetada;
salvas como PNG de máscara em `tests/render/reference/regions/` (commitado, 1 canal, 8-bit).

### 4.3 Limites de aceite por fase

Há **dois portões independentes** (C07):

- **Portão local [O]** — roda em Linux, sem Enscape: regressão contra o *golden* interno do Hestia, determinismo,
  orçamento da fase e revisão visual. É o que fecha F2/F3/F4.
- **Paridade [P]** — comparação com imagem do Enscape, somente na máquina Windows e **pós-F4**. Não bloqueia fase
  nenhuma; entra no relatório de paridade.

#### 4.3.1 Portão local [O]

| Métrica | F1 preview | F2 PBR/sombras | F3 atmosfera | F4 still/galeria | F5 panorama/vídeo |
|---|---|---|---|---|---|
| SSIM regressão vs **golden do Hestia** | ≥ 0,98 **[O]** | ≥ 0,98 **[O]** | ≥ 0,97 **[O]** | ≥ 0,98 **[O]** | ≥ 0,97 **[O]** |
| Determinismo (§3.2) | 3/3 hash iguais **[O]** | **[O]** | **[O]** | **[O]** | **[O]** |
| Orçamento da fase (§5) | preview ≥ 30 fps / p95 ≤ 33,3 ms **[O]** | passes §5.4 **[O]** | atmosfera ≤ 6 ms em `high` **[O]** | still 4K `capture` ≤ 60 s **[O]** | panorama/vídeo §5.1 **[O]** |
| Sem UI na imagem | — | **[O]** | **[O]** | **[O]** | **[O]** |
| Revisão visual (§4.4) | — | **[O]** | **[O]** | **[O]** | **[O]** |

#### 4.3.2 Paridade [P] — Windows, pós-F4

| Métrica | F2 PBR/sombras | F3 atmosfera | F4 still/galeria | F5 panorama/vídeo |
|---|---|---|---|---|
| SSIM global vs Enscape | ≥ 0,90 **[P]** | ≥ 0,85 **[P]** | ≥ 0,90 **[P]** | ≥ 0,85 por frame amostrado **[P]** |
| ΔE2000 P95 — céu | ≤ 6 **[R]** | ≤ 4 (limpo) / ≤ 6 (nublado) **[P]** | ≤ 5 **[P]** | ≤ 6 **[R]** |
| ΔE2000 P95 — materiais difusos | ≤ 6 **[P]** | ≤ 8 **[R]** | ≤ 6 **[P]** | ≤ 8 **[R]** |
| ΔE2000 P95 — sombra/chão | ≤ 8 **[P]** | ≤ 8 **[R]** | ≤ 8 **[P]** | — |
| Perfil vertical (M7) | — | ≤ 8 % acima de 5° **[P]** | ≤ 8 % **[P]** | — |
| Histograma (M3) Bhattacharyya | ≥ 0,90 **[R]** | ≥ 0,85 **[P]** | ≥ 0,90 **[P]** | ≥ 0,85 **[R]** |
| Percentis P1/P50/P99 | ±0,3 stop **[R]** | ±0,4 stop **[P]** | ±0,3 stop **[P]** | ±0,5 stop **[R]** |
| IoU máscara de céu (M4) | ≥ 0,95 **[P]** | ≥ 0,95 **[P]** | ≥ 0,95 **[P]** | ≥ 0,90 **[R]** |
| IoU máscara de sombra (M5) | ≥ 0,85 **[P]** | ≥ 0,80 **[R]** | ≥ 0,85 **[P]** | — |
| Disco solar (M8) | — | diâmetro ±5 %, pico ±15 % **[P]** | idem **[P]** | — |
| EV convergido (M9) | — | ±0,3 EV **[P]** | ±0,3 EV **[P]** | — |
| Diferença visual (M6) | sem defeito estrutural **[P]** | sem defeito estrutural **[P]** | idem **[P]** | idem **[P]** |

> **Calibração:** se um limite **[P]** estourar sistematicamente por limitação conhecida (ex.: GI ausente), o limite é
> ajustado **uma única vez**, com entrada justificada no `CHANGELOG` de `tests/render/reference/` — nunca por exceção
> avulsa em cima de um run. Nenhum **[P]** fecha fase local: F2/F3/F4 fecham pela §4.3.1.

### 4.4 Diferença visual obrigatória

Todo gate de imagem exige um relatório HTML/MD com: (a) lado a lado, (b) heat map ΔE, (c) histogramas sobrepostos,
(d) as 3 piores janelas, (e) veredito do revisor (`aprovado` / `reprovado` com motivo). Número sem imagem não fecha
portão; imagem sem número também não.

---

## 5. Orçamentos de performance

### 5.1 Tabela de orçamentos

| Item | Alvo | Tolerância/pior caso | Fase | Status |
|---|---|---|---|---|
| Preview 1080p — fps médio | ≥ 60 fps | **≥ 30 fps mínimo (portão F1)** | F1 | **[O]** |
| Preview 1080p — frame time p95 | ≤ 16,7 ms | ≤ 33,3 ms | F1 | **[O]** |
| Preview — latência input→frame p95 | ≤ 80 ms | ≤ 150 ms | F2 | **[O]** |
| Preview — *time-to-first-frame* após sync de cena | ≤ 1,0 s | ≤ 2,0 s | F1 | **[O]** |
| Still 4K (preset `capture`, cena base) | ≤ 20 s | ≤ 60 s em GPU integrada | F4 | **[O]** |
| Still 1080p (preset `high`) | ≤ 5 s | ≤ 15 s | F4 | **[R]** |
| Sync de cena (1 M triângulos, snapshot cheio) | ≤ 1,5 s | ≤ 3,0 s | F1 | **[O]** |
| Sync de delta (≤ 10 % da cena alterada) | ≤ 50 ms p95 | ≤ 150 ms | F2 | **[R]** |
| Memória de vídeo — preview 1080p | ≤ 512 MB | ≤ 1,0 GB | F1 | **[O]** |
| Memória — still 4K | ≤ 1,5 GB | ≤ 3,0 GB | F4 | **[O]** |
| Memória RSS do worker (idle) | ≤ 300 MB | ≤ 600 MB | F1 | **[R]** |
| Atmosfera @1080p — **por preset** | ≤ 3 / 5 / 6 / 6 ms (`draft`/`medium`/`high`/`ultra`) | ≤ 7 ms (`capture`, still) | F3 (gate em `high`) | **[O]** (SCHEMAS §3.2) |
| Boot do worker até primeiro frame | ≤ 3,0 s | ≤ 6,0 s | F1 | **[R]** |
| Panorama 4096 (F5) | ≤ 40 s | ≤ 120 s | F5 | **[O]** |
| Vídeo 1080p30 — throughput | ≥ 60 fps de encode | ≥ 30 fps | F5 | **[O]** |
| Custo de CPU durante preview | ≤ 1 core médio | ≤ 2 cores | F1 | **[R]** |

> **Web (decisão A):** o still web usa a mesma cena, câmera e settings de referência e os mesmos limites de imagem
> (até 4096 px/lado, 32 MP). Os **orçamentos de performance web** são medidos **separadamente**, na GPU do
> navegador, e **não substituem** os números de desktop desta tabela. Comparações de imagem continuam pares
> (Enscape × Hestia) e não misturam GPUs no mesmo relatório. Vídeo no web é **v2** e, quando entrar, segue a mesma
> regra de medição separada.

### 5.2 Como medir — por tipo

| Tipo | Ferramenta | O que registrar |
|---|---|---|
| Passes de GPU (raster, sombra, céu, fog, tonemap) | **GPU timestamps**: `timestamp-query` no WebGPU/wgpu (ou query pool Vulkan no sidecar); um par de timestamps por passe | tabela ms/passe por frame, mediana de 120 frames |
| Tempo de frame CPU→presente | `requestAnimationFrame` + `performance.now()` no browser; `FrameTiming` do wgpu no sidecar | média, p50, p95, p99, min, max |
| Latência input→pixel | marcar `performance.now()` no evento de input e no primeiro frame seguinte com a mudança visível (teste de pixels mudou) | p95 de 30 amostras |
| Rust puro (BVH, cena, encode, LUTs) | **criterion** (`cargo bench -p hestia-renderer`) | ns/op + variação; baseline commitada em `tests/render/benchmark/criterion/` (só o `.md`, gerado) |
| Memória GPU | `scripts/medir-gpu-memoria.mjs` (já existente) + contadores do wgpu | pico de VRAM por fase |
| Memória RSS/VRAM do browser | `performance.measureUserAgentSpecificMemory()` / CDP `Performance.getMetrics` | pico durante preview e still |
| Browser E2E (fps real na view `render`) | padrão de `tests/e2e/perf-browser.mjs` + `npm run perf:browser` (estender para a view render em F1) | relatório JSON em `tests/render/out/benchmark/` |
| Testes de regressão de perf | `vitest.perf.config.ts` (`npm run test:perf`) com caso `render-preview` | falha se p95 > orçamento × 1,2 |
| Still end-to-end (arquivo) | cronômetro no `render.job.done` (request→done) | s, por resolução/preset |

### 5.3 Protocolo de medição (para não mentir com números)

1. **5 warm-up runs** descartados, **10 runs** medidos; reportar **mediana** e p95 (nunca o melhor run).
2. Sem outro processo pesado na GPU; energia do notebook em “alto desempenho”; anotar temperatura inicial.
3. rodar sempre no mesmo preset e mesma resolução; anotar qualquer troca.
4. Preview medido com a **view `render` em primeiro plano**, canvas 1920×1080 real (não redimensionado por CSS).
5. Números de CPU (criterion) só em máquina com carga controlada; GPU sempre com a tabela §5.5.

### 5.4 Orçamentos por passe (F2/F3) — referência inicial

| Passe | ms @1080p (GPU ref.) |
|---|---|
| GBuffer + culling | ≤ 2,0 |
| Sombras (CSM **4** cascatas) | ≤ 1,5 |
| Luz direta + materiais | ≤ 2,5 |
| GI/ambiente (F2: aproximação) | ≤ 3,0 |
| Céu/atmosfera | ≤ 6,0 em `high` (≤ 3/5/6/6 por preset; `capture` ≤ 7; SCHEMAS §3.2) |
| Pós (exposição+tonemap+bloom) | ≤ 1,0 |
| UI/composição/submit | ≤ 0,7 |
| **Total preview** | **≤ 16,7 ms** (soma dos passes) |

> A soma dos passes fecha exatamente o total de 16,7 ms (2,0+1,5+2,5+3,0+6,0+1,0+0,7). `schemas/budgets.json` é
> o espelho numérico (§9 do `SCHEMAS`); `uiCompositionSubmit` foi reconciliado para **0,7** pela F0.23 e o
> `scripts/check-render-contracts.mjs` reprova se a soma dos passes divergir do `totalPreview` declarado.

### 5.5 Registro de ambiente (obrigatório em todo relatório de perf)

```json
{ "gpu": "", "driver": "", "os": "", "kernel": "", "cpu": "", "rustc": "", "gitRev": "",
  "preset": "", "resolution": "", "runs": 10, "warmup": 5,
  "medianFps": 0, "p95FrameMs": 0, "vramPeakMb": 0, "slots": 3, "stride": 0,
  "previewScale": 1.0, "notes": "" }
```

`slots`/`stride` só se aplicam ao canal `shm` (3 e `ceil(w×4/256)×256`); `previewScale` é a escala do
canvas (`0.5…1.0`) e `vramPeakMb` é `0`/`n/a` quando a sonda não tem GPU (frames sintéticos).

#### 5.5.1 Medição F1.18b — 2026-11-21 (referência local)

Comando: `node tests/render/benchmark/harness.mjs --measure --baseline`. Baseline completa em
`tests/render/benchmark/baselines/amd-radeon-rx-580-2048sp-radv-polaris10.json`.

**Ambiente:** AMD Radeon RX 580 2048SP (RADV POLARIS10), Vulkan, driver radv / Mesa 26.0.8,
Linux 7.0.0-43, Xeon E5-2650 v4, `gitRev bb93dab7`, binário release de `crates/render`.
Warm-ups 5 + 10 runs; `settings` = padrão do `render-core` (os passes de PBR/sombra ainda são F2).

| Shot | Resolução | Mediana | p95 | fps | Orçamento |
|---|---|---:|---:|---:|---|
| REF-praca-v1/S1-frontal | 1920×1080 | 7,88 ms | 9,04 ms | 126,9 | ok |
| REF-praca-v1/S2-baixa | 1920×1080 | 7,92 ms | 9,19 ms | 126,2 | ok |
| REF-praca-v1/S3-alto | 1920×1080 | 5,17 ms | 5,56 ms | 193,5 | ok |
| REF-praca-v1/S4-sol-contra | 1920×1080 | 6,58 ms | 7,38 ms | 151,9 | ok |
| REF-praca-v1/S5-interior | 1920×1080 | 6,02 ms | 6,73 ms | 166,1 | ok |
| REF-praca-heavy/S6-ampla | 1920×1080 | 8,58 ms | 9,69 ms | 116,6 | ok |
| REF-praca-heavy/S7-proxima | 1920×1080 | 6,14 ms | 6,53 ms | 163,0 | ok |
| REF-praca-heavy/S8-hero | 3840×2160 | 30,12 ms | 36,95 ms | 33,2 | n/a (fora do gate de preview) |

> **Leitura:** o gate de preview é p95 ≤ 33,3 ms em 1080p; todos os shots 1080p ficam abaixo de
> 10 ms nesta GPU. O baseline registra `loadAverage` no momento da corrida — os números não valem
> como comparação entre máquinas sem esse campo. O preset do shot (`capture`) ainda não entra no
> `settings` efetivo porque a F1 não tem passes sensíveis a preset; a F2 conecta o preset ao job.

---

## 6. Estrutura de pastas proposta

```
tests/render/
├── README.md                    # commitado — como rodar o benchmark (link p/ este doc)
├── reference/                   # ENTRADA versionada (commitado)
│   ├── scenes/
│   │   ├── REF-praca-v1.json    # cena procedural (geometria+material+seed) — commitado
│   │   └── README.md            # política de bump de sceneVersion
│   ├── shots.json               # câmeras dos shots S1–S5 — commitado
│   ├── cases/
│   │   └── <caseId>/case.json   # metadados Enscape+Hestia (§2.4/§3.1) — commitado
│   ├── regions/                 # máscaras sky/shadow/etc. (PNG 1 canal) — commitado
│   ├── images/                  # PNG/EXR de referência do Enscape — NÃO commitado (gitignore)
│   │   └── .gitkeep
│   └── CHANGELOG.md             # histórico de re-capturas/bumps — commitado
├── out/                         # SAÍDA gerada — NÃO commitado (gitignore)
│   ├── still/<caseId>_<hestia|enscape>.{png,exr}
│   ├── report/<caseId>.md|.html # lado a lado, heat map, histogramas
│   └── benchmark/               # JSONs de perf (fps, timestamps, memória)
├── benchmark/                   # configuração + baselines de perf — commitado
│   ├── budgets.json             # §5.1 (fonte única dos números)
│   ├── cases-perf.json          # quais cases rodam em qual fase
│   └── baselines/               # medianas de referência por GPU (txt/json)
└── golden/                      # referências INTERNAS do Hestia (auto-regressão) — condicional
    └── <caseId>_hestia_v<sceneVersion>.png   # commitado (1080p, ≤ ~2 MB cada)
```

**Commitado vs gerado:**

| Artefato | Git? | Motivo |
|---|---|---|
| Cenas, shots, `case.json`, máscaras, `budgets.json`, `CHANGELOG.md` | **sim** | são a definição do benchmark; sem elas nada é reproduzível |
| PNG/EXR do Enscape e do Hestia (full) | **não** | regeneráveis; evita crescimento do repo + reuso indevido de imagem de terceiros |
| PNG golden do Hestia (auto-regressão) | **sim, com critério** | pequenos, 1080p, só o case principal por fase; atualizados só via bump documentado |
| `out/` (relatórios, perf JSON) | **não** | artefato de run |
| EXR “hero” 4K (F4, opcional) | **não** (artefato de release) | só se política de mídia do projeto permitir |

Política de imagens de referência do Enscape: enquanto não houver decisão explícita do dono do projeto, elas
ficam **fora do git** (local/CI artifact), com SHA-256 no `case.json` para provar integridade (§8-R2).

---

## 7. Casos de teste por fase

`[O]` = obrigatório no portão **local** (§4.3.1). `[P]` = paridade com o Enscape (Windows, pós-F4; §4.3.2). Os
cases são derivados da matriz da `SPEC-ATMOSFERA-V2` §5.2 e estendidos por fase.

### F1 — preview (serviço + protocolo + view `render`)

| ID | Case | O que verifica |
|---|---|---|
| F1-P1 | `REF-praca-v1@1/S1-frontal` preview 1080p | ≥ 30 fps (alvo 60), p95 ≤ 33,3 ms **[O]** |
| F1-P2 | Troca de cena → primeiro frame | TTF ≤ 2,0 s **[O]** |
| F1-P3 | Sync snapshot 1 M triângulos | ≤ 3,0 s **[O]** |
| F1-P4 | Preview sem UI | 0 px de overlay/gizmo (inspeção + teste de pixel) **[O]** |
| F1-P5 | Determinismo de configuração | mesmo `case.json` → mesmo estado (sem imagem) **[R]** |
| F1-P6 | Estabilidade 5 min orbitando | sem leak: VRAM/RSS estáveis (±5 %) **[R]** |

### F2 — raster PBR + sombras + tonemap

| ID | Case | Métricas |
|---|---|---|
| F2-C1 | `S1-frontal`, 21/mar 15:00, sol alto | SSIM golden ≥ 0,98 **[O]**; SSIM ≥ 0,90, ΔE P95 difusos ≤ 6 e IoU céu ≥ 0,95 **vs Enscape [P]** |
| F2-C2 | `S2-baixa`, sombra longa da parede | golden do caso **[O]**; IoU sombra ≥ 0,85 e ΔE chão ≤ 8 **vs Enscape [P]** |
| F2-C3 | `S5-interior` (GI suave) | sem banding visual **[O]**; ΔE P95 ≤ 8 **vs Enscape [P]** |
| F2-C4 | Esfera metálica + especular | ΔE P95 ≤ 8; highlight na posição correta (Δ ≤ 8 px) **vs Enscape [P]** |
| F2-C5 | Point light 1000 lm (caso F2-L) | falloff: P50/P99 ±0,3 stop **vs Enscape [P]** |
| F2-C6 | Latência input→pixel | p95 ≤ 150 ms **[O]** |
| F2-C7 | Determinismo 3× | hash único **[O]** |

### F3 — atmosfera

| ID | Case | Métricas |
|---|---|---|
| F3-A1 | `S3-alto` céu limpo, 21/mar, 08/12/15/18h | golden do caso **[O]**; ΔE céu P95 ≤ 4, perfil ≤ 8 % e hist ≥ 0,85 **vs Enscape [P]** |
| F3-A2 | `S4-sol-contra` (disco) | diâmetro ±5 %; pico ±15 % **vs Enscape [P]** |
| F3-A3 | Nuvens 30 % e 60 % | golden do caso **[O]**; ΔE céu P95 ≤ 6 e tendências monotônicas **vs Enscape [P]** |
| F3-A4 | Névoa 0,3 / 30 m | golden do caso **[O]**; ΔE horizonte ≤ 5 e perfil ≤ 8 % **vs Enscape [P]** |
| F3-A5 | Adaptação de exposição (corte de 4 stops) | golden do caso **[O]**; EV ±0,3 e meia-vida ±25 % **vs Enscape [P]** |
| F3-A6 | Céu no reflexo da esfera/metal | coerência com céu direto (±10 % luminância) **vs Enscape [P]** |
| F3-A7 | Orçamento de passes (§5.4) | atmosfera ≤ 6 ms @1080p em `high` (≤ 3/5/6/6 ms por preset; `capture` ≤ 7 ms) **[O]** |
| F3-A8 | 21/jun e lat 0 (sol alto extremo) | mesmos limites de A1 **vs Enscape [P]** |

### F4 — still 4K + galeria

| ID | Case | Métricas |
|---|---|---|
| F4-S1 | Still 4K `S1-frontal`, preset `capture` | ≤ 60 s (alvo 20 s) **[O]**; SSIM ≥ 0,90 **vs Enscape 4K [P]** |
| F4-S2 | Still 4K determinístico 3× | hash idêntico **[O]** |
| F4-S3 | Galeria: 6 stills, ordenação/miniatura | thumbnail ≤ 500 ms; sem UI na imagem **[O]** |
| F4-S4 | Memória no still 4K | ≤ 3,0 GB **[O]** |
| F4-S5 | PNG sRGB + EXR linear | EXR sem clamp (verificar pico > 1,0) **[R]** |
| F4-S6 | Progresso do job (`render.job.progress`) | monotônico, 0–100 %, sem travar **[R]** |

### F5 — panorama + vídeo

| ID | Case | Métricas |
|---|---|---|
| F5-P1 | Panorama 4096 (equirec) de `S1-frontal` | ≤ 120 s; sem costura visível (heat map na emenda ≤ ΔE 4) **[O]** |
| F5-P2 | Mesma cena, 2 panoramas idênticos | hash idêntico **[O]** |
| F5-V1 | Vídeo 1080p30, 5 s, câmera fixa | throughput ≥ 30 fps **[O]**; sem frame preto **[O]** |
| F5-V2 | Vídeo com movimento orbital | SSIM frame a frame vs Enscape ≥ 0,85 em 10 frames amostrados **[P]** |
| F5-V3 | Progresso de vídeo | eventos de progresso regulares (≤ 1 s de intervalo) **[O]** |

### F6 (opcional, v2) — BVH/RT/denoise/upscalers

Comparar `ultra+RT` vs referência Enscape no mesmo case F2-C1/F3-A1 com limites **mais estritos**
(SSIM ≥ 0,94; ΔE céu P95 ≤ 3) e medir o custo por passe. Fora do escopo v1.

---

## 8. Riscos e mitigações

| ID | Risco | Impacto | Mitigação |
|---|---|---|---|
| **R1** | **Enscape não roda neste Linux** (não há Windows/Wine neste ambiente) | alto: sem referência numérica automática | (a) máquina Windows do projeto para capturas manuais seguindo §2; (b) enquanto não houver, gates de F2/F3 usam **golden interno** (auto-regressão) + revisão visual; (c) protocolo §2 é passo-a-passo para qualquer pessoa executar; (d) nunca inventar número de referência |
| **R2** | **Referências públicas** (HDRI skies, imagens de render de terceiros) parecem solução fácil | médio: licença/contaminação e cenas não-batíveis | permitido só como **sanidade qualitativa** (céu, exposição), nunca como gate numérico; registrar fonte+licença em `reference/README.md`; nada de assets dentro do repo |
| **R3** | **Variação de GPU/driver** (famosa nos benchmarks) | alto em §5; médio em métrica de imagem | GPU de referência única por fase (§5.5); mediana de 10 runs; métricas de imagem relativas (não absolutas de brilho) para comparações entre máquinas; baselines por GPU em `benchmark/baselines/` |
| **R4** | Referência do Enscape **capturada em outra GPU** que a de execução do Hestia | médio em imagem (dithering/AA diferente) | comparar sempre no mesmo par de máquinas quando possível; usar métricas robustas a ruído (SSIM/ΔE P95, não MSE puro); 3 capturas-idênticas (§2.2) para provar estabilidade |
| **R5** | Exposição automática mascarando erros | médio | EV manual no comparativo principal (§1.3); caso `autoExposure on` só como sanidade |
| **R6** | Nuvens/vento não determinísticas | alto | `windStrength 0`, offsets fixos, seed fixa; teste de hash 3× |
| **R7** | Copiar material do Enscape por engano | crítico (vedado em PLANO-EXECUCAO §“Não copiar” e INVENTARIO §7) | só imagens de saída do Enscape entram em `reference/images/` (fora do git); nenhum shader/textura/LUT/binary |
| **R8** | Referências “envelhecem” com mudança de cena | médio | `sceneVersion` + `CHANGELOG` obrigatório (§1.5); nunca sobrescrever imagem sem bump |
| **R9** | Orçamentos otimistas demais (iGPU) | médio | coluna “pior caso” em §5.1; registro de GPU em todo relatório; gate usa o pior caso documentado |
| **R10** | Comparar semânticas diferentes de OETF/sRGB | alto (ΔE sistêmico) | mesmo pipeline linear→sRGB nos dois lados; validar com patch de cinza 18 % antes do primeiro gate |

---

## 9. Checklists de portão (resumo executivo)

**F1:** §5.1 preview ≥ 30 fps **[O]** · TTF ≤ 2 s **[O]** · sem UI **[O]** · VRAM ≤ 1 GB **[O]** ·
`budgets.json` + `case.json` do case base existem **[O]**.

**F2:** portão local F2 (§4.3.1) **[O]** + relatório visual §4.4 **[O]** + determinismo **[O]**; paridade F2
(§4.3.2) **[P]**.

**F3:** portão local F3 (§4.3.1) **[O]** + orçamento de atmosfera ≤ 6 ms em `high` **[O]**; paridade F3 **[P]**.

**F4:** still 4K `capture` ≤ 60 s **[O]** + hash único **[O]** + portão local F4 **[O]**; paridade 4K **[P]**.

**F5:** coluna F5 **[O]**.

**Em qualquer fase:** registro §5.5 presente em todo relatório de perf; nenhum artefato do Enscape (além de
imagem de saída) no repositório.

---

## Anexo A — Comandos previstos (ainda não implementados; referência de contrato)

```bash
# benchmark de performance (F1+)
npm run perf:browser -- --view render --case REF-praca-v1@1/S1-frontal --out tests/render/out/benchmark
npm run test:perf                       # inclui caso render-preview contra budgets.json

# captura determinística (F4+)
hestia-renderer --headless --bench \
  --scene tests/render/reference/scenes/REF-praca-v1.json \
  --case tests/render/reference/cases/<caseId>/case.json \
  --out tests/render/out/still

# comparação (F2+) — script a ser criado depois de F1
# scripts/compare-render.mts <enscape.png> <hestia.png> --regions tests/render/reference/regions --budgets …

# métricas Rust puras
cargo bench -p hestia-renderer
```

## Anexo B — O que NÃO fazer

1. Não copiar shaders, LUTs, texturas, modelos ou código do Enscape (INVENTARIO §7).
2. Não commitar imagens de referência do Enscape sem decisão explícita do dono do projeto.
3. Não aceitar gate só por “olhômetro” nem só por número (§4.4).
4. Não reportar melhor run; não misturar GPUs num mesmo relatório de performance.
5. Não alterar cena sem bump de `sceneVersion` + re-captura documentada.
