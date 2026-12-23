import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildComponentSolids } from '../model3d/componentSolids.ts';
import type { Project, SheetViewport } from '@hestia/model';
import { tabelaDimensionamentoHidraulicoPartsOf } from './dimensionamentoHidraulico.ts';
import { mepSheetPartsOf, mepSheetSizeMm } from './mepTables.ts';
import { vista3dParts } from './vista3d.ts';

/*
 * Rejulgamento hidro 031 (RELATORIO-2): G2 (vista 3D da prancha com tubulação e aparelhos), G3 (nome legível do trecho na
 * tabela e sem trechos de 2 a 5 cm) e título hidráulico da legenda. Usa o modelo do julgamento quando presente.
 */

const CAMINHO_MODELO = join(homedir(), 'hestia-tools', 'julg-hidro-031', 's2', 'modelo-hidro.hestia.json');
const modelo = (): Project => JSON.parse(readFileSync(CAMINHO_MODELO, 'utf8')) as Project;

const vp = (view: SheetViewport['view'], size = { w: 180, h: 120 }): SheetViewport => ({ id: 'v', view, at: { x: 20, y: 20 }, size, scale: 100 });

describe('reprovados hidro 031: prancha', () => {
  it('G2: a vista 3D vetorial inclui a tubulação e os aparelhos (não só paredes)', () => {
    const p = modelo();
    const lv = p.levels[0]!.id;
    const lotes = buildComponentSolids(p, lv);
    expect(lotes.length).toBeGreaterThan(0);
    expect(lotes.reduce((s, b) => s + b.indices.length, 0)).toBeGreaterThan(1000);
    const semComponentes: Project = { ...p, elements: Object.fromEntries(Object.entries(p.elements).filter(([, e]) => e.kind !== 'component')) };
    const comTudo = vista3dParts(p, vp({ kind: '3d' })).paths;
    const soArquitetura = vista3dParts(semComponentes, vp({ kind: '3d' })).paths;
    expect(comTudo.length).toBeGreaterThan(soArquitetura.length);
    expect(JSON.stringify(comTudo)).not.toBe(JSON.stringify(soArquitetura));
  });

  it('G3: a tabela de dimensionamento não mostra id interno cm_* e omite trechos de 2 a 5 cm', () => {
    const p = modelo();
    const parts = tabelaDimensionamentoHidraulicoPartsOf(p, vp({ kind: 'tabelaDimensionamentoHidraulico' }, { w: 180, h: 130 }), 'pt');
    const textos = parts.texts.map((t) => t.text);
    expect(textos.some((t) => /^cm_/.test(t)), JSON.stringify(textos)).toBe(false);
    expect(textos).toContain('Trecho 1');
    expect(textos).not.toContain('0,05');
  });

  it('a legenda de um projeto só hidrossanitário sai com título hidráulico, nos sete idiomas', () => {
    const p = modelo();
    const view = { kind: 'mepLegend' as const, levelId: p.levels[0]!.id };
    const esperado: Record<'pt' | 'en' | 'es' | 'de' | 'fr' | 'it' | 'pl', string> = {
      pt: 'Legenda hidráulica',
      en: 'Plumbing legend',
      es: 'Leyenda hidráulica',
      de: 'Sanitärlegende',
      fr: 'Légende hydraulique',
      it: 'Legenda idraulica',
      pl: 'Legenda hydrauliczna',
    };
    for (const lang of Object.keys(esperado) as Array<keyof typeof esperado>) {
      const viewport: SheetViewport = { id: 'v', view, at: { x: 20, y: 20 }, size: mepSheetSizeMm(p, view, lang)!, scale: 100 };
      const textos = mepSheetPartsOf(p, viewport, view, lang).texts.map((t) => t.text);
      expect(textos, lang).toContain(esperado[lang]);
    }
  });
});
