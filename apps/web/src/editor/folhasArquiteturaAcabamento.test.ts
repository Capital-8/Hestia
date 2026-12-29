import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { migrateProject, projectSheets, sheetInnerBox, stampBoxOf, type Project, type Sheet, type SheetViewport } from '@hestia/model';
import { buildSheetDrawList, planPartsOf, planViewOf, sectionPartsOf, toPaper, viewMappingOf, type SheetDrawList, type ViewportParts } from '@hestia/render';
import { ProjectStore, createEmptyProject, makeLevel, makeSlab, makeWall } from '@hestia/model';
import { buildSheetLayers, levelBox, viewportPartsCached } from '@hestia/render';
import { sheetCacheStats } from '../../../../packages/render/src/sheet/partsCache.ts';
import { buildBigProject } from './pranchasFixture.ts';
import { addViewAction, newSheet, SCALE_OPTIONS } from './sheetActions.ts';

type Box = { x0: number; y0: number; x1: number; y1: number };
type TextLike = { at: { x: number; y: number }; text: string; sizeMm: number; rotation?: number; center?: boolean };

function textBox(t: TextLike): Box {
  const lines = t.text.split('\n');
  const w = Math.max(1, ...lines.map((l) => l.length)) * t.sizeMm * 0.62;
  const h = lines.length * t.sizeMm;
  const rot = Math.round((((t.rotation ?? 0) % 360) + 360) % 360);
  const half = t.center ? w / 2 : 0;
  if (rot === 90) return { x0: t.at.x - h, x1: t.at.x, y0: t.at.y - half, y1: t.at.y - half + w };
  if (rot === 270) return { x0: t.at.x, x1: t.at.x + h, y0: t.at.y - half, y1: t.at.y - half + w };
  if (rot === 180) return { x0: t.at.x - (t.center ? w / 2 : w), x1: t.at.x + (t.center ? w / 2 : 0), y0: t.at.y - h, y1: t.at.y };
  return { x0: t.at.x - half, x1: t.at.x - half + w, y0: t.at.y, y1: t.at.y + h };
}

const inside = (b: Box, box: Box, tol = 0.01): boolean =>
  b.x0 >= box.x0 - tol && b.x1 <= box.x1 + tol && b.y0 >= box.y0 - tol && b.y1 <= box.y1 + tol;
const overlaps = (a: Box, b: Box, gap = 0.1): boolean =>
  a.x0 < b.x1 - gap && b.x0 < a.x1 - gap && a.y0 < b.y1 - gap && b.y0 < a.y1 - gap;
const viewportBox = (vp: Pick<SheetViewport, 'at' | 'size'>): Box => ({ x0: vp.at.x, y0: vp.at.y, x1: vp.at.x + vp.size.w, y1: vp.at.y + vp.size.h });
const stampBox = (b: { x: number; y: number; w: number; h: number }): Box => ({ x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h });

function segBox(a: { x: number; y: number }, b: { x: number; y: number }, box: Box): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const clip = (p: number, q: number): boolean => {
    if (Math.abs(p) < 1e-12) return q >= 0;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };
  return clip(-dx, a.x - box.x0) && clip(dx, box.x1 - a.x) && clip(-dy, a.y - box.y0) && clip(dy, box.y1 - a.y) && t0 <= t1;
}

/** Luminância relativa sRGB de uma cor hex. */
function luminancia(color: string): number {
  const h = color.replace('#', '');
  if (!/^[0-9a-f]{6}$/i.test(h)) return 0;
  const canal = (i: number): number => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * canal(0) + 0.7152 * canal(2) + 0.0722 * canal(4);
}

function measureParts(parts: ViewportParts): Box {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const v = (q: { x: number; y: number }): void => {
    x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x);
    y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y);
  };
  for (const pa of parts.paths) pa.pts.forEach(v);
  for (const f of parts.fills) for (const poly of f.polygons) for (const ring of poly) ring.forEach(v);
  for (const t of parts.texts) {
    const b = textBox(t);
    v({ x: b.x0, y: b.y0 }); v({ x: b.x1, y: b.y1 });
  }
  return { x0, y0, x1, y1 };
}

let p: Project;
const desenhos = new Map<string, { sheet: Sheet; list: SheetDrawList }>();

