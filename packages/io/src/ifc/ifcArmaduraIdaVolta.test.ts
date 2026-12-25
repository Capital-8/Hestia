import { describe, expect, it } from 'vitest';
import { projetoTodosOsElementos } from '../../../../scripts/ifc-quality/fixture-todos.ts';
import { exportIfc } from './ifcExport.ts';
import { importIfc } from '../ifcImport/index.ts';
import type { IfcGeometry } from './ifcTypes.ts';
import type { ArmaduraDef, Beam, Column, Footing, Pile, Slab } from '@hestia/model';

function canonico(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonico);
  if (ArrayBuffer.isView(v)) return Array.from(v as unknown as ArrayLike<unknown>).map(canonico);
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v as Record<string, unknown>).sort()) {
      const x = (v as Record<string, unknown>)[k];
      if (x !== undefined) out[k] = canonico(x);
    }
    return out;
  }
  return v;
}

function canonicoElemento(v: unknown): unknown {
  const c = canonico(v) as Record<string, unknown>;
  if (c?.kind === 'generic' && c.mesh && typeof c.mesh === 'object') {
    const mesh = c.mesh as { positions?: number[]; indices?: number[] };
    const positions = mesh.positions ?? [];
    const indices = mesh.indices ?? [];
    const tris: string[] = [];
    for (let i = 0; i + 2 < indices.length; i += 3) {
      const tri = [indices[i]!, indices[i + 1]!, indices[i + 2]!]
        .map((k) => [positions[k * 3], positions[k * 3 + 1], positions[k * 3 + 2]].join(','))
        .sort();
      tris.push(tri.join('|'));
    }
    c.mesh = { triangles: tris.sort() };
  }
  return c;
}

const TS = '2026-01-01T00:00:00';
const VAZIA: IfcGeometry = { walls: [], openings: [], floors: [], slabs: [], roofs: [], stairs: [] };

const REGRAS: ArmaduraDef[] = [
  { papel: 'longitudinal', face: 'inferior', bitolaMm: 16, quantidade: 4, ganchoInicio: 90, ganchoFim: 90 },
  { papel: 'estribo', bitolaMm: 8, espacamentoCm: 12, zonas: [{ de: 0, ate: 1.2, espacamentoCm: 8 }] },
];

function projetoComArmadura() {
  const p = projetoTodosOsElementos();
  const col = Object.values(p.elements).find((e): e is Column => e.kind === 'column')!;
  const beam = Object.values(p.elements).find((e): e is Beam => e.kind === 'beam')!;
  const foot = Object.values(p.elements).find((e): e is Footing => e.kind === 'footing')!;
  const pile = Object.values(p.elements).find((e): e is Pile => e.kind === 'pile')!;
  const slab = Object.values(p.elements).find((e): e is Slab => e.kind === 'slab')!;

  p.columnTypes = { ...p.columnTypes, [col.typeId]: { ...p.columnTypes![col.typeId]!, armadura: structuredClone(REGRAS), recobrimentoMm: 30 } };
  p.beamTypes = { ...p.beamTypes, [beam.typeId]: { ...p.beamTypes![beam.typeId]!, armadura: structuredClone(REGRAS), recobrimentoMm: 35 } };
  p.footingTypes = { ...p.footingTypes, [foot.typeId]: { ...p.footingTypes![foot.typeId]!, armadura: structuredClone(REGRAS) } };
  p.pileTypes = {
    ...(p.pileTypes ?? {}),
    [pile.typeId]: { id: pile.typeId, name: 'Estaca própria', code: 'E-P', description: '', radiusM: 0.2, materialId: 'mat_concreto', armadura: structuredClone(REGRAS), recobrimentoMm: 40 },
  };

  p.elements[col.id] = { ...col, armadura: structuredClone(REGRAS), armaduraPosicoes: { 'long:16:4': 4 }, marca: 'P1', marcaFixa: true } as Column;
  p.elements[beam.id] = { ...beam, armadura: structuredClone(REGRAS), armaduraPosicoes: { 'estribo:8:12': 2 }, marca: 'V1', marcaFixa: true } as Beam;
  p.elements[foot.id] = { ...foot, armadura: structuredClone(REGRAS), armaduraPosicoes: { 'malha:10:15': 1 }, marca: 'S1', marcaFixa: true } as Footing;
  p.elements[pile.id] = { ...pile, armadura: structuredClone(REGRAS), armaduraPosicoes: { 'long:16:4': 7 }, marca: 'E1', marcaFixa: true, recobrimentoMm: 45, estrutural: true } as Pile;
  p.elements[slab.id] = {
    ...slab,
    armadura: structuredClone(REGRAS),
    armaduraPosicoes: { 'malha:10:15': 9 },
    marca: 'L1',
    marcaFixa: true,
    armadurasApoio: [{ apoio: 'borda', lado: 'inicio', comprimentoM: 0.8, negativa: { quantidade: 4, bitolaMm: 10, espacamentoCm: 15 } } as unknown as NonNullable<Slab['armadurasApoio']>[number]],
    armaduraBalanco: { quantidade: 5, bitolaMm: 10, espacamentoCm: 15, dentroPainelM: 1.2, dobraPontaM: 0.15 } as unknown as Slab['armaduraBalanco'],
  } as Slab;
  return p;
}

describe('armadura no IFC: elemento e tipo', () => {
  it('ida e volta preserva regras do tipo, armadura e posições do elemento, apoio, balanço e marca', () => {
    const original = projetoComArmadura();
    const texto = exportIfc(original, VAZIA, { timestamp: TS });
    const { project: voltou } = importIfc(texto);

    for (const key of ['columnTypes', 'beamTypes', 'footingTypes', 'pileTypes'] as const) {
      const mapa = original[key]!;
      for (const [id, tipo] of Object.entries(mapa)) {
        expect((voltou[key] as unknown as Record<string, typeof tipo>)[id], `${key}.${id}`).toEqual(tipo);
        expect((voltou[key] as unknown as Record<string, typeof tipo>)[id]?.armadura, `${key}.${id} armadura`).toEqual(tipo.armadura);
      }
    }
    for (const id of Object.keys(original.elements)) {
      const a = original.elements[id] as unknown as Record<string, unknown>;
      const b = voltou.elements[id] as unknown as Record<string, unknown>;
      expect(canonicoElemento(b), `elemento ${id}`).toEqual(canonicoElemento(a));
      expect(b.armadura, `${id} armadura`).toEqual(a.armadura);
      expect(b.armaduraPosicoes, `${id} posições`).toEqual(a.armaduraPosicoes);
      expect(b.marca, `${id} marca`).toEqual(a.marca);
      if ('armadurasApoio' in a) expect(b.armadurasApoio, `${id} apoio`).toEqual(a.armadurasApoio);
      if ('armaduraBalanco' in a) expect(b.armaduraBalanco, `${id} balanço`).toEqual(a.armaduraBalanco);
    }
    const slabVolta = Object.values(voltou.elements).find((e) => e.kind === 'slab') as Slab;
    expect(slabVolta.armadurasApoio).toBeDefined();
    expect(slabVolta.armaduraBalanco).toBeDefined();
    expect(slabVolta.marca).toBe('L1');
    expect(slabVolta.armaduraPosicoes).toEqual({ 'malha:10:15': 9 });
  });
});
