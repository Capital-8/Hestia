import { describe, expect, it, vi } from 'vitest';
import {
  ID_QUADRO_ELETRICO,
  ProjectStore,
  barramentosPadraoNovosDoQuadro,
  capacidadeFisicaDoQuadro,
  createEmptyProject,
  dimensoesMontagemDoQuadro,
  familiaDaBiblioteca,
  isComponent,
  makeLevel,
  makeWall,
  trilhosDistribuidosDoQuadro,
  type Component,
  type Familia,
  type ModuloQuadro,
  type Project,
  type Wall,
} from '@hestia/model';
import { resolverComponente } from '@hestia/engine';
import { clipboardFrom, copyableIds, pasteAlignedCommand } from './clipboard.ts';
import { pasteAlignedToLevelsCommand } from './pasteLevels/command.ts';
import { setPasteClip } from './pasteTool.ts';
import { clickAt, makeEnv, P, tool } from './testEnv.ts';

const espiao = vi.hoisted(() => ({ resolucoes: 0, resolvidos: [] as string[] }));
vi.mock('@hestia/engine', async (orig) => {
  const m = await orig<typeof import('@hestia/engine')>();
  return {
    ...m,
    resolverComponente: (...a: Parameters<typeof m.resolverComponente>) => {
      espiao.resolucoes++;
      const c = a[1] as { id?: string } | undefined;
      if (typeof c?.id === 'string') espiao.resolvidos.push(c.id);
      return m.resolverComponente(...a);
    },
  };
});

/*
 * Fluidez da ficha elet-fix-quadro-capacidade: 100 quadros (24 DIN reais, com trilhos e barramentos gravados) + 100
 * caixas. Mudar o tamanho de um quadro, selecionar, mover, inserir e cada ferramenta do Modificar não recalcula os
 * outros; teto de tempo folgado e números medidos no console.
 */

const MODULOS: ModuloQuadro[] = [
  { id: 'm1', tipo: 'GERAL', polos: 3, corrente: 63, trilho: 1, slot: 0 },
  { id: 'm2', tipo: 'DPS', polos: 2, corrente: 20, trilho: 1, slot: 3 },
  { id: 'm3', tipo: 'DR4P', polos: 4, corrente: 40, trilho: 1, slot: 5 },
  { id: 'm4', tipo: 'DR2P', polos: 2, corrente: 40, trilho: 1, slot: 9 },
  { id: 'm5', tipo: '1P', polos: 1, corrente: 16, trilho: 1, slot: 11 },
  ...Array.from({ length: 7 }, (_, i) => ({ id: `m${i + 6}`, tipo: '1P' as const, polos: 1, corrente: 16, trilho: 2, slot: i })),
];

const VALORES = {
  modulosDIN: 24, montagem: 'embutir', L: 330, A: 360, P: 95, posicoes: 24,
  mostrarInterior: true, anguloPorta: 90, anguloEspelho: 45,
} as const;

type Ctx = ReturnType<typeof makeEnv>;
const comp = (p: Project, id: string): Component => {
  const c = p.elements[id];
  if (!isComponent(c)) throw new Error(`não é componente: ${id}`);
  return c;
};
const componentes = (p: Project): Component[] => Object.values(p.elements).filter(isComponent);
function zera(): void {
  espiao.resolucoes = 0;
  espiao.resolvidos = [];
}

