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
import { resolverComponente } from '@hestia/engine';
import { FAMILIA_ELETRODUTO, opcoesEletroduto } from './eletrodutoTool.ts';
import { ligacoesAbertas } from './tuboApoio.ts';
import { clipboardFrom, copyableIds, pasteAlignedCommand } from './clipboard.ts';
import { pasteAlignedToLevelsCommand } from './pasteLevels/command.ts';
import { setPasteClip } from './pasteTool.ts';
import { clickAt, makeEnv, P, tool } from './testEnv.ts';
import { createTool } from './registry.ts';

const espiao = vi.hoisted(() => ({ resolucoes: 0, resolvidos: [] as string[], novas: 0, novos: [] as string[] }));
const vistas = new WeakSet<object>();
vi.mock('@hestia/engine', async (orig) => {
  const m = await orig<typeof import('@hestia/engine')>();
  return {
    ...m,
    resolverComponente: (...a: Parameters<typeof m.resolverComponente>) => {
      espiao.resolucoes++;
      const c = a[1] as { id?: string };
      if (typeof c?.id === 'string') espiao.resolvidos.push(c.id);
      const r = m.resolverComponente(...a);
      if (!vistas.has(r)) {
        vistas.add(r);
        espiao.novas++;
        if (typeof c?.id === 'string') espiao.novos.push(c.id);
      }
      return r;
    },
  };
});

const COMBINADOS: ReadonlyArray<readonly [string, string, string | null]> = [
  ['tomada com caixa', 'fam_tomada_2p_t', 'dn20'],
  ['interruptor com caixa', 'fam_interruptor_simples', 'simples'],
  ['interruptor duplo com caixa', 'fam_interruptor_duplo', null],
];

type Ctx = ReturnType<typeof makeEnv>;

function garante(ctx: Ctx, id: string): Familia {
  const atual = ctx.store.project.componentFamilies?.[id];
  if (atual) return atual;
  const f = familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  ctx.store.exec({ type: 'upsertFamily', family: structuredClone(f) });
  return f;
}

function novo(ctx: Ctx, id: string, familiaId: string, tipoId: string | null, x: number, y: number, extra: Partial<Component> = {}): void {
  garante(ctx, familiaId);
  ctx.store.exec({
    type: 'addComponent',
    component: {
      id, kind: 'component', familyId: familiaId, typeId: tipoId, levelId: 'lv_0',
      x, y, z: 0, rotation: 0, mirrored: false, mark: id, caixaEmbutida: true, ...extra,
    },
  });
}

const comp = (p: Project, id: string): Component => {
  const c = p.elements[id];
  if (!isComponent(c)) throw new Error(`não é componente: ${id}`);
  return c;
};
const componentes = (p: Project): Component[] => Object.values(p.elements).filter(isComponent);
function zera(): void {
  espiao.resolucoes = 0;
  espiao.resolvidos = [];
  espiao.novas = 0;
  espiao.novos = [];
}

