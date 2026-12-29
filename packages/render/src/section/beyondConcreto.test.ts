import { describe, expect, it } from 'vitest';
import { computeSection } from '@hestia/engine';
import { createEmptyProject, makeSlab, ProjectStore } from '@hestia/model';
import { LIGHT } from '../plan/types.ts';
import { buildSectionDrawList } from './build.ts';

const RECT = [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 4 }, { x: 0, y: 4 }];

function projeto() {
  const s = new ProjectStore(createEmptyProject());
  s.exec({ type: 'addSlab', slab: makeSlab({ id: 'laje', typeId: 'ls_mac12', levelId: 'lv_0', boundary: RECT }) });
  return s.project;
}

const desenho = (project: ReturnType<typeof projeto>, line: { a: { x: number; y: number }; b: { x: number; y: number }; depth: number }) =>
  buildSectionDrawList({
    project,
    section: computeSection(project, line),
    viewport: { cx: 3, cy: 0, zoom: 60, width: 800, height: 600 },
    theme: LIGHT,
    dark: false,
    showGrid: false,
  });

describe('concreto da laje: só o corte recebe o padrão do material', () => {
  it('corte da laje continua com a hachura de corte do concreto', () => {
    const d = desenho(projeto(), { a: { x: -1, y: 2 }, b: { x: 7, y: 2 }, depth: 2 });
    expect(d.fills.some((f) => f.hatch?.kind === 'rcConcrete' || f.hatch?.kind === 'concrete')).toBe(true);
  });

  it('face da laje vista na elevação não recebe padrão de concreto', () => {
    const d = desenho(projeto(), { a: { x: 0, y: -2 }, b: { x: 6, y: -2 }, depth: 6 });
    expect(d.fills.length).toBeGreaterThan(0);
    expect(d.fills.some((f) => f.hatch?.kind === 'concrete' || f.hatch?.kind === 'rcConcrete')).toBe(false);
  });
});
