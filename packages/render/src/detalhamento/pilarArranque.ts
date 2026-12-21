import { barrasDoElemento, footingElevationSpan, footingPolygon, footingTypeMap, isFooting, posicoesComBarrasDoElemento, type Column, type Footing, type PosicaoBarra, type Project } from '@hestia/model';
import { quadroPlanta, type PontoLocal } from './baseElemento.ts';

/**
 * Barras de arranque que a sapata (ou outro elemento de fundação) deixa saindo para o pilar: lidas do que o app já gerou
 * no elemento de baixo (papel `arranque`) e levadas para o quadro local do pilar. Só apresentação.
 */
export interface ArranquePilar {
  posicao: PosicaoBarra;
  /** Marca do elemento de fundação de onde sai o arranque (para a chamada não se confundir com as posições do pilar). */
  marcaOrigem: string;
  /** Uma polilinha por barra, em (u, v, z) com z acima de `zBase`. */
  barras: PontoLocal[][];
  z0: number;
  z1: number;
}

const INDICE = new WeakMap<object, Map<string, Footing[]>>();

function fundacoesDoPilar(project: Project, colunaId: string): Footing[] {
  let idx = INDICE.get(project.elements);
  if (!idx) {
    idx = new Map();
    for (const e of Object.values(project.elements)) {
      if (!e || !isFooting(e) || !e.columnId) continue;
      const l = idx.get(e.columnId);
      if (l) l.push(e);
      else idx.set(e.columnId, [e]);
    }
    INDICE.set(project.elements, idx);
  }
  return idx.get(colunaId) ?? [];
}

/** Fundação sob o pilar no quadro local do pilar: faixa de cotas (acima de `zBase`) e extensão em u e v. */
export interface FundacaoPilar {
  z0: number;
  z1: number;
  u: [number, number];
  v: [number, number];
  marca: string;
}

export function fundacaoDoPilar(project: Project, coluna: Column, zBase: number): FundacaoPilar | null {
  const f = fundacoesDoPilar(project, coluna.id)[0];
  if (!f) return null;
  const tipo = footingTypeMap(project)[f.typeId];
  if (!tipo) return null;
  const span = footingElevationSpan(project, f, tipo);
  const proj = quadroPlanta(coluna.at, coluna.rotation, zBase);
  const pts = footingPolygon(f, tipo).map((q) => proj([q.x, q.y, zBase]));
  const us = pts.map((q) => q.u);
  const vs = pts.map((q) => q.v);
  return { z0: span.z0 - zBase, z1: span.z1 - zBase, u: [Math.min(...us), Math.max(...us)], v: [Math.min(...vs), Math.max(...vs)], marca: typeof f.marca === 'string' ? f.marca : '' };
}

/** Arranques das fundações ligadas ao pilar (vazio quando não há fundação com arranque). `zBase` é a cota do 0 do desenho. */
export function arranquesDoPilar(project: Project, coluna: Column, zBase: number): ArranquePilar[] {
  const proj = quadroPlanta(coluna.at, coluna.rotation, zBase);
  const out: ArranquePilar[] = [];
  const assinatura = (b: { bitolaMm: number; comprimentoM: number; papel: string }): string => `${b.papel}|${b.bitolaMm}|${b.comprimentoM.toFixed(4)}`;
  for (const f of fundacoesDoPilar(project, coluna.id)) {
    // Todas as barras de cada posição de arranque (não só a representativa), para o leitor contar cada uma.
    const porAssinatura = new Map<string, PontoLocal[][]>();
    for (const b of barrasDoElemento(project, f)) {
      if (b.papel !== 'arranque') continue;
      const pts = b.pontos.map(proj);
      if (pts.length < 2) continue;
      const k = assinatura(b);
      const l = porAssinatura.get(k);
      if (l) l.push(pts);
      else porAssinatura.set(k, [pts]);
    }
    for (const { posicao, barra } of posicoesComBarrasDoElemento(project, f)) {
      if (posicao.papel !== 'arranque' || !barra) continue;
      const todas = porAssinatura.get(assinatura(barra));
      if (!todas || todas.length === 0) continue;
      const zs = todas[0]!.map((q) => q.z);
      out.push({ posicao, marcaOrigem: typeof f.marca === 'string' ? f.marca : '', barras: todas, z0: Math.min(...zs), z1: Math.max(...zs) });
    }
  }
  return out;
}
