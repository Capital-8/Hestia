import { describe, expect, it } from 'vitest';
import { createEmptyProject, emptyTitleBlock, makeWall, sheetInnerBox, type Project, type Sheet, type Wall } from '@hestia/model';
import { buildSheetDrawList } from '@hestia/render';
import { freeSpotFor, titleReserveMm } from './sheetInsert.ts';

const sheet = (viewLabel?: Sheet['viewLabel']): Sheet => ({
  id: 'sh1', number: 'A-101', name: 'Planta', size: 'A3', orientation: 'landscape', margin: 10,
  titleBlock: emptyTitleBlock(),
  ...(viewLabel ? { viewLabel } : {}),
  viewports: [],
});

function projeto(sh: Sheet): Project {
  const p = createEmptyProject('Casa');
  const w = makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } });
  p.elements[w.id] = { ...w, order: 1 } as Wall;
  p.nextOrder = 2;
  p.sheets = [sh];
  return p;
}

describe('título da vista dentro da moldura: espaço reservado ao posicionar', () => {
  it('reserva a altura do título/escala e o primeiro lugar livre começa acima dela', () => {
    const sh = sheet();
    expect(titleReserveMm(sh)).toBeCloseTo(7.5, 9);
    const inner = sheetInnerBox(sh);
    const spot = freeSpotFor(sh, [], { w: 100, h: inner.y1 - inner.y0 - 7.5 });
    expect(spot).toEqual({ x: 10, y: 17.5 });
    expect(spot!.y - 7.5).toBeGreaterThanOrEqual(inner.y0 - 1e-9);
  });

  it('a escala maior configurada na prancha aumenta a reserva', () => {
    const sh = sheet({ scalePosition: 'below', nameSizeMm: 2.5, scaleSizeMm: 5, numberSizeMm: 2.5, showNumber: false, showScale: true, rule: true });
    expect(titleReserveMm(sh)).toBeCloseTo(10.5, 9);
    const inner = sheetInnerBox(sh);
    const spot = freeSpotFor(sh, [], { w: 100, h: inner.y1 - inner.y0 - 10.5 });
    expect(spot).toEqual({ x: 10, y: 20.5 });
  });

  it('o nome e a escala desenhados ficam dentro da área de desenho', () => {
    const sh = sheet();
    const inner = sheetInnerBox(sh);
    const size = { w: 100, h: inner.y1 - inner.y0 - 7.5 };
    const at = freeSpotFor(sh, [], size)!;
    const vp = { id: 'v1', view: { kind: 'plan' as const, levelId: 'lv_0' }, at, size, scale: 100 };
    const full = { ...sh, viewports: [vp] };
    const list = buildSheetDrawList(projeto(full), full.id, 'pt')!;
    const texts = list.groups.flatMap((g) => g.texts);
    const nome = texts.find((t) => t.text === 'Térreo')!;
    const escala = texts.find((t) => t.text === '1:100')!;
    expect(nome.at.y).toBeCloseTo(14, 9);
    expect(escala.at.y).toBeCloseTo(10.5, 9);
    expect(escala.at.y).toBeGreaterThanOrEqual(inner.y0 - 1e-9);
    // Moldura da vista também termina acima do título (não corta a legenda).
    expect(vp.at.y - 4.5).toBeGreaterThanOrEqual(inner.y0 - 1e-9);
  });
});
