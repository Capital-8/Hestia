//! Limites de GPU do raster.
//!
//! A escolha desktop × web vem das features `desktop`/`web` (`ARQUITETURA-RUST §2.5`); os
//! números abaixo são anunciados/medidos, não inventados. Todo número não estrutural tem
//! `spec:` no comentário imediatamente acima (check 4 do CI).

// spec: CONTRATO-CENA §7.1.1 — limite de cena reexportado; o efetivo é `min(8.192, maxTextureDimension2D)`.
pub use render_core::params::TEXTURE_MAX_DIM_DESKTOP;
// spec: CONTRATO-CENA §7.1.1 — limite de cena reexportado; o efetivo é `min(teto do preset, 4.096, maxTextureDimension2D)`.
pub use render_core::params::TEXTURE_MAX_DIM_WEB;
// spec: ARQUITETURA-RUST §4.5 / BENCHMARK F1-P1 — canvas de prévia.
pub const PREVIEW_WIDTH: u32 = 1_920;
// spec: ARQUITETURA-RUST §4.5 / BENCHMARK F1-P1 — canvas de prévia.
pub const PREVIEW_HEIGHT: u32 = 1_080;
// spec: ARQUITETURA-RUST §4.5 — escala interna mínima da prévia web.
pub const WEB_PREVIEW_SCALE_MIN: f32 = 0.5;
// spec: ARQUITETURA-RUST §4.5 — escala interna máxima da prévia web.
pub const WEB_PREVIEW_SCALE_MAX: f32 = 1.0;
// spec: ARQUITETURA-RUST §4.5 — working set de GPU alvo no web.
pub const WEB_WORKING_SET_TARGET_MIB: u32 = 256;
// spec: ARQUITETURA-RUST §4.5 — working set de GPU no gate do web.
pub const WEB_WORKING_SET_LIMIT_MIB: u32 = 384;
// --- Sombras do sol (F2.4: CSM de 4 cascatas + PCSS) ------------------------------------------

// spec: SPEC-GI-RT-SOMBRAS §1.1 — `NUM_CASCADES 4`; teto fixo do array de cascatas no uniform.
pub const SHADOW_MAX_CASCADES: usize = 4;
// spec: SPEC-GI-RT-SOMBRAS §7.3 — λ da divisão prática (0 = logarítmica, 1 = linear).
pub const SHADOW_SPLIT_LAMBDA: f32 = 0.75;
// spec: SPEC-GI-RT-SOMBRAS §1.1 — `r_cascadeRange`: distância máxima de visão coberta pelas cascatas (m).
pub const SHADOW_CASCADE_RANGE_M: f32 = 150.0;
// spec: PLANO-F2 §2.4 — blend determinístico entre duas cascatas numa faixa de 10 % antes de split_far.
pub const SHADOW_BLEND_FRACTION: f32 = 0.10;
// spec: PLANO-F2 §2.4 — folga (m) do intervalo de profundidade da luz além do AABB da cena.
pub const SHADOW_DEPTH_PADDING_M: f32 = 1.0;
// spec: SPEC-GI-RT-SOMBRAS §1.2 — deslocamento do receptor ao longo da normal geométrica (texels); calibrado por imagem no F2.4.
pub const SHADOW_NORMAL_OFFSET_TEXELS: f32 = 1.0;
// spec: SPEC-GI-RT-SOMBRAS §1.2 — bias constante (forma `constBias`), em texels da cascata; calibrado por imagem no F2.4.
pub const SHADOW_CONST_BIAS_TEXELS: f32 = 1.0;
// spec: SPEC-GI-RT-SOMBRAS §1.2 — bias de inclinação do receptor; em `shadow.wgsl` o caster já grava
// `SHADOW_CASTER_SLOPE_SCALE = 1.0 * max(|dpdx|, |dpdy|)` afastando do sol e `screen.wgsl` compensa o
// plano por texel via `slope_xy` direcional (`delta = q + 0.5 - uv_texel`). Somar `texel * tan_t` aqui
// duplicava o viés sem teto em metros e fazia o sol da prévia 1024² atravessar telhados de 9,5 cm e
// paredes de 14 cm nas junções.
pub const SHADOW_SLOPE_BIAS_TEXELS: f32 = 0.0;
// spec: SPEC-GI-RT-SOMBRAS §1.2 — teto do `tan θ` (normal geométrica ao sol) no viés por inclinação; com o
// sol quase paralelo à face o `tan` cresce sem limite e o teto evita bias infinito (a luz já é esmaecida).
pub const SHADOW_SLOPE_TAN_MAX: f32 = 64.0;
// spec: SPEC-GI-RT-SOMBRAS §1.2 — teto do deslocamento da origem ao longo da normal geométrica (m): um objeto
// de 2 cm ainda mantém o contato da sombra com o chão (sem "peter-panning" visível).
pub const SHADOW_NORMAL_OFFSET_MAX_M: f32 = 0.01;
// spec: SPEC-GI-RT-SOMBRAS §1.2 — `n·l` até onde o termo do sol entra com terminação suave (`smoothstep`); abaixo
// disso o auto-sombreamento rasante é esmaecido em vez de aparecer como teste binário (ficha W25b).
pub const SHADOW_GRAZING_FADE_COS: f32 = 0.1;
// spec: SPEC-GI-RT-SOMBRAS §1.2 — bias constante do passe de profundidade do CSM, em texels da cascata:
// o caster guarda `q + texel·const` (afastado do sol) antes do teste do receptor; 0 preserva a espessura
// de um painel de 15 mm em todas as cascatas (ficha W63).
pub const SHADOW_CASTER_CONST_TEXELS: f32 = 0.0;
// spec: SPEC-GI-RT-SOMBRAS §1.2 — bias de inclinação do caster: `slopeScale` do `dFdx/dFdy` da profundidade
// por pixel do mapa (1 pixel = 1 texel), em metros de profundidade por metro de plano; cobre a variação do
// plano dentro do texel na origem, sem depender da normal do receptor (ficha W63).
pub const SHADOW_CASTER_SLOPE_SCALE: f32 = 1.0;
// spec: SPEC-GI-RT-SOMBRAS §1.2 — largura do esmaecimento do gate geométrico (`smoothstep(0, f, gn·sol)`):
// a normal facetada do GBuffer aponta para a câmera; se ela também não aponta para o sol, a face vista é
// o lado de trás da superfície e não recebe sol direto (ficha W63).
pub const SHADOW_GEOM_FACING_FADE: f32 = 0.02;
// spec: PLANO-F2 §2.4 — tan(θ) do tamanho aparente da luz com `shadows.sharpness = 0` (penumbra máxima).
pub const SHADOW_LIGHT_TAN_MAX: f32 = 0.05;
// spec: SPEC-GI-RT-SOMBRAS §1.3 — tan(θ) com `shadows.sharpness = 1` (penumbra mínima; disco solar real ≈ 0,0047).
pub const SHADOW_LIGHT_TAN_MIN: f32 = 0.005;
// spec: SPEC-GI-RT-SOMBRAS §1.3 — `LIGHT_RADIUS_FIXED = 2.0`: raio mínimo da busca de bloqueadores (texels).
pub const SHADOW_BLOCKER_MIN_TEXELS: f32 = 2.0;
// spec: PLANO-F2 §2.4 — profundidade de bloqueador considerada pela busca do PCSS (m); fora disso, sem penumbra extra.
pub const SHADOW_BLOCKER_SEARCH_DEPTH_M: f32 = 8.0;
// spec: SPEC-GI-RT-SOMBRAS §1.3 — teto do raio da penumbra (texels da cascata); calibrado por imagem no F2.4.
pub const SHADOW_PENUMBRA_MAX_TEXELS: f32 = 24.0;
// spec: SPEC-GI-RT-SOMBRAS §1.3 — contact hardening sem oclusão do céu na F2 (fator neutro 1).
pub const SHADOW_CONTACT_HARDENING: f32 = 1.0;
// spec: ficha G-sombras §Objetivo — raio mínimo da penumbra em texels da cascata (preserva contato nítido quando Δz → 0).
pub const SHADOW_PENUMBRA_MIN_TEXELS: f32 = 0.25;
// spec: ficha G-sombras §Objetivo — abaixo deste raio (texels) o PCSS usa 1 amostra bilinear direta para contato nítido.
pub const SHADOW_CONTACT_FAST_TEXELS: f32 = 0.35;
// spec: ficha G-sombras §Objetivo — decaimento radial k em 1/(1+k·u²) na ponderação dos bloqueadores do PCSS.
pub const SHADOW_BLOCKER_DIST_WEIGHT: f32 = 3.0;
// spec: ficha G-sombras §Objetivo — amostras base de busca de bloqueadores do CSM na captura still.
pub const SHADOW_PCSS_CAPTURE_BLOCKER_TAPS: u32 = 16;
// spec: ficha G-sombras §Objetivo — amostras base do filtro PCSS do CSM na captura still.
pub const SHADOW_PCSS_CAPTURE_FILTER_TAPS: u32 = 24;
// spec: ficha G-sombras §Objetivo — teto de amostras do filtro PCSS do CSM.
pub const SHADOW_PCSS_MAX_FILTER_TAPS: u32 = 32;
// spec: SPEC-ATMOSFERA-V2 §2.6 — mapa 2D da sombra de nuvem cobre ±2 km em torno da câmera (W25a).
pub const CLOUD_SHADOW_EXTENT_M: f32 = 4000.0;

