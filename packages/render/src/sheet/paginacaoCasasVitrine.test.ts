import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { migrateProject, projectSheets, type Project } from '@hestia/model';
import { buildSheetDrawList } from './build.ts';
import { sheetCacheStats } from './partsCache.ts';

const casos = [
  { numero: 'A-02', modelo: 'casa-vitrine.hestia.json', hash: 'c4240d7ba2115061baa2c1c40f909ae61b62a5833c58f2496bb9db7eeb2ead94', paths: 2688, fills: 685, texts: 165, hatch: 1334 },
  { numero: 'A-03', modelo: 'casa-vitrine.hestia.json', hash: '665533432b5d09fc1f0b47902f21a4a4d3acc5e197818038456c5f29ef0df5c3', paths: 5192, fills: 690, texts: 197, hatch: 3408 },
  { numero: 'A-05', modelo: 'casa-vitrine.hestia.json', hash: '8615d2e3060b3d973c68c7d7c1addfd152f564a983fa9b2ef890f66c48199392', paths: 13224, fills: 316, texts: 43, hatch: 12650 },
  { numero: 'E-101', modelo: 'casa-vitrine-estrutural.hestia.json', hash: 'ef11c952ae1b7b03de640c8295b694810651a60584e87de8424c073171e1cdf4', paths: 175, fills: 95, texts: 84, hatch: 0 },
] as const;

describe('partes visíveis da casa-vitrine iguais às de antes do ajuste de desempenho', () => {
  it.each(casos)('$numero: desenho e contagens idênticos (hash literal)', ({ numero, modelo, hash, paths, fills, texts, hatch }) => {
    const p = migrateProject(JSON.parse(readFileSync(new URL(`../../../../modelos/${modelo}`, import.meta.url), 'utf8'))) as Project;
    const sheet = projectSheets(p).find((s) => s.number === numero);
    expect(sheet).toBeDefined();
    sheetCacheStats.clear();
    const lista = buildSheetDrawList(p, sheet!.id, 'pt');
    expect(lista).not.toBeNull();
    let nPaths = 0, nFills = 0, nTexts = 0, nHatch = 0;
    for (const g of lista!.groups) {
      nPaths += g.paths.length;
      nFills += g.fills.length;
      nTexts += g.texts.length;
      for (const s of g.paths) if (s.role === 'hatch') nHatch++;
    }
    expect({ paths: nPaths, fills: nFills, texts: nTexts, hatch: nHatch }).toEqual({ paths, fills, texts, hatch });
    expect(createHash('sha256').update(JSON.stringify(lista)).digest('hex')).toBe(hash);
  }, 120_000);
});
