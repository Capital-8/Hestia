//! Solver didático de pré-dimensionamento estrutural do suplemento "Análise estrutural".
//!
//! Módulo `no_std`/cdylib sem dependências externas: exporta funções escalares em `f64` usadas pelo
//! `main.js` via `WebAssembly.instantiate`. Unidades:
//! - `q` em kN/m, `l` em m, momentos em kN·m, cortantes em kN;
//! - `e_pa` em Pa, `i` em m^4, flecha em m;
//! - `m_kn_m` em kN·m, `w_m3` em m^3, tensão em MPa;
//! - `n_kn` em kN, `area_m2` em m^2; tensão axial em MPa e pressão em kPa;
//! - `utilizacao` devolve `valor / limite` (0 se o limite não for positivo).
//!
//! Build (a partir da raiz do repositório):
//! `rustc --target wasm32-unknown-unknown -O --crate-type cdylib docs/plugins/anexos/analise-estrutural/solver.rs -o plugins-exemplo/analise-estrutural/wasm/solver.wasm`
#![no_std]

#[panic_handler]
fn panic(_info: &core::panic::PanicInfo) -> ! {
    loop {}
}

/// Momento fletor máximo de viga biapoiada com carga uniforme: M = q L^2 / 8 (kN·m).
#[no_mangle]
pub extern "C" fn momento_viga(q_kn_m: f64, l_m: f64) -> f64 {
    q_kn_m * l_m * l_m / 8.0
}

/// Cortante máximo de viga biapoiada com carga uniforme: V = q L / 2 (kN).
#[no_mangle]
pub extern "C" fn cortante_viga(q_kn_m: f64, l_m: f64) -> f64 {
    q_kn_m * l_m / 2.0
}

/// Flecha máxima de viga biapoiada: 5 q L^4 / (384 E I) (m). `q` em N/m, `e_pa` em Pa, `i` em m^4.
#[no_mangle]
pub extern "C" fn flecha_viga(q_n_m: f64, l_m: f64, e_pa: f64, i_m4: f64) -> f64 {
    if e_pa <= 0.0 || i_m4 <= 0.0 {
        return 0.0;
    }
    5.0 * q_n_m * l_m * l_m * l_m * l_m / (384.0 * e_pa * i_m4)
}

/// Tensão normal de flexão M / W em MPa (`m_kn_m` em kN·m, `w_m3` em m^3).
#[no_mangle]
pub extern "C" fn tensao_normal(m_kn_m: f64, w_m3: f64) -> f64 {
    if w_m3 <= 0.0 {
        return 0.0;
    }
    m_kn_m / (w_m3 * 1000.0)
}

/// Tensão axial de compressão N / A em MPa (`n_kn` em kN, `area_m2` em m^2).
#[no_mangle]
pub extern "C" fn tensao_axial(n_kn: f64, area_m2: f64) -> f64 {
    if area_m2 <= 0.0 {
        return 0.0;
    }
    n_kn / (area_m2 * 1000.0)
}

/// Pressão de contato N / A em kPa (`n_kn` em kN, `area_m2` em m^2).
#[no_mangle]
pub extern "C" fn pressao_contato(n_kn: f64, area_m2: f64) -> f64 {
    if area_m2 <= 0.0 {
        return 0.0;
    }
    n_kn / area_m2
}

/// Taxa de utilização `valor / limite`; limite não positivo devolve 0.
#[no_mangle]
pub extern "C" fn utilizacao(valor: f64, limite: f64) -> f64 {
    if limite <= 0.0 {
        0.0
    } else {
        valor / limite
    }
}
