/**
 * Diagnóstico do "Anexar topo/base" (temporário, vira teste de regressão no fim): mede o perfil resolvido da parede
 * sob telhados de formas diferentes, a malha (faixas) e o IFC. Não altera o projeto.
 */
import { describe, expect, it } from 'vitest';
import { createEmptyProject, makeRoof, makeSlab, makeWall, ProjectStore, type Project } from '@hestia/model';
import { resolveLevel, wallZRange } from './index.ts';
import { projectIfc } from '../../../apps/web/src/editor/ifcExport.ts';

const DATA = new Date('2026-10-29T00:00:00Z');
const rect = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

function casa(shape: 'gable' | 'hip' | 'shed', dir: { x: number; y: number }, wallExtra: Record<string, unknown> = {}): Project {
  const s = new ProjectStore(createEmptyProject('diagnostico'));
  s.exec({
    type: 'addRoof',
    roof: makeRoof({ id: 'r1', typeId: 'rt_ceramica', levelId: 'lv_0', boundary: rect(-1, -1, 7, 9), shape, slopePercent: 30, dir, heightOffset: 3 }),
  });
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, height: 3, attachTopToRoof: true, ...wallExtra }) });
  return s.project;
}

function relatar(nome: string, p: Project): void {
  const z = wallZRange(p, p.elements.w1 as never);
  const rw = resolveLevel(p, 'lv_0').walls.w1!;
  const topoMalha = Math.max(...rw.layers.flatMap((l) => l.bands.map((b) => rw.baseZ + b.z1)));
  const ifc = projectIfc(p, DATA);
  console.log(`\n[${nome}]`);
  console.log('  z0/height', z.z0, z.height, 'profile', z.profile?.length ?? 0, 'bottom', z.bottomProfile?.length ?? 0);
  console.log('  profile', JSON.stringify(z.profile?.slice(0, 8)));
  console.log('  rw.height', rw.height, 'topoMalha', topoMalha, 'profileTop', rw.profileTop?.length ?? 0, 'seal', rw.profileTopSeal?.length ?? 0);
  console.log('  ifc clipping', (ifc.match(/IFCBOOLEANCLIPPINGRESULT/g) ?? []).length, 'halfspaces', (ifc.match(/IFCPOLYGONALBOUNDEDHALFSPACE/g) ?? []).length);
}

describe('diagnóstico do anexo ao telhado', () => {
  it('2 águas com oitão (empena perpendicular)', () => {
    relatar('gable dir y (empena em x=3)', casa('gable', { x: 0, y: 1 }));
    expect(true).toBe(true);
  });
  it('4 águas (hip)', () => {
    relatar('hip', casa('hip', { x: 0, y: 1 }));
    expect(true).toBe(true);
  });
  it('parede que atravessa duas águas', () => {
    relatar('gable dir y, parede paralela ao beiral', casa('gable', { x: 0, y: 1 }, { a: { x: 0, y: 4 }, b: { x: 6, y: 4 } }));
    expect(true).toBe(true);
  });
  it('parede curva sob o telhado', () => {
    relatar('curva sob gable', casa('gable', { x: 0, y: 1 }, { sag: 0.8 }));
    expect(true).toBe(true);
  });
  it('base anexada a laje inclinada', () => {
    const s = new ProjectStore(createEmptyProject('diagnostico-base'));
    s.exec({ type: 'addSlab', slab: makeSlab({ id: 'sl1', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(-1, -1, 7, 1), slope: { origin: { x: 0, y: 0 }, dir: { x: 1, y: 0 }, percent: 20 } }) });
    s.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, height: 3, attachBottomToFloor: true }) });
    const z = wallZRange(s.project, s.project.elements.w1 as never);
    console.log('\n[base laje inclinada]', JSON.stringify(z));
    expect(z.bottomProfile?.length ?? 0).toBeGreaterThanOrEqual(2);
  });
});
