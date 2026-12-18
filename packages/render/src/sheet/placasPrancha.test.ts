import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, type Component, type Project, type SheetViewport } from '@hestia/model';
import { mepSheetPartsOf, mepSheetSizeMm } from './mepTables.ts';

function cena(...componentes: Component[]): Project {
  const p = createEmptyProject('placas');
  const saida = structuredClone(familiaDaBiblioteca('fam_inc_placa_saida')!);
  const extintor = structuredClone(familiaDaBiblioteca('fam_inc_extintor_pqs')!);
  p.componentFamilies = { [saida.id]: saida, [extintor.id]: extintor };
  for (const c of componentes) p.elements[c.id] = c;
  return p;
}

function comp(id: string, familyId = 'fam_inc_placa_saida', extra: Partial<Component> = {}): Component {
  return {
    id, kind: 'component', familyId, typeId: familyId === 'fam_inc_placa_saida' ? 'p300' : null,
    levelId: 'lv_0', order: 0, x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: id, ...extra,
    ...(familyId === 'fam_inc_placa_saida' ? { values: { conteudo: 'saida_direita', ...extra.values } } : {}),
  };
}

function viewport(p: Project, view: Parameters<typeof mepSheetSizeMm>[1]): SheetViewport {
  return { id: 'vp', view, at: { x: 20, y: 20 }, size: mepSheetSizeMm(p, view)!, scale: 100 };
}

describe('legenda numerada das placas na prancha', () => {
  it('uma linha por combinação, numerada, junto da legenda de incêndio existente', () => {
    const p = cena(
      comp('p1', 'fam_inc_placa_saida', { order: 1 }),
      comp('p2', 'fam_inc_placa_saida', { order: 2 }),
      comp('p3', 'fam_inc_placa_saida', { order: 3, values: { tecnologia: 'iluminada' } }),
      comp('e1', 'fam_inc_extintor_pqs', { order: 4 }),
    );
    const view = { kind: 'mepLegend' as const, levelId: 'lv_0' };
    const vp = viewport(p, view);
    const textos = mepSheetPartsOf(p, vp, view).texts.map((x) => x.text);
    expect(textos).toContain('Legenda de incêndio');
    expect(textos).toContain('Legenda de sinalização');
    expect(textos).toContain('Extintor de pó químico');
    expect(textos).toContain('SAÍDA → · Fotoluminescente · Simples · 300 × 150 mm');
    expect(textos).toContain('SAÍDA → · Iluminada · Simples · 300 × 150 mm');
    expect(textos).toContain('1');
    expect(textos).toContain('2');
    // Duas combinações: os dois rótulos aparecem uma vez cada.
    expect(textos.filter((t) => t === 'SAÍDA → · Fotoluminescente · Simples · 300 × 150 mm')).toHaveLength(1);
  });

  it('a legenda cresce com as linhas de incêndio e de placas', () => {
    const vazio = createEmptyProject('vazio');
    const view = { kind: 'mepLegend' as const, levelId: 'lv_0' };
    const p = cena(comp('p1'));
    expect(mepSheetSizeMm(p, view)!.h).toBeGreaterThan(mepSheetSizeMm(vazio, view)!.h);
  });

  it('quantitativo de placas na prancha: título e uma linha por combinação com a quantidade', () => {
    const p = cena(
      comp('p1', 'fam_inc_placa_saida', { order: 1 }),
      comp('p2', 'fam_inc_placa_saida', { order: 2 }),
      comp('p3', 'fam_inc_placa_saida', { order: 3, values: { tecnologia: 'iluminada' } }),
    );
    const view = { kind: 'mepTable' as const, table: 'placas' as const };
    const vp = viewport(p, view);
    const textos = mepSheetPartsOf(p, vp, view).texts.map((x) => x.text);
    expect(textos).toContain('Quantitativos de sinalização');
    expect(textos).toContain('SAÍDA → · Fotoluminescente · Simples · 300 × 150 mm');
    expect(textos).toContain('SAÍDA → · Iluminada · Simples · 300 × 150 mm');
    expect(textos).toContain('2');
    expect(textos).toContain('1');
    const en = mepSheetPartsOf(p, vp, view, 'en').texts.map((x) => x.text);
    expect(en).toContain('Safety sign quantities');
  });
});
