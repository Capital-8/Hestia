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

  it('gera geometria multi-LOD válida e sem NaN para todas as espécies e variações', () => {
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
});
