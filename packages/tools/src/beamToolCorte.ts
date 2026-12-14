import { closestOnSegment, dist, pointInMulti, type MultiPolygon, type Vec2 } from '@hestia/geom';
import type { SectionResult } from '@hestia/engine';
import {
  beamTypeMap,
  formatQuantity,
  isColumn,
  levelElevation,
  makeBeam,
  unitsOf,
  type Beam,
  type BeamJustify,
  type BeamType,
  type Id,
  type Project,
} from '@hestia/model';
import { nivelDoTopo } from './estrutura3d.ts';
import { mundoDoPlano, planoDaVista, tDoMundo, type PlanoCorte } from './mapeamentoCorte.ts';
import { makeId } from './base.ts';
import { t as translate, type Lang } from './i18n.ts';
import type { PointerInfo, PreviewItem, SectionToolContext, ToolEnv } from './types.ts';

/**
 * Viga no corte/elevação: clique-clique entre dois pilares/pontos vistos na vista. O primeiro clique fixa a cota do
 * TOPO (como no 3D) e o nível sai dela (`zOffset` derivado); o segundo fecha o trecho no plano do corte. O centro do
 * pilar é capturado quando o clique cai nele, como no 3D. Um passo de desfazer por viga.
 */

export interface ApoioDaVigaCorte {
  /** Ponto do eixo da viga em planta. */
  world: Vec2;
  /** Ponto no desenho `(t, z)`. */
  t: number;
  z: number;
  /** Pilar capturado (o eixo da viga passa pelo centro dele). */
  colunaId: Id | null;
}

/** Pilar dono do ponto `(t, z)` (o primeiro item visível que contém o ponto), ou null. */
export function colunaSobPontoDoCorte(result: SectionResult, point: Vec2, tolerance = 0): Id | null {
  type Item = { depth: number; rank: number; polys: MultiPolygon; colunaId: Id | null; ordem: number };
  const itens: Item[] = [];
  for (const r of result.cut) {
    if (r.parts?.length) {
      for (const part of r.parts) itens.push({ depth: 0, rank: 0, polys: part.polygons, colunaId: part.origin.columnId ?? null, ordem: itens.length });
    } else {
      const coluna = r.sources.map((o) => o.columnId).find((x): x is Id => x !== undefined) ?? null;
      itens.push({ depth: 0, rank: 0, polys: r.polygons, colunaId: coluna, ordem: itens.length });
    }
  }
  for (const o of result.openings) itens.push({ depth: o.depth, rank: 1, polys: o.polygons, colunaId: null, ordem: itens.length });
  for (const b of result.beyond) itens.push({ depth: b.depth, rank: 2, polys: b.polygons, colunaId: b.columnId ?? null, ordem: itens.length });
  itens.sort((a, b) => a.depth - b.depth || a.rank - b.rank || a.ordem - b.ordem);
  for (const it of itens) if (pointInMulti(point, it.polys)) return it.colunaId;
  if (tolerance <= 0) return null;
  for (const it of itens) {
    for (const poly of it.polys) for (const ring of poly) for (let i = 0; i < ring.length; i++) {
      const c = closestOnSegment(point, ring[i]!, ring[(i + 1) % ring.length]!);
      if (Math.hypot(point.x - c.x, point.y - c.y) <= tolerance) return it.colunaId;
    }
  }
  return null;
}

/** Apoio do clique: centro do pilar quando ele está sob o ponto; senão o próprio ponto no plano do corte. */
export function apoioDaVigaNoCorte(project: Project, plano: PlanoCorte, result: SectionResult, point: Vec2, tolerance = 0): ApoioDaVigaCorte {
  const colunaId = colunaSobPontoDoCorte(result, point, tolerance);
  const coluna = colunaId ? project.elements[colunaId] : undefined;
  if (colunaId && isColumn(coluna)) {
    return { world: { ...coluna.at }, t: tDoMundo(plano, coluna.at), z: point.y, colunaId };
  }
  return { world: mundoDoPlano(plano, point.x), t: point.x, z: point.y, colunaId: null };
}

/** Viga montada com o TOPO na cota `zTopo`: o nível sai da cota e o `zOffset` é relativo a ele. */
export function vigaDoCorteCriada(
  p: Project,
  type: BeamType,
  a: Vec2,
  b: Vec2,
  zTopo: number,
  justify: BeamJustify,
  mark = '',
  comments = '',
): Beam {
  const levelId = nivelDoTopo(p, zTopo);
  return {
    ...makeBeam({ id: makeId('bm'), typeId: type.id, levelId, a, b, justify, zOffset: zTopo - levelElevation(p, levelId), mark, comments }),
    order: 0,
  };
}

