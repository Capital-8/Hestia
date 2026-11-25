//! Referência em CPU do perfil IES (`shaders/ies.wgsl` + `ies_lights.rs`).
//!
//! Mesma matemática, mesma ordem de operações e mesmas constantes do WGSL: o ângulo polar `θ` é
//! medido a partir do eixo de emissão (`0` = eixo, como o nadir do LM-63 e a linha 0 da textura) e o
//! azimute `φ` gira em torno desse eixo na base determinística de [`area_light_basis`]. A amostra é
//! **bilinear** na convenção de [`crate::ies_lights::ies_grid`] (linha 0 = `θ = 0`, última linha =
//! `θ = 180`, colunas periódicas), com grampo vertical e volta no azimute; a interpolação é a forma
//! `a + (b − a)·t`, a mesma do WGSL, então um perfil isotrópico devolve exatamente `1.0` e a luz
//! fica igual a de hoje.
//!
//! Unidades: o perfil já vem **normalizado pelo pico** (0…1, [`render_core::ies`]); o fator
//! devolvido multiplica a incidência da luz (lux) ou a radiância de saída da luz de área (cd/m²). A
//! fotometria absoluta continua na `intensity` da luz (§8.7).

use crate::area_lights_cpu::area_light_basis;

/// Fator de conversão de radianos para graus (o perfil do LM-63 é em graus).
pub const IES_RAD_TO_DEG: f32 = 57.295_78;

/// Abaixo disto a direção é degenerada e o fator é `1.0` (luz sem perfil efetivo).
pub const IES_DIR_EPS: f32 = 1.0e-6;

fn dot(a: [f32; 3], b: [f32; 3]) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

fn length(a: [f32; 3]) -> f32 {
    dot(a, a).sqrt()
}

fn normalize(a: [f32; 3]) -> [f32; 3] {
    let len = length(a);
    if len.is_nan() || len <= IES_DIR_EPS {
        return [0.0, 0.0, 0.0];
    }
    [a[0] / len, a[1] / len, a[2] / len]
}

/// Espelho de `ies_lerp`: preserva o valor quando as pontas são iguais (`b − a = 0`).
fn ies_lerp(a: f32, b: f32, t: f32) -> f32 {
    a + (b - a) * t
}

/// Leitura com grampo vertical e volta periódica no azimute (espelho de `ies_texel`).
fn ies_texel(grid: &[f32], width: u32, height: u32, x: i32, y: i32) -> f32 {
    let w = width as i32;
    let x = x.rem_euclid(w);
    let y = y.clamp(0, height as i32 - 1);
    grid[(y as u32 * width + x as u32) as usize]
}

/// Fator normalizado do perfil na direção `l` (unitária, superfície → luz), com `axis` = eixo de
/// emissão da luz e `grid` na convenção de [`crate::ies_lights::ies_grid`] (linha 0 = `θ = 0`,
/// última linha = `θ = 180`; colunas periódicas em `φ`).
///
/// Campo com perfil ausente não chega aqui: o chamador usa `1.0` (o `info.w = 0` do registro).
#[must_use]
pub fn ies_factor(grid: &[f32], width: u32, height: u32, l: [f32; 3], axis: [f32; 3]) -> f32 {
    if width == 0 || height == 0 || grid.len() != (width * height) as usize {
        return 1.0;
    }
    let l_len = length(l);
    if l_len.is_nan() || l_len <= IES_DIR_EPS {
        return 1.0;
    }
    let axis = normalize(axis);
    if dot(axis, axis) <= 0.0 {
        return 1.0;
    }
    // Direção da luz para o ponto: o eixo do perfil aponta para onde a luz emite.
    let d = [-l[0] / l_len, -l[1] / l_len, -l[2] / l_len];
    let cosine = dot(d, axis).clamp(-1.0, 1.0);
    let theta = cosine.acos() * IES_RAD_TO_DEG;
    let basis = area_light_basis(axis);
    let phi_raw = dot(d, basis.up).atan2(dot(d, basis.right)) * IES_RAD_TO_DEG;
    let phi = if phi_raw < 0.0 { phi_raw + 360.0 } else { phi_raw };
    let u = (phi / 360.0).clamp(0.0, 1.0);
    let v = (theta / 180.0).clamp(0.0, 1.0);
    let fx = u * width as f32;
    let fy = v * (height - 1) as f32;
    let x0 = fx.floor();
    let y0 = fy.floor();
    let tx = fx - x0;
    let ty = fy - y0;
    let x0 = x0 as i32;
    let y0 = y0 as i32;
    let v00 = ies_texel(grid, width, height, x0, y0);
    let v10 = ies_texel(grid, width, height, x0 + 1, y0);
    let v01 = ies_texel(grid, width, height, x0, y0 + 1);
    let v11 = ies_texel(grid, width, height, x0 + 1, y0 + 1);
    let top = ies_lerp(v00, v10, tx);
    let bottom = ies_lerp(v01, v11, tx);
    ies_lerp(top, bottom, ty).clamp(0.0, 1.0)
}

