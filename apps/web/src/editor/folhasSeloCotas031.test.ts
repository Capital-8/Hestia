import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  dimensionGeometry,
  dimensionPoints,
  migrateProject,
  projectSheets,
  type Project,
  type Sheet,
  type SheetViewport,
} from '@hestia/model';
import { buildSheetDrawList, levelBox, toPaper, viewMappingOf } from '@hestia/render';

type Pt = { x: number; y: number };
type Box = { x0: number; y0: number; x1: number; y1: number };
type TextLike = { at: Pt; text: string; sizeMm: number; rotation?: number; center?: boolean };

const OFICIAL = readFileSync(new URL('../../../../modelos/casa-vitrine.hestia.json', import.meta.url), 'utf8');
const base = (): Project => migrateProject(JSON.parse(OFICIAL)) as Project;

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

const orient = (a: Pt, b: Pt, c: Pt): number => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
const segIntersect = (a: Pt, b: Pt, c: Pt, d: Pt): boolean => {
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  return o1 * o2 < -1e-9 && o3 * o4 < -1e-9;
};
const inPoly = (q: Pt, poly: Pt[]): boolean => {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if ((a.y > q.y) !== (b.y > q.y) && q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
};
function boxHitsPoly(box: Box, poly: Pt[]): boolean {
  const corners: Pt[] = [
    { x: box.x0, y: box.y0 },
    { x: box.x1, y: box.y0 },
    { x: box.x1, y: box.y1 },
    { x: box.x0, y: box.y1 },
  ];
  if (corners.some((q) => inPoly(q, poly))) return true;
  for (let i = 0; i < 4; i++) {
    const a = corners[i]!;
    const b = corners[(i + 1) % 4]!;
    for (let j = 0; j < poly.length; j++) {
      if (segIntersect(a, b, poly[j]!, poly[(j + 1) % poly.length]!)) return true;
    }
  }
  return false;
}
function segHitsPoly(a: Pt, b: Pt, poly: Pt[]): boolean {
  if (inPoly(a, poly) || inPoly(b, poly)) return true;
  for (let i = 0; i < poly.length; i++) if (segIntersect(a, b, poly[i]!, poly[(i + 1) % poly.length]!)) return true;
  return false;
}

function poolPolygonsInPaper(p: Project, vp: SheetViewport, to: (q: Pt) => Pt): Pt[][] {
  const lb = levelBox(p, 'lv_0')!;
  const centre = { x: (lb.minX + lb.maxX) / 2, y: (lb.minY + lb.maxY) / 2 };
  const map = toPaper(vp, viewMappingOf(vp, centre));
  const out: Pt[][] = [];
  for (const e of Object.values(p.elements)) {
    if (e.kind !== 'pool' || e.levelId !== 'lv_0') continue;
    const { width, length, center, rotation } = e.params as { width: number; length: number; center: Pt; rotation: number };
    const c = Math.cos(rotation ?? 0);
    const s = Math.sin(rotation ?? 0);
    const quad: Pt[] = [
      { x: -width / 2, y: -length / 2 },
      { x: width / 2, y: -length / 2 },
      { x: width / 2, y: length / 2 },
      { x: -width / 2, y: length / 2 },
    ].map((q) => {
      const w = { x: center.x + q.x * c - q.y * s, y: center.y + q.x * s + q.y * c };
      return map ? map(w) : to(w);
    });
    out.push(quad);
  }
  return out;
}

describe('folhas 031: selo e cotas do térreo', () => {
  it('selo mostra folha n/N, responsável, registro e revisões da prancha, sem texto de versão', () => {
    const p = base();
    const sheets = projectSheets(p);
    const total = String(sheets.length).padStart(2, '0');
    expect(sheets.length).toBe(9);
    const alvo = sheets.find((s) => s.number === 'A-02')!;
    const n = String(sheets.findIndex((s) => s.id === alvo.id) + 1).padStart(2, '0');
    const baseList = buildSheetDrawList(p, alvo.id, 'pt')!;
    const baseTxt = baseList.groups.at(-1)!.texts.map((t) => t.text);
    expect(baseTxt.some((s) => s.includes(`${n}/${total}`)), `${alvo.number} ${n}/${total}`).toBe(true);
    expect(baseTxt.some((s) => /0\.[23]\.\d/.test(s)), `${alvo.number} versão`).toBe(false);
    const custom: Project = {
      ...p,
      sheets: p.sheets!.map((s): Sheet => (s.id === alvo.id ? {
        ...s,
        titleBlock: { ...s.titleBlock, responsible: 'Responsável de teste', responsibleRegistration: 'Registro ABC-9' },
        revisions: [{ tag: 'R07', date: '20/12/2026', description: 'Revisão de teste', by: 'Teste' }],
      } : s)),
    };
    const list = buildSheetDrawList(custom, alvo.id, 'pt')!;
    const txt = list.groups.at(-1)!.texts.map((t) => t.text);
    expect(txt).toContain('Responsável de teste');
    expect(txt).toContain('Registro ABC-9');
    expect(txt.some((s) => s.includes('R07'))).toBe(true);
    expect(txt).toContain('Revisão de teste');
    expect(txt).toContain('20/12/2026');
    expect(txt).toContain('Teste');

    const vazio: Project = {
      ...p,
      sheets: p.sheets!.map((s): Sheet => (s.id === alvo.id ? {
        ...s,
        titleBlock: { ...s.titleBlock, responsible: '', responsibleRegistration: '', client: '', address: '', author: '' },
        revisions: [],
      } : s)),
    };
    const listaVazia = buildSheetDrawList(vazio, alvo.id, 'pt');
    expect(listaVazia).not.toBeNull();
    const txtVazio = listaVazia!.groups.at(-1)!.texts.map((t) => t.text);
    expect(txtVazio.some((s) => s.includes('03/09'))).toBe(true);
    expect(txtVazio).not.toContain('Responsável de teste');
    expect(txtVazio).not.toContain('Revisão de teste');
  });

  it('A-02: as cadeias de cotas do térreo não caem sobre a piscina', () => {
    const p = base();
    const sheet = projectSheets(p).find((s) => s.number === 'A-02')!;
    const vp = sheet.viewports[0]!;
    expect(vp.view.kind).toBe('plan');
    const lb = levelBox(p, 'lv_0')!;
    const centre = { x: (lb.minX + lb.maxX) / 2, y: (lb.minY + lb.maxY) / 2 };
    const map = toPaper(vp, viewMappingOf(vp, centre));
    const pools = poolPolygonsInPaper(p, vp, map);
    expect(pools.length).toBeGreaterThan(0);

    const nivel = p.levels.find((l) => l.id === 'lv_0')!;
    const dims = nivel.dimensions ?? [];
    expect(dims.length).toBeGreaterThan(0);
    expect(dims.some((d) => d.offset === 0 && (d.mode === 'horizontal' || d.mode === 'vertical'))).toBe(false);
    const collision: string[] = [];
    for (const d of dims) {
      const { a, b } = dimensionPoints(p, d);
      const g = dimensionGeometry(a, b, d.offset, vp.scale / 1000, 2);
      const la = map(g.line[0]);
      const lb2 = map(g.line[1]);
      for (const poly of pools) {
        if (segHitsPoly(la, lb2, poly)) collision.push(`${d.id} linha sobre a piscina`);
      }
    }

    const list = buildSheetDrawList(p, sheet.id, 'pt')!;
    for (const t of list.groups[0]!.texts.filter((x) => /^\d+,\d+$/.test(x.text))) {
      const box = textBox(t);
      for (const poly of pools) {
        if (boxHitsPoly(box, poly)) collision.push(`${t.text} sobre a piscina`);
      }
    }
    expect(collision).toEqual([]);
  });
});