// --- Materiais e texturas na GPU (F2.2) -------------------------------------------------------

// spec: PLANO-F2 §2.2 — limiar padrão de `alphaMode = mask` (cobertura abaixo dele é descartada; glTF `alphaCutoff` 0,5).
pub const ALPHA_MASK_CUTOFF_DEFAULT: f32 = 0.5;
// spec: SPEC-MATERIAIS-PBR §2.5 — κ da filtragem de especular por variância da normal (Tokuyoshi & Kaplanyan 2019): α'² = α² + min(2σ², κ).
pub const ROUGHNESS_FILTER_KAPPA: f32 = 0.18;
// spec: SPEC-ASSETS-TEXTURAS-STREAMING §5.2 — teto padrão de textura residente na CPU (256 MiB), com evicção LRU.
pub const TEXTURE_CPU_BUDGET_BYTES: u64 = 256 * 1024 * 1024;
// spec: SPEC-ASSETS-TEXTURAS-STREAMING §5.2 — teto padrão de textura residente na GPU (256 MiB), com evicção LRU.
pub const TEXTURE_GPU_BUDGET_BYTES: u64 = 256 * 1024 * 1024;
// spec: SPEC-ASSETS-TEXTURAS-STREAMING §2.4 / SPEC-COLOR-MANAGEMENT §1.2 — o material amostra com trilinear + anisotrópico
// (mesmo 8× do three.js em `texturas3d.ts`); sem isso o piso rasante cintila (entrega visual F2.2b).
pub const MATERIAL_SAMPLER_ANISOTROPY: u16 = 8;
// spec: PLANO-F2 §2.2 — albedo linear do material neutro de fallback (sem material), herdado da F1.
pub const NEUTRAL_ALBEDO_LINEAR: f32 = 0.6;
// spec: PLANO-F2 §2.2 — roughness do material neutro de fallback, herdada da F1 (superfície difusa).
pub const NEUTRAL_ROUGHNESS: f32 = 1.0;
// spec: PLANO-F2 §2.2 — normal plana (128,128,255) usada no slot de normal vazio; o shader não a aplica (flag `normal` = 0).
pub const FLAT_NORMAL_TEXEL: [u8; 4] = [128, 128, 255, 255];
// spec: CONTRATO-CENA §3.4 (W20d) — o emissivo é guardado no GBuffer em 8 bits por canal com codificação
// log1p: `ln(1 + radiance)` normalizado por `ln(1 + 1000)` (teto de `emissive.intensity`, §3.4).
pub const EMISSIVE_GBUFFER_LOG_MAX: f32 = 6.908_755;
// spec: PLANO-F2 §2.1 (W20d) — o specular 0,5 do GBuffer v2 vira 128/255 ao passar por `Rgba8Unorm`; como o
// canal G passa a carregar o emissivo R, o shader reconstrói o valor exato que lia antes.
pub const GBUFFER_SPECULAR_UNORM: f32 = 0.501_960_8;

// Bits de `MaterialGpu::flags.w` (estruturais): bit 0 = `repeat`; os demais dizem qual textura avançada existe.
pub const MATERIAL_FLAG_REPEAT: u32 = 1;
pub const MATERIAL_FLAG_METALNESS_TEXTURE: u32 = 2;
pub const MATERIAL_FLAG_AO_TEXTURE: u32 = 4;
pub const MATERIAL_FLAG_EMISSIVE_TEXTURE: u32 = 8;
// spec: ficha G-materiais §Objetivo.1 — bit 4 de MaterialGpu::flags.w liga anti-repetição estocástica no GBuffer.
pub const MATERIAL_FLAG_ANTI_TILING: u32 = 16;
// spec: vegetação 0.3.0 §2 — bit 5 de MaterialGpu::flags.w marca material de folhagem (verso + translucidez).
pub const MATERIAL_FLAG_FOLIAGE: u32 = 32;
// spec: vegetação 0.3.0 §2 — código em gbuffer.ext.a reservado para folhagem (< 0,5 para o GTAO e > 96 do sheen).
pub const FOLIAGE_EXT_CODE: f32 = 100.0;
// spec: vegetação 0.3.0 §2 — base negativa da classe foliar em emissive_flags.w (-10 - transmissão difusa).
pub const MATERIAL_FOLIAGE_CLASS_BASE: f32 = 10.0;
// spec: ficha G-materiais §Objetivo.1 — cosseno axial mínimo (>= 0,98) para manter atalho planar 1-tap sem mistura triplanar.
pub const TRIPLANAR_AXIS_ALIGN_COS: f32 = 0.98;
// spec: ficha G-materiais §Objetivo.1 — expoente de nitidez da mistura triplanar em faces oblíquas/curvas.
pub const TRIPLANAR_BLEND_POWER: f32 = 4.0;

// --- PBR direto (F2.3: GGX + Smith + Schlick, metal e reflexo do céu) -------------------------

// spec: SPEC-MATERIAIS-PBR §2.1 — piso de roughness perceptual (r ≥ 2e-4) antes de α = r².
pub const ROUGHNESS_FLOOR: f32 = 2e-4;
// spec: SPEC-MATERIAIS-PBR §2.1 — F0 dielétrico = 0,08·specular (specular 0,5 ⇒ 0,04).
pub const DIELECTRIC_F0_SCALE: f32 = 0.08;
// spec: SPEC-MATERIAIS-PBR §2.3 — aproximação de Karis (UE4 mobile): c0 de r4 = r·c0 + c1.
pub const ENV_BRDF_KARIS_C0: [f32; 4] = [-1.0, -0.0275, -0.572, 0.022];
// spec: SPEC-MATERIAIS-PBR §2.3 — aproximação de Karis (UE4 mobile): c1 de r4 = r·c0 + c1.
pub const ENV_BRDF_KARIS_C1: [f32; 4] = [1.0, 0.0425, 1.04, -0.04];
// spec: SPEC-MATERIAIS-PBR §2.3 — aproximação de Karis: expoente de exp2(−9,28·NdotV).
pub const ENV_BRDF_KARIS_EXP: f32 = 9.28;
// spec: SPEC-MATERIAIS-PBR §2.3 — aproximação de Karis: par (−1,04; 1,04) que escala a0.
pub const ENV_BRDF_KARIS_AB: [f32; 2] = [-1.04, 1.04];
// spec: SPEC-COLOR-MANAGEMENT §7.2 — alvo HDR `Rgba16Float`: teto 65504 (f16); um realce quase espelhado é limitado a ele.
pub const HDR_F16_MAX: f32 = 65_504.0;