function cenario(): { ctx: Ctx; ids: string[] } {
  const p = createEmptyProject('quadro-capacidade-fluidez');
  const familias: Record<string, Familia> = {};
  for (const id of [ID_QUADRO_ELETRICO, 'fam_caixa_4x2']) familias[id] = structuredClone(familiaDaBiblioteca(id)!);
  p.componentFamilies = familias;
  p.levels.push(makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3.2 }));
  let order = 1;
  const ids: string[] = [];
  const trilhos = trilhosDistribuidosDoQuadro({ L: 330, A: 360, modulosDIN: 24, trilhos: 2, posicoesPorTrilho: 12 });
  const barramentos = barramentosPadraoNovosDoQuadro({ L: 330, A: 360 });
  for (let i = 0; i < 100; i++) {
    const id = `q${i}`;
    p.elements[id] = {
      id, kind: 'component', familyId: ID_QUADRO_ELETRICO, typeId: 'dn20', levelId: 'lv_0', order: order++,
      x: (i % 20) * 2 + 1, y: Math.floor(i / 20) * 2 + 1, z: 0, rotation: 0, mirrored: false, mark: id,
      modulos: MODULOS, trilhosQuadro: structuredClone(trilhos), barramentosQuadro: structuredClone(barramentos),
      values: i === 0 ? { ...VALORES } : { ...VALORES, mostrarInterior: false, anguloPorta: 0, anguloEspelho: 0 },
    };
    ids.push(id);
  }
  for (let k = 0; k < 100; k++) {
    const id = `c${k}`;
    p.elements[id] = {
      id, kind: 'component', familyId: 'fam_caixa_4x2', typeId: null, levelId: 'lv_0', order: order++,
      x: (k % 20) * 2 + 1, y: 20 + Math.floor(k / 20) * 2, z: 0, rotation: 0, mirrored: false, mark: id,
    };
    ids.push(id);
  }
  return { ctx: makeEnv(new ProjectStore(p)), ids };
}

