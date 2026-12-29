import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, makeRamp, type RampType } from '@hestia/model';
import { duplicateRampType, rampTypeDeleteBlock, rampTypeError, renameRampType, tryDeleteRampType } from './rampTypeActions.ts';

const store = (): ProjectStore => new ProjectStore(createEmptyProject());

describe('ações de tipo de rampa', () => {
  it('duplicar cria um tipo a mais com nome "(cópia)"', () => {
    const s = store();
    const before = Object.keys(s.project.rampTypes).length;
    const id = duplicateRampType(s, 'rmt_concreto_padrao');
    expect(id).toBeTruthy();
    expect(Object.keys(s.project.rampTypes)).toHaveLength(before + 1);
    expect(s.project.rampTypes[id!]!.name).toBe('Rampa de concreto (cópia)');
  });

  it('excluir tipo em uso fica bloqueado com a contagem', () => {
    const s = store();
    s.exec({ type: 'addRamp', ramp: makeRamp({ id: 'rp1', typeId: 'rmt_concreto_padrao', levelId: 'lv_0' }) });
    expect(rampTypeDeleteBlock(s.project, 'rmt_concreto_padrao')).toBe('Em uso por 1 rampa.');
    expect(tryDeleteRampType(s, 'rmt_concreto_padrao')).toEqual({ ok: false, error: 'Tipo em uso' });
  });

  it('excluir o único tipo fica bloqueado', () => {
    const s = store();
    s.exec({ type: 'deleteRampType', id: 'rmt_concreto_acessivel' });
    expect(rampTypeDeleteBlock(s.project, 'rmt_concreto_padrao')).toBe('É o único tipo de rampa do projeto.');
  });

  it('renomear com nome vazio é recusado', () => {
    const s = store();
    expect(renameRampType(s, 'rmt_concreto_padrao', '   ')).toEqual({ ok: false, error: 'Dê um nome ao tipo.' });
    expect(renameRampType(s, 'rmt_concreto_padrao', 'Rampa nova')).toEqual({ ok: true });
    expect(s.project.rampTypes.rmt_concreto_padrao!.name).toBe('Rampa nova');
  });

  it('rampTypeError devolve a mensagem do modelo para tabela fora de ordem', () => {
    const t: RampType = {
      ...structuredClone(createEmptyProject().rampTypes.rmt_concreto_padrao!),
      normTable: [
        { maxSlope: 0.08, maxRise: 0.8, maxFlights: null },
        { maxSlope: 0.05, maxRise: 1.5, maxFlights: null },
      ],
    };
    expect(rampTypeError(t)).toBe('A tabela de norma deve estar em ordem crescente de inclinação, com valores positivos.');
    expect(rampTypeError({ ...t, name: '  ' })).toBe('Dê um nome ao tipo.');
  });
});
