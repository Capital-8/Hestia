import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  emptyTitleBlock,
  makeWall,
  sectionLabelOf,
  sectionInvertPatch,
  sectionMarkGeometry,
  elevationPinShape,
  sectionPoints,
  sectionTitleOf,
  sectionViewIssue,
  viewNameIssue,
  viewRemovals,
  viewTransformCommands,
  type SectionView,
} from './index.ts';

const view = (patch: Partial<SectionView> = {}): SectionView => ({
  id: 'v1',
  name: 'Corte A',
  kind: 'section',
  a: { x: 0, y: 0 },
  b: { x: 4, y: 0 },
  depth: 5,
  ...patch,
});

describe('inverter o sentido do corte', () => {
  it('troca início e fim e as referências junto, sem perder a associação com a parede', () => {
    const v = view({ refs: { a: { wallId: 'w1', end: 'a' }, b: { wallId: 'w2', end: 'b' } } });
    expect(sectionInvertPatch(v)).toEqual({
      a: { x: 4, y: 0 },
      b: { x: 0, y: 0 },
      refs: { a: { wallId: 'w2', end: 'b' }, b: { wallId: 'w1', end: 'a' } },
    });
  });

  it('corte sem referências inverte só os pontos', () => {
    expect(sectionInvertPatch(view())).toEqual({ a: { x: 4, y: 0 }, b: { x: 0, y: 0 }, refs: undefined });
  });
});

describe('bolha centrada na linha, com a bandeira de direção tangente a ela', () => {
  it('a linha passa pelo centro da bolha e o vértice da bandeira fica além do círculo', () => {
    const g = sectionMarkGeometry({ x: 0, y: 0 }, { x: 10, y: 0 }, 'section', 'Corte A', 0.1);
    expect(g.bubbles.length).toBeGreaterThan(0);
    for (const bub of g.bubbles) expect(bub.at.y).toBeCloseTo(0);
    for (const tri of g.arrows) expect(tri[1]!.y).toBeGreaterThan(g.bubbles[0]!.r);
  });

  it('o traço da linha começa na borda da bolha, sem passar por dentro dela', () => {
    const g = sectionMarkGeometry({ x: 0, y: 0 }, { x: 10, y: 0 }, 'section', 'A', 0.1);
    const r = g.bubbles[0]!.r;
    const diameter = (s: [{ x: number }, { x: number }]): boolean => Math.abs(Math.abs(s[1].x - s[0].x) - 2 * r) < 1e-9;
    const traco = g.segments.filter((s) => !diameter(s));
    expect(traco.length).toBeGreaterThan(0);
    for (const [p, q] of traco) expect(Math.min(p.x, q.x)).toBeGreaterThanOrEqual(r - 1e-9);
  });

  it('aumentar o deslocamento vertical afasta a bolha da linha', () => {
    const perto = sectionMarkGeometry({ x: 0, y: 0 }, { x: 10, y: 0 }, 'section', 'Corte A', 0.1);
    const longe = sectionMarkGeometry({ x: 0, y: 0 }, { x: 10, y: 0 }, 'section', 'Corte A', 0.1, { labelOffsetMm: { x: 0, y: 5 } });
    expect(Math.abs(longe.bubbles[0]!.at.y)).toBeGreaterThan(Math.abs(perto.bubbles[0]!.at.y));
  });
});

