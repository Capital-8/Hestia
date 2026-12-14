/**
 * Veio variado por tábua no contrato do render: o tampo maciço de uma mesa da biblioteca sai com a MESMA textura e a
 * MESMA cor em todas as tábuas, mas cada tábua com um deslocamento próprio (`textureMapping.offsetMeters`), como no 3D.
 */
import { describe, expect, it } from 'vitest';
import { resolveLevel } from '@hestia/engine';
import { ModelScene } from '@hestia/render';
import { ProjectStore, createEmptyProject, familiaDaBiblioteca, migrateProject, type Project } from '@hestia/model';
import { buildSceneContent } from './sceneExport.ts';
import { carregarNoProjeto } from '../ui/familia/carregarNoProjeto.ts';

function projetoMesa(): Project {
  const s = new ProjectStore(createEmptyProject('veio'));
  const f = familiaDaBiblioteca('fam_gerador_mesa');
  expect(f).toBeDefined();
  const r = carregarNoProjeto(s, f!);
  expect(r.ok, r.ok ? '' : r.erro).toBe(true);
  s.exec({
    type: 'addComponent',
    component: { id: 'mesa1', kind: 'component', familyId: 'fam_gerador_mesa', typeId: null, levelId: 'lv_0', x: 0, y: 1, z: 0, rotation: 0, mirrored: false, values: { L: 2000, P: 1000, acab: 'comp_nogueira', acabPes: 'comp_nogueira', acabSaia: 'comp_nogueira' }, mark: 'mesa1' },
  });
  return migrateProject(JSON.parse(JSON.stringify(s.project)));
}

describe('veio variado no contrato de cena', () => {
  it('as tábuas do tampo maciço têm o mesmo material de catálogo com deslocamentos diferentes', () => {
    const p = projetoMesa();
    const cena = new ModelScene({ instanciar: true });
    cena.update(p, p.levels.map((l) => resolveLevel(p, l.id)), { edges: false, shadows: false, dark: false });
    const c = buildSceneContent(p, cena.scene);
    const grupos = new Set(c.entities.find((e) => e.id === 'mesa1')!.mesh!.groups.map((g) => g.materialId).filter((x): x is string => typeof x === 'string'));
    const variantes = c.materials.filter((m) => grupos.has(m.id) && m.id.startsWith('comp_nogueira~'));
    expect(variantes.length).toBeGreaterThanOrEqual(2);
    const offsets = new Set(variantes.map((m) => JSON.stringify(m.textureMapping?.offsetMeters)));
    expect(offsets.size).toBe(variantes.length);
    expect(new Set(variantes.map((m) => m.color)).size).toBe(1);
    expect(new Set(variantes.map((m) => m.textureMapping?.scaleMeters)).size).toBe(1);
    expect([...grupos].some((id) => id.includes('~veio'))).toBe(false);
  });
});
