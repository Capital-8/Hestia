import { semFrestas, type CamadaNoCorte, type SectionOrigin, type SectionPart } from '@hestia/engine';
import { union, type MultiPolygon } from '@hestia/geom';
import { divisaCabeNoPapel, espessuraDoPoligono, PEN_LAYERED, type GraphicsCategory, type PenLayered } from '@hestia/model';
import { linhaDaCamada, pecasPorPoligono, pesoDaLinha, type PecaDeCamada } from '../plan/camadasPena.ts';
import { comPena } from '../plan/penas.ts';
import type { PlanPaint } from '../plan/style.ts';
import type { StrokeOp } from '../plan/types.ts';

/*
 * Linhas dos elementos compostos cortados, pela tabela de penas: cada divisa de dentro com a pena da função da camada e o
 * contorno de fora de cada elemento com a pena de cortado dele. Saem no fim, das finas para as grossas, para a mais grossa de
 * duas camadas vizinhas prevalecer. Sem tabela no projeto nada passa por aqui.
 */

const elementoEmCamadas = (c: GraphicsCategory): PenLayered | undefined => (PEN_LAYERED as readonly string[]).includes(c) ? (c as PenLayered) : undefined;

export interface RegiaoCortada { polygons: MultiPolygon; camadas?: CamadaNoCorte[]; parts?: SectionPart[] }

interface Opcoes {
  paint: Record<GraphicsCategory, PlanPaint>;
  scale: number;
  categoria: (o: SectionOrigin) => GraphicsCategory;
  visivel: (o: SectionOrigin) => boolean;
}

export function penasDoCorte({ paint, scale, categoria, visivel }: Opcoes): {
  /** Guarda as linhas da região e devolve os polígonos sem camada (contornados pelo desenho de sempre). */
  regiao: (r: RegiaoCortada, color: string, alpha: number) => MultiPolygon;
  fechar: () => StrokeOp[];
} {
  const divisas: StrokeOp[] = [];
  const contornos = new Map<PenLayered, { polys: MultiPolygon[]; color: string; alpha: number }>();
  const porEspessura = (a: StrokeOp, b: StrokeOp): number => pesoDaLinha(a) - pesoDaLinha(b);
  return {
    regiao(r, color, alpha) {
      const pen = paint.wall.pen;
      if (!pen) return r.polygons;
      for (const part of r.parts ?? []) {
        const el = elementoEmCamadas(categoria(part.origin));
        if (!el || !visivel(part.origin)) continue;
        const c = contornos.get(el) ?? { polys: [], color, alpha };
        c.polys.push(part.polygons);
        contornos.set(el, c);
      }
      const pecas = (r.camadas ?? []).flatMap((c): PecaDeCamada[] => {
        const el = elementoEmCamadas(categoria(c.origin));
        return el && visivel(c.origin) ? [{ el, funcao: c.funcao, poly: c.polygon }] : [];
      });
      if (pecas.length === 0) return r.polygons;
      const porPoligono = pecasPorPoligono(r.polygons, pecas);
      const soltos: MultiPolygon = [];
      r.polygons.forEach((poly, i) => {
        const achada = linhaDaCamada(pen, porPoligono[i]!);
        if (!achada) { soltos.push(poly); return; }
        const { key, linha } = achada;
        if (linha.papel && !divisaCabeNoPapel(espessuraDoPoligono(poly), scale, linha.papel.mm)) return;
        const pt = paint[key.slice(0, key.indexOf('.')) as PenLayered];
        for (const ring of poly) divisas.push(...comPena({ pts: [...ring], closed: true, widthPx: linha.widthPx, color, alpha }, key, pt));
      });
      return soltos;
    },
    fechar() {
      const fora: StrokeOp[] = [];
      for (const [el, c] of contornos) {
        const pt = paint[el];
        for (const poly of semFrestas(union(...c.polys))) for (const ring of poly) fora.push(...comPena({ pts: ring, closed: true, widthPx: pt.cut.widthPx, color: c.color, alpha: c.alpha }, `${el}.cut`, pt));
      }
      return [...divisas.sort(porEspessura), ...fora.sort(porEspessura)];
    },
  };
}