beforeAll(() => {
  p = migrateProject(JSON.parse(readFileSync(new URL('../../../../modelos/casa-vitrine.hestia.json', import.meta.url), 'utf8'))) as Project;
  for (const sheet of projectSheets(p).filter((s) => /^A-0[0-8]$/.test(s.number))) {
    const list = buildSheetDrawList(p, sheet.id, 'pt');
    expect(list, sheet.number).not.toBeNull();
    desenhos.set(sheet.number, { sheet, list: list! });
  }
}, 180_000);

const desenho = (numero: string) => desenhos.get(numero)!;

/** Pontos de um segmento recortado à caixa; null se fora. */
function clipSeg(a: { x: number; y: number }, b: { x: number; y: number }, box: Box): { x: number; y: number }[] | null {
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const clip = (p: number, q: number): boolean => {
    if (Math.abs(p) < 1e-12) return q >= 0;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };
  if (!clip(-dx, a.x - box.x0) || !clip(dx, box.x1 - a.x) || !clip(-dy, a.y - box.y0) || !clip(dy, box.y1 - a.y)) return null;
  return [
    { x: a.x + dx * t0, y: a.y + dy * t0 },
    { x: a.x + dx * t1, y: a.y + dy * t1 },
  ];
}

describe('folhas de arquitetura A-00 a A-08: acabamento', () => {
  it('para cada folha, desenho e rótulos ficam na área útil e fora do carimbo', () => {
    const falhas: string[] = [];
    for (const numero of ['A-00', 'A-01', 'A-02', 'A-03', 'A-04', 'A-05', 'A-06', 'A-07', 'A-08']) {
      const { sheet, list } = desenho(numero);
      const inner = sheetInnerBox(sheet);
      const stamp = stampBox(stampBoxOf(p, sheet));
      for (const [gi, g] of list.groups.entries()) {
        const vp = sheet.viewports[gi];
        if (vp) {
          const box = viewportBox(vp);
          if (!inside(box, inner)) falhas.push(`${numero} caixa ${vp.title ?? vp.id} fora da área útil`);
          if (overlaps(box, stamp, 0.01)) falhas.push(`${numero} caixa sobre o carimbo ${vp.title ?? vp.id}`);
          if (g.clip && overlaps({ x0: g.clip.x, y0: g.clip.y, x1: g.clip.x + g.clip.w, y1: g.clip.y + g.clip.h }, stamp, 0.01)) falhas.push(`${numero} recorte sobre o carimbo`);
          if (vp.view.kind === '3d') {
            const margin = 1;
            for (const pa of g.paths) for (const q of pa.pts) {
              if (!inside({ x0: q.x, y0: q.y, x1: q.x, y1: q.y }, { x0: box.x0 + margin, y0: box.y0 + margin, x1: box.x1 - margin, y1: box.y1 - margin }, 0.01)) {
                falhas.push(`${numero} ${vp.title} 3D toca a borda`);
                break;
              }
            }
            if (g.paths.length === 0) falhas.push(`${numero} ${vp.title} 3D sem desenho`);
          }
        }
        const isFurniture = gi === list.groups.length - 1;
        for (const t of g.texts) {
          if (isFurniture && t.at.x >= stamp.x0) continue;
          const b = textBox(t);
          if (!inside(b, inner, 0.02)) falhas.push(`${numero} texto ${JSON.stringify(t.text)} fora da área útil`);
          if (overlaps(b, stamp, 0.01)) falhas.push(`${numero} texto ${JSON.stringify(t.text)} sobre o carimbo`);
        }
        if (vp) {
          const clip = g.clip ? { x0: g.clip.x, y0: g.clip.y, x1: g.clip.x + g.clip.w, y1: g.clip.y + g.clip.h } : viewportBox(vp);
          for (const pa of g.paths) {
            for (let i = 0; i + 1 < pa.pts.length; i++) {
              const c = clipSeg(pa.pts[i]!, pa.pts[i + 1]!, clip);
              if (!c) continue;
              for (const q of c) {
                if (!inside({ x0: q.x, y0: q.y, x1: q.x, y1: q.y }, inner, 0.02)) falhas.push(`${numero} traço fora da área útil`);
                if (overlaps({ x0: q.x, y0: q.y, x1: q.x, y1: q.y }, stamp, 0.01)) falhas.push(`${numero} traço sobre carimbo`);
              }
            }
          }
        }
      }
    }
    expect(falhas.slice(0, 20)).toEqual([]);
  }, 120_000);

  it('A-03: rótulo de ambiente não cruza parede', () => {
    const { sheet, list } = desenho('A-03');
    const vp = sheet.viewports[0]!;
    const g = list.groups[0]!;
    const rooms = new Set(Object.values(p.elements).filter((e): e is Extract<(typeof p.elements)[string], { kind: 'room' }> => e.kind === 'room' && e.levelId === 'lv_1').map((e) => e.name));
    const labels = g.texts.filter((t) => rooms.has(t.text));
    expect(labels.length).toBeGreaterThanOrEqual(15);
    const lb = levelBox(p, 'lv_1')!;
    const centre = { x: (lb.minX + lb.maxX) / 2, y: (lb.minY + lb.maxY) / 2 };
    const to = toPaper(vp, viewMappingOf(vp, centre));
    const view = planViewOf(p, 'lv_1');
    const segs: Array<[{ x: number; y: number }, { x: number; y: number }]> = [];
    for (const rw of Object.values(view.geo.walls)) {
      for (const layer of rw.layers) {
        for (const poly of layer.cut) {
          for (const ring of poly) {
            for (let i = 0; i < ring.length; i++) segs.push([to(ring[i]!), to(ring[(i + 1) % ring.length]!)]);
          }
        }
      }
    }
    for (const t of labels) {
      const b = { x0: textBox(t).x0 + 0.15, x1: textBox(t).x1 - 0.15, y0: textBox(t).y0 + 0.02, y1: textBox(t).y1 - 0.02 };
      for (const [a, c] of segs) expect(segBox(a, c, b), `${t.text} cruza parede`).toBe(false);
    }
  });

  it('A-02 e A-07: usam a maior escala padrão que cabe, sem cortar cotas', () => {
    const standard = [...SCALE_OPTIONS].sort((a, b) => a - b).filter((s) => s >= 5);
    for (const numero of ['A-02', 'A-07']) {
      const { sheet, list } = desenho(numero);
      const vp = sheet.viewports[0]!;
      const inner = sheetInnerBox(sheet);
      const stamp = stampBoxOf(p, sheet);
      const usable = { x0: inner.x0, y0: inner.y0, x1: Math.min(inner.x1, stamp.x), y1: inner.y1 };
      const box = viewportBox(vp);
      expect(box.x0, numero).toBeGreaterThanOrEqual(usable.x0 - 0.01);
      expect(box.x1, numero).toBeLessThanOrEqual(usable.x1 + 0.01);
      expect(standard).toContain(vp.scale);
      // A escala escolhida cabe (o conteúdo desenhado não é cortado); a imediatamente maior não cabe.
      const g = list.groups[0]!;
      for (const pa of g.paths) for (const q of pa.pts) expect(inside({ x0: q.x, y0: q.y, x1: q.x, y1: q.y }, box, 0.02), `${numero} desenho cortado`).toBe(true);
      for (const t of g.texts) expect(inside(textBox(t), box, 0.02), `${numero} ${t.text} cortado`).toBe(true);
      const maior = [...standard].reverse().find((s) => s < vp.scale);
      if (maior !== undefined) {
        const parts = measurementAt(numero, vp, maior);
        const b = measureParts(parts);
        const w = b.x1 - b.x0;
        const h = b.y1 - b.y0;
        const cabe = w <= usable.x1 - usable.x0 + 0.01 && h <= usable.y1 - usable.y0 + 0.01;
        expect(cabe, `${numero} caberia em 1:${maior} (${w.toFixed(1)}×${h.toFixed(1)})`).toBe(false);
      }
    }
  });

  function measurementAt(numero: string, vp: SheetViewport, scale: number): ViewportParts {
    const base: SheetViewport = { ...vp, id: `${vp.id}_med`, at: { x: 0, y: 0 }, size: { w: 4000, h: 4000 }, scale };
    if (vp.view.kind === 'plan') return planPartsOf(p, vp.view.levelId, base, 'pt', vp.view.planId);
    if (vp.view.kind === 'section') return sectionPartsOf(p, vp.view.sectionId, base, 'pt');
    throw new Error(`vista sem medição ${numero}`);
  }

  it('A-04: contorno, águas/hachura e cotas leem na impressão, inclusive com meio-tom no projeto', () => {
    const { list } = desenho('A-04');
    const g = list.groups[0]!;
    // Contornos (faixas não brancas), hachura e traços de cota escuros o suficiente para o papel.
    const fills = g.fills.filter((f) => f.color.toLowerCase() !== '#ffffff');
    expect(fills.length).toBeGreaterThan(0);
    for (const f of fills) expect(luminancia(f.color), `fill ${f.color}`).toBeLessThan(0.35);
    const paths = g.paths.filter((s) => s.color.toLowerCase() !== '#ffffff');
    expect(paths.length).toBeGreaterThan(0);
    for (const s of paths) expect(luminancia(s.color), `traço ${s.color}`).toBeLessThan(0.35);
    for (const t of g.texts) expect(luminancia(t.color), `texto ${t.text}`).toBeLessThan(0.2);

    // Causa geral: mesmo com meio-tom na categoria, a folha escurece traço/hachura/contorno claros (qualquer projeto).
    const s = new ProjectStore(createEmptyProject('contraste'));
    s.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 }) });
    s.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }) });
    s.exec({ type: 'addSlab', slab: makeSlab({ id: 's1', typeId: 'ls_mac12', levelId: 'lv_0', boundary: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }] }) });
    s.exec({ type: 'addDimension', levelId: 'lv_0', dimension: { id: 'd1', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, offset: 0.6 } });
    s.exec({ type: 'setLevelGraphics', levelId: 'lv_0', patch: { overrides: { slab: { halftone: true } } } });
    const sheetBase = newSheet(s.project);
    s.exec({
      type: 'addSheet',
      sheet: {
        ...sheetBase,
        id: 'sh_teste_contraste',
        size: 'A1',
        orientation: 'landscape',
        viewports: [{ id: 'v1', view: { kind: 'plan', levelId: 'lv_0' }, at: { x: 35, y: 35 }, size: { w: 300, h: 200 }, scale: 100 }],
      },
    });
    const parts = buildSheetDrawList(s.project, 'sh_teste_contraste', 'pt')!.groups[0]!;
    const claro = [...parts.fills.filter((f) => f.color !== '#ffffff').map((f) => f.color), ...parts.paths.filter((s) => s.color !== '#ffffff').map((s) => s.color)]
      .filter((c) => luminancia(c) > 0.3 && !/^#f/i.test(c));
    expect(claro).toEqual([]);
  });

  it('fluidez: projeto grande redesenha a prancha sem recalcular vistas e com teto de tempo', () => {
    const store: ProjectStore = buildBigProject({ levels: 2, rooms: 4 });
    const sheetId = 'sh_fluidez';
    store.exec({ type: 'addSheet', sheet: { ...newSheet(store.project), id: sheetId, size: 'A1', orientation: 'landscape' } });
    addViewAction(store, sheetId, { kind: 'plan', levelId: 'lv_0' }, 50, true);
    const sheet = projectSheets(store.project).find((s) => s.id === sheetId)!;
    sheetCacheStats.clear();
    const t0 = performance.now();
    const a = buildSheetLayers(store.project, sheetId, 'pt')!;
    const frio = performance.now() - t0;
    expect(sheetCacheStats.parts().misses).toBe(1);
    const antes = sheetCacheStats.parts();
    const t1 = performance.now();
    for (let i = 0; i < 10; i++) {
      const b = buildSheetLayers(store.project, sheetId, 'pt')!;
      expect(b.layers[0]!.parts).toBe(a.layers[0]!.parts);
    }
    const quente = (performance.now() - t1) / 10;
    expect(sheetCacheStats.parts().misses).toBe(antes.misses);
    expect(sheetCacheStats.parts().hits).toBeGreaterThanOrEqual(antes.hits + 10);
    // Mover a vista no papel reaproveita o mesmo desenho (só translada).
    const vp = sheet.viewports[0]!;
    store.exec({ type: 'updateViewport', sheetId, id: vp.id, patch: { at: { x: vp.at.x + 5, y: vp.at.y + 3 } } });
    const movida = buildSheetLayers(store.project, sheetId, 'pt')!;
    expect(sheetCacheStats.parts().misses).toBe(antes.misses);
    expect(movida.layers[0]!.parts).toBe(a.layers[0]!.parts);
    expect(movida.layers[0]!.shift).toEqual({ x: 5, y: 3 });
    // Selecionar/redesenhar (pan/zoom) não refaz a vista.
    const antesSel = sheetCacheStats.parts();
    viewportPartsCached(store.project, sheet.viewports[0]!, 'pt');
    expect(sheetCacheStats.parts().misses).toBe(antesSel.misses);
    console.log(`[fluidez folhas] 2 níveis 16 ambientes: frio ${frio.toFixed(0)} ms, quente ${quente.toFixed(1)} ms`);
    expect(frio).toBeLessThan(15_000);
    expect(quente).toBeLessThan(150);
  }, 60_000);
});
