//! Atmosfera do renderizador Hestia.
//!
//! Céu, sol, nuvens, névoa e LUTs. Depende do `GpuContext` de `render-raster`, mas não de
//! `render-post` (`ARQUITETURA-RUST §2.2`/§2.4 regra 4). Na F1 é um stub declarado.

pub mod params;
