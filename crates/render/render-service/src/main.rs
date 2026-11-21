//! Binário `hestia-renderer` — host nativo do renderizador.
//!
//! Esqueleto da F1.1: o ciclo de vida (sidecar, token, loopback, `ready`) entra na F1.6,
//! sobre a lib `render-service`. O binário só é construído com a feature `native`
//! (`required-features` no manifest); o build web usa apenas a lib.

fn main() {
    println!("hestia-renderer {} (esqueleto F1.1; host nativo na F1.6)", env!("CARGO_PKG_VERSION"));
}
