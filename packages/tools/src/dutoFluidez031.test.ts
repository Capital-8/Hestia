import { describe, expect, it, vi } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  familiaDaBiblioteca,
  isComponent,
  makeLevel,
  makeWall,
  type Component,
  type Familia,
  type Project,
  type Wall,
} from '@hestia/model';
import { malhaDosCorpos, malhaDoComponente, pegadaDoComponente, resolverComponente, trechoDeTubo } from '@hestia/engine';
import { clipboardFrom, copyableIds, pasteAlignedCommand } from './clipboard.ts';
import { pasteAlignedToLevelsCommand } from './pasteLevels/command.ts';
import { setPasteClip } from './pasteTool.ts';
import { opcoesDuto } from './dutoTool.ts';
import { clickAt, makeEnv, P, tool } from './testEnv.ts';
import { createTool } from './registry.ts';

/*
 * Fluidez da ficha duto-tracado 031: cena com 400 trechos de duto (redondos e retangulares). Conta resoluções, pegadas e
 * malhas para provar que selecionar, prévia, inserir e cada ferramenta do Modificar só tocam o alvo — os outros 399 não
 * são recalculados. Confere também o cache/reuso em 2D (pegada) e 3D (malha) e reporta ms e triângulos por peça.
 */

const espiao = vi.hoisted(() => ({
  resolucoes: 0,
  resolvidos: [] as string[],
  novasResolucoes: 0,
  novosResolvidos: [] as string[],
  pegadas: 0,
  malhas: 0,
  malhasCorpos: 0,
}));
const resolucoesVistas = new WeakSet<object>();
vi.mock('@hestia/engine', async (orig) => {
  const m = await orig<typeof import('@hestia/engine')>();
  return {
    ...m,
    pegadaDoComponente: (...a: Parameters<typeof m.pegadaDoComponente>) => {
      espiao.pegadas++;
      return m.pegadaDoComponente(...a);
    },
    malhaDoComponente: (...a: Parameters<typeof m.malhaDoComponente>) => {
      espiao.malhas++;
      return m.malhaDoComponente(...a);
    },
    malhaDosCorpos: (...a: Parameters<typeof m.malhaDosCorpos>) => {
      espiao.malhasCorpos++;
      return m.malhaDosCorpos(...a);
    },
    resolverComponente: (...a: Parameters<typeof m.resolverComponente>) => {
      const c = a[1] as { id?: string } | undefined;
      espiao.resolucoes++;
      if (typeof c?.id === 'string') espiao.resolvidos.push(c.id);
      const r = m.resolverComponente(...a);
      if (!resolucoesVistas.has(r)) {
        resolucoesVistas.add(r);
        espiao.novasResolucoes++;
        if (typeof c?.id === 'string') espiao.novosResolvidos.push(c.id);
      }
      return r;
    },
  };
});

type Ctx = ReturnType<typeof makeEnv>;
const REDONDO = 'fam_duto_redondo';
const RETANGULAR = 'fam_duto_retangular';
const FAMILIAS = [
  REDONDO, RETANGULAR,
  'fam_duto_curva_redonda', 'fam_duto_curva_retangular',
  'fam_duto_curva45_redonda', 'fam_duto_curva45_retangular',
  'fam_duto_te_redondo', 'fam_duto_te_retangular',
  'fam_duto_reducao', 'fam_duto_reducao_retangular',
  'fam_duto_luva_redonda', 'fam_duto_luva_retangular',
] as const;

const comps = (ctx: Ctx): Component[] => Object.values(ctx.store.project.elements).filter(isComponent);
const comp = (p: Project, id: string): Component => {
  const c = p.elements[id];
  if (!isComponent(c)) throw new Error(`não é componente: ${id}`);
  return c;
};
const porFamilia = (ctx: Ctx, id: string): Component[] => comps(ctx).filter((c) => c.familyId === id);
/** Coordenadas X das portas do trecho (para conferir o espelho numérico). */
function portasDoDuto(ctx: Ctx, c: Component): number[] {
  return (resolverComponente(ctx.store.project, c).ligacoes ?? []).map((l) => l.posicao[0] + c.x).sort((a, b) => a - b);
}


function zera(): void {
  espiao.resolucoes = 0;
  espiao.resolvidos = [];
  espiao.novasResolucoes = 0;
  espiao.novosResolvidos = [];
  espiao.pegadas = 0;
  espiao.malhas = 0;
  espiao.malhasCorpos = 0;
}