/// Aplica o fator do perfil à incidência de uma luz (lux por canal) — o mesmo produto do `fs_direct`.
#[must_use]
pub fn apply_ies(incident: [f32; 3], factor: f32) -> [f32; 3] {
    [incident[0] * factor, incident[1] * factor, incident[2] * factor]
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::params::{IES_TEXTURE_HEIGHT, IES_TEXTURE_WIDTH};
    use render_core::ies::{parse_str, IesProfile};

    /// Rampa linear em `θ`: 1,0 em 0° e 0,0 em 180°; candelas 1000…0 (normaliza exato em f16).
    const RAMPA: &str = "\
IESNA:LM-63-2002
[TEST] rampa linear de teste W22a
TILT=NONE
1 1000 1 5 1 1 2 0.1 0.1 0.0
1.0 1.0 1.0
0 45 90 135 180
0
1000 750 500 250 0
";

    const ISOTROPICO: &str = "\
IESNA91
[TEST] isotrópico de teste W22a
TILT=NONE
1 1000 1 3 1 1 2 0.1 0.1 0.0
1.0 1.0 1.0
0 90 180
0
1000 1000 1000
";

    /// Batwing: dois lóbulos em 60° e 120°, vale no nadir e em 90° (simetria em 0–90°).
    const BATWING: &str = "\
IESNA91
[TEST] batwing de teste W22a
TILT=NONE
1 2000 1 7 2 1 2 0.2 0.2 0.0
1.0 1.0 1.0
0 30 60 90 120 150 180
0 90
100 400 900 300 900 400 100
50 200 450 150 450 200 50
";

    fn grade(texto: &str) -> (Vec<f32>, IesProfile) {
        use crate::ies_lights::ies_grid;
        let profile = parse_str(texto).expect("fixture IES válida");
        let grid = ies_grid(&profile);
        (grid, profile)
    }

    /// Direção `l` (superfície → luz) a `theta` graus do eixo `+z` no plano `φ = phi` graus.
    fn direcao(theta_deg: f32, phi_deg: f32) -> [f32; 3] {
        let theta = theta_deg.to_radians();
        let phi = phi_deg.to_radians();
        // A luz emite em `−l`; `d = −l` a `theta` do eixo `+z`.
        let d = [theta.sin() * phi.cos(), theta.sin() * phi.sin(), -theta.cos()];
        [-d[0], -d[1], -d[2]]
    }

    #[test]
    fn rampa_interpola_valores_literais() {
        let (grid, _) = grade(RAMPA);
        let axis = [0.0, 0.0, -1.0];
        // θ = 0 (eixo) ⇒ 1,0; θ = 180 ⇒ 0,0.
        assert!((ies_factor(&grid, IES_TEXTURE_WIDTH, IES_TEXTURE_HEIGHT, direcao(0.0, 0.0), axis) - 1.0).abs() < 1.0e-4);
        assert!((ies_factor(&grid, IES_TEXTURE_WIDTH, IES_TEXTURE_HEIGHT, direcao(180.0, 0.0), axis) - 0.0).abs() < 1.0e-4);
        // A rampa é 1 − θ/180: 45° ⇒ 0,75; 90° ⇒ 0,5; 135° ⇒ 0,25.
        for (theta, esperado) in [(45.0_f32, 0.75_f32), (90.0, 0.5), (135.0, 0.25)] {
            let factor = ies_factor(&grid, IES_TEXTURE_WIDTH, IES_TEXTURE_HEIGHT, direcao(theta, 0.0), axis);
            assert!((factor - esperado).abs() < 1.0e-3, "θ = {theta}: {factor} != {esperado}");
        }
        // Perfil axial: o azimute não muda nada.
        let phi_90 = ies_factor(&grid, IES_TEXTURE_WIDTH, IES_TEXTURE_HEIGHT, direcao(90.0, 90.0), axis);
        assert!((phi_90 - 0.5).abs() < 1.0e-3, "φ = 90°: {phi_90}");
    }

    #[test]
    fn isotropico_devolve_um_exato() {
        let (grid, _) = grade(ISOTROPICO);
        for theta in [0.0_f32, 30.0, 60.0, 120.0, 180.0] {
            for phi in [0.0_f32, 90.0, 200.0, 350.0] {
                let factor = ies_factor(&grid, IES_TEXTURE_WIDTH, IES_TEXTURE_HEIGHT, direcao(theta, phi), [0.0, 0.0, -1.0]);
                assert_eq!(factor, 1.0, "θ = {theta}, φ = {phi}");
            }
        }
    }

    #[test]
    fn batwing_usa_o_plano_horizontal_do_perfil() {
        let (grid, _) = grade(BATWING);
        let axis = [0.0, 0.0, -1.0];
        // C0: pico 900 = 1,0 em 60°; no plano C90 o valor é 450/900 = 0,5 em 60°.
        let c0 = ies_factor(&grid, IES_TEXTURE_WIDTH, IES_TEXTURE_HEIGHT, direcao(60.0, 0.0), axis);
        assert!((c0 - 1.0).abs() < 1.0e-3, "C0: {c0}");
        let c90 = ies_factor(&grid, IES_TEXTURE_WIDTH, IES_TEXTURE_HEIGHT, direcao(60.0, 90.0), axis);
        assert!((c90 - 0.5).abs() < 1.0e-3, "C90: {c90}");
        // Simetria de quadrante: 270° é o espelho de 90°.
        let c270 = ies_factor(&grid, IES_TEXTURE_WIDTH, IES_TEXTURE_HEIGHT, direcao(60.0, 270.0), axis);
        assert!((c270 - 0.5).abs() < 1.0e-3, "C270: {c270}");
    }

    #[test]
    fn eixo_inclinado_troca_o_polo_do_perfil() {
        let (grid, _) = grade(RAMPA);
        // Luz emitindo para +x: θ = 0 na direção +x (d ali vale 1) e θ = 90 na lateral.
        let axis = [1.0, 0.0, 0.0];
        let no_eixo = ies_factor(&grid, IES_TEXTURE_WIDTH, IES_TEXTURE_HEIGHT, [-1.0, 0.0, 0.0], axis);
        assert!((no_eixo - 1.0).abs() < 1.0e-4, "polo do eixo: {no_eixo}");
        let lateral = ies_factor(&grid, IES_TEXTURE_WIDTH, IES_TEXTURE_HEIGHT, [0.0, -1.0, 0.0], axis);
        assert!((lateral - 0.5).abs() < 1.0e-4, "lateral do eixo: {lateral}");
        let tras = ies_factor(&grid, IES_TEXTURE_WIDTH, IES_TEXTURE_HEIGHT, [1.0, 0.0, 0.0], axis);
        assert!((tras - 0.0).abs() < 1.0e-4, "atrás do eixo: {tras}");
    }

    #[test]
    fn sem_perfil_o_produto_reproduz_a_incidencia_de_hoje() {
        // 1.000 cd a 2 m: E = I/d² = 250 lux por canal (janela 1, sem cone).
        let incident = [250.0_f32, 250.0, 250.0];
        assert_eq!(apply_ies(incident, 1.0), incident);
        // Rampa em 60°: 1 − 60/180 = 2/3 do valor; 250 · 2/3 = 166,66667.
        let (grid, _) = grade(RAMPA);
        let factor = ies_factor(&grid, IES_TEXTURE_WIDTH, IES_TEXTURE_HEIGHT, direcao(60.0, 0.0), [0.0, 0.0, -1.0]);
        let scaled = apply_ies(incident, factor);
        assert!((scaled[0] - 166.666_67).abs() < 1.0e-2, "E com perfil: {}", scaled[0]);
    }

    #[test]
    fn determinismo_do_fator_em_tres_execucoes() {
        let (grid, _) = grade(BATWING);
        let amostras: Vec<f32> = (0..32)
            .map(|i| {
                let theta = i as f32 * 5.5;
                let phi = i as f32 * 11.25;
                ies_factor(&grid, IES_TEXTURE_WIDTH, IES_TEXTURE_HEIGHT, direcao(theta, phi), [0.0, 0.0, -1.0])
            })
            .collect();
        for _ in 0..2 {
            let again: Vec<f32> = (0..32)
                .map(|i| {
                    let theta = i as f32 * 5.5;
                    let phi = i as f32 * 11.25;
                    ies_factor(&grid, IES_TEXTURE_WIDTH, IES_TEXTURE_HEIGHT, direcao(theta, phi), [0.0, 0.0, -1.0])
                })
                .collect();
            assert_eq!(again, amostras);
        }
    }
}
