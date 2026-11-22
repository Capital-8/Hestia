//! Triângulos de mundo da cena para o BVH do passe `shadows-rt` (F4.3).
//!
//! A malha de cada entidade visível é assada em mundo pela `transform` (mesma regra do upload da
//! F1). O chão sintético entra pela mesma função, para que a sombra RT veja o que a CSM vê.

use render_core::math::Vec3;
use render_core::scene::SceneEntity;

/// Triângulos de mundo prontos para `Bvh::build`, mais a chave de mudança da cena.
#[derive(Debug, Clone, PartialEq)]
pub struct WorldTriangles {
    pub positions: Vec<[f32; 3]>,
    pub indices: Vec<u32>,
    /// AABB de mundo `(min, max)`; zero se não há triângulos.
    pub bounds: ([f32; 3], [f32; 3]),
    /// FNV-1a sobre as posições e índices de mundo: muda se e só se a geometria muda.
    pub key: u64,
}

/// Monta os triângulos de mundo das entidades visíveis com malha indexada ou sequencial.
#[must_use]
pub fn scene_triangles<'a>(entities: impl Iterator<Item = &'a SceneEntity>) -> WorldTriangles {
    let mut positions: Vec<[f32; 3]> = Vec::new();
    let mut indices: Vec<u32> = Vec::new();
    for entity in entities {
        if !entity.visible {
            continue;
        }
        let Some(mesh) = entity.mesh.as_ref() else {
            continue;
        };
        if mesh.positions.len() < 9 || mesh.positions.len() % 3 != 0 {
            continue;
        }
        let vertex_count = mesh.positions.len() / 3;
        let base = positions.len() as u32;
        for v in 0..vertex_count {
            let local = Vec3::new(mesh.positions[v * 3], mesh.positions[v * 3 + 1], mesh.positions[v * 3 + 2]);
            let world = entity.transform.transform_point(local);
            positions.push([world.x, world.y, world.z]);
        }
        if mesh.indices.is_empty() {
            indices.extend((0..vertex_count as u32 / 3 * 3).map(|i| base + i));
        } else {
            indices.extend(mesh.indices.iter().filter(|&&i| (i as usize) < vertex_count).map(|i| base + i));
        }
    }
    let usable = indices.len() / 3 * 3;
    indices.truncate(usable);
    let bounds = positions.iter().fold(None::<([f32; 3], [f32; 3])>, |acc, p| match acc {
        None => Some((*p, *p)),
        Some((lo, hi)) => Some((
            [lo[0].min(p[0]), lo[1].min(p[1]), lo[2].min(p[2])],
            [hi[0].max(p[0]), hi[1].max(p[1]), hi[2].max(p[2])],
        )),
    });
    let key = fnv_key(&positions, &indices);
    WorldTriangles {
        positions,
        indices,
        bounds: bounds.unwrap_or(([0.0; 3], [0.0; 3])),
        key,
    }
}

fn fnv_key(positions: &[[f32; 3]], indices: &[u32]) -> u64 {
    let mut hash = 0xcbf2_9ce4_8422_2325_u64;
    let mut mix = |word: u32| {
        for byte in word.to_le_bytes() {
            hash = (hash ^ u64::from(byte)).wrapping_mul(0x0000_0100_0000_01b3);
        }
    };
    for p in positions {
        mix(p[0].to_bits());
        mix(p[1].to_bits());
        mix(p[2].to_bits());
    }
    for &i in indices {
        mix(i);
    }
    hash
}
