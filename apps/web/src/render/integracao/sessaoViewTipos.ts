/**
 * Tipos e funções puras da integração da view Render, separados de `sessaoView.ts` (limite de linhas).
 */

import type { useUi } from "../../editor/state.ts";
import { t, useI18n } from "../../editor/i18n.ts";
import type {
  RenderPerfil,
  RenderViewCaptureState,
} from "../../editor/renderView.ts";
import type {
  RenderSessionStore,
  OpcoesSessaoRender,
  PastaSaidaPreparada,
} from "../session/store.ts";
import type { RenderFailure, RenderSessionSnapshot } from "../session/types.ts";
import type { RelogioDeEnvio } from "./limitadorEnvio.ts";
import { projetoIgualSemRender } from "./cacheCena.ts";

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
  /** W72: relógio/agendador do limitador da prévia (teste com timers falsos); default `setTimeout`. */
  relogioPrevia?: RelogioDeEnvio;
  /** Alvo de `pagehide`/`beforeunload` (teste); default = `globalThis` quando tiver ouvintes. */
  janela?: JanelaEventos | null;
  /** F1.17: no web o quadro vem do worker WebGPU; sem ele a sessão não deve esperar 60 s. */
  temWorkerWeb?: boolean;
  /** W71: prepara/cria a pasta de saída (default = comando Tauri); injetável no teste. */
  prepararPastaSaida?: (dir: string | null) => Promise<PastaSaidaPreparada | null>;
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

/**
 * Projeção do job de captura do snapshot para a casca (faixa de progresso, W35a).
 * W71: a faixa existe **só** em `rendering-still`; um job terminado em erro não pode deixar o
 * diálogo "Capturando…" aberto para sempre (o job terminal fica no snapshot para diagnóstico).
 */
export function capturaDoSnapshot(
  snap: RenderSessionSnapshot,
): RenderViewCaptureState | null {
  return snap.job && snap.state === 'rendering-still'
    ? {
        jobId: snap.job.jobId,
        kind: snap.job.kind,
        phase: snap.job.phase,
        fraction: snap.job.fraction,
        samplesDone: snap.job.samplesDone,
        totalSamples: snap.job.totalUnits,
        frame: snap.job.frame,
        totalFrames: snap.job.totalFrames,
        paused: snap.job.paused,
        etaMs: snap.job.etaMs,
        stage: snap.job.stage,
        startedAt: snap.job.startedAt,
        stopRequested: snap.job.stopRequested,
      }
    : null;
}

/**
 * W71: mensagem traduzida de uma falha de captura. `bad_output`/`timeout` têm texto próprio; o
 * fallback de pasta usa o aviso com o caminho novo. O detalhe cru do backend entra só no genérico.
 */
export function mensagemDeFalhaDeCaptura(falha: RenderFailure): string {
  const lang = useI18n.getState().lang;
  if (falha.detail?.fallback === true) {
    const dir = typeof falha.detail.dir === 'string' ? falha.detail.dir : '';
    return t(lang, 'rv_capture_dir_fallback', { dir });
  }
  if (falha.code === 'bad_output') return t(lang, 'rv_capture_error_bad_output');
  if (falha.code === 'timeout') return t(lang, 'rv_capture_error_timeout');
  if (falha.code === 'out_of_memory') return t(lang, 'rv_capture_error_oom');
  if (falha.code === 'gpu_lost') return t(lang, 'rv_capture_error_gpu');
  // O front já tentou ressincronizar cena/câmera/settings uma vez; o texto cru do protocolo não ajuda o usuário.
  if (falha.code === 'stale_scene' || falha.code === 'stale_camera' || falha.code === 'stale_settings') return t(lang, 'rv_capture_error_stale');
  return t(lang, 'rv_capture_error', { detail: falha.message });
}

