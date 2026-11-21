//! Buffer de deltas recebidos durante um job (`CONTRATO-CENA §4.6`).
//!
//! A cena é imutável durante a captura: o delta é **acked** e guardado, e só aplica depois do
//! estado terminal (`done`/`cancel`/`error`). O teto é de 8 deltas ou 64 MiB; ao estourar, o
//! buffer é descartado e o chamador pede `scene.resync` **depois** do job (`§4.6`).

use std::collections::VecDeque;

use crate::params::{DELTA_BUFFER_MAX_BYTES, DELTA_BUFFER_MAX_DELTAS};

/// Resultado de uma tentativa de bufferizar.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BufferPush {
    /// Delta guardado; será aplicado após o terminal.
    Buffered,
    /// Limite estourado: o buffer foi limpo e o chamador deve pedir resync após o job.
    Overflow,
}

/// Fila limitada de deltas. O payload é genérico para o dono do estado decidir o que guardar
/// (delta tipado + malhas já decodificadas).
#[derive(Debug, Clone)]
pub struct DeltaBuffer<T> {
    entries: VecDeque<T>,
    bytes: u64,
    overflowed: bool,
}

impl<T> Default for DeltaBuffer<T> {
    fn default() -> Self {
        Self::new()
    }
}

impl<T> DeltaBuffer<T> {
    #[must_use]
    pub fn new() -> Self {
        Self {
            entries: VecDeque::new(),
            bytes: 0,
            overflowed: false,
        }
    }

    /// Guarda um delta de `bytes` bytes. No estouro, limpa tudo e marca `overflowed`; a captura em
    /// andamento **não** é afetada (`CONTRATO-CENA §4.6`).
    pub fn push(&mut self, value: T, bytes: u64) -> BufferPush {
        if self.entries.len() >= DELTA_BUFFER_MAX_DELTAS || self.bytes.saturating_add(bytes) > DELTA_BUFFER_MAX_BYTES {
            self.clear();
            self.overflowed = true;
            return BufferPush::Overflow;
        }
        self.bytes = self.bytes.saturating_add(bytes);
        self.entries.push_back(value);
        BufferPush::Buffered
    }

    #[must_use]
    pub fn len(&self) -> usize {
        self.entries.len()
    }

    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }

    #[must_use]
    pub fn bytes(&self) -> u64 {
        self.bytes
    }

    #[must_use]
    pub fn overflowed(&self) -> bool {
        self.overflowed
    }

    /// Drena na ordem de chegada (a ordem das revisões).
    pub fn drain(&mut self) -> Vec<T> {
        self.bytes = 0;
        self.entries.drain(..).collect()
    }

    /// Descarta o buffer (ex.: snapshot mais novo chegou) e zera o estado de estouro.
    pub fn clear(&mut self) {
        self.entries.clear();
        self.bytes = 0;
        self.overflowed = false;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn limite_de_oito_deltas_estoura_e_limpa() {
        let mut buffer = DeltaBuffer::new();
        for index in 0..DELTA_BUFFER_MAX_DELTAS {
            assert_eq!(buffer.push(index, 1), BufferPush::Buffered);
        }
        assert_eq!(buffer.len(), DELTA_BUFFER_MAX_DELTAS);
        assert!(!buffer.overflowed());
        assert_eq!(buffer.push(99, 1), BufferPush::Overflow);
        assert!(buffer.is_empty());
        assert_eq!(buffer.bytes(), 0);
        assert!(buffer.overflowed());
    }

    #[test]
    fn limite_de_bytes_estoura_antes_do_numero() {
        let mut buffer = DeltaBuffer::new();
        assert_eq!(buffer.push("a", DELTA_BUFFER_MAX_BYTES / 2), BufferPush::Buffered);
        assert_eq!(buffer.push("b", DELTA_BUFFER_MAX_BYTES / 2), BufferPush::Buffered);
        assert_eq!(buffer.push("c", 1), BufferPush::Overflow);
        assert!(buffer.is_empty());
    }

    #[test]
    fn drena_na_ordem_de_chegada() {
        let mut buffer = DeltaBuffer::new();
        buffer.push(1, 1);
        buffer.push(2, 1);
        buffer.push(3, 1);
        assert_eq!(buffer.drain(), vec![1, 2, 3]);
        assert_eq!(buffer.bytes(), 0);
    }
}
