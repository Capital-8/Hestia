/**
 * Execução da preparação a partir do store (F1.12). Separa `boot.ts` (protocolo) do estado da sessão:
 * o store decide `preparing`/`preview`/`error`, este módulo só conduz uma tentativa.
 */

import type { RenderCamera, RenderSettings, SceneSnapshot } from '@hestia/plugin-api';
import type { BackendRender, RelogioSessao, ResultadoPreparo } from './boot.ts';
import { prepararSessao } from './boot.ts';
import type { RenderPrepareStep } from './types.ts';

export interface OpcoesPrepararStore {
  backend: BackendRender;
  cena: SceneSnapshot;
  settings: RenderSettings;
  camera: RenderCamera;
  settingsRev: number;
  cameraRev: number;
  /** `welcome.render.outputRoots` (F1.8/F1.16); vazio no web. */
  outputRoots: string[];
  sessionId?: string;
  primeiroFrame: Promise<void>;
  timeoutMs: number;
  relogio: RelogioSessao;
  perfil: 'desktop' | 'web';
  /** `false` quando a view fechou/cancelou durante a preparação. */
  aindaValido(): boolean;
  aoEtapa(etapa: RenderPrepareStep): void;
  aoConcluir(resultado: ResultadoPreparo): void;
  aoFalhar(erro: unknown): void;
}

/** Uma tentativa de preparação; nunca lança (falha vai por `aoFalhar`). */
export async function prepararDaSessao(opcoes: OpcoesPrepararStore): Promise<void> {
  try {
    const resultado = await prepararSessao({
      backend: opcoes.backend,
      cena: opcoes.cena,
      settings: opcoes.settings,
      camera: opcoes.camera,
      settingsRev: opcoes.settingsRev,
      cameraRev: opcoes.cameraRev,
      outputRoots: opcoes.outputRoots,
      ...(opcoes.sessionId ? { sessionId: opcoes.sessionId } : {}),
      primeiroFrame: opcoes.primeiroFrame,
      timeoutMs: opcoes.timeoutMs,
      relogio: opcoes.relogio,
      perfil: opcoes.perfil,
      aoEtapa: (etapa) => {
        if (opcoes.aindaValido()) opcoes.aoEtapa(etapa);
      },
    });
    if (opcoes.aindaValido()) opcoes.aoConcluir(resultado);
  } catch (erro) {
    if (opcoes.aindaValido()) opcoes.aoFalhar(erro);
  }
}

/** Extrai etapa de preparo em tempo real de mensagens `render.prepare.stage` enquanto preparing. */
export function etapaDoPreparoDeMensagem(
  mensagem: Record<string, unknown>,
  estadoAtual: string,
): RenderPrepareStep | null {
  if (mensagem.t !== 'render.prepare.stage' || estadoAtual !== 'preparing') return null;
  const stage = mensagem.stage;
  return stage === 'materiais-shaders' || stage === 'iluminacao' ? stage : null;
}
