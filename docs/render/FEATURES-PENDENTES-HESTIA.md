# Features renderer-only × Hestia — matriz de pendências (F0.26)

**Task:** F0.26 · **Data:** 2026-11-21 · **Branch:** `feat/render-enscape-like`
**Papel:** fonte única do que o Hestia **já modela**, do que é **só renderer** e da **flag** que anuncia cada
capacidade. Este arquivo é lido por `scripts/check-render-contracts.mjs` (check `features-e-flags`): toda linha
com estado `renderer-only` **precisa** de flag preenchida na coluna `Flag (hello.render.features)`.
**Não substitui:** comportamento (specs F0.10–F0.21), forma de dados (`SCHEMAS.md`), decisões (`DECISOES-F0.md`).
Aqui só se mede o **delta** entre o renderer e o modelo do Hestia.
**Base:** `packages/model/src/types.ts` (schema v30), `packages/plugin-api/src/scene.ts`,
`docs/render/CONTRATO-CENA.md`, `SPEC-MATERIAIS-PBR`, `SPEC-ILUMINACAO-ARTIFICIAL`, `SPEC-TERRENO-VEGETACAO-AGUA`,
`SPEC-CAMERA-LENTE`, `SPEC-POST-AA-LENTE`, `SPEC-QUALIDADE-PRESETS`, `SCHEMAS.md`, `PLANO-EXECUCAO.md`.

Legenda das células: **✅** existe e atende · **◐** existe parcial (não cobre o caso) · **—** não existe ·
**n/a** não se aplica · **`[?]`** incerto, registrado em §7.

---

## 1. Definição de pronto (as 7 colunas)

Uma feature só pode ser declarada **`pronto`** quando **todas** as sete colunas abaixo estiverem ✅. Falta uma →
o estado é **`renderer-only`** — nunca “quase pronto”, nunca “pronto por fora”.

| Coluna | O que conta como pronto | Como se verifica |
|---|---|---|
| **Modelo** | campo tipado no `packages/model` (ou no contrato do host, quando for dado de cena) com validação e default explícito | `npm run typecheck` + teste de serialização |
| **Migração** | arquivo antigo abre sem o campo; default definido; `SCHEMA_VERSION` só sobe se o campo for obrigatório | teste de migração (v30→v31) ou declaração “aditivo” |
| **UI** | controle + i18n no painel, habilitado **somente** se modelo e renderer suportam | teste de painel / snapshot de UI |
| **Snapshot** | o dado atravessa `SceneSnapshot`/delta **ou** `RenderSettings`/job — o canal que a feature usa | contrato TS×Rust decodifica a fixture |
| **Renderer** | passe WGSL + dados GPU, com o comportamento da spec | golden/SSIM ou teste de unidade do passe |
| **Teste** | teste automatizado que **falha** se a feature sumir | `npm test` / `cargo test` |
| **Flag** | string em `hello.render.features`, anunciada **só** quando o backend suporta de fato | check `features-e-flags` + teste de handshake |

Regras que valem para toda a matriz:

1. **Sem flag ligada, não é pronto.** Documentar a flag não basta: o backend precisa anunciá-la em runtime, e o
   host precisa vê-la no `welcome`/`hello`.
2. **Modelo + snapshot não bastam.** `camera.ortho` já tem `projection: 'orthographic'` e `orthoHeight` no
   snapshot, mas o renderer da v1 ignora o campo (`CONTRATO-CENA §3.7`). Logo continua `renderer-only`.
3. **UI só aparece se modelo + renderer suportam.** Campo desabilitado com selo “v2”/“F6” é o padrão já usado em
   `UI §7.5` (luzes) e `UI §7.7` (edição de material).
4. **Sem dado real, feature desligada.** Nada de emissivo, luz ou água “de exemplo” no projeto do usuário para
   fazer a cena parecer pronta.
5. **Fixture sintética é permitida** em `docs/render/fixtures/` e `tests/render/` — nunca como default de projeto
   real.
6. **Nenhum default hardcoded em projeto real.** Default pertence ao schema/fixture e é explícito; o projeto
   grava o valor efetivo.
7. **Estado é binário na prática:** ou as 7 colunas estão ✅, ou a linha contém `renderer-only`. Não existe
   estado intermediário “pronto”.

---

## 2. Matriz única — feature × coluna do Hestia

