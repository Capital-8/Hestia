//! Limites de cena da v1.
//!
//! Todo número não estrutural tem `fonte:` ou `spec:` no comentário imediatamente acima,
//! como exige o check 4 de `scripts/check-render-contracts.mjs`. Nenhum valor é escolha local:
//! são os limites anunciados em `hello.render.limits` e validados antes de alocar.

// spec: CONTRATO-CENA §7.1 — entidades por snapshot.
pub const SCENE_MAX_ENTITIES_DESKTOP: u32 = 200_000;
// spec: CONTRATO-CENA §7.1 — entidades por snapshot no web v1.
pub const SCENE_MAX_ENTITIES_WEB: u32 = 50_000;
// spec: CONTRATO-CENA §7.1 — triângulos por snapshot.
pub const SCENE_MAX_TRIANGLES_DESKTOP: u32 = 50_000_000;
// spec: CONTRATO-CENA §7.1 — triângulos por snapshot no web v1.
pub const SCENE_MAX_TRIANGLES_WEB: u32 = 10_000_000;
// spec: CONTRATO-CENA §7.1 — vértices por malha.
pub const MESH_MAX_VERTICES_DESKTOP: u32 = 16_000_000;
// spec: CONTRATO-CENA §7.1 — vértices por malha no web v1.
pub const MESH_MAX_VERTICES_WEB: u32 = 4_000_000;
// spec: CONTRATO-CENA §7.1 — malhas distintas por snapshot.
pub const SCENE_MAX_MESHES_DESKTOP: u32 = 200_000;
// spec: CONTRATO-CENA §7.1 — malhas distintas por snapshot no web v1.
pub const SCENE_MAX_MESHES_WEB: u32 = 50_000;
// spec: CONTRATO-CENA §7.1 — materiais por snapshot.
pub const SCENE_MAX_MATERIALS_DESKTOP: u32 = 20_000;
// spec: CONTRATO-CENA §7.1 — materiais por snapshot no web v1.
pub const SCENE_MAX_MATERIALS_WEB: u32 = 5_000;
// spec: CONTRATO-CENA §7.1 — texturas por snapshot.
pub const SCENE_MAX_TEXTURES_DESKTOP: u32 = 10_000;
// spec: CONTRATO-CENA §7.1 — texturas por snapshot no web v1.
pub const SCENE_MAX_TEXTURES_WEB: u32 = 2_000;
// spec: CONTRATO-CENA §7.1 — grupos (submalhas) por malha; o mesmo valor nos dois backends.
pub const MESH_MAX_GROUPS: u32 = 64;
// spec: CONTRATO-CENA §7.1 — lado máximo de textura no desktop: `min(8.192, maxTextureDimension2D)`.
pub const TEXTURE_MAX_DIM_DESKTOP: u32 = 8_192;
// spec: CONTRATO-CENA §7.1.1/§7.1 — teto duro de lado de textura no web: `min(teto do preset, 4.096, maxTextureDimension2D)`.
pub const TEXTURE_MAX_DIM_WEB: u32 = 4_096;
// spec: CONTRATO-CENA §7.1 — tamanho máximo de um snapshot (JSON + blobs) no desktop.
pub const SNAPSHOT_MAX_BYTES_DESKTOP: u64 = 512 * 1024 * 1024;
// spec: CONTRATO-CENA §7.1 — tamanho máximo de um snapshot (JSON + blobs) no web v1.
pub const SNAPSHOT_MAX_BYTES_WEB: u64 = 192 * 1024 * 1024;
// spec: CONTRATO-CENA §7.1 — tamanho máximo de um delta no desktop.
pub const DELTA_MAX_BYTES_DESKTOP: u64 = 32 * 1024 * 1024;
// spec: CONTRATO-CENA §7.1 — tamanho máximo de um delta no web v1.
pub const DELTA_MAX_BYTES_WEB: u64 = 16 * 1024 * 1024;
// spec: CONTRATO-CENA §7.1 — caracteres máximos de nome.
pub const NAME_MAX_CHARS: usize = 200;
// spec: CONTRATO-CENA §7.1 — caracteres máximos de id.
pub const ID_MAX_CHARS: usize = 128;
// spec: SCHEMAS §4/§7 — `seed` default da captura determinística.
pub const SEED_DEFAULT: u32 = 42;
// spec: CONTRATO-CENA §6.1 — contrato de cena da v1 (`major.minor`). 1.3 é aditivo (luzes, emissivo,
// slots metalness/ao/emissive, alphaMode/alphaCutoff); fixtures 1.2 continuam válidas.
pub const SCENE_CONTRACT: &str = "render-scene/1.3";
// spec: CONTRATO-CENA §3.6 — luzes por snapshot no desktop (aceitas e guardadas na 1.3; o render ainda não as usa).
pub const LIGHTS_MAX_DESKTOP: u32 = 4_096;
// spec: CONTRATO-CENA §3.6 — luzes no web: 0 até a frente web anunciar `lights`.
pub const LIGHTS_MAX_WEB: u32 = 0;
// spec: CONTRATO-CENA §3.6 — intensidade máxima em cd (pontual/spot) ou cd/m² (área); faixa de validação.
pub const LIGHT_INTENSITY_MAX: f32 = 1.0e9;
// spec: CONTRATO-CENA §3.6 — alcance máximo de luz (`range`), em metros.
pub const LIGHT_RANGE_MAX_M: f32 = 1_000.0;
// spec: CONTRATO-CENA §3.6 — lado máximo do emissor de área (`width`/`height`), em metros.
pub const LIGHT_AREA_SIDE_MAX_M: f32 = 1_000.0;
// spec: CONTRATO-CENA §3.6 — cone máximo do spot (graus, interno e externo).
pub const LIGHT_CONE_MAX_DEG: f32 = 90.0;
// spec: CONTRATO-CENA §3.6 — tolerância de `direction` unitária (| |direction| - 1 | ≤ ε).
pub const LIGHT_DIRECTION_UNIT_EPSILON: f32 = 1.0e-3;
// spec: CONTRATO-CENA §3.4 — intensidade máxima do emissivo do material (multiplicador de `color`).
pub const EMISSIVE_INTENSITY_MAX: f32 = 1_000.0;
// spec: W55 §1 — rugosidade default do sheen (glTF direto) quando o material só declara a cor.
pub const SHEEN_ROUGHNESS_DEFAULT: f32 = 0.5;
// spec: W55 §1 — teto da força de anisotropia (1 desliga o eixo menor; o shader limita a 0,999).
pub const ANISOTROPY_STRENGTH_MAX: f32 = 1.0;
// spec: W55 §1 — rotação da anisotropia no plano tangente, em graus (uma volta completa).
pub const ANISOTROPY_ROTATION_DEG_MAX: f32 = 360.0;
// spec: SPEC-MATERIAIS-PBR §5.6 — teto da altura de relevo do POM (20 cm cobre pedra/tijolo sem furar a escala da textura).
pub const HEIGHT_SCALE_MAX_M: f32 = 0.2;
// spec: CONTRATO-CENA §3.4 — limiar padrão de `alphaMode: mask` quando `alphaCutoff` está ausente (glTF).
pub const ALPHA_CUTOFF_DEFAULT: f32 = 0.5;
// spec: CONTRATO-CENA §6.1 — major suportado; outro major = `unsupported_contract`.
pub const SCENE_CONTRACT_MAJOR: u32 = 1;
// spec: CONTRATO-CENA §5.3 — algoritmo do `sceneHash` (casa com o BENCHMARK).
pub const SCENE_HASH_ALGO: &str = "sha256";
// spec: CONTRATO-CENA §5.1 — versão do fluxo canônico "HSM1".
pub const MESH_HASH_VERSION: u32 = 1;
// spec: CONTRATO-CENA §5.1/§5.2 — prefixo comum de hash de malha e textura.
pub const BLAKE3_PREFIX: &str = "blake3:";
// spec: CONTRATO-CENA §3.7 — `fovY` default da v1 (60° = 1.0471976 rad; o literal vem da fixture).
// O valor é o do fio (fixture), não `FRAC_PI_3`: divergir na 8ª casa quebraria hash/fixture.
#[allow(clippy::approx_constant)]
pub const CAMERA_FOV_Y_DEFAULT: f32 = 1.047_197_6;
// spec: CONTRATO-CENA §3.7 — `near` default quando ausente.
pub const CAMERA_NEAR_DEFAULT: f32 = 0.1;
// spec: CONTRATO-CENA §3.7 — `far` default quando ausente.
pub const CAMERA_FAR_DEFAULT: f32 = 1000.0;
// spec: CONTRATO-CENA §3.7 / UI §7.10 — faixa de FOV da UI em graus (a validação de cena só exige finito e 0 < fovY < π).
pub const CAMERA_FOV_DEG_UI_MIN: f32 = 20.0;
// spec: CONTRATO-CENA §3.7 / UI §7.10 — faixa de FOV da UI em graus.
pub const CAMERA_FOV_DEG_UI_MAX: f32 = 120.0;
// spec: CONTRATO-CENA §3.7 — eixo do único escalar de FOV na v1 (T-V1-034: eixo na UI é v2).
pub const CAMERA_FOV_AXIS_V1: &str = "vertical";
// spec: CONTRATO-CENA §7.2 — determinante 0 (matriz degenerada) é `invalid_scene`; épsilon só evita ruído de `f32`.
pub const TRANSFORM_DETERMINANT_EPSILON: f64 = 1e-12;
// spec: MATRIZ-TESTES-V1 L-05 + SPEC-CAMERA §4.3 — épsilon relativo da reconstrução de profundidade (reverse-Z).
pub const DEPTH_RELATIVE_EPSILON: f64 = 1e-4;
// spec: MATRIZ-TESTES-V1 T-V1-035 — número de amostras do jitter de TAA (média exata = projeção base).
pub const TAA_JITTER_SAMPLES: usize = 16;
// spec: SCHEMAS §2.3 — lado máximo de saída no desktop.
pub const OUTPUT_MAX_SIDE_DESKTOP: u32 = 8_192;
// spec: SCHEMAS §2.3 — lado máximo de saída no web v1.
pub const OUTPUT_MAX_SIDE_WEB: u32 = 4_096;
// spec: SCHEMAS §2.3 — `0` = auto (legado).
pub const OUTPUT_SAMPLES_AUTO: u32 = 0;
// spec: ficha W35a (2026-11-26) — teto do inteiro livre de amostras da captura.
pub const MAX_OUTPUT_SAMPLES: u32 = 65_536;
// spec: SCHEMAS §2.3 — enum antigo, preservado como atalho de UI e contrato legado.
pub const OUTPUT_SAMPLES_VALID: [u32; 4] = [32, 64, 128, 256];

