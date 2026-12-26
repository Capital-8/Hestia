import {
  barrasDoElemento,
  beamElevationSpan,
  beamPolygon,
  columnElevationSpan,
  findBeamType,
  findPileType,
  footingElevationSpan,
  footingPolygon,
  footingTypeMap,
  isBeam,
  isFooting,
  isPile,
  levelElevation,
  pileElevationSpan,
  pilePolygon,
  posicoesComBarrasDoElemento,
  type Beam,
  type Column,
  type Element,
  type Footing,
  type Pile,
  type PosicaoBarra,
  type Project,
} from '@hestia/model';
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

/** Apoio real sob o pilar no quadro local: sapata/bloco, estaca isolada ou viga no nível do pé. */
export type TipoApoioPilar = 'fundacao' | 'estaca' | 'viga';

/** Fundação (ou apoio real) sob o pilar no quadro local do pilar: faixa de cotas (acima de `zBase`) e extensão em u e v. */
export interface FundacaoPilar {
  z0: number;
  z1: number;
  u: [number, number];
  v: [number, number];
  marca: string;
  /** Tipo do apoio encontrado (`estaca` e `viga` avisam quando não têm arranque). */
  tipo: TipoApoioPilar;
  /** Id do elemento de apoio (para cache/dependências). */
  elementoId: string;
}

const dentroDoPoligono = (q: { x: number; y: number }, poly: readonly { x: number; y: number }[]): boolean => {
  let dentro = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if ((a.y > q.y) !== (b.y > q.y) && q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y || 1e-12) + a.x) dentro = !dentro;
  }
  return dentro;
};

const marcaDe = (e: Element): string => {
  const m = (e as { marca?: unknown }).marca;
  if (typeof m === 'string' && m.trim() !== '') return m.trim();
  const k = (e as { mark?: unknown }).mark;
  return typeof k === 'string' && k.trim() !== '' ? k.trim() : e.id;
};

function extensaoLocal(coluna: Column, zBase: number, pts: readonly { x: number; y: number }[]): { u: [number, number]; v: [number, number] } {
  const proj = quadroPlanta(coluna.at, coluna.rotation, zBase);
  const locais = pts.map((q) => proj([q.x, q.y, zBase]));
  const us = locais.map((q) => q.u);
  const vs = locais.map((q) => q.v);
  return { u: [Math.min(...us), Math.max(...us)], v: [Math.min(...vs), Math.max(...vs)] };
}

function apoioEstaca(project: Project, coluna: Column): { pile: Pile; tipo: ReturnType<typeof findPileType> } | null {
  const base = columnElevationSpan(project, coluna).z0;
  const pilhas = Object.values(project.elements).filter((e): e is Pile => !!e && isPile(e));
  let melhor: { pile: Pile; tipo: ReturnType<typeof findPileType>; score: number } | null = null;
  for (const pile of pilhas) {
    if (Math.hypot(pile.at.x - coluna.at.x, pile.at.y - coluna.at.y) > 0.08) continue;
    const tipo = findPileType(project, pile.typeId);
    const topo = levelElevation(project, pile.levelId) + (pile.topOffset ?? 0);
    const score = Math.abs(topo - base);
    if (score <= 0.25 && (!melhor || score < melhor.score)) melhor = { pile, tipo, score };
  }
  return melhor ? { pile: melhor.pile, tipo: melhor.tipo } : null;
}

function apoioViga(project: Project, coluna: Column): { beam: Beam; tipo: ReturnType<typeof findBeamType>; interior: boolean } | null {
  const base = columnElevationSpan(project, coluna).z0;
  let melhor: { beam: Beam; tipo: ReturnType<typeof findBeamType>; interior: boolean; score: number } | null = null;
  for (const e of Object.values(project.elements)) {
    if (!e || !isBeam(e)) continue;
    const tipo = findBeamType(project, e.typeId);
    const span = beamElevationSpan(project, e, tipo);
    if (Math.abs(span.z1 - base) > 0.2) continue;
    const poly = beamPolygon(e, tipo);
    // Ponto na pegada da viga (com a largura) ou muito perto dela: é o apoio do pé do pilar.
    if (!dentroDoPoligono(coluna.at, poly)) continue;
    const a = e.a;
    const b = e.b;
    const L2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1;
    const t = ((coluna.at.x - a.x) * (b.x - a.x) + (coluna.at.y - a.y) * (b.y - a.y)) / L2;
    const interior = t > 0.02 && t < 0.98;
    const score = Math.abs(t - 0.5) + (interior ? 0 : 1);
    if (!melhor || (interior && !melhor.interior) || (interior === melhor.interior && score < melhor.score)) melhor = { beam: e, tipo, interior, score };
  }
  return melhor ? { beam: melhor.beam, tipo: melhor.tipo, interior: melhor.interior } : null;
}

