//! Ficha W66 — detecção pura de câmera dentro de um volume fechado.
//!
//! O interior de dia era lavado porque os termos de céu (IBL especular, preenchimento, névoa de
//! distância e o fallback do DDGI) chegavam **sem oclusão** — o céu "iluminava" o cômodo fechado —
//! e a auto-exposição clareava até o teto de ±5 EV. Este módulo dá ao serviço as duas decisões,
//! sem GPU: quantas faces do volume fecham o ponto (seis raios de eixo contra as caixas AABB da
//! cena) e qual a visibilidade do céu resultante.
//!
//! Os raios são os eixos de mundo (±X, ±Y, ±Z), como a `camera_under_roof` do volumétrico (W58).
//! A caixa do chão sintético **não entra**: o chamador filtra o `GROUND_ENTITY_ID`; um piso do
//! projeto (laje) conta como a face de baixo.

/// Alcance dos seis raios de eixo (m). Salas e corredores fecham muito antes; o limite evita que uma
/// cidade inteira conte como interior.
// fonte: ficha W66 (2026-11-27) — cena do dono (casa 7,5 × 4,8 × 2,9 m) fecha em < 5 m.
pub const INTERIOR_RAY_MAX_M: f32 = 60.0;

/// Faces necessárias para tratar o ponto como interior fechado: as seis (piso, teto, ±X, ±Y).
// fonte: ficha W66 (2026-11-27) — 6 = volume fechado; 5 (uma abertura) é tratado como exterior.
pub const INTERIOR_MIN_FACES: u32 = 6;

/// Visibilidade do céu de um interior fechado (1 = céu aberto). Multiplica só os termos de céu
/// (IBL/haze/preenchimento/fallback do DDGI); a luz direta e as sondas já vêm ocluídas pela cena.
// fonte: ficha W66 (2026-11-27) — calibre no banco de prova `v3-cena1`: um cômodo com uma janela
// média deixa passar ~1/8 da radiância de céu que um ponto externo veria (fator de visão ~12 %).
pub const INTERIOR_SKY_VISIBILITY: f32 = 0.12;

/// Número de faces (±X, ±Y, ±Z) que encontram geometria a até [`INTERIOR_RAY_MAX_M`] do ponto.
///
/// `boxes` são caixas de mundo `[minx, miny, minz, maxx, maxy, maxz]` (o chamador exclui o chão
/// sintético). Caixa que contém o ponto conta na direção que sai dela (o ponto já está dentro do
/// sólido): é o caso de um sólido espesso visto de dentro.
#[must_use]
pub fn enclosure_faces(point: [f32; 3], boxes: impl IntoIterator<Item = [f32; 6]>) -> u32 {
    let dirs = [
        [1.0, 0.0, 0.0],
        [-1.0, 0.0, 0.0],
        [0.0, 1.0, 0.0],
        [0.0, -1.0, 0.0],
        [0.0, 0.0, 1.0],
        [0.0, 0.0, -1.0],
    ];
    let boxes: Vec<[f32; 6]> = boxes.into_iter().collect();
    let mut faces = 0;
    for dir in dirs {
        if boxes.iter().any(|b| ray_hits_box(point, dir, *b)) {
            faces += 1;
        }
    }
    faces
}

/// Interseção raio–AABB (slab) do ponto para fora. Vale `true` quando a caixa cruza o eixo a até
/// [`INTERIOR_RAY_MAX_M`]; o ponto dentro da caixa conta (a saída ainda atravessa o sólido).
#[must_use]
pub fn ray_hits_box(point: [f32; 3], dir: [f32; 3], b: [f32; 6]) -> bool {
    let mut t_near = f32::NEG_INFINITY;
    let mut t_far = f32::INFINITY;
    for axis in 0..3 {
        let origin = point[axis];
        let d = dir[axis];
        if d.abs() < 1e-6 {
            // Raio paralelo ao eixo: sem interseção se o ponto está fora da fatia.
            if origin < b[axis] || origin > b[axis + 3] {
                return false;
            }
            continue;
        }
        let inv = 1.0 / d;
        let t1 = (b[axis] - origin) * inv;
        let t2 = (b[axis + 3] - origin) * inv;
        let (lo, hi) = if t1 <= t2 { (t1, t2) } else { (t2, t1) };
        t_near = t_near.max(lo);
        t_far = t_far.min(hi);
    }
    t_far >= 0.0 && t_near <= INTERIOR_RAY_MAX_M && t_near <= t_far
}

