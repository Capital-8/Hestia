import { funcaoDaCamada, type ResolvedWall } from '@hestia/engine';
import { pointInPolygon, type MultiPolygon, type Polygon, type Vec2 } from '@hestia/geom';
import type { Id, LayerFunction, PenLayered, Project } from '@hestia/model';
import type { PenEspessuras } from './penas.ts';
import type { Espessura } from './types.ts';

/*
 * Penas por função: qual camada (elemento e função) está em cada polígono do corte unido por material, e qual linha ele leva.
 * A união não muda; as peças de origem dizem a função e são casadas com o polígono final por um ponto interno de cada um.
 */

export interface PecaDeCamada { el: PenLayered; funcao: LayerFunction; poly: Polygon }

/** Um ponto dentro do polígono (fora dos furos): meio do primeiro trecho de uma linha horizontal entre as duas menores cotas. */
function pontoInterno(poly: Polygon): Vec2 | undefined {
  let y0 = Infinity;
  let y1 = Infinity;
  for (const { y } of poly[0] ?? []) {
    if (y < y0 - 1e-9) { y1 = y0; y0 = y; } else if (y > y0 + 1e-9 && y < y1) y1 = y;
  }
  if (!Number.isFinite(y1)) return undefined;
  const y = (y0 + y1) / 2;
  const xs: number[] = [];
  for (const ring of poly) for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    if ((a.y > y) !== (b.y > y)) xs.push(a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y));
  }
  xs.sort((m, n) => m - n);
  return xs.length >= 2 ? { x: (xs[0]! + xs[1]!) / 2, y } : undefined;
}

interface Caixa { minX: number; maxX: number; minY: number; maxY: number }
function caixa(poly: Polygon): Caixa {
  const c = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
  for (const q of poly[0] ?? []) { c.minX = Math.min(c.minX, q.x); c.maxX = Math.max(c.maxX, q.x); c.minY = Math.min(c.minY, q.y); c.maxY = Math.max(c.maxY, q.y); }
  return c;
}
const dentro = (p: Vec2, c: Caixa, poly: Polygon): boolean => p.x >= c.minX && p.x <= c.maxX && p.y >= c.minY && p.y <= c.maxY && pointInPolygon(p, poly);

/** Para cada polígono de `polygons`, as peças que caem nele. */
export function pecasPorPoligono(polygons: MultiPolygon, pecas: readonly PecaDeCamada[]): PecaDeCamada[][] {
  const dados = pecas.map((q) => ({ q, c: caixa(q.poly), p: pontoInterno(q.poly) }));
  return polygons.map((poly) => {
    const c = caixa(poly);
    const p = pontoInterno(poly);
    return dados.filter((d) => (d.p && dentro(d.p, c, poly)) || (p && dentro(p, d.c, d.q.poly))).map((d) => d.q);
  });
}

/**
 * Peso de uma linha para comparar e ordenar, em milésimos de mm. Penas iguais têm de empatar (a ordem de desenho não muda
 * com diferenças de milionésimos, com que a conferência na folha marca cada linha da tabela).
 */
export const pesoDaLinha = (s: { papel?: { mm: number } | undefined }): number => Math.round((s.papel?.mm ?? 0) * 1000);

/** A linha mais grossa entre as camadas presentes (polígono que junta duas funções). Sem tabela ou sem peça, `undefined`. */
export function linhaDaCamada(pen: PenEspessuras | undefined, pecas: readonly PecaDeCamada[]): { key: `${PenLayered}.layer.${LayerFunction}`; linha: Espessura } | undefined {
  if (!pen) return undefined;
  let melhor: { key: `${PenLayered}.layer.${LayerFunction}`; linha: Espessura } | undefined;
  for (const q of pecas) {
    const key = `${q.el}.layer.${q.funcao}` as const;
    const linha = pen[key];
    if (!melhor || pesoDaLinha(linha) > pesoDaLinha(melhor.linha)) melhor = { key, linha };
  }
  return melhor;
}

/** Guardado por geometria (os polígonos da região) e por projeto: o zoom e o movimento do mouse não recalculam. */
const porRegiao = new WeakMap<MultiPolygon, { p: Project; out: PecaDeCamada[][] }>();

/** Camadas de parede que caem em cada polígono da região de um material (planta). */
export function camadasDaRegiao(p: Project, walls: Readonly<Record<Id, ResolvedWall>>, wallIds: readonly Id[], materialId: Id, polygons: MultiPolygon): PecaDeCamada[][] {
  const guardado = porRegiao.get(polygons);
  if (guardado?.p === p) return guardado.out;
  const pecas: PecaDeCamada[] = [];
  for (const id of wallIds) for (const l of walls[id]?.layers ?? []) {
    if (l.materialId !== materialId) continue;
    const funcao = funcaoDaCamada(p, id, l.layerIndex);
    if (funcao) for (const poly of l.cut) pecas.push({ el: 'wall', funcao, poly });
  }
  const out = pecasPorPoligono(polygons, pecas);
  porRegiao.set(polygons, { p, out });
  return out;
}
