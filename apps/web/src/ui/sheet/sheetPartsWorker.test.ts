import { beforeEach, describe, expect, it } from 'vitest';
import { computeSection, prepararKernelEmNode, projetoTerreno, resolveLevel } from '@hestia/engine';
import { makeWall, ProjectStore, sectionLineOf, type Project, type Sheet, type SheetViewport } from '@hestia/model';
import {
  assinaturaDoKernelDoDesenho,
  planPartsOf,
  sectionPartsOf,
  semearViewportParts,
  sheetCacheStats,
  temViewportPartsCached,
  type ViewportParts,
} from '@hestia/render';
import { packViewportParts, unpackViewportParts } from './sheetPartsPack.ts';
import { calcularViewportNoWorker } from './sheetPartsWorker.ts';

function cenarioComTerreno(): { p: Project; vpPlanta: SheetViewport; vpCorte: SheetViewport; vpFachada: SheetViewport } {
  const s = new ProjectStore(projetoTerreno('T2'));
  const levelId = s.project.levels[0]!.id;
  // Edificação pequena sobre o terreno T2 (0..20 x 0..20).
  const pts = [
    { x: 6, y: 6 },
    { x: 14, y: 6 },
    { x: 14, y: 14 },
    { x: 6, y: 14 },
  ];
  pts.forEach((a, i) => {
    const b = pts[(i + 1) % pts.length]!;
    s.exec({ type: 'addWall', wall: makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId, a, b, locationLine: 'finishInterior' }) });
  });
  s.exec({
    type: 'addView',
    view: { id: 'corte_t2', name: 'Corte T2', kind: 'section', a: { x: -1, y: 10 }, b: { x: 21, y: 10 }, depth: 12 },
  });
  s.exec({
    type: 'addView',
    // Linha de elevação em frente à edificação (y=6..14), mas cruzando o terreno T2 (0..20), como nas fachadas reais com sítio maior que a obra.
    view: { id: 'fachada_t2', name: 'Fachada Sul', kind: 'elevation', role: 'south', a: { x: -2, y: 2 }, b: { x: 22, y: 2 }, depth: 30 },
  });
  const vpPlanta: SheetViewport = {
    id: 'vp_planta',
    view: { kind: 'plan', levelId },
    at: { x: 20, y: 20 },
    size: { w: 200, h: 160 },
    scale: 100,
  };
  const vpCorte: SheetViewport = {
    id: 'vp_corte',
    view: { kind: 'section', sectionId: 'corte_t2' },
    at: { x: 240, y: 20 },
    size: { w: 200, h: 160 },
    scale: 100,
  };
  const vpFachada: SheetViewport = {
    id: 'vp_fachada',
    view: { kind: 'section', sectionId: 'fachada_t2' },
    at: { x: 20, y: 200 },
    size: { w: 200, h: 160 },
    scale: 100,
  };
  const sheet: Sheet = {
    id: 'sh_t2',
    number: 'A-101',
    name: 'Terreno e Vistas',
    size: 'A1',
    orientation: 'landscape',
    margin: 10,
    titleBlock: { project: 'Terreno T2', client: '', author: '', date: '23/12/2026', revision: '0' },
    viewports: [vpPlanta, vpCorte, vpFachada],
  };
  s.exec({ type: 'addSheet', sheet });
  return { p: s.project, vpPlanta, vpCorte, vpFachada };
}

function compararPartes(comWorker: ViewportParts, semWorker: ViewportParts): void {
  expect(comWorker.fills.length).toBe(semWorker.fills.length);
  expect(comWorker.paths.length).toBe(semWorker.paths.length);
  expect(comWorker.texts.length).toBe(semWorker.texts.length);
  for (let i = 0; i < semWorker.fills.length; i++) {
    const a = comWorker.fills[i]!;
    const b = semWorker.fills[i]!;
    expect(a.color).toBe(b.color);
    expect(a.polygons.length).toBe(b.polygons.length);
    for (let j = 0; j < b.polygons.length; j++) {
      expect(a.polygons[j]!.length).toBe(b.polygons[j]!.length);
      for (let k = 0; k < b.polygons[j]!.length; k++) {
        const ra = a.polygons[j]![k]!;
        const rb = b.polygons[j]![k]!;
        expect(ra.length).toBe(rb.length);
        for (let m = 0; m < rb.length; m++) {
          expect(ra[m]!.x).toBeCloseTo(rb[m]!.x, 6);
          expect(ra[m]!.y).toBeCloseTo(rb[m]!.y, 6);
        }
      }
    }
  }
  for (let i = 0; i < semWorker.paths.length; i++) {
    const a = comWorker.paths[i]!;
    const b = semWorker.paths[i]!;
    expect(a.color).toBe(b.color);
    expect(a.closed).toBe(b.closed);
    expect(a.widthMm).toBeCloseTo(b.widthMm, 6);
    expect(a.pts.length).toBe(b.pts.length);
    for (let m = 0; m < b.pts.length; m++) {
      expect(a.pts[m]!.x).toBeCloseTo(b.pts[m]!.x, 6);
      expect(a.pts[m]!.y).toBeCloseTo(b.pts[m]!.y, 6);
    }
  }
  for (let i = 0; i < semWorker.texts.length; i++) {
    const a = comWorker.texts[i]!;
    const b = semWorker.texts[i]!;
    expect(a.text).toBe(b.text);
    expect(a.at.x).toBeCloseTo(b.at.x, 6);
    expect(a.at.y).toBeCloseTo(b.at.y, 6);
  }
}

