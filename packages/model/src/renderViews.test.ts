/**
 * Vistas salvas no projeto (W28-C3b): `render.views` persiste, desfaz e **não** entra no contrato do
 * fio (`renderSettingsOf`/`settingsHash` ignoram o campo).
 */

import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  ProjectStore,
  renderOf,
  renderSettingsHashOf,
  type Command,
  type RenderSavedView,
} from './index.ts';

const VISTA: RenderSavedView = {
  slot: 3,
  camera: {
    projection: 'perspective',
    position: { x: 12, y: -18, z: 10 },
    target: { x: 1, y: 2, z: 3 },
    up: { x: 0, y: 0, z: 1 },
    fovY: Math.PI / 4,
    orthoHeight: 0,
    near: 0.1,
    far: 1000,
  },
};

const setViews = (views: RenderSavedView[]): Command => ({ type: 'setRender', patch: { views } });

describe('Project.render.views', () => {
  it('grava, lê e desfaz a vista sem tocar no settings do fio', () => {
    const s = new ProjectStore(createEmptyProject());
    const antes = renderSettingsHashOf(s.project);
    s.exec(setViews([VISTA]));
    expect(renderOf(s.project).views).toEqual([VISTA]);
    expect(renderSettingsHashOf(s.project)).toBe(antes);
    s.undo();
    expect(renderOf(s.project).views).toBeUndefined();
    s.redo();
    expect(renderOf(s.project).views).toEqual([VISTA]);
  });

  it('entrada inválida não é aproximada: o comando recusa e nada muda', () => {
    const s = new ProjectStore(createEmptyProject());
    expect(() => s.exec(setViews([{ ...VISTA, slot: 25 as RenderSavedView['slot'] }]))).toThrow(/inválida/);
    expect(renderOf(s.project).views).toBeUndefined();
  });
});