// spec: ARQUITETURA-RUST §8.1 — VRAM alvo da prévia 1080p no desktop.
pub const PREVIEW_VRAM_TARGET_MB: u32 = 512;
// spec: ARQUITETURA-RUST §8.1 — VRAM no pior caso da prévia 1080p no desktop.
pub const PREVIEW_VRAM_LIMIT_MB: u32 = 1_024;
// spec: SPEC-CAMERA-LENTE §4.2/§4.3 — reverse-Z: a profundidade limpa é o far (`d = 0`).
pub const DEPTH_CLEAR_REVERSE_Z: f32 = 0.0;
// spec: SPEC-POST-AA-LENTE §9.2 — triângulo de tela cheia sem buffer de vértices (3 vértices).
pub const FULLSCREEN_TRIANGLE_VERTICES: u32 = 3;
// spec: PLANO-F2 §2.1 — `gbuffer.material.g`: specular dielétrico padrão (F0 = 0,04 ⇔ specular 0,5).
pub const GBUFFER_SPECULAR_DEFAULT: f32 = 0.5;
// spec: SPEC-CAMERA-LENTE §4.1 — seis planos de frustum em espaço de mundo.
pub const FRUSTUM_PLANE_COUNT: usize = 6;
// spec: CONTRATO-CENA §3.7 — oito cantos de um AABB local.
pub const AABB_CORNER_COUNT: usize = 8;
// spec: SPEC-ATMOSFERA §3 — a irradiância da F1 é um valor médio (1×1), não uma LUT (F3).
pub const SKY_IRRADIANCE_SIDE: u32 = 1;

// --- Oclusão de ambiente e luz hemisférica (F2.5: GTAO + SH9 do céu) --------------------------

// spec: SPEC-GI-RT-SOMBRAS §6.1 — raio de alcance do GTAO em metros (calibrado por imagem no F2.5; W53
// reduz de 1,0 para 0,5 m para cantos e frestas finos, já que o traço de contato cobre a faixa curta).
pub const AO_RADIUS_M: f32 = 0.5;
// spec: SPEC-GI-RT-SOMBRAS §6.1 — faixa de falloff do alcance, como fração do raio (oclusor além disso não conta).
pub const AO_FALLOFF_FRACTION: f32 = 0.2;
// spec: SPEC-GI-RT-SOMBRAS §6.1 — teto do raio de busca em pixels de resolução cheia (evita custo perto da câmera).
pub const AO_RADIUS_MAX_PX: f32 = 128.0;
// spec: SPEC-GI-RT-SOMBRAS §6.1 — bilateral 4×4: peso de profundidade relativo à distância (5 % da profundidade).
pub const AO_BLUR_DEPTH_FRACTION: f32 = 0.05;
// spec: SPEC-GI-RT-SOMBRAS §6.1 — bilateral 4×4: expoente do peso de normal (cos^8).
pub const AO_BLUR_NORMAL_POWER: f32 = 8.0;
// spec: SPEC-GI-RT-SOMBRAS §6.1 — upsample 2×2: peso de profundidade relativo à distância (5 %).
pub const AO_UPSAMPLE_DEPTH_FRACTION: f32 = 0.05;
// spec: PLANO-F2 §2.5 — projeção SH9 do céu: bandas da quadratura em cos θ (ponto médio).
pub const SH_QUAD_BANDS: u32 = 64;
// spec: PLANO-F2 §2.5 — projeção SH9 do céu: segmentos da quadratura em φ (ponto médio).
pub const SH_QUAD_SEGMENTS: u32 = 128;
// spec: PLANO-F2 §2.5 — número de coeficientes SH de banda ≤ 2 (9 termos).
pub const SKY_SH_COUNT: usize = 9;
// spec: PLANO-F2 §2.5 — convolução cosseno de banda 0: A_0 = π (Ramamoorthi & Hanrahan).
pub const SH_BAND_A0: f32 = std::f32::consts::PI;
// spec: PLANO-F2 §2.5 — convolução cosseno de banda 1: A_1 = 2π/3.
pub const SH_BAND_A1: f32 = 2.0 * std::f32::consts::PI / 3.0;
// spec: PLANO-F2 §2.5 — convolução cosseno de banda 2: A_2 = π/4.
pub const SH_BAND_A2: f32 = std::f32::consts::PI / 4.0;
// spec: SPEC-ATMOSFERA §3 — expoente do gradiente analítico do céu (`pow(t, 0.65)`), herdado da F1.
pub const SKY_GRADIENT_EXPONENT: f32 = 0.65;
// spec: PLANO-F2 §2.5 — oclusão especular de Lagarde: inclinação de `exp2(−16·r − 1)`.
pub const LAGARDE_SPEC_OCCLUSION_SLOPE: f32 = 16.0;

// --- Sombras de contato em espaço de tela (W53: `contact_shadow.rs`) ---------------------------

// spec: ficha W53 §Objetivo — traço curto de ~0,3 m na direção da luz (só onde a CSM/o RT não resolvem).
pub const CONTACT_SHADOW_DISTANCE_M: f32 = 0.3;
// spec: ficha W53 §Objetivo — 10 passos no depth buffer (a ficha pede 8–12).
pub const CONTACT_SHADOW_STEPS: u32 = 10;
// spec: ficha W53 §Objetivo — espessura mínima do oclusor (m); menor que isso é o próprio receptor.
pub const CONTACT_SHADOW_THICKNESS_M: f32 = 0.02;
// spec: ficha W53 §Objetivo — espessura proporcional à profundidade linear (m/m), como `GI_THICKNESS_PER_DEPTH`.
pub const CONTACT_SHADOW_THICKNESS_PER_M: f32 = 0.005;
// spec: ficha W53 §Objetivo — deslocamento da origem ao longo da normal geométrica (m), evita auto-interseção.
pub const CONTACT_SHADOW_NORMAL_BIAS_M: f32 = 0.002;
// spec: ficha W53 §Objetivo — fração do traço em que a oclusão começa a esmaecer (borda suave no fim do raio).
pub const CONTACT_SHADOW_FADE_START: f32 = 0.8;
// spec: ficha W53 §Objetivo — orçamento de luzes pontuais/spot por pixel (as mais importantes de `frame_lights`).
pub const CONTACT_SHADOW_MAX_LIGHTS: u32 = 4;
// Estrutural (não é orçamento): lado do grupo de trabalho do compute `contact-shadow` (8×8 pixels).
pub const CONTACT_SHADOW_LOCAL_SIZE: u32 = 8;

