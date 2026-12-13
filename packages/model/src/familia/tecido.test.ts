import { describe, expect, it } from 'vitest';
import { gerarPanoSobreContorno } from './tecido.ts';

/* Módulo de tecido: malha válida, determinística, dentro do contêiner, e barra calculada pelo comprimento de tecido. */
const base = { largura: 1.4, profundidade: 1.9, altura: 0.5, fofo: 0.4, raioCanto: 0.04 };

function zMinPorColuna(m: { posicoes: number[] }): { zmin: number; zmax: number } {
  let zmin = Infinity;
  let zmax = -Infinity;
  for (let i = 2; i < m.posicoes.length; i += 3) { zmin = Math.min(zmin, m.posicoes[i]!); zmax = Math.max(zmax, m.posicoes[i]!); }
  return { zmin, zmax };
}

describe('tecido: pano sobre contorno', () => {
  it('é determinístico, com índices válidos e dentro do contêiner em planta', () => {
    const a = gerarPanoSobreContorno(base);
    expect(gerarPanoSobreContorno(base)).toEqual(a);
    expect(a.indices.length % 3).toBe(0);
    const n = a.posicoes.length / 3;
    for (const i of a.indices) { expect(i).toBeGreaterThanOrEqual(0); expect(i).toBeLessThan(n); }
    for (let i = 0; i < a.posicoes.length; i += 3) {
      expect(a.posicoes[i]!).toBeGreaterThanOrEqual(-0.001);
      expect(a.posicoes[i]!).toBeLessThanOrEqual(1.4 + 0.001);
      expect(a.posicoes[i + 1]!).toBeGreaterThanOrEqual(-0.001);
      expect(a.posicoes[i + 1]!).toBeLessThanOrEqual(1.9 + 0.001);
    }
  }, 30000);

  it('mais comprimento de tecido faz a barra descer mais; mais ondas fazem a barra subir', () => {
    const curto = zMinPorColuna(gerarPanoSobreContorno({ ...base, comprimentoQueda: 0.1 }));
    const longo = zMinPorColuna(gerarPanoSobreContorno({ ...base, comprimentoQueda: 0.3 }));
    expect(longo.zmin).toBeLessThan(curto.zmin - 0.1);
    const liso = zMinPorColuna(gerarPanoSobreContorno({ ...base, fofo: 0, comprimentoQueda: 0.3 }));
    const ondulado = zMinPorColuna(gerarPanoSobreContorno({ ...base, fofo: 1, comprimentoQueda: 0.3 }));
    expect(ondulado.zmin).toBeGreaterThan(liso.zmin);
  }, 30000);
});
