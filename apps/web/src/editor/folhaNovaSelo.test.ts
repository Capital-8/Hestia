import { describe, expect, it } from 'vitest';
import {
  ProjectStore, STAMP_CLASSIC_ID, STAMP_COMPACT_ID, STAMP_PRO_CORNER_ID, STAMP_PRO_SIDE_ID, STAMP_PRO_STRIP_ID, createEmptyProject, resolveStampTemplate, selosDeFolhaNova,
  sheetInnerBox, sheetOf, stampBoxOf, type Sheet,
} from '@hestia/model';
import { addSheetAction, folhaAutomatica, freeSpot, newSheet } from './sheetActions.ts';

const paper = (size: Sheet['size'], orientation: Sheet['orientation'] = 'landscape', paperMm?: { w: number; h: number }) => ({ size, orientation, margin: 10, ...(paperMm ? { paperMm } : {}) });

describe('folha nova nasce com o selo do tamanho dela', () => {
  it('escolhe o selo que cabe no papel', () => {
    expect(selosDeFolhaNova(paper('A0'))).toBe(STAMP_PRO_SIDE_ID);
    expect(selosDeFolhaNova(paper('A1'))).toBe(STAMP_PRO_SIDE_ID);
    expect(selosDeFolhaNova(paper('A2'))).toBe(STAMP_PRO_STRIP_ID);
    expect(selosDeFolhaNova(paper('A3'))).toBe(STAMP_CLASSIC_ID);
    expect(selosDeFolhaNova(paper('A3', 'portrait'))).toBe(STAMP_PRO_CORNER_ID);
    expect(selosDeFolhaNova(paper('A4', 'portrait'))).toBe(STAMP_COMPACT_ID);
    expect(selosDeFolhaNova(paper('A4'))).toBe(STAMP_COMPACT_ID);
    expect(selosDeFolhaNova(paper('A4', 'landscape', { w: 900, h: 1200 }))).toBe(STAMP_PRO_SIDE_ID);
  });
  it('a ação grava o selo; numa folha grande o lugar livre não o cobre', () => {
    const store = new ProjectStore(createEmptyProject());
    const id = addSheetAction(store);
    expect(sheetOf(store.project, id)!.stamp).toEqual({ templateId: STAMP_CLASSIC_ID });
    const s: Sheet = { ...sheetOf(store.project, id)!, size: 'A1', stamp: { templateId: selosDeFolhaNova(paper('A1')) } };
    const box = stampBoxOf(store.project, s);
    const size = { w: 180, h: 130 };
    const at = freeSpot(s, size);
    expect(at.y >= box.y + box.h || at.x + size.w <= box.x).toBe(true);
    expect(at.y + size.h).toBeLessThanOrEqual(sheetInnerBox(s).y1 + 1e-6);
  });
  it('folha gerada automaticamente fica no clássico, que o leiaute dela conta', () => {
    expect(folhaAutomatica(createEmptyProject()).stamp).toBeUndefined();
  });
  it('folha existente sem selo continua no clássico', () => {
    const old: Sheet = { ...newSheet(createEmptyProject()), stamp: undefined };
    expect(resolveStampTemplate(createEmptyProject(), old).id).toBe(STAMP_CLASSIC_ID);
  });
});
