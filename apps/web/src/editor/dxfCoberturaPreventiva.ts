import type { Id, Project } from '@hestia/model';
import { temCoberturaPreventivaNaVista } from '@hestia/model';
import { previasDeCoberturaDaVista } from '@hestia/render';
import { DXF_LAYER_DETALHE, DXF_LINE_WEIGHT_DEFAULT, dxfLayerName, dxfLayerStyleOf, dxfPatternLines, type DxfDocEntity, type DxfDocLayer, type DxfPoint } from '@hestia/io';
import type { Lang } from './i18n.ts';

/*
 * Cobertura do preventivo no DXF da planta (0.3.0): a mesma geometria da tela e da prancha (`previasDeCoberturaDaVista`)
 * converte-se em HATCH hachurado para a área sem cobertura, POLYLINE fechada para os círculos dos detectores e LINE para os
 * eventuais traços. Fica na camada de detalhe (sem criar camada nova). Sem cobertura ligada na vista, nenhuma entidade.
 */

const ACI: Record<string, number> = { uncovered: 1, invalid: 1, covered: 3, reached: 5, detector: 4, suggested: 8 };

function circlePoints(cx: number, cy: number, r: number): DxfPoint[] {
  const n = 64;
  return Array.from({ length: n }, (_, k) => {
    const a = (2 * Math.PI * k) / n;
    return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
  });
}

export function coberturaPreventivaDxfEntidades(p: Project, levelId: Id, planId: Id | undefined, lang: Lang = 'pt'): DxfDocEntity[] {
  if (!temCoberturaPreventivaNaVista(p, levelId, planId)) return [];
  const { previas } = previasDeCoberturaDaVista(p, levelId, planId);
  const layer = DXF_LAYER_DETALHE;
  const out: DxfDocEntity[] = [];
  for (const it of previas) {
    if (it.kind === 'polygon') {
      if (it.tone === 'uncovered') {
        out.push({
          kind: 'hatch', layer, loops: [it.ring], pattern: 'HESTIA_DIAGONAL', angle: 0,
          lines: dxfPatternLines('diagonal', 0.1), rgb: '#dc2626',
        });
      }
      continue;
    }
    if (it.kind === 'circle') {
      out.push({ kind: 'polyline', layer, points: circlePoints(it.center.x, it.center.y, it.radius), closed: true, color: ACI[it.tone ?? 'detector'] ?? 7 });
      continue;
    }
    if (it.kind === 'line') {
      out.push({ kind: 'line', layer, a: it.a, b: it.b, color: ACI[it.tone ?? ''] ?? 7 });
    }
  }
  void lang;
  return out;
}

/** Entidades da cobertura e a camada de detalhe no documento (só entra quando há cobertura desenhada). */
export function coberturaPreventivaDxfNaPlanta(p: Project, levelId: Id, planId: Id | undefined, lang: Lang, layers: DxfDocLayer[]): DxfDocEntity[] {
  const entidades = coberturaPreventivaDxfEntidades(p, levelId, planId, lang);
  const detalhe = dxfLayerName(DXF_LAYER_DETALHE, lang);
  if (entidades.length > 0 && !layers.some((l) => l.name === detalhe)) {
    layers.push({ name: detalhe, ...(p.dxfLayers?.[DXF_LAYER_DETALHE] ?? dxfLayerStyleOf(DXF_LAYER_DETALHE, DXF_LINE_WEIGHT_DEFAULT)) });
  }
  return entidades;
}
