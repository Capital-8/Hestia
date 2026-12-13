import { describe, expect, it } from 'vitest';
import {
  makePool,
  poolArea,
  poolAverageDepth,
  poolDefaultMepPoints,
  poolEdgePerimeter,
  poolMepPointCompatible,
  poolMepPointsOf,
  poolOutline,
  poolTypeOf,
  poolTypes,
  poolWaterArea,
  poolWaterDepth,
  poolWaterRing,
  type Pool,
} from './index.ts';

/*
 * Piscina (decisão do dono, 13/12): tipos prontos, formas, contorno livre, água, quantitativos e pontos MEP.
 * Todos os valores de referência são LITERAIS, escritos à mão a partir da geometria, nunca calculados pelo código testado.
 */

const TIPOS = Object.fromEntries(poolTypes('pt').map((t) => [t.id, t]));
const tipo = (id: string) => TIPOS[id]!;

let seq = 0;
const piscina = (over: Partial<Pool> = {}): Pool => ({
  ...makePool({ id: `p${++seq}`, levelId: 'lv_0', typeId: 'pool_alvenaria' }),
  order: 0,
  ...over,
});

const bounds = (ring: ReadonlyArray<{ x: number; y: number }>) => ({
  minX: Math.min(...ring.map((q) => q.x)),
  maxX: Math.max(...ring.map((q) => q.x)),
  minY: Math.min(...ring.map((q) => q.y)),
  maxY: Math.max(...ring.map((q) => q.y)),
});

describe('tipos prontos e duplicáveis', () => {
  it('são cinco, na ordem do catálogo', () => {
    expect(poolTypes('pt').map((t) => t.id)).toEqual(['pool_alvenaria', 'pool_vinil', 'pool_prainha', 'pool_spa', 'pool_espelho']);
  });

  it('alvenaria com pastilha: profundidade, caixa, revestimentos, borda e água abaixo da borda, literais', () => {
    expect(tipo('pool_alvenaria')).toMatchObject({
      depth: 1.4,
      boxThickness: 0.2,
      floorMaterialId: 'mat_ceramica',
      wallMaterialId: 'mat_ceramica',
      edgeMaterialId: 'mat_pedra',
      edgeWidth: 0.3,
      waterDrop: 0.15,
      waterMaterialId: 'mat_agua',
      defaultWidth: 4,
      defaultLength: 8,
    });
  });

  it('vinil, prainha, spa e espelho d’água trazem seus valores típicos', () => {
    expect(tipo('pool_vinil')).toMatchObject({ depth: 1.3, boxThickness: 0.15, floorMaterialId: 'mat_pvc' });
    expect(tipo('pool_prainha').defaultInternals).toEqual([{ id: 'beach', kind: 'beach', width: 3, length: 1.2, depth: 0.3 }]);
    expect(tipo('pool_spa')).toMatchObject({ depth: 0.8, boxThickness: 0.15 });
    expect(tipo('pool_spa').defaultInternals?.map((i) => i.kind)).toEqual(['bench']);
    expect(tipo('pool_espelho')).toMatchObject({ depth: 0.4, defaultWidth: 2, defaultLength: 6 });
  });

  it('tipo ausente no arquivo cai no primeiro do projeto', () => {
    expect(poolTypeOf(undefined, 'nao_existe').id).toBe('pool_alvenaria');
  });
});

