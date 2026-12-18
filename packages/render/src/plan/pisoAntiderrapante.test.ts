import { describe, expect, it } from 'vitest';
import type { Vec2 } from '@hestia/geom';
import {
  ProjectStore,
  createEmptyProject,
  makePlanView,
  makeRamp,
  makeRoom,
  makeStair,
  makeWall,
  planOf,
  type Project,
  type Ramp,
  type Room,
  type SheetViewport,
  type Stair,
  type Wall,
} from '@hestia/model';
import { planRamp } from '@hestia/engine';
import { roomOps } from './rooms.ts';
import { stairFills } from './stairs.ts';
import { rampFills } from './ramps.ts';
import { buildPlanDrawList, type PlanInput } from './build.ts';
import { resolveLevel, resolveRamps } from '@hestia/engine';
import { defaultPaint } from './style.ts';
import { LIGHT } from './types.ts';
import {
  COR_PISO_ANTIDERRAPANTE,
  estatisticasSimboloPisoAntiderrapante,
  zerarEstatisticasSimboloPisoAntiderrapante,
} from './pisoAntiderrapante.ts';
import { straightStair } from '../stairFixture.helper.ts';
import { tonsDaDisciplinaNoDesenho } from './disciplinaNoDesenho.ts';
import { planPartsOf } from '../sheet/viewports.ts';
import type { Viewport } from '../viewport.ts';

const P = (x: number, y: number): Vec2 => ({ x, y });
const VIEW: Viewport = { cx: 3, cy: 2, zoom: 100, width: 800, height: 600 };

function sala(extra: Partial<Room> = {}): Project {
  const s = new ProjectStore(createEmptyProject());
  const cantos = [P(0, 0), P(6, 0), P(6, 4), P(0, 4)];
  cantos.forEach((a, i) => s.exec({ type: 'addWall', wall: makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId: 'lv_0', a, b: cantos[(i + 1) % 4]! }) }));
  s.exec({ type: 'addRoom', room: { ...makeRoom({ id: 'r1', levelId: 'lv_0', name: 'Sala', number: '101', point: P(3, 2) }), ...extra } });
  return s.project;
}

const roomPaint = (_p: Project) => defaultPaint('room', 100);
const roomPlanOps = (p: Project, hidden?: ReadonlySet<string>) =>
  roomOps(p, 'lv_0', LIGHT, false, 'fine', 100, hidden, roomPaint(p), undefined, 'pt');

function input(p: Project, planId?: string): PlanInput {
  return {
    project: p,
    levelId: 'lv_0',
    ...(planId === undefined ? {} : { planId }),
    resolved: resolveLevel(p, 'lv_0', new Map()),
    below: null,
    viewport: VIEW,
    theme: LIGHT,
    dark: false,
    selection: [],
    hover: null,
    preview: [],
    inference: null,
    showGrid: false,
  };
}

function grade(total: number): Project {
  const p = createEmptyProject('grade');
  const cols = 16;
  const largura = cols * 10;
  const altura = 100;
  const anel = [P(0, 0), P(largura, 0), P(largura, altura), P(0, altura)];
  anel.forEach((a, i) => {
    const b = anel[(i + 1) % anel.length]!;
    p.elements[`w${i}`] = { ...makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId: 'lv_0', a, b, locationLine: 'finishInterior' }), order: i } as Wall;
  });
  p.levels[0]!.roomSeparators = [
    ...Array.from({ length: cols - 1 }, (_, i) => ({ id: `sv${i}`, a: P((i + 1) * 10, 0), b: P((i + 1) * 10, altura) })),
    ...Array.from({ length: 9 }, (_, i) => ({ id: `sh${i}`, a: P(0, (i + 1) * 10), b: P(largura, (i + 1) * 10) })),
  ];
  for (let i = 0; i < total; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    p.elements[`r${i}`] = {
      ...makeRoom({ id: `r${i}`, levelId: 'lv_0', name: `Sala ${i}`, number: String(i), point: P(col * 10 + 5, row * 10 + 5) }),
      order: 100 + i,
      pisoAntiderrapante: 'Classe 2',
    } as Room;
  }
  return p;
}