describe('tomada/interruptor com caixa (um elemento) nas ferramentas do Modificar', () => {
  for (const [nome, familiaId, tipoId] of COMBINADOS) {
    it(`${nome}: mover, girar, espelhar, matriz, copiar, colar, colar em níveis, alinhar, apagar e desfazer`, () => {
      const ctx = makeEnv();
      ctx.store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3.2 }) });
      novo(ctx, 'c0', familiaId, tipoId, 1, 2);
      ctx.env.setSelection(['c0']);

      const mover = tool('move', ctx.env);
      clickAt(mover, 1, 2);
      clickAt(mover, 2, 3);
      expect(comp(ctx.store.project, 'c0')).toMatchObject({ x: 2, y: 3 });
      ctx.store.undo();
      expect(comp(ctx.store.project, 'c0')).toMatchObject({ x: 1, y: 2 });

      const girar = tool('rotate', ctx.env);
      clickAt(girar, 0, 0);
      clickAt(girar, 1, 0);
      expect(girar.type?.('90')).toBe(true);
      expect(comp(ctx.store.project, 'c0').rotation).toBeCloseTo(Math.PI / 2, 6);
      ctx.store.undo();
      expect(comp(ctx.store.project, 'c0').rotation).toBeCloseTo(0, 6);

      const espelhar = tool('mirror', ctx.env);
      clickAt(espelhar, 0, 0);
      clickAt(espelhar, 0, 1);
      expect(comp(ctx.store.project, 'c0').mirrored).toBe(true);
      ctx.store.undo();
      expect(comp(ctx.store.project, 'c0').mirrored).toBe(false);

      ctx.options.arrayKind = 'linear';
      ctx.options.arrayCount = 3;
      const matriz = tool('array', ctx.env);
      clickAt(matriz, 1, 2);
      clickAt(matriz, 3, 2);
      expect(componentes(ctx.store.project)).toHaveLength(3);
      const copiasMatriz = componentes(ctx.store.project).filter((c) => c.id !== 'c0');
      expect(copiasMatriz.every((c) => c.familyId === familiaId && c.caixaEmbutida === true)).toBe(true);
      ctx.store.undo();
      expect(componentes(ctx.store.project)).toHaveLength(1);

      const copiar = tool('copy', ctx.env);
      clickAt(copiar, 1, 2);
      clickAt(copiar, 4, 2);
      expect(componentes(ctx.store.project)).toHaveLength(2);
      const copia = componentes(ctx.store.project).find((c) => c.id !== 'c0')!;
      expect(copia.caixaEmbutida).toBe(true);
      expect(copia.familyId).toBe(familiaId);
      expect(resolverComponente(ctx.store.project, copia).corpos?.some((c) => c.id.startsWith('caixaFundo'))).toBe(true);
      ctx.store.undo();
      expect(componentes(ctx.store.project)).toHaveLength(1);

      const clip = clipboardFrom(ctx.store.project, ['c0'])!;
      expect(copyableIds(ctx.store.project, ['c0'])).toEqual(['c0']);
      expect(clip.components).toHaveLength(1);
      expect(clip.components![0]!.caixaEmbutida).toBe(true);
      setPasteClip(clip);
      const colar = tool('paste', ctx.env);
      colar.move(P(5, 6));
      colar.click(P(5, 6));
      expect(componentes(ctx.store.project)).toHaveLength(2);
      const colado = componentes(ctx.store.project).find((c) => c.id !== 'c0')!;
      expect(colado.familyId).toBe(familiaId);
      expect(colado.caixaEmbutida).toBe(true);
      ctx.store.undo();
      expect(componentes(ctx.store.project)).toHaveLength(1);

      const alinhado = pasteAlignedCommand(ctx.store.project, clip, 'lv_0')!;
      ctx.store.exec(alinhado.command);
      expect(componentes(ctx.store.project)).toHaveLength(2);
      ctx.store.undo();
      const multi = pasteAlignedToLevelsCommand(ctx.store.project, clip, ['lv_1'])!;
      ctx.store.exec(multi.command);
      expect(componentes(ctx.store.project).filter((c) => c.levelId === 'lv_1')).toHaveLength(1);
      ctx.store.undo();

      ctx.store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: -1, y: 3 }, b: { x: 5, y: 3 } }) });
      ctx.env.options().alignPrefer = 'eixos';
      const alinhar = tool('align', ctx.env);
      clickAt(alinhar, 2, 3);
      clickAt(alinhar, 1, 2);
      expect(comp(ctx.store.project, 'c0').y).toBeCloseTo(3, 6);
      expect(comp(ctx.store.project, 'c0').x).toBeCloseTo(1, 6);
      ctx.store.undo();

      ctx.store.exec({ type: 'deleteElements', ids: ['c0'] });
      expect(ctx.store.project.elements.c0).toBeUndefined();
      ctx.store.undo();
      expect(isComponent(ctx.store.project.elements.c0)).toBe(true);
      ctx.store.redo();
      expect(ctx.store.project.elements.c0).toBeUndefined();
      ctx.store.undo();
    });
  }
});

