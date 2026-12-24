import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, emptyTitleBlock, familiaDaBiblioteca, makeFloor, makeRoom, makeWall, type Component, type Project, type Sheet } from '@hestia/model';
import { resolveLevel } from '@hestia/engine';
import { LIGHT, buildPlanDrawList, buildSheetDrawList, type SheetDrawList } from '@hestia/render';
import { exportSheetsPdf } from '@hestia/io';
import { pdfSheetOf } from './sheetImages.ts';

const ANEL = [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 4 }, { x: 0, y: 4 }];
const ESCALA = 50;
type P = { x: number; y: number };

/** Piso de réguas, um ambiente com nome e, se pedido, uma cama no meio. */
function cena(comMovel: boolean): Project {
  const s = new ProjectStore(createEmptyProject('Piso'));
  s.exec({ type: 'addFloor', floor: makeFloor({ id: 'f', typeId: 'ft_madeira', levelId: 'lv_0', boundary: ANEL, holes: [] }) });
  ANEL.forEach((a, i) => s.exec({ type: 'addWall', wall: makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId: 'lv_0', a, b: ANEL[(i + 1) % 4]!, locationLine: 'finishInterior' }) }));
  s.exec({ type: 'addRoom', room: makeRoom({ id: 'r', levelId: 'lv_0', name: 'Suíte principal', number: '1', point: { x: 1.2, y: 3.2 } }) });
  const cama = { id: 'cama', kind: 'component', familyId: 'fam_cama', typeId: null, levelId: 'lv_0', order: 50, x: 3.5, y: 1.8, z: 0, rotation: 0, mirrored: false, mark: 'M1', values: {} } as Component;
  const p: Project = comMovel ? { ...s.project, componentFamilies: { fam_cama: structuredClone(familiaDaBiblioteca('fam_cama')!) }, elements: { ...s.project.elements, cama } } : s.project;
  const sheet: Sheet = {
    id: 'sh', number: 'A-101', name: 'Piso', size: 'A3', orientation: 'landscape', margin: 10, titleBlock: emptyTitleBlock(),
    viewports: [{ id: 'v', view: { kind: 'plan', levelId: 'lv_0' }, at: { x: 40, y: 40 }, size: { w: 200, h: 160 }, scale: ESCALA }],
  };
  return { ...p, sheets: [sheet] };
}

function dentro(anel: readonly P[], q: P): boolean {
  let d = false;
  for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
    const a = anel[i]!, b = anel[j]!;
    if (a.y > q.y !== b.y > q.y && q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y) + a.x) d = !d;
  }
  return d;
}

/** O trecho passa por dentro do contorno (amostras ao longo dele, longe 0,2 mm das bordas). */
function cruza(anel: readonly P[], a: P, b: P): boolean {
  return Array.from({ length: 400 }, (_, i) => (i + 0.5) / 400).some((t) => {
    const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t;
    return [[0.2, 0], [-0.2, 0], [0, 0.2], [0, -0.2]].every(([dx, dy]) => dentro(anel, { x: x + dx!, y: y + dy! }));
  });
}

const meios = (lista: SheetDrawList) =>
  lista.groups[0]!.paths.filter((s) => s.role === 'hatch').map((s) => ({ x: (s.pts[0]!.x + s.pts[1]!.x) / 2, y: (s.pts[0]!.y + s.pts[1]!.y) / 2 }));

/** O maior preenchimento que a cama acrescenta à folha: o corpo dela. */
function corpoDaCama(com: SheetDrawList, sem: SheetDrawList): P[] {
  const antes = new Set(sem.groups[0]!.fills.map((f) => JSON.stringify(f.polygons)));
  const novos = com.groups[0]!.fills.filter((f) => !antes.has(JSON.stringify(f.polygons))).map((f) => f.polygons[0]![0]!);
  const area = (a: readonly P[]) => Math.abs(a.reduce((s, p, i) => s + p.x * a[(i + 1) % a.length]!.y - a[(i + 1) % a.length]!.x * p.y, 0)) / 2;
  return novos.sort((a, b) => area(b) - area(a))[0]!;
}

describe('móvel sobre piso paginado: piso, depois móvel, depois textos', () => {
  const com = buildSheetDrawList(cena(true), 'sh', 'pt')!;
  const sem = buildSheetDrawList(cena(false), 'sh', 'pt')!;
  const cama = corpoDaCama(com, sem);

  it('na tela o preenchimento do móvel vem depois do piso, que leva a paginação consigo', () => {
    const p = cena(true);
    const lista = buildPlanDrawList({
      project: p, levelId: 'lv_0', resolved: resolveLevel(p, 'lv_0', new Map()), below: null,
      viewport: { cx: 3, cy: 2, zoom: 100, width: 800, height: 600 }, theme: LIGHT, dark: false,
      selection: [], hover: null, preview: [], inference: null, showGrid: false,
    });
    const piso = lista.fills.findIndex((f) => f.hatch?.paginacao === true);
    const movel = lista.fills.findIndex((f) => f.polygons.flat(2).every((q) => q.x > 2 && q.x < 5 && q.y > 0.3 && q.y < 3.3));
    expect(piso).toBeGreaterThanOrEqual(0);
    expect(movel).toBeGreaterThan(piso);
  });

  const sobreACama = (lista: SheetDrawList) => lista.groups[0]!.paths.filter((s) => s.role === 'hatch' && cruza(cama, s.pts[0]!, s.pts[1]!));

  it('na prancha nenhuma linha da paginação passa sobre o móvel', () => {
    expect(sobreACama(sem).length).toBeGreaterThan(5);
    expect(sobreACama(com)).toEqual([]);
    expect(meios(com).length).toBeGreaterThan(10);
  });

  it('na prancha a paginação é interrompida atrás do nome do ambiente e usa o cinza de superfície', () => {
    const nome = com.groups[0]!.texts.find((t) => t.text.includes('Suíte principal'))!;
    const atras = meios(com).filter((m) => Math.abs(m.x - nome.at.x) < nome.sizeMm * 3 && m.y > nome.at.y && m.y < nome.at.y + nome.sizeMm * 0.6);
    expect(atras.filter((m) => Math.abs(m.x - nome.at.x) < nome.sizeMm)).toEqual([]);
    const linha = com.groups[0]!.paths.find((s) => s.role === 'hatch')!;
    expect(linha.widthMm).toBeLessThanOrEqual(0.13);
    expect(linha.color).toBe('#68696b');
  });

  it('no PDF sai o mesmo desenho: nenhum traço de paginação sobre o móvel', () => {
    let pdf = '';
    for (const b of exportSheetsPdf([pdfSheetOf(com)], 'Piso')) pdf += String.fromCharCode(b);
    const PT = 72 / 25.4;
    const traços = [...pdf.matchAll(/(-?[\d.]+) (-?[\d.]+) m (-?[\d.]+) (-?[\d.]+) l S/g)];
    const alturas = sem.groups[0]!.paths.filter((h) => h.role === 'hatch' && Math.abs(h.pts[0]!.y - h.pts[1]!.y) < 1e-6).map((h) => h.pts[0]!.y);
    const paginacao = traços.map((m) => [{ x: Number(m[1]) / PT, y: Number(m[2]) / PT }, { x: Number(m[3]) / PT, y: Number(m[4]) / PT }] as const)
      .filter(([a, b]) => Math.abs(a.y - b.y) < 1e-3 && alturas.some((y) => Math.abs(y - a.y) < 1e-2));
    const sobre = paginacao.filter(([a, b]) => cruza(cama, a, b));
    expect(paginacao.length).toBeGreaterThan(10);
    expect(sobre).toEqual([]);
  });
});
