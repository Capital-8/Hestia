import type { CaixaMm } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { aplicarEncaixe, rotuloComEncaixe } from './aninhadoEncaixe.ts';

/*
 * Valores conferidos à mão (mm). Vizinho N: min (0, 0, 0), max (400, 500, 700). Módulo M: min (415, 0, 0), max (815, 500, 700),
 * isto é, 400 x 500 x 700. O caso (e) usa M com min (405, 7, 0) e max (805, 507, 700): mesmo tamanho, deslocado.
 * Limiar de encaixe: 20 mm.
 */
const N: CaixaMm = { id: 'N', min: [0, 0, 0], max: [400, 500, 700] };
const M: CaixaMm = { id: 'M', min: [415, 0, 0], max: [815, 500, 700] };

describe('aplicarEncaixe', () => {
  it('(a) sem delta bruto, a folga de 15 mm em X encosta: encaixe puxa -15 em X; 1 guia encosta na face 400', () => {
    const r = aplicarEncaixe(M, [0, 0, 0], [N], true, [0]);
    expect(r.deltaMm).toEqual([-15, 0, 0]);
    expect(r.guias).toEqual([{ eixo: 'x', tipo: 'encosta', posicao: 400, vizinhoId: 'N' }]);
  });

  it('(b) delta bruto +10: M vai a min 425, folga 25 > 20: sem encaixe, sem guia', () => {
    const r = aplicarEncaixe(M, [10, 0, 0], [N], true, [0]);
    expect(r.deltaMm).toEqual([10, 0, 0]);
    expect(r.guias).toEqual([]);
  });

  it('(c) delta bruto -8: M vai a min 407, folga 7 → encaixe -7; soma -15 (-8 + -7)', () => {
    const r = aplicarEncaixe(M, [-8, 0, 0], [N], true, [0]);
    expect(r.deltaMm).toEqual([-15, 0, 0]);
    expect(r.guias).toHaveLength(1);
  });

  it('(d) com Alt (ativo = false): devolve o bruto intacto e nenhuma guia', () => {
    const r = aplicarEncaixe(M, [-8, 0, 0], [N], false, [0]);
    expect(r.deltaMm).toEqual([-8, 0, 0]);
    expect(r.guias).toEqual([]);
  });

  it('(e) arrasto de eixo Y: o encaixe em X (-5) não entra; Y alinha: 3 + (-10) = -7; X continua 0', () => {
    const mDeslocado: CaixaMm = { id: 'M', min: [405, 7, 0], max: [805, 507, 700] };
    const r = aplicarEncaixe(mDeslocado, [0, 3, 0], [N], true, [1]);
    expect(r.deltaMm).toEqual([0, -7, 0]);
    expect(r.guias).toEqual([{ eixo: 'y', tipo: 'alinha', posicao: 0, vizinhoId: 'N' }]);
  });

  it('(f) o resultado nunca contém -0, nem com bruto -0 nem sem vizinhos', () => {
    const semVizinho = aplicarEncaixe(M, [-0, -0, 0], [], true, [0, 1, 2]);
    const desligado = aplicarEncaixe(M, [-0, -0, -0], [N], false, [0]);
    for (const v of [...semVizinho.deltaMm, ...desligado.deltaMm]) expect(Object.is(v, -0)).toBe(false);
    expect(semVizinho.deltaMm).toEqual([0, 0, 0]);
    expect(desligado.deltaMm).toEqual([0, 0, 0]);
  });

  it('(g) pad XY: encaixa em X (-5, folga 5) e em Y (alinha -7); Z nunca', () => {
    const mDeslocado: CaixaMm = { id: 'M', min: [405, 7, 0], max: [805, 507, 700] };
    const r = aplicarEncaixe(mDeslocado, [0, 0, 0], [N], true, [0, 1]);
    expect(r.deltaMm).toEqual([-5, -7, 0]);
    expect(r.guias).toEqual([
      { eixo: 'x', tipo: 'encosta', posicao: 400, vizinhoId: 'N' },
      { eixo: 'y', tipo: 'alinha', posicao: 0, vizinhoId: 'N' },
    ]);
  });
});

describe('rotuloComEncaixe', () => {
  const nomeDo = (id: string): string => (id === 'N' ? 'Lateral' : id);

  it('encosta: rótulo base mais "encosta em <nome>"', () => {
    const guias = [{ eixo: 'x' as const, tipo: 'encosta' as const, posicao: 400, vizinhoId: 'N' }];
    expect(rotuloComEncaixe('Mover X: -15 mm', guias, nomeDo, true)).toBe('Mover X: -15 mm · encosta em Lateral');
  });

  it('alinha: "alinha com <nome>"', () => {
    const guias = [{ eixo: 'y' as const, tipo: 'alinha' as const, posicao: 0, vizinhoId: 'N' }];
    expect(rotuloComEncaixe('Mover Y: -7 mm', guias, nomeDo, true)).toBe('Mover Y: -7 mm · alinha com Lateral');
  });

  it('com Alt: "encaixe desligado" e sem frases de guia', () => {
    expect(rotuloComEncaixe('Mover X: +10 mm', [], nomeDo, false)).toBe('Mover X: +10 mm · encaixe desligado');
  });

  it('sem guia e com encaixe ligado: só o rótulo base', () => {
    expect(rotuloComEncaixe('Mover X: +10 mm', [], nomeDo, true)).toBe('Mover X: +10 mm');
  });
});