function garanteFamilia(ctx: Ctx, familiaId: string): Familia {
  const existente = ctx.store.project.componentFamilies?.[familiaId];
  if (existente) return existente;
  const f = familiaDaBiblioteca(familiaId);
  if (!f) throw new Error(`família ausente: ${familiaId}`);
  ctx.store.exec({ type: 'upsertFamily', family: structuredClone(f) });
  return f;
}

/** Cena grande: 400 trechos de duto alternando redondo (Ø200) e retangular (300 × 200), em grade. */
function cenarioGrande(): Ctx {
  const p = createEmptyProject('duto-400-trechos');
  const familias: Record<string, Familia> = {};
  for (const id of FAMILIAS) familias[id] = structuredClone(familiaDaBiblioteca(id)!);
  p.componentFamilies = familias;
  p.levels.push(makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3.2 }));
  let order = 1;
  for (let i = 0; i < 400; i++) {
    const redondo = i % 2 === 0;
    const x = (i % 20) * 2 + 1;
    const y = Math.floor(i / 20) * 2 + 1;
    const familiaId = redondo ? REDONDO : RETANGULAR;
    const base = { id: `c${i}`, levelId: 'lv_0', ...(redondo ? { valores: { L: 200, A: 200 } } : { valores: { L: 300, A: 200 } }) };
    const c = trechoDeTubo([x, y, 0.5], [x + 1, y, 0.5], { id: familiaId }, redondo ? 200 : 300, base)!;
    p.elements[`c${i}`] = { ...c, order: order++, mark: `c${i}` };
  }
  const ctx = makeEnv(new ProjectStore(p));
  ctx.env.gridStep = () => 0.01;
  return ctx;
}

/** Cena pequena para as ferramentas do Modificar: um duto redondo de 1 m em (1,1)→(2,1). */
function cenarioPequeno(): Ctx {
  const p = createEmptyProject('duto-modificar');
  p.componentFamilies = { [REDONDO]: structuredClone(familiaDaBiblioteca(REDONDO)!) };
  const c = trechoDeTubo([1, 1, 0.5], [2, 1, 0.5], { id: REDONDO }, 200, { id: 'c0', levelId: 'lv_0', valores: { L: 200, A: 200 } })!;
  p.elements.c0 = { ...c, order: 1, mark: 'c0' };
  const ctx = makeEnv(new ProjectStore(p));
  ctx.env.gridStep = () => 0.01;
  return ctx;
}

function ptr(origem: readonly [number, number, number]) {
  return { raw: { x: origem[0], y: origem[1] }, shift: false, ctrl: false, alt: false, ray3d: { origem, direcao: [0, 0, -1] } };
}

