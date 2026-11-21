# Matriz de testes da v1 (F0.33)

**Task:** F0.33 · **Data:** 2026-11-21 · **Branch:** `feat/render-enscape-like`
**Status:** proposta operacional para o gate F0. Não altera nenhuma spec; mapeia critérios já normativos para testes
executáveis. Ratificação no gate F0.
**Escopo:** v1 = F1–F4 (still + galeria, orbit/fly, terreno, materiais read-only + overrides). F5 (panorama/vídeo),
v2 e F6 aparecem **apenas** na coluna informativa “Fora da v1”, nunca como gate.
**Fontes:** `CHECKLIST-IMPLEMENTACAO.md`, `TRACEABILITY.md`, `SCHEMAS.md`, `BENCHMARK.md`, `VALIDACAO.md`,
`SPEC-PROJETO-RENDER.md`, `CONTRATO-CENA.md`, `PROTOCOLO.md`, `FLUXO.md`, `FEATURES-PENDENTES-HESTIA.md` e as specs
`enscape-like/SPEC-*`. `CI.md` não existia no snapshot lido (F0.23 em andamento); por isso todo comando agregado é
marcado `[?]` e atribuído à F0.23.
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
- **Fora da v1:** fase futura (v2/F5/F6) apenas informativa; **não** é gate nem entra no CI da v1.
- **Abreviações:** `COLOR` = `SPEC-COLOR-MANAGEMENT` · `CAMERA` = `SPEC-CAMERA-LENTE` · `GI` =
  `SPEC-GI-RT-SOMBRAS` · `MATERIAIS` = `SPEC-MATERIAIS-PBR` · `POST` = `SPEC-POST-AA-LENTE` · `ATMOSFERA-V2` =
  `SPEC-ATMOSFERA-V2` · `COMPLEMENTO` = `SPEC-ATMOSFERA-V2-COMPLEMENTO` · `SPEC-CENA` = `SPEC-CENA-E-CAPTURA` ·
  `CPU-MAPPINGS` = `SPEC-CPU-MAPPINGS` · `QUALIDADE` = `SPEC-QUALIDADE-PRESETS` · `FEATURES` =
  `FEATURES-PENDENTES-HESTIA` · `ARQUITETURA-RUST` = `ARQUITETURA-RUST.md`.
- `[?]` = falta número, fixture ou ferramenta; ver §6. `[O]` = obrigatório no portão local; `[P]` = paridade.

### 1.2 O que “fechar” significa

Um critério só é considerado coberto quando: (a) a linha tem fixture existente e versionada; (b) o comando roda em
CI ou no gate local; (c) a falha aponta o ID; (d) a tolerância é numérica ou explicitamente `[?]`. Golden novo ou
atualizado exige entrada no `CHANGELOG` de `tests/render/reference/` (`BENCHMARK §1.5`).

**Comando por teste.** Cada ID aparece na coluna “Testes” de exatamente um estágio da §4; esse é o comando oficial
do teste. Rodar um ID fora do estágio é smoke, não gate.

---

## 2. Tabela principal

> **Como ler o “Spec”.** A seção citada é a que fecha o critério, não a única que descreve o comportamento. Quando a
> forma do dado e o comportamento estão em documentos diferentes, a célula cita os dois.
>
> **Saída esperada + tolerância.** A coluna “Critério e tolerância” é a saída esperada com o limite; quando a saída é
> arquivo, o critério inclui hash/bytes/resolução. O comando é o do estágio correspondente na §4.

