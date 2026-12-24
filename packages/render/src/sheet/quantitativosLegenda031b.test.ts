import { describe, expect, it } from 'vitest';
import { BIBLIOTECA_MEP, createEmptyProject, familiaDaBiblioteca, type Component, type Familia, type Project } from '@hestia/model';
import { mepSheetPartsOf, mepSheetSizeMm } from './mepTables.ts';

function familia(id: string): Familia {
  const f = BIBLIOTECA_MEP.find((x) => x.id === id) ?? familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return structuredClone(f);
}

function comp(p: Project, id: string, familyId: string, extra: Partial<Component> = {}): Component {
  const c = { id, kind: 'component', familyId, typeId: null, levelId: 'lv_0', order: 1, x: 1, y: 1, z: 0, rotation: 0, mirrored: false, mark: id, ...extra } as Component;
  p.elements[id] = c;
  return c;
}

describe('item 4: tabela de quantitativos hidráulicos legível nos sete idiomas', () => {
  const rotulos: Record<'pt' | 'en' | 'es' | 'de' | 'fr' | 'it' | 'pl', { joelho: string; reducao: string; luva: string; te: string }> = {
    pt: { joelho: 'Joelho 90°', reducao: 'Redução', luva: 'Luva', te: 'Tê' },
    en: { joelho: 'Elbow 90°', reducao: 'Reducer', luva: 'Coupling', te: 'Tee' },
    es: { joelho: 'Codo 90°', reducao: 'Reducción', luva: 'Unión', te: 'Te' },
    de: { joelho: 'Bogen 90°', reducao: 'Reduzierung', luva: 'Muffe', te: 'T-Stück' },
    fr: { joelho: 'Coude 90°', reducao: 'Réduction', luva: 'Manchon', te: 'Té' },
    it: { joelho: 'Gomito 90°', reducao: 'Riduzione', luva: 'Manicotto', te: 'Te' },
    pl: { joelho: 'Kolanko 90°', reducao: 'Redukcja', luva: 'Łącznik', te: 'Trójnik' },
  };
  for (const [lang, esperado] of Object.entries(rotulos) as Array<[keyof typeof rotulos, typeof rotulos['pt']]>) {
    it(`${lang}: grupos por extenso e redução com os dois diâmetros`, () => {
      const p = createEmptyProject(lang);
      for (const id of ['fam_pvc_soldavel_joelho90', 'fam_pvc_soldavel_luva_reducao', 'fam_pvc_soldavel_luva', 'fam_pvc_soldavel_te']) {
        p.componentFamilies = { ...(p.componentFamilies ?? {}), [id]: familia(id) };
      }
      comp(p, 'j', 'fam_pvc_soldavel_joelho90', { typeId: 'dn20' });
      comp(p, 'r', 'fam_pvc_soldavel_luva_reducao', { values: { COD: 450 } });
      comp(p, 'l', 'fam_pvc_soldavel_luva', { typeId: 'dn25' });
      comp(p, 't', 'fam_pvc_soldavel_te', { typeId: 'dn25' });
      const view = { kind: 'mepTable' as const, table: 'hidraulico' as const };
      const vp = { id: 'vp', view, at: { x: 20, y: 20 }, size: mepSheetSizeMm(p, view, lang)!, scale: 100 };
      const textos = mepSheetPartsOf(p, vp, view, lang).texts.map((t) => t.text);
      for (const raw of ['curva90', 'reducao', 'luva', 'te']) expect(textos, raw).not.toContain(raw);
      expect(textos).toContain(esperado.joelho);
      expect(textos).toContain(esperado.reducao);
      expect(textos).toContain(esperado.luva);
      expect(textos).toContain(esperado.te);
      expect(textos.some((t) => t.includes('DN 25 x 20'))).toBe(true);
    });
  }
});

describe('item 5: legenda pela disciplina e símbolos das luminárias', () => {
  it('folha hidráulica usa título hidráulico', () => {
    const p = createEmptyProject('leg-hidro');
    p.componentFamilies = { fam_pvc_soldavel_tubo_corte: familia('fam_pvc_soldavel_tubo_corte') };
    comp(p, 't1', 'fam_pvc_soldavel_tubo_corte', { x: 1, y: 1, values: { L: 1000, DN: 25 } });
    const view = { kind: 'mepLegend' as const, levelId: 'lv_0' };
    const vp = { id: 'vp', view, at: { x: 20, y: 20 }, size: mepSheetSizeMm(p, view, 'pt')!, scale: 100 };
    const textos = mepSheetPartsOf(p, vp, view, 'pt').texts.map((t) => t.text);
    expect(textos).toContain('Legenda hidráulica');
    expect(textos).not.toContain('Legenda elétrica');
  });

  it('luminárias novas usam o símbolo padrão do conjunto, sem LUM7/LUM8/LUM9 em texto', () => {
    const p = createEmptyProject('leg-luz');
    const ids = ['fam_luz_pendente', 'fam_luz_painel_led', 'fam_luz_arandela'];
    for (const id of ids) p.componentFamilies = { ...(p.componentFamilies ?? {}), [id]: familia(id) };
    ids.forEach((id, i) => comp(p, `l${i}`, id, { x: i, y: 1 }));
    const view = { kind: 'mepLegend' as const, levelId: 'lv_0' };
    const vp = { id: 'vp', view, at: { x: 20, y: 20 }, size: mepSheetSizeMm(p, view, 'pt')!, scale: 100 };
    const partes = mepSheetPartsOf(p, vp, view, 'pt');
    const textos = partes.texts.map((t) => t.text);
    expect(textos.some((t) => /^LUM\d+$/.test(t))).toBe(false);
    expect(partes.paths.length).toBeGreaterThan(5);
  });
});
