import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { disciplineOfElement, migrateProject, planOf, projectSheets, sheetInnerBox, stampBoxOf, type Project, type Sheet } from '@hestia/model';
import { floorFills } from '../../../../packages/render/src/plan/floors.ts';
import { paintOps, planStyleOf } from '../../../../packages/render/src/plan/style.ts';
import { tonsDaDisciplinaNoDesenho } from '../../../../packages/render/src/plan/disciplinaNoDesenho.ts';
import { LIGHT } from '../../../../packages/render/src/plan/types.ts';
import { buildSheetDrawList, type SheetDrawList } from '@hestia/render';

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

const overlap = (a: Box, b: Box, gap = 0.1): boolean =>
  a.x0 < b.x1 - gap && b.x0 < a.x1 - gap && a.y0 < b.y1 - gap && b.y0 < a.y1 - gap;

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

const viewportBox = (vp: Sheet['viewports'][number]): Box => ({ x0: vp.at.x, y0: vp.at.y, x1: vp.at.x + vp.size.w, y1: vp.at.y + vp.size.h });

let p: Project;
const desenhos = new Map<string, { sheet: Sheet; list: SheetDrawList }>();

beforeAll(() => {
  p = migrateProject(JSON.parse(readFileSync(new URL('../../../../modelos/casa-vitrine.hestia.json', import.meta.url), 'utf8'))) as Project;
  for (const sheet of projectSheets(p).filter((s) => /^A-0[0-8]$/.test(s.number))) {
    const list = buildSheetDrawList(p, sheet.id, 'pt');
    expect(list, sheet.number).not.toBeNull();
    desenhos.set(sheet.number, { sheet, list: list! });
  }
}, 120_000);

const doDesenho = (numero: string) => desenhos.get(numero)!;
const textosDoGrupo = (list: SheetDrawList, gi: number): TextLike[] => list.groups[gi]!.texts as TextLike[];

/** Textos da prancha fora do carimbo: vistas, textos livres e legendas das vistas. */
function textosForaDoCarimbo(sheet: Sheet, list: SheetDrawList): TextLike[] {
  const stamp = stampBoxOf(p, sheet);
  const out: TextLike[] = [];
  for (let gi = 0; gi < list.groups.length; gi++) {
    for (const t of textosDoGrupo(list, gi)) {
      if (gi === list.groups.length - 1 && t.at.x >= stamp.x) continue;
      out.push(t);
    }
  }
  return out;
}