| ID | Área | Spec (arquivo §) | Tipo | Fixture / entrada | Critério e tolerância | Dono | Fase | Gate | Fora da v1 |
|---|---|---|---|---|---|---|---|---|---|
| **T-V1-001** | Contrato de cena | `CONTRATO-CENA §3.1–3.9/§9.1`; `PROTOCOLO §10 #3` | schema | `tests/render/fixtures/scene-snapshot.small.json` + schema de cena a criar `[?]` | Decodifica nos dois lados; `contract:"render-scene/1.2"`, eixos Z-up/right, unidades m/rad; `id` único; `revision` inteira; nenhum campo obrigatório ausente; sem clamp | ARQ | F1 | local | — |
| **T-V1-002** | Contrato de cena | `CONTRATO-CENA §4.1–4.5`; `PROTOCOLO §10 #6` | unit+e2e | `delta.ordem.json`, `delta.salto.json` (a criar) | Aplica só com `baseRevision` = revisão corrente; ordem preservada; salto ⇒ `scene.resync`; delta durante job é bufferizado e aplicado após `done`; coalescência não perde estado | ARQ | F1 | local | — |
| **T-V1-003** | Contrato de cena | `CONTRATO-CENA §5.1/§9.1` | hash | `mesh.hash-conhecido.json` (HSM1, a criar) | BLAKE3 igual ao hash da fixture; 1 `f32` alterado muda o hash; inline e blob do mesmo conteúdo dão o mesmo hash; hash exclui `transform`/`visible`/`name` | RENDER | F1 | local | — |
| **T-V1-004** | Contrato de cena | `CONTRATO-CENA §5.3` | hash | `scene.hash.permutado.json` (a criar) | SHA-256 idêntico ao permutar ordem de entidades/materiais/texturas; muda com geometria/material; ignora câmera, overrides, `revision` e `projectId` | RENDER | F1 | local | — |
| **T-V1-005** | Contrato de cena | `CONTRATO-CENA §3.3/§9.1` (C11) | unit | `blob.60bytes.json` (a criar) | Posições 0–35, padding 36–47, índices 48–59, `byteLength` 60; desalinhamento ⇒ `invalid_scene` | RENDER | F1 | local | — |
| **T-V1-006** | Job/protocolo | `SCHEMAS §2.1–2.3/§9`; `PROTOCOLO §3.6/§3.11` | schema | `docs/render/fixtures/still.request.json`, `still.done.json`, `case.example.json` | Válidos contra os três schemas; `output` só no request e `outputs[]` só no done; 5 presets; `samples=1` inválido; 320…8192 px e ≤64 MP (web ≤4096/lado e 32 MP); `layers` vazio na v1 | ARQ | F1 | local | `jpeg` e `layers` = v2 |
| **T-V1-007** | Job/protocolo | `CHECKLIST §2.1`; `SCHEMAS §10`; `ARQUITETURA-RUST §5.4` | compat | as fixtures acima + `settings.default.json` | Mesma decodificação e re-serialização canônica; `settingsHash` BLAKE3 idêntico nos dois lados; campo desconhecido ignorado nos dois; mesmo erro para o mesmo inválido; igualdade, sem tolerância | ARQ | F1 | local | — |
| **T-V1-008** | Job/protocolo | `PROTOCOLO §3.6/§3.10/§5/§10 #7,#11,#12` | e2e | `job.pins.json` (a criar) | `sceneRevision`/`cameraRev`/`settingsRev` divergentes ⇒ `stale_*`; 1 job ativo (`busy`); progresso ≤10 Hz, monotônico, 0–100 %; `done` terminal; cancelar ⇒ `cancelled` sem `.part`; `done` vence a corrida | RENDER | F1 | local | — |
| **T-V1-009** | Job/protocolo | `SCHEMAS §1.3`; `PROTOCOLO §7` | schema | `settings.invalido.json`, `layers.nao-vazio.json` | Faixa/tipo/`NaN`/`Inf` ⇒ `invalid_settings`; `layers` não vazio ou `objectIdMap:true` ⇒ `unsupported_feature`; campo desconhecido ignorado; **sem clamp**; path traversal/overwrite ⇒ `bad_output` | RENDER | F1 | local | camadas = v2 (C16) |
| **T-V1-010** | Protocolo sem pixels | `PROTOCOLO §0/§3.6/§4.1/§9`; `SPEC-CENA §5.1` | unit | `protocol.pixels.json` (a criar) | `png/jpeg/image/frame/pixels/bitmap/screenshot` ou `data:image/*` ⇒ `image_payload_forbidden`; `done` só com path/handle + hash + bytes; preview em canal separado | RENDER | F1 | local | — |
| **T-V1-011** | Determinismo | `SCHEMAS §4`; `BENCHMARK §3.2`; `PROTOCOLO §10 #18` | hash | REF-praca-v1/S1, settings `capture` | 3 execuções ⇒ 1 hash **por arquivo**; PNG sem tempo e EXR sem `DateTime`; mesmo build/GPU/driver; divergência reprova | RENDER | F2 | local | — |
| **T-V1-012** | Determinismo | `SCHEMAS §4`; `BENCHMARK §3.2 #1–2` | hash | `still.seed42`, `still.seed43`, `still.frame0` | `frameIndex=0`; TAA/upscaler desligados com `deterministic:true`; mesmo seed ⇒ mesmo hash; seed diferente pode mudar só o ruído; preset efetivo registrado em `stats` | RENDER | F2 | local | — |
| **T-V1-013** | Determinismo | `SCHEMAS §4`; `PROTOCOLO §4.5`; C10 | hash | `still.exposicao.auto-off.json`, `auto-fixo.json` | `auto=false` **ou** EV congelado antes do frame 0; `exposureEv` no `done`; duas capturas não divergem por adaptação; UI mostra “exposição fixada para captura” | RENDER/UI | F4 | local | — |
| **T-V1-014** | Determinismo | `SCHEMAS §4`; `SPEC-GI §7.7` | hash | `scene.ordem-A.json`, `scene.ordem-B.json` | Ordem de desenho estável (índices, não hash map); permutar inserção com mesmo `sceneHash` ⇒ mesmo hash; sem dither variável no still | RENDER | F2 | local | — |
| **T-V1-015** | Atmosfera — LUTs | `SPEC-ATMOSFERA-V2 §3.1–3.4/§8.6`; `COMPLEMENTO §6 #15` | unit+perf | `luts.golden.bin` (gerado pelo projeto) | Dimensões 256×64 RGBA32F, 64×16, 256×128×32, 128³ R8, weather 512², cirrus 1024²; mapeamento UV confere texel conhecido; boot < 500 ms; nenhum asset do Enscape | RENDER | F3 | local | — |
| **T-V1-016** | Atmosfera — sol/hora | `SPEC-ATMOSFERA-V2 §1.3/§2.2/§10 #11`; `CPU-MAPPINGS §2.3` | unit | `shots.json` S1–S5 × 4 horas × 2 datas | Altitude/azimute < 0,5° vs SPA; disco com raio 0,52° e terminador 0,004675; `sun.intensity` não altera o disco (inferido na spec); sem `NaN`; tolerância local do disco `[?]` | RENDER | F3 | local | diâmetro/pico vs Enscape = T-V1-059 [P] |
| **T-V1-017** | Atmosfera — exposição | `SPEC-ATMOSFERA-V2 §5.2`; `SPEC-POST §9.2` | unit | `exposure.casos.json` (EV −4…+4) | 64 bins (0,03 EV, offset 0,556); percentis 40/99,5; `EV=log2(L)+3`; +4 stops noturno; clamp 1,5; `a^3,75` ao escurecer; golden próprio, tolerância `[?]` | RENDER | F3 | local | — |
| **T-V1-018** | Atmosfera — nuvens | `SPEC-ATMOSFERA-V2 §4.1–4.4`; `BENCHMARK §7 F3-A3` | golden | REF-praca/S3, density 0/0,3/0,6, `wind.strength=0` | Cobertura monotônica; 0 % não gera nuvem; sombra de nuvem só em pixels sombreados; tempo/seed congelados; sem `NaN`; SSIM/ΔE local `[?]` | RENDER | F3 | local | — |
| **T-V1-019** | Atmosfera — névoa/horizonte | `SPEC-ATMOSFERA-V2 §6/§7.2`; `COMPLEMENTO §4.4/§5.2`; `SCHEMAS §1.1` | unit+schema | `settings.nevoa.json`; `skybox.hdr` próprio + hash | Passos 8/16/32/64/64 por preset; `fog.density=0` é no-op; `horizonPlate` 8 assets + `off`; `uv.y=0,455−2·asin(y)`; HDRI ausente ⇒ céu procedural + aviso; hash do HDRI estável | RENDER | F3 | local | horizonte panorâmico = v2 |
| **T-V1-020** | PBR — BRDF | `SPEC-MATERIAIS §2.2` | unit | `brdf.golden.json` (NdotV/L/H fixos) | D GGX com `β=α²`, V Smith height-correlated, F Schlick; `1/π` aplicado **uma** vez; `spec=0` em `NdotL=0`; energia monotônica; golden próprio, tolerância `[?]` | RENDER | F2 | local | multis scatter/LTC = v2/F6 |
| **T-V1-021** | PBR — F0 | `SPEC-MATERIAIS §2.2/§4.3`; `FEATURES §6.1` | unit | `f0.casos.json` metal 0/0,5/1; specular 0/0,5/1 | `metal=0` ⇒ F0 = 0,04 ± 1e-4; `metal=1` ⇒ difusa 0 e F0 = albedo; specular 0,5⇒0,04, 0⇒0, 1⇒0,16 (clamp); curva monotônica | RENDER | F2 | local | — |
| **T-V1-022** | PBR — normal map | `SPEC-MATERIAIS §2.4`; `COLOR §7.2 #12`; `FEATURES §6.1` | unit+golden | `normal.esfera.png` própria (DirectX) | Decode `2c−1` com `z=abs(z)`; escala 0 = normal geométrica, 1 = normal do mapa; converter DirectX→OpenGL no import; `NaN`/`Inf` rejeitado; silhueta não muda | RENDER | F2 | local | — |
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
| **T-V1-033** | Câmera — unproject | `SPEC-CAMERA §7.5 #1–2`; `§4.3` | unit | `camera.100-uv.json` (a criar) | `unproject(P⁻¹·ndc) ≈ view_pos` com erro < 1e-5; `view_z(1)≈−near`, `view_z(0)≈−far` | RENDER | F1 | local | — |
| **T-V1-034** | Câmera — FOV | `SPEC-CAMERA §3.1/§3.3`; `FEATURES §6.4` | unit | `camera.fov.json`, aspect 16:9 | `tanX = tanY·aspect` com erro < 1e-6; 60° vertical ≠ 60° horizontal; `fovY` default não muda; `camera.fovAxis` anunciada | RENDER | F1 | local | eixo FOV na UI = v2 |
| **T-V1-035** | Câmera — jitter | `SPEC-CAMERA §4.4/§7.5 #5`; `FEATURES §6.5` | unit | `camera.jitter16.json` | Média de 16 jitters = projeção não jitterizada, erro < 1e-6; reprojeção usa a versão não jitterizada | RENDER | F1 | local | TAA = v2 |
| **T-V1-036** | Câmera — reverse-Z | `SPEC-CAMERA §4.3/§7.4/§9 #5` | unit | `depth.reconstruct.json` | No backend com reverse-Z, `d=1→near` e `d=0→far`; reconstrução monotônica em 0,1…1000 m; backend sem reverse-Z usa a codificação declarada; tolerância de profundidade `[?]` | RENDER | F1 | local | — |
| **T-V1-037** | Câmera — orbit/fly | `FLUXO §9 E3`; `UI §6.1` | e2e | `e2e/orbit-fly` (a criar) | Órbita/voo com mouse e teclado; `W` não cria parede nem dispara atalho; câmera do render não altera a 3D nem suja o projeto; delta de cena ≤ 1,5 s sem resetar câmera | UI | F1 | local | — |
| **T-V1-038** | Terreno — modos | `CONTRATO-CENA §3.8`; `FEATURES §6.3` | compat+golden | `ground.project/plane/none` + REF-praca sem Terrain | Três imagens distintas; `project` sem terreno ⇒ `plane` + `render-ground-no-terrain`; valor persistido continua `project`; plano limitado ao `far` e sem sombra própria; `terrain.plane` anunciada | RENDER | F2 | local | `terrain.layers`, vegetação e água = v2/F6 |
| **T-V1-039** | Terreno — hash/LOD | `CONTRATO-CENA §3.8/§5.1`; `FEATURES §6.3` | golden+hash | `terrain.mesh` com 2 LODs | `meshHash` estável; LOD sem crack visível; horizonte limitado ao `far`; sem sombra própria indevida; métrica de crack `[?]` | RENDER | F2 | local | splat/layers = v2 |
| **T-V1-040** | Still 1× | `FLUXO §9 E4`; `BENCHMARK §5.1`; `PROTOCOLO §10 #19` | e2e | REF-praca/S1 1920×1080, `capture` | Resolução exata, independente da janela/viewport; não usa framebuffer do viewport (flag/log); 0 px de UI; PNG+EXR; orçamento 1080p `high` ≤5/15 s é `[R]` e não é gate deste teste | RENDER | F4 | local | — |
| **T-V1-041** | Still 2× | `FLUXO §9 E4`; `BENCHMARK §5.1/§7 F4-S1` | e2e+perf | REF-praca/S1 3840×2160, `capture` | Resolução exata; ≤ 20 s alvo / ≤ 60 s pior; VRAM ≤ 3,0 GB (alvo 1,5); PNG sRGB + EXR linear; alpha quando ligado; 0 px de UI; 3× 1 hash via T-V1-011 | RENDER | F4 | local | — |
| **T-V1-042** | Still 4× / limites | `SCHEMAS §2.3`; `FLUXO §6`; `BENCHMARK §5.1` | e2e+schema | `still.4x.json` 7680×4320 | 33,2 MP ≤ 64 MP e lado ≤ 8192 no desktop; web > 4096/lado ou 32 MP recusa sem clamp (`render-output-limit`); resolução exata; 0 px de UI; tempo `[?]` (BENCHMARK só fixa 4K) | RENDER | F4 | local | web acima de 4096 = v2 |
| **T-V1-043** | Still — integridade | `FLUXO §9 E4`; `PROTOCOLO §5.3` | e2e | `still.existente` + job lento | Arquivo existente não é sobrescrito sem confirmação; progresso fase+% ≤ 10 Hz e monotônico; cancelar remove `.part`; corrida done/cancel mantém `done`; still não suja o projeto | UI | F4 | local | — |
| **T-V1-044** | Galeria — item/thumb | `FLUXO §5.4/§9 E5`; `BENCHMARK §7 F4-S3` | e2e | `gallery.6-stills` (a criar) | 1 captura = 1 item com miniatura (~320 px), formatos, resolução, data e câmera; thumb ≤ 500 ms após `done`; item aparece antes da imagem completa; sem UI na imagem | UI | F4 | local | panorama/vídeo na galeria = F5 |
| **T-V1-045** | Galeria — persistência | `FLUXO §5.4/§9 E5` | e2e+compat | `gallery.reload` + arquivo removido | Sobrevive a reload/reabrir; arquivo ausente = card “ausente” + religar/re-renderizar; filtro/ordenação conferem; sem IndexedDB cai em memória com aviso e download funciona; excluir pede confirmação | UI | F4 | local | restaurar settings da captura = v2 |
| **T-V1-046** | Performance — prévia | `BENCHMARK §4.3.1/§5.1/§5.3` | perf | REF-praca/S1 preview 1080p, 5 warm-up + 10 runs | ≥ 30 fps mediana (alvo 60); frame p95 ≤ 33,3 ms; view em primeiro plano, canvas 1920×1080 real; GPU/driver/versão registrados (`§5.5`) | RENDER | F1 | local | — |
| **T-V1-047** | Performance — sync | `BENCHMARK §5.1`; `CHECKLIST §2.2` | perf | `perf.sync-1m.json` | TTF ≤ 2,0 s (alvo 1,0); boot ≤ 6,0 s (alvo 3,0); snapshot 1 M tri ≤ 3,0 s (alvo 1,5); delta ≤ 150 ms p95 (alvo 50) | RENDER | F1 | local | — |
| **T-V1-048** | Performance — atmosfera | `BENCHMARK §5.1/§5.4`; `SCHEMAS §3.2`; `budgets.json` | perf | `budgets.atmosfera` por preset | ≤ 3/5/6/6/7 ms @1080p; gate em `high` ≤ 6 ms; `capture` ≤ 7 ms; `budgets.json` é fonte única; timestamps, mediana de 120 frames | RENDER | F3 | local | — |
| **T-V1-049** | Performance — memória | `BENCHMARK §5.1/§5.2` | perf | `perf.memoria.json` | Prévia VRAM ≤ 1,0 GB (alvo 512 MB); RSS do worker ≤ 600 MB (alvo 300); pico por `scripts/medir-gpu-memoria.mjs`; memória do still 4K fica em T-V1-041 | RENDER | F1 | local | orçamento web separado (R04) |
| **T-V1-050** | Flags/features | `FEATURES §3.2/§5.2`; `PROTOCOLO §2.2` | schema | `hello.render.features.json` (a criar) | `hello`/`welcome` 1.2 com `events.subscribe` e `render.preview`; 35 flags canônicas; token do fixture/teste = tabela; v1 anuncia só o subset (alpha, metalness, normalScale, fovAxis, terrain.plane, quality.presets, output.resolution, quality.upscale, post.bloom, post.dof, post.taa); alias (`lights`, `ortho`, `displacement`) fora de fixture novo | ARQ | F1 | local | 24 demais flags = v2/F5/F6 |
| **T-V1-051** | Flags/features | `FEATURES §4 #6`; `PROTOCOLO §7` | schema | `feature.nao-anunciada.json` | Campo de feature não anunciada ⇒ `unsupported_feature`; nenhum fallback silencioso; flag com typo fica invisível e o check de contrato reprova; campo obrigatório sem flag = erro, não clamp | RENDER | F1 | local | — |
| **T-V1-052** | Migração `Project.render` | `SPEC-PROJETO-RENDER §7.2 T-R1/T-R2` | unit | `project.render.full.json` (F1) | Igualdade profunda no round-trip; `schemaVersion` final; desconhecidos preservados nos três níveis; projeção os ignora; nenhum campo perdido | ARQ | F1 | local | — |
| **T-V1-053** | Migração `Project.render` | `SPEC-PROJETO-RENDER §7.2 T-R3` | unit | `project.render.legacy-v30.json` (F1) | Abrir view, navegar e capturar (mock) mantém `render === undefined`; `serializeProject` não contém `"render"`; resto idêntico | ARQ | F1 | local | — |
| **T-V1-054** | Migração `Project.render` | `SPEC-PROJETO-RENDER §7.2 T-R4/T-R4b/T-R5/T-R6`; `§4` | compat | legacy v30; `schemaVersion=99`; `render.version=2` | v30 continua 30 (recomendado) ou vira 31 se aprovado, idempotente; 99 ⇒ `SchemaError`; `render.version` futura preservada crua + aviso `render-version-newer` | ARQ | F1 | local | bump 31 só se o gate aprovar |
| **T-V1-055** | Migração `Project.render` | `SPEC-PROJETO-RENDER §7.2 T-R7/T-R8` | unit | `project.render.partial.json` + host fixo | Sem `render` ⇒ settings efetivo = `settings.default.json` (host controlado); `trueNorthOffset` derivado como C-R7; parcial completa por bloco e não grava até comando | ARQ | F1 | local | — |
| **T-V1-056** | Migração `Project.render` | `SPEC-PROJETO-RENDER §7.2 T-R9–T-R13` | unit | `project.render.out-of-range.json`; `render:"x"`; override órfão | Abre com issues `render-*`; campos viram default, sem clamp; bloco não-objeto semeia em memória; `ground` sem terreno ⇒ aviso; override órfão mantido com aviso; comando inválido não muda o projeto (1 slider = 1 undo) | ARQ | F1 | local | — |
| **T-V1-057** | Migração `Project.render` | `SPEC-PROJETO-RENDER §7.2 T-R14–T-R16/T-R19` | compat+hash | `project.render.full.json`, `project.render.ifc.json`, fixture inválida | Settings projetado valida no schema; `settingsHash` estável; TS e Rust produzem o mesmo canônico/hash; IFC leva o subconjunto portátil e não devolve `output.dir`; glTF/família/catálogo ignoram sem erro; fixture inválida é recusada (prova de dente) | ARQ/IO | F1 | local | IFC completo = F1/F4 (não bloqueia o still) |
| **T-V1-058** | Paridade — 4K | `BENCHMARK §4.3.2 F4` | golden | Enscape 4K REF-praca/S1 (fora do git, SHA-256 no `case.json`) | SSIM ≥ 0,90; ΔE P95 céu ≤ 5, difusos ≤ 6, sombra/chão ≤ 8; histograma ≥ 0,90; P1/P50/P99 ± 0,3 stop; IoU céu ≥ 0,95 | RENDER/COORD | F4 | parity | — |
| **T-V1-059** | Paridade — atmosfera | `BENCHMARK §4.3.2 F3`; `§7 F3-A1–A4` | golden | Enscape S3/S4, 4 horas, nuvens 30/60, névoa | SSIM ≥ 0,85; ΔE céu ≤ 4 limpo / ≤ 6 nublado; perfil ≤ 8 % acima de 5°; hist ≥ 0,85; percentis ± 0,4 stop; disco ± 5 % diâmetro e ± 15 % pico; EV ± 0,3; IoU céu ≥ 0,95 | RENDER | F3 | parity | — |
| **T-V1-060** | Paridade — PBR/sombras | `BENCHMARK §4.3.2 F2`; `§7 F2-C1–C4` | golden | Enscape S1/S2/S5 + esfera metálica | SSIM ≥ 0,90; ΔE difusos ≤ 6; sombra/chão ≤ 8; IoU sombra ≥ 0,85; highlight Δ ≤ 8 px; sem defeito estrutural na revisão | RENDER/COORD | F2 | parity | — |

