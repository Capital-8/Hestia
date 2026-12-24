import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { pointInMulti, type MultiPolygon, type Vec2 } from '@hestia/geom';
import { resolveLevel } from '@hestia/engine';
import {
  ProjectStore,
  createEmptyProject,
  emptyTitleBlock,
  makeFloor,
  makeSlab,
  migrateProject,
  projectSheets,
  type Layer,
  type Project,
  type Sheet,
} from '@hestia/model';
import {
  LIGHT,
  buildPlanDrawList,
  buildSheetDrawList,
  levelBox,
  toPaper,
  viewMappingOf,
  type PlanDrawList,
  type PlanInput,
  type SheetPoint,
} from '@hestia/render';
import { exportSheetsPdf } from '@hestia/io';
import { planDxf } from './dxfExport.ts';
import { pdfSheetOf } from './sheetImages.ts';

const P = (x: number, y: number): Vec2 => ({ x, y });
const RECT: Vec2[] = [P(0, 0), P(6, 0), P(6, 4), P(0, 4)];
const PX_POR_MM = 96 / 25.4;

type Acabamento = 'madeira' | 'ceramica' | 'concreto';

function camadas(tipo: Acabamento): Layer[] {
  if (tipo === 'concreto') return [{ function: 'structure', materialId: 'mat_concreto', thickness: 0.12, wraps: false }];
  const acabamento: Layer = {
    function: 'finish1',
    materialId: tipo === 'madeira' ? 'mat_madeira' : 'mat_ceramica',
    thickness: 0.02,
    wraps: false,
  };
  return [acabamento, { function: 'structure', materialId: 'mat_concreto', thickness: 0.12, wraps: false }];
}

function prancha(scale: number): Sheet {
  return {
    id: 'sh1',
    number: 'A-101',
    name: 'Planta',
    size: 'A3',
    orientation: 'landscape',
    margin: 10,
    titleBlock: { ...emptyTitleBlock(), project: 'Teste' },
    viewports: [{ id: 'v1', view: { kind: 'plan', levelId: 'lv_0' }, at: { x: 20, y: 20 }, size: { w: 250, h: 200 }, scale }],
  };
}

/** Projeto com uma laje só, mudando apenas o acabamento de topo; o código do tipo é o mesmo nos três. */
function projetoLaje(tipo: Acabamento, scale: number): Project {
  const s = new ProjectStore(createEmptyProject('piso-acabamento'));
  const base = s.project.slabTypes.ls_mac12!;
  s.exec({ type: 'upsertSlabType', slabType: { ...base, id: 'ls_teste_acab', code: 'LJ-AC', layers: camadas(tipo) } });
  s.exec({ type: 'addSlab', slab: makeSlab({ id: 'sj', typeId: 'ls_teste_acab', levelId: 'lv_0', boundary: RECT }) });
  s.exec({ type: 'setLevelGraphics', levelId: 'lv_0', patch: { scale } });
  return { ...s.project, sheets: [prancha(scale)] };
}

function entrada(p: Project, zoom: number): PlanInput {
  return {
    project: p,
    levelId: 'lv_0',
    resolved: resolveLevel(p, 'lv_0', new Map()),
    below: null,
    viewport: { cx: 3, cy: 2, zoom, width: 900, height: 700 },
    theme: LIGHT,
    dark: false,
    selection: [],
    hover: null,
    preview: [],
    inference: null,
    showGrid: false,
  };
}

const temPonto = (polys: MultiPolygon, p: Vec2): boolean => pointInMulti(p, polys);

function preenchimentoDa(laje: PlanDrawList): PlanDrawList['fills'][number] {
  const f = laje.fills.find((x) => !x.contour && temPonto(x.polygons, P(3, 2)));
  expect(f).toBeDefined();
  return f!;
}

/** Padrão de uma HATCH do DXF, em ordem, lendo o código 2 logo depois de cada 0/HATCH. */
function hatchesDoDxf(text: string): string[] {
  const lines = text.split(/\r?\n/);
  const out: string[] = [];
  let emHatch = false;
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number(lines[i]);
    const value = lines[i + 1]!;
    if (code === 0) {
      emHatch = value === 'HATCH';
      continue;
    }
    if (emHatch && code === 2) out.push(value);
  }
  return out;
}

