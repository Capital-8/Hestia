import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectStore, createEmptyProject, makeBeam, makeColumn, makeLevel, type ArmaduraDef } from '@hestia/model';

const estado = vi.hoisted(() => ({ falhar: new Set<string>() }));

vi.mock('./detalhamentoEstrutural.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./detalhamentoEstrutural.ts')>();
  return {
    ...actual,
    gerarDetalhe: vi.fn((store, id, opcoes, forcar) => {
      if (estado.falhar.has(id)) throw new Error(`falha proposital em ${id}`);
      return actual.gerarDetalhe(store, id, opcoes, forcar);
    }),
  };
});

import { estadoDetalhe, zerarEstatisticasDetalhamento } from './detalhamentoEstrutural.ts';
import { atualizarEmLote } from './detalhamentoLote.ts';
import { t } from './i18n.ts';

const long: ArmaduraDef = { papel: 'longitudinal', bitolaMm: 12.5, quantidade: 4, recobrimentoMm: 25, material: 'CA-50' };
const estribo: ArmaduraDef = { papel: 'estribo', bitolaMm: 5, espacamentoCm: 20, recobrimentoMm: 25, material: 'CA-50' };

function projeto(): ProjectStore {
  const base = createEmptyProject('Lote com falha');
  const s = new ProjectStore({ ...base, levels: [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 })] });
  s.exec({ type: 'upsertColumnType', columnType: { ...s.project.columnTypes!['ct_conc_20x40']!, armadura: [long, estribo] } });
  s.exec({ type: 'upsertBeamType', beamType: { ...s.project.beamTypes!['bt_conc_15x40']!, armadura: [long, estribo] } });
  s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3, marca: 'P1' }) });
  s.exec({ type: 'addColumn', column: makeColumn({ id: 'c3', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 4, y: 0 }, height: 2.4, marca: 'P3' }) });
  s.exec({ type: 'addBeam', beam: makeBeam({ id: 'v1', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 4 }, b: { x: 5, y: 4 }, marca: 'V1' }) });
  return s;
}

beforeEach(() => {
  estado.falhar.clear();
  zerarEstatisticasDetalhamento();
});

describe('"Atualizar todos" com exceção numa peça', () => {
  it('segue o lote, gera as demais e informa o id que falhou', async () => {
    const s = projeto();
    estado.falhar.add('c3');
    const passos: (() => void)[] = [];
    let relogio = 0;
    const andamento: number[] = [];
    const lote = atualizarEmLote(s, ['c3', 'c1', 'v1'], 'pt', (n) => andamento.push(n), (p) => passos.push(p), () => (relogio += 20));
    while (passos.length) passos.shift()!();
    expect(await lote.fim).toBe(3);
    expect(lote.falhas).toEqual(['c3']);
    expect(andamento).toEqual([1, 2, 3]);
    expect(estadoDetalhe(s.project, 'c1')).toBe('atualizado');
    expect(estadoDetalhe(s.project, 'v1')).toBe('atualizado');
    expect(estadoDetalhe(s.project, 'c3')).toBe('naoGerado');
  });

  it('a mensagem de falha nomeia as peças em português e inglês', () => {
    expect(t('pt', 'det031_lote_falhas', { marcas: 'P3, V1' })).toBe('Não foi possível atualizar: P3, V1.');
    expect(t('en', 'det031_lote_falhas', { marcas: 'P3, V1' })).toBe('Could not update: P3, V1.');
  });
});
