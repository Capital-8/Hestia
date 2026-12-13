import { describe, expect, it } from 'vitest';
import { createEmptyProject, makeLevel, makeSlab, makeWall, ProjectStore, wallThicknessOf, wallType, type Project } from '@hestia/model';
import { cotasDoPlano, pontoPorCota, segmentosDasCotas } from './cotasTemporarias3d.ts';
import { resolverPlanoTrabalho } from './planoTrabalho3d.ts';

/*
 * Cotas temporárias no 3D (0.2.9): distâncias do ponto do plano de trabalho até os elementos próximos, em z absoluto;
 * editar a cota devolve o ponto que a deixa com o valor digitado. Pavimento 2 = lv_1 (3,0 m): sala 6 x 5 com duas paredes e uma janela.
 */

function cena(): { p: Project; meia: number } {
  const s = new ProjectStore(createEmptyProject());
  s.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pav. 2', elevation: 3.0 }) });
  s.exec({ type: 'addSlab', slab: makeSlab({ id: 'sl', typeId: 'ls_mac12', levelId: 'lv_1', boundary: [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 5 }, { x: 0, y: 5 }], heightOffset: 0 }) });
  s.exec({ type: 'addWall', wall: makeWall({ id: 'wS', typeId: 'wt_alv14', levelId: 'lv_1', a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, height: 2.8 }) });
  s.exec({ type: 'addWall', wall: makeWall({ id: 'wO', typeId: 'wt_alv14', levelId: 'lv_1', a: { x: 0, y: 0 }, b: { x: 0, y: 5 }, height: 2.8 }) });
  s.exec({ type: 'addOpening', opening: { id: 'jan', kind: 'window', typeId: 'ot_j120', hostId: 'wS', offset: 3, flipped: false } as never });
  const w = s.project.elements['wS'] as never;
  return { p: s.project, meia: wallThicknessOf(wallType(s.project, w)) / 2 };
}

const planoNivel = (p: Project) => resolverPlanoTrabalho(p, { modo: 'nivel' }, 'lv_1', { raw: { x: 2, y: 2 }, ray3d: { origem: [2, 2, 9], direcao: [0, 0, -1] } });

describe('cotas temporárias no plano horizontal', () => {
  it('mede até as faces das paredes e a borda da laje em z absoluto do pavimento (3,0 m)', () => {
    const { p, meia } = cena();
    const cotas = cotasDoPlano(p, planoNivel(p), [2, 2, 3.0]);
    const por = (d: string) => cotas.find((c) => c.direcao === d)!;
    // u- (para -X): face da parede oeste, a `meia` do eixo x = 0 (ou a borda da laje em x = 0, a que estiver antes)
    expect(por('u-').valor).toBeCloseTo(2 - meia, 6);
    expect(por('u-').tipo).toBe('parede');
    expect(por('v-').valor).toBeCloseTo(2 - meia, 6);
    expect(por('u+').tipo).toBe('borda'); // não há parede a leste: a borda da laje em x = 6
    expect(por('u+').valor).toBeCloseTo(4, 6);
    expect(por('v+').valor).toBeCloseTo(3, 6);
    for (const c of cotas) {
      expect(c.a[2]).toBe(3.0);
      expect(c.b[2]).toBe(3.0);
      expect(c.editavel).toBe(true);
    }
  });

  it('digitar um valor move o ponto: a distância até a parede passa a valer o digitado (elemento fica onde está)', () => {
    const { p, meia } = cena();
    const c = cotasDoPlano(p, planoNivel(p), [2, 2, 3.0]).find((x) => x.direcao === 'u-')!;
    const novo = pontoPorCota(c, 1.5);
    expect(novo[0]).toBeCloseTo(meia + 1.5, 6);
    expect(novo[1]).toBeCloseTo(2, 6);
    expect(novo[2]).toBe(3.0);
    // refazendo as cotas no ponto novo, a mesma cota vale o digitado
    const depois = cotasDoPlano(p, planoNivel(p), novo).find((x) => x.direcao === 'u-')!;
    expect(depois.valor).toBeCloseTo(1.5, 6);
  });

  it('sem nada ao alcance não inventa cota; `ignorar` tira o elemento em colocação', () => {
    const { p } = cena();
    expect(cotasDoPlano(p, planoNivel(p), [40, 40, 3.0])).toEqual([]);
    const sem = cotasDoPlano(p, planoNivel(p), [2, 2, 3.0], { ignorar: (id) => id === 'wO' });
    expect(sem.find((c) => c.direcao === 'u-')?.tipo).toBe('borda');
  });
});

describe('cotas temporárias na face da parede', () => {
  it('mede ao longo da parede até as quinas e a janela, e na vertical até o piso do pavimento e o topo', () => {
    const { p } = cena();
    const plano = resolverPlanoTrabalho(p, { modo: 'face' }, 'lv_0', {
      raw: { x: 1, y: -0.1 },
      ray3d: { origem: [1, -5, 4.2], direcao: [0, 1, 0] },
      superficies3d: [{ elementId: 'wS', ponto: [1, -0.07, 4.2], distancia: 4.9 }],
    });
    const cotas = cotasDoPlano(p, plano, [1, -0.07, 4.2]);
    const por = (d: string) => cotas.find((c) => c.direcao === d)!;
    expect(plano.nivelId).toBe('lv_1');
    // u+ aponta para b (+X): o primeiro obstáculo é a borda da janela (centro em 3,0, vão 1,2 m); u- vai à quina em a (x = 0)
    expect(por('u+').tipo).toBe('abertura');
    expect(por('u+').valor).toBeCloseTo(2.4 - 1, 6);
    expect(por('u-').tipo).toBe('quina');
    expect(por('u-').valor).toBeCloseTo(1, 6);
    expect(por('v-').tipo).toBe('piso');
    expect(por('v-').valor).toBeCloseTo(4.2 - 3.0, 6);
    expect(por('v+').tipo).toBe('topo');
    expect(por('v+').valor).toBeCloseTo(3.0 + 2.8 - 4.2, 6);
  });

  it('segmentosDasCotas gera linha e rótulo legível no meio de cada cota', () => {
    const { p } = cena();
    const cotas = cotasDoPlano(p, planoNivel(p), [2, 2, 3.0]);
    const segs = segmentosDasCotas(cotas, (v) => `${v.toFixed(2)} m`);
    expect(segs.filter((s) => s.label)).toHaveLength(cotas.length);
    expect(segs.find((s) => s.label)!.label).toMatch(/^\d+\.\d\d m$/);
  });
});
