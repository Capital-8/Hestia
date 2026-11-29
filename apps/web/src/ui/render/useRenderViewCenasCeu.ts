import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { RenderCamera } from '@hestia/plugin-api';
import { renderBlockStatus, renderOf } from '@hestia/model';
import { editor } from '../../editor/controller.ts';
import { t as translate, useI18n } from '../../editor/i18n.ts';
import { capturarMiniaturaDaPrevia } from '../../editor/miniaturaCena.ts';
import type { RenderViewActions } from '../../editor/renderView.ts';
import {
  aplicarPatchCeu,
  atalhoDoTipo,
  formatarValorCeu,
  GestoCeu,
  type AcoesCeuPalco,
  type TipoCeu,
} from '../../render/camera/atalhosCeu.ts';
import { cameraDaVista, salvarVista } from '../../render/camera/vistas.ts';
import type { IntegracaoRenderView } from '../../render/integracao/sessaoView.ts';
import { interpolarTransicaoCamera } from '../../render/video/interpolacao.ts';
import type { RenderStageAcoes, RenderStageSessao } from './RenderStage.tsx';

export function useRenderViewCenasCeu(opts: {
  integracao: IntegracaoRenderView;
  sessao: RenderStageSessao;
  acoes: RenderViewActions;
  transicaoSuave: boolean;
}): {
  salvarVistaSlot: (slot: number) => void;
  lerVistaSlot: (slot: number) => RenderCamera | null;
  irParaCenaSuave: (destino: RenderCamera) => void;
  acoesPalco: RenderStageAcoes;
  ceu: AcoesCeuPalco;
} {
  const { integracao, sessao, acoes, transicaoSuave } = opts;
  const animTransicao = useRef<number | null>(null);
  const refs = useRef({ sessao, acoes, transicaoSuave });
  refs.current = { sessao, acoes, transicaoSuave };

  useEffect(() => () => {
    if (animTransicao.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(animTransicao.current);
      animTransicao.current = null;
    }
  }, []);

  const salvarVistaSlot = useCallback((slot: number): void => {
    if (renderBlockStatus(editor.project) === 'newer') return;
    const camera = refs.current.sessao.cameraAtual();
    const render = renderOf(editor.project);
    const thumb = capturarMiniaturaDaPrevia();
    const views = salvarVista(render.views, slot, camera, {
      atmosphere: render.atmosphere,
      savedAt: new Date().toISOString(),
      ...(thumb ? { thumb } : {}),
    });
    editor.store.exec({ type: 'setRender', patch: { views } }, 'rv_view_save');
    integracao.atualizarSettings();
  }, [integracao]);

  const irParaCenaSuave = useCallback((destino: RenderCamera): void => {
    const alvo = refs.current.sessao;
    if (animTransicao.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(animTransicao.current);
      animTransicao.current = null;
    }
    if (!refs.current.transicaoSuave || typeof requestAnimationFrame !== 'function' || typeof performance === 'undefined') {
      alvo.definirCamera(destino);
      return;
    }
    const origem = alvo.cameraAtual();
    const inicio = performance.now();
    const duracaoMs = 450;
    const passo = (agora: number): void => {
      const u = Math.min(1, (agora - inicio) / duracaoMs);
      alvo.definirCamera(interpolarTransicaoCamera(origem, destino, u));
      if (u < 1) {
        animTransicao.current = requestAnimationFrame(passo);
      } else {
        animTransicao.current = null;
      }
    };
    animTransicao.current = requestAnimationFrame(passo);
  }, []);

  const lerVistaSlot = useCallback((slot: number): RenderCamera | null => {
    const views = renderOf(editor.project).views;
    const ceu = views?.find((vista) => vista.slot === slot)?.atmosphere;
    if (ceu && renderBlockStatus(editor.project) !== 'newer') {
      editor.store.exec({ type: 'setRender', patch: { atmosphere: ceu } }, 'rv_view_restore');
      integracao.atualizarSettings();
    }
    return cameraDaVista(views, slot);
  }, [integracao]);

  const acoesPalco: RenderStageAcoes = useMemo(
    () => ({
      salvarVista: salvarVistaSlot,
      lerVista: lerVistaSlot,
      aoCancelarCaptura: () => refs.current.acoes.cancelarCaptura?.(),
      aoPararSalvar: () => refs.current.acoes.pararSalvarCaptura?.(),
      aoPausarVideo: () => refs.current.acoes.pausarVideo?.(),
      aoRetomarVideo: () => refs.current.acoes.retomarVideo?.(),
    }),
    [salvarVistaSlot, lerVistaSlot],
  );

  const gestoRef = useRef<GestoCeu | null>(null);
  if (gestoRef.current === null) {
    gestoRef.current = new GestoCeu({
      estado: () => renderOf(editor.project).atmosphere,
      aplicar: (patch, rotulo, s) => {
        if (renderBlockStatus(editor.project) === 'newer') return;
        aplicarPatchCeu(editor.store, patch, rotulo, s);
        integracao.atualizarSettings();
      },
    });
  }

  const ceu: AcoesCeuPalco = useMemo(() => {
    const rotuloCeu = (tipo: TipoCeu, valor: number | string | null): string => {
      const chave = atalhoDoTipo(tipo)?.rotulo;
      if (!chave || valor === null) return '';
      const lang = useI18n.getState().lang;
      return translate(lang, chave, { valor: formatarValorCeu(tipo, valor, lang) });
    };
    return {
      iniciar: (tipo) => {
        gestoRef.current!.iniciar(tipo);
        return rotuloCeu(tipo, gestoRef.current!.valor());
      },
      ajustar: (tipo, px) => {
        gestoRef.current!.ajustar(px);
        return rotuloCeu(tipo, gestoRef.current!.valor());
      },
      encerrar: (_tipo, px) => {
        gestoRef.current!.encerrar(px);
      },
    };
  }, []);

  return { salvarVistaSlot, lerVistaSlot, irParaCenaSuave, acoesPalco, ceu };
}
