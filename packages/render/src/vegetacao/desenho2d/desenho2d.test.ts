import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { computeSection, plantasDoProjeto } from '@hestia/engine';
import { createEmptyProject, makePlanta, makeWall, ProjectStore } from '@hestia/model';
import { LIGHT, type StrokeOp } from '../../plan/types.ts';
import { vegetacaoOps, vegetacaoSelectionOps } from '../../plan/vegetacao.ts';
import { frenteDaVegetacao } from '../../plan/vegetacaoFrente.ts';
import { planStyleOf } from '../../plan/style.ts';
import { silhuetasPlantaNoCorte } from '../../section/vegetacao.ts';
import { buildSectionDrawList } from '../../section/build.ts';
import { CATALOGO_VEGETACAO } from '../catalogo.ts';
import { gerarMalhaVegetacao, type GeometriaMalhaVegetacao } from '../gerador.ts';
import { direcaoDaVista, temDesenho, vistaDoDesenho } from './dados.ts';
import { cobre, oclusor, recortar } from './recorte.ts';

const PILOTO = ['ipe_amarelo', 'palmeira_imperial', 'araucaria'] as const;

function hashDaMalha(g: GeometriaMalhaVegetacao): string {
  const h = createHash('sha256');
  for (const a of [g.positions, g.normals, g.uvs, g.windWeights, g.indices]) h.update(new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
  h.update(JSON.stringify(g.groups));
  return h.digest('hex').slice(0, 16);
}

/** As malhas do 3D e do render, travadas antes do desenho 2D: o 2D só lê, nada muda nelas. */
const MALHAS: Record<string, string[]> = {
  ipe_amarelo: ['eff654502837d801', 'd7a79b6b8e864ee2', 'f4f6bc1ad66b64a3'],
  palmeira_imperial: ['ab9beb26f512bc91', '54f187d5d3f985e0', '4e3ecb916e29030d'],
  araucaria: ['087d01d175aa9e9b', 'd5d9db08bc6178c4', '4fea0c569c9bc335'],
};

type Planta = [string, number, number, number, number, number?];
function projeto(plantas: Planta[]): ProjectStore {
  const s = new ProjectStore(createEmptyProject('Desenho 2D'));
  plantas.forEach(([especieId, x, y, altura, copa, giro], i) => s.exec({ type: 'addPlanta', planta: makePlanta({ id: `p${i}`, levelId: 'lv_0', especieId, at: { x, y }, altura, copa, giro: giro ?? 0 }) }));
  return s;
}
const emPlanta = (s: ProjectStore, escala = 100) => vegetacaoOps(s.project, 'lv_0', undefined, LIGHT, false, planStyleOf(s.project, 'lv_0', escala).paint.vegetacao, escala);
const comprimento = (l: readonly StrokeOp[]): number => l.reduce((t, s) => t + s.pts.slice(1).reduce((u, q, i) => u + Math.hypot(q.x - s.pts[i]!.x, q.y - s.pts[i]!.y), 0), 0);

describe('desenho 2D tirado do modelo 3D', () => {
  it('as malhas 3D das espécies do piloto continuam idênticas nos três níveis', () => {
    for (const id of PILOTO) {
      const m = gerarMalhaVegetacao({ especieId: id });
      expect([m.lod0, m.lod1, m.lod2].map(hashDaMalha), id).toEqual(MALHAS[id]);
    }
  });

  it('cada vista de todo o catálogo tem altura e copa exatas, e o nível reduzido do piloto é bem mais leve', () => {
    for (const { id } of CATALOGO_VEGETACAO) {
      expect(temDesenho(id)).toBe(true);
      for (const reduzido of [false, true]) {
        const topo = vistaDoDesenho(id, 'topo', reduzido);
        expect(Math.max(...[...topo.l, ...topo.m].flat().map((q) => Math.hypot(q.x, q.y)))).toBeCloseTo(0.5, 9);
        for (let k = 0; k < 4; k++) {
          const v = vistaDoDesenho(id, k, reduzido);
          const pts = [...v.l, ...v.m].flat();
          expect(Math.min(...pts.map((q) => q.x))).toBeCloseTo(-0.5, 9);
          expect(Math.max(...pts.map((q) => q.x))).toBeCloseTo(0.5, 9);
          expect(Math.min(...pts.map((q) => q.y))).toBeCloseTo(0, 9);
          expect(Math.max(...pts.map((q) => q.y))).toBeCloseTo(1, 9);
        }
      }
      const soma = (r: boolean): number => vistaDoDesenho(id, 0, r).l.reduce((s, a) => s + a.length, 0);
      if ((PILOTO as readonly string[]).includes(id)) expect(soma(true), id).toBeLessThan(soma(false) * 0.6);
    }
  });

  it('nenhuma espécie do catálogo cai no símbolo antigo, nem em planta nem no corte', () => {
    expect(CATALOGO_VEGETACAO.filter((e) => !temDesenho(e.id)).map((e) => e.id)).toEqual([]);
    const s = projeto(CATALOGO_VEGETACAO.map((e, i): Planta => [e.id, i * 20, 0, e.alturaPadraoM, e.diametroCopaM]));
    const secao = computeSection(s.project, { a: { x: -20, y: -15 }, b: { x: CATALOGO_VEGETACAO.length * 20, y: -15 }, depth: 40 });
    const silhuetas = silhuetasPlantaNoCorte(s.project, secao);
    expect(silhuetas.length).toBe(CATALOGO_VEGETACAO.length);
    // o símbolo antigo vem em `aneis`; o desenho tirado do modelo vem com a sua cena de ocultação
    expect(silhuetas.filter((v) => v.aneis.length > 0 || !v.cena).map((v) => v.especieId)).toEqual([]);
  });

  it('a direção lateral é a mais próxima do ângulo entre o olhar e o giro', () => {
    expect([0, 0.7, 0.9, Math.PI, -Math.PI / 2].map((a) => direcaoDaVista(a, 0))).toEqual([0, 0, 1, 2, 3]);
    expect(direcaoDaVista(Math.PI / 2, Math.PI / 2)).toBe(0);
  });

  it('o recorte tira só o trecho coberto', () => {
    const q = oclusor([[{ x: 1, y: -1 }, { x: 2, y: -1 }, { x: 2, y: 1 }, { x: 1, y: 1 }]]);
    const partes = recortar([{ x: 0, y: 0 }, { x: 3, y: 0 }], false, [q], (x, y) => cobre(q, x, y));
    expect(partes).toEqual([[{ x: 0, y: 0 }, { x: 1, y: 0 }], [{ x: 2, y: 0 }, { x: 3, y: 0 }]]);
    expect(recortar([{ x: 0, y: 5 }, { x: 3, y: 5 }], false, [q], (x, y) => cobre(q, x, y))).toBeNull();
  });

  it('em planta a árvore mais alta cobre a mais baixa e tem fundo opaco', () => {
    const so = comprimento(emPlanta(projeto([['ipe_amarelo', 0, 0, 6, 6]])).strokes);
    const juntas = emPlanta(projeto([['ipe_amarelo', 0, 0, 6, 6], ['ipe_amarelo', 2, 0, 10, 6]]));
    const alta = comprimento(emPlanta(projeto([['ipe_amarelo', 2, 0, 10, 6]])).strokes);
    expect(comprimento(juntas.strokes)).toBeLessThan(so + alta - 3);
    expect(juntas.fills.every((f) => f.alpha === 1)).toBe(true);
  });

  it('a parede fica na frente da planta, e a planta de fora não entra nos ambientes', () => {
    const s = projeto([['ipe_amarelo', 0, 0, 8, 6]]);
    const typeId = Object.keys(s.project.wallTypes)[0]!;
    s.exec({ type: 'addWall', wall: makeWall({ id: 'w', typeId, levelId: 'lv_0', a: { x: 1, y: -5 }, b: { x: 1, y: 5 }, height: 3 }) });
    const q = plantasDoProjeto(s.project, 'lv_0')[0]!;
    const frente = frenteDaVegetacao(s.project, 'lv_0')(q.at);
    const paint = planStyleOf(s.project, 'lv_0', 100).paint.vegetacao;
    const ops = vegetacaoOps(s.project, 'lv_0', undefined, LIGHT, false, paint, 100, () => frente);
    for (const st of ops.strokes) for (let i = 1; i < st.pts.length; i++) {
      const x = (st.pts[i]!.x + st.pts[i - 1]!.x) / 2;
      const y = (st.pts[i]!.y + st.pts[i - 1]!.y) / 2;
      expect(frente.some((o) => cobre(o, x, y))).toBe(false);
    }
  });

  it('no corte a árvore da frente cobre a de trás e a construção atrás dela; a construção da frente cobre a árvore', () => {
    const s = projeto([['ipe_amarelo', 5, 3, 8, 6], ['ipe_amarelo', 7, 9, 8, 6]]);
    const typeId = Object.keys(s.project.wallTypes)[0]!;
    s.exec({ type: 'addWall', wall: makeWall({ id: 'atras', typeId, levelId: 'lv_0', a: { x: 0, y: 14 }, b: { x: 12, y: 14 }, height: 6 }) });
    const linha = { a: { x: 0, y: 0 }, b: { x: 12, y: 0 }, depth: 30 };
    const section = computeSection(s.project, linha);
    const desenho = (p: typeof s.project, hidden?: ReadonlySet<string>) => buildSectionDrawList({ project: p, section: computeSection(p, linha), viewport: { cx: 6, cy: 4, zoom: 60, width: 900, height: 700 }, theme: LIGHT, dark: false, showGrid: false, ...(hidden ? { hidden } : {}) });
    const [tras, frente] = silhuetasPlantaNoCorte(s.project, section);
    expect(tras!.depth).toBeGreaterThan(frente!.depth);
    const soTras = silhuetasPlantaNoCorte(s.project, section, new Set(['p0']))[0]!;
    const total = (t: { tracos: { x: number; y: number }[][] }): number => t.tracos.reduce((n, l) => n + l.slice(1).reduce((u, q, i) => u + Math.hypot(q.x - l[i]!.x, q.y - l[i]!.y), 0), 0);
    expect(total(tras!)).toBeLessThan(total(soTras) - 3);
    // Parede atrás: o contorno dela é interrompido onde as copas passam na frente.
    const paredes = (d: ReturnType<typeof desenho>) => d.strokes.filter((x) => !x.dash && x.color !== '#8d8d8d');
    expect(comprimento(paredes(desenho(s.project)))).toBeLessThan(comprimento(paredes(desenho(s.project, new Set(['p0', 'p1'])))) - 3);
    // Parede na frente: a árvore perde os traços atrás dela.
    s.exec({ type: 'addWall', wall: makeWall({ id: 'frente', typeId, levelId: 'lv_0', a: { x: 0, y: 1 }, b: { x: 12, y: 1 }, height: 6 }) });
    const depois = computeSection(s.project, linha);
    const predios = depois.beyond.filter((b) => b.depth < 2).flatMap((b) => b.polygons.map((poly) => ({ depth: b.depth, oclusor: oclusor(poly) })));
    expect(predios.length).toBeGreaterThan(0);
    expect(total(silhuetasPlantaNoCorte(s.project, depois, undefined, { predios }).find((v) => v.id === 'p0')!)).toBeLessThan(total(frente!) - 3);
  });

  it('a 1:200 usa o nível reduzido, e editar uma planta não refaz o desenho das outras', () => {
    const s = projeto([['ipe_amarelo', 0, 0, 8, 6], ['araucaria', 40, 0, 14, 10], ['palmeira_imperial', 80, 0, 12, 5]]);
    const cheio = emPlanta(s);
    const pontos = (o: typeof cheio): number => o.strokes.reduce((n, x) => n + x.pts.length, 0);
    expect(pontos(emPlanta(s, 200))).toBeLessThan(pontos(cheio) * 0.6);
    const antes = emPlanta(s);
    s.exec({ type: 'transform', ids: ['p2'], transform: { kind: 'translate', d: { x: 3, y: 0 } } });
    const depois = emPlanta(s);
    const iguais = depois.strokes.filter((x) => antes.strokes.includes(x)).length;
    expect(iguais).toBeGreaterThan(depois.strokes.length * 0.4);
    expect(vegetacaoSelectionOps(s.project, 'lv_0', ['p0'], null, LIGHT)).toHaveLength(1);
  });
});
