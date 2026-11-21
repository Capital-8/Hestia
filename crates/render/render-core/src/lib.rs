//! Núcleo do renderizador Hestia.
//!
//! Concentra dados, matemática, cena, settings e hashing. Por contrato
//! (`ARQUITETURA-RUST §2.2`/§2.3) não conhece GPU, socket nem arquivo, e não depende de
//! nenhum outro crate do workspace.

pub mod params;
