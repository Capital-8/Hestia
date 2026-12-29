import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { migrateProject, projectSheets, type Project } from '@hestia/model';
import { buildSheetDrawList } from './build.ts';
import { sheetCacheStats } from './partsCache.ts';

const casos = [
  { numero: 'A-02', modelo: 'casa-vitrine.hestia.json', hash: '739436840bf06dc8cf06d8c9974f8c31edd8c44da4291db471fcc041cf7e9630', paths: 2758, fills: 740, texts: 154, hatch: 1328 },
  { numero: 'A-03', modelo: 'casa-vitrine.hestia.json', hash: 'f3236cd4f8a81702a9b77d19e9c5713e162b55f502e11f2fe9b4b9133e7c3fb8', paths: 4851, fills: 691, texts: 171, hatch: 3255 },
  // A-05 (cortes): o solo cortado passou a descer até a linha reta do fundo; só mudam os polígonos do solo e os traços da hachura dele.
  // Com a implantação (rua e terreno mais largo na casa vitrine) a A-05 corta mais solo: mais traços de hachura.
  // Janela cortada: as linhas de dentro do vão que não cabem no papel afinam (bloco preto); mesmas contagens.
  { numero: 'A-05', modelo: 'casa-vitrine.hestia.json', hash: '86be38346c198528ef19bf5cd99d61fd17d48a6a07b9def8db72df4a9fb4857f', paths: 20024, fills: 300, texts: 81, hatch: 19351 },
  { numero: 'E-101', modelo: 'casa-vitrine-estrutural.hestia.json', hash: 'acf7440df6e4885e000b9d1e76f828c52281cb1c8f909013042788358b677f3d', paths: 182, fills: 96, texts: 86, hatch: 0 },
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
