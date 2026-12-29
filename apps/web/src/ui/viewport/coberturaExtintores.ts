import { coberturaDeExtintores, type Grade } from '@hestia/engine';
import type { Id, Project } from '@hestia/model';
import type { PreviewItem } from '@hestia/tools';

/*
 * Pintura da COBERTURA do preventivo na planta (ficha M94; a M95 reaproveita `previasDeCobertura`): células alcançadas em verde
 * translúcido e as não alcançadas em vermelho translúcido. As células viram retângulos (corridas na linha, coladas na linha de
 * baixo quando iguais) para a planta desenhar dezenas de polígonos, e não milhares. Molde do overlay: `planCircuitos`.
 */

type Classe = 'sim' | 'nao';

/** Tons da pintura: o de "alcança" e o de "não alcança" (extintores: verde e vermelho; hidrantes: azul e vermelho). */
export interface TonsCobertura { sim: 'covered' | 'reached'; nao: 'uncovered' }
const TONS_PADRAO: TonsCobertura = { sim: 'covered', nao: 'uncovered' };

interface Retangulo { ix0: number; ix1: number; iy0: number; iy1: number; classe: Classe }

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
      if (anterior) { anterior.iy1 = iy; proximos.set(chave, anterior); abertos.delete(chave); }
      else proximos.set(chave, { ix0: ix, ix1: fim, iy0: iy, iy1: iy, classe });
      ix = fim + 1;
    }
    prontos.push(...abertos.values());
    abertos = proximos;
  }
  prontos.push(...abertos.values());
  const h = g.passoMm / 1000;
  return prontos.map((r) => {
    const x0 = g.origemX + r.ix0 * h;
    const x1 = g.origemX + (r.ix1 + 1) * h;
    const y0 = g.origemY + r.iy0 * h;
    const y1 = g.origemY + (r.iy1 + 1) * h;
    return { kind: 'polygon' as const, ring: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }], tone: r.classe === 'sim' ? tons.sim : tons.nao };
  });
}

/** Cache por projeto imutável e nível: alternar/redesenhar a cobertura não refaz o cálculo pesado. */
const CACHE_EXTINTORES = new WeakMap<Project, Map<Id, { previas: PreviewItem[]; passoAumentado: boolean }>>();

/** Cobertura dos extintores do nível pronta para a planta; `passoAumentado` avisa que a grade ficou mais grossa. */
export function previasDeExtintores(p: Project, nivelId: Id): { previas: PreviewItem[]; passoAumentado: boolean } {
  let porNivel = CACHE_EXTINTORES.get(p);
  const guardado = porNivel?.get(nivelId);
  if (guardado) return guardado;
  const c = coberturaDeExtintores(p, nivelId);
  const resultado = c.grade.nx === 0
    ? { previas: [], passoAumentado: false }
    : { previas: previasDeCobertura(c.grade, (i) => c.grade.dist[i]! <= c.raioMm), passoAumentado: c.grade.passoAumentado };
  if (!porNivel) { porNivel = new Map(); CACHE_EXTINTORES.set(p, porNivel); }
  porNivel.set(nivelId, resultado);
  return resultado;
}
