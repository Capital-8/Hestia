import { describe, expect, it } from 'vitest';
import type { Polygon, Vec2 } from '@hestia/geom';
import { ProjectStore, createEmptyProject, makeFloor, type Project } from '@hestia/model';
import { floorFills } from './floors.ts';
import { hatchSegments, HATCH_MIN_PITCH_PX } from './hatch.ts';
import { hachuraCobertura, rasterizarCena } from './rasterSoftware.ts';
import { PlanScene } from './gpuPlan.ts';
import { CODIGO_HACHURA } from './lotesGpu.ts';
import { hatchPartsOf } from '../sheet/hatch.ts';
import { partsOf, toPaper, viewMappingOf } from '../sheet/convert.ts';
import { LIGHT, type PlanDrawList } from './types.ts';
import type { Viewport } from '../viewport.ts';

const P = (x: number, y: number): Vec2 => ({ x, y });
const RECT = [P(0, 0), P(2, 0), P(2, 2), P(0, 2)];
const VIEW = (zoom: number): Viewport => ({ cx: 1, cy: 1, zoom, width: 800, height: 600 });

function pisoComTamanho(tamanho?: { larguraM: number; alturaM: number }, rotacao = 0): Project {
  const s = new ProjectStore(createEmptyProject());
  s.exec({ type: 'addFloor', floor: makeFloor({ id: 'f', typeId: 'ft_madeira', levelId: 'lv_0', boundary: RECT }) });
  const p = s.project;
  const m = p.materials['mat_madeira']!;
  return {
    ...p,
    materials: {
      ...p.materials,
      mat_madeira: {
        ...m,
        ...(rotacao !== 0 ? { aparencia: { ...(m.aparencia ?? {}), textura: { imagemId: 'x', escalaMetros: 1, rotacao, deslocamento: [0, 0] as [number, number], repetir: true } } } : {}),
        graficos: {
          ...(m.graficos ?? {}),
          superficie: { primeiroPlano: { padrao: 'horizontal' as const, ...(tamanho ? { tamanho } : {}) } },
        },
      },
    },
  };
}

const linhasDoFill = (p: Project) => floorFills(p, 'lv_0', LIGHT, false, 'fine', VIEW(100)).fills[0]!.hatch!;

describe('padrão de superfície no tamanho real em metros (planta)', () => {
  it('horizontal sai no passo pedido (largura da peça) e o alinhamento é o do mundo', () => {
    const p = pisoComTamanho({ larguraM: 0.3, alturaM: 1.2 });
    const h = linhasDoFill(p);
    expect(h.kind).toBe('horizontal');
    expect(h.tamanho).toEqual({ larguraM: 0.3, alturaM: 1.2 });
    const poly: Polygon = [RECT];
    const segs = hatchSegments(poly, h.kind, 1, 0, h.tamanho);
    const ys = [...new Set(segs.map((s) => Math.round(s.a.y * 1e6) / 1e6))].sort((a, b) => a - b);
    expect(ys.length).toBeGreaterThan(3);
    for (let i = 1; i < ys.length; i++) expect(ys[i]! - ys[i - 1]!).toBeCloseTo(0.3, 6);
    // Ancorado no mundo: y múltiplo de 0,3, também deslocando o contorno.
    for (const y of ys) expect(Math.abs(y / 0.3 - Math.round(y / 0.3))).toBeLessThan(1e-6);
    const moved: Polygon = [[P(5, 4), P(7, 4), P(7, 6), P(5, 6)]];
    const ysMoved = [...new Set(hatchSegments(moved, h.kind, 1, 0, h.tamanho).map((s) => Math.round(s.a.y * 1e6) / 1e6))].sort((a, b) => a - b);
    for (const y of ysMoved) expect(Math.abs((y - 0.3) / 0.3 - Math.round((y - 0.3) / 0.3))).toBeLessThan(1e-6);
  });

  it('fiadas de tijolo: altura da fiada e largura do tijolo reais (0,065 m e 0,24 m)', () => {
    const poly: Polygon = [RECT];
    const segs = hatchSegments(poly, 'exposedBrick', 1, 0, { larguraM: 0.24, alturaM: 0.065 });
    const horiz = segs.filter((s) => Math.abs(s.a.y - s.b.y) < 1e-9);
    const ys = [...new Set(horiz.map((s) => Math.round(s.a.y * 1e6) / 1e6))].sort((a, b) => a - b);
    expect(ys.length).toBeGreaterThan(5);
    for (let i = 1; i < ys.length; i++) expect(ys[i]! - ys[i - 1]!).toBeCloseTo(0.065, 6);
    const vert = segs.filter((s) => Math.abs(s.a.x - s.b.x) < 1e-9);
    const xs = [...new Set(vert.map((s) => Math.round(s.a.x * 1e6) / 1e6))].sort((a, b) => a - b);
    expect(xs.length).toBeGreaterThan(2);
    const diffs = xs.slice(1).map((x, i) => x - xs[i]!).filter((d) => d > 0.1);
    for (const d of diffs) expect(d).toBeCloseTo(0.24, 6);
  });

  it('grade cross 0,6 × 0,6: retas paralelas a 0,6 m e respostas iguais em CPU e software', () => {
    const segs = hatchSegments([RECT], 'cross', 1, 0, { larguraM: 0.6, alturaM: 0.6 });
    const cs = [...new Set(segs
      .filter((s) => (s.b.x - s.a.x) * (s.b.y - s.a.y) > 0)
      .map((s) => Math.round((s.a.y - s.a.x) * 1e6) / 1e6))].sort((a, b) => a - b);
    expect(cs.length).toBeGreaterThan(1);
    for (let i = 1; i < cs.length; i++) expect((cs[i]! - cs[i - 1]!) / Math.SQRT2).toBeCloseTo(0.6, 4);
    const cod = CODIGO_HACHURA.cross;
    expect(hachuraCobertura(cod, 0.1, 0.1, 4, 0, 1, 1, 2, 0, 0, { larguraM: 0.6, alturaM: 0.6 })).toBe(0);
    expect(hachuraCobertura(cod, 0.1, 0.1, 20, 0, 1, 1, 2, 0, 0, { larguraM: 0.6, alturaM: 0.6 })).toBeGreaterThan(0);
  });

  it('rotação da textura da camada gira o padrão', () => {
    const h = linhasDoFill(pisoComTamanho({ larguraM: 0.3, alturaM: 1.2 }, 90));
    expect(h.angulo).toBe(90);
    const segs = hatchSegments([RECT], h.kind, 1, h.angulo ?? 0, h.tamanho);
    expect(segs.length).toBeGreaterThan(0);
    for (const s of segs) expect(Math.abs(s.b.x - s.a.x)).toBeLessThan(1e-9);
  });

  it('rotação da textura da camada (Layer.textura) também gira o padrão', () => {
    const base = pisoComTamanho({ larguraM: 0.3, alturaM: 1.2 });
    const tipo = base.floorTypes['ft_madeira']!;
    const layers = tipo.layers.map((l, i) => (i === 0 ? { ...l, textura: { rotacao: 90 } } : l));
    const p: Project = { ...base, floorTypes: { ...base.floorTypes, ft_madeira: { ...tipo, layers } } };
    const h = linhasDoFill(p);
    expect(h.angulo).toBe(90);
  });

  it('vista muito afastada: abaixo de 3 px as linhas são omitidas em vez de virar mancha', () => {
    const h = linhasDoFill(pisoComTamanho({ larguraM: 0.3, alturaM: 1.2 }));
    const pitchPx = 0.3 * 8;
    expect(pitchPx).toBeLessThan(HATCH_MIN_PITCH_PX);
    expect(hachuraCobertura(CODIGO_HACHURA.horizontal, 0.1, 0, 8, 0, 1, 1, 2, 0, 0, h.tamanho)).toBe(0);
  });
});


