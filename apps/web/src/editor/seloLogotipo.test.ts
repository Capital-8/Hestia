import { describe, expect, it } from 'vitest';
import { PRO_STAMPS, ProjectStore, createEmptyProject } from '@hestia/model';
import { buildSheetDrawList } from '@hestia/render';
import { addSheetAction, sheetsPdfOf } from './sheetActions.ts';
import { setSheetStampAction } from './stampActions.ts';
import { clearDecodedImages, prepareSheetImages, sheetImageSources } from './sheetImages.ts';

const LOGO = `data:image/png;base64,${Buffer.from(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 20])).toString('base64')}`;

describe('logotipo do escritório nos selos completos', () => {
  it.each(PRO_STAMPS.map((s) => s.id))('%s desenha o logotipo na prancha e no PDF', async (templateId) => {
    clearDecodedImages();
    const s = new ProjectStore(createEmptyProject());
    s.exec({ type: 'setTitleData', data: { logo: LOGO } });
    const id = addSheetAction(s);
    expect(setSheetStampAction(s, id, { templateId })).toBeNull();
    expect(sheetImageSources(s.project)).toContain(LOGO);
    const images = buildSheetDrawList(s.project, id)!.groups.flatMap((g) => g.images ?? []);
    expect(images.map((i) => i.src)).toEqual([LOGO]);
    await prepareSheetImages(s.project, async () => ({ pixelsW: 2, pixelsH: 1, rgb: new Uint8Array(6) }));
    expect(new TextDecoder('latin1').decode(sheetsPdfOf(s.project)!)).toMatch(/\/Subtype\s*\/Image/);
  });
});
