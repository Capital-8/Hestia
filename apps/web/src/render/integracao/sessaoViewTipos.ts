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

/**
 * `true` quando entre duas versões do projeto só o bloco `render` mudou (hora do dia, nuvens,
 * deslizadores do painel). O projeto é imutável (Immer): o que não mudou mantém a identidade, então a
 * comparação é por referência e custa O(chaves). Nesse caso a cena (geometria/materiais/luzes) NÃO
 * precisa ser remontada — os settings seguem por `atualizarSettings`. Remontar a cada mudança de
 * settings travava a interface 30–80 ms e reenviava a geometria ao sidecar (teste no app, 2026-11-26).
 */
export function soMudouORender(antes: object | null, agora: object): boolean {
  if (antes === null || antes === agora) return antes !== null;
  const a = antes as Record<string, unknown>;
  const b = agora as Record<string, unknown>;
  for (const chave of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (chave !== 'render' && a[chave] !== b[chave]) return false;
  }
  return true;
}

/**
 * Assina o projeto para a view Render: mudança só no bloco `render` (inclui desfazer/refazer do
 * painel e o gesto de céu a ~30 Hz) envia só os settings; qualquer outra remonta a cena.
 */
export function assinarProjetoDoRender(
  store: { subscribe(ouvinte: () => void): () => void },
  projeto: () => object,
  remontarCena: () => void,
  enviarSettings: () => void,
): () => void {
  let ultimo: object | null = projeto();
  return store.subscribe(() => {
    const agora = projeto();
    const soRender = soMudouORender(ultimo, agora);
    ultimo = agora;
    if (soRender) enviarSettings();
    else remontarCena();
  });
}