// F4.3 (sombra do sol por raio). spec: SPEC-GI-RT-SOMBRAS §7.4 — meio-ângulo do cone solar: 0,2665° (ficha F4.3;
// 0,0046513 rad é o diâmetro aparente do Sol de 0,533° dividido por dois).
pub const RT_SUN_HALF_ANGLE_RAD: f32 = 0.004_651_3;
// spec: SPEC-GI-RT-SOMBRAS §1.5 — deslocamento da origem ao longo da normal: 0,00025 m + 0,000025 × |p| + 0,01 × |z_view|.
pub const RT_ORIGIN_OFFSET_BASE_M: f32 = 0.000_25;
// spec: SPEC-GI-RT-SOMBRAS §1.5 — parcela do deslocamento proporcional à distância de mundo |p|.
pub const RT_ORIGIN_OFFSET_PER_DIST: f32 = 0.000_025;
// spec: SPEC-GI-RT-SOMBRAS §1.5 — parcela do deslocamento proporcional à profundidade linear |z_view|.
// Desvio declarado: a spec dá 0,01; nas unidades do Hestia (m) isso desloca 0,6 m a 60 m e encolhe a sombra
// (medido: 154 px contra 182 px do oráculo). Usa-se 1e-5 (0,6 mm a 60 m), só precisão de ponto flutuante.
pub const RT_ORIGIN_OFFSET_PER_DEPTH: f32 = 1e-5;
// spec: SPEC-GI-RT-SOMBRAS §1.5 — teto do deslocamento da origem do raio crescido pela inclinação (m): o raio
// sai mais da superfície rasante (evita auto-interseção) sem afastar o contato de sombra além de 1 cm.
pub const RT_ORIGIN_OFFSET_MAX_M: f32 = 0.01;
// spec: SPEC-GI-RT-SOMBRAS §1.5 — teto do `tan θ` usado no deslocamento da origem do raio (mesmo motivo de
// `SHADOW_SLOPE_TAN_MAX`: face quase paralela ao sol não gera deslocamento infinito).
pub const RT_SLOPE_TAN_MAX: f32 = 64.0;
// spec: SPEC-GI-RT-SOMBRAS §1.5 — `t_min` base (evita auto-interseção): 1e-3 m.
pub const RT_T_MIN_BASE_M: f32 = 1e-3;
// spec: SPEC-GI-RT-SOMBRAS §1.5 — `t_min` proporcional à profundidade linear |z_view|.
// A spec soma ainda `depthLinear·0,03` (profundidade normalizada de 0 a 1); omitido de propósito: os termos
// em metros já cobrem o erro de reconstrução (~4 mm a 60 m) e 3 cm cortariam sombras de contato.
pub const RT_T_MIN_PER_DEPTH: f32 = 5e-5;
// Estrutural (não é orçamento): lado do grupo de trabalho do compute `shadows-rt` (8×8 pixels).
pub const RT_SHADOW_LOCAL_SIZE: u32 = 8;

// --- Sombra das luzes artificiais pontual/spot por raio (F4.3-estendido/W19a) -----------------

// spec: SPEC-ILUMINACAO-ARTIFICIAL §8.8 — `max_shadow_updates_per_frame` (nosso, default 8): o número de
// luzes com `castShadow` que ganham máscara por quadro. Limite configurável da ficha (ex.: as 8 mais
// relevantes); a seleção usa a mesma importância de `frame_lights.rs`.
pub const RT_LIGHT_SHADOW_MAX: u32 = 8;
// Estrutural (não é orçamento): lado do grupo de trabalho do compute `light-shadow` (8×8 pixels).
pub const RT_LIGHT_SHADOW_LOCAL_SIZE: u32 = 8;
// spec: SPEC-ILUMINACAO-ARTIFICIAL §6.3 — penumbra por amostras no raio da luz; 1 = dura (caso base sem RT multi-amostra).
pub const RT_LIGHT_SHADOW_PENUMBRA_SAMPLES: u32 = 1;
// spec: SPEC-ILUMINACAO-ARTIFICIAL §6.3 — amostras estocásticas sobre o disco emissor na prévia (`balanced`/`high`).
pub const RT_LIGHT_SHADOW_PREVIEW_SAMPLES: u32 = 2;
// spec: SPEC-ILUMINACAO-ARTIFICIAL §6.3 — amostras estocásticas sobre o disco emissor na captura still.
pub const RT_LIGHT_SHADOW_CAPTURE_SAMPLES: u32 = 8;
// spec: SPEC-ILUMINACAO-ARTIFICIAL §6.3 — raio físico da luminária para a penumbra das luzes pontual/spot (m, abertura Ø 16 cm).
pub const RT_LIGHT_SHADOW_PENUMBRA_RADIUS_M: f32 = 0.08;

// --- Máscara do chão do mundo por profundidade (F2.8, `docs/render/PISO-MASCARA.md`) -----------

// spec: PLANO-F2 §2.8 — liga a máscara por profundidade do chão do mundo. Desligada, o chão volta a ser desenhado
// no mesmo passe do projeto (só resta o rebaixamento de 1 cm de `ground.rs`).
pub const GROUND_MASK_ENABLED: bool = true;
// spec: PLANO-F2 §2.8 — o chão some da visão primária onde a geometria do projeto está a menos de 2 cm dele
// (distância vertical, medida pela profundidade do pixel): cobre piso, laje, deck e terreno coplanares.
pub const GROUND_MASK_TOLERANCE_M: f32 = 0.02;
// spec: PLANO-F2 §2.8 — a tolerância cresce com a precisão da profundidade na distância: N passos de
// profundidade (1 passo = 1 ULP `f32` do reverse-Z + erro de reconstrução, em metros). O piso é `GROUND_MASK_TOLERANCE_M`.
pub const GROUND_MASK_DEPTH_STEPS: f32 = 8.0;
// spec: PLANO-F2 §2.8 — erro relativo da reconstrução da posição de mundo a partir da profundidade
// (`inv_view_proj` em `f32`), por metro de distância. Espelho em `gbuffer.wgsl::GROUND_MASK_RECON_REL_ERROR`.
pub const GROUND_MASK_RECON_REL_ERROR: f32 = 4e-6;

// --- Traço em tela do GI (F5.1: `gi_trace.rs`, `shaders/gi_trace.wgsl`) ----------------------