describe('fluidez da capacidade do quadro em cenário grande (100 quadros + 100 caixas)', () => {
  it('mudar o tamanho de um quadro recria só os seus trilhos; selecionar, mover e inserir não recalcula os outros', () => {
    const { ctx, ids } = cenario();
    const alvo = 'q0';
    const c0 = comp(ctx.store.project, alvo);
    expect(capacidadeFisicaDoQuadro(dimensoesMontagemDoQuadro(ctx.store.project, c0))).toBe(24);

    const antesTamanho = new Map(ids.filter((id) => id !== alvo).map((id) => [id, ctx.store.project.elements[id]!]));
    zera();
    const tTamanho = performance.now();
    ctx.store.exec({ type: 'updateComponent', id: alvo, patch: { values: { ...VALORES, modulosDIN: 36, A: 460, posicoes: 36 } } });
    const msTamanho = performance.now() - tTamanho;
    const c36 = comp(ctx.store.project, alvo);
    expect(c36.trilhosQuadro).toHaveLength(3);
    expect(c36.trilhosQuadro!.map((t) => t.comprimentoModulos)).toEqual([12, 12, 12]);
    expect(capacidadeFisicaDoQuadro(dimensoesMontagemDoQuadro(ctx.store.project, c36))).toBe(36);
    expect(new Set(espiao.resolvidos)).toEqual(new Set());
    for (const [id, antes] of antesTamanho) expect(ctx.store.project.elements[id], `tamanho: ${id}`).toBe(antes);
    expect(msTamanho).toBeLessThan(1000);
    ctx.store.undo();
    expect(comp(ctx.store.project, alvo).trilhosQuadro).toHaveLength(2);
    expect(capacidadeFisicaDoQuadro(dimensoesMontagemDoQuadro(ctx.store.project, comp(ctx.store.project, alvo)))).toBe(24);

    const select = tool('select', ctx.env);
    for (let k = 0; k < 5; k++) select.move(P(c0.x + (k % 5) * 0.01, c0.y));
    select.move(P(c0.x, c0.y));
    zera();
    const tSel = performance.now();
    for (let k = 0; k < 20; k++) select.move(P(c0.x + (k % 5) * 0.01, c0.y));
    const msSel = performance.now() - tSel;
    expect(new Set(espiao.resolvidos)).toEqual(new Set([alvo]));
    expect(msSel).toBeLessThan(4000);

    ctx.env.setSelection([alvo]);
    zera();
    for (const id of ['move', 'copy', 'rotate', 'mirror', 'array', 'align'] as const) {
      const t = tool(id, ctx.env);
      t.start();
      t.cancel?.();
    }
    expect(espiao.resolvidos).toEqual([]);

    const outros = new Map(ids.slice(1).map((id) => [id, structuredClone(comp(ctx.store.project, id))]));
    const referencias = new Map(ids.map((id) => [id, resolverComponente(ctx.store.project, comp(ctx.store.project, id))]));
    ctx.env.setSelection([alvo]);
    zera();
    const tMove = performance.now();
    const mover = tool('move', ctx.env);
    clickAt(mover, c0.x, c0.y);
    clickAt(mover, c0.x + 0.5, c0.y + 0.5);
    const msMove = performance.now() - tMove;
    expect(comp(ctx.store.project, alvo).x).toBeCloseTo(c0.x + 0.5, 6);
    expect(comp(ctx.store.project, alvo).trilhosQuadro).toHaveLength(2);
    expect(ids.slice(1).map((id) => structuredClone(comp(ctx.store.project, id)))).toEqual([...outros.values()]);
    for (const id of ids.slice(1)) expect(resolverComponente(ctx.store.project, comp(ctx.store.project, id))).toBe(referencias.get(id));
    expect(msMove).toBeLessThan(4000);
    ctx.store.undo();

    const antesInserir = new Map(ids.map((id) => [id, comp(ctx.store.project, id)]));
    zera();
    ctx.store.exec({
      type: 'addComponent',
      component: {
        id: 'qNovo', kind: 'component', familyId: ID_QUADRO_ELETRICO, typeId: 'dn20', levelId: 'lv_0',
        x: 80, y: 80, z: 0, rotation: 0, mirrored: false, mark: 'qNovo', modulos: MODULOS, values: { ...VALORES, modulosDIN: 36, A: 460, posicoes: 36 },
      },
    });
    expect(comp(ctx.store.project, 'qNovo').trilhosQuadro).toHaveLength(3);
    for (const id of ids) expect(comp(ctx.store.project, id), `inserir: ${id}`).toBe(antesInserir.get(id));
    ctx.store.undo();
    expect(ctx.store.project.elements.qNovo).toBeUndefined();

    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] capacidade do quadro 100 quadros + 100 caixas: tamanho ${msTamanho.toFixed(1)} ms, seleção ${msSel.toFixed(1)} ms, mover ${msMove.toFixed(1)} ms, outros recalculados 0`);
    expect(ids).toHaveLength(200);
  }, 60_000);

  it('cada ferramenta do Modificar altera só o alvo, preserva módulos e trilhos e não recalcula os outros 199', () => {
    const { ctx, ids } = cenario();
    const s = ctx.store;
    const alvo = 'q0';
    s.exec({ type: 'addWall', wall: makeWall({ id: 'wAlt', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: -1, y: 3 }, b: { x: 120, y: 3 } }) as Wall });
    s.exec({ type: 'updateComponent', id: alvo, patch: { values: { ...VALORES, modulosDIN: 36, A: 460, posicoes: 36 } } });
    const alvoC = comp(s.project, alvo);
    const select = tool('select', ctx.env);
    select.move(P(alvoC.x, alvoC.y));
    select.move(P(alvoC.x + 0.2, alvoC.y + 0.1));
    const idsAntes = Object.keys(s.project.elements).filter((id) => id !== alvo);
    const referencias = new Map(ids.map((id) => [id, resolverComponente(s.project, comp(s.project, id))]));
    const tempos: Array<[string, number]> = [];
    const outrosRecalculados: string[] = [];
    const medir = (nome: string, f: () => void): { novos: string[]; alvoMudou: boolean; recalculadosOutros: number } => {
      const antes = s.project;
      zera();
      const t0 = performance.now();
      f();
      tempos.push([nome, performance.now() - t0]);
      const recalculadosOutros = espiao.resolvidos.filter((id) => idsAntes.includes(id));
      outrosRecalculados.push(...recalculadosOutros);
      expect(recalculadosOutros, `${nome}: recalculou outros`).toEqual([]);
      const depois = s.project;
      for (const id of idsAntes) expect(depois.elements[id], `${nome}: ${id}`).toBe(antes.elements[id]);
      const novos = Object.keys(depois.elements).filter((id) => !(id in antes.elements));
      return { novos, alvoMudou: depois.elements[alvo] !== antes.elements[alvo], recalculadosOutros: recalculadosOutros.length };
    };
    const x0 = alvoC.x;
    const y0 = alvoC.y;
    const conferirAlvo = (): void => {
      const c = comp(s.project, alvo);
      expect(c.modulos).toEqual(MODULOS);
      expect(c.trilhosQuadro).toHaveLength(3);
      expect(c.values).toMatchObject({ modulosDIN: 36, L: 330, A: 460, P: 95, posicoes: 36 });
    };

    ctx.env.setSelection([alvo]);
    let r = medir('mover', () => { const t = tool('move', ctx.env); clickAt(t, x0, y0); clickAt(t, x0 + 0.5, y0 + 0.5); });
    expect(r.alvoMudou).toBe(true);
    expect(r.novos).toEqual([]);
    conferirAlvo();
    s.undo();

    ctx.env.setSelection([alvo]);
    r = medir('copiar', () => { const t = tool('copy', ctx.env); clickAt(t, x0, y0); clickAt(t, x0 + 2, y0); });
    expect(r.novos).toHaveLength(1);
    expect(comp(s.project, r.novos[0]!).trilhosQuadro).toHaveLength(3);
    s.undo();

    ctx.env.setSelection([alvo]);
    r = medir('rotacionar', () => { const t = tool('rotate', ctx.env); clickAt(t, 0, 0); clickAt(t, 1, 0); expect(t.type?.('90')).toBe(true); });
    expect(r.alvoMudou).toBe(true);
    conferirAlvo();
    s.undo();

    ctx.env.setSelection([alvo]);
    r = medir('espelhar', () => { const t = tool('mirror', ctx.env); clickAt(t, 0, 0); clickAt(t, 0, 1); });
    expect(r.alvoMudou).toBe(true);
    conferirAlvo();
    s.undo();

    ctx.env.setSelection([alvo]);
    ctx.options.arrayKind = 'linear';
    ctx.options.arrayCount = 3;
    r = medir('matriz', () => { const t = tool('array', ctx.env); clickAt(t, x0, y0); clickAt(t, x0 + 2, y0); });
    expect(r.novos).toHaveLength(2);
    for (const id of r.novos) expect(comp(s.project, id).trilhosQuadro).toHaveLength(3);
    s.undo();

    ctx.env.setSelection([alvo]);
    ctx.env.options().alignPrefer = 'eixos';
    r = medir('alinhar', () => { const t = tool('align', ctx.env); clickAt(t, 20, 3); clickAt(t, x0, y0); });
    expect(r.alvoMudou).toBe(true);
    expect(comp(s.project, alvo).y).toBeCloseTo(3, 6);
    conferirAlvo();
    s.undo();

    const clip = clipboardFrom(s.project, [alvo])!;
    expect(copyableIds(s.project, [alvo])).toEqual([alvo]);
    expect(clip.components?.[0]?.trilhosQuadro).toHaveLength(3);
    setPasteClip(clip);
    r = medir('colar', () => { const t = tool('paste', ctx.env); t.move(P(80, 60)); t.click(P(80, 60)); });
    expect(r.novos).toHaveLength(1);
    expect(comp(s.project, r.novos[0]!).trilhosQuadro).toHaveLength(3);
    s.undo();

    r = medir('colar alinhado', () => { s.exec(pasteAlignedCommand(s.project, clip, 'lv_0')!.command); });
    expect(r.novos).toHaveLength(1);
    expect(comp(s.project, r.novos[0]!).trilhosQuadro).toHaveLength(3);
    s.undo();

    r = medir('colar em níveis', () => {
      const multi = pasteAlignedToLevelsCommand(s.project, clip, ['lv_1'])!;
      expect(multi.componentIds?.lv_1).toHaveLength(1);
      s.exec(multi.command);
    });
    expect(r.novos).toHaveLength(1);
    expect(componentes(s.project).find((c) => c.levelId === 'lv_1')!.trilhosQuadro).toHaveLength(3);
    s.undo();

    r = medir('excluir', () => s.exec({ type: 'deleteElements', ids: [alvo] }));
    expect(r.novos).toEqual([]);
    expect(s.project.elements[alvo]).toBeUndefined();
    s.undo();
    expect(isComponent(s.project.elements[alvo])).toBe(true);
    conferirAlvo();

    for (const id of ids.slice(1)) expect(resolverComponente(s.project, comp(s.project, id))).toBe(referencias.get(id));
    for (const [nome, ms] of tempos) expect(ms, nome).toBeLessThan(4000);
    expect(outrosRecalculados).toEqual([]);
    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] Modificar capacidade do quadro em 200 elementos: outros recalculados ${outrosRecalculados.length}; ${tempos.map(([n, ms]) => `${n} ${ms.toFixed(1)} ms`).join(', ')}`);
  }, 90_000);
});
