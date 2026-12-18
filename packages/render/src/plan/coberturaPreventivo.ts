import { coberturaDeDetectores, coberturaDeExtintores, coberturaDeHidrantes, type Grade } from '@hestia/engine';
import { coberturaPreventivaDaVista, type Id, type Project } from '@hestia/model';
import type { PreviewItem } from '@hestia/tools';

/*
 * Cobertura do preventivo DESENHADA (0.3.0): usa o mesmo cálculo dos verificadores do motor (caminhamento de extintores e
 * hidrantes e alcance dos detectores) e devolve itens de prévia que a planta, a prancha, o PDF e o DXF consomem pelo mesmo
 * caminho. A área sem cobertura sai hachurada (`hatch: 'diagonal'`) em vermelho; a alcançada é um véu translúcido verde/azul;
 * os detectores são círculos de alcance (fumaça e temperatura).
 */

type Classe = 'sim' | 'nao';

/** Tons da pintura: o de "alcança" e o de "não alcança" (extintores: verde e vermelho; hidrantes: azul e vermelho). */
export interface TonsCobertura {
  sim: 'covered' | 'reached';
  nao: 'uncovered';
}
const TONS_PADRAO: TonsCobertura = { sim: 'covered', nao: 'uncovered' };

interface Retangulo {
  ix0: number;
  ix1: number;
  iy0: number;
  iy1: number;
  classe: Classe;
}

/** Retângulos de células andáveis agrupados por classe. `alcance` devolve verdadeiro quando a célula `i` é coberta. */
export function previasDeCobertura(g: Grade, alcance: (i: number) => boolean, tons: TonsCobertura = TONS_PADRAO): PreviewItem[] {
  const prontos: Retangulo[] = [];
  let abertos = new Map<string, Retangulo>();
  for (let iy = 0; iy < g.ny; iy++) {
    const proximos = new Map<string, Retangulo>();
    let ix = 0;
    while (ix < g.nx) {
      const i0 = iy * g.nx + ix;
      if (g.andavel[i0] === 0) { ix++; continue; }
      const classe: Classe = alcance(i0) ? 'sim' : 'nao';
      let fim = ix;
      while (fim + 1 < g.nx) {
        const j = iy * g.nx + fim + 1;
        if (g.andavel[j] === 0 || (alcance(j) ? 'sim' : 'nao') !== classe) break;
        fim++;
      }
      const chave = `${ix}:${fim}:${classe}`;
      const anterior = abertos.get(chave);
      if (anterior) {
        anterior.iy1 = iy;
        proximos.set(chave, anterior);
        abertos.delete(chave);
      } else {
        proximos.set(chave, { ix0: ix, ix1: fim, iy0: iy, iy1: iy, classe });
      }
      ix = fim + 1;
    }
    prontos.push(...abertos.values());
    abertos = proximos;
  }
  prontos.push(...abertos.values());
  const h = g.passoMm / 1000;
  return prontos.map((r): PreviewItem => {
    const x0 = g.origemX + r.ix0 * h;
    const x1 = g.origemX + (r.ix1 + 1) * h;
    const y0 = g.origemY + r.iy0 * h;
    const y1 = g.origemY + (r.iy1 + 1) * h;
    const base = { kind: 'polygon' as const, ring: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }], tone: r.classe === 'sim' ? tons.sim : tons.nao };
    return r.classe === 'sim' ? base : { ...base, hatch: 'diagonal' as const };
  });
}

/** Cobertura dos extintores do nível pronta para a planta; `passoAumentado` avisa que a grade ficou mais grossa. */
export function previasDeExtintores(p: Project, nivelId: Id): { previas: PreviewItem[]; passoAumentado: boolean } {
  const c = coberturaDeExtintores(p, nivelId);
  if (c.grade.nx === 0) return { previas: [], passoAumentado: false };
  return { previas: previasDeCobertura(c.grade, (i) => c.grade.dist[i]! <= c.raioMm), passoAumentado: c.grade.passoAumentado };
}

/** Alcance dos hidrantes e mangotinhos pintado na planta (M95): azul onde a mangueira chega a pé, hachurado onde não chega. */
export function previasDeHidrantes(p: Project, nivelId: Id): { previas: PreviewItem[]; passoAumentado: boolean } {
  const c = coberturaDeHidrantes(p, nivelId);
  if (c.grade === null || c.hidrantes === 0) return { previas: [], passoAumentado: false };
  return { previas: previasDeCobertura(c.grade, c.alcancada, { sim: 'reached', nao: 'uncovered' }), passoAumentado: c.grade.passoAumentado };
}

/** Círculos de alcance dos detectores de fumaça e temperatura do nível. */
export function previasDeDetectores(p: Project, nivelId: Id): { previas: PreviewItem[]; passoAumentado: boolean } {
  const c = coberturaDeDetectores(p, nivelId);
  if (c.detectores.length === 0 || !(c.raioMm > 0)) return { previas: [], passoAumentado: false };
  return {
    previas: c.detectores.map((d): PreviewItem => ({ kind: 'circle', center: { x: d.x, y: d.y }, radius: d.raioMm / 1000, tone: 'detector' })),
    passoAumentado: false,
  };
}

/** Prévia de todas as coberturas ligadas numa vista (extintores, hidrantes e detectores), na ordem fixa. */
export function previasDeCoberturaDaVista(p: Project, nivelId: Id, planId?: Id): { previas: PreviewItem[]; passoAumentado: boolean } {
  const c = coberturaPreventivaDaVista(p, nivelId, planId);
  const out: PreviewItem[] = [];
  let passoAumentado = false;
  if (c.extintores === true) {
    const r = previasDeExtintores(p, nivelId);
    out.push(...r.previas);
    passoAumentado ||= r.passoAumentado;
  }
  if (c.hidrantes === true) {
    const r = previasDeHidrantes(p, nivelId);
    out.push(...r.previas);
    passoAumentado ||= r.passoAumentado;
  }
  if (c.detectores === true) {
    const r = previasDeDetectores(p, nivelId);
    out.push(...r.previas);
    passoAumentado ||= r.passoAumentado;
  }
  return { previas: out, passoAumentado };
}