// spec: SPEC-GI-RT-SOMBRAS §2.1 — orçamento de interseções de tela do Enscape por pixel (default 32, HQ 128); aqui é
// o número de raios cosseno por pixel. Escolha nossa para o orçamento de ≤ 2 ms em 1080p, a calibrar no checkpoint 2.
pub const GI_RAYS_HIGH: u32 = 2;
// spec: SPEC-GI-RT-SOMBRAS §2.1 — preset de maior qualidade do traço em tela (HQ). Escolha nossa, calibrar no checkpoint 2.
pub const GI_RAYS_ULTRA: u32 = 4;
// Escolha nossa: iterações máximas do traço em tela (descidas e avanços somados) antes de declarar erro.
pub const GI_SCREEN_MAX_STEPS: u32 = 64;
// spec: SPEC-GI-RT-SOMBRAS §7.5 — alcance do raio secundário em metros; além disso o raio é tratado como céu/BVH.
pub const GI_MAX_DISTANCE_M: f32 = 8.0;
// Escolha nossa: nível inicial da hierarquia de profundidade (células de 4 px) ao lançar o raio.
pub const GI_HIZ_START_LEVEL: u32 = 2;
// Escolha nossa: nível máximo da hierarquia (células de 32 px); o nível efetivo é limitado pelas dimensões da tela.
pub const GI_HIZ_MAX_LEVEL: u32 = 5;
// spec: SPEC-GI-RT-SOMBRAS §2.1 — espessura de fragmento (0,001–0,03 m no Enscape). Escolha nossa mais larga: paredes
// finas abaixo de ~3 cm são atravessadas pelo traço em tela e caem no BVH (F5.2).
pub const GI_THICKNESS_BASE_M: f32 = 0.03;
// spec: docs/render/GI-F5.1.md (espessura `0,03 m + 0,005 × z`) — escolha nossa: parcela da espessura proporcional à
// profundidade linear (m por m), para a precisão do `f32` na distância.
pub const GI_THICKNESS_PER_DEPTH: f32 = 0.005;
// spec: docs/render/GI-F5.1.md (origem `0,002 m + 0,0001 × z`) — escolha nossa: deslocamento da origem do raio ao longo da
// normal (m); mesma ideia de `RT_ORIGIN_OFFSET_*` do BVH.
pub const GI_ORIGIN_OFFSET_M: f32 = 0.002;
// spec: docs/render/GI-F5.1.md (origem `0,002 m + 0,0001 × z`) — escolha nossa: parcela do deslocamento da origem
// proporcional à profundidade linear (m por m).
pub const GI_ORIGIN_OFFSET_PER_DEPTH: f32 = 0.0001;
// spec: ficha W26a §Objetivo (limite de radiância por amostra) — teto do traço (clamp/firefly), em radiância linear
// (1,0 = 1 cd/m²). 2,0e4 é ~2× a luminância do céu claro (4–10 mil cd/m², medidos no `bruneton_cpu`) e da superfície
// branca ao sol pleno (~8,6 mil): deixa passar toda a luz difusa legítima e corta o disco solar (1,6e9) e o realce
// especular do sol no HDR, que viram pontos brancos no GI.
// spec: ficha W26a §Objetivo — teto literal por amostra (2,0e4 = 20 000 cd/m²).
pub const GI_MAX_RADIANCE: f32 = 2.0e4;
// spec: docs/render/GI-F5.1.md (céu/fundo) — escolha nossa: profundidade linear atribuída ao céu/fundo (reverse-Z = 0);
// nunca é atingida por um raio.
pub const GI_FAR_LINEAR_M: f32 = 1.0e30;
// Estrutural (não é orçamento): lado do grupo de trabalho dos computes do GI (8×8 pixels).
pub const GI_LOCAL_SIZE: u32 = 8;

// --- Denoise da máscara de sombra (F4.4: `shadow_denoise.rs`, `shaders/shadow_denoise.wgsl`) -----

// spec: F4.4-DENOISE-SOMBRA §2 — iterações padrão do à-trous (o plano exige 3–5).
pub const SHADOW_DENOISE_ITERATIONS: u32 = 3;
// spec: F4.4-DENOISE-SOMBRA §2 — teto de iterações; o passo da iteração `i` é `2^i` px.
pub const SHADOW_DENOISE_MAX_ITERATIONS: u32 = 5;
// spec: F4.4-DENOISE-SOMBRA §2 — α padrão do temporal: 10 % do quadro atual, 90 % de histórico.
pub const SHADOW_DENOISE_DEFAULT_ALPHA: f32 = 0.1;
// spec: F4.4-DENOISE-SOMBRA §2 — tolerância relativa de profundidade para aceitar histórico e vizinho.
pub const SHADOW_DENOISE_DEPTH_REL: f32 = 0.02;
// spec: F4.4-DENOISE-SOMBRA §2 — piso absoluto da tolerância de profundidade (m).
pub const SHADOW_DENOISE_DEPTH_ABS: f32 = 0.01;
// spec: F4.4-DENOISE-SOMBRA §2 — cosseno mínimo entre normais (≈ 25,8°) para aceitar histórico e vizinho.
pub const SHADOW_DENOISE_NORMAL_COS: f32 = 0.9;
// spec: F4.4-DENOISE-SOMBRA §2 — profundidade linear atribuída ao céu (nunca alcançada pelo filtro).
pub const SHADOW_DENOISE_FAR_M: f32 = 1.0e30;
// Estrutural (não é orçamento): lado do grupo de trabalho dos computes do denoise (8×8 pixels).
pub const SHADOW_DENOISE_LOCAL_SIZE: u32 = 8;

// --- Luzes artificiais (E9: `lights.rs`, `lights_cpu.rs`, `shaders/lights.wgsl`) ---------------

// spec: SPEC-ILUMINACAO-ARTIFICIAL §1.4 — o Enscape deriva o alcance por raio contra a cena; sem BVH nesta
// ficha, o alcance ausente é o raio em que a luz cai a 1 lx (escolha nossa, ver `docs/render/E9-LUZES.md`).
pub const LIGHT_DERIVED_RANGE_MIN_LUX: f32 = 1.0;
// spec: SPEC-COLOR-MANAGEMENT §7.2 — teto do alvo `Rgba16Float` (65.504); a incidência de uma luz é limitada a ele.
pub const LIGHT_MAX_INCIDENT_LUX: f32 = 65_504.0;
// spec: docs/render/E9-LUZES.md §4 — o sol do raster vale `sun_color` = 2,4 (E/π) para ~100 000 lx de sol de céu claro; as luzes
// vêm em unidades físicas (cd, cd/m²) e entram multiplicadas por 2,4/(100 000/π) ≈ 7,5e-5, senão 1 000 cd a 1 m já supera o sol.
pub const LIGHT_TO_RASTER_SCALE: f32 = 7.5e-5;
// fonte: calibração em GPU — reforço crepuscular moderado quando `pre_exp_scale` ainda é baixo;
// à noite, `pre_exp_scale` já eleva as luminárias no buffer HDR (nunca empilhar os dois).
pub const LIGHT_NIGHT_BOOST: f32 = 24.0;
// spec: SPEC-ILUMINACAO-ARTIFICIAL §8.10 — `inner == outer` produz borda dura; abaixo deste span (em cosseno) o cone é degrau.
pub const LIGHT_CONE_HARD_EDGE_EPS: f32 = 1.0e-6;

// --- Sombra das luzes de área por raio (W22a: `rt/area_shadow.rs`, `area_shadow_cpu.rs`) --------

// spec: SPEC-ILUMINACAO-ARTIFICIAL §8.8 — orçamento de `max_shadow_updates_per_frame` (8 mapas por quadro); a
// área fica com 4 (as mais importantes) e as outras 4 seguem com pontual/spot (escolha nossa, ver W22a).
pub const RT_AREA_SHADOW_MAX: u32 = 4;
// Estrutural (não é orçamento): lado do grupo de trabalho do compute `area-shadow` (8×8 pixels).
pub const RT_AREA_SHADOW_LOCAL_SIZE: u32 = 8;

// --- Perfil IES nas luzes (W22a: `ies_lights.rs`, `ies_cpu.rs`, `shaders/ies.wgsl`) -------------

// spec: SPEC-ILUMINACAO-ARTIFICIAL §8.7 — textura `R16Float` em `texture_2d_array` de 128 colunas de azimute.
pub const IES_TEXTURE_WIDTH: u32 = 128;
// spec: SPEC-ILUMINACAO-ARTIFICIAL §8.7 — 64 linhas polares (θ = 0 na primeira linha = eixo de emissão).
pub const IES_TEXTURE_HEIGHT: u32 = 64;
// spec: SPEC-ILUMINACAO-ARTIFICIAL §8.7 — uma camada por perfil; o limite é nosso: 32 perfis simultâneos
// (32 × 128 × 64 × 2 B = 512 KiB), acima do que um projeto real usa e muito abaixo dos 255 do Enscape.
pub const IES_PROFILE_MAX: u32 = 32;

// --- DDGI: cache de irradiância em sondas de mundo (F5-DDGI: `ddgi.rs`, `ddgi_cpu.rs`) ------

