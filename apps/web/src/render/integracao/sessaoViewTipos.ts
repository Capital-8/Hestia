/**
 * Tipos e funções puras da integração da view Render, separados de `sessaoView.ts` (limite de linhas).
 */

import type { useUi } from "../../editor/state.ts";
import type {
  RenderPerfil,
  RenderViewCaptureState,
} from "../../editor/renderView.ts";
import type {
  RenderSessionStore,
  OpcoesSessaoRender,
} from "../session/store.ts";
import type { RenderSessionSnapshot } from "../session/types.ts";

/**
 * A5: chave do estado temporário da vista 3D. Hide temporário, isolamento e Reveal vivem no estado de interface (não no
 * projeto), então uma mudança neles precisa republicar a cena do render como qualquer edição.
 */
export function chaveDaVisibilidadeTemporaria3D(
  st: ReturnType<typeof useUi.getState>,
): string {
  return JSON.stringify(st.viewTemp["3d"] ?? null);
}

export interface OpcoesIntegracao {
  /** Sessão injetada (teste); default = `RenderSessionStore` real. */
  criarSessao?: (perfil: RenderPerfil) => RenderSessionStore;
  perfil?: RenderPerfil;
  /** Opções extra da sessão (relógio/teste). */
  opcoesSessao?: OpcoesSessaoRender;
  /** Debounce do snapshot quando o projeto muda (default 400 ms). */
  intervaloCenaMs?: number;
  /** Debounce da gravação da casca/câmera (default 250 ms; F5 sempre grava na hora). */
  intervaloPersistenciaMs?: number;
  /** Alvo de `pagehide`/`beforeunload` (teste); default = `globalThis` quando tiver ouvintes. */
  janela?: JanelaEventos | null;
  /** F1.17: no web o quadro vem do worker WebGPU; sem ele a sessão não deve esperar 60 s. */
  temWorkerWeb?: boolean;
}

/** O mínimo de `Window` usado para gravar a casca no F5 (injetável no teste em Node). */
export interface JanelaEventos {
  addEventListener(tipo: string, ouvinte: () => void): void;
  removeEventListener(tipo: string, ouvinte: () => void): void;
}

export function janelaPadrao(): JanelaEventos | null {
  const w = globalThis as unknown as Partial<JanelaEventos>;
  return typeof w.addEventListener === "function" &&
    typeof w.removeEventListener === "function"
    ? (w as JanelaEventos)
    : null;
}

/** Projeção do job de captura do snapshot para a casca (faixa de progresso, W35a). */
export function capturaDoSnapshot(
  snap: RenderSessionSnapshot,
): RenderViewCaptureState | null {
  return snap.job
    ? {
        jobId: snap.job.jobId,
        phase: snap.job.phase,
        fraction: snap.job.fraction,
        samplesDone: snap.job.samplesDone,
        totalSamples: snap.job.totalUnits,
        etaMs: snap.job.etaMs,
        startedAt: snap.job.startedAt,
        stopRequested: snap.job.stopRequested,
      }
    : null;
}
