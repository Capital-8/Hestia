import { describe, expect, it } from 'vitest';
import type { Vec2 } from '@hestia/geom';
import { pointInPolygon } from '@hestia/geom';
import { ProjectStore, createEmptyProject, emptyTitleBlock, makeRoom, makeWall, type Project, type Sheet, type SheetViewport } from '@hestia/model';
import { roomOps, rotulosDosAmbientesNoNivel } from './rooms.ts';
import { buildSheetDrawList } from '../sheet/build.ts';
import { LIGHT } from './types.ts';
import { defaultPaint } from './style.ts';

const P = (x: number, y: number): Vec2 => ({ x, y });
const ESCALA = 50;

/** Banheiro estreito de 1,2 × 4 m com o rótulo de duas linhas que precisa girar 90°. */
function banheiro(nome = 'Banheiro Suíte'): ProjectStore {
  const s = new ProjectStore(createEmptyProject('pt'));
  const corners = [P(0, 0), P(1.2, 0), P(1.2, 4), P(0, 4)];
  corners.forEach((a, i) => s.exec({ type: 'addWall', wall: makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId: 'lv_0', a, b: corners[(i + 1) % 4]!, locationLine: 'finishInterior' }) }));
  s.exec({ type: 'addRoom', room: makeRoom({ id: 'r1', levelId: 'lv_0', name: nome, number: '101', point: P(0.6, 2), labelFields: ['name', 'area'] }) });
  return s;
}

const labelsDoBanheiro = (p: Project) =>
  roomOps(p, 'lv_0', LIGHT, false, 'fine', ESCALA, undefined, defaultPaint('room', ESCALA)).labels;

const vp = (): SheetViewport => ({ id: 'v1', view: { kind: 'plan', levelId: 'lv_0' }, at: { x: 20, y: 20 }, size: { w: 200, h: 150 }, scale: ESCALA });
const sheet = (): Sheet => ({
  id: 'sh1', number: 'A-101', name: 'Planta', size: 'A3', orientation: 'landscape', margin: 10,
  titleBlock: { ...emptyTitleBlock(), project: 'Casa', client: '', author: '', date: '2026-12-23', revision: 'R0' }, viewports: [vp()],
});

/** Caixa das linhas reconstruída só dos dados do rótulo (taxa de 0,62 do corpo por caractere, como o desenho). */
function caixaDesenhada(labels: readonly ReturnType<typeof labelsDoBanheiro>[number][], escala: number): { x0: number; y0: number; x1: number; y1: number } {
  const m = escala / 1000;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const l of labels) {
    const mm = l.papel!.fontMm!;
    const d = l.papel!.desvio;
    const off = (d?.mm ?? 0) * m;
    const ax = l.at.x + (d?.ux ?? 0) * off;
    const ay = l.at.y - (d?.uy ?? 0) * off;
    const w = l.text.length * mm * 0.62 * m;
    const h = mm * m;
    const t = ((l.rotation ?? 0) * Math.PI) / 180;
    const c = Math.cos(t);
    const s = Math.sin(t);
    for (const [lx, ly] of [[0, -h / 2], [w, -h / 2], [w, h / 2], [0, h / 2]] as const) {
      const qx = ax + lx * c - ly * s;
      const qy = ay + lx * s + ly * c;
      if (qx < x0) x0 = qx;
      if (qx > x1) x1 = qx;
      if (qy < y0) y0 = qy;
      if (qy > y1) y1 = qy;
    }
  }
  return { x0, y0, x1, y1 };
}

