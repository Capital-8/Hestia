/**
 * Checagens construtivas (por código, sem interface), puras sobre um Project.
 * Ficam no pacote engine (usam a geometria resolvida do motor) e são reexportadas aqui para o script da vitrine.
 */
export {
  analisarConstrutivo,
  checagensConstrutivas,
  criarCacheConstrutivo,
  limparCacheConstrutivo,
  CACHE_CONSTRUTIVO,
  type CacheConstrutivo,
  type Checagem,
  type ResultadoConstrutivo,
} from '@hestia/engine';
