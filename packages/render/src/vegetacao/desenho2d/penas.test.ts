import { describe, expect, it } from 'vitest';
import { computeSection } from '@hestia/engine';
import { createEmptyProject, defaultPenTable, graphicsOf, levelGraphicsOf, makePlanta, makeWall, penMm, ProjectStore, sectionGraphicsOf, type CategoryOverride, type PenTable, type Project } from '@hestia/model';
import { DARK, LIGHT, type StrokeOp } from '../../plan/types.ts';
import { buildPlanDrawListPapel } from '../../plan/build.ts';
import { buildSectionDrawList } from '../../section/build.ts';
import { silhuetasPlantaNoCorte } from '../../section/vegetacao.ts';
import { resolveLevel } from '@hestia/engine';

const LINHA = { a: { x: -10, y: -10 }, b: { x: 10, y: -10 }, depth: 30 };

function projeto(plantas: Array<[string, number, number]> = [['ipe_amarelo', 0, 0]]): Project {
  const s = new ProjectStore(createEmptyProject('Penas'));
  plantas.forEach(([especieId, x, y], i) => s.exec({ type: 'addPlanta', planta: makePlanta({ id: `p${i}`, levelId: 'lv_0', especieId, at: { x, y }, altura: 8, copa: 6 }) }));
  return s.project;
}
function comPenas(p: Project, muda: (t: PenTable) => void = () => undefined): Project {
  const penTable = defaultPenTable();
  muda(penTable);
  return { ...p, graphics: { ...graphicsOf(p), penTable } };
}
/** Sobrescrita da vegetação na vista, na planta e no corte. */
function naVista(p: Project, ov: Partial<CategoryOverride>, extra: Record<string, unknown> = {}): Project {
  const lg = levelGraphicsOf(p, 'lv_0');
  const sg = sectionGraphicsOf(p);
  return {
    ...p,
    levels: p.levels.map((l) => (l.id === 'lv_0' ? { ...l, graphics: { ...lg, ...extra, overrides: { ...lg.overrides, vegetacao: { ...lg.overrides.vegetacao, ...ov } } } } : l)),
    sectionGraphics: { ...sg, ...extra, overrides: { ...sg.overrides, vegetacao: { ...sg.overrides.vegetacao, ...ov } } },
  };
}
const planta = (p: Project) => buildPlanDrawListPapel({ project: p, levelId: 'lv_0', resolved: resolveLevel(p, 'lv_0'), below: null, preview: [], snap: null, viewport: { cx: 0, cy: 0, zoom: 100, width: 3000, height: 3000 }, theme: LIGHT, dark: false, showGrid: false, selection: [], hover: null, modelOnly: true } as unknown as Parameters<typeof buildPlanDrawListPapel>[0]);
const corte = (p: Project) => buildSectionDrawList({ project: p, section: computeSection(p, LINHA), viewport: { cx: 10, cy: 4, zoom: 100, width: 3000, height: 3000 }, theme: LIGHT, dark: false, showGrid: false });
/** Traços da vegetação: os que somem quando a categoria é ocultada. */
function daVegetacao(p: Project, desenha: (p: Project) => { strokes: StrokeOp[] }): StrokeOp[] {
  const chave = (s: StrokeOp): string => JSON.stringify([s.pts, s.closed]);
  const sem = new Set(desenha(naVista(p, { visible: false })).strokes.map(chave));
  return desenha(p).strokes.filter((s) => !sem.has(chave(s)));
}
const mms = (l: readonly StrokeOp[]): number[] => [...new Set(l.map((s) => s.papel!.mm))].sort((a, b) => a - b);
const cores = (l: readonly StrokeOp[]): string[] => [...new Set(l.map((s) => s.color))].sort();
const DESENHOS = [['planta', planta], ['corte', corte]] as const;

