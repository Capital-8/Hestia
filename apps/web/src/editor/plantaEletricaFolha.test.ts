import { createEmptyProject, familiaDaBiblioteca, makePlanView, makeWall, type Component } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { caixaDaPlantaEletrica, ehPlantaEletrica, ESCALA_PLANTA_ELETRICA } from './plantaEletricaFolha.ts';

/* A planta elétrica automática sai em 1:50, recortada na casa e no que tem instalação. */

describe('enquadramento da planta elétrica', () => {
  const p = createEmptyProject('t');
  p.componentFamilies = { fam_luz_plafon: structuredClone(familiaDaBiblioteca('fam_luz_plafon')!) };
  p.elements.w = makeWall({ id: 'w', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, locationLine: 'finishInterior' }) as typeof p.elements[string];
  p.elements.l = { id: 'l', kind: 'component', familyId: 'fam_luz_plafon', typeId: null, levelId: 'lv_0', order: 1, x: 2, y: 3, z: 0, rotation: 0, mirrored: false, mark: 'l' } as Component;
  p.planViews = [makePlanView({ id: 'pv_el', levelId: 'lv_0', name: 'E', discipline: 'eletrico' })];

  it('reconhece a planta elétrica e pede 1:50', () => {
    expect(ehPlantaEletrica(p, { kind: 'plan', planId: 'pv_el', levelId: 'lv_0' })).toBe(true);
    expect(ehPlantaEletrica(p, { kind: 'plan', levelId: 'lv_0' })).toBe(false);
    expect(ESCALA_PLANTA_ELETRICA).toBe(50);
  });

  it('a caixa cobre paredes e pontos elétricos com folga pequena; sem nada, não há caixa', () => {
    expect(caixaDaPlantaEletrica(p, 'lv_0')).toEqual({ minX: -0.4, minY: -0.4, maxX: 4.4, maxY: 3.4 });
    expect(caixaDaPlantaEletrica(p, 'lv_1')).toBeNull();
  });
});
