import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CotaTemp3D, PlanoTrabalho3D } from '@hestia/tools';
import { ESPERA_MS, ponteiroDaCotaEditada, publicarCotas3d, RAIO_CONGELADO_PX, segurarCotas3d, useCotas3d } from './cotas3d.ts';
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

describe('cotas temporárias seguem o cursor, mas congelam quando ele para (para o rótulo ser clicável)', () => {
  beforeEach(() => { vi.useFakeTimers(); publicarCotas3d(null); });
  afterEach(() => { vi.useRealTimers(); publicarCotas3d(null); });

  it('parado por ESPERA_MS, o cursor pode ir até o rótulo (dentro do raio) sem que as cotas mudem; fora do raio volta a seguir', () => {
    publicarCotas3d(prev(2), { x: 100, y: 100 });
    vi.advanceTimersByTime(ESPERA_MS + 10);
    const congeladas = useCotas3d.getState().cotas;
    publicarCotas3d(prev(1), { x: 100 + RAIO_CONGELADO_PX - 5, y: 100 });
    expect(useCotas3d.getState().cotas).toBe(congeladas);
    publicarCotas3d(prev(0.4), { x: 100 + RAIO_CONGELADO_PX + 20, y: 100 });
    expect(useCotas3d.getState().cotas[0]!.valor).toBeCloseTo(0.4, 9);
  });

  it('em movimento (sem esperar) as cotas acompanham o cursor', () => {
    publicarCotas3d(prev(2), { x: 100, y: 100 });
    publicarCotas3d(prev(1.5), { x: 110, y: 100 });
    expect(useCotas3d.getState().cotas[0]!.valor).toBeCloseTo(1.5, 9);
  });

  it('sobre o rótulo (ou com o campo aberto) as cotas ficam paradas até soltar', () => {
    publicarCotas3d(prev(2), { x: 100, y: 100 });
    segurarCotas3d(true);
    publicarCotas3d(prev(0.3), { x: 500, y: 500 });
    expect(useCotas3d.getState().cotas[0]!.valor).toBeCloseTo(2, 9);
    segurarCotas3d(false);
    publicarCotas3d(prev(0.3), { x: 500, y: 500 });
    expect(useCotas3d.getState().cotas[0]!.valor).toBeCloseTo(0.3, 9);
  });
});

describe('cotas congeladas não sobrevivem à troca de plano', () => {
  beforeEach(() => { vi.useFakeTimers(); publicarCotas3d(null); });
  afterEach(() => { vi.useRealTimers(); publicarCotas3d(null); });

  it('mudar o modo do plano de trabalho descongela e publica as cotas do novo plano mesmo perto do ponto congelado', () => {
    publicarCotas3d(prev(2), { x: 100, y: 100 });
    vi.advanceTimersByTime(ESPERA_MS + 10);
    const outro: PreviaDoPlano3D = { ...prev(1.1), plano: { ...plano, modo: 'face', nivelId: 'lv_2' } };
    publicarCotas3d(outro, { x: 105, y: 100 });
    expect(useCotas3d.getState().cotas[0]!.valor).toBeCloseTo(1.1, 9);
    expect(useCotas3d.getState().plano?.modo).toBe('face');
  });
});
