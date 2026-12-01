import type { SectionResult } from '@hestia/engine';
import type { MultiPolygon } from '@hestia/geom';
import type { Id, Level, Project } from '@hestia/model';

/**
 * Corte provisório da mudança de cota de um nível. O corte exato vem do worker e leva de 0,2 a 1 s; nesse intervalo a tela
 * mostrava o corte ANTERIOR (a linha do nível voltava à cota velha, as paredes presas a ele não mexiam). Aqui o último corte
 * é deformado na hora, só na thread da tela e uma vez por mudança, no mesmo critério do modelo:
 *  - a cota do nível vai para a nova;
 *  - tudo o que está entre o nível de baixo e o nível movido é esticado (parede do pavimento de baixo com o topo preso a ele);
 *  - tudo o que está entre o nível movido e o de cima é comprimido ou esticado (parede com a base nele e o topo preso ao de cima);
 *  - o que está acima do último nível acompanha o deslocamento.
 * É uma aproximação visual: parede de altura fixa no pavimento movido é esticada em vez de transladada, e escadas ficam como
 * estavam. O resultado exato substitui este assim que chega (mesma tela, sem nenhum salto de cota).
 */

export interface LevelElevationChange {
  levelId: Id;
  from: number;
  to: number;
  /** Cota do nível imediatamente abaixo (antes da mudança), ou null. */
  below: number | null;
  /** Cota do nível imediatamente acima (antes da mudança), ou null. */
  above: number | null;
}

/**
 * A única diferença de nível entre os dois projetos é a cota de um nível que não cruza outro? Devolve a mudança, ou null
 * (nada mudou, mudou mais de um nível, ou o nível passou por cima de outro: nesses casos a tela segue com o corte anterior).
 */
export function singleLevelChange(before: Project, after: Project): LevelElevationChange | null {
  if (before.levels === after.levels) return null;
  if (before.levels.length !== after.levels.length) return null;
  let moved: { a: Level; b: Level } | null = null;
  for (let i = 0; i < before.levels.length; i++) {
    const a = before.levels[i]!;
    const b = after.levels[i]!;
    if (a.id !== b.id) return null;
    if (a.elevation === b.elevation) continue;
    if (moved) return null;
    moved = { a, b };
  }
  if (!moved || !Number.isFinite(moved.b.elevation)) return null;
  const from = moved.a.elevation;
  const to = moved.b.elevation;
  let below: number | null = null;
  let above: number | null = null;
  for (const l of before.levels) {
    if (l.id === moved.a.id) continue;
    const z = l.elevation;
    // Passou por cima de outro nível (ou caiu na mesma cota): a ordem dos pavimentos muda e a deformação não vale.
    if (z >= Math.min(from, to) && z <= Math.max(from, to)) return null;
    if (z < from && (below === null || z > below)) below = z;
    if (z > from && (above === null || z < above)) above = z;
  }
  return { levelId: moved.a.id, from, to, below, above };
}

/** Cota antiga → cota nova, contínua e linear por trechos entre os níveis vizinhos (ver o cabeçalho). */
export function levelWarp(c: LevelElevationChange): (z: number) => number {
  const d = c.to - c.from;
  const piso = c.below ?? Math.min(c.from, c.to) - 0.5;
  return (z) => {
    if (z <= piso) return z;
    if (z <= c.from) return piso + ((z - piso) * (c.to - piso)) / (c.from - piso);
    if (c.above === null) return z + d;
    if (z < c.above) return c.to + ((z - c.from) * (c.above - c.to)) / (c.above - c.from);
    return z;
  };
}

const mapMulti = (m: MultiPolygon, f: (z: number) => number): MultiPolygon => m.map((poly) => poly.map((ring) => ring.map((p) => ({ x: p.x, y: f(p.y) }))));

/** Corte com a mudança de cota aplicada (objeto novo; o original não é tocado). */
export function warpSectionForLevelChange(r: SectionResult, c: LevelElevationChange): SectionResult {
  const f = levelWarp(c);
  return {
    ...r,
    zMin: f(r.zMin),
    zMax: f(r.zMax),
    levels: r.levels.map((l) => (l.levelId === c.levelId ? { ...l, z: c.to } : l)),
    cut: r.cut.map((reg) => ({ ...reg, polygons: mapMulti(reg.polygons, f), ...(reg.parts ? { parts: reg.parts.map((p) => ({ ...p, polygons: mapMulti(p.polygons, f) })) } : {}) })),
    silhouette: mapMulti(r.silhouette, f),
    beyond: r.beyond.map((b) => ({ ...b, polygons: mapMulti(b.polygons, f) })),
    // Vão: a caixa mantém o tamanho e acompanha a parede (o desenho das peças é relativo à caixa).
    openings: r.openings.map((o) => {
      const dz = f(o.z0) - o.z0;
      return { ...o, z0: o.z0 + dz, z1: o.z1 + dz, polygons: mapMulti(o.polygons, (z) => z + dz) };
    }),
    membranes: r.membranes.map((m) => ({ ...m, pts: [{ x: m.pts[0].x, y: f(m.pts[0].y) }, { x: m.pts[1].x, y: f(m.pts[1].y) }] })),
    ...(r.roofEdges ? { roofEdges: r.roofEdges.map((e) => ({ ...e, a: { x: e.a.x, y: f(e.a.y) }, b: { x: e.b.x, y: f(e.b.y) } })) } : {}),
  };
}

/**
 * Corte a mostrar enquanto o exato do projeto atual não chegou: o anterior com a mudança de cota aplicada, ou o próprio
 * anterior se a diferença entre os projetos não é só a cota de um nível. Guarda o resultado (mesma identidade
 * enquanto o par não muda, para as caches de desenho não refazerem a lista a cada quadro).
 */
export class CorteProvisorio {
  /** Por corte anterior (cada vista tem o seu): o par de projetos para que a deformação foi calculada e o resultado. */
  private readonly memo = new WeakMap<SectionResult, { projeto: Project; antes: Project; valor: SectionResult }>();
  /** Quantas deformações foram calculadas (diagnóstico e testes). */
  calculos = 0;

  de(corte: SectionResult, antes: Project, projeto: Project): SectionResult {
    const u = this.memo.get(corte);
    if (u && u.projeto === projeto && u.antes === antes) return u.valor;
    const mudanca = singleLevelChange(antes, projeto);
    let valor = corte;
    if (mudanca) {
      this.calculos++;
      valor = warpSectionForLevelChange(corte, mudanca);
    }
    this.memo.set(corte, { projeto, antes, valor });
    return valor;
  }
}
