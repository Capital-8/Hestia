import { afterEach, describe, expect, it, vi } from 'vitest';
import { servicoTerreno, type LinhaCorteTN, type SectionResult } from '@hestia/engine';
import { ProjectStore, createEmptyProject, makeTerrain, type Project } from '@hestia/model';
import { LIGHT } from '../plan/types.ts';
import { buildSectionDrawList, type SectionInput } from './build.ts';

const v = (x: number, y: number) => ({ x, y });
const pt = (s: number, z: number) => ({ s, z });

const CORTE: LinhaCorteTN[] = [
  { terrenoId: 'tn1', papel: 'cortado', fechada: true, pontos: [pt(0, 2), pt(20, 2), pt(20, 0), pt(0, 0)] },
];

const secao = (): SectionResult =>
  ({ length: 20, zMin: 0, zMax: 3, cut: [], silhouette: [], beyond: [], openings: [], membranes: [], levels: [], plano: { a: v(0, 10), b: v(20, 10), depth: 5 } }) as unknown as SectionResult;

const entrada = (p: Project): SectionInput => ({
  project: p,
  section: secao(),
  viewport: { cx: 10, cy: 1, zoom: 60, width: 800, height: 600 },
  theme: LIGHT,
  dark: false,
  showGrid: false,
});

afterEach(() => {
  vi.restoreAllMocks();
});

function projetoTerrenoCom(materialId: string, extra: { tipoId?: string } = {}): Project {
  const s = new ProjectStore(createEmptyProject());
  s.exec({
    type: 'addTerrain',
    terrain: makeTerrain({
      id: 'tn1',
      levelId: 'lv_0',
      name: 'T',
      pontos: [0, 0, 2, 20, 0, 2, 20, 20, 2, 0, 20, 2],
      materialId,
      ...extra,
    }),
  });
  return s.project;
}

describe('hachura do corte do terreno pelo material escolhido', () => {
  it('o material próprio do terreno define a hachura do corpo cortado (brita → gravel)', () => {
    vi.spyOn(servicoTerreno(), 'corte').mockReturnValue(CORTE);
    const r = buildSectionDrawList(entrada(projetoTerrenoCom('mat_brita')));
    expect(r.fills[0]!.hatch?.kind).toBe('gravel');
  });

  it('grama como material próprio não preenche a massa cortada: sem solo de material no tipo, sai terra', () => {
    vi.spyOn(servicoTerreno(), 'corte').mockReturnValue(CORTE);
    const p = projetoTerrenoCom('mat_grama', { tipoId: 'tntype_std' });
    const r = buildSectionDrawList(entrada(p));
    expect(r.fills[0]!.hatch?.kind).toBe('earth');
  });

  it('sem material no terreno, o corpo cortado continua na hachura de terra', () => {
    vi.spyOn(servicoTerreno(), 'corte').mockReturnValue(CORTE);
    const s = new ProjectStore(createEmptyProject());
    s.exec({ type: 'addTerrain', terrain: makeTerrain({ id: 'tn1', levelId: 'lv_0', pontos: [0, 0, 2, 20, 0, 2, 20, 20, 2, 0, 20, 2] }) });
    const r = buildSectionDrawList(entrada(s.project));
    expect(r.fills[0]!.hatch?.kind).toBe('earth');
  });
});
