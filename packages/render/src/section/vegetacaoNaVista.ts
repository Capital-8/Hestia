import type { SectionResult } from '@hestia/engine';
import type { Id, Project } from '@hestia/model';
import type { PlanPaint } from '../plan/style.ts';
import { mix } from '../plan/color.ts';
import type { Espessura, FillOp, StrokeOp } from '../plan/types.ts';
import { coresDoDesenho } from '../vegetacao/desenho2d/estilo.ts';
import { oclusor } from '../vegetacao/desenho2d/recorte.ts';
import { esconderAtrasDasPlantas } from '../vegetacao/desenho2d/ocultar.ts';
import { silhuetasPlantaNoCorte, type PredioNaVista } from './vegetacao.ts';

export interface VegetacaoNaVista {
  project: Project;
  section: SectionResult;
  hidden: ReadonlySet<Id> | undefined;
  paint: PlanPaint;
  /** Peso de projeção da categoria. */
  traco: Espessura;
  papel: string;
  /** Visual em arame: só traços, sem esconder nada. */
  semFundo: boolean;
  escala: number;
  predios: readonly PredioNaVista[];
  /** Anotações que a vegetação não apaga. */
  manter: ReadonlySet<object>;
  fills: FillOp[];
  strokes: StrokeOp[];
}

/** Guarda como construção o que foi pintado a partir de `de`, à distância `depth` do plano. */
export function marcarPredios(predios: PredioNaVista[], fills: readonly FillOp[], de: number, depth: number): void {
  for (const f of fills.slice(de)) for (const poly of f.polygons) predios.push({ depth, oclusor: oclusor(poly) });
}

/** Vegetação no corte e na elevação, por cima do modelo já desenhado, do mais longe ao mais perto. */
export function desenharVegetacaoNaVista(o: VegetacaoNaVista): void {
  const { paint: pt, fills, strokes } = o;
  const clarear = (cor: string): string => ((pt.clareamento ?? 0) > 0 ? mix(cor, o.papel, pt.clareamento) : cor);
  const alpha = Math.max(0.3, Math.min(1, Math.max(0, pt.opacidade ?? 1)));
  const plantas = silhuetasPlantaNoCorte(o.project, o.section, o.hidden, { predios: o.predios, escala: o.escala });
  const opaco = !o.semFundo && pt.alpha === 1;
  if (opaco) esconderAtrasDasPlantas(strokes, fills, plantas.flatMap((v) => (v.cena ? [v.cena] : [])), o.manter);
  for (const v of plantas) {
    const cores = v.fundo ? coresDoDesenho(pt.color, o.papel) : null;
    const color = clarear(cores ? cores.traco : pt.color ?? v.cor);
    if (cores && !o.semFundo) for (const polygons of v.fundo!) fills.push({ polygons, color: clarear(cores.fundo), alpha: pt.alpha * pt.opacidade });
    for (const pts of v.aneis) strokes.push({ pts, closed: true, ...o.traco, color, alpha });
    for (const pts of v.tracos) strokes.push({ pts, closed: false, ...o.traco, color, alpha });
  }
}
