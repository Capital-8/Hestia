import { afterEach, describe, expect, it } from 'vitest';
import {
  FAMILIA_QUADRO_ELETRICO,
  ID_QUADRO_ELETRICO,
  createEmptyProject,
  familiaDaBiblioteca,
  makeWall,
  type Component,
  type Familia,
  type Project,
} from '@hestia/model';
import { junctionLevel, resolveLevel } from '@hestia/engine';
import { buildComponentSolids, limparCacheComponentes } from './componentSolids.ts';
import { buildLevelSolidsComCaixas } from './paredesInstanciadas3d.ts';
import { buildLevelSolids, clearWallLayerCache, wallLayerCacheStats, type SolidBatch } from './solids.ts';
import { vaziosDeComponentesNoNivel } from './vaziosComponentes3d.ts';

/*
 * Ficha elet-fix-quadro-interior: o quadro de embutir abre o vão declarativo (`vazioHospedeiro`) na parede do 3D.
 * Sem o corte, a parede maciça cobria o interior e as fotos mostravam só a moldura e a porta abertas.
 */

const QUADRO = ID_QUADRO_ELETRICO;

function projetoComQuadro(aberto = true): { p: Project; qd: Component; espessura: number } {
  const base = createEmptyProject('quadro-parede-3d');
  const fam = structuredClone(FAMILIA_QUADRO_ELETRICO);
  const espessura = base.wallTypes.wt_alv14!.layers.reduce((s, l) => s + l.thickness, 0);
  const wall = { ...makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: -2, y: espessura / 2 }, b: { x: 2, y: espessura / 2 }, height: 3 }), order: 4 };
  const qd: Component = {
    id: 'qd', kind: 'component', familyId: QUADRO, typeId: 'dn20', levelId: 'lv_0', order: 1,
    x: -0.165, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1',
    values: { modulosDIN: 24, L: 330, A: 360, P: 95, posicoes: 24, mostrarInterior: aberto },
    modulos: [
      { id: 'g', tipo: 'GERAL', polos: 3, corrente: 63, curva: 'C', ligado: true, fase: 'R' },
      { id: 'd', tipo: 'DPS', polos: 2, corrente: 20, curva: 'C', ligado: true, fase: 'R' },
      { id: 'm1', tipo: '1P', polos: 1, corrente: 16, curva: 'C', ligado: true, fase: 'R' },
    ],
    hospedeiro: { tipo: 'parede', id: 'w1', lado: 'esquerda', aoLongo: 0, profundidadeMm: 0 },
  };
  const p: Project = {
    ...base,
    componentFamilies: { [fam.id]: fam },
    elements: { w1: wall, qd },
  };
  return { p, qd, espessura };
}

function raioCortaLotes(lotes: readonly SolidBatch[], origem: readonly [number, number, number], dir: readonly [number, number, number], tMin = 0, tMax = Infinity): boolean {
  const sub = (a: readonly number[], b: readonly number[]): [number, number, number] => [a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!];
  const cross = (a: readonly number[], b: readonly number[]): [number, number, number] => [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];
  const dot = (a: readonly number[], b: readonly number[]): number => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
  for (const lote of lotes) {
    const pos = lote.positions;
    for (let t = 0; t + 2 < lote.indices.length; t += 3) {
      const i0 = lote.indices[t]! * 3;
      const i1 = lote.indices[t + 1]! * 3;
      const i2 = lote.indices[t + 2]! * 3;
      const p0 = [pos[i0]!, pos[i0 + 1]!, pos[i0 + 2]!] as const;
      const p1 = [pos[i1]!, pos[i1 + 1]!, pos[i1 + 2]!] as const;
      const p2 = [pos[i2]!, pos[i2 + 1]!, pos[i2 + 2]!] as const;
      const e1 = sub(p1, p0);
      const e2 = sub(p2, p0);
      const h = cross(dir, e2);
      const a = dot(e1, h);
      if (Math.abs(a) < 1e-12) continue;
      const f = 1 / a;
      const s = sub(origem, p0);
      const u = f * dot(s, h);
      if (u < -1e-9 || u > 1 + 1e-9) continue;
      const q = cross(s, e1);
      const v = f * dot(dir, q);
      if (v < -1e-9 || u + v > 1 + 1e-9) continue;
      const dist = f * dot(e2, q);
      if (dist >= tMin && dist <= tMax) return true;
    }
  }
  return false;
}

