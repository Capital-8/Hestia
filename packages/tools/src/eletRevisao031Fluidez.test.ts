import { describe, expect, it, vi } from 'vitest';
import {
  FAMILIA_QUADRO_ELETRICO,
  ProjectStore,
  createEmptyProject,
  familiaDaBiblioteca,
  isComponent,
  makeLevel,
  makeWall,
  type BarramentoQuadro,
  type Component,
  type Familia,
  type ModuloQuadro,
  type Project,
  type TrilhoQuadro,
  type Wall,
} from '@hestia/model';
import { resolverComponente } from '@hestia/engine';
import { clipboardFrom, copyableIds, pasteAlignedCommand } from './clipboard.ts';
import { pasteAlignedToLevelsCommand } from './pasteLevels/command.ts';
import { setPasteClip } from './pasteTool.ts';
import { clickAt, makeEnv, P, tool } from './testEnv.ts';

const espiao = vi.hoisted(() => ({ resolucoes: 0 }));
vi.mock('@hestia/engine', async (orig) => {
  const m = await orig<typeof import('@hestia/engine')>();
  return {
    ...m,
    resolverComponente: (...a: Parameters<typeof m.resolverComponente>) => {
      espiao.resolucoes += 1;
      return m.resolverComponente(...a);
    },
  };
});

const FAMILIA_LAMPADA = 'fam_lampada';
const TOTAL_LAMPADAS = 120;
const TOTAL_QUADROS = 20;
const TRILHOS: TrilhoQuadro[] = [
  { id: 't1', z: 280, recuoEsquerdo: 57, recuoDireito: 57, comprimentoModulos: 12, tipo: 'din35', rotulo: '' },
  { id: 't2', z: 130, recuoEsquerdo: 57, recuoDireito: 57, comprimentoModulos: 12, tipo: 'din35', rotulo: '' },
];
const BARRAS: BarramentoQuadro[] = [
  { id: 'b1', funcao: 'neutro', terminais: 8, montagem: 'fundo', lado: 'base', distanciaMm: 20, rotacao: 0, rotulo: '' },
];
const MODULOS: ModuloQuadro[] = [
  { id: 'm1', tipo: '1P', polos: 1, corrente: 16, curva: 'C', ligado: true, fase: 'R', trilho: 1, slot: 0 },
];

type Ctx = ReturnType<typeof makeEnv>;

const comp = (p: Project, id: string): Component => {
  const c = p.elements[id];
  if (!isComponent(c)) throw new Error(`não é componente: ${id}`);
  return c;
};

function zera(): void {
  espiao.resolucoes = 0;
}

function cenario(): { ctx: Ctx; ids: string[] } {
  const p = createEmptyProject('revisao-031-fluidez');
  const familias: Record<string, Familia> = {
    [FAMILIA_LAMPADA]: structuredClone(familiaDaBiblioteca(FAMILIA_LAMPADA)!),
    [FAMILIA_QUADRO_ELETRICO.id]: structuredClone(FAMILIA_QUADRO_ELETRICO),
  };
  p.componentFamilies = familias;
  p.levels.push(makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3.2 }));
  let order = 1;
  const ids: string[] = [];
  for (let i = 0; i < TOTAL_LAMPADAS; i++) {
    const id = `c${i}`;
    p.elements[id] = {
      id, kind: 'component', familyId: FAMILIA_LAMPADA, typeId: 'a60_led', levelId: 'lv_0', order: order++,
      x: (i % 20) * 2 + 1, y: Math.floor(i / 20) * 2 + 1, z: 0, rotation: 0, mirrored: false, mark: id,
    };
    ids.push(id);
  }
  for (let i = 0; i < TOTAL_QUADROS; i++) {
    const id = `q${i}`;
    p.elements[id] = {
      id, kind: 'component', familyId: FAMILIA_QUADRO_ELETRICO.id, typeId: 'dn20', levelId: 'lv_0', order: order++,
      x: 50 + (i % 10) * 2, y: 50 + Math.floor(i / 10) * 2, z: 0, rotation: 0, mirrored: false, mark: id,
      modulos: structuredClone(MODULOS), trilhosQuadro: structuredClone(TRILHOS), barramentosQuadro: structuredClone(BARRAS),
      values: { modulosDIN: 24 },
    };
    ids.push(id);
  }
  return { ctx: makeEnv(new ProjectStore(p)), ids };
}

