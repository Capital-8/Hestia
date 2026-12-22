import { columnElevationSpan, columnPolygon, findColumnType, isColumn, type Column, type ColumnType, type Project } from '@hestia/model';
import { tituloDeIguais } from './iguais.ts';
import type { Vec2 } from '@hestia/geom';
import { montarBase, quadroPlanta, type BarraLocal, type BaseElemento, type GrupoBarras } from './baseElemento.ts';
import { ESTILO_DESENHO_DETALHAMENTO } from './estilo.ts';
import type { OpcoesDetalhe } from './tipos.ts';
import { zonasDeEstribo, type BarraProjetada, type ZonaEstribo } from './vigaDados.ts';

export interface ContextoPilar {
  coluna: Column;
  tipo: ColumnType;
  base: BaseElemento;
  /** Altura do pilar (m) e anel da seção em coordenadas locais (u, v). */
  altura: number;
  /** Cotas absolutas (m) da base e do topo do pilar. */
  z0: number;
  z1: number;
  anel: Vec2[];
  larguraU: number;
  larguraV: number;
  /** Marca do título: a do pilar e, se houver, as dos pilares iguais (P3=P4). */
  tituloMarca: string;
  nomeBase: string;
  nomeTopo: string | null;
  escalaSecao: number;
  escalaVista: number;
}

/** Barra local reposicionada como "projetada" para reaproveitar o agrupamento de estribos por zona (s = altura). */
export const comoProjetada = (b: BarraLocal): BarraProjetada => ({ barra: b.barra, pts: b.pts.map((q) => ({ s: q.z, n: q.u, h: q.v })) });

export interface EstriboPilar {
  grupo: GrupoBarras;
  zonas: ZonaEstribo[];
}

export function estribosDoPilar(c: ContextoPilar): EstriboPilar[] {
  return c.base.grupos
    .filter((g) => g.posicao.papel === 'estribo' || g.posicao.papel === 'estriboVertical')
    .map((grupo) => ({ grupo, zonas: zonasDeEstribo(grupo.barras.map(comoProjetada)) }));
}

/** Escala da seção: a maior (1:20, 1:15, 1:10) em que a barra mais fina ainda sai com o diâmetro real legível no papel. */
function escalaDaSecao(raios: readonly number[]): number {
  const menor = raios.length ? Math.min(...raios) : 0.00625;
  for (const e of [20, 15]) if ((menor * 1000) / e >= ESTILO_DESENHO_DETALHAMENTO.simbolo.barraSecaoMinMm) return e;
  return 10;
}

export function montarContextoPilar(project: Project, id: string, opcoes: OpcoesDetalhe = {}): ContextoPilar | null {
  const coluna = project.elements[id];
  if (!coluna || !isColumn(coluna)) return null;
  const tipo = findColumnType(project, coluna.typeId);
  const span = columnElevationSpan(project, coluna);
  const proj = quadroPlanta(coluna.at, coluna.rotation, span.z0);
  const marca = coluna.marca ?? (coluna.mark || coluna.id);
  const base = montarBase(project, coluna, marca, proj, opcoes);
  const anel =
    tipo.shape === 'round'
      ? Array.from({ length: 48 }, (_, i) => ({ x: (tipo.width / 2) * Math.cos((2 * Math.PI * i) / 48), y: (tipo.width / 2) * Math.sin((2 * Math.PI * i) / 48) }))
      : columnPolygon({ at: { x: 0, y: 0 }, rotation: 0 }, tipo);
  const us = anel.map((q) => q.x);
  const vs = anel.map((q) => q.y);
  const nivel = (lid: string | null | undefined): string | null => (lid ? (project.levels.find((l) => l.id === lid)?.name ?? null) : null);
  return {
    coluna,
    tipo,
    base,
    altura: span.height,
    z0: span.z0,
    z1: span.z1,
    anel,
    larguraU: Math.max(...us) - Math.min(...us),
    larguraV: Math.max(...vs) - Math.min(...vs),
    tituloMarca: tituloDeIguais(marca, opcoes.marcasIguais),
    nomeBase: nivel(coluna.levelId) ?? '',
    nomeTopo: nivel(coluna.topLevelId),
    escalaSecao: opcoes.escalaCorte ?? escalaDaSecao(base.barras.filter((b) => b.barra.papel !== 'estribo' && b.barra.papel !== 'estriboVertical').map((b) => b.barra.raioM ?? b.barra.bitolaMm / 2000)),
    escalaVista: opcoes.escalaElevacao ?? 35,
  };
}
