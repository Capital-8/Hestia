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

/** Strokes da fixture sem `estiloPrancha`, literais da saída de hoje (níveis, camadas cortadas em cinza e silhueta). */
const STROKES_SEM_PRANCHA = [
  { pts: [{ x: -0.5, y: 0 }, { x: 2.5, y: 0 }], closed: false, widthPx: 1, color: '#7a828c', alpha: 0.9, dash: [10, 5] },
  { pts: [{ x: 2.5, y: 0 }, { x: 2.26, y: 0.32000000000000006 }, { x: 2.74, y: 0.32000000000000006 }, { x: 2.5, y: 0 }], closed: false, widthPx: 1, color: '#7a828c', alpha: 0.9 },
  { pts: [{ x: 2.5, y: 0 }, { x: 2.5, y: 0.08000000000000002 }, { x: 2.44, y: 0.08000000000000002 }, { x: 2.38, y: 0.16000000000000003 }, { x: 2.5, y: 0.16000000000000003 }, { x: 2.5, y: 0.24000000000000005 }, { x: 2.32, y: 0.24000000000000005 }, { x: 2.5, y: 0.24000000000000005 }, { x: 2.5, y: 0.32000000000000006 }], closed: false, widthPx: 1, color: '#7a828c', alpha: 0.9 },
  { pts: [{ x: -0.5, y: 3 }, { x: 2.5, y: 3 }], closed: false, widthPx: 1, color: '#7a828c', alpha: 0.9, dash: [10, 5] },
  { pts: [{ x: 2.5, y: 3 }, { x: 2.26, y: 3.3200000000000003 }, { x: 2.74, y: 3.3200000000000003 }, { x: 2.5, y: 3 }], closed: false, widthPx: 1, color: '#7a828c', alpha: 0.9 },
  { pts: [{ x: 2.5, y: 3 }, { x: 2.5, y: 3.08 }, { x: 2.44, y: 3.08 }, { x: 2.38, y: 3.16 }, { x: 2.5, y: 3.16 }, { x: 2.5, y: 3.24 }, { x: 2.32, y: 3.24 }, { x: 2.5, y: 3.24 }, { x: 2.5, y: 3.3200000000000003 }], closed: false, widthPx: 1, color: '#7a828c', alpha: 0.9 },
  { pts: [{ x: 0.908, y: 0 }, { x: 0.91, y: 0 }, { x: 0.91, y: 3 }, { x: 0.908, y: 3 }], closed: true, widthPx: 3, papel: { mm: 0.5, escala: 100 }, color: '#68696b', alpha: 1 },
  { pts: [{ x: 1.09, y: 0 }, { x: 1.092, y: 0 }, { x: 1.092, y: 3 }, { x: 1.09, y: 3 }], closed: true, widthPx: 3, papel: { mm: 0.5, escala: 100 }, color: '#68696b', alpha: 1 },
  { pts: [{ x: 0.91, y: 0 }, { x: 0.93, y: 0 }, { x: 0.93, y: 3 }, { x: 0.91, y: 3 }], closed: true, widthPx: 3, papel: { mm: 0.5, escala: 100 }, color: '#68696b', alpha: 1 },
  { pts: [{ x: 1.07, y: 0 }, { x: 1.09, y: 0 }, { x: 1.09, y: 3 }, { x: 1.07, y: 3 }], closed: true, widthPx: 3, papel: { mm: 0.5, escala: 100 }, color: '#68696b', alpha: 1 },
  { pts: [{ x: 0.93, y: 0 }, { x: 1.07, y: 0 }, { x: 1.07, y: 3 }, { x: 0.93, y: 3 }], closed: true, widthPx: 3, papel: { mm: 0.5, escala: 100 }, color: '#68696b', alpha: 1 },
  { pts: [{ x: 0.908, y: 0 }, { x: 1.092, y: 0 }, { x: 1.092, y: 3 }, { x: 0.908, y: 3 }], closed: true, widthPx: 2.2, color: '#16181c', alpha: 1 },
];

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

  it('contornos de corte saem em tinta cheia', () => {
    const entrada = corte(oculto({ estiloPrancha: true }));
    const d = buildSectionDrawList(entrada);
    const cut = sectionStyleOf(entrada.project, entrada.viewport.zoom).paint.wall.cut;
    const deCorte = d.strokes.filter((s) => s.widthPx === cut.widthPx && JSON.stringify(s.papel) === JSON.stringify(cut.papel));
    expect(deCorte.length).toBeGreaterThan(0);
    for (const s of deCorte) expect(s.color).toBe('#16181c');
  });

  it('sem o campo, os strokes são os de antes', () => {
    // Valor de referência literal da saída atual (mesma entrada, sem `estiloPrancha`).
    expect(buildSectionDrawList(corte(oculto())).strokes).toEqual(STROKES_SEM_PRANCHA);
  });

  it('sombreado com o campo ligado não muda as cores de traço', () => {
    const semCampo = buildSectionDrawList(corte({ style: 'shaded', detail: 'medium' }));
    const comCampo = buildSectionDrawList(corte({ style: 'shaded', detail: 'medium', estiloPrancha: true }));
    expect(comCampo.strokes).toEqual(semCampo.strokes);
  });

  it('sectionStyleOf marca a prancha no paint da vista', () => {
    const s = new ProjectStore(createEmptyProject());
    s.exec({ type: 'setSectionGraphics', patch: oculto({ estiloPrancha: true }) });
    expect(sectionStyleOf(s.project, 60).paint.wall.prancha).toBe(true);
    expect(new ProjectStore(createEmptyProject()).project).not.toHaveProperty('sectionGraphics');
    expect(sectionStyleOf(createEmptyProject(), 60).paint.wall.prancha).toBe(false);
  });
});
