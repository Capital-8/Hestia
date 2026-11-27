//! Montagem da GPU das nuvens **fora do quadro** da prévia (W43).
//!
//! [`crate::clouds::CloudsGpu::from_fields`] compila os dois pipelines de compute (concatenação
//! grande de `cloud_noise.wgsl` + `clouds.wgsl`), cria o duplo buffer do cache por direção, o mapa
//! de sombra e envia ~8,5 MiB de ruído 3D. Na primeira abertura isso travava a prévia por ~2,7 s
//! depois do ruído. Aqui o mesmo trabalho roda numa thread ([`CloudsGpuJob`]) com o
//! `wgpu::Device`/`wgpu::Queue` clonados (são `Send + Sync`); a prévia consulta [`CloudsGpuJob::poll`]
//! a cada quadro e **nunca espera** — publica o céu sem nuvens até o resultado chegar. A captura
//! still usa [`CloudsGpuJob::wait`] e continua esperando as nuvens (W32), bloqueando só ali.
//!
//! A decisão do quadro é pura e testável ([`plan_cloud_gpu`]): o plano devolve `spawn` (montar),
//! `install` (usar o resultado) e `wait` (bloquear) — `wait` **nunca** é verdadeiro na prévia.

use std::sync::mpsc::{self, Receiver, TryRecvError};

use crate::cloud_noise_cpu::CloudNoiseFields;
use crate::clouds::CloudsGpu;

/// Estado do trabalho de montagem do ponto de vista do quadro.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CloudJobStatus {
    /// Nenhum job em andamento.
    None,
    /// A thread ainda está montando.
    Pending,
    /// O resultado está pronto para instalar.
    Ready,
    /// A thread caiu sem entregar (o chamador recomeça).
    Failed,
}

/// O que o quadro faz com a montagem das nuvens neste passo.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct CloudGpuPlan {
    /// Disparar a montagem em segundo plano (ruído já pronto).
    pub spawn: bool,
    /// Instalar o resultado pronto.
    pub install: bool,
    /// **Bloquear** esperando o worker. Só o still pode (`still = true`).
    pub wait: bool,
}

impl CloudGpuPlan {
    /// Plano vazio (nada a fazer neste quadro).
    pub const NONE: Self = Self {
        spawn: false,
        install: false,
        wait: false,
    };
}

/// Plano puro do quadro: a prévia (`still = false`) **nunca** devolve `wait`.
///
/// `noise_ready` diz se os volumes de ruído já estão na mão (cache lido ou thread concluída). Com o
/// job pendente a prévia segue sem nuvens; com o job pronto instala; sem job e com ruído pronto
/// dispara a montagem. O still espera o job pendente e, sem ruído, bloqueia na geração/leitura.
#[must_use]
pub const fn plan_cloud_gpu(status: CloudJobStatus, noise_ready: bool, still: bool) -> CloudGpuPlan {
    match status {
        CloudJobStatus::Ready => CloudGpuPlan {
            spawn: false,
            install: true,
            wait: false,
        },
        CloudJobStatus::Pending => CloudGpuPlan {
            spawn: false,
            install: false,
            wait: still,
        },
        CloudJobStatus::Failed => CloudGpuPlan {
            spawn: false,
            install: false,
            wait: still,
        },
        CloudJobStatus::None => CloudGpuPlan {
            spawn: noise_ready,
            install: false,
            wait: still && !noise_ready,
        },
    }
}

/// Resultado da consulta ao job (não bloqueia).
///
/// O `CloudsGpu` vai em `Box` porque o enum é consultado a cada quadro: o valor pronto é grande
/// (~1,9 KiB de handles) e o box mantém o enum pequeno no caminho pendente.
pub enum CloudGpuPoll {
    /// A thread ainda está montando.
    Pending,
    /// A montagem terminou (pipelines, bind groups e uploads prontos).
    Ready(Box<CloudsGpu>),
    /// A thread caiu sem entregar (o chamador recomeça do ruído).
    Failed,
}

/// Canal de um resultado vindo de uma thread (genérico para testar os três estados sem GPU).
struct JobReceiver<T> {
    receiver: Receiver<T>,
}

enum JobPoll<T> {
    Pending,
    Ready(T),
    Failed,
}

impl<T> JobReceiver<T> {
    fn poll(&mut self) -> JobPoll<T> {
        match self.receiver.try_recv() {
            Ok(value) => JobPoll::Ready(value),
            Err(TryRecvError::Empty) => JobPoll::Pending,
            Err(TryRecvError::Disconnected) => JobPoll::Failed,
        }
    }

    fn wait(self) -> Option<T> {
        self.receiver.recv().ok()
    }
}

/// Montagem do [`CloudsGpu`] numa thread própria (W43).
pub struct CloudsGpuJob {
    inner: JobReceiver<CloudsGpu>,
}

