import type { ReactElement } from 'react';
import { medidasVizinhos, parseQuantityText, type MoveTool } from '@hestia/tools';
import { formatQuantity, unitsOf, type Id } from '@hestia/model';
import { editor } from '../../editor/controller.ts';
import { useT } from '../../editor/i18n.ts';
import { caminho } from './fantasma.tsx';
import type { Caixa } from './BarraSelecao.tsx';
import type { Projetor, Pt } from './projecao.ts';
import { Valor } from './Valor.tsx';

/** Move a peça para que a distância até o vizinho passe a ser a digitada (mesmas regras do Mover). */
function fixar(dir: { x: number; y: number }, atual: number, texto: string): void {
  const v = parseQuantityText(texto, unitsOf(editor.project), 'length');
  if (v === null || v < 0 || Math.abs(v - atual) < 1e-4) return;
  editor.setTool('move');
  (editor.activeTool as MoveTool).moverPor({ x: dir.x * (atual - v), y: dir.y * (atual - v) });
}

/**
 * Lugar da etiqueta: o meio do trecho (ponta `a` na peça), afastada até não tapar a peça nem as alças junto dela.
 * Sem lugar, a etiqueta não aparece (fica só a linha).
 */
export function lugarDaEtiqueta(a: Pt, b: Pt, peca: Caixa, meia: { w: number; h: number }): Pt | null {
  const n = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  for (let d = n / 2; d <= n + 48; d += 4) {
    const em = { x: a.x + ((b.x - a.x) * d) / n, y: a.y + ((b.y - a.y) * d) / n };
    if (em.x + meia.w <= peca.x0 || em.x - meia.w >= peca.x1 || em.y + meia.h <= peca.y0 || em.y - meia.h >= peca.y1) return em;
  }
  return null;
}

/** Medidas da peça selecionada até paredes e peças vizinhas. */
export function Medidas({ projetor, id, peca }: { projetor: Projetor; id: Id; peca: Caixa }): ReactElement {
  const { t, lang } = useT();
  const unidades = unitsOf(editor.project);
  const lista = medidasVizinhos(editor.project, id).flatMap((m) => {
    const a = projetor.tela(m.a, m.z);
    const b = projetor.tela(m.b, m.z);
    // Trecho curto demais na tela não ganha etiqueta (ela cobriria a peça).
    return a && b && Math.hypot(b.x - a.x, b.y - a.y) > 36 ? [{ m, a, b }] : [];
  });
  return (
    <>
      <svg className="sel-svg">
        {lista.map(({ a, b }, i) => (
          <g key={i}>
            <path className="sel-guia" d={caminho([a, b], false)} />
            <circle className="sel-ponta" cx={a.x} cy={a.y} r={2.5} />
            <circle className="sel-ponta" cx={b.x} cy={b.y} r={2.5} />
          </g>
        ))}
      </svg>
      {lista.map(({ m, a, b }, i) => {
        const texto = formatQuantity(unidades, 'length', m.valor, { lang });
        const em = lugarDaEtiqueta(a, b, peca, { w: texto.length * 3.8 + 10, h: 11 });
        return em ? (
          <Valor
            key={i}
            em={em}
            texto={texto}
            inicial={texto.replace(/[^\d.,-]/g, '')}
            titulo={t('ui_sel_distancia')}
            aplicar={(txt) => fixar(m.dir, m.valor, txt)}
          />
        ) : null;
      })}
    </>
  );
}
