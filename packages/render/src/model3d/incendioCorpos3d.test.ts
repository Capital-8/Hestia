import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, validarFamilia, type Component, type Familia, type Project } from '@hestia/model';
import { resolverComponente, resolverFamilia } from '@hestia/engine';
import { buildComponentSolids } from './componentSolids.ts';

/* Corpos 3D dos itens do preventivo: resolvem sem erro, aparecem no 3D e 300 instâncias reaproveitam a geometria. */

const ITENS: ReadonlyArray<[familia: string, tipo: string, temCorpos: boolean]> = [
  ['fam_inc_hidrante_abrigo', 'hid_65', true],
  ['fam_inc_hidrante_mangotinho', 'mgt25', true],
  ['fam_inc_hidrante_recalque', 'rec65', true],
  ['fam_inc_ventilacao_permanente', 'par', true],
  ['fam_inc_ventilacao_permanente', 'unica', true],
  ['fam_inc_suporte_extintor', 'parede', true],
  ['fam_inc_suporte_extintor', 'piso', true],
  ['fam_inc_acionador_manual', 'dn20', true],
  ['fam_inc_avisador_sonoro', 'dn20', true],
  ['fam_inc_central_alarme', 'dn20', true],
];

function projeto(quantos: number): Project {
  const p = createEmptyProject('preventivo');
  p.componentFamilies = {};
  for (let i = 0; i < quantos; i++) {
    const [familyId, typeId] = ITENS[i % ITENS.length]!;
    p.componentFamilies[familyId] ??= familiaDaBiblioteca(familyId) as Familia;
    const c: Component = { id: `c${i}`, kind: 'component', familyId, typeId, levelId: p.levels[0]!.id, order: i, x: (i % 30) * 2, y: Math.floor(i / 30) * 2, z: 0, rotation: 0, mirrored: false, mark: `c${i}` };
    p.elements[c.id] = c;
  }
  return p;
}

const triangulos = (p: Project): number => buildComponentSolids(p, p.levels[0]!.id).reduce((n, l) => n + l.indices.length / 3, 0);

describe('corpos 3D do preventivo de incêndio', () => {
  it('cada item resolve sem erro, a família valida (ids únicos), e o suporte de piso também tem corpos', () => {
    ITENS.forEach(([familyId, typeId, temCorpos], i) => {
      const p = projeto(ITENS.length);
      const res = resolverComponente(p, p.elements[`c${i}`] as Component);
      expect(res.erros, `${familyId}/${typeId}`).toEqual([]);
      expect((res.corpos ?? []).length > 0, `${familyId}/${typeId}`).toBe(temCorpos);
      const familia = p.componentFamilies![familyId]!;
      expect(validarFamilia(familia).filter((x) => x.nivel === 'erro'), familyId).toEqual([]);
      const um = { ...p, elements: { [`c${i}`]: p.elements[`c${i}`]! } };
      const n = triangulos(um);
      expect(n, `${familyId}/${typeId}`).toBeGreaterThan(0);
      expect(n, `${familyId}/${typeId}`).toBeLessThan(6000);
    });
  });

  it('suporte de extintor: parede e piso compartilham os corpos cinza; o piso ganha base e poste com frente em y = 0 e fundo em y = P', () => {
    const f = familiaDaBiblioteca('fam_inc_suporte_extintor') as Familia;
    const parede = resolverFamilia(f, { tipoId: 'parede' });
    const piso = resolverFamilia(f, { tipoId: 'piso' });
    expect(parede.erros).toEqual([]);
    expect(piso.erros).toEqual([]);
    const idsParede = parede.corpos!.map((c) => c.id);
    const idsPiso = piso.corpos!.map((c) => c.id);
    for (const id of ['chapaParede', 'apoio', 'abaApoio', 'cinta', 'gancho']) {
      expect(idsParede, id).toContain(id);
      expect(idsPiso, id).toContain(id);
    }
    expect(idsParede).not.toContain('basePisoCorpo');
    expect(idsParede).not.toContain('posteCorpo');
    expect(idsPiso).toContain('basePisoCorpo');
    expect(idsPiso).toContain('posteCorpo');
    for (const id of ['chapaParede', 'apoio', 'abaApoio', 'maoFrancesa', 'basePisoCorpo', 'posteCorpo']) {
      expect(piso.corpos!.find((c) => c.id === id)?.material, id).toBe('mat_cinza_quadro');
    }
    expect(piso.corpos!.find((c) => c.id === 'basePisoCorpo')?.origem).toEqual([0.15, 0.175, 0]);
    expect(piso.corpos!.find((c) => c.id === 'posteCorpo')?.origem).toEqual([0.15, 0.31, 0.02]);
    const caixa = piso.caixaCorpos!;
    expect(caixa.min[0]).toBeCloseTo(0, 6);
    expect(caixa.min[1]).toBeCloseTo(0, 6);
    expect(caixa.min[2]).toBeCloseTo(0, 6);
    expect(caixa.max[0]).toBeCloseTo(0.3, 6);
    expect(caixa.max[1]).toBeCloseTo(0.35, 6);
  });

  it('300 instâncias: uma resolução por combinação, reaproveitada, e mover uma não refaz as outras', () => {
    const p = projeto(300);
    const inicio = performance.now();
    const resolucoes = Object.values(p.elements).map((e) => resolverComponente(p, e as Component));
    expect(new Set(resolucoes).size).toBe(ITENS.length);
    const n = triangulos(p);
    expect(n).toBeGreaterThan(0);
    expect(performance.now() - inicio).toBeLessThan(20_000);

    const movido = { ...(p.elements['c0'] as Component), x: 500 };
    const p2: Project = { ...p, elements: { ...p.elements, c0: movido } };
    const depois = Object.values(p2.elements).map((e) => resolverComponente(p2, e as Component));
    expect(depois.every((r, i) => r === resolucoes[i])).toBe(true);
    expect(triangulos(p2)).toBe(n);
  });
});
