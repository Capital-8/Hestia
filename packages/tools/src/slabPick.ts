import { boxOf, closestOnSegment, dist, intersectSegments, pointInMulti, pointInRing, type Vec2 } from '@hestia/geom';
import { dividirLajePorVigas, isBeam, isSlab, slabsOnLevel, type Beam, type Id, type PainelLajeCalculado, type Project, type ResultadoPaineisLaje, type Slab } from '@hestia/model';
import { formasDoNivel } from './pickShapes.ts';

/** Lajes entre os selecionados. */
export const selectedSlabs = (p: Project, ids: Id[]): Id[] => ids.filter((id) => isSlab(p.elements[id]));

/** Alça de uma laje: vértice (índice do contorno) ou meio de uma aresta (aresta i vai de i a i+1). */
export interface SlabGrip {
  slabId: Id;
  kind: 'vertex' | 'edge';
  index: number;
  at: Vec2;
}

const distToEdge = (q: Vec2, a: Vec2, b: Vec2): number => dist(q, closestOnSegment(q, a, b));

function onBoundary(s: Slab, at: Vec2, tol: number): boolean {
  const rings = [s.boundary, ...s.holes];
  return rings.some((r) => r.some((a, i) => distToEdge(at, a, r[(i + 1) % r.length]!) <= tol));
}

/**
 * Laje sob o cursor: dentro da geometria resolvida (contorno menos furos e aberturas de escada) ou sobre a borda do
 * contorno cru. A mais recente vence.
 * Com `soBorda` (ferramenta de seleção, como no Revit) só a borda conta: clicar dentro da área não seleciona.
 */
export function pickSlabAt(p: Project, levelId: Id, at: Vec2, mpp: number, soBorda = false): Id | null {
  const tol = 4 * mpp;
  const slabs = slabsOnLevel(p, levelId);
  const shape = formasDoNivel(p, levelId, 'laje');
  for (let i = slabs.length - 1; i >= 0; i--) {
    const s = slabs[i]!;
    if (onBoundary(s, at, tol)) return s.id;
    if (soBorda) continue;
    const poly = shape.get(s.id);
    if (poly && pointInMulti(at, poly)) return s.id;
  }
  return null;
}

/** Lajes cujo contorno cabe na janela (esq→dir) ou que a cruzam (dir→esq), como nos pisos. */
export function slabIdsInBox(p: Project, levelId: Id, a: Vec2, b: Vec2): Id[] {
  const box = boxOf([a, b]);
  const crossing = b.x < a.x;
  const inside = (q: Vec2): boolean => q.x >= box.minX && q.x <= box.maxX && q.y >= box.minY && q.y <= box.maxY;
  const corners: Vec2[] = [
    { x: box.minX, y: box.minY },
    { x: box.maxX, y: box.minY },
    { x: box.maxX, y: box.maxY },
    { x: box.minX, y: box.maxY },
  ];
  const hits = (ring: Vec2[]): boolean =>
    ring.some((q, i) => inside(q) || corners.some((c, k) => intersectSegments(q, ring[(i + 1) % ring.length]!, c, corners[(k + 1) % 4]!) !== null));
  return slabsOnLevel(p, levelId)
    .filter((s) => (s.boundary.every(inside) ? true : crossing && hits(s.boundary)))
    .map((s) => s.id);
}

/** Alça sob o cursor entre as lajes selecionadas: vértices têm prioridade sobre o meio das arestas. */
export function slabGripAt(p: Project, ids: Id[], at: Vec2, mpp: number): SlabGrip | null {
  const tol = 9 * mpp;
  const slabs = selectedSlabs(p, ids).map((id) => p.elements[id]).filter(isSlab);
  for (const s of slabs) {
    const i = s.boundary.findIndex((q) => dist(q, at) <= tol);
    if (i >= 0) return { slabId: s.id, kind: 'vertex', index: i, at: s.boundary[i]! };
  }
  for (const s of slabs) {
    const r = s.boundary;
    for (let i = 0; i < r.length; i++) {
      const m = { x: (r[i]!.x + r[(i + 1) % r.length]!.x) / 2, y: (r[i]!.y + r[(i + 1) % r.length]!.y) / 2 };
      if (dist(m, at) <= tol) return { slabId: s.id, kind: 'edge', index: i, at: m };
    }
  }
  return null;
}


/** Há viga no nível? (a opção "Dividir pelas vigas" nasce ligada só quando houver). */
export function temVigasNoNivel(p: Project, levelId: Id): boolean {
  return Object.values(p.elements).some((e) => isBeam(e) && e.levelId === levelId);
}