impl CloudsGpuJob {
    /// Dispara a montagem em segundo plano com o dispositivo/fila clonados (baratos; são handles).
    ///
    /// `cache` é o cache de pipelines do Vulkan (W43), opcional. No `wasm32` (sem threads) a
    /// montagem acontece na chamada, mas o resultado já sai pronto no primeiro [`Self::poll`].
    #[must_use]
    pub fn spawn(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        cache: Option<&wgpu::PipelineCache>,
        cache_width: u32,
        cache_height: u32,
        shadow_size: u32,
        fields: CloudNoiseFields,
    ) -> Self {
        let (sender, receiver) = mpsc::channel();
        let device = device.clone();
        let queue = queue.clone();
        let cache = cache.cloned();
        #[cfg(not(target_arch = "wasm32"))]
        {
            // Se a thread não subir, o `sender` cai com o `Err` e `poll` devolve `Failed`
            // (a prévia recomeça pelo ruído; o still cai no caminho síncrono).
            let _ = std::thread::Builder::new().name("hestia-cloud-gpu".to_owned()).spawn(move || {
                let clouds = CloudsGpu::from_fields_cached(&device, &queue, cache_width, cache_height, shadow_size, &fields, cache.as_ref());
                let _ = sender.send(clouds);
            });
        }
        #[cfg(target_arch = "wasm32")]
        {
            let clouds = CloudsGpu::from_fields_cached(&device, &queue, cache_width, cache_height, shadow_size, &fields, cache.as_ref());
            let _ = sender.send(clouds);
        }
        Self {
            inner: JobReceiver { receiver },
        }
    }

    /// Consulta sem bloquear.
    pub fn poll(&mut self) -> CloudGpuPoll {
        match self.inner.poll() {
            JobPoll::Pending => CloudGpuPoll::Pending,
            JobPoll::Ready(clouds) => CloudGpuPoll::Ready(Box::new(clouds)),
            JobPoll::Failed => CloudGpuPoll::Failed,
        }
    }

    /// Espera a montagem (só o still usa; a prévia nunca chama).
    #[must_use]
    pub fn wait(self) -> Option<CloudsGpu> {
        self.inner.wait()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Estados do canal: pendente, pronto e falhou — com valores literais.
    #[test]
    fn job_tem_estados_pendente_pronto_e_falhou() {
        let (sender, receiver) = mpsc::channel::<u32>();
        let mut job = JobReceiver { receiver };
        assert!(matches!(job.poll(), JobPoll::Pending), "sem envio ainda: pendente");
        sender.send(42).expect("envio");
        match job.poll() {
            JobPoll::Ready(value) => assert_eq!(value, 42),
            _ => panic!("depois do envio: pronto"),
        }

        let (sender, receiver) = mpsc::channel::<u32>();
        let mut job = JobReceiver { receiver };
        drop(sender);
        assert!(matches!(job.poll(), JobPoll::Failed), "canal fechado sem valor: falhou");

        let (sender, receiver) = mpsc::channel::<u32>();
        let job = JobReceiver { receiver };
        sender.send(7).expect("envio");
        assert_eq!(job.wait(), Some(7), "a captura espera e recebe o valor");
        let (sender, receiver) = mpsc::channel::<u32>();
        drop(sender);
        assert_eq!(JobReceiver::<u32> { receiver }.wait(), None, "sem valor: a captura não trava para sempre");
    }

    /// A prévia **nunca** espera; a captura espera o job pendente.
    #[test]
    fn previa_nunca_bloqueia_e_captura_espera() {
        for noise_ready in [false, true] {
            for status in [CloudJobStatus::None, CloudJobStatus::Pending, CloudJobStatus::Ready, CloudJobStatus::Failed] {
                let plan = plan_cloud_gpu(status, noise_ready, false);
                assert!(!plan.wait, "prévia bloqueou com {status:?} (ruído pronto = {noise_ready})");
            }
        }
        assert_eq!(
            plan_cloud_gpu(CloudJobStatus::Pending, false, true),
            CloudGpuPlan {
                spawn: false,
                install: false,
                wait: true
            },
            "still espera o job pendente"
        );
        assert!(plan_cloud_gpu(CloudJobStatus::Ready, false, false).install);
        assert!(!plan_cloud_gpu(CloudJobStatus::Ready, false, false).wait);
        assert_eq!(
            plan_cloud_gpu(CloudJobStatus::None, true, false),
            CloudGpuPlan {
                spawn: true,
                install: false,
                wait: false
            },
            "ruído pronto e sem job: dispara"
        );
        assert_eq!(
            plan_cloud_gpu(CloudJobStatus::None, false, false),
            CloudGpuPlan::NONE,
            "sem ruído: nada a fazer na prévia"
        );
        assert_eq!(
            plan_cloud_gpu(CloudJobStatus::None, false, true),
            CloudGpuPlan {
                spawn: false,
                install: false,
                wait: true
            },
            "still sem ruído: bloqueia na leitura/geração"
        );
        assert_eq!(
            plan_cloud_gpu(CloudJobStatus::Failed, false, false),
            CloudGpuPlan::NONE,
            "falha não instala nem trava a prévia (recomeça no quadro seguinte)"
        );
    }
}