/** W71: aviso de que a pasta pedida não pôde ser usada e a captura irá para `dir`. */
export function avisoPastaDeFallback(dir: string): string {
  return t(useI18n.getState().lang, 'rv_capture_dir_fallback', { dir });
}

/**
 * `true` quando entre duas versões do projeto só o bloco `render` mudou (hora do dia, nuvens,
 * deslizadores do painel). O projeto é imutável (Immer): o que não mudou mantém a identidade, então a
 * comparação é por referência e custa O(chaves). Nesse caso a cena (geometria/materiais/luzes) NÃO
 * precisa ser remontada — os settings seguem por `atualizarSettings`. Remontar a cada mudança de
 * settings travava a interface 30–80 ms e reenviava a geometria ao sidecar (teste no app, 2026-11-26).
 */
export function soMudouORender(antes: object | null, agora: object): boolean {
  return projetoIgualSemRender(antes, agora);
}

import { paramsDeVento } from "@hestia/render";
import type { Material, Project } from "@hestia/model";
import { materiaisMudaramSomente } from "../materiais/paraSceneMaterial.ts";

/**
 * `true` quando entre duas versões do projeto só `vento` mudou (fora `render`): a cena não precisa ser remontada, só os
 * parâmetros do vento vão ao motor por `overrides.set`. Exige referência compartilhada para não confundir projeto
 * recriado com edição de vento.
 */
export function soMudouVento(antes: object | null, agora: object): boolean {
  if (!antes || antes === agora) return false;
  const a = antes as Record<string, unknown>;
  const b = agora as Record<string, unknown>;
  if (a.vento === b.vento) return false;
  let referenciaCompartilhada = false;
  for (const chave of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (chave === 'render' || chave === 'vento') continue;
    if (a[chave] !== b[chave]) return false;
    if (typeof a[chave] === 'object' && a[chave] !== null) referenciaCompartilhada = true;
  }
  if (!referenciaCompartilhada) return false;
  return JSON.stringify(paramsDeVento(antes as Project)) !== JSON.stringify(paramsDeVento(agora as Project));
}

/**
 * Assina o projeto para a view Render: mudança só no bloco `render` (inclui desfazer/refazer do
 * painel e o gesto de céu a ~30 Hz) envia só os settings; mudança apenas nos valores de materiais
 * já existentes vai pelo caminho rápido uniforme (`aoMudarMateriais`); mudança só do vento da
 * vegetação envia só os parâmetros do vento (`aoMudarVento`); qualquer outra remonta a cena.
 */
export function assinarProjetoDoRender(
  store: { subscribe(ouvinte: () => void): () => void },
  projeto: () => object,
  remontarCena: () => void,
  enviarSettings: () => void,
  aoMudarMateriais?: (materiais: Material[]) => void,
  aoMudarVento?: (params: Record<string, unknown>) => void,
): () => void {
  let ultimo: object | null = projeto();
  return store.subscribe(() => {
    const agora = projeto();
    const prev = ultimo;
    ultimo = agora;
    if (soMudouORender(prev, agora)) {
      enviarSettings();
      return;
    }
    const ventoAgora = paramsDeVento(agora as Project);
    const ventoAntes = prev ? paramsDeVento(prev as Project) : null;
    const virouVento = !!ventoAntes && JSON.stringify(ventoAntes) !== JSON.stringify(ventoAgora);
    if (aoMudarVento && soMudouVento(prev, agora)) {
      aoMudarVento(ventoAgora);
      return;
    }
    // Geometria e vento mudaram juntos: o snapshot leva a cena nova, mas o override do motor continua sendo o dono do
    // vento; ele também precisa receber os parâmetros novos.
    if (aoMudarVento && virouVento) aoMudarVento(ventoAgora);
    if (aoMudarMateriais) {
      const mats = materiaisMudaramSomente(prev as Project | null, agora as Project);
      if (mats) {
        aoMudarMateriais(mats);
        return;
      }
    }
    remontarCena();
  });
}
