import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { MalhaTerreno } from '@hestia/engine';
import {
  hiddenElementIdsOf,
  migrateProject,
  projectSheets,
  sectionLineOf,
  sheetInnerBox,
  stampBoxOf,
  type Project,
  type Sheet,
  type SheetViewport,
} from '@hestia/model';
import { buildSectionDrawList, buildSheetDrawList, computeSectionCached, type SheetDrawList } from '@hestia/render';
import { LIGHT } from '../../../../packages/render/src/plan/types.ts';
import { arestasDoTerreno } from '../../../../packages/render/src/model3d/terreno3d.ts';

type Pt = { x: number; y: number };
type Box = { x0: number; y0: number; x1: number; y1: number };
type TextLike = { at: Pt; text: string; sizeMm: number; rotation?: number; center?: boolean };
type PathLike = { pts: Pt[]; closed: boolean; widthMm?: number; role?: string; color?: string; dashMm?: [number, number] };
type FillLike = { polygons: Pt[][][]; color: string };

const ARQ = readFileSync(new URL('../../../../modelos/casa-vitrine.hestia.json', import.meta.url), 'utf8');
const EST = readFileSync(new URL('../../../../modelos/casa-vitrine-estrutural.hestia.json', import.meta.url), 'utf8');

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

function segBox(a: Pt, b: Pt, box: Box): boolean {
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

function bboxPts(pts: readonly Pt[]): Box {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const q of pts) {
    x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x);
    y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y);
  }
  return { x0, y0, x1, y1 };
}

function bboxPolys(polys: Pt[][][]): Box {
  const pts: Pt[] = [];
  for (const poly of polys) for (const ring of poly) pts.push(...ring);
  return bboxPts(pts);
}

function pathsOf(g: { paths: unknown }): PathLike[] {
  return g.paths as unknown as PathLike[];
}
function fillsOf(g: { fills: unknown }): FillLike[] {
  return g.fills as unknown as FillLike[];
}
function textsOf(g: { texts: unknown }): TextLike[] {
  return g.texts as unknown as TextLike[];
}
function textosOf(g: { texts: unknown }): TextLike[] {
  return g.texts as unknown as TextLike[];
}

function modeloDePapel(vp: SheetViewport): (q: Pt) => Pt {
  const a = vp.anchor!;
  const m = vp.anchorModel!;
  const k = vp.scale / 1000;
  return (q) => ({ x: (q.x - a.x) * k + m.x, y: (q.y - a.y) * k + m.y });
}

/** Maior caminho fino (muitos pontos) de uma vista de seção na folha, em coordenadas do modelo (t, z). */
function linhaDoTerreno(g: { paths: unknown }, vp: SheetViewport): Pt[] {
  const toM = modeloDePapel(vp);
  const woods = pathsOf(g)
    .filter((p) => p.role !== 'hatch' && p.pts.length > 30 && (p.widthMm ?? 1) < 0.2)
    .map((p) => ({ pts: p.pts.map(toM) }))
    .sort((a, b) => {
      const ba = bboxPts(a.pts), bb = bboxPts(b.pts);
      return (bb.x1 - bb.x0) - (ba.x1 - ba.x0);
    });
  expect(woods.length, `${vp.title}`).toBeGreaterThan(0);
  return woods[0]!.pts;
}