/// `true` quando as seis faces fecham o ponto (`>= INTERIOR_MIN_FACES`).
#[must_use]
pub fn camera_indoors(faces: u32) -> bool {
    faces >= INTERIOR_MIN_FACES
}

/// Visibilidade do céu para um número de faces fechadas.
///
/// Seis faces ⇒ [`INTERIOR_SKY_VISIBILITY`]; cinco ⇒ transição suave (0,348…); quatro ⇒ 0,772…;
/// três ou menos ⇒ 1 (céu aberto). O degrau suave evita um salto de brilho ao cruzar uma porta.
#[must_use]
pub fn sky_visibility_factor(faces: u32) -> f32 {
    let t = ((faces as f32 - 3.0) / 3.0).clamp(0.0, 1.0);
    let smooth = t * t * (3.0 - 2.0 * t);
    1.0 - (1.0 - INTERIOR_SKY_VISIBILITY) * smooth
}

/// Visibilidade do céu a partir do ponto e das caixas (atalho para o chamador).
#[must_use]
pub fn sky_visibility(point: [f32; 3], boxes: impl IntoIterator<Item = [f32; 6]>) -> f32 {
    sky_visibility_factor(enclosure_faces(point, boxes))
}

#[cfg(test)]
mod tests {
    use super::*;

    const ROOM: [f32; 6] = [-3.0, -3.0, -0.2, 3.0, 3.0, 2.8];

    /// Caixa fina de parede no plano `x = x0`, cobrindo o retângulo YZ da sala.
    fn wall_x(x0: f32) -> [f32; 6] {
        [x0 - 0.1, -3.0, -0.2, x0 + 0.1, 3.0, 2.8]
    }

    /// Caixa fina de parede no plano `y = y0`.
    fn wall_y(y0: f32) -> [f32; 6] {
        [-3.0, y0 - 0.1, -0.2, 3.0, y0 + 0.1, 2.8]
    }

    /// Caixa fina de laje/teto no plano `z = z0`.
    fn slab_z(z0: f32) -> [f32; 6] {
        [-3.0, -3.0, z0 - 0.1, 3.0, 3.0, z0 + 0.1]
    }

    /// As seis faces de um cômodo fechado.
    fn closed_room() -> Vec<[f32; 6]> {
        vec![wall_x(-3.0), wall_x(3.0), wall_y(-3.0), wall_y(3.0), slab_z(-0.2), slab_z(2.8)]
    }

    #[test]
    fn comodo_fechado_da_seis_faces_e_visibilidade_de_interior() {
        let faces = enclosure_faces([0.0, 0.0, 1.2], closed_room());
        assert_eq!(faces, 6);
        assert!(camera_indoors(faces));
        // Literal: 1 − (1 − 0,12)·smoothstep(1) = 0,12.
        assert!((sky_visibility_factor(6) - 0.12).abs() < 1e-6);
        assert!((sky_visibility([0.0, 0.0, 1.2], closed_room()) - 0.12).abs() < 1e-6);
    }

    #[test]
    fn abertura_em_uma_face_deixa_de_ser_interior() {
        // Sem a parede de +Y: cinco faces ⇒ transição suave, não interior fechado.
        let mut room = closed_room();
        room.retain(|b| *b != wall_y(3.0));
        let faces = enclosure_faces([0.0, 0.0, 1.2], room);
        assert_eq!(faces, 5);
        assert!(!camera_indoors(faces));
        // Literal: t = 2/3, smoothstep = 20/27; 1 − 0,88·20/27 = 0,348148…
        assert!((sky_visibility_factor(5) - 0.348_148).abs() < 1e-6);
    }

