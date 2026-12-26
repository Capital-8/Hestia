import { describe, expect, it } from 'vitest';
import { createProject, ProjectStore, type Project } from '@hestia/model';
import { buscarRota, type EntradaLivre } from './buscaDeRota.ts';
import { distanciaAoSegmento } from './espacoDaRota.ts';
import { atravessaDeTraves, noPrisma, pilaresEVigas } from './estruturaDaRota.ts';
import type { V3 } from './rotaPorTuboBase.ts';

/* A busca do flexível: fica dentro da laje, desvia do pilar, passa a viga só de través e passa por cima do tubo que já está lá. */

function cena(extra: { pilar?: boolean; viga?: boolean } = {}): Project {
  const store = new ProjectStore(createProject('busca'));
  const nivel = store.project.levels[0]!.id;
  const tipo = Object.values(store.project.slabTypes).find((t) => t.layers.some((l) => l.function === 'structure'))!;
  store.exec({ type: 'addSlab', slab: { id: 'laje', kind: 'slab', levelId: nivel, typeId: tipo.id, heightOffset: 3, boundary: [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 4 }, { x: 0, y: 4 }], holes: [] } } as never);
  if (extra.pilar) store.exec({ type: 'addColumn', column: { id: 'pilar', kind: 'column', levelId: nivel, typeId: Object.keys(store.project.columnTypes!)[0]!, at: { x: 3, y: 2 }, rotation: 0, height: 3.2 } } as never);
  if (extra.viga) store.exec({ type: 'addBeam', beam: { id: 'viga', kind: 'beam', levelId: nivel, typeId: Object.keys(store.project.beamTypes!)[0]!, a: { x: 3, y: 0 }, b: { x: 3, y: 4 }, zOffset: 3 } } as never);
  return store.project;
}

function pedido(p: Project, raio = 0.0125) {
  const laje = Object.values(p.elements).find((e) => e.id === 'laje')! as { typeId: string; heightOffset: number };
  let z = laje.heightOffset;
  let meio = 0;
  for (const l of p.slabTypes[laje.typeId]!.layers) {
    if (l.function === 'structure') meio = z - l.thickness / 2;
    z -= l.thickness;
  }
  const porta = (x: number, dx: number): EntradaLivre => ({ ligacaoId: 'a', xyz: [x, 2, meio], direcao: [dx, 0, 0] });
  return { levelId: p.levels[0]!.id, de: [porta(0.5, 1)], para: [porta(5.5, -1)], raio, curva: 0.1 };
}

const amostras = (pts: readonly V3[]): V3[] => pts.slice(1).flatMap((b, i) => Array.from({ length: 101 }, (_, k) => pts[i]!.map((v, j) => v + (b[j]! - v) * (k / 100)) as V3));

describe('busca de rota do eletroduto flexível', () => {
  it('sem obstáculo vai reto', () => {
    const p = cena();
    expect(buscarRota(p, pedido(p))!.pontos.every((q) => Math.abs(q[1] - 2) < 1e-6)).toBe(true);
  });

  it('contorna o pilar', () => {
    const p = cena({ pilar: true });
    const pilar = pilaresEVigas(p).pilares[0]!;
    const rota = buscarRota(p, pedido(p))!.pontos;
    expect(amostras(rota).filter((q) => noPrisma(pilar, q[0], q[1], q[2], 0.0125))).toEqual([]);
  });

  it('atravessa a viga de través, nunca ao longo', () => {
    const p = cena({ viga: true });
    const viga = pilaresEVigas(p).vigas[0]!;
    const rota = buscarRota(p, pedido(p))!.pontos;
    const dentro = rota.slice(1).map((b, i) => [rota[i]!, b] as const).filter(([a, b]) => amostras([a, b]).some((q) => noPrisma(viga, ...q)));
    expect(dentro.length).toBeGreaterThan(0);
    expect(dentro.every(([a, b]) => atravessaDeTraves(viga, a, b))).toBe(true);
  });

  it('não encosta no tubo já lançado', () => {
    const p = cena();
    const primeiro = buscarRota(p, pedido(p))!;
    const store = new ProjectStore(p);
    const meio = primeiro.pontos[0]![2];
    const fam = 'fam_eletroduto_corrugado_amarelo';
    store.exec({ type: 'addComponent', component: { id: 'tubo', kind: 'component', levelId: p.levels[0]!.id, familyId: fam, typeId: null, x: 3, y: 0.5, z: meio, rotation: Math.PI / 2, values: { DN: 25, L: 3000 } } } as never);
    const rota = buscarRota(store.project, pedido(store.project))!;
    expect(rota).not.toBeNull();
    const d = Math.min(...amostras(rota.pontos).map((q) => distanciaAoSegmento(...q, [3, 0.5, meio], [3, 3.5, meio])));
    expect(d).toBeGreaterThanOrEqual(0.025);
  });
});