describe('a vegetação obedece à janela de penas', () => {
  for (const [nome, desenha] of DESENHOS) {
    // A planta usa a linha "em vista"; o corte e a elevação, a "em elevação".
    const contorno = nome === 'corte' ? 'vegetacao.elev' : 'vegetacao.view';
    it(`${nome}: contorno na linha em vista, marcas na linha de dentro, e mudar a pena refaz o desenho`, () => {
      const p = comPenas(projeto());
      const antes = daVegetacao(p, desenha);
      expect(antes.length).toBeGreaterThan(20);
      const grosso = daVegetacao(comPenas(p, (t) => { t.rows[contorno].mm = 0.5; t.rows['vegetacao.inner'].mm = 0.09; }), desenha);
      const escala = grosso[0]!.papel!.escala;
      const tabela = comPenas(p, (t) => { t.rows[contorno].mm = 0.5; t.rows['vegetacao.inner'].mm = 0.09; }).graphics!.penTable!;
      expect(mms(grosso)).toEqual([penMm(tabela, 'vegetacao.inner', escala!), penMm(tabela, contorno, escala!)].sort((a, b) => a - b));
      expect(mms(grosso)).not.toEqual(mms(antes));
    });

    it(`${nome}: cor e tipo de traço da pena; sem cor, cinza; o fundo é sempre o papel`, () => {
      expect(cores(daVegetacao(projeto(), desenha))).toEqual([desenha === planta ? expect.stringMatching(/^#8[cd]8[cd]8[cd]$/) : '#8d8d8d']);
      const p = comPenas(projeto(), (t) => { t.rows[contorno].color = '#000000'; t.rows['vegetacao.inner'].color = '#c00000'; });
      expect(cores(daVegetacao(p, desenha))).toEqual(['#000000', '#c00000']);
      const d = desenha(p);
      const fundos = d.fills.filter((f) => f.doPapel);
      expect(fundos.length).toBeGreaterThan(0);
      expect(new Set(fundos.map((f) => f.color))).toEqual(new Set([d.background]));
      expect(d.fills.filter((f) => f.color === '#000000')).toEqual([]);
      const tracejada = daVegetacao(comPenas(projeto(), (t) => { t.rows[contorno].dash = 'dashed'; }), desenha);
      expect(tracejada.length).toBeGreaterThan(daVegetacao(comPenas(projeto()), desenha).length);
    });

    it(`${nome}: sobrescrita da vista (cor, peso, transparência, meio-tom, ocultar)`, () => {
      const p = comPenas(projeto(), (t) => { t.rows[contorno].color = '#000000'; });
      expect(cores(daVegetacao(naVista(p, { color: '#1040c0' }), desenha))).toEqual(['#1040c0']);
      expect(Math.max(...mms(daVegetacao(naVista(p, { projectionWeight: 12 }), desenha)))).toBeGreaterThan(Math.max(...mms(daVegetacao(p, desenha))));
      const meio = daVegetacao(naVista(p, { halftone: true }), desenha);
      expect(cores(meio)).not.toContain('#000000');
      const transparente = naVista(p, { transparency: 0.6 });
      expect(Math.max(...daVegetacao(transparente, desenha).map((s) => s.alpha ?? 1))).toBeLessThan(0.5);
      expect(desenha(transparente).fills.filter((f) => f.doPapel)).toEqual([]);
      expect(desenha(naVista(p, { visible: false })).fills.filter((f) => f.doPapel)).toEqual([]);
    });

    it(`${nome}: em arame só linhas, sem esconder nada; em linha oculta e sombreado, ocultação`, () => {
      const p = projeto([['ipe_amarelo', 0, 0], ['ipe_amarelo', 2, 3]]);
      const comp = (l: readonly StrokeOp[]): number => l.reduce((t, s) => t + s.pts.slice(1).reduce((u, q, i) => u + Math.hypot(q.x - s.pts[i]!.x, q.y - s.pts[i]!.y), 0), 0);
      const arame = naVista(p, {}, { style: 'wireframe' });
      expect(desenha(arame).fills.filter((f) => f.doPapel)).toEqual([]);
      for (const style of ['hiddenLine', 'shaded']) {
        const v = naVista(p, {}, { style });
        expect(desenha(v).fills.filter((f) => f.doPapel).length).toBeGreaterThan(0);
        expect(comp(daVegetacao(v, desenha))).toBeLessThan(comp(daVegetacao(arame, desenha)) - 1);
      }
    });
  }

  it('o fundo da copa é exatamente a cor da tela em uso, no tema claro, no escuro e com meio-tom', () => {
    for (const [theme, dark] of [[LIGHT, false], [DARK, true]] as const) {
      for (const p of [projeto(), naVista(projeto(), { halftone: true })]) {
        const listas = [
          buildPlanDrawListPapel({ project: p, levelId: 'lv_0', resolved: resolveLevel(p, 'lv_0'), below: null, preview: [], snap: null, viewport: { cx: 0, cy: 0, zoom: 100, width: 3000, height: 3000 }, theme, dark, showGrid: false, selection: [], hover: null, modelOnly: true } as unknown as Parameters<typeof buildPlanDrawListPapel>[0]),
          buildSectionDrawList({ project: p, section: computeSection(p, LINHA), viewport: { cx: 10, cy: 4, zoom: 100, width: 3000, height: 3000 }, theme, dark, showGrid: false }),
        ];
        for (const d of listas) {
          expect(d.background).toBe(theme.bg);
          const fundos = d.fills.filter((f) => f.doPapel);
          expect(fundos.length).toBeGreaterThan(0);
          expect(new Set(fundos.map((f) => f.color))).toEqual(new Set([theme.bg]));
        }
      }
    }
  });

  it('a árvore cortada pelo plano não cobre o que está cortado', () => {
    const s = new ProjectStore(projeto([['ipe_amarelo', 0, -0.5]]));
    const typeId = Object.keys(s.project.wallTypes)[0]!;
    s.exec({ type: 'addWall', wall: makeWall({ id: 'w', typeId, levelId: 'lv_0', a: { x: 0.2, y: -3 }, b: { x: 0.2, y: 3 }, height: 6 }) });
    const linha = { a: { x: -10, y: 0 }, b: { x: 10, y: 0 }, depth: 10 };
    const section = computeSection(s.project, linha);
    expect(silhuetasPlantaNoCorte(s.project, section)).toHaveLength(1);
    const d = buildSectionDrawList({ project: s.project, section, viewport: { cx: 10, cy: 4, zoom: 100, width: 3000, height: 3000 }, theme: LIGHT, dark: false, showGrid: false });
    // o contorno da parede cortada continua inteiro: os 6 m de altura nas duas faces
    const verticais = d.strokes.filter((x) => x.color === LIGHT.ink).flatMap((x) => x.pts.map((q, i) => [q, x.pts[(i + 1) % x.pts.length]!] as const));
    expect(verticais.filter(([a, b]) => Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) > 5.9).length).toBeGreaterThanOrEqual(2);
  });
});
