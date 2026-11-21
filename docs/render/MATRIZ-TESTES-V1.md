# Matriz de testes da v1 (F0.33)

**Task:** F0.33 · **Data:** 2026-11-21 · **Branch:** `feat/render-enscape-like`
**Status:** proposta operacional para o gate F0. Não altera nenhuma spec; mapeia critérios já normativos para testes
executáveis. Ratificação no gate F0.
**Escopo:** v1 = F1–F4 (still + galeria, orbit/fly, terreno, materiais read-only + overrides). F5 (panorama/vídeo),
v2 e F6 aparecem **apenas** na coluna informativa “Fora da v1”, nunca como gate.
**Fontes:** `CHECKLIST-IMPLEMENTACAO.md`, `TRACEABILITY.md`, `SCHEMAS.md`, `BENCHMARK.md`, `VALIDACAO.md`,
`SPEC-PROJETO-RENDER.md`, `CONTRATO-CENA.md`, `PROTOCOLO.md`, `FLUXO.md`, `FEATURES-PENDENTES-HESTIA.md` e as specs
`enscape-like/SPEC-*`. `CI.md` **não existe** nesta data (F0.23 pendente); por isso todo comando agregado é marcado
`[?]` e atribuído à F0.23.
**Regra de material:** nenhuma fixture usa asset proprietário do Enscape. Cenas, LUTs, texturas e goldens são
procedurais/gerados pelo projeto; imagens do Enscape só entram na paridade **[P]**, fora do git, com SHA-256 no
`case.json` (`BENCHMARK §6`).

---

## 1. Princípios

1. **Todo teste tem ID, spec de origem, fixture/entrada, saída esperada, tolerância e comando.** Sem os cinco, é
   intenção, não teste.
2. **Sem teste não fecha critério; sem critério não entra na v1.** Um critério de aceite sem linha nesta matriz é
   lacuna declarada (§6), não aprovação tácita.
3. **Determinismo antes de precisão.** O mesmo job, build, GPU e driver produz o mesmo hash; a comparação visual
   vem depois (`BENCHMARK §0.4`, `§3.2`).
4. **Golden é nosso, não do Enscape.** O portão local compara o Hestia com o golden interno do Hestia
   (`BENCHMARK §4.3.1`); a paridade com o Enscape é outro portão, no Windows, pós-F4 (`§4.3.2`).
5. **Tolerância só existe se a spec dá o número.** Quando não dá, a célula diz `[?] definir no gate` e o teste entra
   em §6. Nunca se inventa limite para “fechar” a fase.
6. **O teste é executável no Linux.** Nenhum teste `local` depende de Enscape, Windows, arquivo `.hip` ou screenshot
   de viewport (`CHECKLIST §3`, `VALIDACAO §1`).
7. **Um ID, um dono, uma fase.** Dono é quem conserta o teste vermelho; fase é quando ele vira gate (F1–F4). Mudança
   de dono/fase é alteração desta matriz, não do teste.

### 1.1 Legenda

- **Tipo:** `unit` (numérico no crate/TS) · `schema` (contrato/JSON Schema/flags) · `golden` (imagem de referência
  interna) · `hash` (3 execuções → 1 hash) · `perf` (orçamento medido) · `compat` (arquivo/round-trip/versão
  anterior) · `e2e` (view, job, galeria).
- **Gate:** `local` (Linux, sem Enscape) · `parity` (Windows + Enscape licenciado, pós-F4).
- **Fase:** F1 (serviço/protocolo/view), F2 (PBR/sombras/terreno), F3 (atmosfera), F4 (still/galeria).
- **Dono:** ARQ (contrato/modelo/protocolo), RENDER (renderer/passes), UI (view/galeria), IO (IFC), COORD
  (CI/gate/benchmark).
- `[?]` = falta número, fixture ou ferramenta; ver §6. `[O]` = obrigatório no portão local; `[P]` = paridade.

### 1.2 O que “fechar” significa

Um critério só é considerado coberto quando: (a) a linha tem fixture existente e versionada; (b) o comando roda em
CI ou no gate local; (c) a falha aponta o ID; (d) a tolerância é numérica ou explicitamente `[?]`. Golden novo ou
atualizado exige entrada no `CHANGELOG` de `tests/render/reference/` (`BENCHMARK §1.5`).

---

## 2. Tabela principal

> **Como ler o “Spec”.** A seção citada é a que fecha o critério, não a única que descreve o comportamento. Quando a
> forma do dado e o comportamento estão em documentos diferentes, a célula cita os dois.

