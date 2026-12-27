import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Project } from '@hestia/model';
import { useUi } from './state.ts';
import { visibilityOf } from './viewVisibility.ts';
import { estadoDaCena3d } from './vista3dSalva.ts';

const projeto = JSON.parse(readFileSync(new URL('../../../../modelos/casa-vitrine.hestia.json', import.meta.url), 'utf8')) as Project;

describe('cena 3D montada com outra aba aberta', () => {
  const planta = { ...useUi.getState(), view: 'plan' as const, levelId: 'lv_0' };

  it('não herda o filtro da planta: nada do que o 3D padrão mostra fica escondido', () => {
    const daPlanta = visibilityOf(projeto, planta).hidden;
    const do3d = visibilityOf(projeto, { ...planta, view: '3d', view3dViewId: null }).hidden;
    // A planta esconde o que o 3D mostra (terreno, louças, luminárias...): é o que sumia da exportação.
    const sumiam = [...daPlanta].filter((id) => !do3d.has(id));
    expect(sumiam.length).toBeGreaterThan(0);
    expect([...visibilityOf(projeto, estadoDaCena3d(planta)).hidden].sort()).toEqual([...do3d].sort());
  });

  it('com o 3D aberto o estado passa inteiro (vista salva inclusive)', () => {
    const vista = { ...planta, view: '3d' as const, view3dViewId: 'v1' };
    expect(estadoDaCena3d(vista)).toBe(vista);
  });
});