/** A divisão pelas vigas está ativa: só com vigas no nível e a opção não desligada no projeto/barra. */
export function divisaoPelasVigasAtiva(p: Project, levelId: Id, opcao: boolean | undefined): boolean {
  return opcao !== false && temVigasNoNivel(p, levelId);
}

/** Entrada comum da consulta dos vãos fechados por vigas (o tipo/cota são os da laje que seria criada). */
export interface EntradaVaosVigas {
  levelId: Id;
  typeId: Id;
  heightOffset?: number;
}

/** Retângulo folgado em volta das vigas do nível: é o contorno auxiliar que a divisão usa para fechar os vãos. */
function contornoDosVaos(p: Project, levelId: Id): { boundary: Vec2[]; vigas: Beam[] } | null {
  const vigas = Object.values(p.elements).filter((e): e is Beam => isBeam(e) && e.levelId === levelId);
  if (vigas.length === 0) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const b of vigas) {
    for (const q of [b.a, b.b]) {
      if (q.x < minX) minX = q.x;
      if (q.x > maxX) maxX = q.x;
      if (q.y < minY) minY = q.y;
      if (q.y > maxY) maxY = q.y;
    }
  }
  const m = Math.max(1, Math.max(maxX - minX, maxY - minY) * 0.05);
  const x0 = minX - m, y0 = minY - m, x1 = maxX + m, y1 = maxY + m;
  return {
    vigas,
    boundary: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }],
  };
}

function tocaContornoAuxiliar(ring: readonly Vec2[], boundary: readonly Vec2[], tol = 1e-3): boolean {
  const xs = boundary.map((q) => q.x), ys = boundary.map((q) => q.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  return ring.some((q) => Math.abs(q.x - minX) <= tol || Math.abs(q.x - maxX) <= tol || Math.abs(q.y - minY) <= tol || Math.abs(q.y - maxY) <= tol);
}

export interface ResultadoVaosVigas {
  resultado: ResultadoPaineisLaje;
  /** Painéis inteiramente fechados por vigas (não encostam no contorno auxiliar). */
  fechados: PainelLajeCalculado[];
  /** Contorno auxiliar usado na conta (para reconhecer os fechados). */
  boundary: Vec2[];
}

/**
 * Conta os vãos fechados por vigas do nível uma vez por projeto/opções (a mesma conta de `dividirLajePorVigas`,
 * com um contorno auxiliar em volta das vigas para formar as faces). Não cria elementos.
 */
export function paineisDosVaosFechados(p: Project, entrada: EntradaVaosVigas): ResultadoVaosVigas | null {
  const aux = contornoDosVaos(p, entrada.levelId);
  if (!aux) return null;
  const typeId = p.slabTypes[entrada.typeId] ? entrada.typeId : (Object.keys(p.slabTypes)[0] ?? '');
  const resultado = dividirLajePorVigas(p, {
    boundary: aux.boundary,
    holes: [],
    typeId,
    levelId: entrada.levelId,
    heightOffset: entrada.heightOffset ?? 0,
    dividir: true,
  });
  const fechados = resultado.paineis.filter((painel) => !tocaContornoAuxiliar(painel.boundary, aux.boundary));
  return { resultado, fechados, boundary: aux.boundary };
}

/** Cache do último cálculo dos vãos fechados: mover o cursor só consulta a lista já pronta. */
export class CacheVaosFechados {
  private ultima: { project: Project; chave: string; valor: ResultadoVaosVigas | null } | null = null;

  atualizar(p: Project, entrada: EntradaVaosVigas): ResultadoVaosVigas | null {
    const chave = `${entrada.levelId}|${entrada.typeId}|${entrada.heightOffset ?? 0}`;
    if (this.ultima && this.ultima.project === p && this.ultima.chave === chave) return this.ultima.valor;
    const valor = paineisDosVaosFechados(p, entrada);
    this.ultima = { project: p, chave, valor };
    return valor;
  }

  /** Painel fechado por vigas que contém o ponto; null no vazio, em furo ou fora de vão fechado. */
  em(p: Project, entrada: EntradaVaosVigas, at: Vec2): PainelLajeCalculado | null {
    const r = this.atualizar(p, entrada);
    if (!r) return null;
    for (const painel of r.fechados) {
      const b = boxOf(painel.boundary);
      if (at.x < b.minX || at.x > b.maxX || at.y < b.minY || at.y > b.maxY) continue;
      if (!pointInRing(at, painel.boundary)) continue;
      if (painel.holes.some((h) => pointInRing(at, h))) continue;
      return painel;
    }
    return null;
  }

  limpar(): void { this.ultima = null; }
}
