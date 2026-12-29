import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { migrateProject, ProjectStore, view3dOf, type Project } from '@hestia/model';
import { planViewOf } from './plan/view.ts';

function carregarCena(nome: 'pequena' | 'media' | 'muito-grande'): Project {
  const raw = JSON.parse(gunzipSync(readFileSync(`tests/fixtures/cenas/${nome}.hestia.json.gz`)).toString('utf8'));
  return migrateProject(raw);
}

describe('trocar so a aparencia: zero recalculo de geometria', () => {
  it('planta: trocar perfil de disciplina (halftone/normal) e view3d reaproveita o mesmo PlanView', () => {
    const p0 = carregarCena('pequena');
    const lv0 = p0.levels[0]!.id;
    const v0 = planViewOf(p0, lv0);

    const store = new ProjectStore(p0);
    store.exec({ type: 'setDisciplineProfile', discipline: 'arquitetura', tones: { wall: 'halftone' } });
    const v1 = planViewOf(store.project, lv0);
    expect(v1).toBe(v0);

    const view3d = view3dOf(store.project);
    const p2: Project = { ...store.project, view3d: { ...view3d, style: 'consistentColors' } };
    const v2 = planViewOf(p2, lv0);
    expect(v2).toBe(v0);
  });

  it.each(['pequena', 'media', 'muito-grande'] as const)(
    'paridade: planta apos troca de aparencia coincide com calculo frio (%s)',
    (nome) => {
      const p0 = carregarCena(nome);
      const lv0 = p0.levels[0]!.id;
      const v0 = planViewOf(p0, lv0);
      const store = new ProjectStore(p0);
      store.exec({ type: 'setDisciplineProfile', discipline: 'arquitetura', tones: { wall: 'halftone' } });
      const vRapido = planViewOf(store.project, lv0);
      expect(vRapido.hidden.size).toBe(v0.hidden.size);
      expect(vRapido.outlineWalls.size).toBe(v0.outlineWalls.size);
      expect(vRapido.cutZ).toBeCloseTo(v0.cutZ, 6);
      expect(Object.keys(vRapido.geo.walls).length).toBe(Object.keys(v0.geo.walls).length);
    },
    30_000,
  );
});
