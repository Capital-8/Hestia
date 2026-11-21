//! Cache de malhas por `hash` com contagem de referência e LRU (`CONTRATO-CENA §3.3/§4.3`).
//!
//! O contrato é explícito: dois donos do mesmo hash **não duplicam bytes**; um `hash` só é liberado
//! quando a última entidade que o usa sai (ou sob pressão, se estiver sem referência). O cache não
//! substitui a cena: o snapshot/delta continua autoritativo e o host reenvia o que foi evictado.

use std::collections::HashMap;

/// Uma entrada do cache. `refs` conta entidades que a usam; `last_used` ordena o LRU.
#[derive(Debug, Clone)]
struct CacheEntry<V> {
    value: V,
    refs: u32,
    last_used: u64,
    bytes: usize,
}

/// Cache genérico indexado pelo `mesh.hash`.
#[derive(Debug, Clone)]
pub struct MeshCache<V> {
    entries: HashMap<String, CacheEntry<V>>,
    capacity_bytes: usize,
    clock: u64,
}

impl<V> Default for MeshCache<V> {
    fn default() -> Self {
        Self::new(usize::MAX)
    }
}

impl<V> MeshCache<V> {
    /// Cache com teto de bytes (pressão de VRAM). `usize::MAX` = sem evicção automática.
    #[must_use]
    pub fn new(capacity_bytes: usize) -> Self {
        Self {
            entries: HashMap::new(),
            capacity_bytes,
            clock: 0,
        }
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
    pub fn capacity_bytes(&self) -> usize {
        self.capacity_bytes
    }

    #[must_use]
    pub fn total_bytes(&self) -> usize {
        self.entries.values().map(|e| e.bytes).sum()
    }

    /// Insere se o hash ainda não existe. Devolve `true` quando inseriu; `false` quando o hash já
    /// estava presente (deduplicação por conteúdo: os bytes não são duplicados).
    pub fn insert(&mut self, hash: impl Into<String>, value: V, bytes: usize) -> bool {
        let hash = hash.into();
        if let Some(entry) = self.entries.get_mut(&hash) {
            self.clock += 1;
            entry.last_used = self.clock;
            return false;
        }
        self.clock += 1;
        self.entries.insert(
            hash,
            CacheEntry {
                value,
                refs: 0,
                last_used: self.clock,
                bytes,
            },
        );
        true
    }

    /// Consulta sem adquirir referência e sem tocar no LRU (leitura de diagnóstico).
    #[must_use]
    pub fn peek(&self, hash: &str) -> Option<&V> {
        self.entries.get(hash).map(|entry| &entry.value)
    }

    /// Consulta sem adquirir referência, atualizando o LRU.
    pub fn get(&mut self, hash: &str) -> Option<&V> {
        self.clock += 1;
        let clock = self.clock;
        let entry = self.entries.get_mut(hash)?;
        entry.last_used = clock;
        Some(&entry.value)
    }

    /// Adquire uma referência (uma entidade passou a usar o hash).
    pub fn acquire(&mut self, hash: &str) -> Option<&V> {
        self.clock += 1;
        let clock = self.clock;
        let entry = self.entries.get_mut(hash)?;
        entry.refs = entry.refs.saturating_add(1);
        entry.last_used = clock;
        Some(&entry.value)
    }

    /// Libera uma referência. O buffer continua no cache até a remoção explícita ou evicção.
    pub fn release(&mut self, hash: &str) {
        if let Some(entry) = self.entries.get_mut(hash) {
            entry.refs = entry.refs.saturating_sub(1);
        }
    }

    #[must_use]
    pub fn refs(&self, hash: &str) -> u32 {
        self.entries.get(hash).map_or(0, |e| e.refs)
    }

    /// Define o refcount depois de reconstruir o cache a partir da cena aplicada
    /// (`CONTRATO-CENA §4.3`: uma referência por entidade que usa o hash).
    pub fn set_refs(&mut self, hash: &str, refs: u32) {
        if let Some(entry) = self.entries.get_mut(hash) {
            entry.refs = refs;
        }
    }

    #[must_use]
    pub fn contains(&self, hash: &str) -> bool {
        self.entries.contains_key(hash)
    }

    /// Hashes presentes, ordenados (diagnóstico e reconstrução de refcounts).
    #[must_use]
    pub fn hashes(&self) -> Vec<&String> {
        let mut hashes: Vec<&String> = self.entries.keys().collect();
        hashes.sort();
        hashes
    }

    /// Remove o hash; devolve o valor. Usado quando a última entidade sai.
    pub fn remove(&mut self, hash: &str) -> Option<V> {
        self.entries.remove(hash).map(|e| e.value)
    }

    /// Remove o hash **somente** se não houver referência viva (refcount = 0).
    pub fn remove_if_unused(&mut self, hash: &str) -> Option<V> {
        if self.entries.get(hash).is_some_and(|e| e.refs == 0) {
            self.entries.remove(hash).map(|e| e.value)
        } else {
            None
        }
    }

    /// Mantém somente os hashes aprovados pelo predicado (aplicação de snapshot/delta).
    pub fn retain(&mut self, mut keep: impl FnMut(&str, &V) -> bool) {
        self.entries.retain(|hash, entry| keep(hash, &entry.value));
    }

    /// Evicção LRU sob pressão: remove entradas **sem referência** até caber em `max_bytes`.
    /// Devolve os hashes removidos (o host precisa reenviá-los no próximo uso).
    pub fn evict_lru(&mut self, max_bytes: usize) -> Vec<String> {
        let mut removed = Vec::new();
        while self.total_bytes() > max_bytes {
            let victim = self
                .entries
                .iter()
                .filter(|(_, entry)| entry.refs == 0)
                .min_by_key(|(_, entry)| entry.last_used)
                .map(|(hash, _)| hash.clone());
            let Some(hash) = victim else { break };
            self.entries.remove(&hash);
            removed.push(hash);
        }
        removed
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mesmo_hash_nao_duplica_bytes() {
        let mut cache = MeshCache::new(1024);
        assert!(cache.insert("blake3:aa", vec![1_u8; 10], 10));
        assert!(!cache.insert("blake3:aa", vec![2_u8; 10], 10));
        assert_eq!(cache.len(), 1);
        assert_eq!(cache.total_bytes(), 10);
        assert_eq!(cache.get("blake3:aa"), Some(&vec![1_u8; 10]));
    }

    #[test]
    fn refcount_reconstruido_marca_uso() {
        let mut cache = MeshCache::new(1024);
        cache.insert("a", 1, 10);
        cache.insert("b", 2, 10);
        cache.set_refs("a", 2);
        assert_eq!(cache.refs("a"), 2);
        assert_eq!(cache.refs("b"), 0);
        let hashes: Vec<&str> = cache.hashes().into_iter().map(String::as_str).collect();
        assert_eq!(hashes, vec!["a", "b"]);
        // Com refs > 0, `a` não é vítima do LRU mesmo sob pressão.
        assert_eq!(cache.evict_lru(0), vec!["b".to_owned()]);
    }

    #[test]
    fn lru_nao_remove_hash_em_uso() {
        let mut cache = MeshCache::new(0);
        cache.insert("a", 1, 10);
        cache.insert("b", 2, 10);
        cache.acquire("a");
        let removed = cache.evict_lru(0);
        assert_eq!(removed, vec!["b".to_owned()]);
        assert!(cache.contains("a"));
        cache.release("a");
        assert_eq!(cache.remove_if_unused("a"), Some(1));
        assert!(cache.is_empty());
    }
}
