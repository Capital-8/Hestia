import type { PlanPaint } from '../../plan/style.ts';
import { comPena } from '../../plan/penas.ts';
import { mix } from '../../plan/color.ts';
import type { Espessura, StrokeOp } from '../../plan/types.ts';

const CINZA = '#808080';
export type LinhaDaVegetacao = 'vegetacao.view' | 'vegetacao.elev' | 'vegetacao.inner';
type Pontos = StrokeOp['pts'];

/** Cor do traço: a pedida na vista, senão a da linha na tabela de penas, senão cinza (mais leve que a construção). */
export function corDoTraco(pt: PlanPaint, key: LinhaDaVegetacao, papel: string): string {
  return pt.corDaVista ?? pt.penTraco?.[key]?.color ?? pt.color ?? mix(CINZA, papel, 0.1);
}

/** Espessura de cada linha: o contorno é a linha "em vista"; o resto, a "de dentro". */
export const espessuraDaLinha = (pt: PlanPaint, key: LinhaDaVegetacao): Espessura =>
  (key === 'vegetacao.inner' ? pt.inner : undefined) ?? pt.proj ?? { widthPx: pt.projPx };

/** Traços de uma planta com a pena da linha `key`: espessura, cor e tipo de traço da tabela. */
export function riscos(linhas: ReadonlyArray<Pontos>, closed: boolean, key: LinhaDaVegetacao, pt: PlanPaint, papel: string, alpha: number): StrokeOp[] {
  const estilo = { ...espessuraDaLinha(pt, key), color: corDoTraco(pt, key, papel), alpha };
  const dash = pt.penTraco?.[key]?.dash;
  return linhas.flatMap((pts): StrokeOp[] => {
    const s: StrokeOp = { pts, closed, ...estilo };
    if (!dash || dash === 'solid') return [s];
    return comPena({ ...s, dash: [1, 1] }, key, pt).map((t) => ({ ...t, ...estilo }));
  });
}

/** Chave do que muda o desenho já montado: outra pena, outro estilo, outras operações. */
export const chaveDasPenas = (pt: PlanPaint, papel: string): string =>
  JSON.stringify([papel, pt.visual, pt.alpha, pt.corDaVista, pt.color, pt.proj, pt.projPx, pt.inner, pt.penTraco?.['vegetacao.view'], pt.penTraco?.['vegetacao.elev'], pt.penTraco?.['vegetacao.inner']]);