describe('símbolo de piso antiderrapante na planta', () => {
  it('ambiente marcado recebe círculo verde, PAI, classe e chamada numerada; sem marcação não recebe', () => {
    const ops = roomPlanOps(sala({ pisoAntiderrapante: 'Classe 3' }));
    expect(ops.labels.map((l) => l.text)).toEqual(expect.arrayContaining(['Sala', 'PAI', 'Classe 3', '1']));
    expect(ops.strokes.some((s) => s.role === 'piso-antiderrapante' && s.color === COR_PISO_ANTIDERRAPANTE && s.closed)).toBe(true);
    const sem = roomPlanOps(sala());
    expect(sem.labels.map((l) => l.text)).not.toContain('PAI');
    expect(sem.strokes.some((s) => s.role === 'piso-antiderrapante')).toBe(false);
    const oculto = roomPlanOps(sala({ pisoAntiderrapante: 'Classe 2' }), new Set(['r1']));
    expect(oculto.labels).toEqual([]);
  });

  it('planta completa e prancha/PDF trazem o PAI e a chamada no ambiente', () => {
    const p = sala({ pisoAntiderrapante: 'Classe 2' });
    for (const dl of [buildPlanDrawList(input(p))]) {
      expect(dl.labels.some((l) => l.text === 'PAI')).toBe(true);
      expect(dl.labels.some((l) => l.text === 'Classe 2')).toBe(true);
      expect(dl.labels.some((l) => l.text === '1')).toBe(true);
    }
  });

  it('na planta do Preventivo (Arquitetura em meio-tom) a marcação continua visível, e a prancha também traz o PAI', () => {
    const base = sala({ pisoAntiderrapante: 'Classe 2' });
    const p: Project = {
      ...base,
      disciplines: [{ id: 'preventivo', name: 'Preventivo de incêndio' }],
      planViews: [makePlanView({ id: 'pv_prev', levelId: 'lv_0', name: 'Térreo - Preventivo', discipline: 'preventivo' })],
    };
    const plano = planOf(p, 'lv_0', 'pv_prev');
    const tons = tonsDaDisciplinaNoDesenho(p, plano.discipline, plano);
    expect(tons.halftone.has('r1')).toBe(true);
    expect(tons.hidden.has('r1')).toBe(false);
    const dl = buildPlanDrawList({ ...input(p, 'pv_prev'), hidden: tons.hidden, halftone: tons.halftone, apresentacoes: tons.apresentacoes });
    expect(dl.labels.some((l) => l.text === 'PAI')).toBe(true);
    expect(dl.labels.some((l) => l.text === 'Classe 2')).toBe(true);
    expect(dl.strokes.some((s) => s.role === 'piso-antiderrapante' && s.color === COR_PISO_ANTIDERRAPANTE)).toBe(true);
    const vp = { id: 'vp1', view: { kind: 'plan', levelId: 'lv_0', planId: 'pv_prev' }, at: { x: 0, y: 0 }, size: { w: 300, h: 200 }, scale: 100 } as SheetViewport;
    const prancha = planPartsOf(p, 'lv_0', vp, 'pt', 'pv_prev');
    expect(prancha.texts.map((t) => t.text)).toContain('PAI');
    expect(prancha.texts.map((t) => t.text)).toContain('Classe 2');
  });

  it('escada e rampa marcadas recebem o mesmo símbolo com a chamada', () => {
    const p = createEmptyProject('esc');
    const s = straightStair({ id: 'st1', risers: 10 });
    p.elements.st1 = { ...makeStair({ id: 'st1', typeId: 'stt_monolitica', levelId: 'lv_0', components: [] }), order: 1, pisoAntiderrapante: 'Classe 2' } as Stair;
    const ops = stairFills(p, [s], LIGHT, false, 'medium', VIEW, undefined, defaultPaint('stair', 100), 100, 'pt');
    expect(ops.labels.some((l) => l.text === 'PAI')).toBe(true);
    expect(ops.labels.some((l) => l.text === 'Classe 2')).toBe(true);
    expect(ops.strokes.some((x) => x.role === 'piso-antiderrapante')).toBe(true);

    const tipo = createEmptyProject().rampTypes.rmt_concreto_padrao!;
    const plano = planRamp({ start: P(0, 0), dir: P(1, 0), H: 0.8, type: tipo, shape: 'straight', turn: 'left', width: 1.5, mode: 'slope', slope: 1 / 12 });
    if ('error' in plano) throw new Error(plano.error);
    const comps = plano.parts.map((x, i) => (x.kind === 'run' ? { id: `c${i}`, kind: 'run' as const, ...x.run } : { id: `c${i}`, kind: 'landing' as const, ...x.landing }));
    const pr = createEmptyProject('ram');
    pr.elements.rp1 = { ...makeRamp({ id: 'rp1', typeId: tipo.id, levelId: 'lv_0', components: comps }), order: 1, pisoAntiderrapante: 'Classe 3' } as Ramp;
    const rr = resolveRamps(pr)[0]!;
    const rops = rampFills(pr, [rr], LIGHT, false, 'medium', VIEW, undefined, defaultPaint('ramp', 100), 100);
    expect(rops.labels.some((l) => l.text === 'PAI')).toBe(true);
    expect(rops.labels.some((l) => l.text === 'Classe 3')).toBe(true);
    expect(rops.strokes.some((x) => x.role === 'piso-antiderrapante')).toBe(true);
  });
});

