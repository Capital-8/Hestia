import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, type Component, type Familia } from '@hestia/model';
import { csvQuantitativoPreventivo, linhasDoPreventivo } from './quantitativoPreventivo.ts';

function cena() {
  const p = createEmptyProject('preventivo');
  const familias: Record<string, Familia> = {};
  for (const id of ['fam_inc_extintor_pqs', 'fam_inc_bloco_emergencia']) {
    const f = familiaDaBiblioteca(id);
    if (f) familias[id] = structuredClone(f);
  }
  p.componentFamilies = familias;
  const c = (id: string, familyId: string, order: number, extra: Partial<Component> = {}): Component => ({
    id, kind: 'component', familyId, typeId: null, levelId: 'lv_0', order, x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: id, ...extra,
  });
  p.elements.ext = c('ext', 'fam_inc_extintor_pqs', 1, { typeId: 'pqs6' });
  p.elements.bloco = c('bloco', 'fam_inc_bloco_emergencia', 2);
  return p;
}

describe('quantitativo do preventivo: linhas e CSV', () => {
  it('as linhas usam a numeração única da legenda e a tabela mostra número, item e quantidade', () => {
    const linhas = linhasDoPreventivo(cena(), 'pt');
    expect(linhas.map((l) => [l.numero, l.familiaId, l.quantidade])).toEqual([
      [1, 'fam_inc_extintor_pqs', 1],
      [2, 'fam_inc_bloco_emergencia', 1],
    ]);
  });

  it('CSV sai nos sete idiomas, com cabeçalho, linhas e total', () => {
    const pt = csvQuantitativoPreventivo(cena(), 'pt');
    expect(pt.split('\n')[0]).toBe('Nº;Item;Tipo;Quantidade;Unidade');
    expect(pt).toContain('1;Extintor de pó químico;Extintor PQS 6 kg;1;un');
    expect(pt).toContain(';Total;;2;');
    const en = csvQuantitativoPreventivo(cena(), 'en');
    expect(en.split('\n')[0]).toBe('No.;Item;Type;Quantity;Unit');
    const de = csvQuantitativoPreventivo(cena(), 'de');
    expect(de.split('\n')[0]).toBe('Nr.;Element;Typ;Menge;Einheit');
  });
});
