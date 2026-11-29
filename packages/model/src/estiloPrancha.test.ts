import { describe, expect, it } from 'vitest';
import { DEFAULT_VIEW_GRAPHICS, createEmptyProject, levelGraphicsOf, sectionGraphicsOf } from './index.ts';

const LV0 = 'lv_0';

describe('estilo de prancha nos gráficos da vista', () => {
  it('sem o campo, o arquivo antigo abre com o padrão de antes', () => {
    const p = createEmptyProject();
    expect(levelGraphicsOf(p, LV0)).toEqual(DEFAULT_VIEW_GRAPHICS);
    expect(sectionGraphicsOf(p)).toEqual(DEFAULT_VIEW_GRAPHICS);
  });
});
