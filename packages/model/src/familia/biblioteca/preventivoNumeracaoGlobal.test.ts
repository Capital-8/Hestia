import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  estatisticasLegendaPreventivo,
  familiaDaBiblioteca,
  itensLegendaPreventivo,
  linhasQuantitativoPreventivo,
  makeLevel,
  nomeDoTipoPreventivo,
  numerosChamadaPreventivo,
  zerarEstatisticasLegendaPreventivo,
  type Component,
  type Familia,
  type Lang,
  type Project,
} from '../../index.ts';

const FAMILIAS = [
  'fam_inc_extintor_pqs',
  'fam_inc_extintor_co2',
  'fam_inc_detector_fumaca',
  'fam_inc_detector_temperatura',
  'fam_inc_bloco_emergencia',
  'fam_inc_placa_saida',
] as const;

function doisPavimentos(): Project {
  const p = createEmptyProject('numeracao-global');
  p.levels = [p.levels[0]!, makeLevel({ id: 'lv_1', name: 'Superior', elevation: 3 })];
  const familias: Record<string, Familia> = {};
  for (const id of FAMILIAS) familias[id] = structuredClone(familiaDaBiblioteca(id)!);
  p.componentFamilies = familias;
  let order = 0;
  const add = (id: string, familyId: string, levelId: string, typeId: string | null, extra: Partial<Component> = {}): void => {
    p.elements[id] = {
      id, kind: 'component', familyId, typeId, levelId, order: ++order,
      x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: id,
      ...(familyId === 'fam_inc_placa_saida' ? { values: { conteudo: 'saida_direita' } } : {}),
      ...extra,
    } as Component;
  };
  // Térreo: duas bitolas do mesmo extintor e mais tipos de peça.
  add('t_pqs6', 'fam_inc_extintor_pqs', 'lv_0', 'pqs6');
  add('t_pqs12', 'fam_inc_extintor_pqs', 'lv_0', 'pqs12');
  add('t_co2', 'fam_inc_extintor_co2', 'lv_0', 'co2_6');
  add('t_fum', 'fam_inc_detector_fumaca', 'lv_0', null);
  add('t_temp', 'fam_inc_detector_temperatura', 'lv_0', null);
  add('t_bloco', 'fam_inc_bloco_emergencia', 'lv_0', null);
  add('t_placa', 'fam_inc_placa_saida', 'lv_0', 'p300');
  // Superior: menos tipos de peça, mesmos números globais.
  add('s_pqs6', 'fam_inc_extintor_pqs', 'lv_1', 'pqs6');
  add('s_fum', 'fam_inc_detector_fumaca', 'lv_1', null);
  add('s_bloco', 'fam_inc_bloco_emergencia', 'lv_1', null);
  add('s_placa', 'fam_inc_placa_saida', 'lv_1', 'p300');
  return p;
}

describe('numeração única do preventivo sobre o projeto inteiro', () => {
  it('o pavimento superior lista menos itens, mas com os mesmos números do projeto', () => {
    const p = doisPavimentos();
    const todos = itensLegendaPreventivo(p, { lang: 'pt' });
    expect(todos.map((i) => [i.numero, i.familiaId, i.tipoId])).toEqual([
      [1, 'fam_inc_extintor_pqs', 'pqs6'],
      [2, 'fam_inc_extintor_pqs', 'pqs12'],
      [3, 'fam_inc_extintor_co2', 'co2_6'],
      [4, 'fam_inc_detector_fumaca', 'dn20'],
      [5, 'fam_inc_detector_temperatura', 'dn20'],
      [6, 'fam_inc_bloco_emergencia', 'dn20'],
      [7, 'fam_inc_placa_saida', undefined],
    ]);
    const sup = itensLegendaPreventivo(p, { levelId: 'lv_1', lang: 'pt' });
    expect(sup.map((i) => [i.numero, i.familiaId])).toEqual([
      [1, 'fam_inc_extintor_pqs'],
      [4, 'fam_inc_detector_fumaca'],
      [6, 'fam_inc_bloco_emergencia'],
      [7, 'fam_inc_placa_saida'],
    ]);
    expect(sup.map((i) => i.rotulo)).toEqual([
      'Extintor de pó químico · Extintor PQS 6 kg',
      'Detector de fumaça',
      'Bloco de emergência',
      'SAÍDA → · Fotoluminescente · Simples · 300 × 150 mm',
    ]);
    expect(sup[0]!.rotulo).toBe(todos[0]!.rotulo);
    const numeros = numerosChamadaPreventivo(p, { levelId: 'lv_1' });
    expect(numeros.get('s_pqs6')).toBe(1);
    expect(numeros.get('s_fum')).toBe(4);
    expect(numeros.get('s_bloco')).toBe(6);
    expect(numeros.get('s_placa')).toBe(7);
    expect(numeros.get('t_co2')).toBeUndefined();
    const quantSup = linhasQuantitativoPreventivo(p, 'pt', { levelId: 'lv_1' });
    expect(quantSup.map((l) => l.numero)).toEqual([1, 4, 6, 7]);
    expect(quantSup.map((l) => l.quantidade)).toEqual([1, 1, 1, 1]);
  });

  it('cache por conteúdo: redesenhar o mesmo projeto não recalcula a numeração', () => {
    const p = doisPavimentos();
    zerarEstatisticasLegendaPreventivo();
    const a = itensLegendaPreventivo(p, { levelId: 'lv_1', lang: 'pt' });
    const b = itensLegendaPreventivo(p, { levelId: 'lv_1', lang: 'pt' });
    expect(b).toEqual(a);
    expect(estatisticasLegendaPreventivo().calculos).toBe(1);
    expect(estatisticasLegendaPreventivo().acertos).toBe(1);
  });

  it('tira o DN do tipo de detector, acionador, avisador, central e bloco nos sete idiomas', () => {
    const p = createEmptyProject('tipos');
    const pares: Array<[string, string]> = [
      ['fam_inc_detector_fumaca', 'dn20'],
      ['fam_inc_detector_temperatura', 'dn20'],
      ['fam_inc_acionador_manual', 'dn20'],
      ['fam_inc_avisador_sonoro', 'dn20'],
      ['fam_inc_central_alarme', 'dn20'],
      ['fam_inc_bloco_emergencia', 'dn20'],
    ];
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const satisfies readonly Lang[]) {
      for (const [familiaId, tipoId] of pares) {
        const nome = nomeDoTipoPreventivo(p, familiaId, tipoId, lang);
        expect(nome.length).toBeGreaterThan(0);
        expect(nome, `${familiaId}/${lang}`).not.toMatch(/\bDN\b/);
      }
    }
    // O dado do componente não muda: o parâmetro DN continua no tipo da família.
    const acionador = familiaDaBiblioteca('fam_inc_acionador_manual')!;
    expect(acionador.tipos.find((t) => t.id === 'dn20')?.valores.DN).toBe(20);
  });
});
