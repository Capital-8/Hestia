/** Planta e cortes de uma escada lado a lado na folha: apoiados na mesma linha, para os títulos ficarem alinhados. */
import type { Project, SheetViewport } from '@hestia/model';

const chaveDaEscada = (project: Project, vp: SheetViewport): string | null => {
  const v = vp.view;
  if (v.kind !== 'armaduraDetail' || v.elementId === undefined || !/^(planta|corte-)/.test(v.desenho ?? '')) return null;
  return ['stair', 'ramp'].includes(project.elements[v.elementId]?.kind ?? '') ? v.elementId : null;
};

const colide = (a: SheetViewport, b: SheetViewport): boolean =>
  a.at.x < b.at.x + b.size.w - 1e-6 && b.at.x < a.at.x + a.size.w - 1e-6 && a.at.y < b.at.y + b.size.h - 1e-6 && b.at.y < a.at.y + a.size.h - 1e-6;

/** Desce as vistas de cada escada até a mais baixa delas, quando não passam a cair sobre outra vista. */
export function basesDaEscadaAlinhadas(project: Project, viewports: readonly SheetViewport[]): SheetViewport[] {
  const base = new Map<string, number>();
  for (const vp of viewports) {
    const chave = chaveDaEscada(project, vp);
    if (chave !== null) base.set(chave, Math.min(vp.at.y, base.get(chave) ?? Infinity));
  }
  const out = [...viewports];
  out.forEach((vp, i) => {
    const chave = chaveDaEscada(project, vp);
    if (chave === null) return;
    const descida = { ...vp, at: { x: vp.at.x, y: base.get(chave)! } };
    if (!out.some((o, j) => j !== i && colide(descida, o))) out[i] = descida;
  });
  return out;
}
