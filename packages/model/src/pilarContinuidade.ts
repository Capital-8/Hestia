import { columnElevationSpan, findColumnType, type Column, type ColumnType } from './column.ts';
import { isColumn, type Project } from './types.ts';

/**
 * Pilar que continua acima de outro: mesma posição e rotação, com a base na cota do topo do de baixo. Serve à continuidade
 * da armadura (transpasse superior). Só lê posição e nível; índice por posição com cache por `project.elements`.
 */
export interface PilarAcima {
  coluna: Column;
  tipo: ColumnType;
}

const TOL_POSICAO = 0.05;
const TOL_NIVEL = 0.06;
const TOL_ROTACAO = 0.02;

const INDICE = new WeakMap<object, Map<string, { coluna: Column; z0: number; z1: number }[]>>();
const celula = (v: number): number => Math.floor(v / 0.1);

function indice(project: Project): Map<string, { coluna: Column; z0: number; z1: number }[]> {
  let idx = INDICE.get(project.elements);
  if (idx) return idx;
  idx = new Map();
  for (const e of Object.values(project.elements)) {
    if (!e || !isColumn(e)) continue;
    const s = columnElevationSpan(project, e);
    const k = `${celula(e.at.x)},${celula(e.at.y)}`;
    const l = idx.get(k);
    if (l) l.push({ coluna: e, z0: s.z0, z1: s.z1 });
    else idx.set(k, [{ coluna: e, z0: s.z0, z1: s.z1 }]);
  }
  INDICE.set(project.elements, idx);
  return idx;
}

const mesmaRotacao = (a: number, b: number): boolean => {
  const d = (((a - b) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  return d <= TOL_ROTACAO || Math.PI * 2 - d <= TOL_ROTACAO;
};

/** Pilar do lance seguinte (acima), ou `null` quando o pilar é o último da pilha. */
export function pilarAcima(project: Project, coluna: Column): PilarAcima | null {
  const idx = indice(project);
  const z1 = columnElevationSpan(project, coluna).z1;
  const cx = celula(coluna.at.x);
  const cy = celula(coluna.at.y);
  for (let i = -1; i <= 1; i++) {
    for (let j = -1; j <= 1; j++) {
      for (const o of idx.get(`${cx + i},${cy + j}`) ?? []) {
        if (o.coluna === coluna || o.z1 <= o.z0) continue;
        if (Math.abs(o.z0 - z1) > TOL_NIVEL) continue;
        if (Math.abs(o.coluna.at.x - coluna.at.x) > TOL_POSICAO || Math.abs(o.coluna.at.y - coluna.at.y) > TOL_POSICAO) continue;
        if (!mesmaRotacao(o.coluna.rotation, coluna.rotation)) continue;
        return { coluna: o.coluna, tipo: findColumnType(project, o.coluna.typeId) };
      }
    }
  }
  return null;
}

/** Transpasse padrão: 40 diâmetros. */
export const TRANSPASSE_PADRAO_DIAMETROS = 40;

/**
 * Comprimento (m) do transpasse superior da regra: valor fixo em mm (`transpasseSuperiorMm`, 0 = sem transpasse), ou em
 * múltiplos do diâmetro (`transpasseSuperiorDiametros`), ou o padrão de 40 diâmetros. Mínimo para caber o desvio.
 */
export function comprimentoTranspasseM(regra: { bitolaMm: number; transpasseSuperiorMm?: number; transpasseSuperiorDiametros?: number }): number {
  if (regra.transpasseSuperiorMm !== undefined) return regra.transpasseSuperiorMm <= 0 ? 0 : regra.transpasseSuperiorMm / 1000;
  const n = regra.transpasseSuperiorDiametros !== undefined ? regra.transpasseSuperiorDiametros : TRANSPASSE_PADRAO_DIAMETROS;
  return n <= 0 ? 0 : (n * regra.bitolaMm) / 1000;
}