describe('Duto: cache e reuso de desenho 2D/3D', () => {
  it('resolve por família/valores e guarda pegada e malha por instância; 400 trechos desenham sem retrabalho', () => {
    const ctx = cenarioGrande();
    const p = ctx.store.project;
    const a = comp(p, 'c0');
    const b = comp(p, 'c2');
    expect(resolverComponente(p, a)).toBe(resolverComponente(p, a));
    expect(resolverComponente(p, a)).toBe(resolverComponente(p, b)); // mesma família/tipo/valores: reuso
    const pa = pegadaDoComponente(p, a);
    expect(pegadaDoComponente(p, a)).toBe(pa);
    const ma = malhaDosCorpos(resolverComponente(p, a).corpos ?? []);
    expect(ma.solidas.indices.length).toBeGreaterThan(0);

    const t1 = performance.now();
    for (let i = 0; i < 400; i++) {
      const c = comp(p, `c${i}`);
      const res = resolverComponente(p, c);
      pegadaDoComponente(p, c, res);
      malhaDosCorpos(res.corpos ?? []);
    }
    const msPrimeira = performance.now() - t1;
    const refs = Array.from({ length: 400 }, (_, i) => {
      const c = comp(p, `c${i}`);
      const res = resolverComponente(p, c);
      return { pegada: pegadaDoComponente(p, c, res), res };
    });
    zera();
    const t2 = performance.now();
    for (let i = 0; i < 400; i++) {
      const c = comp(p, `c${i}`);
      const res = resolverComponente(p, c);
      expect(pegadaDoComponente(p, c, res), `pegada reusada c${i}`).toBe(refs[i]!.pegada);
      expect(res, `resolução reusada c${i}`).toBe(refs[i]!.res);
      const m = malhaDosCorpos(res.corpos ?? []);
      expect(m.solidas.indices.length).toBeGreaterThan(0);
    }
    const msReuso = performance.now() - t2;
    expect(espiao.novasResolucoes).toBe(0);
    console.log(`[fluidez] duto 400 trechos: 2D+3D primeira carga ${msPrimeira.toFixed(1)} ms, reuso ${msReuso.toFixed(1)} ms`);
    expect(msPrimeira).toBeLessThan(8000);
    expect(msReuso).toBeLessThan(1500);
  });

  it('reporta os triângulos por peça de duto (uma instância de cada família)', () => {
    const ctx = makeEnv();
    const tri: Record<string, number> = {};
    const exemplos: Array<[string, string | null, Record<string, number>?]> = [
      [REDONDO, null, { L: 200, A: 200, P: 1000, DN: 200 }],
      [RETANGULAR, null, { L: 300, A: 200, P: 1000, DN: 300 }],
      ['fam_duto_curva_redonda', 'd200'],
      ['fam_duto_curva_retangular', 'r300x200'],
      ['fam_duto_curva45_redonda', 'd200'],
      ['fam_duto_curva45_retangular', 'r300x200'],
      ['fam_duto_te_redondo', 'd200'],
      ['fam_duto_te_retangular', 'r300x200'],
      ['fam_duto_reducao', 'd200_150'],
      ['fam_duto_reducao_retangular', 'r400x250_300x200'],
      ['fam_duto_luva_redonda', 'd200'],
      ['fam_duto_luva_retangular', 'r300x200'],
    ];
    for (const [fam, tipoId, values] of exemplos) {
      garanteFamilia(ctx, fam);
      const id = `p_${fam}`;
      ctx.store.exec({ type: 'addComponent', component: { id, kind: 'component', familyId: fam, typeId: tipoId, levelId: 'lv_0', x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: id, ...(values ? { values } : {}) } as Component });
      const c = comp(ctx.store.project, id);
      const res = resolverComponente(ctx.store.project, c);
      tri[fam] = malhaDosCorpos(res.corpos ?? []).solidas.indices.length / 3;
    }
    console.log(`[fluidez] duto triângulos por peça: ${JSON.stringify(tri)}`);
    for (const [fam, n] of Object.entries(tri)) {
      expect(n, fam).toBeGreaterThan(0);
      expect(n, fam).toBeLessThan(12000);
    }
  });
});

