import { createEmptyProject, makeWall, type Project } from '@hestia/model';
import { multiArea } from '@hestia/geom';
import { computeEnds, joinStatus } from './joins.ts';
import { levelFrames, resolveLevel } from './resolve.ts';

/**
 * Cenas de referência para conferir que as estruturas de vizinhança (grade) não mudam o resultado da resolução:
 * a mesma cena, resolvida antes e depois, dá o mesmo resumo (pontas, situação das junções e áreas das camadas).
 */

/** Prédio em malha: `n x m` salas de 4 x 3 m que dividem paredes (cantos, T, pontas coincidentes), mais diagonais, arcos e paredes soltas. */
export function cenaEmMalha(colunas: number, linhas: number): Project {
  const base = createEmptyProject('Malha');
  const elements = { ...base.elements };
  let ordem = 0;
  const add = (id: string, a: { x: number; y: number }, b: { x: number; y: number }, extra: Record<string, unknown> = {}): void => {
    const w = makeWall({ id, typeId: ordem % 3 === 0 ? 'wt_ext19' : 'wt_alv14', levelId: 'lv_0', a, b, ...extra });
    elements[id] = { ...w, order: ordem++ } as never;
  };
  for (let i = 0; i <= colunas; i++) for (let j = 0; j < linhas; j++) add(`v${i}_${j}`, { x: i * 4, y: j * 3 }, { x: i * 4, y: j * 3 + 3 });
  for (let j = 0; j <= linhas; j++) for (let i = 0; i < colunas; i++) add(`h${i}_${j}`, { x: i * 4, y: j * 3 }, { x: i * 4 + 4, y: j * 3 });
  // Ponta que cai no meio de outra parede (T), diagonal e arco.
  add('t0', { x: -3, y: 1.5 }, { x: 0, y: 1.5 });
  add('d0', { x: colunas * 4 + 1, y: 0 }, { x: colunas * 4 + 4, y: 3 });
  add('a0', { x: colunas * 4 + 6, y: 0 }, { x: colunas * 4 + 10, y: 0 }, { sag: 1 });
  // Paredes soltas bem afastadas.
  for (let k = 0; k < 20; k++) add(`s${k}`, { x: -20 - (k % 5) * 4, y: 40 + Math.floor(k / 5) * 3 }, { x: -17 - (k % 5) * 4, y: 40 + Math.floor(k / 5) * 3 });
  return { ...base, elements };
}

const r6 = (n: number): number => Math.round(n * 1e6) / 1e6;

/** Resumo comparável da resolução: pontas, situação das junções e áreas por camada. */
export function resumoDaResolucao(p: Project, levelId = 'lv_0'): unknown {
  const frames = levelFrames(p, levelId);
  const ends = computeEnds(frames, p.settings?.joinTolerance);
  const pontas = [...ends.entries()].map(([id, e]) => [id, JSON.parse(JSON.stringify(e, (_k, v) => (typeof v === 'number' ? r6(v) : v)))]);
  const status = frames.map((f) => [f.wall.id, joinStatus(frames, f.wall.id, 'a', p.settings?.joinTolerance), joinStatus(frames, f.wall.id, 'b', p.settings?.joinTolerance)]);
  const nivel = resolveLevel(p, levelId, new Map());
  const camadas = Object.entries(nivel.walls).map(([id, w]) => [id, w.layers.map((l) => r6(multiArea(l.fragment)))]);
  const silhuetas = nivel.clusters.map((c) => r6(multiArea(c.silhouette))).sort((a, b) => a - b);
  return { pontas, status, camadas, silhuetas };
}