/** O que a ferramenta Viga empresta ao traço no corte. */
export interface DonoVigaCorte {
  readonly env: ToolEnv;
  /** Ponto capturado pelo serviço de snaps da vista (t, z). */
  snap(p: PointerInfo): { point: Vec2 };
  lang(): Lang;
  tipo(): BeamType;
  justificar(): BeamJustify;
  gravar(viga: Beam): void;
  dizer(mensagem: string): void;
}

const fmt = (p: Project, m: number): string => formatQuantity(unitsOf(p), 'length', m);

export class TracoVigaCorte {
  private inicio: ApoioDaVigaCorte | null = null;
  private atual: Beam | null = null;
  private itens: PreviewItem[] = [];
  constructor(private readonly dono: DonoVigaCorte) {}

  ativo(): boolean {
    return this.inicio !== null;
  }

  previa(): PreviewItem[] {
    return this.itens;
  }

  reiniciar(): void {
    this.inicio = null;
    this.atual = null;
    this.itens = [];
  }

  private contexto(): { plano: PlanoCorte; result: SectionResult; project: Project } | null {
    const sec: SectionToolContext | null = this.dono.env.section?.() ?? null;
    if (!sec) return null;
    const project = this.dono.env.project();
    const view = project.views.find((v) => v.id === sec.id);
    const linha = sec.line ?? (view ? { a: view.a, b: view.b, depth: view.depth } : null);
    const plano = linha ? planoDaVista(linha) : null;
    return plano ? { plano, result: sec.result(), project } : null;
  }

  mover(p: PointerInfo): PreviewItem[] {
    this.itens = [];
    this.atual = null;
    const ctx = this.contexto();
    if (!ctx) return this.itens;
    const inf = this.dono.snap(p);
    const tol = Math.max(0.02, 4 * this.dono.env.metersPerPixel());
    const apoio = apoioDaVigaNoCorte(ctx.project, ctx.plano, ctx.result, inf.point, tol);
    const inicio = this.inicio;
    if (!inicio) {
      this.itens.push({ kind: 'point', at: { x: apoio.t, y: apoio.z } });
      if (apoio.colunaId) this.itens.push({ kind: 'highlight', ids: [apoio.colunaId] });
      this.dono.dizer(translate(this.dono.lang(), 'tl_hint_beam'));
      return this.itens;
    }
    const comprimento = dist(inicio.world, apoio.world);
    const tipo = this.dono.tipo();
    const zTopo = inicio.z;
    const zBase = zTopo - tipo.depth;
    const t0 = Math.min(inicio.t, apoio.t);
    const t1 = Math.max(inicio.t, apoio.t);
    this.itens.push({ kind: 'line', a: { x: inicio.t, y: zTopo }, b: { x: apoio.t, y: zTopo }, dashed: true });
    if (apoio.colunaId) this.itens.push({ kind: 'highlight', ids: [apoio.colunaId] });
    if (comprimento >= 0.05) {
      this.itens.push({ kind: 'polygon', ring: [{ x: t0, y: zBase }, { x: t1, y: zBase }, { x: t1, y: zTopo }, { x: t0, y: zTopo }] });
      this.itens.push({ kind: 'label', at: { x: (t0 + t1) / 2, y: zTopo }, text: fmt(ctx.project, comprimento) });
      this.atual = vigaDoCorteCriada(ctx.project, tipo, inicio.world, apoio.world, zTopo, this.dono.justificar(), this.dono.env.options().placementMark ?? '', this.dono.env.options().placementComments ?? '');
    }
    this.dono.dizer(translate(this.dono.lang(), 'tl_hint_beam_end'));
    return this.itens;
  }

  clique(p: PointerInfo): void {
    this.mover(p);
    const ctx = this.contexto();
    if (!ctx) return;
    if (!this.inicio) {
      const inf = this.dono.snap(p);
      const tol = Math.max(0.02, 4 * this.dono.env.metersPerPixel());
      this.inicio = apoioDaVigaNoCorte(ctx.project, ctx.plano, ctx.result, inf.point, tol);
      this.itens = [];
      return;
    }
    const viga = this.atual;
    if (!viga) {
      this.dono.dizer(translate(this.dono.lang(), 'tl_msg_beam_zero_length'));
      return;
    }
    this.dono.gravar(viga);
    this.reiniciar();
  }
}

/** Tipo ativo pela barra (mesma fonte do 3D/planta). */
export function tipoDaVigaAtiva(p: Project, typeId: Id | undefined): BeamType {
  const map = beamTypeMap(p);
  return map[typeId ?? ''] ?? map['bt_conc_15x40'] ?? Object.values(map)[0]!;
}