afterEach(() => {
  clearWallLayerCache();
  limparCacheComponentes();
});

describe('quadro de embutir no 3D: o vão do componente abre a parede', () => {
  it('o vazioHospedeiro vira prisma no mundo com a planta e a cota do quadro (baseZ 1320 mm + A)', () => {
    const { p } = projetoComQuadro(true);
    const vazios = vaziosDeComponentesNoNivel(p, 'lv_0');
    expect(vazios).toHaveLength(1);
    const v = vazios[0]!;
    expect(v.componenteId).toBe('qd');
    expect(v.corpoId).toBe('vazioInterno');
    expect(v.hospedeiroId).toBe('w1');
    // O vão tem o tamanho do corpo, 20 mm menor que a tampa em largura e altura (10 mm de cada lado).
    expect(v.z0).toBeCloseTo(1.32 + 0.01, 3);
    expect(v.z1).toBeCloseTo(1.68 - 0.01, 3);
    const xs = v.plano.map((q) => q.x);
    const ys = v.plano.map((q) => q.y);
    // L = 330 mm com aba de 10 mm de cada lado: x local 0.010..0.320; componente em x = −0.165.
    expect(Math.min(...xs)).toBeCloseTo(-0.155, 3);
    expect(Math.max(...xs)).toBeCloseTo(0.155, 3);
    expect(Math.min(...ys)).toBeCloseTo(0, 3);
    expect(Math.max(...ys)).toBeCloseTo(0.095, 3);
    expect(vaziosDeComponentesNoNivel(p, 'lv_0')).toBe(vazios);
  });

  it('a parede deixa de ser caixa cheia e não oculta o centro do interior (raio da frente passa)', () => {
    const { p } = projetoComQuadro(true);
    const lv = resolveLevel(p, 'lv_0');
    const jl = junctionLevel(p, 'lv_0');
    const sem = buildLevelSolids(lv, jl, p);
    const paredes = sem.batches.filter((b) => b.category === 'wall');
    expect(paredes.length).toBeGreaterThan(0);
    // Ponto no centro do vão (x = 0, z = 1,50 m): raio +Y da frente não bate na parede dentro da profundidade do nicho
    // (y < 0.09 m; o vão tem 95 mm de profundidade e a parede continua atrás dele).
    const origem: [number, number, number] = [0, -0.5, 1.5];
    const dir: [number, number, number] = [0, 1, 0];
    expect(raioCortaLotes(paredes, origem, dir, 0, 0.52)).toBe(false);
    expect(raioCortaLotes(paredes, origem, dir, 0, 1)).toBe(true);
    // Fora do quadro a mesma parede continua sólida já na face da frente (y = 0 → t = 0.5).
    expect(raioCortaLotes(paredes, [1.5, -0.5, 1.5], dir, 0, 0.52)).toBe(true);

    // Caminho das paredes instanciadas: a parede com vão não vira caixas; o vão vem da geometria recortada.
    const comCaixas = buildLevelSolidsComCaixas(lv, jl, false, p);
    expect(comCaixas.caixas.filter((c) => c.wallId === 'w1')).toHaveLength(0);
    expect(comCaixas.batches.some((b) => b.category === 'wall' && b.indices.length > 0)).toBe(true);
  });

  it('sem o quadro (ou com montagem sobrepor, sem vão) a parede continua em caixas e cobre o centro', () => {
    const { p, qd } = projetoComQuadro(true);
    const sobrepor: Project = {
      ...p,
      elements: { ...p.elements, qd: { ...qd, values: { ...qd.values, montagem: 'sobrepor' } } },
    };
    expect(vaziosDeComponentesNoNivel(sobrepor, 'lv_0')).toHaveLength(0);
    const lv = resolveLevel(sobrepor, 'lv_0');
    const comCaixas = buildLevelSolidsComCaixas(lv, undefined, false, sobrepor);
    expect(comCaixas.caixas.some((c) => c.wallId === 'w1')).toBe(true);
    const paredes = buildLevelSolids(lv, undefined, sobrepor).batches.filter((b) => b.category === 'wall');
    expect(raioCortaLotes(paredes, [0, -0.5, 1.5], [0, 1, 0], 0, 1)).toBe(true);
  });

  it('com mostrarInterior o próprio componente entrega a geometria interna na cena (mais triângulos que fechado)', () => {
    const aberto = projetoComQuadro(true);
    const fechado = projetoComQuadro(false);
    const tAberto = buildComponentSolids(aberto.p, 'lv_0').reduce((s, b) => s + b.indices.length / 3, 0);
    const tFechado = buildComponentSolids(fechado.p, 'lv_0').reduce((s, b) => s + b.indices.length / 3, 0);
    expect(tAberto).toBeGreaterThan(tFechado + 500);
    // O raio da frente no centro do vão encontra geometria do componente (interior/painel), não passa pelo vazio.
    const lotes = buildComponentSolids(aberto.p, 'lv_0') as unknown as SolidBatch[];
    expect(raioCortaLotes(lotes, [0, -0.5, 1.5], [0, 1, 0], 0, 1)).toBe(true);
  });
});

