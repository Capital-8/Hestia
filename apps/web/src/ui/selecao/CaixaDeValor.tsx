import { useLayoutEffect, useRef, type ReactElement, type RefObject } from 'react';
import { SelectTool } from '@hestia/tools';
import type { ModelScene } from '@hestia/render';
import { editor } from '../../editor/controller.ts';
import { useT } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { lugarDaBarra } from './BarraSelecao.tsx';
import { contornosDe } from './dadosSelecao.ts';
import { criarProjetor } from './projecao.ts';
import { caixaNaTela } from './SelecaoOverlay.tsx';

/**
 * Faixa do valor digitado. Com a parede ou a viga só selecionada ela só aparece quando a pessoa começa a digitar, e num
 * lugar que não cubra o elemento nem a barrinha (a mesma regra da barra); nos demais casos fica no canto da vista.
 */
export function CaixaDeValor({ prompt, typed, host, model }: { prompt: string; typed: string; host: RefObject<HTMLDivElement | null>; model: ModelScene }): ReactElement | null {
  const { t } = useT();
  const ref = useRef<HTMLDivElement>(null);
  const doElemento = editor.activeTool instanceof SelectTool && editor.activeTool.promptSoAoDigitar();
  useLayoutEffect(() => {
    const el = ref.current;
    const vista = host.current;
    if (!el || !vista) return;
    el.style.left = el.style.top = el.style.bottom = '';
    const ui = useUi.getState();
    const projetor = doElemento ? criarProjetor(ui.view, vista, model) : null;
    const peca = projetor && caixaNaTela(projetor, contornosDe(editor.project, ui.selection));
    if (!peca) return;
    const base = vista.getBoundingClientRect();
    const barra = vista.parentElement?.querySelector('.sel-barra')?.getBoundingClientRect();
    const evitar = barra ? [{ x0: barra.left - base.left, y0: barra.top - base.top, x1: barra.right - base.left, y1: barra.bottom - base.top }] : [];
    const { x, y } = lugarDaBarra(peca, { w: el.offsetWidth, h: el.offsetHeight }, { w: vista.clientWidth, h: vista.clientHeight }, evitar);
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.style.bottom = 'auto';
  });
  if (doElemento && !typed) return null;
  return (
    <div ref={ref} className="typebox" role="status">
      <span className="cap">{prompt}</span>
      <span className="buf" aria-live="polite">{typed}</span>
      <span className="cap">{t('cvv_enter_confirms')}</span>
    </div>
  );
}
