import { describe, expect, it } from 'vitest';
import { computeSection } from '@hestia/engine';
import { ProjectStore, createEmptyProject, makeLevel, makeWall } from '@hestia/model';
import { CorteProvisorio, levelWarp, singleLevelChange, warpSectionForLevelChange } from './sectionLevelOptimistic.ts';

const LINHA = { a: { x: 2, y: -2 }, b: { x: 2, y: 6 }, depth: 4 };
const alturas = (r: ReturnType<typeof computeSection>): { min: number; max: number } => {
  const ys = r.cut.flatMap((c) => c.polygons.flat(2).map((p) => p.y));
  return { min: Math.min(...ys), max: Math.max(...ys) };
};

/** lv_0 (0) e lv_1 (3) e lv_2 (6); parede em lv_0 com o topo preso a lv_1 e outra em lv_1 com o topo preso a lv_2. */
function projeto(): ProjectStore {
  const s = new ProjectStore(createEmptyProject());
  s.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_2', name: 'P3', elevation: 6 }) });
  s.exec({ type: 'addWall', wall: makeWall({ id: 'wA', typeId: 'wt_alv14', levelId: 'lv_0', topLevelId: 'lv_1', height: 3, a: { x: 0, y: 1 }, b: { x: 4, y: 1 } }) });
  s.exec({ type: 'addWall', wall: makeWall({ id: 'wB', typeId: 'wt_alv14', levelId: 'lv_1', topLevelId: 'lv_2', height: 3, a: { x: 0, y: 1 }, b: { x: 4, y: 1 } }) });
  return s;
}
const elevar = (s: ProjectStore, id: string, z: number): void => s.exec({ type: 'upsertLevel', level: { ...s.project.levels.find((l) => l.id === id)!, elevation: z } });

describe('singleLevelChange', () => {
  it('reconhece só a cota de um nível e acha os vizinhos', () => {
    const s = projeto();
    const antes = s.project;
    elevar(s, 'lv_1', 3.4);
    expect(singleLevelChange(antes, s.project)).toEqual({ levelId: 'lv_1', from: 3, to: 3.4, below: 0, above: 6 });
  });
  it('recusa o que não é só uma cota: nada mudou, dois níveis, ou nível que passa por cima de outro', () => {
    const s = projeto();
    const antes = s.project;
    expect(singleLevelChange(antes, antes)).toBeNull();
    elevar(s, 'lv_1', 7);
    expect(singleLevelChange(antes, s.project)).toBeNull();
    const t = projeto();
    elevar(t, 'lv_1', 3.5);
    elevar(t, 'lv_2', 6.5);
    expect(singleLevelChange(antes, t.project)).toBeNull();
    const u = projeto();
    u.exec({ type: 'setProjectName', name: 'x' });
    expect(singleLevelChange(antes, u.project)).toBeNull();
  });
});

describe('levelWarp', () => {
  it('é contínua e leva a cota velha na nova; fora dos vizinhos não mexe; sem nível acima, desloca tudo', () => {
    const f = levelWarp({ levelId: 'a', from: 3, to: 3.4, below: 0, above: 6 });
    expect(f(0)).toBe(0);
    expect(f(3)).toBeCloseTo(3.4, 12);
    expect(f(6)).toBeCloseTo(6, 12);
    expect(f(8)).toBe(8);
    expect(f(-1)).toBe(-1);
    const g = levelWarp({ levelId: 'a', from: 6, to: 5.5, below: 3, above: null });
    expect(g(9)).toBeCloseTo(8.5, 12);
    expect(g(6)).toBeCloseTo(5.5, 12);
    // Sem nível abaixo: faixa de transição de 0,5 m sob a cota velha, sem degrau.
    const h = levelWarp({ levelId: 'a', from: 0, to: 0.3, below: null, above: 3 });
    expect(h(-0.5)).toBeCloseTo(-0.5, 12);
    expect(h(0)).toBeCloseTo(0.3, 12);
  });
});

describe('warpSectionForLevelChange: o corte provisório é igual ao exato nas paredes presas ao nível', () => {
  it('cota do nível e topo/base das paredes coincidem com o corte recalculado', () => {
    const s = projeto();
    const antes = s.project;
    const r0 = computeSection(antes, LINHA);
    elevar(s, 'lv_1', 3.4);
    const mudanca = singleLevelChange(antes, s.project)!;
    const warp = warpSectionForLevelChange(r0, mudanca);
    const exato = computeSection(s.project, LINHA);
    expect(warp.levels).toEqual(exato.levels);
    const w = alturas(warp);
    const e = alturas(exato);
    expect(w.min).toBeCloseTo(e.min, 6);
    expect(w.max).toBeCloseTo(e.max, 6);
    // O original não foi tocado.
    expect(r0.levels.find((l) => l.levelId === 'lv_1')!.z).toBe(3);
    expect(alturas(r0).max).toBeCloseTo(6, 6);
  });
});

describe('CorteProvisorio (desempenho): a deformação é calculada uma vez por par de projetos', () => {
  it('chamadas repetidas devolvem o mesmo objeto, sem refazer; outra edição devolve o corte anterior sem deformar', () => {
    const s = projeto();
    const antes = s.project;
    const r0 = computeSection(antes, LINHA);
    elevar(s, 'lv_1', 3.4);
    const cp = new CorteProvisorio();
    const a = cp.de(r0, antes, s.project);
    for (let i = 0; i < 50; i++) expect(cp.de(r0, antes, s.project)).toBe(a);
    expect(cp.calculos).toBe(1);
    expect(a.levels.find((l) => l.levelId === 'lv_1')!.z).toBe(3.4);
    // Outra edição qualquer, sem mudar cota de nível: segue o corte anterior, sem deformar.
    const t = new ProjectStore(antes);
    t.exec({ type: 'setProjectName', name: 'outro' });
    expect(cp.de(r0, antes, t.project)).toBe(r0);
    expect(cp.calculos).toBe(1);
  });
});
