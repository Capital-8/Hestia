import { afterEach, describe, expect, it, vi } from 'vitest';
import { servicoGuardaCorpo, type LinhaVistaGC, type SectionResult } from '@hestia/engine';
import { createEmptyProject, makeGuardaCorpo, ProjectStore, type Project } from '@hestia/model';
import { LIGHT } from '../plan/types.ts';
import { buildSectionDrawList, type SectionInput } from './build.ts';

const v = (x: number, y: number) => ({ x, y });

/** Projeto com dois guarda-corpos manuais: um atrás da parede (y = 5) e outro à frente (y = 1). */
function projeto(): Project {
  const store = new ProjectStore(createEmptyProject());
  const manual = (id: string, y: number): void => {
    store.exec({
      type: 'addGuardaCorpo',
      guardaCorpo: makeGuardaCorpo({
        id,
        levelId: 'lv_0',
        typeId: 'gct_balaustres',
        hospedeiro: { tipo: 'manual', uso: 'livre', caminho: [{ x: 0, y, dz: 0 }, { x: 8, y, dz: 0 }], fechado: false, ladoDeslocamento: 'centro' },
      }),
    });
  };
  manual('gc_atras', 5);
  manual('gc_frente', 1);
  return store.project;
}

/** Linha de 8 m em x (observador para +y); parede opaca a 2 m com janela em (3..5, 1..2). */
function secao(): SectionResult {
  const outer = [v(0, 0), v(8, 0), v(8, 3), v(0, 3)];
  const janela = [v(3, 1), v(5, 1), v(5, 2), v(3, 2)];
  return {
    length: 8,
    zMin: 0,
    zMax: 3,
    cut: [],
    silhouette: [],
    beyond: [{
      wallId: 'w1',
      materialId: 'mat_concreto',
      layerIndex: 0,
      depth: 2,
      polygons: [[outer, janela]],
    }],
    openings: [],
    membranes: [],
    levels: [],
    plano: { a: v(0, 0), b: v(8, 0), depth: 10 },
  } as unknown as SectionResult;
}

const linha = (id: string, z: number): LinhaVistaGC => ({
  guardaId: id,
  papel: 255,
  estilo: 1,
  pontos: [v(1, z), v(7, z)],
});

const entrada = (p: Project, section: SectionResult): SectionInput => ({
  project: p, section, viewport: { cx: 4, cy: 1.5, zoom: 60, width: 800, height: 600 }, theme: LIGHT, dark: false, showGrid: false,
});

const trechoNaCota = (r: ReturnType<typeof buildSectionDrawList>, z: number) =>
  r.strokes.filter((s) => s.pts.length >= 2 && s.pts.every((q) => Math.abs(q.y - z) < 1e-6));

afterEach(() => vi.restoreAllMocks());

describe('guarda-corpo no corte/elevação: linha oculta por parede opaca', () => {
  it('a parede à frente esconde o guarda-corpo; o vão de vidro o deixa aparecer; o guarda-corpo à frente da parede fica', () => {
    const p = projeto();
    vi.spyOn(servicoGuardaCorpo(), 'corte').mockReturnValue({
      linhas: [
        linha('gc_atras', 0.5), // atrás de parede cheia: some
        linha('gc_atras', 1.5), // atrás da janela: visível só no vão 3..5
        linha('gc_frente', 2.5), // à frente da parede: inteiro 1..7
      ],
      poligonos: [],
    });
    const draw = buildSectionDrawList(entrada(p, secao()));
    expect(trechoNaCota(draw, 0.5)).toHaveLength(0);
    const janela = trechoNaCota(draw, 1.5);
    expect(janela.length).toBeGreaterThan(0);
    const xs = janela.flatMap((s) => s.pts.map((q) => q.x));
    expect(Math.min(...xs)).toBeCloseTo(3, 6);
    expect(Math.max(...xs)).toBeCloseTo(5, 6);
    const frente = trechoNaCota(draw, 2.5);
    expect(frente.length).toBeGreaterThan(0);
    const xf = frente.flatMap((s) => s.pts.map((q) => q.x));
    expect(Math.min(...xf)).toBeCloseTo(1, 6);
    expect(Math.max(...xf)).toBeCloseTo(7, 6);
  });
});
