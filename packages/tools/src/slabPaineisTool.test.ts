import { describe, expect, it } from 'vitest';
import { boxOf, multiArea } from '@hestia/geom';
import {
  ProjectStore,
  createEmptyProject,
  estatisticasPaineisLaje,
  isSlab,
  makeBeam,
  makeLevel,
  zerarEstatisticasPaineisLaje,
  type Beam,
  type Slab,
} from '@hestia/model';
import { PerimeterTool } from './perimeterTool.ts';
import { addSegs, newDraft, type NewSeg } from './perimeterSession.ts';
import { makeEnv, P, tool } from './testEnv.ts';
import type { PointerInfo } from './types.ts';

const reto = (id: string, ax: number, ay: number, bx: number, by: number, levelId = 'lv_0', extra: Partial<Beam> = {}): Omit<Beam, 'order'> =>
  makeBeam({ id, typeId: 'bt_conc_20x50', levelId, a: { x: ax, y: ay }, b: { x: bx, y: by }, ...extra });

const rectSegs = (x0: number, y0: number, x1: number, y1: number): NewSeg[] => [
  { a: { x: x0, y: y0 }, b: { x: x1, y: y0 } },
  { a: { x: x1, y: y0 }, b: { x: x1, y: y1 } },
  { a: { x: x1, y: y1 }, b: { x: x0, y: y1 } },
  { a: { x: x0, y: y1 }, b: { x: x0, y: y0 } },
];

const noPlano = (x: number, y: number, z = 0): PointerInfo => ({ raw: { x, y }, shift: false, ctrl: false, alt: false, ray3d: { origem: [x, y, z + 12], direcao: [0, 0, -1] } });

const slabs = (s: ProjectStore): Slab[] => Object.values(s.project.elements).filter(isSlab);

function storeComVigas(vigas: Array<Omit<Beam, 'order'>>): ProjectStore {
  const store = new ProjectStore(createEmptyProject());
  store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pavimento 1', elevation: 3 }) });
  for (const v of vigas) store.exec({ type: 'addBeam', beam: v });
  return store;
}

const planTool = (store: ProjectStore, opts: Record<string, unknown> = {}) => {
  const ctx = makeEnv(store);
  Object.assign(ctx.options, opts);
  return { ctx, t: new PerimeterTool(ctx.env, 'slab') };
};

const draft = (t: PerimeterTool, segs: NewSeg[]): void => {
  t.loadDraft(addSegs(newDraft('slab'), segs));
};

