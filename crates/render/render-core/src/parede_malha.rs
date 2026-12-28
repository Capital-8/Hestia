//! Geração pura em Rust de sólidos de parede reta com chanfro de junção e vãos retangulares (Bloco 2).
//!
//! Sem GPU, sem I/O e compatível com `wasm32`: produz posições, normais planas, UVs planares em
//! metros, índices `u32` (enrolamento anti-horário visto de fora), grupos de material e o hash
//! canônico `HSM1` (BLAKE3). Casos especiais (parede curva, inclinada, anexada ao telhado ou
//! cortina) ou entradas degeneradas devolvem `Err` para acionar fallback automático ao caminho TS.

use serde::{Deserialize, Serialize};

use crate::hash::mesh_hash;
use crate::scene::{MeshGroup, MeshParts};

/// Vão retangular no plano local da parede (`s` ao longo do eixo `a->b`, `z` relativo à `base_z`).
#[derive(Debug, Clone, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VaoRetangular {
    pub s0: f64,
    pub s1: f64,
    pub z0: f64,
    pub z1: f64,
}

/// Descritor de uma parede reta em metros (`+Z` para cima).
#[derive(Debug, Clone, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ParedeRetaSpec {
    pub id: String,
    pub a: [f64; 2],
    pub b: [f64; 2],
    pub base_z: f64,
    pub height: f64,
    pub thickness: f64,
    /// Deslocamentos opcionais `(esquerda, direita)` ao longo da parede nas pontas (junção L/T).
    #[serde(default)]
    pub miter_a: Option<[f64; 2]>,
    #[serde(default)]
    pub miter_b: Option<[f64; 2]>,
    #[serde(default)]
    pub openings: Vec<VaoRetangular>,
    #[serde(default)]
    pub material_id: Option<String>,
}

/// Malha gerada pronta para uso direto no motor ou cache nativo.
#[derive(Debug, Clone, PartialEq)]
pub struct MalhaParede {
    pub id: String,
    pub positions: Vec<f32>,
    pub normals: Vec<f32>,
    pub uvs: Vec<f32>,
    pub indices: Vec<u32>,
    pub groups: Vec<MeshGroup>,
    pub hash: String,
}

impl MalhaParede {
    #[must_use]
    pub fn vertex_count(&self) -> u32 {
        (self.positions.len() / 3) as u32
    }

    #[must_use]
    pub fn index_count(&self) -> u32 {
        self.indices.len() as u32
    }
}

struct Construtor {
    positions: Vec<f32>,
    normals: Vec<f32>,
    uvs: Vec<f32>,
    indices: Vec<u32>,
}

impl Construtor {
    fn new() -> Self {
        Self {
            positions: Vec::new(),
            normals: Vec::new(),
            uvs: Vec::new(),
            indices: Vec::new(),
        }
    }

    /// Emite um quad CCW `(p0, p1, p2, p3)` com normal plana recalculada dos vértices.
    fn quad(&mut self, p0: [f64; 3], p1: [f64; 3], p2: [f64; 3], p3: [f64; 3], uv: [[f64; 2]; 4]) {
        let u = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
        let v = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
        let nx = u[1] * v[2] - u[2] * v[1];
        let ny = u[2] * v[0] - u[0] * v[2];
        let nz = u[0] * v[1] - u[1] * v[0];
        let len = (nx * nx + ny * ny + nz * nz).sqrt();
        if len < 1e-12 {
            return;
        }
        let n = [(nx / len) as f32, (ny / len) as f32, (nz / len) as f32];
        let base = (self.positions.len() / 3) as u32;
        for (p, t) in [p0, p1, p2, p3].into_iter().zip(uv) {
            self.positions.extend_from_slice(&[p[0] as f32, p[1] as f32, p[2] as f32]);
            self.normals.extend_from_slice(&n);
            self.uvs.extend_from_slice(&[t[0] as f32, t[1] as f32]);
        }
        self.indices.extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
    }
}