// fonte: Majercik et al. (JCGT 2019, DDGI) — resolução da grade de sondas em mundo (16×16×8 = 2048 sondas).
pub const DDGI_GRID_X: u32 = 16;
// fonte: Majercik et al. (JCGT 2019, DDGI) — eixo Y da grade de sondas.
pub const DDGI_GRID_Y: u32 = 16;
// fonte: Majercik et al. (JCGT 2019, DDGI) — eixo Z (vertical) da grade de sondas.
pub const DDGI_GRID_Z: u32 = 8;
// fonte: layout compacto do atlas de sondas — 64 colunas × 32 linhas = 2048 tiles (`z * GRID_Y + y`, `x`).
pub const DDGI_ATLAS_COLS: u32 = 64;
// fonte: layout compacto do atlas de sondas — 32 linhas de tiles no atlas 2D.
pub const DDGI_ATLAS_ROWS: u32 = 32;
// fonte: Majercik et al. (JCGT 2019, DDGI) — miolo octaédrico 6×6 da irradiância difusa por sonda.
pub const DDGI_IRRAD_INNER: u32 = 6;
// fonte: Majercik et al. (JCGT 2019, DDGI) — tile 8×8 com 1 texel de borda octaédrica espelhada para filtro linear.
pub const DDGI_IRRAD_TILE: u32 = 8;
// fonte: Majercik et al. (JCGT 2019, DDGI) — miolo octaédrico 14×14 da visibilidade radial (dist, dist²).
pub const DDGI_DEPTH_INNER: u32 = 14;
// fonte: Majercik et al. (JCGT 2019, DDGI) — tile 16×16 com 1 texel de borda octaédrica espelhada para Chebyshev.
pub const DDGI_DEPTH_TILE: u32 = 16;
// fonte: calibre de interiores/exteriores W37 — espaçamento mínimo entre sondas (0,45 m) em salas pequenas.
pub const DDGI_MIN_SPACING_M: f32 = 0.45;
// fonte: calibre de interiores/exteriores W37 — espaçamento máximo entre sondas (3,5 m) em sítios amplos.
pub const DDGI_MAX_SPACING_M: f32 = 3.5;
// fonte: medição na casa-exemplo (lote de 30 × 55 m): a grade do terreno inteiro dava 2,2 × 3,5 × 1,9 m entre sondas, sem
// nenhuma sonda dentro de boa parte dos cômodos (paredes pretas e azuladas, diferentes a cada rodada).
pub const DDGI_INTERIOR_SPACING_XY_M: f32 = 1.0;
// fonte: mesma medição — 8 camadas de 0,8 m cobrem do piso ao teto de um pé-direito duplo (5,6 m).
pub const DDGI_INTERIOR_SPACING_Z_M: f32 = 0.8;
// fonte: altura dos olhos (m) usada para assentar a camada de sondas mais baixa logo abaixo do piso.
pub const DDGI_INTERIOR_EYE_HEIGHT_M: f32 = 1.6;
// fonte: folga de recentragem — a câmera pode se afastar até 3 passos do centro antes de a grade mudar (sem vai e vem).
pub const DDGI_INTERIOR_RECENTER_STEPS: f32 = 3.0;
// fonte: calibre W37 — folga horizontal (m) ao redor do AABB da cena para cobrir cantos e tetos.
pub const DDGI_VOLUME_PAD_XY_M: f32 = 1.5;
// fonte: calibre W37 — folga vertical (m) acima/abaixo do AABB da cena.
pub const DDGI_VOLUME_PAD_Z_M: f32 = 1.0;
// fonte: Majercik et al. (JCGT 2019, DDGI) — curva perceptual γ = 2,0 na integração/amostragem da irradiância.
pub const DDGI_GAMMA: f32 = 2.0;
// fonte: Majercik et al. (JCGT 2019, DDGI) — expoente cosseno^64 na filtragem de profundidade (cone ~16°, reduz borramento em quinas).
pub const DDGI_DEPTH_SHARPNESS: f32 = 64.0;
// fonte: Majercik et al. (JCGT 2019, DDGI) — viés normal (fraç. do menor passo limitado a 1,2 m).
pub const DDGI_NORMAL_BIAS: f32 = 0.06;
// fonte: Majercik et al. (JCGT 2019, DDGI) — viés na direção da câmera (fraç. do menor passo limitado a 1,2 m).
pub const DDGI_VIEW_BIAS: f32 = 0.14;
// spec: ficha W73 §sondas — meia-largura do teste de lado da sonda na composição DDGI (≈ 0,3° de tolerância na
// tangente): `cos ≤ −EPS` é sonda atrás da face e não contribui; sem ela, o céu externo vazava pela quina.
pub const DDGI_PROBE_SIDE_EPS: f32 = 0.005;
// spec: ficha W73 §sondas (rodada 2 + fix g-027-fix) — alfa de céu acima do qual a sonda é externa e
// barrada quando `dist > moments.x`. Sondas externas sob beiral/varanda veem apenas ~15–22% de céu aberto,
// enquanto sondas internas fechadas ficam abaixo de ~10%; 0,1 bloqueia vazamento no canto parede-parede.
pub const DDGI_EXTERNAL_PROBE_SKY_MIN: f32 = 0.1;
// fonte: Majercik et al. (JCGT 2019, DDGI) — histerese temporal estável (96 % histórico, convergência lisa sem manchas nem cintilar).
pub const DDGI_HYSTERESIS_STEADY: f32 = 0.96;
/// Passadas iniciais da sonda que não entram na média corrida: cada uma acrescenta um rebatimento ao volume.
// fonte: albedo médio ~0,5 dá 1 − 0,5³ ≈ 88 % do valor final na 3ª passada; dali em diante a média só tira ruído.
pub const DDGI_BOUNCE_WARMUP_PASSES: f32 = 3.0;
// fonte: calibre W37 — histerese rápida (25 % histórico) na troca brusca de horário/luz para adaptar sem apagar o brilho.
pub const DDGI_HYSTERESIS_FAST: f32 = 0.25;
// fonte: conservação física de energia (< 1) — ganho do re-rebote múltiplo sobre irradiância do quadro anterior (0.2.9: 0,90 → 0,93; teto pelo teste `multibounce_conserva_energia_abaixo_de_um`, albedo 0,8 × ganho < 0,75).
pub const DDGI_MULTIBOUNCE_GAIN: f32 = 0.93;
// fonte: guarda anti-vagalume (raster units) — teto por amostra de raio de sonda no trace do DDGI.
pub const DDGI_MAX_RADIANCE: f32 = 12.0;
// fonte: Majercik et al. (JCGT 2019, DDGI) — alcance máximo do raio de sonda (m). O miss de céu grava
// este valor em `rad_dist.w`; a W70 usa a marca para contar as direções que veem o céu por sonda.
pub const DDGI_MAX_DIST_M: f32 = 200.0;
// fonte: Majercik et al. (JCGT 2019, DDGI §3.2) — fração de costas acima da qual a sonda é realocada para fora
// da laje/parede; ela só fica inativa se o passo limitado (±0,45 do espaçamento) não chegar a atravessar a face.
pub const DDGI_BACKFACE_THRESHOLD: f32 = 0.25;
// fonte: Majercik et al. (JGT/SIGGRAPH 2020, DDGI relocation) — deslocamento máximo (±0,45 passo) fora de paredes sólidas.
pub const DDGI_RELOCATE_MAX_FRAC: f32 = 0.45;
// fonte: orçamento W37 (≤ 2,5 ms a 720p em RX 580) — 32 sondas × 48 raios em prévia com câmera andando (1 536 raios/quadro).
pub const DDGI_PROBES_MOVING: u32 = 32;
// fonte: orçamento W37 — 48 raios por sonda em movimento.
pub const DDGI_RAYS_MOVING: u32 = 48;
// fonte: orçamento W37 (0.2.9: 96 → 384 sondas, custo medido em RX 580 ~0,3 ms) — sondas × 96 raios com câmera parada em balanced; o GI converge ~4x mais rápido (casa: prévia/captura 0,78 → 0,85 em 260 quadros; manchas de parede, desvio 0,039 → 0,022).
pub const DDGI_PROBES_STILL: u32 = 384;
// fonte: orçamento W37 — 96 raios por sonda com câmera parada (reduz ruído/manchas em interiores).
pub const DDGI_RAYS_STILL: u32 = 96;
// fonte: orçamento W37 — 128 sondas por quadro em prévia high/ultra.
pub const DDGI_PROBES_HIGH: u32 = 128;
// fonte: orçamento W37 — 64 raios por sonda em prévia high/ultra.
pub const DDGI_RAYS_HIGH: u32 = 64;
// fonte: captura still W37 — 256 sondas × 128 raios por despacho no preparo do still.
pub const DDGI_PROBES_CAPTURE: u32 = 256;
// fonte: captura still W37 — 128 raios por sonda no preparo do still.
pub const DDGI_RAYS_CAPTURE: u32 = 128;
// fonte: captura still W37 — 8 passadas completas multi-rebote (1 024 raios estratificados/sonda) antes das amostras jitteradas.
pub const DDGI_CAPTURE_PASSES: u32 = 8;
// fonte: capacidade da lista própria das sondas (todas as luzes do projeto, sem recorte pela câmera; casa-vitrine: 80).
pub const DDGI_MAX_POINT_LIGHTS: u32 = 512;
pub const DDGI_MAX_AREA_LIGHTS: u32 = 64;
/// Raios de sombra por ponto atingido: as luzes são escolhidas por sorteio proporcional à contribuição.
// fonte: 4 amostras estratificadas — menos raios de sombra que o laço anterior (até 16 + 8), com todas as luzes.
pub const DDGI_LIGHT_SAMPLES: u32 = 4;
// fonte: estrutural (wavefront GCN 64) — tamanho do grupo de trabalho do compute de traço do DDGI.
pub const DDGI_LOCAL_SIZE: u32 = 64;

