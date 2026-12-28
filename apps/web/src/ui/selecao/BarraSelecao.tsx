import { useLayoutEffect, useRef, type ReactElement } from 'react';
import { editor } from '../../editor/controller.ts';
import { useT } from '../../editor/i18n.ts';
import { definirModoSelecao, type ModoSelecao } from '../../editor/modoGizmo.ts';
import { Icon } from '../Icon.tsx';
import { segurar } from './Valor.tsx';
import type { ResumoSelecao } from './dadosSelecao.ts';

/** Retângulo (px) da peça na tela. */
export interface Caixa {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const FOLGA = 14;
/** Quanto a barra pode se afastar da peça para desviar de um controle antes de tentar outro lado. */
const DESVIO = 150;

const cruza = (a: Caixa, b: Caixa): boolean => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;

/**
 * Onde a barra cabe sem cobrir a peça nem os controles (medidas, alças, anel) e sem sair da vista: em cima, embaixo, à
 * direita ou à esquerda.
 */
export function lugarDaBarra(
  peca: Caixa,
  barra: { w: number; h: number },
  tela: { w: number; h: number },
  evitar: readonly Caixa[] = [],
  preferir: readonly Caixa[] = [],
): { x: number; y: number } {
  const dentro = (v: number, max: number): number => Math.max(8, Math.min(v, max - 8));
  const cx = dentro((peca.x0 + peca.x1) / 2 - barra.w / 2, tela.w - barra.w);
  const cy = dentro((peca.y0 + peca.y1) / 2 - barra.h / 2, tela.h - barra.h);
  const lados = [
    { x: cx, y: Math.min(peca.y0 - FOLGA - barra.h, tela.h - barra.h - 8), dx: 0, dy: -1 },
    { x: cx, y: Math.max(8, peca.y1 + FOLGA), dx: 0, dy: 1 },
    { x: Math.max(8, peca.x1 + FOLGA), y: cy, dx: 1, dy: 0 },
    { x: Math.min(peca.x0 - FOLGA - barra.w, tela.w - barra.w - 8), y: cy, dx: -1, dy: 0 },
  ];
  // Primeiro um lado sem nada embaixo; se não houver, basta não cobrir a peça nem os controles.
  for (const obstaculos of preferir.length ? [[...evitar, ...preferir], evitar] : [evitar])
  for (const l of lados) {
    let { x, y } = l;
    for (let passo = 0; passo <= DESVIO; passo += 6) {
      if (x < 8 || y < 8 || x + barra.w > tela.w - 8 || y + barra.h > tela.h - 8) break;
      const caixa = { x0: x, y0: y, x1: x + barra.w, y1: y + barra.h };
      if (!obstaculos.some((o) => cruza(caixa, o))) return { x, y };
      x += l.dx * 6;
      y += l.dy * 6;
    }
  }
  // Peça maior que a vista: a barra fica no alto.
  return { x: cx, y: 8 };
}

/** Retângulos, na camada, dos controles que a barra não pode cobrir. */
function controlesNaCamada(camada: Element): Caixa[] {
  const base = camada.getBoundingClientRect();
  return Array.from(camada.querySelectorAll('.sel-valor, .sel-alca, .sel-seta, .sel-anel'), (el) => {
    const r = el.getBoundingClientRect();
    return { x0: r.left - base.left - 4, y0: r.top - base.top - 4, x1: r.right - base.left + 4, y1: r.bottom - base.top + 4 };
  });
}

export function BarraSelecao({ peca, tela, resumo, modo, conteudo }: {
  peca: Caixa;
  tela: { w: number; h: number };
  resumo: ResumoSelecao;
  modo: ModoSelecao;
  /** Desenho à volta, que a barra evita cobrir quando há lado livre. */
  conteudo: readonly Caixa[];
}): ReactElement {
  const { t } = useT();
  const ref = useRef<HTMLDivElement>(null);
  // Posicionada depois do desenho, quando as etiquetas e alças já têm tamanho na tela.
  useLayoutEffect(() => {
    const el = ref.current;
    const camada = el?.parentElement;
    if (!el || !camada) return;
    const { x, y } = lugarDaBarra(peca, { w: el.offsetWidth, h: el.offsetHeight }, tela, controlesNaCamada(camada), conteudo);
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
  });
  const unico = resumo.tamanho?.id ?? null;
  const modoEm = (m: ModoSelecao): void => definirModoSelecao(modo === m ? 'mover' : m, unico ?? (editor.project.elements[resumo.ids[0]!]?.kind === 'component' && resumo.ids.length === 1 ? resumo.ids[0]! : null));
  const botao = (chave: string, icone: string, rotulo: string, acao: () => void, extra: { ativo?: boolean; apagado?: string } = {}): ReactElement => (
    <button
      type="button"
      data-acao={chave}
      className={extra.ativo ? 'sel-btn sel-btn--ativo' : 'sel-btn'}
      aria-pressed={extra.ativo ?? undefined}
      aria-disabled={extra.apagado ? true : undefined}
      title={extra.apagado ?? rotulo}
      onClick={() => {
        if (!extra.apagado) acao();
      }}
    >
      <Icon name={icone} size={18} />
      <span>{rotulo}</span>
    </button>
  );
  return (
    <div ref={ref} className="sel-barra" role="toolbar" {...segurar}>
      {botao('mover', 'move', t('ui_sel_mover'), () => editor.setTool('move'))}
      {botao('girar', 'rotate', t('ui_sel_girar'), () => modoEm('girar'), { ativo: modo === 'girar', ...(resumo.girar ? {} : { apagado: t('ui_sel_sem_giro') }) })}
      {botao('tamanho', 'measure', t('ui_sel_tamanho'), () => modoEm('redimensionar'), { ativo: modo === 'redimensionar', ...(resumo.tamanho ? {} : { apagado: t('ui_sel_sem_tamanho') }) })}
      {botao('copiar', 'copy', t('ui_sel_copiar'), () => editor.setTool('copy'))}
      {botao('excluir', 'trash', t('ui_sel_excluir'), () => editor.deleteSelection())}
    </div>
  );
}