/// Gera o sólido de uma parede reta com recortes retangulares exatos e hash `HSM1`.
pub fn gerar_parede_reta(spec: &ParedeRetaSpec) -> Result<MalhaParede, &'static str> {
    if ![spec.a[0], spec.a[1], spec.b[0], spec.b[1], spec.base_z, spec.height, spec.thickness]
        .iter()
        .all(|v| v.is_finite())
    {
        return Err("parametros_nao_finitos");
    }
    let dx = spec.b[0] - spec.a[0];
    let dy = spec.b[1] - spec.a[1];
    let len = (dx * dx + dy * dy).sqrt();
    if len < 1e-4 {
        return Err("comprimento_degenerado");
    }
    if spec.height < 1e-4 {
        return Err("altura_degenerada");
    }
    if spec.thickness < 1e-4 {
        return Err("espessura_degenerada");
    }

    let dir = [dx / len, dy / len];
    // Normal à esquerda no plano XY (destro, +Z para cima).
    let left = [-dir[1], dir[0]];
    let half = 0.5 * spec.thickness;
    let z_bot = spec.base_z;
    let z_top = spec.base_z + spec.height;

    let miter_a = spec.miter_a.unwrap_or([0.0, 0.0]);
    let miter_b = spec.miter_b.unwrap_or([len, len]);
    if !miter_a[0].is_finite() || !miter_a[1].is_finite() || !miter_b[0].is_finite() || !miter_b[1].is_finite() {
        return Err("chanfro_invalido");
    }
    if miter_b[0] <= miter_a[0] + 1e-4 || miter_b[1] <= miter_a[1] + 1e-4 {
        return Err("chanfro_invertido");
    }

    let pt_left = |s: f64, z: f64| -> [f64; 3] { [spec.a[0] + dir[0] * s + left[0] * half, spec.a[1] + dir[1] * s + left[1] * half, z] };
    let pt_right = |s: f64, z: f64| -> [f64; 3] { [spec.a[0] + dir[0] * s - left[0] * half, spec.a[1] + dir[1] * s - left[1] * half, z] };

    // Vãos válidos recortados dentro de `[0, len] x [0, height]`.
    let mut openings: Vec<VaoRetangular> = Vec::new();
    for op in &spec.openings {
        if ![op.s0, op.s1, op.z0, op.z1].iter().all(|v| v.is_finite()) {
            return Err("vao_invalido");
        }
        let s0 = op.s0.max(0.0);
        let s1 = op.s1.min(len);
        let z0 = op.z0.max(0.0);
        let z1 = op.z1.min(spec.height);
        if s1 > s0 + 1e-4 && z1 > z0 + 1e-4 {
            openings.push(VaoRetangular { s0, s1, z0, z1 });
        }
    }

    // Pontos de corte verticais (eixo `s`).
    let mut cuts = vec![0.0, len];
    for op in &openings {
        cuts.push(op.s0);
        cuts.push(op.s1);
    }
    cuts.sort_by(f64::total_cmp);
    cuts.dedup_by(|a, b| (*a - *b).abs() < 1e-6);

    let mut c = Construtor::new();
    let interp_s = |s: f64, s0: f64, s1: f64| -> f64 { s0 + (s / len) * (s1 - s0) };

    for seg in cuts.windows(2) {
        let (sa, sb) = (seg[0], seg[1]);
        if sb - sa < 1e-6 {
            continue;
        }
        let smid = 0.5 * (sa + sb);
        let la = interp_s(sa, miter_a[0], miter_b[0]);
        let lb = interp_s(sb, miter_a[0], miter_b[0]);
        let ra = interp_s(sa, miter_a[1], miter_b[1]);
        let rb = interp_s(sb, miter_a[1], miter_b[1]);

        // Coleta intervalos abertos de `z` nesta faixa vertical.
        let mut holes: Vec<(f64, f64)> = openings.iter().filter(|op| op.s0 <= smid && smid <= op.s1).map(|op| (op.z0, op.z1)).collect();
        holes.sort_by(|x, y| x.0.total_cmp(&y.0));
        let mut merged: Vec<(f64, f64)> = Vec::new();
        for (h0, h1) in holes {
            if let Some(last) = merged.last_mut() {
                if h0 <= last.1 + 1e-6 {
                    last.1 = last.1.max(h1);
                    continue;
                }
            }
            merged.push((h0, h1));
        }

        // Converte furos em faixas sólidas `[za, zb]`.
        let mut solids: Vec<(f64, f64)> = Vec::new();
        let mut cursor = 0.0;
        for (h0, h1) in &merged {
            if *h0 > cursor + 1e-6 {
                solids.push((cursor, *h0));
            }
            cursor = cursor.max(*h1);
        }
        if cursor < spec.height - 1e-6 {
            solids.push((cursor, spec.height));
        }

        for (za, zb) in solids {
            let z0 = z_bot + za;
            let z1 = z_bot + zb;
            // Face direita (-left): normal aponta para -left.
            c.quad(
                pt_right(ra, z0),
                pt_right(rb, z0),
                pt_right(rb, z1),
                pt_right(ra, z1),
                [[ra, za], [rb, za], [rb, zb], [ra, zb]],
            );
            // Face esquerda (+left): normal aponta para +left.
            c.quad(
                pt_left(lb, z0),
                pt_left(la, z0),
                pt_left(la, z1),
                pt_left(lb, z1),
                [[lb, za], [la, za], [la, zb], [lb, zb]],
            );
            // Topo (+Z).
            c.quad(
                pt_right(ra, z1),
                pt_right(rb, z1),
                pt_left(lb, z1),
                pt_left(la, z1),
                [[ra, 0.0], [rb, 0.0], [lb, spec.thickness], [la, spec.thickness]],
            );
            // Base (-Z).
            c.quad(
                pt_left(la, z0),
                pt_left(lb, z0),
                pt_right(rb, z0),
                pt_right(ra, z0),
                [[la, 0.0], [lb, 0.0], [rb, spec.thickness], [ra, spec.thickness]],
            );
        }
    }

    // Tampas das extremidades A (-dir) e B (+dir).
    c.quad(
        pt_left(miter_a[0], z_bot),
        pt_right(miter_a[1], z_bot),
        pt_right(miter_a[1], z_top),
        pt_left(miter_a[0], z_top),
        [[0.0, 0.0], [spec.thickness, 0.0], [spec.thickness, spec.height], [0.0, spec.height]],
    );
    c.quad(
        pt_right(miter_b[1], z_bot),
        pt_left(miter_b[0], z_bot),
        pt_left(miter_b[0], z_top),
        pt_right(miter_b[1], z_top),
        [[0.0, 0.0], [spec.thickness, 0.0], [spec.thickness, spec.height], [0.0, spec.height]],
    );

    // Ombreiras laterais internas de cada vão.
    for op in &openings {
        let z0 = z_bot + op.z0;
        let z1 = z_bot + op.z1;
        let l0 = interp_s(op.s0, miter_a[0], miter_b[0]);
        let r0 = interp_s(op.s0, miter_a[1], miter_b[1]);
        let l1 = interp_s(op.s1, miter_a[0], miter_b[0]);
        let r1 = interp_s(op.s1, miter_a[1], miter_b[1]);
        // Ombreira inicial (+dir).
        c.quad(
            pt_right(r0, z0),
            pt_left(l0, z0),
            pt_left(l0, z1),
            pt_right(r0, z1),
            [[0.0, op.z0], [spec.thickness, op.z0], [spec.thickness, op.z1], [0.0, op.z1]],
        );
        // Ombreira final (-dir).
        c.quad(
            pt_left(l1, z0),
            pt_right(r1, z0),
            pt_right(r1, z1),
            pt_left(l1, z1),
            [[0.0, op.z0], [spec.thickness, op.z0], [spec.thickness, op.z1], [0.0, op.z1]],
        );
    }

    let groups = vec![MeshGroup {
        start: 0,
        count: c.indices.len() as u32,
        material_id: spec.material_id.clone(),
    }];
    let hash = mesh_hash(&MeshParts {
        vertex_count: (c.positions.len() / 3) as u32,
        index_count: c.indices.len() as u32,
        positions: &c.positions,
        normals: &c.normals,
        uvs: &c.uvs,
        indices: &c.indices,
        groups: &groups,
    });
    Ok(MalhaParede {
        id: spec.id.clone(),
        positions: c.positions,
        normals: c.normals,
        uvs: c.uvs,
        indices: c.indices,
        groups,
        hash,
    })
}

