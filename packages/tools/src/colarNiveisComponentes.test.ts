import { describe, expect, it } from 'vitest';
import { FAMILIA_ARMARIO, makeLevel, ProjectStore, createEmptyProject, isComponent } from '@hestia/model';
import { clipboardFrom } from './clipboard.ts';
import { pasteAlignedToLevelsCommand } from './pasteLevels/command.ts';

/* Colar em níveis (Modificar) tem de levar também as instâncias de família (ex.: "você está aqui", ponto de encontro). */

function projeto(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('T'));
  s.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pav. 1', elevation: 3 }) });
  s.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_2', name: 'Pav. 2', elevation: 6 }) });
  s.exec({ type: 'upsertFamily', family: structuredClone(FAMILIA_ARMARIO) });
  s.exec({ type: 'addComponent', component: { id: 'c1', kind: 'component', familyId: FAMILIA_ARMARIO.id, typeId: 'A80', levelId: 'lv_0', x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: '' } });
  return s;
}

describe('colar componentes em vários níveis', () => {
  it('cola uma instância em cada nível, num único lote, e devolve os ids por nível', () => {
    const s = projeto();
    const clip = clipboardFrom(s.project, ['c1'])!;
    const r = pasteAlignedToLevelsCommand(s.project, clip, ['lv_1', 'lv_2'])!;
    expect(r).not.toBeNull();
    expect(r.componentIds?.lv_1).toHaveLength(1);
    expect(r.componentIds?.lv_2).toHaveLength(1);
    s.exec(r.command);
    const novos = Object.values(s.project.elements).filter(isComponent);
    expect(novos).toHaveLength(3);
    expect(novos.filter((c) => c.levelId === 'lv_1')).toHaveLength(1);
    expect(novos.filter((c) => c.levelId === 'lv_2')).toHaveLength(1);
    expect(novos.find((c) => c.levelId === 'lv_2')).toMatchObject({ x: 1, y: 2, familyId: FAMILIA_ARMARIO.id });
    s.undo();
    expect(Object.values(s.project.elements).filter(isComponent)).toHaveLength(1);
  });

  it('o colar de um nível (semComponentes) não duplica: quem cola as instâncias é o pasteAlignedCommand', () => {
    const s = projeto();
    const clip = clipboardFrom(s.project, ['c1'])!;
    expect(pasteAlignedToLevelsCommand(s.project, clip, ['lv_1'], { semComponentes: true })).toBeNull();
  });
});