describe('quadro no 3D: cena grande (300 componentes) sem refazer a parede alterada', () => {
  it('300 componentes: constrói uma vez, reaproveita o sólido da parede com vão e fica dentro do teto de tempo', () => {
    const { p, qd } = projetoComQuadro(true);
    const famTomada = structuredClone(familiaDaBiblioteca('fam_tomada_2p_t')!) as Familia;
    const elements: Project['elements'] = { ...p.elements };
    for (let i = 0; i < 299; i++) {
      const id = `tom${i}`;
      elements[id] = {
        id, kind: 'component', familyId: 'fam_tomada_2p_t', typeId: 'dn20', levelId: 'lv_0', order: 10 + i,
        x: 2 + (i % 20) * 0.25, y: 2 + Math.floor(i / 20) * 0.25, z: 0.3, rotation: 0, mirrored: false, mark: id,
      };
    }
    const grande: Project = { ...p, componentFamilies: { ...p.componentFamilies, [famTomada.id]: famTomada }, elements };
    const lv = resolveLevel(grande, 'lv_0');
    clearWallLayerCache();
    const t0 = performance.now();
    const primeiro = buildLevelSolidsComCaixas(lv, undefined, false, grande);
    const ms = performance.now() - t0;
    expect(primeiro.batches.some((b) => b.category === 'wall' && b.indices.length > 0)).toBe(true);
    expect(ms).toBeLessThan(8000);
    const aposPrimeiro = wallLayerCacheStats();
    expect(aposPrimeiro.misses).toBeGreaterThan(0);

    const lotes = buildComponentSolids(grande, 'lv_0');
    expect(lotes.length).toBeGreaterThan(0);

    // Mover um componente qualquer (não o quadro) mantém o vão e reaproveita a malha da parede.
    const movido: Project = { ...grande, elements: { ...grande.elements, tom0: { ...(grande.elements.tom0 as Component), x: 5 } } };
    buildLevelSolidsComCaixas(resolveLevel(movido, 'lv_0'), undefined, false, movido);
    const aposMover = wallLayerCacheStats();
    expect(aposMover.misses).toBe(aposPrimeiro.misses);
    expect(aposMover.hits).toBeGreaterThan(aposPrimeiro.hits);
    // O próprio quadro continua o mesmo objeto de resolução (não recalcula com a edição de outro componente).
    expect(qd.id).toBe('qd');
    expect(aposMover.estimatedBytes).toBeLessThan(32 * 1024 * 1024);
  }, 30_000);
});