describe('rótulo de ambiente girado em cômodo estreito', () => {
  it('o nome e a área giram juntos em torno do mesmo ponto, na ordem de leitura', () => {
    const p = banheiro().project;
    const labels = labelsDoBanheiro(p);
    expect(labels.map((l) => l.text)).toEqual(['Banheiro Suíte', expect.stringMatching(/m²/)]);
    expect(labels[0]!.rotation).toBe(90);
    expect(labels[1]!.rotation).toBe(90);
    expect(labels[0]!.at).toEqual(labels[1]!.at);
    const d0 = labels[0]!.papel!.desvio!;
    const d1 = labels[1]!.papel!.desvio!;
    // +90° (anti-horário no modelo): a linha de cima vai para a esquerda e a de baixo para a direita.
    expect(d0.mm).toBeCloseTo(1.45, 9);
    expect(d0.ux).toBeCloseTo(-1, 9);
    expect(Math.abs(d0.uy ?? 0)).toBeLessThan(1e-9);
    expect(d1.ux).toBeCloseTo(1, 9);
    expect(Math.abs(d1.uy ?? 0)).toBeLessThan(1e-9);
  });

  it('a caixa reservada é a mesma desenhada e fica inteira dentro do banheiro, sem tocar parede', () => {
    const p = banheiro().project;
    const labels = labelsDoBanheiro(p);
    const reservada = rotulosDosAmbientesNoNivel(p, 'lv_0', ESCALA, 'pt').get('r1')!;
    expect(reservada.rotation).toBe(90);
    const desenhada = caixaDesenhada(labels, ESCALA);
    expect(desenhada.x0).toBeCloseTo(reservada.caixa.x0, 9);
    expect(desenhada.y0).toBeCloseTo(reservada.caixa.y0, 9);
    expect(desenhada.x1).toBeCloseTo(reservada.caixa.x1, 9);
    expect(desenhada.y1).toBeCloseTo(reservada.caixa.y1, 9);
    // Limites literais do banheiro (0..1,2 × 0..4 m): a caixa fica com folga das quatro paredes.
    expect(reservada.caixa.x0).toBeGreaterThan(0.2);
    expect(reservada.caixa.x1).toBeLessThan(1.0);
    expect(reservada.caixa.y0).toBeGreaterThan(0.2);
    expect(reservada.caixa.y1).toBeLessThan(3.8);
    const poligono = [{ x: 0, y: 0 }, { x: 1.2, y: 0 }, { x: 1.2, y: 4 }, { x: 0, y: 4 }];
    for (const q of [
      { x: reservada.caixa.x0, y: reservada.caixa.y0 },
      { x: reservada.caixa.x1, y: reservada.caixa.y0 },
      { x: reservada.caixa.x1, y: reservada.caixa.y1 },
      { x: reservada.caixa.x0, y: reservada.caixa.y1 },
    ]) expect(pointInPolygon(q, [poligono])).toBe(true);
  });

  it('na prancha as duas linhas saem giradas no mesmo sentido e lado a lado, na ordem de leitura', () => {
    const s = banheiro();
    s.exec({ type: 'addSheet', sheet: sheet() });
    const list = buildSheetDrawList(s.project, 'sh1')!;
    const g = list.groups[0]!;
    const nome = g.texts.find((t) => t.text === 'Banheiro Suíte')!;
    const area = g.texts.find((t) => /m²/.test(t.text))!;
    expect(nome.rotation).toBe(90);
    expect(area.rotation).toBe(90);
    expect(nome.at.y).toBeCloseTo(area.at.y, 9);
    expect(nome.at.x).toBeLessThan(area.at.x);
  });

  it('sem rotação o rótulo de sempre continua igual (desvio vertical sem ux)', () => {
    const s = new ProjectStore(createEmptyProject('pt'));
    const corners = [P(0, 0), P(6, 0), P(6, 4), P(0, 4)];
    corners.forEach((a, i) => s.exec({ type: 'addWall', wall: makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId: 'lv_0', a, b: corners[(i + 1) % 4]! }) }));
    s.exec({ type: 'addRoom', room: makeRoom({ id: 'r1', levelId: 'lv_0', name: 'Sala', number: '101', point: P(3, 2), labelFields: ['name', 'area'] }) });
    const labels = roomOps(s.project, 'lv_0', LIGHT, false, 'fine', ESCALA, undefined, defaultPaint('room', ESCALA)).labels;
    expect(labels[0]!.rotation).toBeUndefined();
    expect(labels[1]!.rotation).toBeUndefined();
    expect(labels[0]!.papel!.desvio).toEqual({ mm: 1.45, uy: -1 });
    expect(labels[1]!.papel!.desvio).toEqual({ mm: 1.2, uy: 1 });
  });
});