// --- PBR estendido (W55: sheen, anisotropia e parallax) ---------------------------------------

// spec: W55 §1 — piso de sin²θ no D_Charlie (Filament/glTF, 2⁻⁷) para o polo não zerar/NaN.
pub const SHEEN_SIN2_FLOOR: f32 = 0.007_812_5;
// spec: W55 §1 — rugosidade default do sheen quando o material não a declara (`SceneSheen::roughness`).
pub const SHEEN_ROUGHNESS_DEFAULT: f32 = render_core::params::SHEEN_ROUGHNESS_DEFAULT;
// spec: W55 §1 — teto da força de anisotropia; em 1 o eixo menor é limitado pelo piso de α.
pub const ANISOTROPY_STRENGTH_MAX: f32 = render_core::params::ANISOTROPY_STRENGTH_MAX;
// spec: W55 §1 — piso de α no eixo menor da anisotropia (evita divisão por zero com força 1).
pub const ANISOTROPY_ALPHA_FLOOR: f32 = 1.0e-4;
// spec: SPEC-MATERIAIS-PBR §5.6 — pisos do POM: N·V mínimo na projeção do raio (face rasante).
pub const POM_MIN_NDOTV: f32 = 0.05;
// spec: SPEC-MATERIAIS-PBR §5.6 — passos lineares da variante barata (16 na spec do Enscape).
pub const POM_BASE_LAYERS: u32 = 8;
// spec: SPEC-MATERIAIS-PBR §5.6 — teto de passos da variante quadtree (256 na spec; 32 no raster).
pub const POM_MAX_LAYERS: u32 = 32;
// spec: W55 §1 — passos extras por unidade de UV percorrida (adaptativo ao deslocamento).
pub const POM_LAYERS_PER_UV: f32 = 512.0;
// spec: SPEC-MATERIAIS-PBR §5.6 — teto da altura de relevo do POM em metros (20 cm).
pub const HEIGHT_SCALE_MAX_M: f32 = render_core::params::HEIGHT_SCALE_MAX_M;

// --- Vidro arquitetônico e passe transparente (`alpha-pass`, W47) -------------------------------

// spec: CONTRATO-CENA §2.4 / GLTF 2.0 — abaixo desta opacidade material opaco também entra no passe transparente.
pub const GLASS_TRANSPARENT_OPACITY_MAX: f32 = 0.999;
// spec: SPEC-MATERIAIS-PBR §2.1 — refletância normal dielétrica do vidro arquitetônico (IOR 1,5 ⇒ F0 = 0,04).
pub const GLASS_F0_DIELECTRIC: f32 = 0.04;
// fonte: calibre visual W47 (fosco Enscape) — rugosidade a partir da qual o vidro espalha luz difusa.
pub const GLASS_FROST_LOW: f32 = 0.35;
// fonte: calibre visual W47 (fosco Enscape) — rugosidade em que o espalhamento fosco atinge o máximo.
pub const GLASS_FROST_HIGH: f32 = 0.95;
// fonte: calibre visual W47 — atenuação máxima da transmissão direta pelo jateamento/fosco.
pub const GLASS_FROST_TRANSMIT_CUT: f32 = 0.85;
// fonte: calibre visual W47 — fração mínima de espalhamento difuso no vidro fosco.
pub const GLASS_DIFFUSE_BASE: f32 = 0.04;
// fonte: calibre visual W47 — piso do atenuador direcional do reflexo IBL no vidro arquitetônico.
pub const GLASS_ENV_HORIZON_MIN: f32 = 0.65;
// fonte: ficha G-profissional (item f) — teto por termo especular no vidro para suprimir fireflies em bordas de janela.
pub const GLASS_SPECULAR_MAX_RADIANCE: f32 = 32.0;
// fonte: ficha G-profissional (item f) — atenuação mínima do IBL de céu em vidros internos quando `sky_visibility` < 1 (evita salto binário SSR × céu).
pub const GLASS_INTERIOR_IBL_FLOOR: f32 = 0.35;

// --- Reflexos da cena: SSR hierárquico e reflexo planar (W51) ---------------------------------

