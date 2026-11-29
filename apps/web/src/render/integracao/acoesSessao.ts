/**
 * Ações da faixa/HUD ligadas à sessão Render (W72: separadas de `sessaoView.ts` pelo limite de
 * linhas). Nenhuma delas grava no projeto; a captura usa o rascunho do projeto no momento do clique.
 */

import { RENDER_DESKTOP_LIMITS, RENDER_WEB_LIMITS } from '@hestia/model';
import type { RenderCamera } from '@hestia/plugin-api';
import { editor } from '../../editor/controller.ts';
import type { RenderPerfil, RenderViewActions } from '../../editor/renderView.ts';
import { announcedFormats } from '../../ui/render/panel/limits.ts';
import { cameraInicial, enquadrarCaixa } from '../camera/orbit.ts';
import type { RenderSessionStore } from '../session/store.ts';
import { refazerCaptura } from './capturaSessao.ts';
import { formatosDaCaptura, rascunhoDeCaptura } from './cenaHost.ts';

/** O que as ações precisam da integração (nada além do que já existia em `sessaoView.ts`). */
export interface HostDasAcoes {
  readonly perfil: RenderPerfil;
  store(): RenderSessionStore | null;
  definirCamera(camera: RenderCamera): void;
  fechar(): void;
  atualizarSettings(): void;
  marcarCapturaPendente(): void;
  /** W71: captura com a pasta de saída preparada; ausente = pedido direto à sessão. */
  capturar?(): void;
  /** G-video: geração offline do vídeo pelas cenas salvas. */
  gerarVideo?(): void;
}

/** Monta o contrato `RenderViewActions` do palco a partir da sessão aberta. */
export function criarAcoesDaSessao(host: HostDasAcoes): RenderViewActions {
  const capturarDireto = (): void => {
    const store = host.store();
    // M4: o CTA da galeria chama isto antes de o palco existir; guarda para o primeiro `preview`.
    if (!store || store.estado() === 'preparing' || store.estado() === 'idle') {
      host.marcarCapturaPendente();
      return;
    }
    // F1.20/D3: o painel grava `output` no projeto; a captura usa o valor de agora, não o da abertura.
    const rascunho = rascunhoDeCaptura(editor.project);
    const limites = host.perfil === 'desktop' ? RENDER_DESKTOP_LIMITS : RENDER_WEB_LIMITS;
    store.iniciarStill({
      ...rascunho,
      formats: formatosDaCaptura(rascunho.formats ?? [], announcedFormats({ limits: limites })),
    });
  };

  const capturar = (): void => (host.capturar ? host.capturar() : capturarDireto());

  return {
    enquadrar: () => {
      const store = host.store();
      if (!store) return;
      const caixa = store.caixaDaCenaAtual();
      if (!caixa) return;
      host.definirCamera(enquadrarCaixa(store.cameraAtual(), caixa));
    },
    reporCamera: () => host.definirCamera(host.store()?.cameraInicialDaSessao() ?? cameraInicial(null)),
    capturar,
    gerarVideo: () => host.gerarVideo?.(),
    cancelarCaptura: () => host.store()?.cancelarStill(),
    pararSalvarCaptura: () => host.store()?.pararESalvarStill(),
    pausarVideo: () => host.store()?.pausarJob(),
    retomarVideo: () => host.store()?.retomarJob(),
    pausar: () => host.store()?.pausar(),
    retomar: () => host.store()?.retomar(),
    abrirGaleria: () => host.store()?.abrirGaleria(),
    fecharGaleria: () => host.store()?.fecharGaleria(),
    precisaConfirmacaoFechamento: () => host.store()?.precisaConfirmacaoFechamento() ?? false,
    fecharSessao: () => host.fechar(),
    refazerCaptura: (meta) => refazerCaptura(meta, {
      definirCamera: (camera) => host.definirCamera(camera),
      atualizarSettings: () => host.atualizarSettings(),
      capturar: () => {
        host.marcarCapturaPendente();
        capturar();
      },
    }),
  };
}
