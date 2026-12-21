import { describe, expect, it } from 'vitest';
import { formaTrechosDaBarra } from './formaTrechos.ts';
import { projetoEstrutural } from './projetoEstrutura.helper.ts';
import { barrasDoElemento, posicoesComBarrasDoElemento } from '@hestia/model';

type P3 = [number, number, number];
const barra = (pontos: P3[], bitolaMm = 10) => ({ pontos, bitolaMm });

describe('formaTrechosDaBarra: trechos e dobras em verdadeira grandeza', () => {
  it('barra reta: um trecho com o comprimento todo e nenhuma dobra', () => {
    const f = formaTrechosDaBarra(barra([[0, 0, 0], [0, 0, 2.5]]))!;
    expect(f.trechos.map((t) => t.cm)).toEqual([250]);
    expect(f.dobras).toHaveLength(0);
  });

  it('L com pé de 15 cm: dois trechos, dobra de 90° e a soma dos cm fecha com o total', () => {
    const f = formaTrechosDaBarra(barra([[0.15, 0, 0], [0, 0, 0], [0, 0, 1]]))!;
    expect(f.trechos.map((t) => t.cm)).toEqual([15, 100]);
    expect(f.dobras[0]!.anguloGraus).toBeCloseTo(90, 5);
    expect(f.trechos.reduce((s, t) => s + t.cm, 0)).toBe(f.totalCm);
  });

  it('desvio em rampa: reto, rampa, reto com o ângulo da inclinação, e a soma sempre fecha em cm inteiro', () => {
    const f = formaTrechosDaBarra(barra([[0, 0, 0], [0, 0, 1.003], [0.0234, 0, 1.153], [0.0234, 0, 2.007]]))!;
    expect(f.trechos).toHaveLength(3);
    expect(f.dobras.every((d) => d.desvio)).toBe(true);
    expect(f.dobras[0]!.anguloGraus).toBeCloseTo(8.86, 1);
    expect(f.trechos.reduce((s, t) => s + t.cm, 0)).toBe(f.totalCm);
  });

  it('a barra é a mesma se o pé sai para outro lado (espelhada): mesmos trechos', () => {
    const a = formaTrechosDaBarra(barra([[0.15, 0, 0], [0, 0, 0], [0, 0, 1]]))!;
    const b = formaTrechosDaBarra(barra([[0, 0.15, 0], [0, 0, 0], [0, 0, 1]]))!;
    expect(b.trechos.map((t) => t.cm)).toEqual(a.trechos.map((t) => t.cm));
  });

  it('usa cache por barra: o mesmo objeto devolve o mesmo resultado', () => {
    const b = barra([[0, 0, 0], [0, 0, 1]]);
    expect(formaTrechosDaBarra(b)).toBe(formaTrechosDaBarra(b));
  });
});

describe('formas no projeto de teste', () => {
  const E = projetoEstrutural();
  it('toda posição tem trechos que somam o comprimento unitário da tabela (cm)', () => {
    for (const id of [...E.pilares, ...E.sapatas, ...E.blocos]) {
      for (const { posicao, barra: b } of posicoesComBarrasDoElemento(E.project, id)) {
        if (!b) continue;
        const f = formaTrechosDaBarra(b)!;
        expect(f.trechos.reduce((s, t) => s + t.cm, 0), `${id} N${posicao.numero}`).toBe(f.totalCm);
        expect(Math.abs(f.totalCm - posicao.comprimentoUnitarioCm), `${id} N${posicao.numero}`).toBeLessThanOrEqual(1);
      }
    }
  });

  it('arranque de canto e de face: mesma posição (a barra de canto desvia para um lado só e o pé dobra no mesmo plano)', () => {
    for (const id of E.sapatas) {
      const arr = posicoesComBarrasDoElemento(E.project, id).filter((p) => p.posicao.papel === 'arranque');
      expect(arr.length, id).toBeLessThanOrEqual(1);
      const barras = barrasDoElemento(E.project, id).filter((b) => b.papel === 'arranque');
      for (const b of barras) {
        // dobra num plano só: os pontos da barra não saem do plano do primeiro e do último
        const p0 = b.pontos[0]!;
        const dirs = new Set(b.pontos.map((q) => `${Math.abs(q[0] - p0[0]) > 1e-4 ? 'x' : ''}${Math.abs(q[1] - p0[1]) > 1e-4 ? 'y' : ''}`));
        dirs.delete('');
        expect(dirs.size, `${id} ${b.id}`).toBeLessThanOrEqual(1);
      }
    }
  });
});