describe('vistas de corte e elevação: identidade e geometria', () => {
  it('aceita a vista mínima e recusa geometria inválida', () => {
    expect(sectionViewIssue(view())).toBeNull();
    expect(sectionViewIssue(view({ a: { x: 0, y: 0 }, b: { x: 0, y: 0 } }))).toContain('dois pontos distintos');
    expect(sectionViewIssue(view({ depth: 0 }))).toContain('profundidade');
    expect(sectionViewIssue(view({ mark: { arrowMm: 0.1 } }))).toContain('seta');
    expect(sectionViewIssue(view({ mark: { placement: 'lado' as never } }))).toContain('posição');
  });

  it('recusa nome vazio e nome repetido (menos o próprio id)', () => {
    expect(sectionViewIssue(view({ name: '  ' }))).toContain('nome');
    const views = [view(), view({ id: 'v2' })];
    expect(viewNameIssue(views, 'Corte A')).toContain('Já existe');
    expect(viewNameIssue(views, 'Corte A', 'v1')).toContain('Já existe');
    expect(viewNameIssue([view()], 'Corte A', 'v1')).toBeNull();
    expect(viewNameIssue([view()], 'Corte B')).toBeNull();
  });

  it('segue a extremidade da parede e cai para o ponto guardado quando ela some', () => {
    const store = new ProjectStore(createEmptyProject());
    store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 1, y: 2 }, b: { x: 7, y: 2 } }) });
    const v = view({ a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, refs: { a: { wallId: 'w1', end: 'a' }, b: { wallId: 'w1', end: 'b' } } });
    expect(sectionPoints(store.project, v)).toEqual({ a: { x: 1, y: 2 }, b: { x: 7, y: 2 } });
    store.exec({ type: 'deleteElements', ids: ['w1'] });
    expect(sectionPoints(store.project, v)).toEqual({ a: { x: 0, y: 0 }, b: { x: 4, y: 0 } });
  });

  it('prefere rótulo, depois número, depois nome; título próprio na prancha', () => {
    expect(sectionLabelOf(view({ label: 'A', number: 'B' }))).toBe('A');
    expect(sectionLabelOf(view({ number: 'B' }))).toBe('B');
    expect(sectionLabelOf(view())).toBe('Corte A');
    expect(sectionTitleOf(view({ title: 'Corte AA — Escada' }))).toBe('Corte AA — Escada');
    expect(sectionTitleOf(view())).toBe('Corte A');
  });

  it('desenha a marca em mm de papel: linha, bandeira de direção e bolha com número em cima / prancha embaixo', () => {
    const g = sectionMarkGeometry({ x: 0, y: 0 }, { x: 4, y: 0 }, 'section', 'A', 0.1, undefined, false, 'A101');
    expect(g.segments.length).toBeGreaterThan(4);
    expect(g.arrows).toHaveLength(2);
    expect(g.arrows[0]![1]!.x).toBeCloseTo(0);
    const r = g.bubbles[0]!.r;
    // Triângulo de 90° com a base no diâmetro da bolha e lados tangentes: vértice a r·√2 acima do centro.
    expect(g.arrows[0]![1]!.y).toBeCloseTo(r * Math.SQRT2);
    // Base do triângulo = diâmetro horizontal da bolha, estendido r·√2 para cada lado do centro.
    expect(g.arrows[0]![0]!.y).toBeCloseTo(0);
    expect(Math.abs(g.arrows[0]![0]!.x - g.arrows[0]![2]!.x)).toBeCloseTo(2 * r * Math.SQRT2);
    // Os lados tangenciam o círculo: distância do centro à reta do lado = raio.
    const [p0, p1] = [g.arrows[0]![0]!, g.arrows[0]![1]!];
    const c = g.bubbles[0]!.at;
    const dist = Math.abs((p1.x - p0.x) * (p0.y - c.y) - (p0.x - c.x) * (p1.y - p0.y)) / Math.hypot(p1.x - p0.x, p1.y - p0.y);
    expect(dist).toBeCloseTo(r);
    expect(g.labels.map((l) => l.text)).toEqual(['A101', 'A', 'A101', 'A']);
    expect(g.bubbles).toHaveLength(2);
    // Centro da bolha: em cima da linha (a divisória é a própria linha de corte).
    expect(g.bubbles[0]!.at.y).toBeCloseTo(0);
  });

  it('a bolha cresce para caber um nome longo, em vez de vazar o texto para fora dela', () => {
    const curto = sectionMarkGeometry({ x: 0, y: 0 }, { x: 4, y: 0 }, 'section', 'A', 0.1);
    const longo = sectionMarkGeometry({ x: 0, y: 0 }, { x: 4, y: 0 }, 'section', 'Corte A', 0.1);
    expect(curto.bubbles[0]!.r).toBeCloseTo(0.35);
    expect(longo.bubbles[0]!.r).toBeGreaterThan(curto.bubbles[0]!.r);
  });

  it('respeita visibilidade, setas, rótulo e posição no meio', () => {
    expect(sectionMarkGeometry({ x: 0, y: 0 }, { x: 4, y: 0 }, 'section', 'A', 0.1, { visible: false })).toEqual({ segments: [], arrows: [], flags: [], labels: [], bubbles: [] });
    const semSeta = sectionMarkGeometry({ x: 0, y: 0 }, { x: 4, y: 0 }, 'section', 'A', 0.1, { showArrow: false, showLabel: false });
    expect(semSeta.arrows).toHaveLength(0);
    expect(semSeta.labels).toHaveLength(0);
    expect(semSeta.bubbles).toHaveLength(0);
    const meio = sectionMarkGeometry({ x: 0, y: 0 }, { x: 4, y: 0 }, 'section', 'A', 0.1, { placement: 'middle' });
    expect(meio.arrows).toHaveLength(0);
    // Sem seta, a bolha ganha os dois rótulos (número e "-" de prancha) no meio da linha.
    expect(meio.labels).toHaveLength(2);
    for (const l of meio.labels) expect(l.at.x).toBeCloseTo(2);
  });

  it('copia com nome novo, sem papel de elevação e sem referências; mover também solta as referências', () => {
    const p = createEmptyProject();
    p.views = [view({ role: 'north', refs: { a: { wallId: 'w1', end: 'a' } } })];
    const copy = viewTransformCommands(p, ['v1'], { kind: 'translate', d: { x: 2, y: 3 } }, true);
    expect(copy).toHaveLength(1);
    const add = copy[0]!;
    expect(add.type).toBe('addView');
    if (add.type !== 'addView') return;
    expect(add.view.name).toBe('Corte A cópia');
    expect(add.view.a).toEqual({ x: 2, y: 3 });
    expect(add.view.refs).toBeUndefined();
    expect(add.view.role).toBeUndefined();

    const moved = viewTransformCommands(p, ['v1'], { kind: 'translate', d: { x: 1, y: 0 } }, false);
    expect(moved[0]).toMatchObject({ type: 'updateView', id: 'v1', patch: { a: { x: 1, y: 0 }, b: { x: 5, y: 0 }, refs: undefined } });
    expect(viewRemovals(p, ['v1'])).toEqual([{ type: 'deleteView', id: 'v1' }]);
  });
});

