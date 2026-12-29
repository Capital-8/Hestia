import type { SectionResult } from '@hestia/engine';
import type { Id, Project } from '@hestia/model';
import type { PlanPaint } from '../plan/style.ts';
import { mix } from '../plan/color.ts';
import type { FillOp, StrokeOp } from '../plan/types.ts';
import { riscos, type LinhaDaVegetacao } from '../vegetacao/desenho2d/estilo.ts';
import { oclusor } from '../vegetacao/desenho2d/recorte.ts';
import { esconderAtrasDasPlantas } from '../vegetacao/desenho2d/ocultar.ts';
import { silhuetasPlantaNoCorte, type PredioNaVista, type SilhuetaPlantaCorte } from './vegetacao.ts';

export interface VegetacaoNaVista {
  project: Project;
  section: SectionResult;
  hidden: ReadonlySet<Id> | undefined;
  paint: PlanPaint;
  papel: string;
  /** Cor do fundo da vista (a da tela em uso): é a das superfícies que escondem o que está atrás. */
  fundo: string;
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
    const riscar = (linhas: SilhuetaPlantaCorte['tracos'], closed: boolean, key: LinhaDaVegetacao): void => {
      for (const st of riscos(linhas, closed, key, pt, o.papel, alpha * Math.max(0.1, pt.alpha))) strokes.push({ ...st, color: clarear(st.color) });
    };
    if (v.cena) {
      // em arame nada esconde nada
      const linhas = o.semFundo ? v.cena.geom : { linhas: v.tracos, internas: v.internas ?? [] };
      if (opaco) for (const polygons of v.fundo!) fills.push({ polygons, color: o.fundo, alpha: 1, doPapel: true });
      riscar(linhas.linhas, false, 'vegetacao.elev');
      riscar(linhas.internas, false, 'vegetacao.inner');
    } else {
      riscar(v.aneis, true, 'vegetacao.elev');
      riscar(v.tracos, false, 'vegetacao.inner');
    }
  }
}
