import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, type Component, type Familia, type Project, type SheetViewport } from '@hestia/model';
import { mepSheetPartsOf, mepSheetSizeMm } from './mepTables.ts';

function cena(): Project {
  const p = createEmptyProject('preventivo');
  const familias: Record<string, Familia> = {};
  for (const id of ['fam_inc_extintor_pqs', 'fam_inc_bloco_emergencia', 'fam_inc_placa_saida']) {
    const f = familiaDaBiblioteca(id);
    if (f) familias[id] = structuredClone(f);
  }
  p.componentFamilies = familias;
  const c = (id: string, familyId: string, order: number, extra: Partial<Component> = {}): Component => ({
    id, kind: 'component', familyId, typeId: familyId === 'fam_inc_placa_saida' ? 'p300' : null,
    levelId: 'lv_0', order, x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: id, ...extra,
  });
  p.elements.ext1 = c('ext1', 'fam_inc_extintor_pqs', 1, { typeId: 'pqs6' });
  p.elements.ext2 = c('ext2', 'fam_inc_extintor_pqs', 2, { typeId: 'pqs6' });
  p.elements.bloco = c('bloco', 'fam_inc_bloco_emergencia', 3);
  p.elements.placa1 = c('placa1', 'fam_inc_placa_saida', 4, { values: { conteudo: 'saida_direita' } });
  p.elements.placa2 = c('placa2', 'fam_inc_placa_saida', 5, { values: { conteudo: 'saida_direita' } });
  return p;
}

function viewport(p: Project, view: Parameters<typeof mepSheetSizeMm>[1]): SheetViewport {
  return { id: 'vp', view, at: { x: 20, y: 20 }, size: mepSheetSizeMm(p, view)!, scale: 100 };
}

describe('legenda numerada única e quantitativo do preventivo na prancha', () => {
  it('a legenda numera itens e placas em sequência única, sem repetir o número', () => {
    const p = cena();
    const view = { kind: 'mepLegend' as const, levelId: 'lv_0' };
    const vp = viewport(p, view);
    const textos = mepSheetPartsOf(p, vp, view).texts.map((t) => t.text);
    expect(textos).toContain('Legenda de incêndio');
    expect(textos).toContain('Extintor de pó químico');
    expect(textos).toContain('Bloco de emergência');
    expect(textos).toContain('SAÍDA → · Fotoluminescente · Simples · 300 × 150 mm');
    for (const n of ['1', '2', '3']) expect(textos).toContain(n);
    expect(textos).not.toContain('4');
  });

  it('a tabela do preventivo na prancha traz número, rótulo, tipo e quantidade', () => {
    const p = cena();
    const view = { kind: 'mepTable' as const, table: 'incendio' as const };
    const vp = viewport(p, view);
    const textos = mepSheetPartsOf(p, vp, view).texts.map((t) => t.text);
    expect(textos).toContain('Quantitativo do preventivo');
    expect(textos).toContain('Extintor de pó químico');
    expect(textos).toContain('Extintor PQS 6 kg');
    expect(textos).toContain('2');
    expect(textos).toContain('SAÍDA → · Fotoluminescente · Simples · 300 × 150 mm');
    const en = mepSheetPartsOf(p, vp, view, 'en').texts.map((t) => t.text);
    expect(en).toContain('Fire protection quantities');
  });
});