> **Leitura do “Snapshot”.** Para features de cena vale `SceneSnapshot`/delta; para settings, qualidade, câmera de
> captura e pós vale `RenderSettings`/job. A coluna diz qual dos dois canais existe hoje.
>
> **Leitura do “Modelo”.** `Material` hoje tem `color`, `hatch`, `gloss`, `opacity`, `category` e os blocos
> opcionais `identidade`/`graficos`/`aparencia`/`fisico`/`termico`; **não** tem `emissive`, `ior`, `specular`,
> `height`, `alphaCutoff` nem `shadingModel`. `SceneMaterial` (snapshot) tem `color`/`gloss`/`opacity`/`textures`
> (`color`/`normal`/`roughness`) e `textureMapping`. **Não existe** `Light`, `Water` nem `Project.render` no
> modelo; `lights[]` existe só como contrato **[v2]** e o snapshot atual não o carrega.
>
> **Leitura do “Renderer”.** `crates/render` ainda não existe (F1); `crates/hestia-renderer` não desenha. Por isso
> toda linha de render está `—` ou `◐`, mesmo quando o modelo já existe.

| Feature | Modelo | Migração | UI | Snapshot | Renderer | Teste | Flag (`hello.render.features`) | Fase | Dono | Estado |
|---|---|---|---|---|---|---|---|---|---|---|
| Material emissivo (`emissive`, `emissiveStrength`) | — | aditivo | — | — | — | — | `material.emissive` | v2 | RENDER/UI | renderer-only — falta modelo, UI e passe |
| Vidro — IOR | — | aditivo | — | — | — | — | `material.ior` | v2 | RENDER | renderer-only — falta modelo e passe |
| Vidro — transmissão e espessura | — | aditivo | — | — | — | — | `material.transmission` | v2/F6 | RENDER | renderer-only — falta modelo e passe |
| Specular escalar (`F0 = 0,08·specular`) | — | aditivo | — | — | — | — | `material.specular` | v2 | RENDER | renderer-only — falta modelo e BRDF |
| Height / POM (altura no canal A) | — | aditivo | — | — | — | — | `material.height` | v2 | RENDER | renderer-only — falta slot e passe |
| `alphaCutoff` / `alphaMode: mask` | — (`opacity` só) | aditivo | — | — | — | — | `material.alphaCutoff` | v2 (infra pode existir na v1; C17) | RENDER | renderer-only — falta campo e cutout |
| `shadingModel` (standard/clearcoat/subsurface/glass) | — (`category` é texto livre, não discriminador) | aditivo | — | — | — | — | `material.shadingModel` | v2/F6 | RENDER | renderer-only — falta enum e passes |
| Luz — point | — | aditivo | — (desabilitada em `UI §7.5`) | — (`lights[]` só no contrato) | — | — | `light.point` | v1.5 | RENDER | renderer-only — falta modelo, snapshot e shading |
| Luz — spot | — | aditivo | — | — | — | — | `light.spot` | v1.5 | RENDER | renderer-only — falta cone e sombra |
| Luz — área (rect/line/disc/sphere), aproximação | — | aditivo | — | — | — | — | `light.area` | v1.5 (aprox.) | RENDER | renderer-only — falta forma e shading |
| Luz — área com LTC | — | aditivo | — | — | — | — | `light.area.ltc` | v2/F6 | RENDER | renderer-only — falta tabela LTC |
| Luz — IES (LM-63) | — | aditivo | — | — | — | — | `light.ies` | v2 | RENDER | renderer-only — falta parser e textura |
| Luz — unidades físicas lm/cd | — | decisão `[?]` | — | — | — | — | `light.units` | v1.5 | ARQ/RENDER | renderer-only — unidade em conflito (§7) |
| Luz — sombras locais (atlas) | — | aditivo | — | — | — | — | `light.shadows` | v1.5/v2 | RENDER | renderer-only — falta atlas e bias |
| Luz — brilho global (`lighting.brightness`) | — | aditivo | — | — | — | — | `light.brightness` | v1.5 | RENDER/UI | renderer-only — falta modelo e UI |
| Terreno — entidade e plano (`ground.mode`) | ✅ (`Terrain`) | — | ✅ (`UI §7.8`) | ◐ (entidade sim; bloco `terrain` só no contrato) | — | — | `terrain.plane` | v1 (F2) | RENDER | renderer-only — falta renderer |
| Terreno — camadas / splat | — | aditivo | — | — | — | — | `terrain.layers` | v2/F6 | RENDER | renderer-only — falta modelo e shader |
| Grama / vegetação | — | aditivo | — | — | — | — | `vegetation.grass` | v2/F6 | RENDER | renderer-only — falta modelo e scatter |
| Vento em vegetação | — | aditivo | — | — | — | — | `vegetation.wind` | v2/F6 | RENDER | renderer-only — falta tempo determinístico |
| Água — superfície/plano | — | aditivo | — | — | — | — | `water` | v2/F6 | RENDER | renderer-only — falta modelo e passe |
| Água — refração de tela | — | aditivo | — | — | — | — | `water.refraction` | v2 | RENDER | renderer-only — falta scene color/depth |
| Água — caustics próprias | — | aditivo | — | — | — | — | `water.caustics` | v2 | RENDER | renderer-only — falta textura/procedural |
| Câmera — ortográfica | ◐ (`SceneCamera.projection`/`orthoHeight`) | — | — (`UI §7.9`: Ortográfica v2) | ✅ (`orthoHeight`) | — (v1 ignora) | — | `camera.ortho` | v2 | RENDER | renderer-only — falta passe ortográfico e LOD |
| Câmera — two-point (lens shift) | — | aditivo | — | — | — | — | `camera.twoPoint` | v2 | RENDER | renderer-only — falta `lensShift` e projeção |
| Câmera — estéreo SBS (VR é host) | — | aditivo | — | — | — | — | `camera.stereo` | v2 (F5) | RENDER | renderer-only — falta par por olho |
| Câmera — eixo do FOV e aspect explícitos | — (`fovY` só) | aditivo | — | ◐ (`fovY`; sem `aspect`/`fovAxis`) | — | — | `camera.fovAxis` | v1 (F4) | ARQ/RENDER | renderer-only — falta campo e recálculo na captura |
| Settings — presets e qualidade (5 valores) | — (`Project.render` proposto) | aditivo | ◐ (`UI §7.10/§7.11`, não implementada) | ◐ (schema em docs; sem tipo TS/Rust) | — | — | `settings.quality` | v1 (F1–F4) | ARQ/UI | renderer-only — falta modelo e renderer |
| Settings — presets editáveis pelo usuário | — | aditivo | — | — | — | — | `settings.presets` | v2 | UI | renderer-only — falta modelo e UI |
| Settings — resolução e formatos de saída | ◐ (`Project.render.output` proposto) | aditivo | ◐ (`UI §7.11`) | ✅ (`output` do job) | — | — | `settings.resolution` | v1 (F4) | RENDER | renderer-only — falta renderer e persistência |
| Settings — escala de prévia / auto-resolução | — | aditivo | ◐ (`previewScale` em `UI §7.10`) | — | — | — | `settings.upscale` | v2 | RENDER | renderer-only — falta modelo e política |
| Upscaler temporal/espacial (FSR/DLSS/XeSS) | — | aditivo | — (F6 em `UI §7.10`) | — | — | — | `upscale.fsr` | F6 | RENDER | renderer-only — falta integração e máscara reativa |
| Pós — bloom | ◐ (`settings.grade.bloom`, só no fio) | aditivo (`Project.render`) | ◐ (`UI §7.9`) | ✅ (`grade.bloom`) | — | — | `post.bloom` | v1 (F4) | RENDER | renderer-only — falta passe e modelo |
| Pós — DOF | — (sem campo em `settings`) | aditivo `[?]` | — | — | — | — | `post.dof` | v1 (still, F4) | RENDER/ARQ | renderer-only — falta campo no schema |
| Pós — motion blur | — | aditivo `[?]` | — | — | — | — | `post.motionBlur` | v2 (F5 vídeo) | RENDER | renderer-only — falta campo e vetores |
| Pós — TAA | ◐ (`quality.temporalAA`, só no fio) | aditivo | ◐ (`UI §7.10`) | ✅ (`temporalAA`) | — | — | `post.taa` | v1 `[?]` (ver §7) | RENDER | renderer-only — fase divergente entre docs |
| Pós — FXAA | — | aditivo | — | — | — | — | `post.fxaa` | v2 | RENDER | renderer-only — falta passe |
| Camadas EXR/IDs | — | aditivo | — | ✅ (`output.layers`; v1 exige `[]`) | — | — | `layers` | v2 | RENDER | renderer-only — falta renderer (C16) |
| Panorama equirretangular | — | aditivo | ◐ (`FLUXO §8`) | ✅ (`panorama` do job) | — | — | `panorama` | v2 (F5) | RENDER | renderer-only — falta stitch e encode |
| Vídeo (path/codec) | — | aditivo | ◐ (`FLUXO §8`) | ✅ (`path` do job) | — | — | `video` | v2 (F5) | RENDER | renderer-only — falta FFmpeg/WebCodecs |

> **Nota sobre `terrain.plane`, `layers`, `panorama` e `video`:** são flags **já exigidas** pelo check em
> `PROTOCOLO §2.1` (`REQUIRED_FEATURES`), junto com `mesh.inline` e `mesh.blob`. Não renomear. A linha
> `terrain.plane` acima representa o **piso mínimo** (entidade + plano de fallback), não as camadas de terreno.
>
> **Nota sobre fases:** `v1` = F1–F4 (serviço, raster PBR, atmosfera, pós + still + galeria); `v1.5` = luzes
> analíticas sem BVH (`SPEC-ILUMINACAO §7.2`); `v2` = F5/F6 (panorama, vídeo, RT/ReSTIR); `F6` = qualidade alta
> opcional (BVH, denoise, upscalers).

<!-- CONTINUA -->