#[cfg(test)]
mod tests {
    // Os valores são constantes por contrato; o teste é a verificação explícita, não um cálculo.
    #![allow(clippy::assertions_on_constants)]

    use super::*;

    #[test]
    fn limites_web_nao_excedem_os_do_desktop() {
        assert!(SCENE_MAX_ENTITIES_WEB <= SCENE_MAX_ENTITIES_DESKTOP);
        assert!(SCENE_MAX_TRIANGLES_WEB <= SCENE_MAX_TRIANGLES_DESKTOP);
        assert!(MESH_MAX_VERTICES_WEB <= MESH_MAX_VERTICES_DESKTOP);
        assert!(SCENE_MAX_MESHES_WEB <= SCENE_MAX_MESHES_DESKTOP);
        assert!(SCENE_MAX_MATERIALS_WEB <= SCENE_MAX_MATERIALS_DESKTOP);
        assert!(SCENE_MAX_TEXTURES_WEB <= SCENE_MAX_TEXTURES_DESKTOP);
        assert!(SNAPSHOT_MAX_BYTES_WEB <= SNAPSHOT_MAX_BYTES_DESKTOP);
        assert!(DELTA_MAX_BYTES_WEB <= DELTA_MAX_BYTES_DESKTOP);
        assert!(TEXTURE_MAX_DIM_WEB <= TEXTURE_MAX_DIM_DESKTOP);
    }
}
