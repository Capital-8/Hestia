/**
 * Projeções puras entre a sessão de render e a casca/palco (F1.13/F1.14) — extraídas de `sessaoView.ts` para caber no
 * limite de linhas. Nada aqui toca em sessão, DOM ou sidecar: recebem snapshot/plano e devolvem o tipo da UI.
 */

import {
  useRenderView,
  webgpuDisponivel,
  type RenderPerfil,
  type RenderViewBackendId,
  type RenderViewCapacidades,
} from '../../editor/renderView.ts';
import type { PreviewChannel } from '@hestia/plugin-api';
import type { RenderStageCapacidades, RenderStagePrevia } from '../../ui/render/RenderStage.tsx';
import type { RenderSessionSnapshot } from '../session/types.ts';
import { planejarPrevia } from './planoPrevia.ts';

export function backendDaCasca(estado: RenderSessionSnapshot['backend']['estado']): RenderViewBackendId {
  switch (estado) {
    case 'pronta':
      return 'ready';
    case 'iniciando':
      return 'preparing';
    case 'falha':
      return 'failed';
    default:
      return 'absent';
  }
}

/** Capacidades efetivas do snapshot (o `hello` já projetado pela sessão); nunca `previa: 'none'`. */
export function capacidadesDaSessao(snap: RenderSessionSnapshot, perfil: RenderPerfil): RenderViewCapacidades {
  const plano = planejarPrevia({
    anunciado: snap.backend.previa,
    nomeShm: snap.backend.nomeShm ?? null,
    desktop: perfil === 'desktop',
  });
  return {
    perfil,
    previa: plano.previa,
    nomeShm: plano.nomeShm,
    motivoPrevia: plano.motivo,
    largura: snap.backend.largura ?? 1920,
    altura: snap.backend.altura ?? 1080,
    features: snap.backend.features ?? [],
    webgpu: perfil === 'desktop' ? true : snap.backend.webgpu ?? webgpuDisponivel(),
  };
}

/** `RenderViewCapacidades` → contrato do palco (F1.14). */
export function capacidadesDoStage(c: RenderViewCapacidades): RenderStageCapacidades {
  return {
    perfil: c.perfil,
    previa: c.previa,
    largura: c.largura,
    altura: c.altura,
    features: c.features,
    webgpu: c.webgpu,
    motivoPrevia: c.motivoPrevia,
  };
}

/** Fonte da prévia: sem criador de segmento no app (`DV-71`), o plano é `ws` com motivo. */
export function previaDaSessao(): RenderStagePrevia {
  const c = useRenderView.getState().capacidades;
  return {
    nomeShm: c.previa === 'shm' ? c.nomeShm : null,
    aoMudancaCanal: registrarMudancaDeCanal,
  };
}

/** DV-71: uma queda de canal precisa deixar rastro (log + `data-motivo-previa`), não sumir. */
export function registrarMudancaDeCanal(canal: PreviewChannel, motivo: string | null): void {
  const s = useRenderView.getState();
  const efetivo = canal === 'none' ? 'ws' : canal;
  if (s.capacidades.previa !== efetivo || s.capacidades.motivoPrevia !== motivo) {
    useRenderView.setState({ capacidades: { ...s.capacidades, previa: efetivo, motivoPrevia: motivo } });
  }
  if (motivo) globalThis.console?.info?.('[render] prévia em fallback', efetivo, motivo);
}

/** M4: a galeria não monta palco, então abrir sessão ali só levaria a `preparing` → timeout. */
export function deveAbrirSessaoDaView(estado: { gallery: boolean }): boolean {
  return !estado.gallery;
}

/**
 * M6/F1.17: hoje o navegador não tem worker WASM/WebGPU que chame `apresentarQuadro`; sem isso o `preparing` só
 * termina em timeout de 60 s. Melhor dizer `unsupported` de imediato (DV-73).
 */
export function motivoSessaoIndisponivel(perfil: RenderPerfil, temWorker: boolean): string | null {
  return perfil === 'web' && !temWorker ? 'worker_webgpu_ausente' : null;
}
