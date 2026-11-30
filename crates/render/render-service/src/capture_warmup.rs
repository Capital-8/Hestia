//! Pré-aquecimento da captura em segundo plano (W75).
//!
//! A sessão de render cria, **logo após a 1ª prévia publicada**, o grafo e os recursos que só o
//! still usa (pipelines já compilados, mapa de sombra do plano `for_capture` e volume DDGI). O
//! trabalho roda numa thread própria: o laço da prévia nunca espera por ele e nenhum quadro da
//! prévia é lido ou reaproveitado.
//!
//! O resultado é consumido por `take` quando o usuário clica em Capturar. Se ainda não estiver
//! pronto, o job cria o grafo no caminho antigo — o aquecimento é uma otimização, nunca um
//! pré-requisito. Falha (sem GPU, OOM, thread que não sobe) devolve `None` e a captura continua.

use std::sync::mpsc::{self, Receiver, RecvTimeoutError, TryRecvError};
use std::thread;
use std::time::Duration;

/// Um trabalho opcional em segundo plano com resultado de profundidade 1.
///
/// A API é pequena de propósito: `iniciar` nunca bloqueia, `pendente` responde pelo estado e
/// `try_take` só retira o resultado quando ele já chegou (`try_recv`, sem espera).
#[derive(Debug)]
pub struct Aquecimento<T> {
    nome: &'static str,
    receptor: Option<Receiver<Option<T>>>,
}

impl<T> Aquecimento<T> {
    /// Cria o aquecimento desligado; `iniciar` arma o trabalho quando o chamador quiser.
    #[must_use]
    pub const fn novo(nome: &'static str) -> Self {
        Self { nome, receptor: None }
    }

    /// Há um trabalho em andamento (o resultado ainda pode chegar neste tique).
    #[must_use]
    pub const fn pendente(&self) -> bool {
        self.receptor.is_some()
    }
}

impl<T: Send + 'static> Aquecimento<T> {
    /// Sobe a thread que executa `gerar`. Devolve `true` quando ela subiu; `false` se já havia um
    /// trabalho em andamento ou se o sistema recusou a thread. **Não bloqueia**: `gerar` roda fora
    /// do laço da prévia.
    pub fn iniciar(&mut self, gerar: impl FnOnce() -> Option<T> + Send + 'static) -> bool {
        if self.receptor.is_some() {
            return false;
        }
        let (envio, receptor) = mpsc::channel();
        let nome = self.nome;
        let subiu = thread::Builder::new().name(format!("hestia-aquecimento-{nome}")).spawn(move || {
            // `None` (sem GPU/OOM/erro) é entregue como ausência de resultado.
            let _ = envio.send(gerar());
        });
        if subiu.is_err() {
            return false;
        }
        self.receptor = Some(receptor);
        true
    }

    /// Retira o resultado **se já estiver pronto**; nunca espera. Um gerador que falhou deixa o
    /// aquecimento livre (`pendente() == false`) e devolve `None`.
    pub fn try_take(&mut self) -> Option<T> {
        let receptor = self.receptor.as_ref()?;
        match receptor.try_recv() {
            Ok(Some(valor)) => {
                self.receptor = None;
                Some(valor)
            }
            Ok(None) | Err(TryRecvError::Disconnected) => {
                self.receptor = None;
                None
            }
            Err(TryRecvError::Empty) => None,
        }
    }

    /// Consome o resultado esperando no máximo `timeout` se já houver um trabalho em andamento,
    /// evitando compilar um segundo `FrameGraph` duplicado quando o pré-aquecimento quase terminou.
    pub fn take_or_wait(&mut self, timeout: Duration) -> Option<T> {
        let receptor = self.receptor.take()?;
        match receptor.recv_timeout(timeout) {
            Ok(Some(valor)) => Some(valor),
            Ok(None) | Err(RecvTimeoutError::Disconnected | RecvTimeoutError::Timeout) => None,
        }
    }
}

#[cfg(test)]
mod tests {
    use std::sync::mpsc;
    use std::time::{Duration, Instant};

    use super::*;

    /// Espera o aquecimento ficar pronto com teto de tempo (teste nunca trava).
    fn esperar<T: Send + 'static>(aquecimento: &mut Aquecimento<T>, teto: Duration) -> Option<T> {
        let inicio = Instant::now();
        loop {
            if let Some(valor) = aquecimento.try_take() {
                return Some(valor);
            }
            if !aquecimento.pendente() || inicio.elapsed() > teto {
                return None;
            }
            thread::sleep(Duration::from_millis(1));
        }
    }

    #[test]
    fn iniciar_nao_bloqueia_e_entrega_o_resultado() {
        let (liberar, bloqueio) = mpsc::channel::<()>();
        let mut aquecimento = Aquecimento::novo("teste");
        let inicio = Instant::now();
        assert!(aquecimento.iniciar(move || {
            // Só termina quando o teste mandar: prova que `iniciar` não esperou o trabalho.
            let _ = bloqueio.recv_timeout(Duration::from_secs(2));
            Some(7_u32)
        }));
        assert!(inicio.elapsed() < Duration::from_millis(200), "iniciar esperou o gerador");
        assert!(aquecimento.pendente());
        assert_eq!(aquecimento.try_take(), None, "ainda não há resultado");
        liberar.send(()).expect("sinaliza o gerador");
        assert_eq!(esperar(&mut aquecimento, Duration::from_secs(2)), Some(7));
        assert!(!aquecimento.pendente());
    }

    #[test]
    fn gerador_sem_resultado_libera_o_aquecimento() {
        let mut aquecimento = Aquecimento::novo("falha");
        assert!(aquecimento.iniciar(|| None::<u32>));
        assert_eq!(esperar(&mut aquecimento, Duration::from_secs(2)), None);
        assert!(!aquecimento.pendente(), "falha não deixa o aquecimento preso");
    }

    #[test]
    fn nao_inicia_dois_trabalhos_ao_mesmo_tempo() {
        let (liberar, bloqueio) = mpsc::channel::<()>();
        let mut aquecimento = Aquecimento::novo("unico");
        assert!(aquecimento.iniciar(move || {
            let _ = bloqueio.recv_timeout(Duration::from_secs(2));
            Some(1_u8)
        }));
        assert!(!aquecimento.iniciar(|| Some(2_u8)), "já havia um trabalho");
        liberar.send(()).expect("sinaliza o gerador");
        assert_eq!(esperar(&mut aquecimento, Duration::from_secs(2)), Some(1));
    }

    #[test]
    fn take_or_wait_reaproveita_trabalho_em_andamento_sem_duplicar() {
        let (tx, rx) = mpsc::channel::<()>();
        let mut aquecimento = Aquecimento::novo("espera");
        assert!(aquecimento.iniciar(move || {
            let _ = rx.recv_timeout(Duration::from_secs(1));
            Some(99_u32)
        }));
        tx.send(()).expect("sinaliza");
        assert_eq!(aquecimento.take_or_wait(Duration::from_secs(2)), Some(99));
        assert!(!aquecimento.pendente());
        assert_eq!(aquecimento.take_or_wait(Duration::from_millis(10)), None);
    }
}
