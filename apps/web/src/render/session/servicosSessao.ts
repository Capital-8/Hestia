/**
 * Apoio ao núcleo da sessão de render (`storeBase.ts`, limite de linhas de `docs/01 §9`): monta os
 * serviços do construtor (transporte, canal, pausas, pins, still e câmera) e reúne as utilidades
 * puras de pasta de saída e do sinal do primeiro quadro. Nada aqui importa React nem guarda estado
 * da sessão: o núcleo continua dono dos campos e das transições.
 */

import type { RenderCamera, RenderSettings } from '@hestia/plugin-api';
import { MEDICAO_ATIVA } from '../medicao/flag.ts';
import { sonda } from '../medicao/sonda.ts';
import { tentarEnviarCameraNativa } from '../nativo/cameraNativa.ts';
import { supervisorDaView } from '../supervisor.ts';
import { backendDoSupervisor, type RelogioSessao } from './boot.ts';
import { CanalCena } from './canalCena.ts';
import { EnvioCamera } from './cameraSender.ts';
import { ControlePausas } from './controlePausas.ts';
import { normalizarCaminhoSaida, pastaDentroDaRaiz } from './helpers.ts';
import { ControladorStill } from './jobController.ts';
import type { EventoSessao } from './machine.ts';
import type { OpcoesSessaoRender } from './pastaCaptura.ts';
import { RecuperadorDePins } from './pinsVelhos.ts';
import { TransporteSessao } from './transporteSessao.ts';
import {
  ErroSessaoRender,
  type RenderCaptureDraft,
  type RenderFailure,
  type RenderSessionState,
  type StillResult,
} from './types.ts';

export type PerfilSessao = 'desktop' | 'web';

/** Callbacks que o núcleo da sessão cede aos serviços; todos leem/escrevem o estado da classe. */
export interface ContextoServicosSessao {
  opcoes: OpcoesSessaoRender;
  relogio: RelogioSessao;
  perfil: PerfilSessao;
  viewId: string;
  estado: () => RenderSessionState;
  /** `true` quando a prévia está de pé e a câmera pode ir ao fio. */
  cameraEnviavel: () => boolean;
  camera: () => RenderCamera;
  settings: () => RenderSettings | null;
  aoMensagem: (mensagem: Record<string, unknown>) => void;
  aoFechar: (motivo: string) => void;
  /** Enfileira uma transição da máquina; os serviços nunca a aguardam. */
  aoEvento: (evento: EventoSessao) => void;
  notificar: () => void;
  aoFalharJob: (falha: RenderFailure) => void;
  aoConcluirJob: (resultado: StillResult) => void;
  aoCancelarJob: () => void;
  novaCameraRev: () => number;
  novaSettingsRev: () => number;
}

export interface ServicosSessao {
  transporte: TransporteSessao;
  canal: CanalCena;
  pausas: ControlePausas;
  recuperadorPins: RecuperadorDePins;
  controle: ControladorStill;
  envioCamera: EnvioCamera;
}

/** Constrói os serviços da sessão na mesma ordem de antes; os callbacks só são chamados depois. */
export function criarServicosDaSessao(ctx: ContextoServicosSessao): ServicosSessao {
  const { opcoes } = ctx;
  const transporte = new TransporteSessao({
    backend: opcoes.backend ?? null,
    obterPadrao: () => backendDoSupervisor(supervisorDaView(ctx.viewId)),
    aoMensagem: (mensagem) => ctx.aoMensagem(mensagem),
    aoFechar: (motivo) => ctx.aoFechar(motivo),
  });
  const canal = new CanalCena({
    estado: ctx.estado,
    enviar: (mensagem) => transporte.enviar(mensagem),
    enviarBinario: (dados) => transporte.enviarBinario(dados),
    notificar: ctx.notificar,
  });
  const enviarPoseAtual = (): void => {
    const cameraRev = ctx.novaCameraRev();
    const camera = ctx.camera();
    const enviarWs = (): void => {
      transporte.enviar({ t: 'camera.update', camera, cameraRev, origin: 'hestia' });
      if (MEDICAO_ATIVA) sonda.atual?.enviada(cameraRev);
    };
    if (ctx.perfil === 'desktop') {
      if (tentarEnviarCameraNativa(camera, cameraRev, enviarWs)) {
        if (MEDICAO_ATIVA) sonda.atual?.enviada(cameraRev);
        return;
      }
    }
    enviarWs();
  };
  const envioCamera = new EnvioCamera(ctx.relogio, ctx.cameraEnviavel, enviarPoseAtual, undefined, ctx.camera);
  const pausas = new ControlePausas(ctx.relogio, {
    estado: ctx.estado,
    aplicar: (evento) => ctx.aoEvento(evento),
    forcarCamera: () => envioCamera.forcar(),
  });
  const recuperadorPins = new RecuperadorDePins({
    canal,
    enviar: (mensagem) => transporte.enviar(mensagem),
    camera: ctx.camera,
    settings: ctx.settings,
    novaCameraRev: ctx.novaCameraRev,
    novaSettingsRev: ctx.novaSettingsRev,
  });
  const controle = new ControladorStill({
    relogio: ctx.relogio,
    perfil: ctx.perfil,
    deadlineMs: opcoes.deadlineMs,
    criarJobId: opcoes.criarJobId,
    enviar: (mensagem) => transporte.enviar(mensagem),
    notificar: ctx.notificar,
    aoFalhar: ctx.aoFalharJob,
    aoConcluir: ctx.aoConcluirJob,
    aoCancelar: ctx.aoCancelarJob,
  });
  return { transporte, canal, pausas, recuperadorPins, controle, envioCamera };
}

export interface SinalPrimeiroFrame {
  promessa: Promise<void>;
  resolver: () => void;
}

/** Sinal do primeiro quadro (M2): nasce pendente e é resolvido pelo evento ou pelo encerramento. */
export function criarSinalPrimeiroFrame(): SinalPrimeiroFrame {
  let resolver = (): void => undefined;
  const promessa = new Promise<void>((resolve) => {
    resolver = resolve;
  });
  return { promessa, resolver };
}

/**
 * Canonicaliza a pasta de captura e devolve as raízes que vão no `welcome`. No desktop a pasta
 * precisa ser absoluta; no web não há raiz e o campo é omitido.
 */
export function raizesSaidaDaCaptura(perfil: PerfilSessao, rascunho: RenderCaptureDraft): string[] {
  if (perfil !== 'desktop' || !rascunho.dir) return [];
  const normalizado = normalizarCaminhoSaida(rascunho.dir);
  if (!normalizado) {
    throw new ErroSessaoRender('bad_output', `pasta de saída precisa ser absoluta e sem '..' acima da raiz: ${rascunho.dir}`, false);
  }
  rascunho.dir = normalizado;
  return [normalizado];
}

/** Troca de pasta depois de abrir só vale dentro das raízes negociadas no `welcome` (R1). */
export function pastaDentroDasRaizes(perfil: PerfilSessao, raizes: readonly string[], dir: string): boolean {
  if (perfil !== 'desktop') return true;
  return raizes.length > 0 && raizes.some((raiz) => pastaDentroDaRaiz(dir, raiz));
}