describe('comandos de vista', () => {
  it('recusa nome repetido ao criar e alterar, sem mudar o projeto', () => {
    const store = new ProjectStore(createEmptyProject());
    store.exec({ type: 'addView', view: view() });
    expect(() => store.exec({ type: 'addView', view: view({ id: 'v2' }) })).toThrow(/Já existe/);
    expect(() => store.exec({ type: 'updateView', id: 'v1', patch: { depth: 0 } })).toThrow(/profundidade/);
    expect(store.project.views[0]!.depth).toBe(5);
    store.exec({ type: 'addView', view: view({ id: 'v2', name: 'Corte B' }) });
    expect(() => store.exec({ type: 'updateView', id: 'v2', patch: { name: 'Corte A' } })).toThrow(/Já existe/);
  });

  it('excluir a vista remove os viewports da prancha no mesmo passo', () => {
    const store = new ProjectStore(createEmptyProject());
    store.exec({ type: 'addView', view: view() });
    store.exec({
      type: 'addSheet',
      sheet: {
        id: 's1',
        number: 'PR-01',
        name: 'Teste',
        size: 'A3',
        orientation: 'landscape',
        margin: 10,
        titleBlock: emptyTitleBlock(),
        viewports: [],
      },
    });
    store.exec({ type: 'addViewport', sheetId: 's1', viewport: { id: 'vp1', view: { kind: 'section', sectionId: 'v1' }, at: { x: 20, y: 20 }, size: { w: 100, h: 80 }, scale: 100 } });
    store.exec({ type: 'deleteView', id: 'v1' });
    expect(store.project.views).toHaveLength(0);
    expect(store.project.sheets?.[0]?.viewports).toHaveLength(0);
  });
});

