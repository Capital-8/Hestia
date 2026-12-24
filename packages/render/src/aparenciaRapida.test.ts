import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { migrateProject, ProjectStore, view3dOf, type Project } from '@hestia/model';
import { ModelScene } from './model3d/scene3d.ts';
import { planViewOf } from './plan/view.ts';
import { resolveLevel } from '@hestia/engine';

function carregarCena(nome: 'pequena' | 'media' | 'muito-grande'): Project {
  const raw = JSON.parse(readFileSync(`/mnt/dev/tmp/auditoria-031/cenas/${nome}.hestia.json`, 'utf8'));
  return migrateProject(raw);
}

describe('trocar so a aparencia: zero recalculo de geometria', () => {
  it('3D: trocar toneCategories (halftone/normal), dark e estilo nao remonta nenhum nivel', () => {
    const p = carregarCena('pequena');
    const levels = p.levels.map((l) => resolveLevel(p, l.id));
    const cena = new ModelScene({ semVegetacao: true });
    try {
      cena.update(p, levels, { dark: false, edges: true, shadows: false });
      const spy = vi.spyOn(cena as unknown as { montarNivel: (...args: unknown[]) => unknown }, 'montarNivel');

      // Alternar meio-tom por categoria
      cena.update(p, levels, { dark: false, edges: true, shadows: false, toneCategories: { wall: 'halftone' } });
      expect(spy).toHaveBeenCalledTimes(0);

      // Voltar ao normal
      cena.update(p, levels, { dark: false, edges: true, shadows: false, toneCategories: { wall: 'normal' } });
      expect(spy).toHaveBeenCalledTimes(0);

      // Alternar tema escuro
      cena.update(p, levels, { dark: true, edges: true, shadows: false });
      expect(spy).toHaveBeenCalledTimes(0);

      // Alternar estilo entre sombreado e cores consistentes (sem mudar edges/shadows)
      const v = view3dOf(p);
      const pConsistente: Project = { ...p, view3d: { ...v, style: 'consistentColors', shadows: false, edges: true } };
      cena.update(pConsistente, levels, { dark: true, edges: true, shadows: false });
      expect(spy).toHaveBeenCalledTimes(0);
    } finally {
      cena.dispose();
    }
  });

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