### 2.1 Cobertura mínima → teste

| Exigência da v1 | Onde está coberta |
|---|---|
| Contrato de cena/snapshot | T-V1-001…005 |
| Request/done (schema + round-trip TS×Rust) | T-V1-006, 007 |
| Determinismo (3 hashes, seed, frameIndex, exposição) | T-V1-011…014 |
| Atmosfera (LUTs/dimensões, sol/hora, nuvens) | T-V1-015…019 |
| PBR (BRDF, F0, normal map, alpha) | T-V1-020…025 |
| Sombras/CSM 4 cascatas | T-V1-026…028 |
| Tone mapping/cor (cinza 18 %, textura sRGB, EXR) | T-V1-024, 029…032 |
| Câmera (reverse-Z, FOV, orbit/fly) | T-V1-033…037 |
| Terreno | T-V1-038, 039 |
| Still 1×/2×/4× (nunca screenshot) | T-V1-040…043 |
| Galeria (round-trip, thumbnails) | T-V1-044, 045 |
| Performance (preview/still) | T-V1-046…049 |
| Flags/features | T-V1-050, 051 |
| Protocolo sem pixels | T-V1-010 |
| Migração `Project.render` | T-V1-052…057 |
| Paridade (informativa até o Windows) | T-V1-058…060 |

