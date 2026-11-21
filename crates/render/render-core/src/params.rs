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
