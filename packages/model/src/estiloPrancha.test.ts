import { describe, expect, it } from 'vitest';
import { DEFAULT_VIEW_GRAPHICS, createEmptyProject, levelGraphicsOf, sectionGraphicsOf, type ViewGraphics } from './index.ts';

const LV0 = 'lv_0';
const view = (extra: Record<string, unknown>): ViewGraphics => ({ ...DEFAULT_VIEW_GRAPHICS, ...extra }) as ViewGraphics;

describe('estilo de prancha nos gráficos da vista', () => {
  it('planta: mantém true e descarta qualquer outro valor', () => {
    const p = createEmptyProject();
    const level = p.levels.find((l) => l.id === LV0)!;
    for (const invalido of ['sim', 1, null]) {
      level.graphics = view({ estiloPrancha: invalido });
      expect(levelGraphicsOf(p, LV0).estiloPrancha).toBeUndefined();
    }
    level.graphics = view({ estiloPrancha: true });
    expect(levelGraphicsOf(p, LV0).estiloPrancha).toBe(true);
  });

  it('corte/elevação: mantém true e descarta qualquer outro valor', () => {
    const p = createEmptyProject();
    for (const invalido of ['sim', 1, null]) {
      p.sectionGraphics = view({ estiloPrancha: invalido });
      expect(sectionGraphicsOf(p).estiloPrancha).toBeUndefined();
    }
    p.sectionGraphics = view({ estiloPrancha: true });
    expect(sectionGraphicsOf(p).estiloPrancha).toBe(true);
  });

  it('sem o campo, o arquivo antigo abre com o padrão de antes', () => {
    const p = createEmptyProject();
    expect(levelGraphicsOf(p, LV0)).toEqual(DEFAULT_VIEW_GRAPHICS);
    expect(sectionGraphicsOf(p)).toEqual(DEFAULT_VIEW_GRAPHICS);
  });
});
