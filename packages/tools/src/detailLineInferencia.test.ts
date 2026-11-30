import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '@hestia/model';
import type { SectionResult } from '@hestia/engine';
import type { Vec2 } from '@hestia/geom';
import { sectionInferContext } from './sectionContext.ts';
import { clickAt, drawWall, makeEnv, P, tool } from './testEnv.ts';
import type { Inference, SectionToolContext } from './types.ts';
import type { ToolId } from './registry.ts';

/**
 * Linha de detalhe com a MESMA inferência da Parede (perpendicular, rastreio por alinhamento, Tab alterna candidatos),
 * na planta e no corte. A referência da perpendicular é o que a vista mostra: paredes e linhas de detalhe na planta;
 * a geometria cortada e as linhas de detalhe no corte.
 */
const v = (x: number, y: number): Vec2 => ({ x, y });
const rect = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [v(x0, y0), v(x1, y0), v(x1, y1), v(x0, y1)];
const infOf = (t: unknown): Inference => (t as { inference(): Inference }).inference();

describe('linha de detalhe na planta: inferência igual à da parede', () => {
  const rodar = (id: ToolId, preparar: (e: ReturnType<typeof makeEnv>) => void, inicio: Vec2, cursor: Vec2): Inference => {
    const m = makeEnv();
    preparar(m);
    const t = tool(id, m.env);
    clickAt(t, inicio.x, inicio.y);
    t.move(P(cursor.x, cursor.y));
    return infOf(t);
  };
  const comParede = (m: ReturnType<typeof makeEnv>): void => drawWall(m.env, [0, 0], [10, 0]);
  const comLinha = (m: ReturnType<typeof makeEnv>): void => {
    m.store.exec({ type: 'addDetailLine', levelId: 'lv_0', item: { id: 'dl_ref', a: v(0, 0), b: v(10, 0) } });
  };

  it('perpendicular a uma parede existente: a linha de detalhe e a parede dão o mesmo pé', () => {
    const d = rodar('detailLine', comParede, v(4, 3), v(4.02, 0.02));
    const w = rodar('wall', comParede, v(4, 3), v(4.02, 0.02));
    expect(d.kind).toBe('perpendicular');
    expect(d.point.x).toBeCloseTo(4, 6);
    expect(d.point.y).toBeCloseTo(0, 6);
    expect(d.kind).toBe(w.kind);
    expect(d.guides.some((g) => g.kind === 'perpendicular')).toBe(true);
  });

  it('perpendicular a uma linha de detalhe existente', () => {
    const d = rodar('detailLine', comLinha, v(4, 3), v(4.02, 0.02));
    expect(d.kind).toBe('perpendicular');
    expect(d.point.x).toBeCloseTo(4, 6);
    expect(d.point.y).toBeCloseTo(0, 6);
    expect(d.guides.some((g) => g.kind === 'perpendicular')).toBe(true);
  });

  it('rastreio por alinhamento com a ponta de uma linha de detalhe', () => {
    const d = rodar('detailLine', comLinha, v(20, 20), v(10.02, 7));
    expect(d.kind).toBe('alignment');
    expect(d.point.x).toBeCloseTo(10, 6);
  });

  it('Tab percorre os candidatos (como na parede) quando a forma não tem opção Tab', () => {
    const m = makeEnv();
    comParede(m);
    const t = tool('detailLine', m.env);
    clickAt(t, 4, 3);
    t.move(P(4.02, 0.02));
    const antes = infOf(t).kind;
    t.tab?.();
    const depois = infOf(t).kind;
    // Na vizinhança do pé há mais de um candidato (perpendicular, face, alinhamento...): o Tab muda o escolhido.
    expect(depois).not.toBe(antes);
  });
});

describe('linha de detalhe no corte: perpendicular à geometria cortada e forma disponível', () => {
  const section: SectionResult = {
    length: 10, zMin: -1, zMax: 10,
    cut: [{ materialId: 'm1', polygons: [[rect(0, 0, 4, 3)]], sources: [] }],
    silhouette: [], beyond: [], openings: [], membranes: [], levels: [],
  };
  function emCorte(opcoes: { shape?: 'line' | 'rect' | 'circle' } = {}) {
    const m = makeEnv();
    const project = createEmptyProject();
    const sec: SectionToolContext = {
      id: 'v1',
      annotations: () => ({ dimensions: [], texts: [], detailLines: [], detailRegions: [], tags: [] }),
      setAnnotations: () => {},
      inferContext: (extra = {}) => sectionInferContext(section, project, 'lv_0', 0.01, 0.1, { line: { a: v(0, 0), b: v(10, 0) } }, extra),
      result: () => section,
    };
    m.env.section = () => sec;
    if (opcoes.shape) m.options.detailLineShape = opcoes.shape;
    return m;
  }

  it('perpendicular à aresta do bloco cortado (pé de (1,6) em z=3 é (1,3))', () => {
    const m = emCorte();
    const t = tool('detailLine', m.env);
    clickAt(t, 1, 6);
    t.move(P(1.02, 3.02));
    const r = infOf(t);
    expect(r.kind).toBe('perpendicular');
    expect(r.point.x).toBeCloseTo(1, 6);
    expect(r.point.y).toBeCloseTo(3, 6);
  });

  it('a caixa de formas vale no corte: retângulo e círculo montam a prévia da forma', () => {
    for (const shape of ['rect', 'circle'] as const) {
      const m = emCorte({ shape });
      const t = tool('detailLine', m.env);
      clickAt(t, 1, 6);
      t.move(P(3, 8));
      expect(t.preview().length).toBeGreaterThan(1);
    }
  });

  it('ângulo dinâmico no corte: sai de uma aresta do bloco e mostra 90° com a referência em (t, z)', () => {
    const m = emCorte();
    const t = tool('detailLine', m.env);
    // Parte do ponto (2,3), sobre o topo do bloco (aresta horizontal z=3); o cursor sobe na vertical.
    clickAt(t, 2, 3);
    t.move(P(2, 6));
    const rotulo = t.preview().find((i) => i.kind === 'label');
    expect(rotulo).toBeDefined();
    expect((rotulo as { text: string }).text).toContain('90');
  });
});