describe('folhas de arquitetura A-00 a A-08 (revisão)', () => {
  it('A-02: planta e cotas ficam inteiras dentro da janela da vista, sem nada cortado', () => {
    const { sheet, list } = doDesenho('A-02');
    const vp = sheet.viewports[0]!;
    const box = viewportBox(vp);
    const g = list.groups[0]!;
    const fora: string[] = [];
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const ve = (x: number, y: number, what: string) => {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      if (x < box.x0 - 0.01 || x > box.x1 + 0.01 || y < box.y0 - 0.01 || y > box.y1 + 0.01) fora.push(what);
    };
    for (const pa of g.paths) for (const q of pa.pts) ve(q.x, q.y, `traço (${q.x.toFixed(1)},${q.y.toFixed(1)})`);
    for (const f of g.fills) for (const poly of f.polygons) for (const ring of poly) for (const q of ring) ve(q.x, q.y, `preenchimento (${q.x.toFixed(1)},${q.y.toFixed(1)})`);
    for (const t of textosDoGrupo(list, 0)) {
      const b = textBox(t);
      ve(b.x0, b.y0, `texto ${t.text}`);
      ve(b.x1, b.y1, `texto ${t.text}`);
    }
    expect(fora).toEqual([]);
    expect(minX).toBeGreaterThan(box.x0 + 1);
    expect(maxX).toBeLessThan(box.x1 - 1);
    expect(minY).toBeGreaterThan(box.y0 + 1);
    expect(maxY).toBeLessThan(box.y1 - 1);
  });

  it('A-01: o marcador de fachada fica inteiro dentro da moldura, sem corte', () => {
    const { sheet, list } = doDesenho('A-01');
    const vp = sheet.viewports[0]!;
    const box = viewportBox(vp);
    const g = list.groups[0]!;
    const fora: string[] = [];
    for (const pa of g.paths) for (const q of pa.pts) if (!inside({ x0: q.x, y0: q.y, x1: q.x, y1: q.y }, box)) fora.push(`traço ${q.x.toFixed(1)},${q.y.toFixed(1)}`);
    for (const t of textosDoGrupo(list, 0)) {
      const b = textBox(t);
      if (!inside(b, box)) fora.push(`texto ${t.text}`);
      if (t.text === 'Fachada Sul' || t.text === 'A-06') expect(b.x0, t.text).toBeGreaterThan(box.x0 + 0.5);
    }
    expect(fora).toEqual([]);
    const marcador = textosDoGrupo(list, 0).find((t) => t.text === 'Fachada Sul');
    expect(marcador).toBeDefined();
    const b = textBox(marcador!);
    expect(b.y0).toBeGreaterThan(box.y0 + 0.5);
    expect(b.x0).toBeGreaterThan(box.x0 + 0.5);
    expect(b.x1).toBeLessThan(box.x1 - 0.5);
    expect(b.y1).toBeLessThan(box.y1 - 0.5);
  });

  it('A-01 e A-05: rótulos de nível não caem sobre linhas do corte', () => {
    const nomes = p.levels.map((l) => `${l.name} `);
    for (const numero of ['A-01', 'A-05']) {
      const { sheet, list } = doDesenho(numero);
      for (let gi = 0; gi < sheet.viewports.length; gi++) {
        const vp = sheet.viewports[gi]!;
        if (vp.view.kind !== 'section') continue;
        const box = viewportBox(vp);
        const g = list.groups[gi]!;
        const rotulos = textosDoGrupo(list, gi).filter((t) => nomes.some((n) => t.text.startsWith(n)));
        expect(rotulos.length, `${numero} ${vp.title}`).toBeGreaterThan(0);
        for (const t of rotulos) {
          const b = textBox(t);
          expect(inside(b, box), `${numero} ${vp.title} ${t.text}`).toBe(true);
          const alvo: Box = { x0: b.x0 + 0.15, x1: b.x1 - 0.15, y0: b.y0 + 0.05, y1: b.y1 - 0.15 };
          for (const pa of g.paths) {
            if (pa.role === 'hatch') continue;
            for (let i = 0; i + 1 < pa.pts.length; i++) {
              expect(segBox(pa.pts[i]!, pa.pts[i + 1]!, alvo), `${numero} ${vp.title} ${t.text} cruza traço`).toBe(false);
            }
          }
        }
      }
    }
  });

  it('A-03, A-05 e A-06 (e as demais A-0): nenhum texto sobreposto', () => {
    for (const numero of ['A-00', 'A-01', 'A-02', 'A-03', 'A-04', 'A-05', 'A-06', 'A-07', 'A-08']) {
      const { sheet, list } = doDesenho(numero);
      const itens = textosForaDoCarimbo(sheet, list).map((t) => ({ t, b: textBox(t) }));
      const sobrepostos: string[] = [];
      for (let i = 0; i < itens.length; i++) {
        for (let j = i + 1; j < itens.length; j++) {
          if (overlap(itens[i]!.b, itens[j]!.b, 0.15)) sobrepostos.push(`${JSON.stringify(itens[i]!.t.text)} x ${JSON.stringify(itens[j]!.t.text)}`);
        }
      }
      expect(sobrepostos, numero).toEqual([]);
    }
  });

  it('A-03: o círculo de cada etiqueta de porta e janela fica a 0,5 mm do nome dos ambientes e das cotas', () => {
    const { sheet, list } = doDesenho('A-03');
    const textos = textosForaDoCarimbo(sheet, list);
    const nomes = new Set(Object.values(p.elements).flatMap((e) => (e.kind === 'room' ? [e.name] : [])));
    const alvos = textos.filter((t) => nomes.has(t.text) || /^\d+,\d{2}$/.test(t.text));
    expect(alvos.some((t) => nomes.has(t.text))).toBe(true);
    const encostados: string[] = [];
    let circulos = 0;
    for (const tag of textos.filter((t) => /^[PJ]\d+$/.test(t.text))) {
      // O contorno da etiqueta: o traço fechado de muitos lados centrado no texto dela.
      const aro = list.groups
        .flatMap((g) => g.paths)
        .map((pa) => {
          const xs = pa.pts.map((q) => q.x);
          const ys = pa.pts.map((q) => q.y);
          return { n: pa.pts.length, c: { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 }, r: (Math.max(...xs) - Math.min(...xs)) / 2 };
        })
        .find((o) => o.n >= 12 && o.r < 6 && Math.hypot(o.c.x - tag.at.x, o.c.y - tag.at.y) < 1.5);
      if (!aro) continue;
      circulos++;
      for (const t of alvos) {
        const b = textBox(t);
        const d = Math.hypot(Math.max(b.x0 - aro.c.x, 0, aro.c.x - b.x1), Math.max(b.y0 - aro.c.y, 0, aro.c.y - b.y1));
        if (d < aro.r + 0.5) encostados.push(`${tag.text} x ${t.text} (${(d - aro.r).toFixed(2)} mm)`);
      }
    }
    expect(circulos).toBeGreaterThan(10);
    expect(encostados).toEqual([]);
  });

  it('A-00 a A-08: margem de encadernação de 25 mm e textos afastados da borda', () => {
    for (const numero of ['A-00', 'A-01', 'A-02', 'A-03', 'A-04', 'A-05', 'A-06', 'A-07', 'A-08']) {
      const { sheet, list } = doDesenho(numero);
      const inner = sheetInnerBox(sheet);
      expect(inner.x0, numero).toBe(25);
      expect(sheet.margins?.left, numero).toBe(25);
      const stamp = stampBoxOf(p, sheet);
      for (const vp of sheet.viewports) {
        const b = viewportBox(vp);
        expect(b.x0, `${numero} ${vp.id}`).toBeGreaterThanOrEqual(inner.x0 - 1e-6);
        expect(b.y0, `${numero} ${vp.id}`).toBeGreaterThanOrEqual(inner.y0 - 1e-6);
        expect(b.x1, `${numero} ${vp.id}`).toBeLessThanOrEqual(inner.x1 + 1e-6);
        expect(b.y1, `${numero} ${vp.id}`).toBeLessThanOrEqual(inner.y1 + 1e-6);
        expect(b.x0 < stamp.x + stamp.w && stamp.x < b.x1 && b.y0 < stamp.y + stamp.h && stamp.y < b.y1, `${numero} ${vp.id} sobre o carimbo`).toBe(false);
      }
      for (const t of textosForaDoCarimbo(sheet, list)) {
        const b = textBox(t);
        expect(b.x0, `${numero} ${JSON.stringify(t.text)} margem esquerda`).toBeGreaterThanOrEqual(inner.x0 + 4);
        expect(b.y0, `${numero} ${JSON.stringify(t.text)} borda inferior`).toBeGreaterThanOrEqual(inner.y0 + 4);
        expect(b.x1, `${numero} ${JSON.stringify(t.text)} borda direita`).toBeLessThanOrEqual(inner.x1 - 4);
        expect(b.y1, `${numero} ${JSON.stringify(t.text)} borda superior`).toBeLessThanOrEqual(inner.y1 - 4);
      }
    }
  });


  it('A-02: pisos mostram o desenho de superfície e itens de outra disciplina não entram na planta de arquitetura', () => {
    const { list } = doDesenho('A-02');
    const g = list.groups[0]!;
    const hachuras = g.paths.filter((p) => p.role === 'hatch');
    // 1311 depois de a laje de concreto deixar de ter padrão de superfície e as réguas passarem a ter as juntas verticais.
    // 1328 com a paginação recortada nos móveis e textos: uma linha interrompida vira dois trechos. Eram 1334 enquanto a
    // planta tinha cadeias de cotas internas, cujos textos cortavam mais linhas; elas saíram (folhasSeloCotas031 exige).
    expect(hachuras.length).toBe(1328);
    // A folha desenha a superfície dos pisos do exemplo com o padrão de material e a espessura de papel da escala.
    const plano = planOf(p, 'lv_0');
    const tons = tonsDaDisciplinaNoDesenho(p, plano.discipline, plano);
    const style = planStyleOf(p, 'lv_0', 1_000_000 / 75, 75, undefined, tons.apresentacoes);
    const ops = floorFills(p, 'lv_0', LIGHT, false, style.detail, { cx: 0, cy: 0, zoom: 1_000_000 / 75, width: 315_333, height: 458_666 }, undefined, style.paint.floor, 75);
    const painted = paintOps(ops, style.paint.floor, '#ffffff');
    expect(painted.fills.find((f) => f.hatch?.kind === 'stone')?.hatch).toMatchObject({
      kind: 'stone',
      tamanho: { larguraM: 1, alturaM: 1 },
      papel: { lineMm: 0.13, escala: 75 },
    });
    const semEletricos: Project = {
      ...p,
      elements: Object.fromEntries(Object.entries(p.elements).filter(([, e]) => !(e.kind === 'component' && e.levelId === 'lv_0' && disciplineOfElement(e, p) === 'eletrico'))),
    };
    const s2 = projectSheets(semEletricos).find((sh) => sh.number === 'A-02')!;
    const g2 = buildSheetDrawList(semEletricos, s2.id, 'pt')!.groups[0]!;
    expect(JSON.stringify({ paths: g2.paths, fills: g2.fills, texts: g2.texts })).toBe(JSON.stringify({ paths: g.paths, fills: g.fills, texts: g.texts }));
  });
});
