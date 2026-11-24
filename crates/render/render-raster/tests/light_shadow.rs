//! W19a: referência em CPU da sombra das luzes pontual/spot (sem GPU).
//!
//! Espelha o compute `light_shadow_main` com [`render_core::Bvh::intersect`]: a parede entre a luz e
//! o ponto bloqueia (0), sem parede o ponto vê a luz (1), a parede atrás da luz não conta (1) e o
//! ponto exatamente na parede, com o desvio da normal para o lado da luz, não se auto-bloqueia (1).
//! O mesmo caso roda três vezes e tem de dar o mesmo hash.

use render_core::Bvh;
use render_raster::light_shadow_cpu::light_visibility;

/// Parede no plano `x = 0`, 4 × 4 m (`y, z ∈ [−2, 2]`), dois triângulos.
fn parede() -> (Vec<[f32; 3]>, Vec<u32>) {
    let positions = vec![[0.0, -2.0, -2.0], [0.0, 2.0, -2.0], [0.0, 2.0, 2.0], [0.0, -2.0, 2.0]];
    (positions, vec![0, 1, 2, 0, 2, 3])
}

fn fnv1a(bytes: &[u8]) -> u64 {
    bytes.iter().fold(0xcbf2_9ce4_8422_2325_u64, |hash, byte| {
        (hash ^ u64::from(*byte)).wrapping_mul(0x0000_0100_0000_01b3)
    })
}

fn hash_grid(values: &[f32]) -> u64 {
    fnv1a(&values.iter().flat_map(|value| value.to_le_bytes()).collect::<Vec<u8>>())
}

#[test]
fn casos_literais_da_parede() {
    let (positions, indices) = parede();
    let bvh = Bvh::build(&positions, &indices).expect("BVH da parede");
    // Parede entre a luz (x = 2) e o ponto (x = −1): bloqueado.
    assert_eq!(
        light_visibility(&bvh, &positions, &indices, [-1.0, 0.0, 0.0], [1.0, 0.0, 0.0], [2.0, 0.0, 0.0], 1.0),
        0.0
    );
    // Mesmo lado da parede, sem bloqueio.
    assert_eq!(
        light_visibility(&bvh, &positions, &indices, [1.0, 0.0, 0.0], [1.0, 0.0, 0.0], [2.0, 0.0, 0.0], 1.0),
        1.0
    );
    // Parede atrás da luz (luz em x = −0,5): o segmento termina antes da parede.
    assert_eq!(
        light_visibility(&bvh, &positions, &indices, [-1.0, 0.0, 0.0], [1.0, 0.0, 0.0], [-0.5, 0.0, 0.0], 1.0),
        1.0
    );
    // Ponto exatamente na parede, com o desvio da normal para o lado da luz: 1.
    assert_eq!(
        light_visibility(&bvh, &positions, &indices, [0.0, 0.0, 0.0], [1.0, 0.0, 0.0], [2.0, 0.0, 0.0], 1.0),
        1.0
    );
}

#[test]
fn determinismo_tres_execucoes_mesmo_hash() {
    let (positions, indices) = parede();
    let bvh = Bvh::build(&positions, &indices).expect("BVH da parede");
    let mut grid = Vec::with_capacity(32 * 32);
    for y in 0..32 {
        for x in 0..32 {
            let px = -2.0 + (x as f32 + 0.5) * (4.0 / 32.0);
            let py = -2.0 + (y as f32 + 0.5) * (4.0 / 32.0);
            grid.push(light_visibility(
                &bvh,
                &positions,
                &indices,
                [px, py, 0.0],
                [0.0, 0.0, 1.0],
                [2.0, 0.0, 1.5],
                4.0,
            ));
        }
    }
    let first = hash_grid(&grid);
    for _ in 0..2 {
        let mut again = Vec::with_capacity(grid.len());
        for y in 0..32 {
            for x in 0..32 {
                let px = -2.0 + (x as f32 + 0.5) * (4.0 / 32.0);
                let py = -2.0 + (y as f32 + 0.5) * (4.0 / 32.0);
                again.push(light_visibility(
                    &bvh,
                    &positions,
                    &indices,
                    [px, py, 0.0],
                    [0.0, 0.0, 1.0],
                    [2.0, 0.0, 1.5],
                    4.0,
                ));
            }
        }
        assert_eq!(hash_grid(&again), first, "o caso não é determinístico");
    }
    // A grade tem os dois resultados: com e sem oclusão (senão o hash não mede nada).
    assert!(grid.contains(&0.0));
    assert!(grid.contains(&1.0));
}