---

## 3. Golden set mínimo

Sem assets proprietários: tudo abaixo é procedural, gerado pelo projeto ou metadado textual. Imagens de referência
do Enscape **não** entram neste conjunto; só no portão de paridade, fora do git.

| Golden | Conteúdo | O que prova | Versionado? |
|---|---|---|---|
| **G-01** `REF-praca-v1.json` + `shots.json` | Piso, cubo, esfera, parede, cilindro; S1–S5; sol/data/hora; FOV 60° | Geometria, BRDF, sombra longa, céu dominante, disco solar, interior; base de quase todo golden | sim |
| **G-02** `settings.default.json` | `RenderSettings` canônico default | `settingsHash` estável, defaults, schema | sim |
| **G-03** `still.request.json` / `still.done.json` / `case.example.json` | Job de referência 1920×1080 `capture`; done com `outputs[]`; metadado de case | Forma do fio, round-trip, `output` × `outputs[]`, determinismo | sim |
| **G-04** `scene-snapshot.small.json` + `camera.json` + `blob.60bytes.json` | Snapshot pequeno, câmera, blob alinhado | Contrato de cena, hashes, offsets (C11) | sim |
| **G-05** `project.render.full/partial/legacy-v30/ifc/out-of-range.json` | Render completo com desconhecidos; parcial; v30 sem bloco; subconjunto IFC; inválidos | Migração, defaults, tolerância, IFC, prova de dente do schema | sim |
| **G-06** `gray18.png` + `srgb.ramp.png` + `checker1m.png` | Patch 18 %, rampa sRGB, xadrez 1 m | Encode/decode, textura sRGB, produto linear, mip/filtro, ΔE | sim |
| **G-07** `exr.hdr.exr` | EXR linear próprio com pico > 1,0 | HDR, sem clamp, sem `inf`/`NaN`, chromaticities | sim |
| **G-08** `luts.golden.bin` + `brdf.golden.json` + `exposure.casos.json` | Texels das LUTs, amostras de BRDF, casos de EV | Dimensões/mapeamento das LUTs, BRDF, auto-exposição — gerados pelo nosso código, nunca payload do Enscape | sim |
| **G-09** `acne.plano-inclinado` + `shadow.contato` | Plano inclinado 4K; S2 com sombra de contato; cloud shadow on/off | Acne, cascatas, penumbra, sombra de nuvem | sim (1080p/4K só local) |
| **G-10** `terrain.mesh` 2 LODs + `ground.project/plane/none` | Terreno e três modos de piso | Terreno, fallback, horizonte, LOD | sim |
| **G-11** `gallery.6-stills` | 6 stills (1×, 2×, 4×, alpha, PNG+EXR, captura antiga) | Galeria, miniaturas, ordenação, “ausente”, round-trip | sim (metadados + thumbs) |
| **G-12** `hello.render.features.json` | `hello`/`welcome` com as 35 flags | Flags canônicas, subset v1, alias, typo | sim |

