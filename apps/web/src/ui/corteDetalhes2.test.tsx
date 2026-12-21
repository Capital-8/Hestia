import { describe, expect, it } from 'vitest';
import { createEmptyProject, footingTypeMap } from '@hestia/model';
import { I18N, type Lang } from '../editor/i18n.ts';
import { estacasDoPreset } from './SecaoEstacas.tsx';
import { ACTIONS } from './ribbon/actions.ts';
import { rotuloAcaoDaFaixa } from './ribbon/parts.tsx';

const idiomas: readonly Lang[] = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'];

describe('corte/detalhes 2: rótulo do botão de armaduras e penetração das estacas do bloco', () => {
  it('Mostrar armaduras alterna para Ocultar armaduras nos sete idiomas', () => {
    const def = ACTIONS.armaduras;
    expect(rotuloAcaoDaFaixa(undefined, def, false, 'pt')).toBe('Mostrar armaduras');
    expect(rotuloAcaoDaFaixa(undefined, def, true, 'pt')).toBe('Ocultar armaduras');
    for (const lang of idiomas) {
      const off = rotuloAcaoDaFaixa(undefined, def, false, lang);
      const on = rotuloAcaoDaFaixa(undefined, def, true, lang);
      expect(off, lang).toBeTruthy();
      expect(on, lang).toBeTruthy();
      expect(on, lang).not.toBe(off);
      expect((I18N[lang] as Record<string, string>).arm_hud_modo_sobrepor, lang).toBeTruthy();
    }
  });

  it('bloco com 2 estacas nasce com a mesma penetração (0,10 m) e preserva edição explícita', () => {
    const bloco = Object.values(footingTypeMap(createEmptyProject())).find((ft) => ft.shape === 'blocoEstaca')!;
    expect(bloco.piles?.[0]?.penetracaoM).toBe(0.1);
    const duas = estacasDoPreset(2, bloco, 'pt_conc_30', 0.15, bloco.piles ?? []);
    expect(duas.map((p) => p.penetracaoM)).toEqual([0.1, 0.1]);
    // Edição explícita do usuário numa estaca existente não é normalizada para as demais.
    const editadas = [{ ...duas[0]!, penetracaoM: 0.12 }, duas[1]!];
    expect(editadas.map((p) => p.penetracaoM)).toEqual([0.12, 0.1]);
    const preset = estacasDoPreset(2, bloco, 'pt_conc_30', 0.15, editadas);
    expect(preset.map((p) => p.penetracaoM)).toEqual([0.12, 0.12]);
  });
});