describe('fluidez do piso antiderrapante na planta', () => {
  it('150 ambientes: desenha uma vez; selecionar/redesenhar não refaz; mover/inserir um refaz só o dele', () => {
    const p = grade(150);
    const paint = defaultPaint('room', 100);
    const desenhar = (proj: Project) => roomOps(proj, 'lv_0', LIGHT, false, 'fine', 100, undefined, paint, undefined, 'pt');
    zerarEstatisticasSimboloPisoAntiderrapante();
    const ops1 = desenhar(p);
    expect(estatisticasSimboloPisoAntiderrapante().desenhos).toBe(150);
    const simbolos1 = ops1.strokes.filter((s) => s.role === 'piso-antiderrapante');
    expect(simbolos1).toHaveLength(150);
    const outro = simbolos1[1]!;

    // Redesenhar, selecionar e mudar o detalhe não refazem os símbolos.
    zerarEstatisticasSimboloPisoAntiderrapante();
    desenhar(p);
    roomOps(p, 'lv_0', LIGHT, false, 'coarse', 100, undefined, paint, undefined, 'pt');
    expect(estatisticasSimboloPisoAntiderrapante().desenhos).toBe(0);

    // Mover um ambiente: só o símbolo dele é refeito; os outros continuam os mesmos objetos.
    const s = new ProjectStore(p);
    zerarEstatisticasSimboloPisoAntiderrapante();
    s.exec({ type: 'updateElements', ids: ['r0'], patch: { point: P(5.5, 5.5) } });
    const ops2 = desenhar(s.project);
    expect(estatisticasSimboloPisoAntiderrapante().desenhos).toBe(1);
    expect(ops2.strokes.some((x) => x === outro)).toBe(true);

    // Inserir um ambiente marcado: só o novo é montado.
    zerarEstatisticasSimboloPisoAntiderrapante();
    s.exec({ type: 'addRoom', room: { ...makeRoom({ id: 'nova', levelId: 'lv_0', name: 'Nova', number: '999', point: P(155, 95) }), pisoAntiderrapante: 'Classe 3' } });
    const ops3 = desenhar(s.project);
    expect(estatisticasSimboloPisoAntiderrapante().desenhos).toBe(1);
    expect(ops3.strokes.filter((x) => x.role === 'piso-antiderrapante')).toHaveLength(151);
    expect(ops3.strokes.some((x) => x === outro)).toBe(true);

    // Pan/zoom (mesma escala de vista) e teto de tempo folgado.
    zerarEstatisticasSimboloPisoAntiderrapante();
    buildPlanDrawList({ ...input(s.project), viewport: { ...VIEW, cx: 50, cy: 50, zoom: 50 } });
    expect(estatisticasSimboloPisoAntiderrapante().desenhos).toBe(0);
    const inicio = performance.now();
    for (let i = 0; i < 20; i++) desenhar(s.project);
    expect(performance.now() - inicio).toBeLessThan(4000);
  }, 60_000);
});
