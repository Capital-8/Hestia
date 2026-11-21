//! Casca web do renderizador Hestia (`cdylib`).
//!
//! Fica sobre `render-service` com a feature `web` e **nunca** liga `native`
//! (`ARQUITETURA-RUST §2.4` regra 7/§2.5). A ABI `wasm-bindgen`, o `OffscreenCanvas` e o
//! tratamento de `device.lost` entram na F1.17.

pub mod params;