describe('tamanho real na cena da GPU (software emulando o shader)', () => {
  it('desenha linhas na escala real em zoom normal e as omite abaixo de 3 px', () => {
    const sq = [P(0, 0), P(2, 0), P(2, 2), P(0, 2)];
    const dl: PlanDrawList = {
      background: '#ffffff',
      fills: [{ polygons: [[sq]], color: '#ffffff', alpha: 1, hatch: { kind: 'horizontal', color: '#000000', tamanho: { larguraM: 0.5, alturaM: 1 } } }],
      strokes: [],
      labels: [],
    };
    const perto = { cx: 1, cy: 1, zoom: 100, width: 120, height: 120 };
    const s1 = new PlanScene();
    s1.setDrawList(dl, perto);
    const img1 = rasterizarCena(s1, perto, 120, 120);
    expect(Array.from({ length: img1.length / 3 }, (_, i) => img1[i * 3]!).some((c) => c < 0.5)).toBe(true);
    s1.dispose();
    const longe = { ...perto, zoom: 4 };
    const s2 = new PlanScene();
    s2.setDrawList(dl, longe);
    const img2 = rasterizarCena(s2, longe, 120, 120);
    expect(Array.from(img2).every((c) => Math.abs(c - 1) < 1e-9)).toBe(true);
    s2.dispose();
  });
});

describe('padrão real na folha (PDF/DXF pela lista de papel)', () => {
  it('passo em mm de papel igual ao pedido convertido pela escala; omite abaixo de 0,8 mm', () => {
    const m = viewMappingOf({ size: { w: 200, h: 150 }, scale: 100 }, { x: 1, y: 1 });
    const to = toPaper({ at: { x: 20, y: 20 }, size: { w: 200, h: 150 } }, m);
    const list: PlanDrawList = {
      background: '#ffffff',
      fills: [{ polygons: [[RECT]], color: '#ffffff', alpha: 1, hatch: { kind: 'horizontal', color: '#333333', tamanho: { larguraM: 0.3, alturaM: 1.2 } } }],
      strokes: [],
      labels: [],
    };
    const parts = partsOf(list, to, LIGHT);
    const ys = [...new Set(parts.paths.map((p) => Math.round(p.pts[0]!.y * 1e6) / 1e6))].sort((a, b) => a - b);
    expect(ys.length).toBeGreaterThan(3);
    for (let i = 1; i < ys.length; i++) expect(ys[i]! - ys[i - 1]!).toBeCloseTo(3, 6); // 0,3 m a 1:100 = 3 mm
    // A 1:100 um passo de 0,05 m vale 0,5 mm (< 0,8 mm): omite o padrão.
    const pequeno = hatchPartsOf([[[P(0, 0), P(10, 0), P(10, 10), P(0, 10)]]], 'horizontal', '#333333', { lineMm: 0.15, dotMm: 0.3, escala: 100 }, 0, { tamanho: { larguraM: 0.05, alturaM: 0.05 } });
    expect(pequeno.paths).toHaveLength(0);
    expect(pequeno.fills).toHaveLength(0);
    expect(parts.hachuras?.[0]?.pitchMm).toBeCloseTo(3, 6);
  });
});

