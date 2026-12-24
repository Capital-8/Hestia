import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  ativarKernelExperimental,
  differenceClipper,
  multiArea,
  secaoOclusaoWasmCarregado,
  unirGruposSecaoWasm,
  unionClipper,
  type MultiPolygon,
} from '@hestia/geom';
import { caminhoDoWasm } from '../../geom/src/kernel/caminhoWasm.ts';
import {
  definirUsarSecaoOclusaoWasm,
  OCCLUSION_RANK,
  visibleParts,
  visiblePartsTs,
  type OcclusionItem,
} from './sectionOcclusion.ts';

const rectPoly = (x0: number, y0: number, x1: number, y1: number): MultiPolygon => [
  [
    [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ],
  ],
];

const symmetricDiff = (a: MultiPolygon, b: MultiPolygon): number => {
  if (a.length === 0 && b.length === 0) return 0;
  if (a.length === 0) return multiArea(b);
  if (b.length === 0) return multiArea(a);
  return multiArea(differenceClipper(a, b)) + multiArea(differenceClipper(b, a));
};

describe('secao_oclusao Rust/Wasm paridade', () => {
  beforeAll(async () => {
    const bytes = readFileSync(caminhoDoWasm());
    const estado = await ativarKernelExperimental({ bytes: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) });
    expect(estado.ativo).toBe(true);
    expect(secaoOclusaoWasmCarregado()).toBe(true);
    definirUsarSecaoOclusaoWasm(true);
  });

  it('bate com TS em oclusão simples e sobreposição parcial', () => {
    const items: OcclusionItem[] = [
      { depth: 3, rank: OCCLUSION_RANK.beyond, polygons: rectPoly(0, 0, 10, 4) },
      { depth: 1, rank: OCCLUSION_RANK.beyond, polygons: rectPoly(2, 0, 6, 3) },
      { depth: 2, rank: OCCLUSION_RANK.opening, polygons: rectPoly(4, 1, 8, 3.5) },
      { depth: 0, rank: OCCLUSION_RANK.cut, polygons: rectPoly(0, 0, 1, 4), cota: { bottom: 0, top: 4, wall: true } },
    ];
    const ts = visiblePartsTs(items);
    const rs = visibleParts(items);
    expect(rs.length).toBe(ts.length);
    for (let i = 0; i < ts.length; i++) {
      expect(symmetricDiff(ts[i]!, rs[i]!)).toBeLessThan(1e-5);
    }
  });

  it('bate com TS em regra de cota (parede embutida em laje/piso)', () => {
    const items: OcclusionItem[] = [
      { depth: 0, rank: OCCLUSION_RANK.cut, polygons: rectPoly(0, 0, 6, 3), cota: { bottom: 0, top: 3, wall: false } },
      { depth: 0, rank: OCCLUSION_RANK.cut, polygons: rectPoly(1.5, 0.5, 2.5, 2.5), cota: { bottom: 0.5, top: 2.5, wall: true } },
      { depth: 0, rank: OCCLUSION_RANK.cut, polygons: rectPoly(4, 0, 4.2, 3), cota: { bottom: 0, top: 3, wall: true } },
    ];
    const ts = visiblePartsTs(items);
    const rs = visibleParts(items);
    for (let i = 0; i < ts.length; i++) {
      expect(symmetricDiff(ts[i]!, rs[i]!)).toBeLessThan(1e-5);
    }
  });

  it('bate com TS em itens passivos e planos inclinados', () => {
    const items: OcclusionItem[] = [
      { depth: 0, rank: OCCLUSION_RANK.beyond, polygons: rectPoly(0, 0, 4, 2), plane: { c: 0, a: 1, b: 0 } },
      { depth: 2, rank: OCCLUSION_RANK.beyond, polygons: rectPoly(0, 0, 4, 2) },
      { depth: 0.5, rank: OCCLUSION_RANK.beyond, polygons: rectPoly(0.5, 0.5, 3.5, 1.5), passive: true },
      { depth: 1.5, rank: OCCLUSION_RANK.beyond, polygons: rectPoly(1, 0, 3, 2), plane: { c: 0.5, a: 0.25, b: 0.5 } },
    ];
    const ts = visiblePartsTs(items);
    const rs = visibleParts(items);
    for (let i = 0; i < ts.length; i++) {
      expect(symmetricDiff(ts[i]!, rs[i]!)).toBeLessThan(1e-4);
    }
  });

  it('descarta frestas residuais finas (MIN_VISIBLE_WIDTH) como TS', () => {
    const items: OcclusionItem[] = [
      { depth: 1, rank: OCCLUSION_RANK.beyond, polygons: rectPoly(0, 0, 5, 1) },
      { depth: 2, rank: OCCLUSION_RANK.beyond, polygons: rectPoly(0, 0, 5, 1.000004) },
    ];
    const ts = visiblePartsTs(items);
    const rs = visibleParts(items);
    expect(rs[1]!.length).toBe(0);
    expect(ts[1]!.length).toBe(0);
  });

  it('unirGruposSecaoWasm bate com unionClipper em múltiplos grupos e furos', () => {
    const g1 = [rectPoly(0, 0, 2, 2), rectPoly(2, 0, 4, 2), rectPoly(10, 0, 12, 2)];
    const g2 = [
      [[
        [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }],
        [{ x: 1, y: 1 }, { x: 1, y: 3 }, { x: 3, y: 3 }, { x: 3, y: 1 }],
      ]],
      rectPoly(3, 1, 5, 3),
    ];
    const g3: MultiPolygon[] = [];
    for (let i = 0; i < 20; i++) g3.push(rectPoly(i * 3, 0, i * 3 + 1.5, 1));
    const grupos = [g1, g2, g3];
    const res = unirGruposSecaoWasm(grupos);
    expect(res).not.toBeNull();
    expect(res!.length).toBe(3);
    for (let i = 0; i < grupos.length; i++) {
      const expected = unionClipper(...grupos[i]!);
      expect(symmetricDiff(expected, res![i]!)).toBeLessThan(1e-5);
    }
  });
});