describe('pino da elevação (círculo com ponta, estilo Revit)', () => {
  const sub = (p: { x: number; y: number }, q: { x: number; y: number }) => ({ x: p.x - q.x, y: p.y - q.y });
  const dot = (p: { x: number; y: number }, q: { x: number; y: number }) => p.x * q.x + p.y * q.y;
  const len = (p: { x: number; y: number }) => Math.hypot(p.x, p.y);

  it('as duas retas da ponta são tangentes ao círculo: o raio é perpendicular à reta no ponto de tangência', () => {
    const c = { x: 3, y: 4 };
    const r = 0.45;
    const shape = elevationPinShape(c, { x: 1, y: 0 }, { x: 0, y: 1 }, r);
    expect(shape.tip.x).toBeCloseTo(3);
    expect(shape.tip.y).toBeCloseTo(4 + r * 1.6);
    for (const t of shape.tangents) {
      expect(len(sub(t, c))).toBeCloseTo(r);
      expect(dot(sub(t, c), sub(shape.tip, t))).toBeCloseTo(0, 9);
    }
    // Simétrico em torno do eixo da ponta.
    expect(shape.tangents[0].x - c.x).toBeCloseTo(-(shape.tangents[1].x - c.x));
    expect(shape.tangents[0].y).toBeCloseTo(shape.tangents[1].y);
  });

  it('o polígono preenchido é fechado pela ponta e pelas tangentes e o arco fica sobre o círculo', () => {
    const c = { x: 0, y: 0 };
    const shape = elevationPinShape(c, { x: 1, y: 0 }, { x: 0, y: 1 }, 1);
    expect(shape.fill[0]).toEqual(shape.tip);
    expect(shape.fill[1]).toEqual(shape.tangents[0]);
    expect(shape.fill[shape.fill.length - 1]).toEqual(shape.tangents[1]);
    for (const q of shape.fill.slice(1)) expect(len(sub(q, c))).toBeCloseTo(1);
    // O arco passa pelo ponto do círculo mais próximo da ponta (n): a região é o triângulo menos o segmento circular.
    expect(shape.fill.some((q) => Math.abs(q.x) < 1e-9 && Math.abs(q.y - 1) < 1e-9)).toBe(true);
  });

  it('a elevação leva um pino no meio da linha, com ponta para o lado de visão (esquerda de a→b) e 9 mm de diâmetro mínimo', () => {
    const g = sectionMarkGeometry({ x: 0, y: 0 }, { x: 10, y: 0 }, 'elevation', 'N', 0.1);
    expect(g.bubbles).toHaveLength(1);
    expect(g.bubbles[0]!.at.x).toBeCloseTo(5);
    expect(g.bubbles[0]!.r).toBeCloseTo(0.45); // 4,5 mm de papel × 0,1 m/mm
    expect(g.flags).toHaveLength(1);
    const tip = g.arrows[0]![0]!;
    expect(tip.x).toBeCloseTo(5);
    expect(tip.y).toBeCloseTo(0.45 * 1.6);
    expect(g.labels.length).toBeGreaterThan(0);
  });

  it('gira com a direção da vista, mantendo o tamanho', () => {
    const a = sectionMarkGeometry({ x: 0, y: 0 }, { x: 10, y: 0 }, 'elevation', 'N', 0.1);
    const b = sectionMarkGeometry({ x: 0, y: 0 }, { x: 0, y: 10 }, 'elevation', 'N', 0.1);
    const ca = a.bubbles[0]!.at;
    const cb = b.bubbles[0]!.at;
    const va = sub(a.arrows[0]![0]!, ca);
    const vb = sub(b.arrows[0]![0]!, cb);
    expect(len(va)).toBeCloseTo(len(vb));
    // a→b = +y: a esquerda é -x.
    expect(vb.x).toBeCloseTo(-len(vb));
    expect(vb.y).toBeCloseTo(0);
  });

  it('o corte continua com a bolha e as bandeiras em cada ponta (sem pino)', () => {
    const g = sectionMarkGeometry({ x: 0, y: 0 }, { x: 10, y: 0 }, 'section', 'A', 0.1);
    expect(g.bubbles).toHaveLength(2);
  });
});

describe('elevação automática no histórico', () => {
  it('`auto` cai ao editar a geometria sem `auto` no patch e fica quando o patch o mantém', () => {
    const store = new ProjectStore({ ...createEmptyProject(), views: [view({ kind: 'elevation', role: 'north', auto: true })] });
    store.exec({ type: 'updateView', id: 'v1', patch: { name: 'X' } });
    expect(store.project.views[0]!.auto).toBe(true);
    store.exec({ type: 'updateView', id: 'v1', patch: { b: { x: 9, y: 0 }, auto: true } });
    expect(store.project.views[0]!.auto).toBe(true);
    store.exec({ type: 'updateView', id: 'v1', patch: { b: { x: 8, y: 0 } } });
    expect(store.project.views[0]!.auto).toBeUndefined();
  });

  it('projeto antigo sem `auto` abre e serializa igual', () => {
    const v = view({ kind: 'elevation', role: 'north' });
    expect(JSON.parse(JSON.stringify(v))).toEqual(v);
    expect(sectionViewIssue(v)).toBeNull();
    expect(sectionViewIssue(view({ auto: true }))).toBeNull();
    expect(sectionViewIssue(view({ auto: false as never }))).not.toBeNull();
  });
});
