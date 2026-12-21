import {
  pileTypeMap,
  columnPolygon,
  findColumnType,
  footingElevationSpan,
  footingShapeDims,
  footingTypeMap,
  isColumn,
  isFooting,
  type Column,
  type Footing,
  type FootingType,
  type Project,
} from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import { extensao, montarBase, quadroPlanta, type BaseElemento, type BarraLocal, type GrupoBarras } from './baseElemento.ts';
import type { OpcoesDetalhe } from './tipos.ts';

export interface EstacaDoBloco {
  u: number;
  v: number;
  raio: number;
  /** Parte da estaca acima da face de baixo do bloco e trecho abaixo dela (m). */
  penetracaoM: number;
  abaixoM: number;
}

export interface ContextoSapata {
  footing: Footing;
  tipo: FootingType;
  base: BaseElemento;
  /** Contorno em planta, no quadro local da sapata (u, v). */
  contorno: Vec2[];
  larguraU: number;
  larguraV: number;
  espessura: number;
  /** Perfil do corte (u, z) da base ao topo (retangular ou tronco de pirâmide). */
  perfil: Vec2[];
  /** Cota absoluta (m) do topo e da base da sapata. */
  zTopo: number;
  zBase: number;
  /** Largura e comprimento do topo do tronco (só na sapata piramidal). */
  topo: { u: number; v: number } | null;
  estacas: EstacaDoBloco[];
  coluna: Column | null;
  /** Pegada do pilar no quadro local da sapata. */
  colunaPoly: Vec2[] | null;
  escala: number;
  nomeNivel: string;
}

const retangulo = (w: number, l: number): Vec2[] => [
  { x: -w / 2, y: -l / 2 },
  { x: w / 2, y: -l / 2 },
  { x: w / 2, y: l / 2 },
  { x: -w / 2, y: l / 2 },
];

/** Grupos de barras que correm numa direção do quadro local (a de maior extensão da primeira barra). */
export function direcaoDoGrupo(g: GrupoBarras): 'u' | 'v' {
  const b: BarraLocal = g.barras[0]!;
  return extensao(b, 'u').max - extensao(b, 'u').min >= extensao(b, 'v').max - extensao(b, 'v').min ? 'u' : 'v';
}

/**
 * Malhas por direção e face: uma posição que reúne barras iguais nas duas direções (ou nas duas faces) vira um grupo por
 * direção/face, para a planta e o corte mostrarem a malha nos dois sentidos, cada um com a SUA quantidade
 * (`barras.length`); a soma dos grupos é a quantidade da posição na tabela.
 */
export function malhasPorDirecao(grupos: readonly GrupoBarras[]): GrupoBarras[] {
  const out: GrupoBarras[] = [];
  for (const g of grupos) {
    if (g.posicao.papel !== 'malha') continue;
    const partes = new Map<string, BarraLocal[]>();
    for (const b of g.barras) {
      const k = `${direcaoDoGrupo({ ...g, barras: [b] })}|${b.barra.face ?? ''}`;
      const l = partes.get(k);
      if (l) l.push(b);
      else partes.set(k, [b]);
    }
    for (const k of [...partes.keys()].sort()) out.push({ ...g, barras: partes.get(k)! });
  }
  return out;
}

export function montarContextoSapata(project: Project, id: string, opcoes: OpcoesDetalhe = {}): ContextoSapata | null {
  const footing = project.elements[id];
  if (!footing || !isFooting(footing)) return null;
  const tipo = footingTypeMap(project)[footing.typeId] ?? Object.values(footingTypeMap(project))[0]!;
  const dims = footingShapeDims(tipo);
  const span = footingElevationSpan(project, footing, tipo);
  const ecc = { x: footing.eccentricityX ?? 0, y: footing.eccentricityY ?? 0 };
  const proj = quadroPlanta(footing.at, footing.rotation, span.z0, ecc);
  const marca = footing.marca ?? (footing.mark || footing.id);
  const base = montarBase(project, footing, marca, proj, opcoes);
  const contorno = Array.isArray(footing.outline) && footing.outline.length >= 3 ? footing.outline : retangulo(dims.width, dims.length);
  const us = contorno.map((q) => q.x);
  const vs = contorno.map((q) => q.y);
  const T = dims.thickness;
  const w2 = dims.width / 2;
  const perfil: Vec2[] =
    dims.shape === 'piramidal'
      ? [
          { x: -w2, y: 0 },
          { x: w2, y: 0 },
          { x: w2, y: dims.baseHeight },
          { x: dims.topWidth / 2, y: T },
          { x: -dims.topWidth / 2, y: T },
          { x: -w2, y: dims.baseHeight },
        ]
      : [
          { x: -w2, y: 0 },
          { x: w2, y: 0 },
          { x: w2, y: T },
          { x: -w2, y: T },
        ];
  const col = footing.columnId ? project.elements[footing.columnId] : undefined;
  const coluna = col && isColumn(col) ? col : null;
  let colunaPoly: Vec2[] | null = null;
  if (coluna) {
    const poly = columnPolygon(coluna, findColumnType(project, coluna.typeId));
    colunaPoly = poly.map((q) => {
      const l = proj([q.x, q.y, 0]);
      return { x: l.u, y: l.v };
    });
  }
  const tiposEstaca = pileTypeMap(project);
  const estacas: EstacaDoBloco[] =
    dims.shape === 'blocoEstaca'
      ? (tipo.piles ?? []).map((pl) => ({ u: pl.x, v: pl.y, raio: tiposEstaca[pl.pileTypeId]?.radiusM ?? 0.15, penetracaoM: pl.penetracaoM, abaixoM: pl.trechoAbaixoM }))
      : [];
  return {
    footing,
    tipo,
    base,
    contorno,
    larguraU: Math.max(...us) - Math.min(...us),
    larguraV: Math.max(...vs) - Math.min(...vs),
    espessura: T,
    perfil,
    zTopo: span.z1,
    zBase: span.z0,
    topo: dims.shape === 'piramidal' ? { u: dims.topWidth, v: dims.topLength } : null,
    estacas,
    coluna,
    colunaPoly,
    escala: opcoes.escalaCorte ?? 25,
    nomeNivel: project.levels.find((l) => l.id === footing.levelId)?.name ?? '',
  };
}