**Regra de ouro do golden:** PNG 1080p ≤ ~2 MB por caso (`BENCHMARK §6`); 4K só quando o caso exige (T-V1-041/042),
e sem virar “hero” de release no git. Golden novo/atualizado exige `CHANGELOG` e bump de `sceneVersion` quando a
geometria/materiais mudarem (`BENCHMARK §1.5`).

---

## 4. Ordem de execução no CI

O CI roda do mais barato/determinístico para o mais caro. Nenhum estágio lento compensa um contrato quebrado.

| Estágio | O que roda | Testes | Comando | Quando |
|---|---|---|---|---|
| **0 — Contratos** | Schemas, fixtures, orçamentos, flags, links | 001, 006, 007, 009, 010, 050, 051, 052…057 | `node scripts/check-render-contracts.mjs --strict` · `npx vitest run tests/render/contract` `[?]` · `cargo test -p render-protocol` `[?]` | todo PR que toca `docs/render/`, `packages/model`, `packages/plugin-api` ou `crates/render*` |
| **1 — Rápido** | Unit/schema/hash, sem GPU | 002…005, 008, 012…014, 016, 017, 019, 020, 021, 026, 029, 031, 033…036, 052…056 | `npx vitest run tests/render/unit` `[?]` · `cargo test -p render-core -p render-atmosphere -p render-post` `[?]` | todo PR de código de render; < 5 min |
| **2 — Médio** | Golden interno, comparação com tolerância | 011, 015, 018, 022…025, 027, 028, 030, 032, 038, 039 | `cargo test -p render-raster --features golden` `[?]` · `npx vitest run tests/render/golden` `[?]` · `npx vite-node scripts/compare-render.mts --golden …` `[?]` | merge para a branch de fase; nightly |
| **3 — Lento (perf)** | fps, frame time, VRAM, still, atmosfera | 041, 042, 046…049 | `npm run test:perf` · `npm run perf:browser -- --view render --case REF-praca-v1@1/S1-frontal --out tests/render/out/benchmark` · `cargo bench -p hestia-renderer` | label `perf`; gate de fase; nunca em todo push |
| **4 — Lento (e2e)** | View, job, galeria, orbit/fly | 037, 040, 043…045 | `node tests/e2e/render-still.mjs` `[?]` · `node tests/e2e/render-gallery.mjs` `[?]` · `node tests/e2e/orbit-fly.mjs` `[?]` | gate F4; nightly |

