import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createEmptyProject, makeLevel, makeWall, type Project } from '@hestia/model';

vi.mock('../../editor/controller.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../editor/controller.ts')>();
  return { ...actual, useProject: () => actual.editor.store.project, useProjectVersion: () => 0 };
});
vi.mock('react', async (importOriginal) => {
  const real = await importOriginal<typeof import('react')>();
  const vivo = ((subscribe: never, getSnapshot: never) => real.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)) as typeof real.useSyncExternalStore;
  return { ...real, useSyncExternalStore: vivo, default: { ...real, useSyncExternalStore: vivo } };
});

import { editor } from '../../editor/controller.ts';
import { WallScheduleDialog } from './WallScheduleDialog.tsx';

const NIVEIS = 12;
const POR_NIVEL = 93;

function projetoGrande(): Project {
  const base = createEmptyProject('Tabela grande');
  const elements: Record<string, unknown> = {};
  const levels = [];
  for (let i = 0; i < NIVEIS; i++) {
    levels.push(makeLevel({ id: `lv_${i}`, name: `Pavimento ${i + 1}`, elevation: i * 3 }));
    for (let j = 0; j < POR_NIVEL; j++) {
      const x = (j % 31) * 4 + 0.5;
      const y = Math.floor(j / 31) * 4 + 0.5;
      const w = makeWall({ id: `w_${i}_${j}`, typeId: 'wt_alv14', levelId: `lv_${i}`, a: { x, y }, b: { x, y: y + 3 } });
      elements[w.id] = { ...w, order: i * POR_NIVEL + j, mark: `P${i}-${j}` };
    }
  }
  return { ...base, levels, elements: elements as Project['elements'] };
}

describe('fluidez da janela de Tabela em projeto grande (1.116 paredes)', () => {
  it('virtualiza as linhas longas e reaproveita o cache do engine', () => {
    const p = projetoGrande();
    editor.store.load(p);

    const t0 = performance.now();
    const html = renderToStaticMarkup(createElement(WallScheduleDialog));
    const msPrimeira = performance.now() - t0;

    // Só a faixa visível (com folga) entra no DOM: bem menos que as 1.116 linhas da tabela.
    const linhas = (html.match(/class="wsched-vrow"/g) ?? []).length;
    expect(linhas).toBeGreaterThan(0);
    expect(linhas).toBeLessThan(60);
    expect(html).toContain('P0-0');
    expect(html).toContain('wsched-virtual');

    const t1 = performance.now();
    const html2 = renderToStaticMarkup(createElement(WallScheduleDialog));
    const msDepois = performance.now() - t1;
    expect((html2.match(/class="wsched-vrow"/g) ?? []).length).toBe(linhas);

    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] janela Tabela 1.116 paredes: primeira abertura ${msPrimeira.toFixed(1)} ms (linhas no DOM ${linhas}), reabertura ${msDepois.toFixed(1)} ms`);
    expect(msPrimeira).toBeLessThan(8000);
    expect(msDepois).toBeLessThan(3000);
  }, 30000);
});