| ID | Área | Spec (arquivo §) | Tipo | Fixture / entrada | Critério e tolerância | Dono | Fase | Gate | Fora da v1 |
|---|---|---|---|---|---|---|---|---|---|
| **T-V1-001** | Contrato de cena | `CONTRATO-CENA §3.1–3.9/§9.1`; `PROTOCOLO §10 #3` | schema | `tests/render/fixtures/scene-snapshot.small.json` + schema de cena a criar `[?]` | Decodifica nos dois lados; `contract:"render-scene/1.2"`, eixos Z-up/right, unidades m/rad; `id` único; `revision` inteira; nenhum campo obrigatório ausente; sem clamp | ARQ | F1 | local | — |
| **T-V1-002** | Contrato de cena | `CONTRATO-CENA §4.1–4.5`; `PROTOCOLO §10 #6` | unit+e2e | `delta.ordem.json`, `delta.salto.json` (a criar) | Aplica só com `baseRevision` = revisão corrente; ordem preservada; salto ⇒ `scene.resync`; delta durante job é bufferizado e aplicado após `done`; coalescência não perde estado | ARQ | F1 | local | — |
| **T-V1-003** | Contrato de cena | `CONTRATO-CENA §5.1/§9.1` | hash | `mesh.hash-conhecido.json` (HSM1, a criar) | BLAKE3 igual ao hash da fixture; 1 `f32` alterado muda o hash; inline e blob do mesmo conteúdo dão o mesmo hash; hash exclui `transform`/`visible`/`name` | RENDER | F1 | local | — |
| **T-V1-004** | Contrato de cena | `CONTRATO-CENA §5.3` | hash | `scene.hash.permutado.json` (a criar) | SHA-256 idêntico ao permutar ordem de entidades/materiais/texturas; muda com geometria/material; ignora câmera, overrides, `revision` e `projectId` | RENDER | F1 | local | — |
| **T-V1-005** | Contrato de cena | `CONTRATO-CENA §3.3/§9.1` (C11) | unit | `blob.60bytes.json` (a criar) | Posições 0–35, padding 36–47, índices 48–59, `byteLength` 60; desalinhamento ⇒ `invalid_scene` | RENDER | F1 | local | — |
| **T-V1-006** | Job/protocolo | `SCHEMAS §2.1–2.3/§9`; `PROTOCOLO §3.6/§3.11` | schema | `fixtures/still.request.json`, `still.done.json`, `case.example.json` | Válidos contra os três schemas; `output` só no request e `outputs[]` só no done; 5 presets; `samples=1` inválido; 320…8192 px e ≤64 MP (web ≤4096/lado e 32 MP); `layers` vazio na v1 | ARQ | F1 | local | `jpeg` e `layers` = v2 |
| **T-V1-007** | Job/protocolo | `CHECKLIST §2.1`; `SCHEMAS §10`; `ARQUITETURA-RUST §5.4` | compat | as fixtures acima + `settings.default.json` | Mesma decodificação e re-serialização canônica; `settingsHash` BLAKE3 idêntico nos dois lados; campo desconhecido ignorado nos dois; mesmo erro para o mesmo inválido; igualdade, sem tolerância | ARQ | F1 | local | — |
| **T-V1-008** | Job/protocolo | `PROTOCOLO §3.6/§3.10/§5/§10 #7,#11,#12` | e2e | `job.pins.json` (a criar) | `sceneRevision`/`cameraRev`/`settingsRev` divergentes ⇒ `stale_*`; 1 job ativo (`busy`); progresso ≤10 Hz, monotônico, 0–100 %; `done` terminal; cancelar ⇒ `cancelled` sem `.part`; `done` vence a corrida | RENDER | F1 | local | — |
| **T-V1-009** | Job/protocolo | `SCHEMAS §1.3`; `PROTOCOLO §7` | schema | `settings.invalido.json`, `layers.nao-vazio.json` | Faixa/tipo/`NaN`/`Inf` ⇒ `invalid_settings`; `layers` não vazio ou `objectIdMap:true` ⇒ `unsupported_feature`; campo desconhecido ignorado; **sem clamp**; path traversal/overwrite ⇒ `bad_output` | RENDER | F1 | local | camadas = v2 (C16) |
| **T-V1-010** | Protocolo sem pixels | `PROTOCOLO §0/§3.6/§4.1/§9`; `SPEC-CENA §5.1` | unit | `protocol.pixels.json` (a criar) | `png/jpeg/image/frame/pixels/bitmap/screenshot` ou `data:image/*` ⇒ `image_payload_forbidden`; `done` só com path/handle + hash + bytes; preview em canal separado | RENDER | F1 | local | — |
| **T-V1-011** | Determinismo | `SCHEMAS §4`; `BENCHMARK §3.2`; `PROTOCOLO §10 #18` | hash | REF-praca-v1/S1, settings `capture` | 3 execuções ⇒ 1 hash **por arquivo**; PNG sem tempo e EXR sem `DateTime`; mesmo build/GPU/driver; divergência reprova | RENDER | F2 | local | — |
| **T-V1-012** | Determinismo | `SCHEMAS §4`; `BENCHMARK §3.2 #1–2` | hash | `still.seed42`, `still.seed43`, `still.frame0` | `frameIndex=0`; TAA/upscaler desligados com `deterministic:true`; mesmo seed ⇒ mesmo hash; seed diferente pode mudar só o ruído; preset efetivo registrado em `stats` | RENDER | F2 | local | — |
| **T-V1-013** | Determinismo | `SCHEMAS §4`; `PROTOCOLO §4.5`; C10 | hash | `still.exposicao.auto-off.json`, `auto-fixo.json` | `auto=false` **ou** EV congelado antes do frame 0; `exposureEv` no `done`; duas capturas não divergem por adaptação; UI mostra “exposição fixada para captura” | RENDER | F4 | local | — |
| **T-V1-014** | Determinismo | `SCHEMAS §4`; `SPEC-GI §7.7` | hash | `scene.ordem-A.json`, `scene.ordem-B.json` | Ordem de desenho estável (índices, não hash map); permutar inserção com mesmo `sceneHash` ⇒ mesmo hash; sem dither variável no still | RENDER | F2 | local | — |
| **T-V1-015** | Atmosfera — LUTs | `SPEC-ATMOSFERA-V2 §3.1–3.4/§8.6`; `COMPLEMENTO §6 #15` | unit+perf | `luts.golden.bin` (gerado pelo projeto) | Dimensões 256×64 RGBA32F, 64×16, 256×128×32, 128³ R8, weather 512², cirrus 1024²; mapeamento UV confere texel conhecido; boot < 500 ms; nenhum asset do Enscape | RENDER | F3 | local | — |
| **T-V1-016** | Atmosfera — sol/hora | `SPEC-ATMOSFERA-V2 §1.3/§2.2/§10 #11`; `CPU-MAPPINGS §2.3` | unit | `shots.json` S1–S5 × 4 horas × 2 datas | Altitude/azimute < 0,5° vs SPA; disco com raio 0,52° e terminador 0,004675; `sun.intensity` não altera o disco; sem `NaN`; tolerância local do disco `[?]` | RENDER | F3 | local | diâmetro/pico vs Enscape = T-V1-059 [P] |
| **T-V1-017** | Atmosfera — exposição | `SPEC-ATMOSFERA-V2 §5.2`; `SPEC-POST §9.2` | unit | `exposure.casos.json` (EV −4…+4) | 64 bins (0,03 EV, offset 0,556); percentis 40/99,5; `EV=log2(L)+3`; +4 stops noturno; clamp 1,5; `a^3,75` ao escurecer; golden próprio, tolerância `[?]` | RENDER | F3 | local | — |
| **T-V1-018** | Atmosfera — nuvens | `SPEC-ATMOSFERA-V2 §4.1–4.4`; `BENCHMARK §7 F3-A3` | golden | REF-praca/S3, density 0/0,3/0,6, `wind.strength=0` | Cobertura monotônica; 0 % não gera nuvem; sombra de nuvem só em pixels sombreados; tempo/seed congelados; sem `NaN`; SSIM/ΔE local `[?]` | RENDER | F3 | local | — |
| **T-V1-019** | Atmosfera — névoa/horizonte | `SPEC-ATMOSFERA-V2 §6/§7.2`; `COMPLEMENTO §4.4/§5.2`; `SCHEMAS §1.1` | unit+schema | `settings.nevoa.json`; `skybox.hdr` próprio + hash | Passos 8/16/32/64/64 por preset; `fog.density=0` é no-op; `horizonPlate` 8 assets + `off`; `uv.y=0,455−2·asin(y)`; HDRI ausente ⇒ céu procedural + aviso; hash do HDRI estável | RENDER | F3 | local | horizonte panorâmico = v2 |
| **T-V1-020** | PBR — BRDF | `SPEC-MATERIAIS §2.2` | unit | `brdf.golden.json` (NdotV/L/H fixos) | D GGX com `β=α²`, V Smith height-correlated, F Schlick; `1/π` aplicado **uma** vez; `spec=0` em `NdotL=0`; energia monotônica; golden próprio, tolerância `[?]` | RENDER | F2 | local | multis scatter/LTC = v2/F6 |
| **T-V1-021** | PBR — F0 | `SPEC-MATERIAIS §2.2/§4.3`; `FEATURES §6.1` | unit | `f0.casos.json` metal 0/0,5/1; specular 0/0,5/1 | `metal=0` ⇒ F0 = 0,04 ± 1e-4; `metal=1` ⇒ difusa 0 e F0 = albedo; specular 0,5⇒0,04, 0⇒0, 1⇒0,16 (clamp); curva monotônica | RENDER | F2 | local | — |
| **T-V1-022** | PBR — normal map | `SPEC-MATERIAIS §2.4`; `COLOR §7.2 #12`; `FEATURES §6.1` | unit+golden | `normal.esfera.png` própria (DirectX) | Decode `2c−1` com `z=|z|`; escala 0 = normal geométrica, 1 = normal do mapa; converter DirectX→OpenGL no import; `NaN`/`Inf` rejeitado; silhueta não muda | RENDER | F2 | local | — |
| **T-V1-023** | PBR — alpha | `SPEC-MATERIAIS §5.1–5.3`; `FEATURES §6.1` | unit+schema | `alpha.casos.json` opacity 0/0,5/1 | `opacity=1` no passe opaco; `0<opacity<1` no transparente; `material.alpha` anunciada; `material.alphaCutoff`/mask **não** anunciada na v1; 3× hash com `opacity=0,5` | RENDER | F2 | local | `alphaCutoff`/vidro = v2 |
| **T-V1-024** | PBR — textura sRGB | `COLOR §7.2 #4/#7`, `§7.3 #1–2`, `§7.4 T5` | unit | `gray18.png`, `srgb.ramp.png`, `checker1m.png` | Albedo sRGB→linear exato (`*_SRGB`, nunca `pow(2.2)`); normal/roughness lineares; produto de dois 0,5-sRGB = 0,04581 (não 0,25); mips gerados em linear | RENDER | F2 | local | — |
| **T-V1-025** | PBR — override | `CONTRATO-CENA §3.10`; `FEATURES §6.1` | unit+golden | `override.casos.json` + REF-praca | Override muda o shading e **não** o snapshot/`meshHash`/material base; órfão ignorado com aviso; reset volta ao baseline; `params` fora dos 4 campos é ignorado; 3× hash | RENDER | F2 | local | `params` livre = v2 |
| **T-V1-026** | Sombras — CSM/PCSS | `SPEC-GI §1.1/§1.3/§6.1`; `SCHEMAS §3.2` | unit | `presets.matriz.json` | 4 cascatas nos 5 presets; taps 4+4@1024², 8+8@1024², 8+8@2048², 8+8@2048², 8+8@4096²; GI desligada; TAA só na prévia; sem blend estocástico sem TAA | RENDER | F2 | local | RT/híbrido = v2/F6 |
| **T-V1-027** | Sombras — acne | `SPEC-GI §7.8 #1`; `BENCHMARK §7 F2-C1/C2` | golden | `acne.plano-inclinado` 3840×2160 | Sem acne/peter-panning em 4K; sem borda dura entre cascatas; SSIM vs golden ≥ 0,98 (`BENCHMARK §4.3.1`); limiar de “sem acne” `[?]` | RENDER | F2 | local | — |
| **T-V1-028** | Sombras — contato | `SPEC-GI §1.3`; `BENCHMARK §7 F2-C2` | golden | `shadow.contato` S2; `cloudShadow` on/off | Penumbra endurece com a oclusão do céu (monotônica); ligar/desligar cloud shadow muda só pixels sombreados; IoU/ΔE local `[?]` | RENDER | F3 | local | IoU ≥ 0,85 vs Enscape = T-V1-060 [P] |
| **T-V1-029** | Cor — cadeia sRGB | `COLOR §7.4 T1–T6` | unit | `color.chain.json` | Encode 0,18 → 0,46136 (118/255); decode 0,4613 → 0,17995; `pow(2.2)` daria 0,18229 (+1,3 %) e **reprova**; dither ≤ ½ LSB, média ≈ 0; round-trip 8 bits | RENDER | F4 | local | — |
| **T-V1-030** | Cor — tonemap | `COLOR §7.2 #6`, `§7.4 T7`; `SPEC-ATMOSFERA-V2 §5.1`; `SPEC-POST §9.2` | golden | `aces.018.json` | ACES Hill com `M_in`/`M_out`; `toneMapScale` explícito; 0,18 × 2,0 = golden congelado; exposição aplicada 1×; ordem bloom → sharpen → tonemap → encode (C14) | RENDER | F4 | local | LUT/CC 3D = v2 |
| **T-V1-031** | Cor — EXR | `COLOR §7.2 #9`, `§7.4 T8` | unit | `exr.hdr.exr` (golden próprio) | `f32`, sem clamp/gama; pico > 1,0 e ≤ 65504; sem `inf`/`NaN`; chromaticities Rec.709/D65; exposição aplicada documentada | RENDER | F4 | local | camadas EXR = v2 |
| **T-V1-032** | Cor — ΔE/ICC | `COLOR §7.4 T9`; `BENCHMARK §4.1`; R10 | golden | `png.referencia` própria (patch 18 % + rampa) | ΔE2000 do patch 18 % ≤ 1,0 (meta) e P95 ≤ 2,0; PNG 8-bit + `iCCP` sRGB2014; sem encode duplo; EXR→PNG coerente | RENDER | F4 | local | — |
