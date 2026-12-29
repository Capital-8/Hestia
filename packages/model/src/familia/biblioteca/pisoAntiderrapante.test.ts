import { describe, expect, it } from 'vitest';
import {
  CLASSE_PISO_ANTIDERRAPANTE_PADRAO,
  FAMILIA_PISO_ANTIDERRAPANTE,
  ITEM_LEGENDA_PISO_ANTIDERRAPANTE,
  classePisoAntiderrapanteDe,
  createEmptyProject,
  elementosPisoAntiderrapante,
  idsPisoAntiderrapante,
  itensLegendaPreventivo,
  legendaIncendioDaVista,
  makeRamp,
  makeRoom,
  makeStair,
  rotuloPisoAntiderrapante,
  unidadesPisoAntiderrapante,
  type Project,
  type Ramp,
  type Room,
  type Stair,
} from '../../index.ts';

function cena(): Project {
  const p = createEmptyProject('piso');
  const room: Room = { ...makeRoom({ id: 'sala', levelId: 'lv_0', name: 'Sala', number: '1', point: { x: 1, y: 1 } }), order: 1, pisoAntiderrapante: 'Classe 3' };
  const stair: Stair = { ...makeStair({ id: 'esc', typeId: 'stt_monolitica', levelId: 'lv_0', mark: 'E1' }), order: 2, pisoAntiderrapante: 'Classe 2' };
  const ramp: Ramp = { ...makeRamp({ id: 'ram', typeId: 'rmt_concreto_padrao', levelId: 'lv_0', mark: 'R1' }), order: 3, pisoAntiderrapante: '  Classe 1  ' };
  p.elements.sala = room;
  p.elements.esc = stair;
  p.elements.ram = ramp;
  return p;
}

describe('piso antiderrapante no modelo', () => {
  it('classe é texto editável, aparada e vazia não marca', () => {
    expect(CLASSE_PISO_ANTIDERRAPANTE_PADRAO).toBe('Classe 2');
    expect(classePisoAntiderrapanteDe({ pisoAntiderrapante: '  Classe 1 ' })).toBe('Classe 1');
    expect(classePisoAntiderrapanteDe({ pisoAntiderrapante: '   ' })).toBeUndefined();
    expect(classePisoAntiderrapanteDe(undefined)).toBeUndefined();
  });

  it('elementos marcados saem na ordem de criação e a linha PAI entra na legenda numerada', () => {
    const p = cena();
    expect(elementosPisoAntiderrapante(p).map((e) => [e.id, e.pisoAntiderrapante])).toEqual([
      ['sala', 'Classe 3'],
      ['esc', 'Classe 2'],
      ['ram', '  Classe 1  '],
    ]);
    expect(idsPisoAntiderrapante(p, 'lv_0')).toEqual(['sala', 'esc', 'ram']);
    expect(idsPisoAntiderrapante(p, 'lv_1')).toEqual([]);
    expect(ITEM_LEGENDA_PISO_ANTIDERRAPANTE).toEqual({ familiaId: 'piso_antiderrapante', rotulo: 'Piso antiderrapante', simbolo: 'PAI' });
    const itens = itensLegendaPreventivo(p, { levelId: 'lv_0', lang: 'pt' });
    expect(itens).toHaveLength(3);
    expect(itens.map((i) => [i.numero, i.tipoId, i.quantidade])).toEqual([[1, 'Classe 1', 1], [2, 'Classe 2', 1], [3, 'Classe 3', 1]]);
    expect(itens[0]).toMatchObject({ numero: 1, familiaId: FAMILIA_PISO_ANTIDERRAPANTE, simbolo: 'PAI', rotulo: 'Piso antiderrapante · Classe 1', componentes: ['ram'] });
    expect(legendaIncendioDaVista(p, 'lv_0').at(-1)).toEqual(ITEM_LEGENDA_PISO_ANTIDERRAPANTE);
    expect(legendaIncendioDaVista(p, 'lv_1')).toHaveLength(21);
  });

  it('rótulo e unidades do piso existem nos sete idiomas', () => {
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      expect(rotuloPisoAntiderrapante(lang).trim(), lang).not.toBe('');
      expect(unidadesPisoAntiderrapante(2, lang), lang).toContain('2');
    }
    expect(rotuloPisoAntiderrapante('pt')).toBe('Piso antiderrapante');
    expect(rotuloPisoAntiderrapante('en')).toBe('Anti-slip floor');
    expect(unidadesPisoAntiderrapante(3, 'pt')).toBe('3 un');
    expect(unidadesPisoAntiderrapante(3, 'en')).toBe('3 pcs');
    const en = itensLegendaPreventivo(cena(), { levelId: 'lv_0', lang: 'en' })[0]!;
    expect(en.rotulo).toBe('Anti-slip floor · Classe 1');
  });

  it('sem marcação a legenda não muda', () => {
    const p = createEmptyProject('vazio');
    expect(idsPisoAntiderrapante(p)).toEqual([]);
    expect(itensLegendaPreventivo(p, { levelId: 'lv_0' })).toEqual([]);
    expect(legendaIncendioDaVista(p, 'lv_0')).toHaveLength(21);
  });
});