// fonte: estrutural W51 (compute 8×8) — lado do grupo de trabalho dos computes de SSR/Hi-Z.
pub const SSR_LOCAL_SIZE: u32 = 8;
// fonte: calibre W51 / G-reflexos — níveis da pirâmide de cor HDR para reflexo por rugosidade (mip 0..5).
pub const SSR_COLOR_MIPS: u32 = 6;
// fonte: calibre W51 — nível máximo do Hi-Z de SSR (6 níveis: 0..5).
pub const SSR_HIZ_MAX_LEVEL: u32 = 5;
// fonte: orçamento G-reflexos (≤ 1,5 ms @ 720p) — teto de passos na travessia Hi-Z da prévia em meia resolução.
pub const SSR_MAX_STEPS_PREVIEW: u32 = 64;
// fonte: captura still G-reflexos — teto de passos na travessia Hi-Z da captura em resolução cheia.
pub const SSR_MAX_STEPS_CAPTURE: u32 = 128;
// fonte: calibre G-profissional (item f) — passos Hi-Z por fragmento no reflexo de vidro em captura 1:1 (era 32, insuficiente sem pular misses na borda).
pub const SSR_GLASS_MAX_STEPS: u32 = 64;
// fonte: calibre arquitetônico W51 — alcance máximo do raio SSR em metros.
pub const SSR_MAX_DISTANCE_M: f32 = 40.0;
// fonte: calibre G-reflexos — fração do alcance máximo onde começa o fade de distância do SSR.
pub const SSR_DIST_FADE_START: f32 = 0.60;
// fonte: SPEC-GI-RT-SOMBRAS §2 / calibre G-reflexos — espessura mínima de interseção no Hi-Z (m).
pub const SSR_THICKNESS_BASE_M: f32 = 0.04;
// fonte: SPEC-GI-RT-SOMBRAS §2 / calibre G-reflexos — espessura proporcional à profundidade linear.
pub const SSR_THICKNESS_PER_DEPTH: f32 = 0.012;
// fonte: calibre G-reflexos — fração da espessura onde a confiança do acerto começa a esmaecer suavemente.
pub const SSR_THICKNESS_FADE_START: f32 = 0.40;
// fonte: calibre W51 — deslocamento da origem ao longo da normal (m) para evitar auto-interseção.
pub const SSR_ORIGIN_OFFSET_M: f32 = 0.008;
// fonte: calibre W51 — deslocamento adicional proporcional à profundidade linear.
pub const SSR_ORIGIN_OFFSET_PER_DEPTH: f32 = 0.0015;
// fonte: calibre G-reflexos — altura mínima ao longo da normal de origem (m) para rejeitar auto-acerto coplanar no piso.
pub const SSR_COPLANAR_MIN_HEIGHT_M: f32 = 0.004;
// fonte: calibre PBR G-reflexos — rugosidade em que começa a queda suave do SSR para o IBL (cobre integralmente < 0,4).
pub const SSR_ROUGH_FADE_START: f32 = 0.38;
// fonte: calibre PBR G-reflexos — rugosidade máxima traçada pelo SSR (acima disso cai direto no IBL).
pub const SSR_MAX_ROUGHNESS: f32 = 0.59;
// fonte: calibre G-reflexos — margem normalizada da tela (0..1) para fade suave nas bordas.
pub const SSR_EDGE_FADE: f32 = 0.14;
// fonte: guarda anti-vagalume W51 — teto de radiância por amostra nos mips do SSR.
pub const SSR_MAX_RADIANCE: f32 = 32.0;
// fonte: calibre temporal G-reflexos — peso do quadro atual com câmera parada (acúmulo estável sem cintilar).
pub const SSR_TEMPORAL_ALPHA_STILL: f32 = 0.10;
// fonte: calibre temporal G-reflexos — peso do quadro atual com câmera em movimento (sem rastro/fantasma).
pub const SSR_TEMPORAL_ALPHA_MOVING: f32 = 0.25;
// fonte: contrato espelho W51 (`mat_espelho_prata`: gloss 0,98 ⇒ r 0,02) — teto de rugosidade do espelho planar.
pub const PLANAR_MIRROR_MAX_ROUGHNESS: f32 = 0.08;
// fonte: contrato espelho W51 (`mat_espelho_prata`: metalness 0,95) — piso de metalicidade do espelho planar.
pub const PLANAR_MIRROR_MIN_METALNESS: f32 = 0.85;
// fonte: calibre W51 — área mínima (m²) na cena para ativar passe de reflexo planar (ignora maçanetas/frisos).
pub const PLANAR_MIRROR_MIN_AREA_M2: f32 = 0.15;
// fonte: calibre W51 — `cos(15°)`: tolerância angular para agrupar faces do plano dominante do espelho.
pub const PLANAR_MIRROR_ALIGN_COS: f32 = 0.965_925_8;
// fonte: calibre W51 — fração mínima de área alinhada ao plano dominante (exige geometria planar).
pub const PLANAR_MIRROR_PLANAR_FRAC: f32 = 0.85;
// fonte: calibre W51 — folga métrica do plano de corte no passe espelhado (`dot(world - P, N) >= -eps`).
pub const PLANAR_CLIP_EPS_M: f32 = 0.005;
// fonte: calibre W51 — distância máxima ao plano (m) para aplicar o alvo planar na composição.
pub const PLANAR_MATCH_DIST_M: f32 = 0.05;
// fonte: calibre W51 — cosseno mínimo da normal do pixel com a normal do espelho planar.
pub const PLANAR_MATCH_NORMAL_COS: f32 = 0.92;

// --- Arestas arredondadas no shader (ficha W69) ------------------------------------------------

// spec: ficha W69 §Configuração — teto do raio em mm; o pass recusa o resto da faixa do settings.
pub const EDGES_RADIUS_MM_MAX: f32 = 30.0;
// spec: ficha W69 §Objetivo — teto do raio em pixels: geometria colada não gera halo nem custo alto.
pub const EDGES_RADIUS_MAX_PX: f32 = 24.0;
// spec: ficha W69 §Objetivo — abaixo de meio pixel o chanfro não tem footprint na tela; copia a normal.
pub const EDGES_MIN_RADIUS_PX: f32 = 0.5;
// spec: ficha W69 §Objetivo — 8 direções fixas no anel de vizinhança (determinístico, estável no TAA).
pub const EDGES_TAPS: u32 = 8;
// spec: ficha W69 §Objetivo — lado do grupo de trabalho do compute (estrutural).
pub const EDGES_LOCAL_SIZE: u32 = 8;
// spec: ficha W69 §Objetivo — limiar de silhueta: o chanfro cruza no máximo 4× o raio; além disso é outro objeto.
pub const EDGES_DEPTH_RADIUS_FACTOR: f32 = 4.0;
// spec: ficha W69 §Objetivo — folga relativa de profundidade (0,5 % de z) para superfícies rasantes.
pub const EDGES_DEPTH_RELATIVE_EPS: f32 = 0.005;
// spec: ficha W69 §Objetivo — descontinuidade de normal mínima (1 − cos 10°): abaixo disso a superfície é plana.
pub const EDGES_NORMAL_MIN_DN: f32 = 0.015_192;
// spec: ficha W69 §Objetivo — descontinuidade de normal saturada (1 − cos 45°): acima disso é aresta viva.
pub const EDGES_NORMAL_FULL_DN: f32 = 0.292_893;
// spec: ficha W69 §Objetivo — fração do gate de profundidade em que o peso começa a cair (smoothstep 0,5…1).
pub const EDGES_DEPTH_FADE_START: f32 = 0.5;
// spec: ficha W69 §Objetivo — intensidade da mistura no pixel da aresta (1 = média completa da vizinhança).
pub const EDGES_BLEND_STRENGTH: f32 = 1.0;
// spec: ficha W69 §Objetivo — soma de pesos abaixo da qual a normal do centro é copiada sem mistura.
pub const EDGES_WEIGHT_EPS: f32 = 0.0001;

#[cfg(test)]
mod tests {
    // Os valores são constantes por contrato; o teste é a verificação explícita, não um cálculo.
    #![allow(clippy::assertions_on_constants)]

    use super::*;

    #[test]
    fn limites_web_sao_mais_conservadores() {
        assert!(TEXTURE_MAX_DIM_WEB <= TEXTURE_MAX_DIM_DESKTOP);
        assert!(WEB_PREVIEW_SCALE_MIN <= WEB_PREVIEW_SCALE_MAX);
        assert!(WEB_WORKING_SET_TARGET_MIB <= WEB_WORKING_SET_LIMIT_MIB);
        assert!(PREVIEW_VRAM_TARGET_MB <= PREVIEW_VRAM_LIMIT_MB);
    }
}