describe('sheetPartsWorker — terreno e paridade com/sem worker', () => {
  beforeEach(() => {
    sheetCacheStats.clear();
    prepararKernelEmNode();
  });

  it('fachada, corte e planta desenham o terreno idêntico com e sem worker', () => {
    const { p, vpPlanta, vpCorte, vpFachada } = cenarioComTerreno();
    const semTerreno: Project = {
      ...p,
      elements: Object.fromEntries(Object.entries(p.elements).filter(([, e]) => e.kind !== 'terrain')),
    };

    const lvId = p.levels[0]!.id;
    const rn = resolveLevel(p, lvId);
    const secCorte = computeSection(p, sectionLineOf(p, p.views.find((v) => v.id === 'corte_t2')!));
    const secFachada = computeSection(p, sectionLineOf(p, p.views.find((v) => v.id === 'fachada_t2')!));

    // Garante que o cenário realmente tem terreno desenhável em fachada, corte e planta.
    const semWorkerFachada = sectionPartsOf(p, 'fachada_t2', vpFachada, 'pt');
    const semTerrenoFachada = sectionPartsOf(semTerreno, 'fachada_t2', vpFachada, 'pt');
    expect(semWorkerFachada.fills.length).toBeGreaterThan(semTerrenoFachada.fills.length);
    expect(semWorkerFachada.paths.length).toBeGreaterThan(semTerrenoFachada.paths.length);

    const semWorkerCorte = sectionPartsOf(p, 'corte_t2', vpCorte, 'pt');
    const semTerrenoCorte = sectionPartsOf(semTerreno, 'corte_t2', vpCorte, 'pt');
    expect(semWorkerCorte.fills.length).toBeGreaterThan(semTerrenoCorte.fills.length);
    expect(semWorkerCorte.paths.length).toBeGreaterThan(semTerrenoCorte.paths.length);

    const semWorkerPlanta = planPartsOf(p, lvId, vpPlanta, 'pt');
    const semTerrenoPlanta = planPartsOf(semTerreno, lvId, vpPlanta, 'pt');
    expect(semWorkerPlanta.paths.length).toBeGreaterThan(semTerrenoPlanta.paths.length);

    const opcoes = {
      resolvedPorNivel: { [lvId]: rn },
      secoesPorId: { corte_t2: secCorte, fachada_t2: secFachada },
    };

    for (const [vp, semWorker] of [
      [vpFachada, semWorkerFachada],
      [vpCorte, semWorkerCorte],
      [vpPlanta, semWorkerPlanta],
    ] as const) {
      const calc = calcularViewportNoWorker(p, vp, 'pt', opcoes)!;
      expect(calc).not.toBeNull();
      expect(calc.kernelSig).toBe(assinaturaDoKernelDoDesenho());
      const { payload } = packViewportParts(calc.parts);
      const desempacotado = unpackViewportParts(payload);
      compararPartes(desempacotado, semWorker);
      expect(semearViewportParts(p, vp, 'pt', desempacotado, undefined, false, calc.kernelSig)).toBe(true);
      expect(temViewportPartsCached(p, vp, 'pt')).toBe(true);
    }
  });

  it('recusa semear cache quando o worker responde com assinatura de kernel sem terreno pronto', () => {
    const { p, vpFachada } = cenarioComTerreno();
    const semWorkerFachada = sectionPartsOf(p, 'fachada_t2', vpFachada, 'pt');
    expect(assinaturaDoKernelDoDesenho()).not.toBe('100000');
    expect(semearViewportParts(p, vpFachada, 'pt', semWorkerFachada, undefined, false, '100000')).toBe(false);
    expect(temViewportPartsCached(p, vpFachada, 'pt')).toBe(false);
  });
});