describe('forma retangular por medidas', () => {
  const pool = piscina({ params: { center: { x: 10, y: 5 }, width: 4, length: 8 } });

  it('contorno externo literal de 4×8 em torno do centro', () => {
    expect(poolOutline(pool, tipo('pool_alvenaria'))).toEqual([
      { x: 8, y: 1 },
      { x: 12, y: 1 },
      { x: 12, y: 9 },
      { x: 8, y: 9 },
    ]);
  });

  it('área 32 m², perímetro de borda 24 m e água recuada pela borda', () => {
    expect(poolArea(pool, tipo('pool_alvenaria'))).toBeCloseTo(32, 6);
    expect(poolEdgePerimeter(pool, tipo('pool_alvenaria'))).toBeCloseTo(24, 6);
    expect(poolWaterArea(pool, tipo('pool_alvenaria'))).toBeCloseTo(25.16, 6);
    expect(poolWaterRing(pool, tipo('pool_alvenaria'))).toHaveLength(4);
    expect(bounds(poolWaterRing(pool, tipo('pool_alvenaria')))).toEqual({ minX: 8.3, maxX: 11.7, minY: 1.3, maxY: 8.7 });
  });

  it('rotação de 90° troca as medidas aparentes mantendo a área', () => {
    const girada = piscina({ params: { center: { x: 0, y: 0 }, width: 4, length: 8, rotation: Math.PI / 2 } });
    const b = bounds(poolOutline(girada, tipo('pool_alvenaria')));
    expect(b.minX).toBeCloseTo(-4, 6);
    expect(b.maxX).toBeCloseTo(4, 6);
    expect(b.minY).toBeCloseTo(-2, 6);
    expect(b.maxY).toBeCloseTo(2, 6);
    expect(poolArea(girada, tipo('pool_alvenaria'))).toBeCloseTo(32, 6);
  });

  it('largura e comprimento ausentes usam o padrão do tipo (4×8)', () => {
    expect(bounds(poolOutline(piscina({ params: { center: { x: 0, y: 0 } } }), tipo('pool_alvenaria')))).toEqual({ minX: -2, maxX: 2, minY: -4, maxY: 4 });
  });
});

describe('forma em L, oval e redonda', () => {
  it('em L: contorno literal com o braço de 2 m e área 16 m²', () => {
    const pool = piscina({ shape: 'lshape', params: { center: { x: 0, y: 0 }, width: 4, length: 6, legWidth: 2 } });
    expect(poolOutline(pool, tipo('pool_alvenaria'))).toEqual([
      { x: -2, y: -3 },
      { x: 2, y: -3 },
      { x: 2, y: -1 },
      { x: 0, y: -1 },
      { x: 0, y: 3 },
      { x: -2, y: 3 },
    ]);
    expect(poolArea(pool, tipo('pool_alvenaria'))).toBeCloseTo(16, 6);
  });

  it('oval: área de elipse π·rx·ry amostrada em 48 lados', () => {
    const pool = piscina({ shape: 'oval', params: { center: { x: 0, y: 0 }, rx: 2, ry: 3 } });
    expect(poolOutline(pool, tipo('pool_alvenaria'))).toHaveLength(48);
    expect(poolArea(pool, tipo('pool_alvenaria'))).toBeCloseTo(18.796, 2);
    expect(bounds(poolOutline(pool, tipo('pool_alvenaria')))).toEqual({ minX: -2, maxX: 2, minY: -3, maxY: 3 });
  });

  it('redonda por centro e raio: área de círculo amostrada em 48 lados', () => {
    const pool = piscina({ shape: 'circle', params: { center: { x: 1, y: 2 }, radius: 2 } });
    expect(poolOutline(pool, tipo('pool_alvenaria'))).toHaveLength(48);
    expect(poolArea(pool, tipo('pool_alvenaria'))).toBeCloseTo(12.531, 2);
    expect(bounds(poolOutline(pool, tipo('pool_alvenaria')))).toEqual({ minX: -1, maxX: 3, minY: 0, maxY: 4 });
  });
});