    #[test]
    fn exterior_com_uma_parede_e_ceu_aberto_nao_e_interior() {
        let faces = enclosure_faces([20.0, 0.0, 1.7], [wall_x(0.0)]);
        assert_eq!(faces, 1);
        assert!(!camera_indoors(faces));
        assert_eq!(sky_visibility_factor(1), 1.0);
        assert_eq!(sky_visibility_factor(0), 1.0);
    }

    #[test]
    fn ponto_dentro_da_caixa_conta_para_fora() {
        // Câmera dentro do sólido: o raio sai atravessando a caixa ⇒ conta como face.
        let faces = enclosure_faces([0.0, 0.0, 0.0], [ROOM]);
        assert_eq!(faces, 6, "ponto dentro da caixa fecha nas seis direções");
    }

    #[test]
    fn caixa_so_atras_nao_conta() {
        // Parede atrás do ponto (x < 5) não é atingida pelo raio de +X.
        let behind = [2.0, -1.0, -1.0, 4.0, 1.0, 1.0];
        let ahead = [6.0, -1.0, -1.0, 8.0, 1.0, 1.0];
        assert!(ray_hits_box([5.0, 0.0, 0.0], [1.0, 0.0, 0.0], ahead));
        assert!(!ray_hits_box([5.0, 0.0, 0.0], [1.0, 0.0, 0.0], behind));
    }

    #[test]
    fn limite_de_alcance_e_literal() {
        // Parede a 61 m (1 m além do alcance) não fecha a face.
        let far = [INTERIOR_RAY_MAX_M + 0.9, -1.0, -1.0, INTERIOR_RAY_MAX_M + 1.1, 1.0, 1.0];
        assert!(!ray_hits_box([0.0, 0.0, 0.0], [1.0, 0.0, 0.0], far));
        // A 59 m fecha.
        let near = [INTERIOR_RAY_MAX_M - 1.1, -1.0, -1.0, INTERIOR_RAY_MAX_M - 0.9, 1.0, 1.0];
        assert!(ray_hits_box([0.0, 0.0, 0.0], [1.0, 0.0, 0.0], near));
    }

    #[test]
    fn determinismo_repetido() {
        let a = enclosure_faces([0.5, -0.5, 1.0], closed_room());
        for _ in 0..3 {
            assert_eq!(enclosure_faces([0.5, -0.5, 1.0], closed_room()), a);
        }
        assert_eq!(a, 6);
    }

    /// A câmera real da ficha (`~/hestia-tools/banco/lum/v3-cena1`) é interior fechado: as caixas
    /// são os AABBs de mundo literais das paredes, laje e cobertura da casa. Valores copiados do
    /// `cena.json` da cena (não calculados pelo código testado); câmera em `(3,6343, 4,7788, 1,2519)`.
    #[test]
    fn camera_da_v3_cena1_e_interior_fechado() {
        let walls = [
            // w_c88a739c2 (−X), w_baa28f404 (+X), w_17469c7f7 (−Y), w_2a446c753 (+Y).
            [2.354, 0.493, 0.0, 2.538, 5.314, 2.855],
            [9.686, 1.956, 0.0, 9.87, 5.312, 2.855],
            [2.356, 0.493, 0.0, 8.919, 0.677, 2.855],
            [2.356, 5.13, 0.0, 9.87, 5.314, 2.855],
            // l_42c65026s (laje/piso) e t_f3bcf60az (cobertura).
            [2.354, 0.493, -0.12, 9.87, 5.314, 0.0],
            [1.854, -0.007, 2.705, 10.37, 5.814, 3.673],
        ];
        let camera = [3.634_261_4, 4.778_769, 1.251_941_2];
        assert_eq!(enclosure_faces(camera, walls), 6);
        assert!(camera_indoors(enclosure_faces(camera, walls)));
        assert!((sky_visibility(camera, walls) - 0.12).abs() < 1e-6);
    }
}