describe('portas de eletroduto iguais em tomada e interruptor e ligação pela ferramenta', () => {
  it('os dois têm as mesmas cinco portas (esquerda, direita, topo, base, fundo) e a ferramenta liga em cada uma', () => {
    const porTipo: Record<string, string[]> = {};
    for (const [familiaId, tipoId] of [['fam_tomada_2p_t', 'dn20'], ['fam_interruptor_simples', 'simples']] as const) {
      for (const lig of ['eletroduto', 'eletroduto_esq', 'eletroduto_dir', 'eletroduto_topo', 'eletroduto_base']) {
        const ctx = makeEnv();
        novo(ctx, 'p', familiaId, tipoId, 3, 3, { values: { hInst: 300 } });
        const abertas = ligacoesAbertas(ctx.store.project).filter((a) => a.componentId === 'p' && a.lig.dominio === 'eletroduto');
        if (!porTipo[familiaId]) porTipo[familiaId] = abertas.map((a) => a.lig.id).sort();
        const alvo = abertas.find((a) => a.lig.id === lig);
        expect(alvo, `${familiaId}.${lig}`).toBeDefined();
        // A ferramenta reconhece a porta e consegue sair dela para um ponto livre coerente com a direção.
        opcoesEletroduto.dn = 20;
        opcoesEletroduto.z = alvo!.lig.posicaoMundo[2];
        opcoesEletroduto.declividade = 0;
        opcoesEletroduto.modoCota = 'subir_primeiro';
        opcoesEletroduto.familiaId = FAMILIA_ELETRODUTO;
        const t = tool('eletroduto', ctx.env);
        const [px, py] = alvo!.lig.posicaoMundo;
        const [dx, dy] = alvo!.lig.direcaoMundo;
        if (Math.abs(dx) > 0.5) {
          clickAt(t, px, py);
          clickAt(t, px + dx, py + dy);
        } else if (Math.abs(dy) > 0.5) {
          clickAt(t, px, py);
          clickAt(t, px + dx, py + dy);
        } else {
          clickAt(t, px - 0.5, py);
          clickAt(t, px, py);
        }
        expect(Object.keys(comp(ctx.store.project, 'p').ligacoes ?? {}), `${familiaId}.${lig}`).toContain(lig);
      }
    }
    expect(porTipo.fam_interruptor_simples).toEqual(porTipo.fam_tomada_2p_t);
  });
});

/** 400 elementos com caixa embutida (tomada/interruptor) no cenário grande. */
function cenarioGrande(): Ctx {
  const p = createEmptyProject('elet-caixa-encaixe-fluidez-400');
  const familias: Record<string, Familia> = {};
  for (const [, id] of COMBINADOS) familias[id] = structuredClone(familiaDaBiblioteca(id)!);
  p.componentFamilies = familias;
  p.levels.push(makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3.2 }));
  let order = 1;
  for (let i = 0; i < 400; i++) {
    const [, familiaId, tipoId] = COMBINADOS[i % COMBINADOS.length]!;
    p.elements[`c${i}`] = {
      id: `c${i}`, kind: 'component', familyId: familiaId, typeId: tipoId, levelId: 'lv_0',
      order: order++, x: (i % 20) * 2 + 1, y: Math.floor(i / 20) * 2 + 1, z: 0, rotation: 0, mirrored: false, mark: `c${i}`,
      caixaEmbutida: true, values: { hInst: 300 },
    };
  }
  return makeEnv(new ProjectStore(p));
}

