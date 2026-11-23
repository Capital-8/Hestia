import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, levelGraphicsOf } from '@hestia/model';
import { editLevelGraphics } from './graphicsActions.ts';
import { resolveText } from './i18n.ts';

const store = (): ProjectStore => new ProjectStore(createEmptyProject());
const LEVEL = 'lv_0';

describe('estiloPrancha na planta (gráficos da vista)', () => {
  it('liga no nível, em um passo de desfazer, e desfazer volta ao campo ausente', () => {
    const s = store();
    expect(levelGraphicsOf(s.project, LEVEL).estiloPrancha).toBeUndefined();
    expect(editLevelGraphics(s, LEVEL, { estiloPrancha: true }, 'eds_undo_change_view_graphics')).toEqual({ ok: true, error: null });
    expect(s.project.levels[0]!.graphics?.estiloPrancha).toBe(true);
    expect(levelGraphicsOf(s.project, LEVEL).estiloPrancha).toBe(true);
    expect(resolveText(s.undoLabel!, 'pt')).toBe('Alterar gráficos da vista');
    s.undo();
    expect(levelGraphicsOf(s.project, LEVEL).estiloPrancha).toBeUndefined();
  });

  it('projeto sem o campo continua com estiloPrancha ausente', () => {
    const s = store();
    expect(s.project.levels[0]!.graphics).toBeUndefined();
    expect(levelGraphicsOf(s.project, LEVEL)).not.toHaveProperty('estiloPrancha');
  });
});
