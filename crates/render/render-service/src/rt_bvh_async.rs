//! Construtor assíncrono não bloqueante do BVH de mundo (`render-service`).
//!
//! Na prévia ao vivo (`Readback::Async`), mudanças de geometria submetem os triângulos opacos em
//! mundo para uma thread dedicada em política *latest-wins*: o quadro atual continua mantendo 60 fps
//! com GBuffer + CSM enquanto o BVH novo termina em segundo plano. Em captura (`still`) e `Sync`,
//! ou em alvo `wasm32`, a construção segue síncrona no mesmo instante.

use render_core::Bvh;
use render_raster::rt::{WorldSurfaces, WorldTriangles};

/// Resultado concluído do build do BVH na CPU (pronto para upload na GPU).
#[derive(Debug)]
pub struct BvhBuiltResult {
    pub key: u64,
    pub bvh: Option<Bvh>,
    pub world: WorldTriangles,
    pub surfaces: Option<WorldSurfaces>,
}

#[cfg(not(target_arch = "wasm32"))]
mod imp {
    use std::sync::{mpsc, Arc, Condvar, Mutex};
    use std::thread::{self, JoinHandle};

    use render_core::Bvh;
    use render_raster::rt::{WorldSurfaces, WorldTriangles};

    use super::BvhBuiltResult;

    struct Job {
        world: WorldTriangles,
        surfaces: Option<WorldSurfaces>,
    }

    struct SlotState {
        pending: Option<Job>,
        shutdown: bool,
    }

    /// Construtor de BVH em segundo plano (thread única sob demanda, política *latest-wins*).
    pub struct AsyncBvhBuilder {
        slot: Arc<(Mutex<SlotState>, Condvar)>,
        rx: Option<mpsc::Receiver<BvhBuiltResult>>,
        worker: Option<JoinHandle<()>>,
        in_flight_key: Option<u64>,
    }

    impl Default for AsyncBvhBuilder {
        fn default() -> Self {
            Self::new()
        }
    }

    impl AsyncBvhBuilder {
        #[must_use]
        pub fn new() -> Self {
            Self {
                slot: Arc::new((
                    Mutex::new(SlotState {
                        pending: None,
                        shutdown: false,
                    }),
                    Condvar::new(),
                )),
                rx: None,
                worker: None,
                in_flight_key: None,
            }
        }

        fn ensure_worker(&mut self) {
            if self.worker.is_some() {
                return;
            }
            let (tx, rx) = mpsc::channel();
            let slot = Arc::clone(&self.slot);
            let handle = thread::Builder::new()
                .name("hestia-bvh-worker".to_owned())
                .spawn(move || loop {
                    let job = {
                        let (lock, cvar) = &*slot;
                        let mut guard = match lock.lock() {
                            Ok(g) => g,
                            Err(e) => e.into_inner(),
                        };
                        while guard.pending.is_none() && !guard.shutdown {
                            guard = match cvar.wait(guard) {
                                Ok(g) => g,
                                Err(e) => e.into_inner(),
                            };
                        }
                        if guard.shutdown {
                            break;
                        }
                        guard.pending.take()
                    };
                    let Some(job) = job else {
                        continue;
                    };
                    let bvh = Bvh::build(&job.world.positions, &job.world.indices).ok();
                    if tx
                        .send(BvhBuiltResult {
                            key: job.world.key,
                            bvh,
                            world: job.world,
                            surfaces: job.surfaces,
                        })
                        .is_err()
                    {
                        break;
                    }
                })
                .ok();
            if let Some(worker) = handle {
                self.rx = Some(rx);
                self.worker = Some(worker);
            }
        }

        /// Submete construção assíncrona. Se já existe trabalho para a mesma chave, não duplica.
        pub fn submit(&mut self, world: WorldTriangles, surfaces: Option<WorldSurfaces>) {
            let key = world.key;
            if self.in_flight_key == Some(key) {
                return;
            }
            self.ensure_worker();
            self.in_flight_key = Some(key);
            let (lock, cvar) = &*self.slot;
            let mut guard = match lock.lock() {
                Ok(g) => g,
                Err(e) => e.into_inner(),
            };
            guard.pending = Some(Job { world, surfaces });
            cvar.notify_one();
        }

