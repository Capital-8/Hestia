import type { PecaResolvida } from '@hestia/engine';
import { describe, expect, it } from 'vitest';
import { limiteTotalDaFace } from './pecaArrasto.ts';
import { calcularPecaArrasto, type ArrastoPecaState } from './pecaArrastoPrevia.ts';

/*
 * Fluidez (D23): o limite do arrasto é calculado UMA vez ao pegar a alça (varredura O(n) das peças). Cada movimento do
 * ponteiro só compara o total com o limite guardado; não volta a percorrer as peças nem resolve o móvel.
 */

function caixa(id: string, z0: number, z1: number, x0: number, x1: number): PecaResolvida {
  const origem: [number, number, number] = [x0, -0.018, z0];
  const extensao: [number, number, number] = [x1 - x0, 0.018, z1 - z0];
  return {
    id, nome: id, indice: 0, papel: 'frente_gaveta', eixo: 'y', vazio: false,
    origem, tamanho: [extensao[0], extensao[2]], espessura: extensao[1], extensao,
    contorno: null, material: null, fita: null, veio: null, grupo: null, chapa: null, usinagens: [], deAninhado: null,
  };
}

describe('fluidez do limite do arrasto em móvel grande (D23)', () => {
  it('prévia de 1000 movimentos não recalcula as peças e fica dentro do teto de tempo', () => {
    const base: PecaResolvida[] = [caixa('alvo', 0.2, 0.3855, 0.02, 0.78), caixa('baixo', 0.0125, 0.198, 0.02, 0.78)];
    for (let i = 0; i < 1500; i += 1) {
      // Peças distantes (outra faixa de X) em colunas variadas: a varredura inicial tem de percorrer todas.
      const x = 2 + (i % 20) * 0.05;
      const z = 0.02 + Math.floor(i / 20) * 0.02;
      base.push(caixa(`extra_${i}`, z, z + 0.018, x, x + 0.04));
    }
    let leituras = 0;
    const pecas = new Proxy(base, {
      get(alvo, prop, receptor) {
        leituras += 1;
        return Reflect.get(alvo, prop, receptor) as unknown;
      },
    });

    const limiteTotalMm = limiteTotalDaFace(pecas, 'alvo', 2, 'min');
    expect(limiteTotalMm).toBe(187.5);
    const leiturasAposLimite = leituras;
    expect(leiturasAposLimite).toBeGreaterThan(0);

    const arr: ArrastoPecaState = {
      pecaId: 'alvo', indice: 0, eixo: 2, face: 'min', mover: false, pid: 1,
      centro: { x: 0.4, y: -0.009, z: 0.2 }, p0: { x: 0.4, y: -0.009, z: 0.2 },
      faceMm: 200, box: { min: [0.02, -0.018, 0.2], max: [0.78, 0, 0.3855] },
      extensaoMm: 185.5, moverEixo: null, alvos: [], ctx: null, limiteTotalMm,
      digitado: '', brutoMm: 0,
      vivo: { valorMm: 0, totalMm: 185.5, variacaoMm: 0, alvo: null, faceDoAlvo: null },
    };
    const t0 = performance.now();
    for (let i = 0; i < 1000; i += 1) {
      const r = calcularPecaArrasto(arr, -((i % 80) + 1), { shiftKey: false, altKey: false });
      expect(r.totalMm).toBeLessThanOrEqual(187.5);
    }
    const dt = performance.now() - t0;
    // Nenhuma leitura nova das peças depois de calcular o limite uma vez.
    expect(leituras).toBe(leiturasAposLimite);
    expect(dt).toBeLessThan(1000);
  });
});
