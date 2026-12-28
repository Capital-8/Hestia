import { describe, expect, it } from 'vitest';
import { tracar } from './contorno.ts';
import { gradiente, type Raster } from './imagem.ts';
import type { V2 } from './linear.ts';

/** Janela escura (borda fraca) num corpo cinza, com reflexos muito claros a poucos px por dentro da borda de cima. */
function janela(): Raster {
  const [largura, altura] = [400, 260];
  const rgb = new Uint8ClampedArray(largura * altura * 3);
  const topo = (x: number): number => 60 + 30 * ((x - 200) / 140) ** 2;
  for (let y = 0; y < altura; y++) {
    for (let x = 0; x < largura; x++) {
      let tom = 90;
      if (x >= 60 && x <= 340 && y >= topo(x) && y <= 200) {
        tom = 40;
        const fundo = y - topo(x);
        if (fundo > 6 && fundo < 14 && Math.floor(x / 37) % 2 === 0) tom = 235;
      }
      rgb.fill(tom, (y * largura + x) * 3, (y * largura + x) * 3 + 3);
    }
  }
  return { largura, altura, rgb };
}

describe('traçado preso à borda', () => {
  it('não pula para o reflexo mais forte nem serrilha a borda', () => {
    const marcas: V2[] = [[62, 92], [110, 74], [160, 63], [200, 61], [250, 65], [300, 75], [338, 89], [339, 198], [200, 201], [61, 199]];
    const t = tracar(gradiente(janela()), marcas, { faixa: 12, fechado: true, quinas: new Set([0, 6, 7, 9]) });
    const emCima = t.pontos.filter(([x, y]) => x > 75 && x < 325 && y < 130);
    const erros = emCima.map(([x, y]) => Math.abs(y - (60 + 30 * ((x - 200) / 140) ** 2)));
    expect(Math.max(...erros)).toBeLessThan(2.5);
    const embaixo = t.pontos.filter(([x, y]) => x > 75 && x < 325 && y > 170);
    expect(Math.max(...embaixo.map(([, y]) => Math.abs(y - 200.5)))).toBeLessThan(1.5);
  });
});