**Notas de execução**

- `node scripts/check-render-contracts.mjs --strict` **existe** (F0.23 — entregue; confirmado na F0.43:
  `CI.md` + npm `check:render-contracts` presentes, `--strict` APROVADO) e é o único comando de
  contrato pronto neste snapshot. `CI.md` e o wiring npm dos estágios 1–4 **não existem neste snapshot**; por isso
  `[?]` e dono COORD/F0.23.
- O estágio 0 valida os fixtures de `docs/render/fixtures/`; a cópia para `tests/render/contract/fixtures/` é F1
  (`CHECKLIST §2.1`) e deve ser validada quando existir.
- Perf nunca é “melhor run”: 5 warm-up, 10 runs, mediana e p95 (`BENCHMARK §5.3`). Relatório sem GPU/driver/versão
  (`§5.5`) é inválido.
- Falha de golden por mudança intencional exige `CHANGELOG`; falha de hash nunca é “atualizar golden”.

---

## 5. Portão local × paridade

| Portão | Ambiente | O que roda | Testes | Fecha fase? |
|---|---|---|---|---|
| **Local [O]** | Linux, GPU local, sem Enscape | Estágios 0–4, exceto `parity`; golden interno, determinismo, orçamento, revisão visual | 001…057 | **Sim** (F1–F4) |
| **Paridade [P]** | Windows com Enscape licenciado, pós-F4 | Captura Enscape do mesmo `case.json`; SSIM/ΔE/histograma/máscaras | 058…060 | **Não**; entra no relatório de paridade |
| **Web (decisão A)** | Navegador, GPU do browser | Still ≤ 4096 px/lado e 32 MP; orçamentos medidos separadamente | 042, 046 (variante web) | Não substitui desktop |

