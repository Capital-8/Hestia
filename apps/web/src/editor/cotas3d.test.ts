import { beforeEach, describe, expect, it } from 'vitest';
import type { CotaTemp3D, PlanoTrabalho3D } from '@hestia/tools';
import { ponteiroDaCotaEditada, publicarCotas3d, useCotas3d } from './cotas3d.ts';
import type { PreviaDoPlano3D } from './tresDPlanoTrabalho.ts';

const plano: PlanoTrabalho3D = { modo: 'nivel', nivelId: 'lv_1', elevacao: 3, ponto: [2, 2, 3], normal: [0, 0, 1] };
const cota = (valor: number): CotaTemp3D => ({ key: 'u-:w', a: [2, 2, 3], b: [2 - valor, 2, 3], valor, direcao: 'u-', dir: [-1, 0, 0], tipo: 'parede', alvoId: 'w', editavel: true });
const prev = (valor: number): PreviaDoPlano3D => ({ plano, segs: [], centro: [2, 2, 3], cotas: [cota(valor)] });

describe('cotas temporárias 3D na interface', () => {
  beforeEach(() => publicarCotas3d(null));

  it('publica, ignora repetição idêntica e limpa', () => {
    publicarCotas3d(prev(1.5));
    const a = useCotas3d.getState().cotas;
    expect(a).toHaveLength(1);
    publicarCotas3d(prev(1.5004)); // < 1 mm: mesmo estado (o mouse se mexe o tempo todo)
    expect(useCotas3d.getState().cotas).toBe(a);
    publicarCotas3d(prev(1.6));
    expect(useCotas3d.getState().cotas).not.toBe(a);
    publicarCotas3d(null);
    expect(useCotas3d.getState().cotas).toEqual([]);
    expect(useCotas3d.getState().plano).toBeNull();
  });

  it('cota editada vira um ponteiro 3D sobre o ponto novo (raio pela normal do plano)', () => {
    const p = ponteiroDaCotaEditada(cota(2), 0.5, plano);
    // a cota vale 2 m para -X; para valer 0,5 m o ponto avança 1,5 m em -X
    expect(p.raw.x).toBeCloseTo(0.5, 9);
    expect(p.raw.y).toBeCloseTo(2, 9);
    expect(p.hitZ).toBeCloseTo(3, 9);
    expect(p.ray3d!.direcao).toEqual([-0, -0, -1]);
    expect(p.ray3d!.origem[2]).toBeCloseTo(13, 9);
  });
});