describe('revisão 031: fluidez dos elementos afetados em cenário grande', () => {
  it('selecionar, mover, inserir e todas as ferramentas do Modificar não recalculam os outros nem perdem trilhos/barramentos', () => {
    const { ctx, ids } = cenario();
    const s = ctx.store;
    s.exec({ type: 'addWall', wall: makeWall({ id: 'wAlt', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: -1, y: 3 }, b: { x: 90, y: 3 } }) as Wall });
    const alvo = 'c0';
    const alvoC = comp(s.project, alvo);
    const select = tool('select', ctx.env);
    select.move(P(alvoC.x, alvoC.y));
    select.move(P(alvoC.x + 0.1, alvoC.y + 0.05));
    zera();
    const tSel = performance.now();
    for (let k = 0; k < 20; k++) select.move(P(alvoC.x + (k % 5) * 0.01, alvoC.y));
    const msSel = performance.now() - tSel;
    expect(espiao.resolucoes).toBeLessThanOrEqual(60);
    expect(performance.now() - tSel).toBeLessThan(3000);

    const idsAntes = Object.keys(s.project.elements).filter((id) => id !== alvo);
    const referencias = new Map(ids.map((id) => [id, resolverComponente(s.project, comp(s.project, id))]));
    const tempos: Array<[string, number]> = [];
    const medir = (nome: string, f: () => void): { novos: string[]; alvoMudou: boolean } => {
      const antes = s.project;
      zera();
      const t0 = performance.now();
      f();
      tempos.push([nome, performance.now() - t0]);
      const depois = s.project;
      for (const id of idsAntes) expect(depois.elements[id], `${nome}: ${id}`).toBe(antes.elements[id]);
      const novos = Object.keys(depois.elements).filter((id) => !(id in antes.elements));
      return { novos, alvoMudou: depois.elements[alvo] !== antes.elements[alvo] };
    };
    const x0 = alvoC.x;
    const y0 = alvoC.y;

    ctx.env.setSelection([alvo]);
    let r = medir('mover', () => { const t = tool('move', ctx.env); clickAt(t, x0, y0); clickAt(t, x0 + 0.5, y0 + 0.5); });
    expect(r.alvoMudou).toBe(true);
    expect(r.novos).toEqual([]);
    s.undo();

    ctx.env.setSelection([alvo]);
    r = medir('copiar', () => { const t = tool('copy', ctx.env); clickAt(t, x0, y0); clickAt(t, x0 + 2, y0); });
    expect(r.novos).toHaveLength(1);
    s.undo();

    ctx.env.setSelection([alvo]);
    r = medir('rotacionar', () => { const t = tool('rotate', ctx.env); clickAt(t, 0, 0); clickAt(t, 1, 0); expect(t.type?.('90')).toBe(true); });
    expect(r.alvoMudou).toBe(true);
    s.undo();

    ctx.env.setSelection([alvo]);
    r = medir('espelhar', () => { const t = tool('mirror', ctx.env); clickAt(t, 0, 0); clickAt(t, 0, 1); });
    expect(r.alvoMudou).toBe(true);
    s.undo();

    ctx.env.setSelection([alvo]);
    ctx.options.arrayKind = 'linear';
    ctx.options.arrayCount = 3;
    r = medir('matriz', () => { const t = tool('array', ctx.env); clickAt(t, x0, y0); clickAt(t, x0 + 2, y0); });
    expect(r.novos).toHaveLength(2);
    s.undo();

    ctx.env.setSelection([alvo]);
    ctx.env.options().alignPrefer = 'eixos';
    r = medir('alinhar', () => { const t = tool('align', ctx.env); clickAt(t, 20, 3); clickAt(t, x0, y0); });
    expect(r.alvoMudou).toBe(true);
    expect(r.novos).toEqual([]);
    s.undo();

    const clip = clipboardFrom(s.project, [alvo])!;
    expect(copyableIds(s.project, [alvo])).toEqual([alvo]);
    setPasteClip(clip);
    r = medir('colar', () => { const t = tool('paste', ctx.env); t.move(P(80, 80)); t.click(P(80, 80)); });
    expect(r.novos).toHaveLength(1);
    s.undo();

    r = medir('colar alinhado', () => {
      const alinhado = pasteAlignedCommand(s.project, clip, 'lv_0')!;
      s.exec(alinhado.command);
    });
    expect(r.novos).toHaveLength(1);
    s.undo();

    r = medir('colar em níveis', () => {
      const multi = pasteAlignedToLevelsCommand(s.project, clip, ['lv_1'])!;
      expect(multi.componentIds?.lv_1).toHaveLength(1);
      s.exec(multi.command);
    });
    expect(r.novos).toHaveLength(1);
    s.undo();

    r = medir('excluir', () => s.exec({ type: 'deleteElements', ids: [alvo] }));
    expect(r.novos).toEqual([]);
    expect(s.project.elements[alvo]).toBeUndefined();
    s.undo();

    const antesDeInserir = new Map(idsAntes.map((id) => [id, s.project.elements[id]]));
    zera();
    s.exec({
      type: 'addComponent',
      component: {
        id: 'cNovo', kind: 'component', familyId: FAMILIA_LAMPADA, typeId: 'a60_led', levelId: 'lv_0',
        x: 90, y: 90, z: 0, rotation: 0, mirrored: false, mark: 'cNovo',
      },
    });
    expect(comp(s.project, 'cNovo')).toMatchObject({ x: 90, y: 90 });
    expect(espiao.resolucoes).toBe(0);
    for (const id of idsAntes) expect(s.project.elements[id]).toBe(antesDeInserir.get(id));
    s.undo();

    for (let i = 1; i < TOTAL_LAMPADAS + TOTAL_QUADROS; i++) {
      expect(resolverComponente(s.project, comp(s.project, ids[i]!))).toBe(referencias.get(ids[i]!));
    }
    for (const [nome, ms] of tempos) expect(ms, nome).toBeLessThan(2000);
    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] revisão 031 (${ids.length} itens): seleção ${msSel.toFixed(1)} ms; ${tempos.map(([n, ms]) => `${n} ${ms.toFixed(1)} ms`).join(', ')}`);
  }, 90_000);
});