function textoDoPdf(bytes: Uint8Array): string {
  let out = '';
  for (const b of bytes) out += String.fromCharCode(b);
  return out;
}

function segmentosDeHachura(lista: ReturnType<typeof buildSheetDrawList>): Array<{ a: SheetPoint; b: SheetPoint }> {
  const paths = lista!.groups[0]!.paths.filter((p) => p.role === 'hatch');
  return paths.flatMap((p) => {
    const out: Array<{ a: SheetPoint; b: SheetPoint }> = [];
    for (let i = 1; i < p.pts.length; i++) out.push({ a: p.pts[i - 1]!, b: p.pts[i]! });
    return out;
  });
}

const espacamentos = (valores: number[]): number[] => {
  const u = [...new Set(valores.map((v) => Math.round(v * 1e6) / 1e6))].sort((a, b) => a - b);
  return u.slice(1).map((v, i) => v - u[i]!);
};

function distanciaAoSegmento(p: SheetPoint, a: SheetPoint, b: SheetPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

describe('piso em planta: acabamento de topo da laje em tela, prancha, PDF e DXF', () => {
  for (const scale of [50, 100] as const) {
    it(`três lajes iguais exceto pelo topo, 1:${scale}: os resultados diferem e os padrões são réguas, grade e liso`, () => {
      const madeira = projetoLaje('madeira', scale);
      const ceramica = projetoLaje('ceramica', scale);
      const concreto = projetoLaje('concreto', scale);

      // Tela: zoom real da folha a 96 dpi (1:100 fica abaixo do antigo 40 px/m e ainda mostra o padrão legível).
      const zoomTela = (1000 / scale) * PX_POR_MM;
      const tela = (p: Project) => preenchimentoDa(buildPlanDrawList(entrada(p, zoomTela)));
      const fm = tela(madeira);
      const fc = tela(ceramica);
      const fk = tela(concreto);
      expect(fm.hatch?.kind).toBe('planks');
      expect(fm.hatch?.tamanho).toEqual({ larguraM: 0.15, alturaM: 1.2 });
      expect(fc.hatch?.kind).toBe('tileGrid');
      expect(fc.hatch?.tamanho).toEqual({ larguraM: 0.6, alturaM: 0.6 });
      expect(fk.hatch).toBeUndefined();
      expect(new Set([
        JSON.stringify(buildPlanDrawList(entrada(madeira, zoomTela)).fills),
        JSON.stringify(buildPlanDrawList(entrada(ceramica, zoomTela)).fills),
        JSON.stringify(buildPlanDrawList(entrada(concreto, zoomTela)).fills),
      ]).size).toBe(3);

      // Prancha: os três desenhos são distintos; madeira em réguas, cerâmica em grade e concreto sem hachura.
      const listaM = buildSheetDrawList(madeira, 'sh1', 'pt')!;
      const listaC = buildSheetDrawList(ceramica, 'sh1', 'pt')!;
      const listaK = buildSheetDrawList(concreto, 'sh1', 'pt')!;
      expect(new Set([JSON.stringify(listaM), JSON.stringify(listaC), JSON.stringify(listaK)]).size).toBe(3);
      const segM = segmentosDeHachura(listaM);
      const segC = segmentosDeHachura(listaC);
      const segK = segmentosDeHachura(listaK);
      expect(segM.length).toBeGreaterThan(0);
      expect(segC.length).toBeGreaterThan(0);
      expect(segK).toHaveLength(0);

      const mmPorM = 1000 / scale;
      const horizM = segM.filter((s) => Math.abs(s.b.y - s.a.y) < 1e-9 && Math.abs(s.b.x - s.a.x) > 1e-9);
      const vertM = segM.filter((s) => Math.abs(s.b.x - s.a.x) < 1e-9 && Math.abs(s.b.y - s.a.y) > 1e-9);
      expect(horizM.length).toBeGreaterThan(2);
      expect(vertM.length).toBeGreaterThan(0);
      for (const d of espacamentos(horizM.map((s) => s.a.y))) expect(d).toBeCloseTo(0.15 * mmPorM, 6);
      // Réguas: as juntas de topo são trechos da largura da régua, não retas atravessando o ambiente.
      for (const s of vertM) expect(Math.abs(s.b.y - s.a.y)).toBeLessThanOrEqual(0.15 * mmPorM + 1e-6);

      const horizC = segC.filter((s) => Math.abs(s.b.y - s.a.y) < 1e-9 && Math.abs(s.b.x - s.a.x) > 1e-9);
      const vertC = segC.filter((s) => Math.abs(s.b.x - s.a.x) < 1e-9 && Math.abs(s.b.y - s.a.y) > 1e-9);
      for (const d of espacamentos(horizC.map((s) => s.a.y))) expect(d).toBeCloseTo(0.6 * mmPorM, 6);
      for (const d of espacamentos(vertC.map((s) => s.a.x))) expect(d).toBeCloseTo(0.6 * mmPorM, 6);
      expect(Math.max(...vertC.map((s) => Math.abs(s.b.y - s.a.y)))).toBeGreaterThan(1 * mmPorM);

      // PDF: os três arquivos diferem e os dois com padrão têm mais traços que o concreto liso.
      const pdf = (p: ReturnType<typeof buildSheetDrawList>): string => textoDoPdf(exportSheetsPdf([pdfSheetOf(p!)], 'Teste'));
      const pdfM = pdf(listaM);
      const pdfC = pdf(listaC);
      const pdfK = pdf(listaK);
      expect(new Set([pdfM, pdfC, pdfK]).size).toBe(3);
      const tracos = (s: string): number => s.split('\n').filter((l) => l.endsWith(' S')).length;
      expect(tracos(pdfM)).toBeGreaterThan(tracos(pdfK));
      expect(tracos(pdfC)).toBeGreaterThan(tracos(pdfK));

      // DXF: mesma camada e mesmo contorno nos três; só a hachura do acabamento muda.
      const dxfM = planDxf(madeira, 'lv_0');
      const dxfC = planDxf(ceramica, 'lv_0');
      const dxfK = planDxf(concreto, 'lv_0');
      expect(hatchesDoDxf(dxfM)).toEqual(['HESTIA_PLANKS']);
      expect(hatchesDoDxf(dxfC)).toEqual(['HESTIA_TILEGRID']);
      expect(hatchesDoDxf(dxfK)).toEqual([]);
      expect(new Set([dxfM, dxfC, dxfK]).size).toBe(3);
    });
  }

  it('o padrão some só quando as linhas ficam ilegíveis na tela; prancha e DXF não dependem do zoom da tela', () => {
    const madeira = projetoLaje('madeira', 100);
    const ceramica = projetoLaje('ceramica', 100);
    // A 12 px/m a grade de 0,6 m ainda tem 7,2 px entre linhas (legível); a régua de 0,15 m tem 1,8 px (viraria mancha).
    expect(preenchimentoDa(buildPlanDrawList(entrada(madeira, 12))).hatch).toBeUndefined();
    expect(preenchimentoDa(buildPlanDrawList(entrada(ceramica, 12))).hatch?.kind).toBe('tileGrid');
    expect(preenchimentoDa(buildPlanDrawList(entrada(madeira, 20))).hatch?.kind).toBe('planks');
    // Na prancha 1:100 e no DXF o padrão real aparece independente do zoom da tela.
    expect(segmentosDeHachura(buildSheetDrawList(madeira, 'sh1', 'pt')).length).toBeGreaterThan(0);
    expect(hatchesDoDxf(planDxf(madeira, 'lv_0'))).toEqual(['HESTIA_PLANKS']);
  });

  it('rotação da textura da camada de acabamento gira o padrão da laje', () => {
    const s = new ProjectStore(createEmptyProject('rotacao-laje'));
    const base = s.project.slabTypes.ls_mac12!;
    s.exec({
      type: 'upsertSlabType',
      slabType: {
        ...base,
        id: 'ls_rot',
        code: 'LJ-R',
        layers: [
          { function: 'finish1', materialId: 'mat_madeira', thickness: 0.02, wraps: false, textura: { rotacao: 90 } },
          { function: 'structure', materialId: 'mat_concreto', thickness: 0.12, wraps: false, textura: { rotacao: 45 } },
        ],
      },
    });
    s.exec({ type: 'addSlab', slab: makeSlab({ id: 'sj', typeId: 'ls_rot', levelId: 'lv_0', boundary: RECT }) });
    expect(preenchimentoDa(buildPlanDrawList(entrada(s.project, 100))).hatch?.angulo).toBe(90);
  });

  it('piso solto sobre a laje continua mandando no próprio contorno e no próprio padrão', () => {
    const s = new ProjectStore(createEmptyProject('piso-sobre-laje'));
    const base = s.project.slabTypes.ls_mac12!;
    s.exec({
      type: 'upsertSlabType',
      slabType: {
        ...base,
        id: 'ls_mad',
        code: 'LJ-M',
        layers: [
          { function: 'finish1', materialId: 'mat_madeira', thickness: 0.02, wraps: false },
          { function: 'structure', materialId: 'mat_concreto', thickness: 0.12, wraps: false },
        ],
      },
    });
    const piso = [P(1, 1), P(5, 1), P(5, 3), P(1, 3)];
    s.exec({ type: 'addSlab', slab: makeSlab({ id: 'sj', typeId: 'ls_mad', levelId: 'lv_0', boundary: RECT }) });
    s.exec({ type: 'addFloor', floor: makeFloor({ id: 'ps', typeId: 'ft_ceram', levelId: 'lv_0', boundary: piso }) });
    const dl = buildPlanDrawList(entrada(s.project, 100));
    const iLaje = dl.fills.findIndex((f) => !f.contour && f.hatch?.kind === 'planks');
    const iFloor = dl.fills.findIndex((f) => !f.contour && f.hatch?.kind === 'tileGrid');
    expect(iLaje).toBeGreaterThanOrEqual(0);
    expect(iFloor).toBeGreaterThan(iLaje);
    expect(dl.fills[iFloor]!.polygons).toEqual([[piso]]);
    expect(hatchesDoDxf(planDxf(s.project, 'lv_0'))).toEqual(['HESTIA_PLANKS', 'HESTIA_TILEGRID']);
  });

  it('casa vitrine: a laje de piso superior leva réguas à Suíte 2 e ao banho ao lado, na tela e na prancha A-03', () => {
    const p = migrateProject(JSON.parse(readFileSync(new URL('../../../../modelos/casa-vitrine.hestia.json', import.meta.url), 'utf8'))) as Project;
    const suite2 = P(3.8, 8.2);
    const banho2 = P(2.7, 11.4);
    const tela = buildPlanDrawList({
      project: p,
      levelId: 'lv_1',
      resolved: resolveLevel(p, 'lv_1', new Map()),
      below: null,
      viewport: { cx: 10, cy: 12, zoom: 100, width: 1400, height: 1000 },
      theme: LIGHT,
      dark: false,
      selection: [],
      hover: null,
      preview: [],
      inference: null,
      showGrid: false,
    });
    const reguas = tela.fills.filter((f) => !f.contour && f.hatch?.kind === 'planks');
    expect(reguas.some((f) => temPonto(f.polygons, suite2))).toBe(true);
    expect(reguas.some((f) => temPonto(f.polygons, banho2))).toBe(true);

    const sheet = projectSheets(p).find((s) => s.number === 'A-03')!;
    const vp = sheet.viewports[0]!;
    const lb = levelBox(p, 'lv_1')!;
    const m = viewMappingOf(vp, { x: (lb.minX + lb.maxX) / 2, y: (lb.minY + lb.maxY) / 2 });
    const to = toPaper(vp, m);
    const lista = buildSheetDrawList(p, sheet.id, 'pt')!;
    const hachuras = lista.groups[0]!.paths.filter((x) => x.role === 'hatch');
    const pertoDe = (q: SheetPoint): number => Math.min(...hachuras.flatMap((h) => {
      const out: number[] = [];
      for (let i = 1; i < h.pts.length; i++) out.push(distanciaAoSegmento(q, h.pts[i - 1]!, h.pts[i]!));
      return out;
    }));
    // A 1:50 as réguas têm passo de 3 mm no papel: qualquer ponto do ambiente está a no máximo 1,5 mm de uma linha.
    expect(pertoDe(to(suite2))).toBeLessThanOrEqual(1.6);
    expect(pertoDe(to(banho2))).toBeLessThanOrEqual(1.6);
    expect(hatchesDoDxf(planDxf(p, 'lv_1'))).toContain('HESTIA_PLANKS');
  }, 120_000);
});
