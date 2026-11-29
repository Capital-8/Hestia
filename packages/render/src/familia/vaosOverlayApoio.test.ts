import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { calcularPosicaoNoVao } from './vaosOverlayApoio.ts';
import type { VaoResolvido } from './tiposVisualizador.ts';

/** Vão de 0,8 m de largura e 0,684 m de altura (684 mm), como o interior de um módulo de 720 mm com chapa de 18. */
const vao: VaoResolvido = { id: 'raiz', min: [0, 0, 0], max: [0.8, 0.56, 0.684], folha: true, temDivisao: false, temPreenchimento: false };

const ponto = (z: number): THREE.Vector3 => new THREE.Vector3(0.4, 0.28, z);

describe('cota do clique arredondada a 10 mm', () => {
  it('a cota do início cai em múltiplo de 10 mm (fora do imã do meio)', () => {
    for (const z of [0.1234, 0.2517, 0.4, 0.58, 0.6]) {
      const r = calcularPosicaoNoVao(vao, ponto(z), 'z', 18);
      expect(r.medidaInicioMm % 10).toBe(0);
      // Início + chapa + fim = extensão do vão.
      expect(r.medidaInicioMm + 18 + r.medidaFimMm).toBe(684);
    }
  });

  it('a posição devolvida corresponde à cota arredondada (o fantasma anda em passos de 10 mm)', () => {
    const r = calcularPosicaoNoVao(vao, ponto(0.2517), 'z', 18);
    expect(r.medidaInicioMm).toBe(240);
    expect(r.posicaoNormalizada * 684 - 9).toBeCloseTo(240, 6);
  });

  it('o imã do meio vence o arredondamento', () => {
    const r = calcularPosicaoNoVao(vao, ponto(0.342 + 0.01), 'z', 18);
    expect(r.posicaoNormalizada).toBe(0.5);
    expect(r.medidaInicioMm).toBe(333);
    expect(r.medidaFimMm).toBe(333);
  });

  it('com passo 1 mm não arredonda a 10', () => {
    const r = calcularPosicaoNoVao(vao, ponto(0.2517), 'z', 18, 1);
    expect(r.medidaInicioMm).toBe(243);
  });

  it('não passa dos extremos do vão', () => {
    expect(calcularPosicaoNoVao(vao, ponto(0), 'z', 18).medidaInicioMm).toBe(0);
    const topo = calcularPosicaoNoVao(vao, ponto(0.684), 'z', 18);
    expect(topo.medidaInicioMm).toBeLessThanOrEqual(666);
    expect(topo.medidaFimMm).toBeGreaterThanOrEqual(0);
  });
});
