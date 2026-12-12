import type { SimboloResolvido } from '@hestia/engine';
import { describe, expect, it } from 'vitest';
import { desenharSimboloNaCaixa } from './simboloNaLegenda.ts';
import { emptyParts } from './types.ts';

const simbolo = (primitivos: SimboloResolvido['primitivos']): SimboloResolvido => ({
  id: 's', nome: 'S', vistas: ['planta'], plano: 'xy', detalhe: null, substituiGeometria: false, primitivos,
});

describe('símbolo na caixa da legenda', () => {
  it('centraliza e cabe o desenho inteiro na caixa, com margem', () => {
    const out = emptyParts();
    desenharSimboloNaCaixa(out, simbolo([{ tipo: 'linha', de: [-1, 0], ate: [1, 0] }]), { x: 10, y: 20, w: 15, h: 5.4 });
    expect(out.paths).toHaveLength(1);
    const [a, b] = out.paths[0]!.pts;
    expect(a!.x).toBeCloseTo(10.8, 9);
    expect(a!.y).toBeCloseTo(22.7, 9);
    expect(b!.x).toBeCloseTo(24.2, 9);
    expect(b!.y).toBeCloseTo(22.7, 9);
    expect(out.paths[0]!.widthMm).toBe(0.15);
  });

  it('desenha círculo como caminho fechado, arco aberto e texto centralizado', () => {
    const out = emptyParts();
    desenharSimboloNaCaixa(out, simbolo([
      { tipo: 'circulo', centro: [0, 0], raio: 1 },
      { tipo: 'arco', centro: [0, 0], raio: 1, inicioRad: 0, fimRad: Math.PI },
      { tipo: 'texto', posicao: [0, 0], texto: 'T', altura: 0.2 },
    ]), { x: 0, y: 0, w: 10, h: 10 });
    expect(out.paths).toHaveLength(2);
    expect(out.paths[0]!.closed).toBe(true);
    expect(out.paths[1]!.closed).toBe(false);
    expect(out.texts).toHaveLength(1);
    expect(out.texts[0]).toMatchObject({ text: 'T', center: true });
    expect(out.texts[0]!.sizeMm).toBeGreaterThanOrEqual(0.7);
    expect(out.texts[0]!.sizeMm).toBeLessThanOrEqual(2.2);
  });

  it('máscara só entra pela borda e símbolo sem pontos não desenha nada', () => {
    const out = emptyParts();
    desenharSimboloNaCaixa(out, simbolo([
      { tipo: 'mascara', pontos: [[0, 0], [1, 0], [1, 1]], borda: true },
    ]), { x: 0, y: 0, w: 10, h: 10 });
    expect(out.paths).toHaveLength(1);
    expect(out.paths[0]!.closed).toBe(true);
    const sem = emptyParts();
    desenharSimboloNaCaixa(sem, simbolo([{ tipo: 'mascara', pontos: [[0, 0], [1, 0], [1, 1]], borda: false }]), { x: 0, y: 0, w: 10, h: 10 });
    expect(sem.paths).toHaveLength(0);
  });
});