- **O que só existe no Windows:** captura do Enscape, métricas vs Enscape (SSIM, ΔE, M4/M5, M8), calibração de
  presets contra a referência. Nada disso bloqueia F1–F4 (C07; `BENCHMARK §4.3.1/§4.3.2`).
- **O que o Linux não faz:** rodar Enscape; comparar imagem do Enscape em gate. O Linux faz golden interno,
  determinismo, orçamento, protocolo e e2e de navegador.
- **Imagens do Enscape:** fora do git, com SHA-256 no `case.json`; o gate local falha se um teste `local` tentar ler
  `tests/render/reference/images/` (`CHECKLIST §3`).
- **Calibração:** um limite `[P]` que estoure por limitação conhecida (ex.: GI ausente) é ajustado **uma vez**, com
  `CHANGELOG`; nunca por exceção em cima de um run (`BENCHMARK §4.3.2`).

---

## 6. Lacunas

Testes que ainda **não** têm fixture, tolerância numérica ou ferramenta. `[?]` na tabela principal aponta para cá.
Nenhuma lacuna é “aprovada por omissão”: ou fecha no gate, ou o critério não entra na v1.

| ID | Teste(s) | O que falta | Dono | Fase | Como fecha |
|---|---|---|---|---|---|
| **L-01** | T-V1-016 | Tolerância local do disco solar (a spec só dá o valor 0,52°, não a faixa) | RENDER | F3 | calibrar no golden interno e registrar o número |
| **L-02** | T-V1-018 | SSIM/ΔE local para nuvens 0/30/60 % | RENDER | F3 | golden + limite documentado |
| **L-03** | T-V1-020 | Tolerância do golden de BRDF | RENDER | F2 | congelar golden e definir épsilon |
| **L-04** | T-V1-027, 028 | Métrica de “sem acne” e de penumbra (hoje só “sem defeito visível”) | RENDER | F2/F3 | máscara + SSIM/ΔE por região |
| **L-05** | T-V1-036 | Tolerância de reconstrução de profundidade | RENDER | F1 | definir épsilon por faixa near/far |
| **L-06** | T-V1-039 | Métrica de crack de LOD | RENDER | F2 | teste de silhueta/heat map com limite |
| **L-07** | T-V1-042 | Orçamento do still 4× (BENCHMARK só fixa 4K) | RENDER | F4 | medir e propor limite no gate |
| **L-08** | T-V1-044 | Formato/tamanho máximo da miniatura (FLUXO diz ~320 px, não dá bytes) | UI | F4 | fixar WebP/JPEG e teto |
| **L-09** | T-V1-046…049 | GPU/driver de referência e baseline por máquina (R09 aberto) | RENDER/COORD | F1 | registrar baseline em `benchmark/baselines/` |
| **L-10** | T-V1-042, 046 | Orçamentos web separados (R04 aberto) | RENDER | F1/F4 | medir no browser e criar bloco web |
| **L-11** | Estágios 0–4 (wiring) | `CI.md` e entrada npm `check:render-contracts` **existentes** desde a F0.23 (F0.43 confirmou `--strict` APROVADO, exit 0); os paths de teste restantes (`tests/render/contract/fixtures`) são F1 | COORD | F0.23/F1 | resolvida no essencial — comandos e política em `CI.md §1–§3` |
| **L-12** | 001…005, 015, 020…023, 033…036, 044, 050, 052…057 | Fixtures e schema de cena ainda não criados (snapshot/delta/hash/blob/LUT/BRDF/normal/alpha/câmera/galeria/flags/`project.render`) | ARQ/RENDER/UI | F1 | criar em `tests/render/fixtures/` e versionar |
| **L-13** | T-V1-007, 057 | Canonicalização JSON (ordem de chaves/números) TS×Rust | ARQ | F1 | fixture com hash fixo nos dois lados |
| **L-14** | C20 (estados `idle`/`empty`) | Teste de estado da view para “vazio” × `idle` não está nesta matriz | UI | F1 | adicionar em E1/E2 ou aceitar como fora do escopo de render |

