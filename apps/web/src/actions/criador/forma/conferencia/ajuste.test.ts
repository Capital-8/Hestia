import { describe, expect, it } from 'vitest';
import type { V2, V3 } from '../linear.ts';
import type { Vista } from '../vista.ts';
import { ajustar } from './ajuste.ts';
import type { EntradaFoto } from './foto.ts';
import { caixaDe, type CorpoVisto } from './tipos.ts';

/** Vista sem perspectiva: `u` é o eixo que vai para a direita (0 = x, 1 = y) e o z sobe. */
function orto(u: 0 | 1): Vista {
  const fundo = (u === 0 ? 1 : 0) as 0 | 1;
  return {
    largura: 500,
    altura: 400,
    // Meio pixel fora da grade: borda reta em cima de um pixel inteiro mudaria de linha com um erro de arredondamento.
    projetar: (p: V3) => [50.3 + p[u] * 0.5, 350.3 - p[2] * 0.5],
    raio: () => {
      const origem: V3 = [0, 0, 0];
      origem[fundo] = -1e6;
      return { origem, direcao: [fundo === 0 ? 1 : 0, fundo === 1 ? 1 : 0, 0] };
    },
  } as unknown as Vista;
}

/** Perfil de frente com a cintura funda em `cintura` mm de cada lado; pontos ao longo das bordas. */
function perfil(cintura: number): V2[] {
  const lado = Array.from({ length: 13 }, (_, i) => [800 - cintura * Math.sin((Math.PI * i) / 12), 50 * i] as V2);
  const topo = Array.from({ length: 9 }, (_, i) => [800 - 100 * i, 600] as V2);
  const esquerdo = lado.map(([x, z]) => [800 - x, z] as V2).reverse();
  const base = Array.from({ length: 7 }, (_, i) => [100 * (i + 1), 0] as V2);
  return [...lado, ...topo.slice(1, -1), ...esquerdo, ...base];
}

function prisma(contorno: V2[]): CorpoVisto {
  const n = contorno.length;
  const p: V3[] = [0, 200, 400].flatMap((y) => contorno.map(([x, z]) => [x, y, z] as V3));
  const t: [number, number, number][] = [];
  for (let k = 0; k < 2; k++) {
    for (let i = 0; i < n; i++) t.push([k * n + i, k * n + ((i + 1) % n), (k + 1) * n + ((i + 1) % n)], [k * n + i, (k + 1) * n + ((i + 1) % n), (k + 1) * n + i]);
  }
  // Tampas em leque pelo centro: o perfil é visto inteiro pelo centro.
  for (const y of [0, 400]) {
    const c = p.push([400, y, 300]) - 1;
    const base = y === 0 ? 0 : 2 * n;
    for (let i = 0; i < n; i++) t.push([c, base + i, base + ((i + 1) % n)]);
  }
  return { id: 'corpo', malha: { p, t }, material: null, forma: 'malha' };
}

function foto(nome: string, u: 0 | 1, contorno: V2[]): EntradaFoto {
  const vista = orto(u);
  const silhueta = contorno.map(([a, z]) => [50.3 + a * 0.5, 350.3 - z * 0.5] as V2);
  return { nome, vista, raster: { largura: 500, altura: 400, rgb: new Uint8ClampedArray(500 * 400 * 3) }, silhueta, partes: [] };
}

const lado: V2[] = [[0, 0], [400, 0], [400, 600], [0, 600]];
const frente = foto('frente', 0, perfil(50));
const perfilDeLado = foto('lado', 1, lado);

describe('ajuste automático', () => {
  it('leva o contorno para o traçado sem mudar as medidas de fora, e se repete', async () => {
    const modelo = [prisma(perfil(0))];
    const r = await ajustar(modelo, [frente, perfilDeLado]);
    expect(r.depois[0]!.medioMm).toBeLessThan(r.antes[0]!.medioMm * 0.6);
    expect(r.depois[1]!.medioMm).toBeLessThanOrEqual(r.antes[1]!.medioMm + 1);
    const [a, b] = [caixaDe(modelo[0]!.malha.p), caixaDe(r.corpos[0]!.malha.p)];
    for (let d = 0; d < 3; d++) expect([b.min[d], b.max[d]]).toEqual([expect.closeTo(a.min[d]!, 0), expect.closeTo(a.max[d]!, 0)]);
    const outra = await ajustar(modelo, [frente, perfilDeLado]);
    expect(outra.corpos).toEqual(r.corpos);
  });

  it('uma foto com a câmera errada fica de fora e não muda a forma que as outras confirmam', async () => {
    const modelo = [prisma(perfil(50))];
    const torta = foto('torta', 0, perfil(50).map(([x, z]) => [x * 1.25 + 120, z * 0.8] as V2));
    const r = await ajustar(modelo, [frente, perfilDeLado, torta]);
    expect(r.naoUsadas.map((n) => n.foto)).toEqual(['torta']);
    for (let i = 0; i < modelo[0]!.malha.p.length; i++) expect(Math.hypot(...[0, 1, 2].map((d) => r.corpos[0]!.malha.p[i]![d]! - modelo[0]!.malha.p[i]![d]!))).toBeLessThan(3);
  });

  it('cancelar devolve o móvel como estava', async () => {
    const modelo = [prisma(perfil(0))];
    const r = await ajustar(modelo, [frente], { cancelado: () => true });
    expect(r.cancelado).toBe(true);
    expect(r.corpos).toEqual(modelo);
  });
});