describe('contorno livre (linhas e arcos já amostrados)', () => {
  const contorno = [
    { x: 0, y: 0 },
    { x: 4, y: 0 },
    { x: 4, y: 3 },
  ];

  it('usa o polígono gravado e ignora os parâmetros da forma pronta', () => {
    const pool = piscina({ shape: 'free', boundary: contorno, params: { center: { x: 99, y: 99 }, width: 50, length: 50 } });
    expect(poolOutline(pool, tipo('pool_alvenaria'))).toEqual(contorno);
    expect(poolArea(pool, tipo('pool_alvenaria'))).toBeCloseTo(6, 6);
    expect(poolEdgePerimeter(pool, tipo('pool_alvenaria'))).toBeCloseTo(12, 6);
  });

  it('furo interno desconta a área', () => {
    const pool = piscina({
      shape: 'free',
      boundary: [
        { x: 0, y: 0 },
        { x: 4, y: 0 },
        { x: 4, y: 4 },
        { x: 0, y: 4 },
      ],
      holes: [
        [
          { x: 1, y: 1 },
          { x: 2, y: 1 },
          { x: 2, y: 2 },
          { x: 1, y: 2 },
        ],
      ],
    });
    expect(poolArea(pool, tipo('pool_alvenaria'))).toBeCloseTo(15, 6);
  });

  it('contorno com menos de três pontos não vira polígono', () => {
    const pool = piscina({ shape: 'free', boundary: [{ x: 0, y: 0 }, { x: 1, y: 1 }] });
    expect(poolArea(pool, tipo('pool_alvenaria'))).toBe(0);
    expect(poolWaterArea(pool, tipo('pool_alvenaria'))).toBe(0);
  });
});

describe('profundidade média e fundo inclinado', () => {
  const pool = piscina({ params: { center: { x: 0, y: 0 }, width: 4, length: 8 } });

  it('sem fundo inclinado vale a profundidade do tipo', () => {
    expect(poolAverageDepth(pool, tipo('pool_alvenaria'))).toBe(1.4);
  });

  it('fundo inclinado usa a média entre raso (0,8) e fundo (1,4)', () => {
    const inclinada = piscina({ internals: [{ id: 'slope', kind: 'slope', depth: 0.8, deepDepth: 1.4, length: 4 }] });
    expect(poolAverageDepth(inclinada, tipo('pool_alvenaria'))).toBeCloseTo(1.1, 6);
  });

  it('os elementos internos do tipo valem quando a piscina não grava os seus', () => {
    const spa = piscina({ typeId: 'pool_spa', params: { center: { x: 0, y: 0 }, width: 2.2, length: 2.2 } });
    expect(spa.internals).toBeUndefined();
    expect(poolAverageDepth(spa, tipo('pool_spa'))).toBe(0.8);
  });
});

describe('pontos de ligação MEP (skimmer, retorno, dreno e iluminação)', () => {
  const pool = piscina({ params: { center: { x: 0, y: 0 }, width: 4, length: 8 } });
  const pontos = poolDefaultMepPoints(pool, tipo('pool_alvenaria'));

  it('quatro pontos padrão, com cotas abaixo da linha d’água', () => {
    expect(pontos.map((x) => [x.kind, x.at.x, x.at.y, x.z])).toEqual([
      ['skimmer', 2, 0, 1.2],
      ['return', -2, 0, 0.5],
      ['drain', 0, 0, 0],
      ['light', 0, 4, 0.75],
    ]);
  });

  it('pontos gravados substituem os padrão', () => {
    const gravados = piscina({ mepPoints: [{ id: 's', kind: 'skimmer', at: { x: 1, y: 1 }, z: 0.9 }] });
    expect(poolMepPointsOf(gravados, tipo('pool_alvenaria'))).toEqual([{ id: 's', kind: 'skimmer', at: { x: 1, y: 1 }, z: 0.9 }]);
  });

  it('ponto sem sistema vale o hidráulico padrão; com sistema precisa existir no projeto', () => {
    expect(poolMepPointCompatible({ id: 'a', kind: 'return', at: { x: 0, y: 0 }, z: 0 }, undefined)).toBe(true);
    expect(poolMepPointCompatible({ id: 'b', kind: 'return', at: { x: 0, y: 0 }, z: 0, sistemaId: 'sys_hid' }, undefined)).toBe(false);
    expect(poolMepPointCompatible({ id: 'b', kind: 'return', at: { x: 0, y: 0 }, z: 0, sistemaId: 'sys_hid' }, { sys_hid: { disciplina: 'hidrossanitario' } })).toBe(true);
  });
});

describe('água', () => {
  it('profundidade da água é a do tipo menos a altura abaixo da borda', () => {
    expect(poolWaterDepth(tipo('pool_alvenaria'))).toBeCloseTo(1.25, 6);
    expect(poolWaterDepth(tipo('pool_spa'))).toBeCloseTo(0.7, 6);
  });
});