describe('fluidez dos conjuntos com caixa embutida em projeto de 400 elementos', () => {
  it('selecionar, mover ou inserir um não recalcula os outros; teto de tempo folgado', () => {
    const ctx = cenarioGrande();
    const ids = Array.from({ length: 400 }, (_, i) => `c${i}`);
    const select = tool('select', ctx.env);
    for (let k = 0; k < 5; k++) select.move(P(1 + k * 0.01, 1));
    select.move(P(3, 1));

    zera();
    const tSel = performance.now();
    for (let k = 0; k < 20; k++) select.move(P(1 + (k % 5) * 0.01, 1));
    const msSel = performance.now() - tSel;
    expect(espiao.resolvidos.filter((id) => id !== 'c0')).toEqual([]);
    expect(espiao.novos.every((id) => id === 'c0')).toBe(true);
    expect(msSel).toBeLessThan(3000);

    ctx.env.setSelection(['c0']);
    zera();
    for (const id of ['move', 'copy', 'rotate', 'mirror', 'array', 'align'] as const) {
      const t = createTool(id, ctx.env);
      t.start();
      t.cancel?.();
    }
    expect(espiao.resolucoes).toBe(0);

    ctx.env.setSelection(['c0']);
    const outrosAntes = ids.slice(1).map((id) => structuredClone(comp(ctx.store.project, id)));
    const referencias = new Map(ids.map((id) => [id, resolverComponente(ctx.store.project, comp(ctx.store.project, id))]));
    zera();
    const tMove = performance.now();
    const mover = tool('move', ctx.env);
    clickAt(mover, 1, 1);
    for (let k = 1; k <= 40; k++) {
      mover.move?.(P(1 + k * 0.005, 1 + k * 0.0025));
      mover.preview();
    }
    clickAt(mover, 1.2, 1.1);
    const msMove = performance.now() - tMove;
    const depoisDoMove = structuredClone(comp(ctx.store.project, 'c0'));
    expect(comp(ctx.store.project, 'c0').x).not.toBeCloseTo(1, 6);
    expect(ids.slice(1).map((id) => structuredClone(comp(ctx.store.project, id)))).toEqual(outrosAntes);
    expect(espiao.novos.every((id) => id === 'c0')).toBe(true);
    for (const id of ids.slice(1)) expect(resolverComponente(ctx.store.project, comp(ctx.store.project, id))).toBe(referencias.get(id));
    expect(msMove).toBeLessThan(4000);

    zera();
    novo(ctx, 'cNovo', 'fam_tomada_2p_t', 'dn20', 50, 50);
    expect(comp(ctx.store.project, 'cNovo')).toMatchObject({ x: 50, y: 50, caixaEmbutida: true });
    select.move(P(3, 1));
    expect(espiao.novos.every((id) => id === 'cNovo' || id === 'c0')).toBe(true);

    ctx.store.undo();
    expect(ctx.store.project.elements.cNovo).toBeUndefined();
    expect(comp(ctx.store.project, 'c0')).toEqual(depoisDoMove);
    ctx.store.undo();
    expect(comp(ctx.store.project, 'c0')).toMatchObject({ x: 1, y: 1 });
    ctx.store.undo();
    ctx.store.redo();
    expect(comp(ctx.store.project, 'c0')).toEqual(depoisDoMove);

    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] elet-caixa-encaixe 400: seleção ${msSel.toFixed(1)} ms, mover ${msMove.toFixed(1)} ms, resoluções no mover ${espiao.novas}`);
  }, 60_000);

  it('cada ferramenta do Modificar no cenário grande altera só o alvo e não recalcula os outros 399', () => {
    const ctx = cenarioGrande();
    const s = ctx.store;
    s.exec({ type: 'addWall', wall: makeWall({ id: 'wAlt', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: -1, y: 3 }, b: { x: 90, y: 3 } }) as Wall });
    const select = tool('select', ctx.env);
    select.move(P(3, 1));
    select.move(P(1.2, 1.1));
    const idsAntes = Object.keys(s.project.elements).filter((id) => id !== 'c0');
    const tempos: Array<[string, number]> = [];
    ctx.env.setSelection(['c0']);
    const medir = (nome: string, f: () => void): { novos: string[]; c0Mudou: boolean } => {
      const antes = s.project;
      zera();
      const t0 = performance.now();
      f();
      tempos.push([nome, performance.now() - t0]);
      const depois = s.project;
      for (const id of idsAntes) expect(depois.elements[id], `${nome}: ${id}`).toBe(antes.elements[id]);
      expect(espiao.novos.every((id) => id === 'c0' || !(id in antes.elements)), `${nome}: ${espiao.novos.join(',')}`).toBe(true);
      return { novos: Object.keys(depois.elements).filter((id) => !(id in antes.elements)), c0Mudou: depois.elements.c0 !== antes.elements.c0 };
    };

    ctx.env.setSelection(['c0']);
    let r = medir('mover', () => { const t = tool('move', ctx.env); clickAt(t, 1, 1); clickAt(t, 1.5, 1.5); });
    expect(r.c0Mudou).toBe(true);
    expect(r.novos).toEqual([]);
    s.undo();

    ctx.env.setSelection(['c0']);
    r = medir('copiar', () => { const t = tool('copy', ctx.env); clickAt(t, 1, 1); clickAt(t, 3, 1); });
    expect(r.novos).toHaveLength(1);
    expect(comp(s.project, r.novos[0]!).caixaEmbutida).toBe(true);
    s.undo();

    ctx.env.setSelection(['c0']);
    r = medir('rotacionar', () => { const t = tool('rotate', ctx.env); clickAt(t, 0, 0); clickAt(t, 1, 0); expect(t.type?.('90')).toBe(true); });
    expect(r.c0Mudou).toBe(true);
    s.undo();

    ctx.env.setSelection(['c0']);
    r = medir('espelhar', () => { const t = tool('mirror', ctx.env); clickAt(t, 0, 0); clickAt(t, 0, 1); });
    expect(r.c0Mudou).toBe(true);
    s.undo();

    ctx.env.setSelection(['c0']);
    ctx.options.arrayKind = 'linear';
    ctx.options.arrayCount = 3;
    r = medir('matriz', () => { const t = tool('array', ctx.env); clickAt(t, 1, 1); clickAt(t, 3, 1); });
    expect(r.novos).toHaveLength(2);
    s.undo();

    ctx.env.setSelection(['c0']);
    r = medir('alinhar', () => { const t = tool('align', ctx.env); clickAt(t, 2, 3); clickAt(t, 1, 1); });
    expect(r.c0Mudou).toBe(true);
    s.undo();

    ctx.env.setSelection(['c0']);
    r = medir('excluir', () => { s.exec({ type: 'deleteElements', ids: ['c0'] }); });
    expect(r.novos).toEqual([]);
    expect(s.project.elements.c0).toBeUndefined();
    s.undo();

    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] Modificar 400 conjuntos: ${tempos.map(([n, ms]) => `${n} ${ms.toFixed(1)} ms`).join(', ')}`);
  }, 60_000);
});