        /// Recolhe o resultado mais recente já concluído (sem bloquear o fio principal).
        pub fn poll(&mut self) -> Option<BvhBuiltResult> {
            let rx = self.rx.as_ref()?;
            let mut latest = None;
            while let Ok(res) = rx.try_recv() {
                latest = Some(res);
            }
            if let Some(res) = &latest {
                if self.in_flight_key == Some(res.key) {
                    self.in_flight_key = None;
                }
            }
            latest
        }

        #[must_use]
        pub fn is_pending(&self) -> bool {
            self.in_flight_key.is_some()
        }

        pub fn clear_in_flight(&mut self) {
            self.in_flight_key = None;
        }
    }

    impl Drop for AsyncBvhBuilder {
        fn drop(&mut self) {
            if let Some(worker) = self.worker.take() {
                {
                    let (lock, cvar) = &*self.slot;
                    let mut guard = match lock.lock() {
                        Ok(g) => g,
                        Err(e) => e.into_inner(),
                    };
                    guard.shutdown = true;
                    guard.pending = None;
                    cvar.notify_all();
                }
                let _ = worker.join();
            }
        }
    }
}

#[cfg(target_arch = "wasm32")]
mod imp {
    use render_core::Bvh;
    use render_raster::rt::{WorldSurfaces, WorldTriangles};

    use super::BvhBuiltResult;

    /// Fallback síncrono no web/wasm32: mantém a mesma interface de `submit`/`poll`.
    #[derive(Default)]
    pub struct AsyncBvhBuilder {
        completed: Option<BvhBuiltResult>,
    }

    impl AsyncBvhBuilder {
        #[must_use]
        pub fn new() -> Self {
            Self::default()
        }

        pub fn submit(&mut self, world: WorldTriangles, surfaces: Option<WorldSurfaces>) {
            let bvh = Bvh::build(&world.positions, &world.indices).ok();
            self.completed = Some(BvhBuiltResult {
                key: world.key,
                bvh,
                world,
                surfaces,
            });
        }

        pub fn poll(&mut self) -> Option<BvhBuiltResult> {
            self.completed.take()
        }

        #[must_use]
        pub fn is_pending(&self) -> bool {
            self.completed.is_some()
        }

        pub fn clear_in_flight(&mut self) {
            self.completed = None;
        }
    }
}

pub use imp::AsyncBvhBuilder;

#[cfg(test)]
#[cfg(not(target_arch = "wasm32"))]
mod tests {
    use super::*;
    use std::time::{Duration, Instant};

    fn dummy_world(key: u64, z: f32) -> WorldTriangles {
        WorldTriangles {
            positions: vec![[0.0, 0.0, z], [1.0, 0.0, z], [0.0, 1.0, z]],
            indices: vec![0, 1, 2],
            bounds: ([0.0, 0.0, z], [1.0, 1.0, z]),
            key,
        }
    }

    #[test]
    fn async_bvh_builder_constroi_em_segundo_plano_sem_travar_poll() {
        let mut builder = AsyncBvhBuilder::new();
        assert!(!builder.is_pending());
        builder.submit(dummy_world(11, 0.0), None);
        assert!(builder.is_pending());
        // Submeter a mesma chave em seguida é no-op.
        builder.submit(dummy_world(11, 0.0), None);

        let deadline = Instant::now() + Duration::from_secs(3);
        let mut result = None;
        while Instant::now() < deadline {
            if let Some(res) = builder.poll() {
                result = Some(res);
                break;
            }
            std::thread::sleep(Duration::from_millis(2));
        }
        let res = result.expect("BVH deveria concluir em segundo plano");
        assert_eq!(res.key, 11);
        assert!(res.bvh.is_some());
        assert!(!builder.is_pending());
    }

    #[test]
    fn async_bvh_builder_aplica_politica_latest_wins() {
        let mut builder = AsyncBvhBuilder::new();
        builder.submit(dummy_world(101, 0.0), None);
        builder.submit(dummy_world(102, 1.0), None);
        builder.submit(dummy_world(103, 2.0), None);

        let deadline = Instant::now() + Duration::from_secs(3);
        let mut last_key = 0;
        while Instant::now() < deadline {
            if let Some(res) = builder.poll() {
                last_key = res.key;
                if !builder.is_pending() {
                    break;
                }
            }
            std::thread::sleep(Duration::from_millis(2));
        }
        assert_eq!(last_key, 103);
        assert!(!builder.is_pending());
    }
}
