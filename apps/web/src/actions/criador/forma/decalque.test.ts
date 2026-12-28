/** Provas sintéticas do decalque: câmera conhecida, imagem desenhada por nós, com e sem ruído e fundo poluído. */
import { describe, expect, it } from 'vitest';
import { ajustarCamera, type Marca } from './camera.ts';
import { tracar } from './contorno.ts';
import { cena, curvaDeTeste, desvioMedio } from './cenaTeste.ts';
import { decalcar } from './decalque.ts';
import { gradiente } from './imagem.ts';
import type { V2, V3 } from './linear.ts';
import { vistaDaCamera, vistaOrto, type CameraFoto } from './vista.ts';

const CAMERA: CameraFoto = { olho: [3.2, -5.1, 1.9], alvo: [0.1, 0.4, 0.6], giro: 1.5, fov: 34 };
const PONTOS: V3[] = [[-800, 0, 300], [800, 0, 300], [800, 2600, 300], [-800, 0, 1000], [800, 0, 950], [600, 1200, 1450], [-600, 1900, 1450], [800, 2600, 1000], [0, 0, 650]];

function marcas(ruido = 0): Marca[] {
  const vista = vistaDaCamera(CAMERA, 1280, 960);
  return PONTOS.map((mm, i) => {
    const [u, v] = vista.projetar(mm)!;
    return { mm, px: [u + ruido * Math.sin(i * 7.3), v + ruido * Math.cos(i * 4.1)] as V2 };
  });
}

describe('câmera recuperada da foto', () => {
  it('sem ruído: erro menor que 1 px e posição a menos de 2 %', () => {
    const a = ajustarCamera(marcas(), 1280, 960);
    expect(a.erroMedioPx).toBeLessThan(1);
    expect(Math.hypot(...a.camera.olho.map((v, d) => v - CAMERA.olho[d]!))).toBeLessThan(0.12);
    expect(Math.abs(a.camera.fov - CAMERA.fov)).toBeLessThan(1);
    expect(Math.abs(a.camera.giro - CAMERA.giro)).toBeLessThan(0.5);
  });
  it('com ruído de 4 px: erro da ordem do ruído', () => {
    const a = ajustarCamera(marcas(4), 1280, 960);
    expect(a.erroMedioPx).toBeLessThan(6);
    // O que importa para o traçado: um ponto fora dos marcados cai no lugar.
    const certo = vistaDaCamera(CAMERA, 1280, 960).projetar([0, 1500, 1200])!;
    const achado = vistaDaCamera(a.camera, 1280, 960).projetar([0, 1500, 1200])!;
    expect(Math.hypot(certo[0] - achado[0], certo[1] - achado[1])).toBeLessThan(8);
  });
  it('desenho ortogonal: escala, giro e volta do pixel ao mm', () => {
    const v = vistaOrto('lado_direito', [{ px: [100, 600], mm: [0, 0, 0] }, { px: [1100, 610], mm: [0, 4000, 0] }], 1280, 800);
    const [u, w] = v.projetar([0, 2000, 1000])!;
    const { origem } = v.raio([u, w]);
    expect(origem[1]).toBeCloseTo(2000, 0);
    expect(origem[2]).toBeCloseTo(1000, 0);
  });
});

describe('contorno preso à borda', () => {
  const real = curvaDeTeste();
  const grosseiros = (erro: number): V2[] => Array.from({ length: 11 }, (_, i) => {
    const p = real[Math.round((i * (real.length - 1)) / 10)]!;
    return [p[0] + erro * Math.sin(i * 2.7), p[1] + erro * Math.cos(i * 1.9)];
  });
  it.each([
    ['fundo liso', { ruido: 0, poluido: false }, 1],
    ['ruído e fundo poluído', { ruido: 14, poluido: true }, 2],
  ] as const)('%s: erro menor que %s px com pontos marcados a até 6 px', (_n, opcoes, limite) => {
    const t = tracar(gradiente(cena(real, opcoes)), grosseiros(6), { faixa: 12 });
    expect(desvioMedio(t.pontos, real)).toBeLessThan(limite);
    expect(t.apoio).toBeGreaterThan(0.9);
  });
  it('a curva limpa em mm sai com poucos pontos e a menos de 2 px do contorno', () => {
    const vista = vistaOrto('frente', [{ px: [0, 500], mm: [0, 0, 0] }, { px: [800, 500], mm: [1600, 0, 0] }], 800, 600);
    const c = decalcar({ id: 'r', raster: cena(real, { ruido: 10, poluido: true }), vista }, { id: 'l', pontos: grosseiros(5), plano: { eixo: 'y', valor: 0 } });
    expect(c.controle!.length).toBeLessThanOrEqual(24);
    expect(desvioMedio(c.px, real)).toBeLessThan(2);
    // O ponto mais alto da curva real, em mm (2 mm por px).
    const alto = Math.min(...real.map((p) => p[1]));
    expect(Math.max(...c.mm!.map((q) => q[2]))).toBeCloseTo((500 - alto) * 2, -1);
  });
});