/// Gera um lote de paredes retas numa única travessia de fronteira.
#[must_use]
pub fn gerar_paredes_retas(specs: &[ParedeRetaSpec]) -> Vec<Result<MalhaParede, &'static str>> {
    specs.iter().map(gerar_parede_reta).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn spec_base() -> ParedeRetaSpec {
        ParedeRetaSpec {
            id: "w1".to_owned(),
            a: [0.0, 0.0],
            b: [5.0, 0.0],
            base_z: 0.0,
            height: 3.0,
            thickness: 0.2,
            miter_a: None,
            miter_b: None,
            openings: Vec::new(),
            material_id: Some("mat_parede".to_owned()),
        }
    }

    #[test]
    fn parede_reta_sem_vaos_gera_seis_faces_hash_estavel_e_indices_validos() {
        let s = spec_base();
        let m1 = gerar_parede_reta(&s).expect("malha");
        let m2 = gerar_parede_reta(&s).expect("malha");
        assert_eq!(m1.hash, m2.hash);
        assert!(m1.hash.starts_with("blake3:"));
        assert_eq!(m1.vertex_count(), 24);
        assert_eq!(m1.index_count(), 36);
        assert!(m1.indices.iter().all(|&i| i < m1.vertex_count()));
        // Toda normal deve ser unitária.
        for n in m1.normals.chunks_exact(3) {
            let l = (n[0] * n[0] + n[1] * n[1] + n[2] * n[2]).sqrt();
            assert!((l - 1.0).abs() < 1e-5, "normal não unitária: {n:?}");
        }
    }

    #[test]
    fn parede_com_porta_e_janela_recorta_faixas_e_gera_ombreiras() {
        let mut s = spec_base();
        s.openings = vec![
            VaoRetangular {
                s0: 1.0,
                s1: 1.9,
                z0: 0.0,
                z1: 2.1,
            },
            VaoRetangular {
                s0: 3.0,
                s1: 4.2,
                z0: 1.0,
                z1: 2.2,
            },
        ];
        let m = gerar_parede_reta(&s).expect("malha com vãos");
        assert!(m.index_count() > 36);
        assert!(m.indices.iter().all(|&i| i < m.vertex_count()));
        assert_eq!(m.groups.len(), 1);
        assert_eq!(m.groups[0].count, m.index_count());
        assert_ne!(m.hash, gerar_parede_reta(&spec_base()).unwrap().hash);
    }

    #[test]
    fn parede_degenerada_ou_com_chanfro_invertido_falha_para_acionar_fallback() {
        let mut zero_len = spec_base();
        zero_len.b = zero_len.a;
        assert!(gerar_parede_reta(&zero_len).is_err());

        let mut inv_miter = spec_base();
        inv_miter.miter_a = Some([3.0, 3.0]);
        inv_miter.miter_b = Some([1.0, 1.0]);
        assert!(gerar_parede_reta(&inv_miter).is_err());
    }
}
