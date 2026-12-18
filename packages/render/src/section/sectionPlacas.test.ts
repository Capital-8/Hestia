import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, type Component, type Project } from '@hestia/model';
import { computeSection } from '@hestia/engine';
import { buildSectionDrawList } from './build.ts';
import { LIGHT } from '../plan/types.ts';
import type { FillOp } from '../plan/types.ts';

function cena(valores: Record<string, string | number> = {}, extra: Partial<Component> = {}): Project {
  const p = createEmptyProject('t');
  const f = structuredClone(familiaDaBiblioteca('fam_inc_placa_saida')!);
  p.componentFamilies = { [f.id]: f };
  p.elements.p1 = {
    id: 'p1', kind: 'component', familyId: f.id, typeId: 'p300', levelId: p.levels[0]!.id,
    order: 1, x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: 'p1', values: valores, ...extra,
  };
  return p;
}

function seccao(p: Project, a = { x: 0, y: 2 }, b = { x: 4, y: 2 }) {
  const section = computeSection(p, { a, b, depth: 2 });
  return buildSectionDrawList({
    project: p, section, viewport: { cx: 1.5, cy: 2.3, zoom: 200, width: 800, height: 600 },
    theme: LIGHT, dark: false, showGrid: false,
  });
}

const caixa = (f: FillOp): number[] => {
  const pts = f.polygons.flat(2);
  return [Math.min(...pts.map((q) => q.x)), Math.min(...pts.map((q) => q.y)), Math.max(...pts.map((q) => q.x)), Math.max(...pts.map((q) => q.y))];
};

describe('face da placa no corte e na elevação', () => {
  it('mostra a face em cores reais na elevação paralela ao plano da placa', () => {
    const r = seccao(cena());
    const fundo = r.fills.find((f) => f.color === '#0b6b3c');
    expect(fundo).toBeDefined();
    expect(r.fills.some((f) => f.color === '#ebe6b4')).toBe(true);
    const b = caixa(fundo!);
    // Piso 0, base 1,80 m e altura 0,150 m: z de 1,80 a 1,95; largura 0,300 m em t (x de 1 a 1,3).
    expect(b[0]!).toBeCloseTo(1, 6);
    expect(b[2]!).toBeCloseTo(1.3, 6);
    expect(b[1]!).toBeCloseTo(1.8, 6);
    expect(b[3]!).toBeCloseTo(1.95, 6);
  });

  it('usa a face de texto e a tecnologia escolhidas (letras vermelhas sobre branco na iluminada)', () => {
    const r = seccao(cena({ tecnologia: 'iluminada', modo: 'texto', conteudo: 'saida_direita' }));
    expect(r.fills.some((f) => f.color === '#f7f4ea')).toBe(true);
    expect(r.fills.some((f) => f.color === '#c62a24')).toBe(true);
  });

  it('corte perpendicular ao plano da placa não rebate a face', () => {
    const r = seccao(cena(), { x: 1.2, y: 0 }, { x: 1.2, y: 4 });
    expect(r.fills.some((f) => f.color === '#0b6b3c')).toBe(false);
  });

  it('bandeira aparece na elevação perpendicular (plano yz)', () => {
    const p = cena({ montagem: 'bandeira' });
    const r = seccao(p, { x: 1.2, y: 0 }, { x: 1.2, y: 4 });
    expect(r.fills.some((f) => f.color === '#0b6b3c')).toBe(true);
  });
});
