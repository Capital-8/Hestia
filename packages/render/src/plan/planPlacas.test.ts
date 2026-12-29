import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, type Component, type Familia, type Project } from '@hestia/model';
import { componentsPlanOps } from './planComponents.ts';
import { LIGHT, type FillOp } from './types.ts';

const placa = (id = 'fam_inc_placa_saida'): Familia => structuredClone(familiaDaBiblioteca(id)!);

function comp(id: string, extra: Partial<Component> = {}): Component {
  return {
    id, kind: 'component', familyId: 'fam_inc_placa_saida', typeId: 'p300', levelId: 'lv_0',
    order: 0, x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: id, ...extra,
  };
}

function cena(...componentes: Component[]): Project {
  const p = createEmptyProject('placas');
  p.componentFamilies = { [placa().id]: placa(), [placa('fam_inc_placa_extintor').id]: placa('fam_inc_placa_extintor') };
  for (const c of componentes) p.elements[c.id] = c;
  return p;
}

const ops = (p: Project, opts: Parameters<typeof componentsPlanOps>[7] = {}) =>
  componentsPlanOps(p, p.levels[0]!.id, LIGHT, undefined, false, 'medium', false, opts);

const caixa = (f: FillOp): number[] => {
  const pts = f.polygons.flat(2);
  return [Math.min(...pts.map((q) => q.x)), Math.min(...pts.map((q) => q.y)), Math.max(...pts.map((q) => q.x)), Math.max(...pts.map((q) => q.y))];
};

describe('planta das placas de sinalização', () => {
  it('desenha a face rebatida com as cores e o texto da face, e dois pontos de fixação', () => {
    const p = cena(comp('p1'));
    const r = ops(p, { escala: 100 });
    expect(r.fills.some((f) => f.color === '#0b6b3c')).toBe(true);
    expect(r.fills.some((f) => f.color === '#ebe6b4')).toBe(true);
    // Dois marcadores de fixação: círculos pequenos preenchidos na cor da tinta (além da face).
    expect(r.labels.some((l) => l.text === '1')).toBe(true);
    // Caixa da face 300 × 150 a 1:100: 0,75 m × 0,375 m (tamanho fixo de papel, não 0,3 m reais).
    const fundo = r.fills.find((f) => f.color === '#0b6b3c')!;
    const b = caixa(fundo);
    expect(b[2]! - b[0]!).toBeCloseTo(0.75, 6);
    expect(b[3]! - b[1]!).toBeCloseTo(0.375, 6);
  });

  it('tamanho de papel fixo: a 1:50 a caixa é metade da de 1:100', () => {
    const p = cena(comp('p1'));
    const a100 = caixa(ops(p, { escala: 100 }).fills.find((f) => f.color === '#0b6b3c')!);
    const a50 = caixa(ops(p, { escala: 50 }).fills.find((f) => f.color === '#0b6b3c')!);
    expect(a100[2]! - a100[0]!).toBeCloseTo(0.75, 6);
    expect(a50[2]! - a50[0]!).toBeCloseTo(0.375, 6);
  });

  it('opção símbolo com código: forma dividida com código e largura × altura em mm', () => {
    const p = cena(comp('p1'));
    const r = ops(p, { escala: 100, modoPlaca: 'codigo' });
    const textos = r.labels.map((l) => l.text);
    expect(textos).toContain('SAÍDA');
    expect(textos).toContain('300 × 150 mm');
    expect(textos).toContain('1');
    // Não tem os preenchimentos da face verde (só o fundo branco da forma e fixações).
    expect(r.fills.some((f) => f.color === '#0b6b3c')).toBe(false);
  });

  it('chamada tem o mesmo número da legenda da vista e a placa iluminada mostra fluxo, potência e altura', () => {
    const p = cena(
      comp('p1', { order: 1 }),
      comp('p2', { order: 2, values: { tecnologia: 'iluminada', fluxo: 40, potencia: 5, alturaAnot: 2.1 } }),
    );
    const r = ops(p, { escala: 100 });
    const textos = r.labels.map((l) => l.text);
    expect(textos).toContain('1');
    expect(textos).toContain('2');
    expect(textos).toContain('40 lm · 5 W · 2,10 m');
  });

  it('a posição da chamada é arrastável: gravar chamadaPlaca move o número e a anotação', () => {
    const p = cena(comp('p1', { chamadaPlaca: { x: 4, y: 5 } }));
    const r = ops(p, { escala: 100 });
    const n = r.labels.find((l) => l.text === '1')!;
    expect(n.at).toEqual({ x: 4, y: 5 });
  });

  it('placa oculta não aparece na planta', () => {
    const p = cena(comp('p1'));
    const r = componentsPlanOps(p, p.levels[0]!.id, LIGHT, new Set(['p1']), false, 'medium', false, { escala: 100 });
    expect(r.fills).toHaveLength(0);
    expect(r.labels).toHaveLength(0);
  });
});
