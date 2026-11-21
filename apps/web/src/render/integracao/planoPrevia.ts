/**
 * Plano de prévia da view Render (F1.13/F1.14; `DECISOES §3.5`, `DESVIOS DV-37/DV-70/DV-71`).
 *
 * O contrato v1 pede que **o app** crie o segmento `HESTIA_PREVIEW_SHM` antes do spawn. Nesta árvore
 * o webview ainda não tem a ponte Tauri para criar o segmento (`registrar_fonte_previa`/
 * `configurar_ambiente_previa` existem no Rust, mas não há comando exposto; `DV-71`). Sem nome de
 * segmento, a regra é **nunca anunciar `none` em silêncio**: o plano cai para `ws` com motivo.
 *
 * O `hello` já chega normalizado pelo sidecar (sem nome válido ele anuncia `ws`), mas esta função é o
 * ponto único do app: o palco recebe um canal sempre desenhável (`shm` ou `ws`).
 */

import type { PreviewChannel } from '@hestia/plugin-api';

export type CanalDesenhavel = Exclude<PreviewChannel, 'none'>;

export interface PlanoPrevia {
  previa: CanalDesenhavel;
  /** Nome do segmento criado pelo app; `null` no fallback `ws`. */
  nomeShm: string | null;
  /** Motivo estável do fallback, ou `null` quando o canal anunciado foi respeitado. */
  motivo: string | null;
}

export interface OpcoesPlanoPrevia {
  /** Canal anunciado no `hello` (ou `null` antes do handshake). */
  anunciado: PreviewChannel | null;
  /** Segmento existente (futuro criador no app); ausente = fallback `ws`. */
  nomeShm?: string | null;
  /** `false` no navegador (o render é worker WASM; não há segmento POSIX). */
  desktop: boolean;
}

/** Nome aceito pelo sidecar: `hestia-render-preview-<pid>-<nonce de 128 bits em hex>`. */
export function nomeShmValido(nome: string | null | undefined): nome is string {
  if (typeof nome !== 'string') return false;
  const resto = nome.startsWith('hestia-render-preview-') ? nome.slice('hestia-render-preview-'.length) : '';
  const [pid, nonce, ...sobra] = resto.split('-');
  return Boolean(pid && nonce && sobra.length === 0 && /^\d+$/.test(pid) && /^[0-9a-f]{32}$/i.test(nonce));
}

/**
 * Decide canal + segmento. Prioridade: `shm` só com nome válido; todo o resto vira `ws` com motivo
 * (`none` nunca chega ao palco).
 */
export function planejarPrevia(opcoes: OpcoesPlanoPrevia): PlanoPrevia {
  const { anunciado, desktop } = opcoes;
  const nome = opcoes.nomeShm ?? null;
  if (!desktop) {
    return { previa: 'ws', nomeShm: null, motivo: anunciado === 'ws' ? null : 'perfil_web' };
  }
  if (anunciado === 'shm') {
    return nomeShmValido(nome)
      ? { previa: 'shm', nomeShm: nome, motivo: null }
      : { previa: 'ws', nomeShm: null, motivo: 'shm_sem_nome' };
  }
  if (anunciado === 'none') return { previa: 'ws', nomeShm: null, motivo: 'canal_none' };
  if (anunciado === null) return { previa: 'ws', nomeShm: null, motivo: 'hello_pendente' };
  return { previa: 'ws', nomeShm: null, motivo: null };
}
