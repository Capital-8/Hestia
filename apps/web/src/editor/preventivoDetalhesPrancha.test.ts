import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, emptyTitleBlock, familiaDaBiblioteca, makeRoom, makeWall, projectSheets, type Component, type Sheet } from '@hestia/model';
import { freeSpotFor, preventivoSheetSetAction } from './sheetInsert.ts';

function projetoComPreventivo(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('Casa Preventivo'));
  const pts = [{ x: 0, y: 0 }, { x: 0, y: 5 }, { x: 4, y: 5 }, { x: 4, y: 0 }];
  pts.forEach((a, i) => {
    const b = pts[(i + 1) % 4]!;
    s.exec({ type: 'addWall', wall: makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId: 'lv_0', a, b, locationLine: 'finishInterior' }) });
  });
  s.exec({ type: 'addRoom', room: makeRoom({ id: 'r1', levelId: 'lv_0', name: 'Sala', number: '101', point: { x: 2, y: 2.5 } }) });
  const familia = structuredClone(familiaDaBiblioteca('fam_inc_extintor_pqs')!);
  s.exec({ type: 'upsertFamily', family: familia });
  const extintor: Component = {
    id: 'ext1', kind: 'component', familyId: familia.id, typeId: 'pqs6', levelId: 'lv_0',
    x: 3, y: 2, z: 0, rotation: 0, mirrored: false, mark: 'E1', order: 1, values: { hBase: 150 },
  };
  s.exec({ type: 'addComponent', component: extintor });
  return s;
}

describe('A-112: detalhes do preventivo ocupam o vão livre antes de abrir outra folha', () => {
  it('os sete detalhes construtivos dividem uma única prancha de detalhes em A1', () => {
    const s = projetoComPreventivo();
    preventivoSheetSetAction(s);
    const detalhes = projectSheets(s.project).filter((sh) => sh.name === 'Detalhes do preventivo');
    expect(detalhes).toHaveLength(1);
    expect(detalhes[0]!.viewports).toHaveLength(7);
  });

  it('o lugar livre acha vãos de medidas decimais que a grade de 10 mm perdia', () => {
    const sh: Sheet = {
      id: 'sh1', number: 'A-101', name: 'Teste', size: 'A3', orientation: 'landscape', margin: 10,
      titleBlock: emptyTitleBlock(), viewports: [],
    };
    const cheia = (id: string, x: number): Sheet['viewports'][number] => ({
      id, view: { kind: 'areaTable' }, at: { x, y: 10 }, size: { w: 100.3, h: 277 }, scale: 100,
    });
    const comDuas = { ...sh, viewports: [cheia('v1', 10), cheia('v2', 200)] };
    const spot = freeSpotFor(comDuas, [], { w: 69.7, h: 40 });
    expect(spot).not.toBeNull();
    expect(spot!.x).toBeCloseTo(120.3, 9);
    expect(spot!.y).toBe(17.5);
  });
});