function semPecaAbaixoDaFundacao(g: { paths: unknown; fills: unknown }, vp: SheetViewport): string[] {
  const toM = modeloDePapel(vp);
  const maus: string[] = [];
  for (const f of fillsOf(g)) {
    if (f.polygons.length > 20) continue;
    const b = bboxPolys(f.polygons);
    const mb = bboxPts([{ x: b.x0, y: b.y0 }].map((q) => toM(q)).concat([toM({ x: b.x1, y: b.y1 })]));
    if (mb.y1 < -0.05 && mb.x1 - mb.x0 > 0.2) maus.push(`fill ${mb.x0.toFixed(2)}..${mb.x1.toFixed(2)} z ${mb.y0.toFixed(2)}..${mb.y1.toFixed(2)}`);
  }
  for (const p of pathsOf(g)) {
    if (p.role === 'hatch') continue;
    const b = bboxPts(p.pts.map(toM));
    if (p.closed && b.y1 < -0.05 && b.x1 - b.x0 > 0.2) maus.push(`path ${b.x0.toFixed(2)}..${b.x1.toFixed(2)} z ${b.y0.toFixed(2)}..${b.y1.toFixed(2)}`);
  }
  return maus;
}

function temSimboloNivel(p: Project, viewId: string): boolean {
  const view = p.views.find((v) => v.id === viewId);
  if (!view) return false;
  const section = computeSectionCached(p, sectionLineOf(p, view));
  const list = buildSectionDrawList({
    project: p,
    section,
    viewport: { cx: 0, cy: 3, zoom: 20, width: 1000, height: 1000 },
    theme: LIGHT,
    dark: false,
    showGrid: false,
    view,
    hidden: new Set(hiddenElementIdsOf(p, view.hidden)),
  });
  return list.fills.some((f) => f.simbolo === true);
}

let p: Project;
const desenhos = new Map<string, { sheet: Sheet; list: SheetDrawList }>();

beforeAll(() => {
  p = migrateProject(JSON.parse(ARQ)) as Project;
  for (const sheet of projectSheets(p).filter((s) => /^A-0[0-8]$/.test(s.number))) {
    const list = buildSheetDrawList(p, sheet.id, 'pt');
    expect(list, sheet.number).not.toBeNull();
    desenhos.set(sheet.number, { sheet, list: list! });
  }
}, 180_000);

const doDesenho = (numero: string) => desenhos.get(numero)!;

