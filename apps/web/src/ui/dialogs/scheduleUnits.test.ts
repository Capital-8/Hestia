import { describe, expect, it } from 'vitest';
import { scheduleCsvCell } from '../../../../../packages/engine/src/scheduleCsv.ts';
import { defaultUnits, formatQuantity, resolveUnits, type LengthUnit } from '@hestia/model';
import { scheduleCell, scheduleHeader } from './scheduleUnits.ts';

describe('formatação das células dos quadros', () => {
  it('usa as casas decimais do projeto e o símbolo no cabeçalho', () => {
    const units = defaultUnits();
    expect(scheduleCell(units, 'area', 12.345)).toBe('12,35');
    expect(scheduleHeader(units, 'Área', 'area')).toBe('Área (m²)');
  });

  it('acompanha unidades não padrão (pés quadrados e centímetros)', () => {
    const units = resolveUnits({ area: { unit: 'ft2', decimals: 1 }, smallLength: { unit: 'cm', decimals: 0 } });
    expect(scheduleCell(units, 'area', 1)).toBe('10,8');
    expect(scheduleHeader(units, 'Área', 'area')).toBe('Área (ft²)');
    expect(scheduleCell(units, 'smallLength', 0.155, 1)).toBe('15,5');
    expect(scheduleHeader(units, 'Espessura', 'smallLength')).toBe('Espessura (cm)');
  });

  it('casas da medida fina seguem a unidade: cm 1, mm 0, m 3, na tela e no CSV', () => {
    const em = (unit: LengthUnit) => resolveUnits({ smallLength: { unit, decimals: 2 } });
    for (const [unit, texto] of [['cm', '15,5'], ['mm', '155'], ['m', '0,155']] as const) {
      // Espessura pede 3 casas e seção pede 2: a unidade manda nos dois casos.
      for (const pedido of [3, 2, undefined]) expect(scheduleCell(em(unit), 'smallLength', 0.155, pedido)).toBe(texto);
      expect(scheduleCsvCell(em(unit), 'smallLength', 0.155, 3)).toBe(texto);
    }
  });

  it('em unidades inglesas vale o número de casas da coluna, igual na tela e no CSV', () => {
    for (const unit of ['in', 'ft', 'ft-in'] as const) {
      const units = resolveUnits({ smallLength: { unit, decimals: 2 } });
      const esperado = formatQuantity(units, 'smallLength', 0.155, { decimals: 3, withUnit: false });
      expect(scheduleCell(units, 'smallLength', 0.155, 3)).toBe(esperado);
      expect(scheduleCsvCell(units, 'smallLength', 0.155, 3)).toBe(esperado);
    }
    expect(scheduleCell(resolveUnits({ smallLength: { unit: 'in', decimals: 2 } }), 'smallLength', 0.155, 3)).toBe('6,102');
  });

  it('as demais grandezas não mudam de casas com a unidade da medida fina', () => {
    const units = resolveUnits({ smallLength: { unit: 'mm', decimals: 0 } });
    expect(scheduleCell(units, 'length', 3.5, 2)).toBe('3,50');
    expect(scheduleCsvCell(units, 'volume', 1.5, 3)).toBe('1,500');
  });
});
