import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, type Component, type Familia, type Project, type Sheet } from '@hestia/model';
import { buildSheetDrawList } from '../build.ts';

const FAMILIAS = ['fam_inc_extintor_pqs', 'fam_inc_hidrante_abrigo', 'fam_inc_placa_saida'] as const;

function cena(): Project {
  const p = createEmptyProject('preventivo');
  const familias: Record<string, Familia> = {};
  for (const id of FAMILIAS) {
    const f = familiaDaBiblioteca(id);
    if (f) familias[id] = structuredClone(f);
  }
  p.componentFamilies = familias;
  const comp = (id: string, familyId: string, order: number, extra: Partial<Component> = {}): Component => ({
    id, kind: 'component', familyId, typeId: familyId === 'fam_inc_placa_saida' ? 'p300' : familyId === 'fam_inc_extintor_pqs' ? 'pqs6' : 'hid_65',
    levelId: 'lv_0', order, x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: id, ...extra,
  });
  p.elements.ext = comp('ext', 'fam_inc_extintor_pqs', 1);
  p.elements.hid = comp('hid', 'fam_inc_hidrante_abrigo', 2);
  p.elements.placa = comp('placa', 'fam_inc_placa_saida', 3, { values: { conteudo: 'saida_direita' } });
  return p;
}

function prancha(): Sheet {
  return {
    id: 'sh1', number: 'A-110', name: 'Legenda do preventivo', size: 'A1', orientation: 'landscape', margin: 10,
    titleBlock: { project: 'Casa', client: '', author: '', date: '', revision: '0' },
    viewports: [{ id: 'v1', view: { kind: 'mepLegend', part: 'fire' }, at: { x: 20, y: 20 }, size: { w: 130, h: 120 }, scale: 100 }],
  };
}

describe('A-110: legenda do preventivo com símbolo real e pictograma da placa', () => {
  it('desenha o símbolo da planta (com traços) e o pictograma da face da placa, sem sigla em caixa como único desenho', () => {
    const p = cena();
    const sh = prancha();
    const lista = buildSheetDrawList({ ...p, sheets: [sh] }, sh.id, 'pt')!;
    const g = lista.groups[0]!;
    const texts = g.texts.map((x) => x.text);
    expect(texts).toContain('Incêndio e sinalização');
    expect(texts).toContain('Extintor de pó químico');
    expect(texts).toContain('Abrigo de hidrante');
    expect(texts.some((x) => x.startsWith('SAÍDA'))).toBe(true);
    // Pictograma da placa tem preenchimento da face (não é só um círculo de número).
    expect(g.fills.length).toBeGreaterThanOrEqual(1);
    // A caixa do símbolo do extintor/abrigo traz o desenho da família (mais de um traço) além do círculo do número.
    expect(g.paths.length).toBeGreaterThan(6);
    // Todos os textos ficam dentro da caixa da vista.
    for (const x of g.texts) {
      expect(x.at.x).toBeGreaterThanOrEqual(20 - 0.01);
      expect(x.at.x).toBeLessThanOrEqual(150 + 0.01);
      expect(x.at.y).toBeGreaterThanOrEqual(20 - 0.01);
      expect(x.at.y).toBeLessThanOrEqual(140 + 0.01);
    }
  });
});