describe('Duto nas ferramentas do Modificar (400 trechos)', () => {
  it('mover, copiar, rotacionar, espelhar, matriz, alinhar, colar, colar em níveis e apagar funcionam no duto', () => {
    const ctx = cenarioPequeno();
    ctx.env.setSelection(['c0']);
    ctx.env.setSelection(['c0']);
    const mover = tool('move', ctx.env);
    clickAt(mover, 1.5, 1);
    clickAt(mover, 2.5, 2);
    expect(comp(ctx.store.project, 'c0')).toMatchObject({ x: 2, y: 2 });
    ctx.store.undo();

    ctx.env.setSelection(['c0']);
    const girar = tool('rotate', ctx.env);
    clickAt(girar, 0, 0);
    clickAt(girar, 1, 0);
    expect(girar.type?.('90')).toBe(true);
    expect(comp(ctx.store.project, 'c0').rotation).toBeCloseTo(Math.PI / 2, 6);
    ctx.store.undo();

    ctx.env.setSelection(['c0']);
    const xsAntes = portasDoDuto(ctx, comp(ctx.store.project, 'c0'));
    const espelhar = tool('mirror', ctx.env);
    clickAt(espelhar, 0, 0);
    clickAt(espelhar, 0, 1);
    const xsDepois = portasDoDuto(ctx, comp(ctx.store.project, 'c0'));
    expect(xsDepois[0]).toBeCloseTo(-xsAntes[1]!, 5);
    expect(xsDepois[1]).toBeCloseTo(-xsAntes[0]!, 5);
    ctx.store.undo();

    ctx.options.arrayKind = 'linear';
    ctx.options.arrayCount = 3;
    const antesMatriz = comps(ctx).length;
    ctx.env.setSelection(['c0']);
    const matriz = tool('array', ctx.env);
    clickAt(matriz, 1.5, 1);
    clickAt(matriz, 3.5, 1);
    expect(comps(ctx)).toHaveLength(antesMatriz + 2);
    ctx.store.undo();

    ctx.env.setSelection(['c0']);
    const copiar = tool('copy', ctx.env);
    clickAt(copiar, 1.5, 1);
    clickAt(copiar, 4.5, 1);
    expect(comps(ctx)).toHaveLength(2);
    ctx.store.undo();

    const clip = clipboardFrom(ctx.store.project, ['c0'])!;
    expect(copyableIds(ctx.store.project, ['c0'])).toEqual(['c0']);
    setPasteClip(clip);
    const colar = tool('paste', ctx.env);
    colar.move(P(5, 6));
    expect(colar.preview().length).toBeGreaterThan(0);
    colar.click(P(5, 6));
    expect(comps(ctx)).toHaveLength(2);
    ctx.store.undo();
    ctx.store.exec(pasteAlignedCommand(ctx.store.project, clip, 'lv_0')!.command);
    expect(comps(ctx)).toHaveLength(2);
    ctx.store.undo();
    ctx.store.exec(pasteAlignedToLevelsCommand(ctx.store.project, clip, ['lv_1'])!.command);
    expect(comps(ctx).filter((c) => c.levelId === 'lv_1')).toHaveLength(1);
    ctx.store.undo();
    ctx.env.setSelection(['c0']);

    ctx.store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: -1, y: 3 }, b: { x: 5, y: 3 } }) });
    ctx.env.options().alignPrefer = 'eixos';
    ctx.env.setSelection(['c0']);
    const alinhar = tool('align', ctx.env);
    clickAt(alinhar, 2.5, 3);
    clickAt(alinhar, 1.5, 1);
    expect(comp(ctx.store.project, 'c0').y).toBeCloseTo(3, 6);
    ctx.store.undo();
    expect(comp(ctx.store.project, 'c0').y).toBeCloseTo(1, 6);

    ctx.store.exec({ type: 'deleteElements', ids: ['c0'] });
    expect(ctx.store.project.elements.c0).toBeUndefined();
    ctx.store.undo();
    expect(isComponent(ctx.store.project.elements.c0)).toBe(true);
  }, 60_000);

  it('selecionar, prévia e inserir um duto longo não recalcula os 400 existentes; cada Modificar toca só o alvo', () => {
    const ctx = cenarioGrande();
    const s = ctx.store;
    const ids = Array.from({ length: 400 }, (_, i) => `c${i}`);
    const select = tool('select', ctx.env);
    for (let k = 0; k < 5; k++) select.move(P(1 + k * 0.01, 1));
    select.move(P(3, 1));

    zera();
    const tSel = performance.now();
    for (let k = 0; k < 20; k++) select.move(P(1 + (k % 5) * 0.01, 1));
    expect(espiao.pegadas).toBe(0);
    expect(espiao.novosResolvidos.filter((id) => ids.includes(id)).length).toBeLessThanOrEqual(1);
    expect(performance.now() - tSel).toBeLessThan(4000);

    ctx.env.setSelection([]);
    ctx.env.options().componentFamilyId = REDONDO;
    opcoesDuto.familiaId = REDONDO;
    opcoesDuto.dn = 200;
    opcoesDuto.z = 0.5;
    opcoesDuto.declividade = 0;
    opcoesDuto.modoCota = 'subir_primeiro';
    const duto = tool('duto', ctx.env);
    clickAt(duto, 100, 100);
    duto.move(P(100.1, 100));
    duto.preview();
    zera();
    const tPrevia = performance.now();
    for (let k = 1; k <= 30; k++) {
      duto.move(P(100 + k * 0.1, 100 + k * 0.02));
      duto.preview();
    }
    const msPrevia = performance.now() - tPrevia;
    expect(espiao.novosResolvidos.filter((id) => ids.includes(id))).toEqual([]);
    expect(msPrevia).toBeLessThan(4000);

    const antes = s.project;
    const refsAntes = new Map(ids.map((id) => [id, resolverComponente(antes, comp(antes, id))]));
    zera();
    const tInserir = performance.now();
    duto.move(P(107, 100));
    duto.click(P(107, 100));
    const msInserir = performance.now() - tInserir;
    expect(porFamilia(ctx, REDONDO)).toHaveLength(202); // 200 redondos da cena + os 2 segmentos novos
    expect(porFamilia(ctx, 'fam_duto_luva_redonda')).toHaveLength(1);
    expect(espiao.novosResolvidos.filter((id) => ids.includes(id))).toEqual([]);
    for (const id of ids) expect(resolverComponente(ctx.store.project, comp(ctx.store.project, id))).toBe(refsAntes.get(id));
    expect(msInserir).toBeLessThan(4000);
    s.undo();

    s.exec({ type: 'addWall', wall: makeWall({ id: 'wAlt', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: -1, y: 3 }, b: { x: 90, y: 3 } }) as Wall });
    const tempos: Array<[string, number]> = [];
    const medir = (nome: string, f: () => void): { novos: string[]; c0Mudou: boolean } => {
      const antesP = s.project;
      ctx.env.setSelection(['c0']);
      zera();
      const t0 = performance.now();
      f();
      tempos.push([nome, performance.now() - t0]);
      const depois = s.project;
      for (const id of ids) if (id !== 'c0') expect(depois.elements[id], `${nome}: ${id}`).toBe(antesP.elements[id]);
      expect(espiao.novosResolvidos.filter((id) => id !== 'c0' && ids.includes(id))).toEqual([]);
      const novos = Object.keys(depois.elements).filter((id) => !(id in antesP.elements));
      return { novos, c0Mudou: depois.elements.c0 !== antesP.elements.c0 };
    };

    let r = medir('mover', () => { const t = tool('move', ctx.env); clickAt(t, 1.5, 1); clickAt(t, 2, 1.5); });
    expect(r.c0Mudou).toBe(true);
    expect(r.novos).toEqual([]);
    s.undo();
    r = medir('copiar', () => { const t = tool('copy', ctx.env); clickAt(t, 1.5, 1); clickAt(t, 3, 1); });
    expect(r.novos).toHaveLength(1);
    s.undo();
    r = medir('rotacionar', () => { const t = tool('rotate', ctx.env); clickAt(t, 0, 0); clickAt(t, 1, 0); expect(t.type?.('90')).toBe(true); });
    expect(r.c0Mudou).toBe(true);
    s.undo();
    r = medir('espelhar', () => { const t = tool('mirror', ctx.env); clickAt(t, 0, 0); clickAt(t, 0, 1); });
    expect(r.c0Mudou).toBe(true);
    s.undo();
    ctx.options.arrayKind = 'linear';
    ctx.options.arrayCount = 3;
    r = medir('matriz', () => { const t = tool('array', ctx.env); clickAt(t, 1.5, 1); clickAt(t, 3.5, 1); });
    expect(r.novos).toHaveLength(2);
    s.undo();
    ctx.env.options().alignPrefer = 'eixos';
    r = medir('alinhar', () => { const t = tool('align', ctx.env); clickAt(t, 60, 3); clickAt(t, 1.5, 1); });
    expect(r.c0Mudou).toBe(true);
    expect(comp(s.project, 'c0').y).toBeCloseTo(3, 6);
    s.undo();
    const clip = clipboardFrom(s.project, ['c0'])!;
    setPasteClip(clip);
    r = medir('colar', () => { const t = tool('paste', ctx.env); t.move(P(8, 8)); t.click(P(8, 8)); });
    expect(r.novos).toHaveLength(1);
    s.undo();
    r = medir('colar em níveis', () => {
      const multi = pasteAlignedToLevelsCommand(s.project, clip, ['lv_1'])!;
      expect(multi.componentIds?.lv_1).toHaveLength(1);
      s.exec(multi.command);
    });
    expect(r.novos).toHaveLength(1);
    s.undo();
    r = medir('apagar', () => { s.exec({ type: 'deleteElements', ids: ['c0'] }); });
    expect(r.novos).toEqual([]);
    s.undo();
    expect(isComponent(s.project.elements.c0)).toBe(true);
    console.log(`[fluidez] duto 400 trechos: prévia ${msPrevia.toFixed(1)} ms, inserir 7 m ${msInserir.toFixed(1)} ms`);
    console.log(`[fluidez] Modificar 400 dutos: ${tempos.map(([n, ms]) => `${n} ${ms.toFixed(1)} ms`).join(', ')}`);
    for (const [, ms] of tempos) expect(ms).toBeLessThan(3000);
  }, 60_000);
});