function outrasVigasDoArranque(project: Project, coluna: Column, principal: Beam): { x: number; y: number }[][] {
  const pontos = barrasDoElemento(project, coluna)
    .filter((b) => b.papel === 'arranque')
    .flatMap((b) => b.pontos.map((p) => ({ x: p[0], y: p[1] })));
  if (pontos.length === 0) return [];
  const base = columnElevationSpan(project, coluna).z0;
  const out: { x: number; y: number }[][] = [];
  for (const e of Object.values(project.elements)) {
    if (!e || !isBeam(e) || e === principal) continue;
    const tipo = findBeamType(project, e.typeId);
    if (Math.abs(beamElevationSpan(project, e, tipo).z1 - base) > 0.2) continue;
    const poly = beamPolygon(e, tipo);
    if (pontos.some((q) => dentroDoPoligono(q, poly))) out.push(poly);
  }
  return out;
}

export function fundacaoDoPilar(project: Project, coluna: Column, zBase: number): FundacaoPilar | null {
  const f = fundacoesDoPilar(project, coluna.id)[0];
  if (f) {
    const tipo = footingTypeMap(project)[f.typeId];
    if (!tipo) return null;
    const span = footingElevationSpan(project, f, tipo);
    const ext = extensaoLocal(coluna, zBase, footingPolygon(f, tipo));
    return { z0: span.z0 - zBase, z1: span.z1 - zBase, ...ext, marca: marcaDe(f), tipo: 'fundacao', elementoId: f.id };
  }
  const estaca = apoioEstaca(project, coluna);
  if (estaca) {
    const span = pileElevationSpan(project, estaca.pile);
    const prof = Math.min(0.6, Math.max(0.1, estaca.pile.length));
    const ext = extensaoLocal(coluna, zBase, pilePolygon(estaca.pile, estaca.tipo, 16));
    return { z0: span.z1 - zBase - prof, z1: span.z1 - zBase, ...ext, marca: marcaDe(estaca.pile), tipo: 'estaca', elementoId: estaca.pile.id };
  }
  const viga = apoioViga(project, coluna);
  if (viga) {
    const span = beamElevationSpan(project, viga.beam, viga.tipo);
    // Em nó de vigas o apoio é a união das que recebem alguma barra de arranque, não só a que dá o nome.
    const contornos = [beamPolygon(viga.beam, viga.tipo), ...outrasVigasDoArranque(project, coluna, viga.beam)];
    const ext = extensaoLocal(coluna, zBase, contornos.flat());
    // Apoio sob o pilar: mostra o trecho da viga em volta da seção do pilar (a viga inteira seria um bloco imenso).
    const limite = 0.45;
    const u: [number, number] = [Math.max(ext.u[0], -limite), Math.min(ext.u[1], limite)];
    const v: [number, number] = [Math.max(ext.v[0], -limite), Math.min(ext.v[1], limite)];
    return { z0: span.z0 - zBase, z1: span.z1 - zBase, u, v, marca: marcaDe(viga.beam), tipo: 'viga', elementoId: viga.beam.id };
  }
  void zBase;
  return null;
}

/** Arranques das fundações ligadas ao pilar (vazio quando não há fundação com arranque). `zBase` é a cota do 0 do desenho. */
export function arranquesDoPilar(project: Project, coluna: Column, zBase: number): ArranquePilar[] {
  const proj = quadroPlanta(coluna.at, coluna.rotation, zBase);
  const out: ArranquePilar[] = [];
  const assinatura = (b: { bitolaMm: number; comprimentoM: number; papel: string }): string => `${b.papel}|${b.bitolaMm}|${b.comprimentoM.toFixed(4)}`; // units-ok: chave de cache ou de deduplicação em memória, nunca exibida
  // Fundações ligadas ao pilar e, quando o pilar nasce em viga, as próprias barras de arranque geradas nele.
  const origens: { el: Footing | Column; marca: string }[] = fundacoesDoPilar(project, coluna.id).map((f) => ({ el: f, marca: typeof f.marca === 'string' ? f.marca : '' }));
  const temProprio = barrasDoElemento(project, coluna).some((b) => b.papel === 'arranque');
  if (temProprio) origens.push({ el: coluna, marca: fundacaoDoPilar(project, coluna, zBase)?.marca ?? '' });
  for (const { el, marca } of origens) {
    // Todas as barras de cada posição de arranque (não só a representativa), para o leitor contar cada uma.
    const porAssinatura = new Map<string, PontoLocal[][]>();
    for (const b of barrasDoElemento(project, el)) {
      if (b.papel !== 'arranque') continue;
      const pts = b.pontos.map(proj);
      if (pts.length < 2) continue;
      const k = assinatura(b);
      const l = porAssinatura.get(k);
      if (l) l.push(pts);
      else porAssinatura.set(k, [pts]);
    }
    for (const { posicao, barra } of posicoesComBarrasDoElemento(project, el)) {
      if (posicao.papel !== 'arranque' || !barra) continue;
      const todas = porAssinatura.get(assinatura(barra));
      if (!todas || todas.length === 0) continue;
      const zs = todas[0]!.map((q) => q.z);
      out.push({ posicao, marcaOrigem: marca, barras: todas, z0: Math.min(...zs), z1: Math.max(...zs) });
    }
  }
  return out;
}