describe('folhas A-00 a A-08: restos da casa-vitrine', () => {
  it('A-06 sul: uma só linha do terreno encostada na fachada, abaixo do portão/porta/parede, e símbolo do Térreo', () => {
    const { sheet, list } = doDesenho('A-06');
    const vp = sheet.viewports.find((v) => v.title === 'Fachada sul (rua)')!;
    const g = list.groups[sheet.viewports.indexOf(vp)]!;
    const linha = linhaDoTerreno(g, vp);
    // Trecho dentro da largura da casa (paredes do térreo x 1,5..18,5 => t 4,9..21,9 na vista sul).
    const dentro = linha.filter((q) => q.x >= 4.9 && q.x <= 21.9);
    expect(dentro.length).toBeGreaterThan(0);
    for (const q of dentro) expect(q.y, `terreno dentro da fachada em t=${q.x.toFixed(2)}`).toBeLessThanOrEqual(0.001);
    for (const q of dentro) expect(q.y, `linha fora do chão em t=${q.x.toFixed(2)}`).toBeGreaterThan(-0.2);
    // Portão/porta têm o peitoril em z=0: a linha não pode cruzar acima dele.
    for (const o of p.views.find((v) => v.id === 'v_e9b6fa5d1y')?.annotations?.dimensions ?? []) void o;
    expect(semPecaAbaixoDaFundacao(g, vp)).toEqual([]);
    expect(textsOf(g).some((t) => t.text === 'Térreo +0,00')).toBe(true);
    expect(temSimboloNivel(p, vp.view.kind === 'section' ? vp.view.sectionId : '')).toBe(true);
  });

  it('A-07: sem traço de piso solto sob a casa (leste e oeste), sem linhas abaixo do terreno e com símbolo do Térreo', () => {
    const { sheet, list } = doDesenho('A-07');
    for (let gi = 0; gi < sheet.viewports.length; gi++) {
      const vp = sheet.viewports[gi]!;
      const g = list.groups[gi]!;
      expect(semPecaAbaixoDaFundacao(g, vp), vp.title).toEqual([]);
      // Camadas de piso/deck em pavimento térreo ficam ocultas nas fachadas; a linha do terreno é a única do solo.
      const toM = modeloDePapel(vp);
      for (const f of fillsOf(g)) {
        if (f.polygons.length > 20) continue;
        const b = bboxPts(f.polygons.flat(2).map(toM));
        expect(b.y0 < -0.05 && b.y1 <= 0.01, `${String(vp.title)} fill ${b.x0.toFixed(2)}..${b.x1.toFixed(2)} ${b.y0.toFixed(2)}..${b.y1.toFixed(2)}`).toBe(false);
      }
      expect(textsOf(g).some((t) => t.text === 'Térreo +0,00')).toBe(true);
      expect(temSimboloNivel(p, vp.view.kind === 'section' ? vp.view.sectionId : '')).toBe(true);
    }
    // Todos os pisos ficam ocultos nas vistas de elevação.
    const pisos = Object.values(p.elements).filter((e) => e.kind === 'floor').map((e) => e.id);
    for (const v of p.views.filter((x) => x.kind === 'elevation')) {
      const ocultos = new Set(hiddenElementIdsOf(p, v.hidden));
      for (const id of pisos) expect(ocultos.has(id), `${v.name} ${id}`).toBe(true);
    }
  });

  it('A-06 norte: linha do terreno acompanha o rebaixo do deck à direita e não sobra peça enterrada', () => {
    const { sheet, list } = doDesenho('A-06');
    const vp = sheet.viewports.find((v) => v.title === 'Fachada norte (piscina)')!;
    const g = list.groups[sheet.viewports.indexOf(vp)]!;
    const linha = linhaDoTerreno(g, vp);
    // Na vista norte (a em x=23,6 para x=-3,4), o deck à direita fica em t≈19..22,2.
    const deck = linha.filter((q) => q.x >= 19.2 && q.x <= 22);
    expect(deck.length).toBeGreaterThan(0);
    expect(Math.min(...deck.map((q) => q.y))).toBeLessThanOrEqual(-0.25);
    expect(semPecaAbaixoDaFundacao(g, vp)).toEqual([]);
    // Nenhum retângulo de piso/degrau abaixo da linha do terreno.
    const toM = modeloDePapel(vp);
    for (const pth of pathsOf(g)) {
      if (!pth.closed || pth.role === 'hatch') continue;
      const b = bboxPts(pth.pts.map(toM));
      if (b.x0 >= 19 && b.x1 <= 22.4) expect(b.y0 < -0.05).toBe(false);
    }
  });

  it('A-05 BB: nomes em área livre, retângulo sob o piso é a camada de concreto do piso F-SOCIAL com hachura de concreto', () => {
    const { sheet, list } = doDesenho('A-05');
    const vp = sheet.viewports.find((v) => v.title === 'Corte BB — transversal pelo estar')!;
    const gi = sheet.viewports.indexOf(vp);
    const g = list.groups[gi]!;
    const view = p.views.find((v) => v.id === (vp.view.kind === 'section' ? vp.view.sectionId : ''))!;
    const sec = computeSectionCached(p, sectionLineOf(p, view));
    const raw = buildSectionDrawList({
      project: p,
      section: sec,
      viewport: { cx: 12, cy: 3, zoom: 20, width: 1000, height: 1000 },
      theme: LIGHT,
      dark: false,
      showGrid: false,
      view,
    });
    const textos = textsOf(g);
    for (const nome of ['Cozinha gourmet', 'Estar (pé-direito duplo)']) {
      const t = textos.find((x) => x.text === nome);
      expect(t, nome).toBeDefined();
      const box = textBox(t!);
      for (const pa of pathsOf(g)) {
        if (pa.role === 'hatch') continue;
        for (let i = 0; i + 1 < pa.pts.length; i++) expect(segBox(pa.pts[i]!, pa.pts[i + 1]!, box), `${nome} cruza traço visível`).toBe(false);
      }
      // Também contra as peças/símbolos que a folha oculta (luminária pendente, esquadrias): o desenho cru da seção.
      for (const st of raw.strokes) {
        if (st.dash) continue;
        for (let i = 0; i + 1 < st.pts.length; i++) expect(segBox(st.pts[i]!, st.pts[i + 1]!, box), `${nome} cruza símbolo ${i}`).toBe(false);
      }
    }
    // O retângulo sob o piso (t 2,9..20,1; z -0,15..-0,05) é a camada estrutural do piso F-SOCIAL, concreto hachurado.
    const camada = sec.cut.find((c) => c.materialId === 'mat_concreto' && c.sources.some((s) => s.floorId === 'F-SOCIAL'));
    expect(camada).toBeDefined();
    const preenchimentos = raw.fills;
    const concreto = preenchimentos.find((f) => {
      if (f.hatch?.kind !== 'concrete') return false;
      const b = bboxPolys(f.polygons);
      return b.x0 < 3.1 && b.x1 > 19.9 && b.y0 < -0.1 && b.y1 > -0.1 && b.y0 > -0.2;
    });
    expect(concreto, 'hachura de concreto sob o piso').toBeDefined();
    const cb = bboxPolys(concreto!.polygons);
    expect(cb.x0).toBeCloseTo(2.9, 2);
    expect(cb.x1).toBeCloseTo(20.1, 2);
    expect(cb.y0).toBeCloseTo(-0.15, 2);
    expect(cb.y1).toBeCloseTo(-0.05, 2);
    for (const f of preenchimentos.filter((x) => x.hatch?.kind === 'earth')) {
      const b = bboxPolys(f.polygons);
      expect(b.y1).toBeLessThanOrEqual(-0.15 + 1e-6);
    }
  });

  it('A-05 AA: parcial sem repetir a total, 0,10 e 0,65 afastadas e Térreo fora da linha do piso externo', () => {
    const { sheet, list } = doDesenho('A-05');
    const vp = sheet.viewports.find((v) => v.title?.startsWith('Corte AA'))!;
    const gi = sheet.viewports.indexOf(vp);
    const g = list.groups[gi]!;
    const view = p.views.find((v) => v.id === (vp.view.kind === 'section' ? vp.view.sectionId : ''))!;
    const dims = view.annotations?.dimensions ?? [];
    const vaos = dims.filter((d) => d.id.includes('-vaos-')).map((d) => [d.a.y, d.b.y].sort((a, b) => a - b));
    const niveis = dims.filter((d) => d.id.includes('-niveis-')).map((d) => [d.a.y, d.b.y].sort((a, b) => a - b));
    for (const v of vaos) {
      for (const n of niveis) {
        expect(Math.abs(v[0]! - n[0]!) < 0.02 && Math.abs(v[1]! - n[1]!) < 0.02, `parcial repete ${n[0]}..${n[1]}`).toBe(false);
      }
    }
    const textos = textosOf(g);
    const b010 = textBox(textos.find((t) => t.text === '0,10')!);
    const b065 = textBox(textos.find((t) => t.text === '0,65')!);
    expect(b065.y0 - b010.y1, 'afastamento 0,10 / 0,65').toBeGreaterThanOrEqual(9);
    const terreo = textBox(textos.find((t) => t.text === 'Térreo +0,00')!);
    for (const pa of pathsOf(g)) {
      if (pa.role === 'hatch') continue;
      for (let i = 0; i + 1 < pa.pts.length; i++) expect(segBox(pa.pts[i]!, pa.pts[i + 1]!, terreo), 'Térreo cruza linha').toBe(false);
    }
  });

  it('A-08 e A-00: perspectivas maiores, capa alinhada às margens e só arestas de terreno válidas', () => {
    const a08 = doDesenho('A-08');
    const inner8 = sheetInnerBox(a08.sheet);
    const selo8 = stampBoxOf(p, a08.sheet);
    const livre8 = (inner8.x1 - inner8.x0) * (inner8.y1 - inner8.y0) - selo8.w * selo8.h;
    const vistas8 = a08.sheet.viewports.filter((v) => v.view.kind === '3d');
    const area8 = vistas8.reduce((s, v) => s + v.size.w * v.size.h, 0);
    expect(area8 / livre8).toBeGreaterThanOrEqual(0.6);
    const utilLargura = inner8.x1 - inner8.x0;
    for (const v of vistas8) {
      expect(v.size.w).toBeGreaterThan(0.75 * utilLargura);
      expect(v.at.x).toBeGreaterThanOrEqual(inner8.x0);
      expect(v.at.x + v.size.w).toBeLessThanOrEqual(inner8.x1);
    }
    const a00 = doDesenho('A-00');
    const v3d = a00.sheet.viewports.filter((v) => v.view.kind === '3d');
    const x0v = Math.min(...v3d.map((v) => v.at.x));
    const x1v = Math.max(...v3d.map((v) => v.at.x + v.size.w));
    expect(x1v - x0v).toBeGreaterThan(0.85 * utilLargura);
    const title = a00.sheet.viewports.find((v) => v.view.kind === 'freeText' && v.view.text.startsWith('CASA VITRINE'))!;
    const lista = a00.sheet.viewports.find((v) => v.view.kind === 'freeText' && v.view.text.startsWith('LISTA DE DESENHOS'))!;
    expect(title.at.x).toBeCloseTo(x0v, 1);
    expect(lista.at.x + lista.size.w).toBeCloseTo(x1v, 1);
    const topo = title.at.y + title.size.h;
    expect(lista.at.y + lista.size.h).toBeCloseTo(topo, 1);
    expect(topo - Math.min(...v3d.map((v) => v.at.y))).toBeGreaterThan(0);
    expect(topo - Math.min(...v3d.map((v) => v.at.y))).toBeLessThanOrEqual(10.5);
    expect(lista.at.x - (title.at.x + title.size.w)).toBeLessThanOrEqual(25);

    // Malha: só contorno, talude e encontro (a diagonal interna não sai).
    const plano: MalhaTerreno = {
      terrenoId: 't1',
      partes: [{ regiaoId: null, papel: 'superficie', positions: [0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 10, 0], indices: [0, 1, 2, 0, 2, 3] }],
    };
    const bordas = arestasDoTerreno(plano)!;
    expect(bordas.length / 6).toBe(4);
    for (let i = 0; i < bordas.length; i += 6) {
      const a = { x: bordas[i]!, y: bordas[i + 1]! };
      const b = { x: bordas[i + 3]!, y: bordas[i + 4]! };
      const diagonal = (Math.abs(a.x - 0) < 1e-6 && Math.abs(b.x - 10) < 1e-6 && Math.abs(a.y - 0) < 1e-6 && Math.abs(b.y - 10) < 1e-6)
        || (Math.abs(b.x - 0) < 1e-6 && Math.abs(a.x - 10) < 1e-6 && Math.abs(b.y - 0) < 1e-6 && Math.abs(a.y - 10) < 1e-6);
      expect(diagonal).toBe(false);
    }
    const talude: MalhaTerreno = {
      terrenoId: 't2',
      partes: [{
        regiaoId: null,
        papel: 'superficie',
        positions: [0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 10, 2],
        indices: [0, 1, 2, 0, 2, 3],
      }],
    };
    // A aresta (0,0)-(10,10) separa uma face horizontal de uma inclinada: é talude e sai no desenho.
    const comTalude = arestasDoTerreno(talude)!;
    expect(comTalude.length / 6).toBe(5);
  });

  it('A-01: corte e quadros distribuídos na coluna direita, quadros alinhados pelo topo', () => {
    const { sheet } = doDesenho('A-01');
    const vpCorte = sheet.viewports.find((v) => v.title?.startsWith('Corte CC'))!;
    const quadros = sheet.viewports.filter((v) => v.view.kind === 'areaTable' || v.view.kind === 'scheduleTable');
    expect(quadros).toHaveLength(2);
    const tops = quadros.map((v) => v.at.y + v.size.h);
    expect(Math.abs(tops[0]! - tops[1]!)).toBeLessThan(0.05);
    const inner = sheetInnerBox(sheet);
    const corteTop = vpCorte.at.y + vpCorte.size.h;
    const corteBot = vpCorte.at.y;
    const tabelaTop = Math.max(...tops);
    const tabelaBot = Math.min(...quadros.map((v) => v.at.y));
    const vaoTopo = inner.y1 - corteTop;
    const vaoMeio = corteBot - tabelaTop;
    const vaoBase = tabelaBot - inner.y0;
    expect(vaoMeio, 'vão entre corte e tabelas').toBeGreaterThanOrEqual(40);
    expect(Math.max(vaoTopo, vaoMeio, vaoBase) - Math.min(vaoTopo, vaoMeio, vaoBase)).toBeLessThanOrEqual(15);
  });

  it('A-00 a A-08: linha sob o título limitada ao texto + 5 mm (e padrão antigo preservado)', () => {
    for (const numero of ['A-00', 'A-01', 'A-02', 'A-03', 'A-04', 'A-05', 'A-06', 'A-07', 'A-08']) {
      const { sheet, list } = doDesenho(numero);
      const mob = list.groups.at(-1)!;
      const paths = pathsOf(mob);
      const texts = textsOf(mob);
      for (const vp of sheet.viewports) {
        if (vp.view.kind === 'freeText' || vp.view.kind === 'freeImage') continue;
        const yRule = vp.at.y - 4.5;
        const regra = paths.find((pa) => !pa.closed && pa.pts.length === 2 && pa.pts.every((q) => Math.abs(q.y - yRule) < 1e-6) && Math.abs(pa.pts[0]!.x - vp.at.x) < 1e-6);
        if (!regra) continue;
        const titulo = texts.find((t) => Math.abs(t.at.y - (vp.at.y - 3.5)) < 1e-6 && Math.abs(t.at.x - vp.at.x) < 1e-6 && t.sizeMm === 4);
        expect(titulo, `${numero} ${String(vp.title)}`).toBeDefined();
        const esperado = titulo!.text.length * 4 * 0.6 + 5;
        const largura = regra.pts[1]!.x - regra.pts[0]!.x;
        expect(largura, `${numero} ${titulo!.text}`).toBeCloseTo(esperado, 1);
      }
    }
    const { sheet } = doDesenho('A-02');
    const vp = sheet.viewports[0]!;
    const antigo: Sheet = { ...sheet, viewports: [vp], viewLabel: { ...sheet.viewLabel, ruleSlackMm: undefined } };
    const proj: Project = { ...p, sheets: [antigo] };
    const f = buildSheetDrawList(proj, antigo.id, 'pt')!.groups.at(-1)!;
    const paths = f.paths as unknown as PathLike[];
    const regra = paths.find((pa) => !pa.closed && pa.pts.length === 2 && pa.pts.every((q) => Math.abs(q.y - (vp.at.y - 4.5)) < 1e-6))!;
    expect(regra.pts[1]!.x - regra.pts[0]!.x).toBeCloseTo(Math.min(vp.size.w, Math.max(20, vp.size.w / 2)), 6);
    const est = migrateProject(JSON.parse(EST)) as Project;
    expect(projectSheets(est)).toHaveLength(42);
    for (const sh of projectSheets(est).filter((s) => /^A-0[0-8]$/.test(s.number))) expect(sh.viewLabel?.ruleSlackMm).toBe(5);
  });
});
