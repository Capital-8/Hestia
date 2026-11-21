//! Rasterização do renderizador Hestia.
//!
//! Detém `GpuContext`, pipelines, GBuffer, uploads e culling. Não conhece o serviço, o
//! protocolo nem a atmosfera (`ARQUITETURA-RUST §2.2`/§2.4). As features `desktop` (padrão)
//! e `web` só mudam limites de GPU, nunca o contrato.

pub mod params;
