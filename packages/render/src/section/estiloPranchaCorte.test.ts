import { describe, expect, it } from 'vitest';
import { computeSection } from '@hestia/engine';
import { ProjectStore, createEmptyProject, makeWall, type DeepPartial, type ViewGraphics } from '@hestia/model';
import { buildSectionDrawList, type SectionInput } from './build.ts';
import { hexToRgb } from '../plan/color.ts';
import { LIGHT } from '../plan/types.ts';
import { sectionStyleOf } from './style.ts';

const PAPER = '#ffffff';

/** Corte transversal de uma parede de alvenaria (linha em x = 3): parede cortada com preenchimento e hachura. */
function corte(patch?: DeepPartial<ViewGraphics>): SectionInput {
  const store = new ProjectStore(createEmptyProject());
  store.exec({ type: 'addWall', wall: makeWall({ id: 'w', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, height: 3 }) });
  if (patch) store.exec({ type: 'setSectionGraphics', patch });
  const project = store.project;
  return { project, section: computeSection(project, { a: { x: 3, y: -1 }, b: { x: 3, y: 1 }, depth: 3 }), viewport: { cx: 0, cy: 1.5, zoom: 60, width: 800, height: 600 }, theme: LIGHT, dark: false, showGrid: false };
}

const oculto = (extra: DeepPartial<ViewGraphics> = {}): DeepPartial<ViewGraphics> => ({ style: 'hiddenLine', detail: 'medium', ...extra });

describe('corte em estilo de prancha (linha oculta)', () => {
  it('todo preenchimento fica no papel e toda hachura fica em cinza neutro', () => {
    const d = buildSectionDrawList(corte(oculto({ estiloPrancha: true })));
    expect(d.fills.length).toBeGreaterThan(0);
    for (const f of d.fills) expect(f.color).toBe(PAPER);
    const comHachura = d.fills.filter((f) => f.hatch);
    expect(comHachura.length).toBeGreaterThan(0);
    for (const f of comHachura) {
      expect(f.hatch!.color).toBe('#454649');
      const [r, g, b] = hexToRgb(f.hatch!.color);
      expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThanOrEqual(8);
    }
  });

  it('sem o campo, a mesma entrada mantém a cor misturada e a hachura do material de hoje', () => {
    const semCampo = buildSectionDrawList(corte(oculto()));
    // Valor de referência literal da saída de hoje: parede cortada e hachura da alvenaria.
    expect(semCampo.fills.map((f) => f.color)).toEqual(['#faf9f6', '#efece7', '#e5c0ae']);
    expect(semCampo.fills.map((f) => f.hatch?.color)).toEqual([undefined, '#77746c', '#6a3a23']);
    // Desligar explicitamente não muda nada em relação ao campo ausente.
    expect(buildSectionDrawList(corte(oculto({ estiloPrancha: false })))).toEqual(semCampo);
  });

  it('sombreado com o campo ligado mantém as cores de material', () => {
    const semCampo = buildSectionDrawList(corte({ style: 'shaded', detail: 'medium' }));
    const comCampo = buildSectionDrawList(corte({ style: 'shaded', detail: 'medium', estiloPrancha: true }));
    expect(comCampo).toEqual(semCampo);
    expect(comCampo.fills.some((f) => f.color === '#c0693f')).toBe(true);
    expect(comCampo.fills.some((f) => f.color === PAPER)).toBe(false);
  });

  it('sectionStyleOf marca a prancha no paint da vista', () => {
    const s = new ProjectStore(createEmptyProject());
    s.exec({ type: 'setSectionGraphics', patch: oculto({ estiloPrancha: true }) });
    expect(sectionStyleOf(s.project, 60).paint.wall.prancha).toBe(true);
    expect(new ProjectStore(createEmptyProject()).project).not.toHaveProperty('sectionGraphics');
    expect(sectionStyleOf(createEmptyProject(), 60).paint.wall.prancha).toBe(false);
  });
});
