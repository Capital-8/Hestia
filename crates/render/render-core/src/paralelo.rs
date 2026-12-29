//! Divisão de trabalho de CPU em threads, sem dependência externa.
//!
//! O resultado sai na ordem dos itens e não depende do número de threads. Onde não há threads (web),
//! ou com um item só, tudo roda na thread do chamador.

use std::cell::Cell;
use std::sync::atomic::{AtomicUsize, Ordering};

/// Teto de threads por chamada: acima disso o ganho some na largura de banda da memória.
const THREADS_MAX: usize = 16;

thread_local! {
    static LIMITE: Cell<usize> = const { Cell::new(THREADS_MAX) };
}

fn nucleos() -> usize {
    std::thread::available_parallelism().map_or(1, std::num::NonZeroUsize::get)
}

/// Roda `f` como trabalho de segundo plano: as chamadas a [`mapear`] feitas nela usam no máximo um
/// quarto dos núcleos, para não disputar com o laço da prévia.
pub fn em_segundo_plano<R>(f: impl FnOnce() -> R) -> R {
    struct Restaurar(usize);
    impl Drop for Restaurar {
        fn drop(&mut self) {
            LIMITE.with(|l| l.set(self.0));
        }
    }
    let _restaurar = Restaurar(LIMITE.with(|l| l.replace((nucleos() / 4).clamp(1, THREADS_MAX))));
    f()
}

/// Aplica `f` a cada item em paralelo e devolve os resultados na ordem dos itens.
pub fn mapear<T: Sync, R: Send>(itens: &[T], f: impl Fn(&T) -> R + Sync) -> Vec<R> {
    let threads = nucleos().min(LIMITE.with(Cell::get)).min(itens.len());
    if threads <= 1 {
        return itens.iter().map(f).collect();
    }
    let proximo = AtomicUsize::new(0);
    let trabalhar = || {
        let mut feitos: Vec<(usize, R)> = Vec::new();
        loop {
            let i = proximo.fetch_add(1, Ordering::Relaxed);
            let Some(item) = itens.get(i) else { return feitos };
            feitos.push((i, f(item)));
        }
    };
    let mut todos: Vec<(usize, R)> = Vec::with_capacity(itens.len());
    std::thread::scope(|escopo| {
        // Thread que o sistema recusar não faz falta: a do chamador termina o serviço.
        let ajudantes: Vec<_> = (1..threads)
            .filter_map(|_| {
                std::thread::Builder::new()
                    .name("hestia-paralelo".to_owned())
                    .spawn_scoped(escopo, trabalhar)
                    .ok()
            })
            .collect();
        todos.extend(trabalhar());
        for ajudante in ajudantes {
            match ajudante.join() {
                Ok(feitos) => todos.extend(feitos),
                Err(panico) => std::panic::resume_unwind(panico),
            }
        }
    });
    todos.sort_unstable_by_key(|(i, _)| *i);
    todos.into_iter().map(|(_, r)| r).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mapear_preserva_a_ordem_e_cobre_todos_os_itens() {
        let itens: Vec<usize> = (0..1000).collect();
        assert_eq!(mapear(&itens, |i| i * 3), (0..1000).map(|i| i * 3).collect::<Vec<_>>());
        assert_eq!(mapear(&[7], |i| i + 1), vec![8]);
        assert!(mapear(&Vec::<u8>::new(), |i| *i).is_empty());
    }

    #[test]
    fn segundo_plano_limita_e_restaura() {
        let antes = LIMITE.with(Cell::get);
        let dentro = em_segundo_plano(|| LIMITE.with(Cell::get));
        assert!(dentro >= 1 && dentro <= (nucleos() / 4).max(1));
        assert_eq!(LIMITE.with(Cell::get), antes);
    }
}