describe('ferramenta Laje: dividir pelas vigas', () => {
  it('1 e 2: prévia dos painéis com nomes, balanço destacado e avisos claros; padrão ligado quando há vigas', () => {
    const s = storeComVigas([
      reto('v_meio', 3, 0, 3, 4),
      reto('v_solta', 1, 1, 1, 2),
      reto('v_outro', 2, 0, 2, 4, 'lv_1'),
      reto('borda', 5, 0, 5, 4),
    ]);
    const { ctx, t } = planTool(s);
    draft(t, rectSegs(0, 0, 6, 4));
    const items = t.preview();
    const polys = items.filter((i) => i.kind === 'polygon');
    const labels = items.filter((i) => i.kind === 'label').map((i) => (i.kind === 'label' ? i.text : ''));
    expect(polys.filter((i) => i.kind === 'polygon').length).toBeGreaterThanOrEqual(3);
    expect(new Set(labels).size).toBe(labels.length);
    expect(labels.every((l) => /^L\d+$/.test(l))).toBe(true);
    expect(polys.some((i) => i.kind === 'polygon' && i.tone === 'balanco')).toBe(true);
    const info = t.informacoesPaineis();
    expect(info.paineis.length).toBe(labels.length);
    expect(info.avisos.length).toBe(2);
    expect(info.avisos.join(' ')).toContain('v_solta');
    expect(info.avisos.join(' ')).toContain('v_outro');
    expect(info.avisos.some((a) => a.includes('não fecha o vão'))).toBe(true);
    expect(info.avisos.some((a) => a.includes('outro nível'))).toBe(true);
    // Sem vigas no nível: nada de prévia de painéis e o desenho continua uma laje única.
    const vazio = storeComVigas([]);
    const p2 = planTool(vazio);
    draft(p2.t, rectSegs(0, 0, 6, 4));
    expect(p2.t.preview().filter((i) => i.kind === 'polygon')).toHaveLength(0);
    expect(p2.t.informacoesPaineis().paineis).toHaveLength(0);
    // Desligar explicitamente também não divide.
    const off = planTool(s, { slabSplitByBeams: false });
    draft(off.t, rectSegs(0, 0, 6, 4));
    expect(off.t.preview().filter((i) => i.kind === 'polygon')).toHaveLength(0);
    expect(ctx.env.options().slabSplitByBeams).toBeUndefined();
  });

  it('2: recalcula a prévia só quando o contorno muda, não a cada movimento do cursor', () => {
    const s = storeComVigas([reto('v1', 2, 0, 2, 4), reto('v2', 4, 0, 4, 4)]);
    const { ctx, t } = planTool(s);
    draft(t, rectSegs(0, 0, 6, 4));
    zerarEstatisticasPaineisLaje();
    const a = t.preview();
    expect(estatisticasPaineisLaje().calculos).toBe(1);
    const antes = estatisticasPaineisLaje().calculos;
    for (let i = 0; i < 30; i++) {
      t.move(P(1 + (i % 5) * 0.2, 1 + (i % 3) * 0.2));
      expect(t.preview().filter((x) => x.kind === 'polygon')).toHaveLength(a.filter((x) => x.kind === 'polygon').length);
    }
    expect(estatisticasPaineisLaje().calculos).toBe(antes);
    draft(t, rectSegs(0, 0, 7, 4));
    t.preview();
    expect(estatisticasPaineisLaje().calculos).toBe(antes + 1);
    expect(ctx.env.options().slabClickSpan).toBeUndefined();
  });

  it('3: modo "Clicar no vão" realça o vão sob o cursor e cria só aquele painel', () => {
    const s = storeComVigas([
      reto('b0', 0, 0, 4, 0), reto('b1', 4, 0, 4, 4), reto('b2', 4, 4, 0, 4), reto('b3', 0, 4, 0, 0),
      reto('meio', 2, 0, 2, 4),
    ]);
    const { t } = planTool(s, { slabClickSpan: true });
    zerarEstatisticasPaineisLaje();
    t.move(P(1, 2));
    const hover = t.preview().filter((i) => i.kind === 'polygon');
    expect(hover).toHaveLength(1);
    expect(estatisticasPaineisLaje().calculos).toBe(1);
    // Mover o cursor dentro do mesmo vão não recalcula a divisão.
    for (let i = 0; i < 10; i++) t.move(P(1 + i * 0.05, 2));
    expect(estatisticasPaineisLaje().calculos).toBe(1);
    // Realce do vão esquerdo: caixa dentro de 0..2 x 0..4 (ou face/eixo conforme a conta).
    const b = boxOf((hover[0] as { ring: { x: number; y: number }[] }).ring);
    expect(b.minX).toBeGreaterThanOrEqual(-0.001);
    expect(b.maxX).toBeLessThanOrEqual(2.001);
    t.click(P(1, 2));
    const criadas = slabs(s);
    expect(criadas).toHaveLength(1);
    expect(criadas[0]!.grupoLancamento).toBe(`gl_${criadas[0]!.id}`);
    expect(criadas[0]!.apoiosBorda?.length).toBe(criadas[0]!.boundary.length);
    // Clicar fora de vão fechado não cria nada.
    t.click(P(10, 10));
    expect(slabs(s)).toHaveLength(1);
    t.click(P(3, 2));
    expect(slabs(s)).toHaveLength(2);
    expect(new Set(slabs(s).map((x) => x.id)).size).toBe(2);
  });

  it('6: no 3D a prévia mostra os painéis antes de fechar e o clique grava os painéis (um único desfazer)', () => {
    const s = storeComVigas([reto('v_meio', 3, 0, 3, 4)]);
    const ctx = makeEnv(s);
    const t = tool('slab', ctx.env);
    for (const [x, y] of [[0, 0], [6, 0], [6, 4], [0, 4]] as const) {
      t.move(noPlano(x, y));
      t.click(noPlano(x, y));
    }
    t.move(noPlano(0, 0));
    const segs = t.preview3d?.() ?? [];
    const nomes = segs.map((x) => x.label).filter((x): x is string => typeof x === 'string' && /^L\d+$/.test(x));
    expect(nomes.length).toBeGreaterThanOrEqual(2);
    t.click(noPlano(0, 0));
    const criadas = slabs(s);
    expect(criadas).toHaveLength(2);
    expect(new Set(criadas.map((x) => x.grupoLancamento)).size).toBe(1);
    expect(criadas.every((x) => (x.apoiosBorda?.length ?? 0) === x.boundary.length)).toBe(true);
    s.undo();
    expect(slabs(s)).toHaveLength(0);
  });

  it('6 e 7: no 3D sem vigas o desenho continua uma laje única, sem campos novos', () => {
    const s = storeComVigas([]);
    const ctx = makeEnv(s);
    const t = tool('slab', ctx.env);
    for (const [x, y] of [[0, 0], [6, 0], [6, 4], [0, 4], [0, 0]] as const) {
      t.move(noPlano(x, y));
      t.click(noPlano(x, y));
    }
    const criadas = slabs(s);
    expect(criadas).toHaveLength(1);
    const l = criadas[0]!;
    expect(l.apoiosBorda).toBeUndefined();
    expect(l.grupoLancamento).toBeUndefined();
    expect(l.balanco).toBeUndefined();
    expect(multiArea([[l.boundary]])).toBeCloseTo(24, 6);
    // Com vigas e a opção desligada, também não divide.
    const s2 = storeComVigas([reto('v', 3, 0, 3, 4)]);
    const ctx2 = makeEnv(s2);
    ctx2.options.slabSplitByBeams = false;
    const t2 = tool('slab', ctx2.env);
    for (const [x, y] of [[0, 0], [6, 0], [6, 4], [0, 4], [0, 0]] as const) {
      t2.move(noPlano(x, y));
      t2.click(noPlano(x, y));
    }
    expect(slabs(s2)).toHaveLength(1);
    expect(slabs(s2)[0]!.grupoLancamento).toBeUndefined();
  });

  it('3 no 3D: modo "Clicar no vão" cria só o painel do vão sob o cursor', () => {
    const s = storeComVigas([
      reto('b0', 0, 0, 4, 0), reto('b1', 4, 0, 4, 4), reto('b2', 4, 4, 0, 4), reto('b3', 0, 4, 0, 0),
    ]);
    const ctx = makeEnv(s);
    ctx.options.slabClickSpan = true;
    const t = tool('slab', ctx.env);
    t.move(noPlano(2, 2));
    expect((t.preview3d?.() ?? []).length).toBeGreaterThan(0);
    t.click(noPlano(2, 2));
    expect(slabs(s)).toHaveLength(1);
    expect(multiArea([[slabs(s)[0]!.boundary]])).toBeCloseTo(16, 4);
  });

  it('fluidez: 200 vigas não recalculam a divisão a cada movimento do cursor (prévia e clicar no vão)', () => {
    const vigas: Array<Omit<Beam, 'order'>> = [];
    for (let i = 0; i < 198; i++) vigas.push(reto(`v${i}`, i + 1.5, 0, i + 1.5, 4));
    vigas.push(reto('h0', 1.5, 0, 198.5, 0), reto('h1', 1.5, 4, 198.5, 4));
    expect(vigas).toHaveLength(200);
    const s = storeComVigas(vigas);
    // Prévia da divisão de um contorno 200 m x 4 m: 1 cálculo, depois só cache enquanto o cursor se move.
    const p = planTool(s);
    draft(p.t, rectSegs(0, 0, 202, 4));
    zerarEstatisticasPaineisLaje();
    const t0 = performance.now();
    const prev = p.t.preview();
    const primeiro = estatisticasPaineisLaje().calculos;
    expect(primeiro).toBe(1);
    expect(prev.filter((x) => x.kind === 'polygon').length).toBeGreaterThanOrEqual(199);
    for (let i = 0; i < 60; i++) {
      p.t.move(P(10 + (i % 20) * 5, 1 + (i % 3) * 0.5));
      p.t.preview();
    }
    const ms = performance.now() - t0;
    expect(estatisticasPaineisLaje().calculos).toBe(1);
    expect(ms).toBeLessThan(1500);
    // Clicar no vão: um cálculo dos vãos; mover o cursor por vários vãos não recalcula.
    const c = planTool(s, { slabClickSpan: true });
    zerarEstatisticasPaineisLaje();
    const t1 = performance.now();
    for (let i = 0; i < 40; i++) {
      c.t.move(P(2 + (i % 30) * 3, 2));
      const cnt = c.t.preview().filter((x) => x.kind === 'polygon').length;
      expect(cnt).toBeGreaterThanOrEqual(1);
    }
    const msClick = performance.now() - t1;
    expect(estatisticasPaineisLaje().calculos).toBe(1);
    expect(msClick).toBeLessThan(1500);
    console.log(`[fluidez] ferramenta Laje 200 vigas: prévia/cursor ${ms.toFixed(1)} ms (1 divisão), clicar no vão 40 movimentos ${msClick.toFixed(1)} ms (1 conta)`);
  }, 60_000);
});