---

## 7. Relação com `TRACEABILITY` e `CHECKLIST`

1. **Fonte do ID.** Cada linha desta matriz nasce de um critério de spec/CHECKLIST/TRACEABILITY. O ID `T-V1-xxx` é
   estável: renomear teste é mudar a linha, não reciclar o número.
2. **Onde o ID aparece.** Na revisão do gate, `TRACEABILITY.md` ganha uma coluna `Teste` nas linhas Cxx e o
   `CHECKLIST-IMPLEMENTACAO.md` ganha `Teste:` no item correspondente. Esta task **não** edita esses arquivos; a
   coluna é aplicada pelo dono/coordenador (F0.31/F0.22).
3. **Regra de órfão.** Teste sem Cxx/feature é órfão e não entra na v1; critério sem teste é lacuna (§6) e não fecha
   gate. O check de contrato pode listar IDs órfãos, mas não substitui a revisão.
4. **Rastreabilidade de fase.** O mesmo ID pode rodar em mais de uma fase (ex.: determinismo), mas o gate é o da
   coluna `Fase`; rodar antes é smoke, não aprovação.

### 7.1 Mapa Cxx → teste

| Código | Teste(s) | Observação |
|---|---|---|
| C01 | 015, 019 | Hierarquia da atmosfera V2 |
| C02 | — | Documental (codec resolvido) |
| C03 | 006, 007 | `output` × `outputs[]` |
| C04 | 006, 007 | Request de benchmark válido |
| C05 | 006, 026, 050 | Cinco valores de qualidade |
| C06 | 026, 035, 050 | CSM/PCSS, TAA/jitter, AA/FXAA off |
| C07 | 058, 059, 060 | Local × paridade |
| C08 | 040, 041, 042 | `r_captureOriginalRes = 0` |
| C09 | 024, 029, 031, 032 | Cor/GBuffer/EXR |
| C10 | 011, 012, 013 | Determinismo/exposição |
| C11 | 005 | Blob alinhado |
| C12 | 050 | `events.subscribe`/`render.preview` no handshake |
| C13 | 048 | Orçamento de atmosfera |
| C14 | 030 | Bloom antes de sharpen; tonemap depois |
| C15 | — | Panorama/vídeo = F5 |
| C16 | 009 | `layers` recusado na v1 |
| C17 | 038, 039 | Terreno v1; vegetação/água v2 |
| C18 | 006, 007 | `REF-praca-v1.json`, nunca `.hip` |
| C19 | 019 | 8 horizon plates + `off` |
| C20 | — (L-14) | `idle` × `emptyReason` |
| C21 | 006 | `samples` sem “1 amostra” |
| C22 | 006, 007, 055, 057 | Settings canônico e projeção |
| C23 | 026, 050 | F0.16 reconciliada |
| C24 | — (L-11) | Plano/CI |
| C25 | 032, 058 | Fórmula M2/ΔE2000 |
| C26 | — | Editorial |

### 7.2 Top 10 e riscos

- Top 10: 2 → 007; 4 → 058…060; 6 → 006; 8 → 011…014; 10 → 050/051.
- R01 (schema muda) → 007; R04 (web) → L-10; R05 (still não determinístico) → 011…013; R09 (iGPU 4K) → L-09;
  R12 (docs em paralelo) → esta matriz é o snapshot congelado do gate.

---

## 8. Fora da v1 (informativo)

Não entram no gate F1–F4; a coluna “Fora da v1” da tabela só registra a fase futura. Nenhuma flag correspondente é
anunciada na v1 (`FEATURES §5.2`).

| Item | Fase | Por que não é v1 |
|---|---|---|
| Panorama 4096, estéreo, costura | F5 | Contrato próprio; sem gate/caso na v1 |
| Vídeo, motion blur, progresso por frame | F5 | Encoder/FFmpeg; fora do still |
| `layers`/`objectIdMap`, EXR de camadas | v2 | C16: contrato aceito, implementação v2 |
| Água, vegetação/grama, `terrain.layers` | v2/F6 | C17: v1 = terreno apenas |
| Câmera ortográfica, two-point, estéreo | v2/F5 | Exige LOD/culling e captura próprios |
| FXAA, TAA com histórico, upscalers (FSR/DLSS/XeSS) | v2/F6 | Captura v1 é sem AA; FXAA é v2 |
| RT/ReSTIR/path tracing, denoise NRD | v2/F6 | GI v1 é IBL+GTAO; orçamento e BVH |
| Emissivo, IOR, transmissão, specular, height, alphaCutoff, clearcoat/subsurface | v2 | Exigem campo + migração + passe |
| Luzes de área/IES/hemisférica, LTC | v2 | Sem caso de benchmark na v1 |
| LUT/CC 3D, lens star, art mode | v2 | Pós v1 mínimo |

---

## 9. Critérios de pronto desta task (F0.33)

- [x] 60 testes com ID, spec, fixture, critério/tolerância, dono, fase e gate.
- [x] Cobertura mínima da v1 mapeada (§2.1).
- [x] Golden set mínimo sem asset proprietário (§3).
- [x] Ordem de CI rápido → médio → lento com comandos (§4).
- [x] Portão local × paridade separado (§5).
- [x] Lacunas com dono e fase, sem tolerância inventada (§6).
- [x] Regra de rastreabilidade `TRACEABILITY`/`CHECKLIST` (§7).
- [x] Nenhum arquivo existente alterado; nenhum commit.

