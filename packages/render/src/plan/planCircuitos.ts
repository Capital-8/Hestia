import { pegadaDoComponente } from '@hestia/engine';
import { coresPorComponente, listarQuadros, type EtiquetasMep, type Project } from '@hestia/model';
import { FONTE_ETIQUETA_MM, PRIORIDADE_ETIQUETA, type EtiquetaMep } from './planEtiquetasMep.ts';
import type { FillOp, StrokeOp } from './types.ts';

/*
 * Destaque por circuito elétrico na planta (ficha C4): cada componente que pertence a um circuito ganha um véu e um contorno na
 * cor do circuito, por cima do desenho normal. Sem circuitos no projeto não gera nada (custo zero para os demais projetos).
 */

/** Véu e contorno na cor do circuito para os componentes visíveis do nível. */
export function destaquesDeCircuitos(p: Project, levelId: string, hidden: ReadonlySet<string> | undefined): { fills: FillOp[]; strokes: StrokeOp[] } {
  const fills: FillOp[] = [];
  const strokes: StrokeOp[] = [];
  if (!p.circuitosEletricos) return { fills, strokes };
  for (const [id, cor] of coresPorComponente(p)) {
    const e = p.elements[id];
    if (e?.kind !== 'component' || e.levelId !== levelId || hidden?.has(id)) continue;
    const pegada = pegadaDoComponente(p, e);
    if (pegada.length === 0) continue;
    fills.push({ polygons: pegada, color: cor, alpha: 0.35 });
    for (const poly of pegada) for (const ring of poly) strokes.push({ pts: ring, closed: true, widthPx: 2.5, color: cor, alpha: 1 });
  }
  return { fills, strokes };
}

/**
 * Etiquetas de circuito (C1, na cor do circuito, em cada ponto) e de quadro (nome e quantidade de circuitos), ficha F8.
 * Ponto oculto pela disciplina não etiqueta. Sem as categorias ligadas, não gera nada.
 */
export function etiquetasDeCircuitos(p: Project, levelId: string, hidden: ReadonlySet<string> | undefined, escala: number, cfg: Pick<EtiquetasMep, 'circuito' | 'quadro'>): EtiquetaMep[] {
  const out: EtiquetaMep[] = [];
  if (!p.circuitosEletricos) return out;
  const visivel = (id: string): boolean => {
    const e = p.elements[id];
    return e?.kind === 'component' && e.levelId === levelId && !hidden?.has(id);
  };
  if (cfg.circuito) {
    for (const c of Object.values(p.circuitosEletricos)) {
      for (const pt of c.pontos) {
        const e = p.elements[pt.componenteId];
        if (e?.kind !== 'component' || !visivel(e.id)) continue;
        // Desloca para cima e para a direita, para não cobrir o símbolo do ponto.
        const label = { at: { x: e.x, y: e.y }, text: c.nome, color: c.cor, bold: true, center: true, tone: 'info' as const, papel: { escala, fontMm: FONTE_ETIQUETA_MM, desvio: { mm: 2, ux: 0.7, uy: -0.7 } } };
        out.push({ label, prioridade: PRIORIDADE_ETIQUETA.circuito });
      }
    }
  }
  if (cfg.quadro) {
    for (const q of listarQuadros(p)) {
      if (!visivel(q.componente.id)) continue;
      const n = Object.values(p.circuitosEletricos).filter((c) => c.quadroId === q.id).length;
      const texto = `${q.nome} · ${n} ${n === 1 ? 'circuito' : 'circuitos'}`;
      const label = { at: { x: q.componente.x, y: q.componente.y }, text: texto, bold: true, center: true, tone: 'accent' as const, papel: { escala, fontMm: FONTE_ETIQUETA_MM + 0.5, desvio: { mm: 3, ux: 0, uy: -1 } } };
      out.push({ label, prioridade: PRIORIDADE_ETIQUETA.quadro });
    }
  }
  return out;
}