describe('conjunto antigo com caixa e peça separadas', () => {
  it('caixa antiga com peça vinculada: girar e mover a caixa levam a peça junto', () => {
    const ctx = makeEnv();
    garante(ctx, 'fam_caixa_4x4');
    garante(ctx, 'fam_tomada_2p_t');
    ctx.store.exec({ type: 'addComponent', component: { id: 'cx', kind: 'component', familyId: 'fam_caixa_4x4', typeId: null, levelId: 'lv_0', x: 1, y: 1, z: 0, rotation: 0, mirrored: false, mark: 'cx' } });
    ctx.store.exec({ type: 'addComponent', component: { id: 'pc', kind: 'component', familyId: 'fam_tomada_2p_t', typeId: 'dn20', levelId: 'lv_0', x: 1.07, y: 1, z: 0, rotation: 0, mirrored: false, mark: 'pc', caixaId: 'cx', values: { hInst: 300 } } });
    const antesPc = structuredClone(comp(ctx.store.project, 'pc'));
    ctx.env.setSelection(['cx']);
    const girar = tool('rotate', ctx.env);
    clickAt(girar, 0, 0);
    clickAt(girar, 1, 0);
    expect(girar.type?.('90')).toBe(true);
    expect(comp(ctx.store.project, 'cx').rotation).toBeCloseTo(Math.PI / 2, 6);
    expect(comp(ctx.store.project, 'pc').rotation).toBeCloseTo(Math.PI / 2, 6);
    expect(comp(ctx.store.project, 'pc').x).not.toBeCloseTo(antesPc.x, 6);
    ctx.store.undo();
    expect(comp(ctx.store.project, 'pc')).toEqual(antesPc);

    ctx.env.setSelection(['cx']);
    const mover = tool('move', ctx.env);
    clickAt(mover, 1, 1);
    clickAt(mover, 2, 2);
    expect(comp(ctx.store.project, 'cx')).toMatchObject({ x: 2, y: 2 });
    expect(comp(ctx.store.project, 'pc').x).toBeCloseTo(2.07, 6);
    expect(comp(ctx.store.project, 'pc').y).toBeCloseTo(2, 6);
    ctx.store.undo();
    expect(comp(ctx.store.project, 'pc')).toEqual(antesPc);
  });
});
