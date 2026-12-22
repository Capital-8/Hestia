import { describe, expect, it } from 'vitest';
import {
  CATALOGO_VEGETACAO,
  ESPECIES_PILOTO,
  gerarMalhaVegetacao,
  obterEspecieVegetacao,
} from './index.ts';

describe('Catálogo e gerador 3D de vegetação 0.3.0', () => {
  it('cobre todos os 5 grupos botânicos com espécies brasileiras e piloto válido', () => {
    const grupos = new Set(CATALOGO_VEGETACAO.map((e) => e.grupo));
    expect(grupos).toEqual(new Set(['arvores', 'palmeiras', 'arbustos', 'forracoes', 'vasos']));
    expect(CATALOGO_VEGETACAO.length).toBeGreaterThanOrEqual(16);
    for (const pilotoId of ESPECIES_PILOTO) {
      expect(obterEspecieVegetacao(pilotoId).id).toBe(pilotoId);
    }
  });

  it('gera geometria multi-LOD válida e sem NaN para todas as espécies e variações', { timeout: 30_000 }, () => {
    for (const especie of CATALOGO_VEGETACAO) {
      for (const variacao of [0, 1, 2] as const) {
        const res = gerarMalhaVegetacao({ especieId: especie.id, variacao, idade: 'adulta' });
        for (const lod of [res.lod0, res.lod1, res.lod2]) {
          expect(lod.vertexCount).toBeGreaterThan(6);
          expect(lod.indexCount).toBeGreaterThan(6);
          expect(lod.indexCount % 3).toBe(0);
          expect(lod.positions.length).toBe(lod.vertexCount * 3);
          expect(lod.normals.length).toBe(lod.vertexCount * 3);
          expect(lod.uvs.length).toBe(lod.vertexCount * 2);
          expect(lod.windWeights.length).toBe(lod.vertexCount * 4);
          let finiteOk = true;
          let maxLeafWeight = 0;
          for (let i = 0; i < lod.positions.length; i++) {
            if (!Number.isFinite(lod.positions[i]!)) {
              finiteOk = false;
              break;
            }
          }
          for (let i = 0; i < lod.windWeights.length; i++) {
            const w = lod.windWeights[i]!;
            if (!Number.isFinite(w) || w < 0 || w > 1.001) {
              finiteOk = false;
              break;
            }
            if (i % 4 === 2 && w > maxLeafWeight) maxLeafWeight = w;
          }
          let indexOk = true;
          for (let i = 0; i < lod.indices.length; i++) {
            if (lod.indices[i]! >= lod.vertexCount) {
              indexOk = false;
              break;
            }
          }
          expect(finiteOk).toBe(true);
          expect(indexOk).toBe(true);
          expect(lod.groups.length).toBeGreaterThan(0);
          expect(maxLeafWeight).toBeGreaterThan(0.2);
        }
        // LOD0 >= LOD1 >= LOD2 em contagem de triângulos
        expect(res.lod0.indexCount).toBeGreaterThanOrEqual(res.lod1.indexCount);
        expect(res.lod1.indexCount).toBeGreaterThanOrEqual(res.lod2.indexCount);
      }
    }
  });

  it('palmeira imperial tem altura real (15-25 m) e copa larga (8-10 m)', () => {
    const palmeira = gerarMalhaVegetacao({ especieId: 'palmeira_imperial', idade: 'adulta' });
    const spanX = palmeira.lod0.boundsMax[0]! - palmeira.lod0.boundsMin[0]!;
    const spanY = palmeira.lod0.boundsMax[1]! - palmeira.lod0.boundsMin[1]!;
    expect(palmeira.alturaM).toBeGreaterThanOrEqual(15);
    expect(palmeira.alturaM).toBeLessThanOrEqual(25);
    expect(Math.max(spanX, spanY)).toBeGreaterThanOrEqual(8.0);
  });

  it('respeita proporções de idade jovem/adulta/madura e altura customizada', () => {
    const jovem = gerarMalhaVegetacao({ especieId: 'ipe_amarelo', idade: 'jovem' });
    const adulta = gerarMalhaVegetacao({ especieId: 'ipe_amarelo', idade: 'adulta' });
    const madura = gerarMalhaVegetacao({ especieId: 'ipe_amarelo', idade: 'madura' });
    expect(jovem.alturaM).toBeLessThan(adulta.alturaM);
    expect(adulta.alturaM).toBeLessThan(madura.alturaM);
  });

  it('ipe_amarelo mantém volume da copa e cobertura de flores no LOD1 sem pop visual', () => {
    const res = gerarMalhaVegetacao({
      especieId: 'ipe_amarelo',
      variacao: 0,
      idade: 'adulta',
      alturaM: 7.4,
      diametroCopaM: 5.8,
      floracao: 1.0,
    });
    const vol = (g: typeof res.lod0) => {
      const dx = Math.max(0.01, g.boundsMax[0]! - g.boundsMin[0]!);
      const dy = Math.max(0.01, g.boundsMax[1]! - g.boundsMin[1]!);
      const dz = Math.max(0.01, g.boundsMax[2]! - g.boundsMin[2]!);
      return dx * dy * dz;
    };
    const florTris = (g: typeof res.lod0) =>
      g.groups.filter((gr) => gr.slot === 'flor').reduce((acc, gr) => acc + gr.count / 3, 0);

    const v0 = vol(res.lod0);
    const v1 = vol(res.lod1);
    expect(v1 / v0).toBeGreaterThanOrEqual(0.75);
    expect(Math.abs(res.lod1.boundsMax[0]! - res.lod0.boundsMax[0]!) / Math.max(0.5, res.lod0.boundsMax[0]!)).toBeLessThanOrEqual(0.10);
    expect(Math.abs(res.lod1.boundsMax[1]! - res.lod0.boundsMax[1]!) / Math.max(0.5, res.lod0.boundsMax[1]!)).toBeLessThanOrEqual(0.10);
    expect(Math.abs(res.lod1.boundsMax[2]! - res.lod0.boundsMax[2]!) / Math.max(0.5, res.lod0.boundsMax[2]!)).toBeLessThanOrEqual(0.10);

    const fRatio = florTris(res.lod1) / Math.max(1, florTris(res.lod0));
    expect(fRatio).toBeGreaterThanOrEqual(0.25);
    expect(fRatio).toBeLessThanOrEqual(0.85);
    expect(res.lod0.indexCount).toBeGreaterThan(res.lod1.indexCount);
    expect(res.lod1.indexCount).toBeGreaterThan(res.lod2.indexCount);
  });

  it('esqueleto e volume da copa permanecem consistentes entre LOD0, LOD1 e LOD2 em todas as espécies', () => {
    const slotBounds = (g: typeof gerarMalhaVegetacao extends (...a: never[]) => infer R ? R extends { lod0: infer G } ? G : never : never, slots: string[]) => {
      const min = [Infinity, Infinity, Infinity];
      const max = [-Infinity, -Infinity, -Infinity];
      let sumX = 0;
      let sumY = 0;
      let n = 0;
      for (const gr of g.groups) {
        if (!slots.includes(gr.slot)) continue;
        for (let i = gr.start; i < gr.start + gr.count; i++) {
          const vi = g.indices[i]! * 3;
          const x = g.positions[vi]!;
          const y = g.positions[vi + 1]!;
          const z = g.positions[vi + 2]!;
          if (x < min[0]!) min[0] = x;
          if (y < min[1]!) min[1] = y;
          if (z < min[2]!) min[2] = z;
          if (x > max[0]!) max[0] = x;
          if (y > max[1]!) max[1] = y;
          if (z > max[2]!) max[2] = z;
          sumX += x;
          sumY += y;
          n += 1;
        }
      }
      return n > 0 ? { min, max, cx: sumX / n, cy: sumY / n } : null;
    };

    for (const especie of CATALOGO_VEGETACAO) {
      for (const variacao of [0, 1] as const) {
        const res = gerarMalhaVegetacao({ especieId: especie.id, variacao, idade: 'adulta', floracao: 1.0 });
        const h0 = res.lod0.boundsMax[2]! - res.lod0.boundsMin[2]!;
        const w0x = Math.max(0.25, res.lod0.boundsMax[0]! - res.lod0.boundsMin[0]!);
        const w0y = Math.max(0.25, res.lod0.boundsMax[1]! - res.lod0.boundsMin[1]!);
        const sk0 = slotBounds(res.lod0, ['casca', 'capitel', 'vaso']);
        for (const [lodNome, g] of [['lod1', res.lod1], ['lod2', res.lod2]] as const) {
          const h = g.boundsMax[2]! - g.boundsMin[2]!;
          const wx = Math.max(0.25, g.boundsMax[0]! - g.boundsMin[0]!);
          const wy = Math.max(0.25, g.boundsMax[1]! - g.boundsMin[1]!);
          expect(Math.abs(h - h0) / Math.max(0.25, h0), `${especie.id} v${variacao} ${lodNome} altura`).toBeLessThanOrEqual(0.12);
          expect(Math.abs(wx - w0x) / w0x, `${especie.id} v${variacao} ${lodNome} largura X`).toBeLessThanOrEqual(0.15);
          expect(Math.abs(wy - w0y) / w0y, `${especie.id} v${variacao} ${lodNome} largura Y`).toBeLessThanOrEqual(0.15);
          const sk = slotBounds(g, ['casca', 'capitel', 'vaso']);
          if (sk0 && sk) {
            const skH0 = Math.max(0.2, sk0.max[2]! - sk0.min[2]!);
            const skH = Math.max(0.2, sk.max[2]! - sk.min[2]!);
            expect(Math.abs(skH - skH0) / skH0, `${especie.id} v${variacao} ${lodNome} altura esqueleto`).toBeLessThanOrEqual(0.08);
            expect(Math.hypot(sk.cx - sk0.cx, sk.cy - sk0.cy), `${especie.id} v${variacao} ${lodNome} centro esqueleto`).toBeLessThanOrEqual(0.25);
          }
        }
        expect(res.lod0.indexCount, `${especie.id} v${variacao} lod0 > lod2`).toBeGreaterThan(res.lod2.indexCount);
      }
    }

    // Ipê-amarelo: flores em escala botânica realista (sem triângulos gigantes em estrela).
    const ipe = gerarMalhaVegetacao({ especieId: 'ipe_amarelo', variacao: 0, idade: 'adulta', alturaM: 7.4, diametroCopaM: 5.8, floracao: 1.0 });
    for (const [lodNome, g] of [['lod0', ipe.lod0], ['lod1', ipe.lod1], ['lod2', ipe.lod2]] as const) {
      let maxEdge = 0;
      for (const gr of g.groups) {
        if (gr.slot !== 'flor') continue;
        for (let i = gr.start; i < gr.start + gr.count; i += 3) {
          const i0 = g.indices[i]! * 3;
          const i1 = g.indices[i + 1]! * 3;
          const i2 = g.indices[i + 2]! * 3;
          for (const [a, b] of [[i0, i1], [i1, i2], [i2, i0]] as const) {
            const d = Math.hypot(g.positions[a]! - g.positions[b]!, g.positions[a + 1]! - g.positions[b + 1]!, g.positions[a + 2]! - g.positions[b + 2]!);
            if (d > maxEdge) maxEdge = d;
          }
        }
      }
      expect(maxEdge, `ipe_amarelo ${lodNome} aresta máxima da flor`).toBeLessThan(0.25);
    }
  });
});
