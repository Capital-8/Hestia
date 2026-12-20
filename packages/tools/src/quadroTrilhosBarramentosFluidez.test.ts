import { describe, expect, it, vi } from 'vitest';
import {
  ID_QUADRO_ELETRICO,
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

const espiao = vi.hoisted(() => ({ corposDoNivel: 0, pegadas: 0, caixasLocais: 0, caixas: 0, resolucoes: 0, malhas: 0, resolvidos: [] as string[] }));
vi.mock('@hestia/engine', async (orig) => {
  const m = await orig<typeof import('@hestia/engine')>();
  return {
    ...m,
    corposDoNivel: (...a: Parameters<typeof m.corposDoNivel>) => { espiao.corposDoNivel++; return m.corposDoNivel(...a); },
    pegadaDoComponente: (...a: Parameters<typeof m.pegadaDoComponente>) => { espiao.pegadas++; return m.pegadaDoComponente(...a); },
    caixaLocalDoComponente: (...a: Parameters<typeof m.caixaLocalDoComponente>) => { espiao.caixasLocais++; return m.caixaLocalDoComponente(...a); },
    caixaDoComponente: (...a: Parameters<typeof m.caixaDoComponente>) => { espiao.caixas++; return m.caixaDoComponente(...a); },
    resolverComponente: (...a: Parameters<typeof m.resolverComponente>) => {
      espiao.resolucoes++;
      const c = a[1] as { id?: string } | undefined;
      if (typeof c?.id === 'string') espiao.resolvidos.push(c.id);
      return m.resolverComponente(...a);
    },
    malhaDoComponente: (...a: Parameters<typeof m.malhaDoComponente>) => { espiao.malhas++; return m.malhaDoComponente(...a); },
  };
});

/*
 * Fluidez dos trilhos distribuídos e da lista de barramentos (ficha elet-quadro-trilhos2): 100 quadros de 54 módulos
 * com 5 trilhos na altura útil, 3 barramentos e ligações internas. Selecionar, ativar/desativar ferramenta, mover,
 * inserir e TODAS as ferramentas do Modificar alteram só o alvo, preservam trilhos/barramentos e não recalculam os
 * outros 99 quadros; teto de tempo folgado e números medidos no console.
 */

const FASES = ['R', 'S', 'T'] as const;
const MODULOS_54: ModuloQuadro[] = Array.from({ length: 54 }, (_, i) => ({
  id: `m${i + 1}`, tipo: '1P', polos: 1, corrente: i % 3 === 0 ? 10 : 16, curva: i % 4 === 0 ? 'B' : 'C',
  ligado: i % 5 !== 4, fase: FASES[i % 3]!, rotulo: `C${i + 1}`, trilho: Math.floor(i / 11) + 1, slot: i % 11,
}));
const TRILHOS_54: TrilhoQuadro[] = [
  { id: 't1', z: 600, recuoEsquerdo: 48, recuoDireito: 48, comprimentoModulos: 11, tipo: 'din35', rotulo: '' },
  { id: 't2', z: 482.5, recuoEsquerdo: 48, recuoDireito: 48, comprimentoModulos: 11, tipo: 'din35', rotulo: '' },
  { id: 't3', z: 365, recuoEsquerdo: 48, recuoDireito: 48, comprimentoModulos: 11, tipo: 'din35', rotulo: '' },
  { id: 't4', z: 247.5, recuoEsquerdo: 48, recuoDireito: 48, comprimentoModulos: 11, tipo: 'din35', rotulo: '' },
  { id: 't5', z: 130, recuoEsquerdo: 48, recuoDireito: 48, comprimentoModulos: 11, tipo: 'din35', rotulo: '' },
];
const BARRAS: BarramentoQuadro[] = [
  { id: 'b1', funcao: 'neutro', terminais: 12, montagem: 'fundo', lado: 'base', xMm: 80, zMm: 27, distanciaMm: 20, rotacao: 0, rotulo: '' },
  { id: 'b2', funcao: 'terra', terminais: 12, montagem: 'fundo', lado: 'base', xMm: 250, zMm: 27, distanciaMm: 20, rotacao: 0, rotulo: '' },
  { id: 'b3', funcao: 'ponte', terminais: 4, montagem: 'fundo', lado: 'topo', xMm: 165, zMm: 593, distanciaMm: 12, rotacao: 0, rotulo: '' },
];
const LIGACOES = [
  { id: 'l1', origem: 'bus_b1_t1', destino: 'borne_neutro_m1', tipo: 'neutro' as const, secaoMm2: 1.5 },
  { id: 'l2', origem: 'bus_b2_t1', destino: 'borne_terra_m1', tipo: 'terra' as const, secaoMm2: 1.5 },
];

type Ctx = ReturnType<typeof makeEnv>;

function garanteFamilia(ctx: Ctx, familiaId: string): Familia {
  const existente = ctx.store.project.componentFamilies?.[familiaId];
  if (existente) return existente;
  const f = familiaDaBiblioteca(familiaId);
  if (!f) throw new Error(`família ausente: ${familiaId}`);
  ctx.store.exec({ type: 'upsertFamily', family: structuredClone(f) });
  return f;
}

function novo(contexto: Ctx, id: string, familiaId: string, tipoId: string | null, x: number, y: number, extra: Partial<Component> = {}): void {
  garanteFamilia(contexto, familiaId);
  contexto.store.exec({
    type: 'addComponent',
    component: { id, kind: 'component', familyId: familiaId, typeId: tipoId, levelId: 'lv_0', x, y, z: 0, rotation: 0, mirrored: false, mark: id, ...extra },
  });
}

const comp = (p: Project, id: string): Component => {
  const c = p.elements[id];
  if (!isComponent(c)) throw new Error(`não é componente: ${id}`);
  return c;
};
const componentes = (p: Project): Component[] => Object.values(p.elements).filter(isComponent);
function zera(): void {
  espiao.corposDoNivel = 0; espiao.pegadas = 0; espiao.caixasLocais = 0; espiao.caixas = 0; espiao.resolucoes = 0; espiao.malhas = 0; espiao.resolvidos = [];
}
const VALORES = { modulosDIN: 54, montagem: 'embutir', anguloPorta: 60, anguloEspelho: 45, ladoDobradica: 'esquerda', ladoEspelho: 'lateral' } as const;

function cenario(): { ctx: Ctx; ids: string[] } {
  const p = createEmptyProject('quadro-trilhos-barramentos-grande');
  const familias: Record<string, Familia> = {};
  for (const id of [ID_QUADRO_ELETRICO, 'fam_caixa_4x2', 'fam_luminaria_plafon_redondo']) familias[id] = structuredClone(familiaDaBiblioteca(id)!);
  p.componentFamilies = familias;
  p.levels.push(makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3.2 }));
  let order = 1;
  const ids: string[] = [];
  for (let i = 0; i < 100; i++) {
    const id = `q${i}`;
    p.elements[id] = {
      id, kind: 'component', familyId: ID_QUADRO_ELETRICO, typeId: 'dn20', levelId: 'lv_0', order: order++,
      x: (i % 20) * 2 + 1, y: Math.floor(i / 20) * 2 + 1, z: 0, rotation: 0, mirrored: false, mark: id,
      modulos: structuredClone(MODULOS_54), trilhosQuadro: structuredClone(TRILHOS_54), barramentosQuadro: structuredClone(BARRAS), ligacoesQuadro: structuredClone(LIGACOES),
      values: i === 0 ? { ...VALORES } : { ...VALORES, anguloPorta: 0, anguloEspelho: 0 },
    };
    ids.push(id);
  }
  for (let k = 0; k < 20; k++) {
    const id = `c${k}`;
    p.elements[id] = {
      id, kind: 'component', familyId: 'fam_caixa_4x2', typeId: null, levelId: 'lv_0', order: order++,
      x: 45 + (k % 10) * 2, y: 45 + Math.floor(k / 10) * 2, z: 0, rotation: 0, mirrored: false, mark: id,
    };
  }
  return { ctx: makeEnv(new ProjectStore(p)), ids };
}

describe('fluidez dos trilhos e barramentos em cenário de 100 quadros de 54 módulos', () => {
  it('selecionar, ativar/desativar, mover, editar barramento/trilho ou inserir não recalcula os outros', () => {
    const { ctx, ids } = cenario();
    const alvo = 'q0';
    const alvoC = comp(ctx.store.project, alvo);
    ctx.env.setSelection([alvo]);
    const select = tool('select', ctx.env);
    for (let k = 0; k < 5; k++) select.move(P(alvoC.x + (k % 5) * 0.01, alvoC.y));
    select.move(P(alvoC.x, alvoC.y));
    zera();
    const tSel = performance.now();
    for (let k = 0; k < 20; k++) select.move(P(alvoC.x + (k % 5) * 0.01, alvoC.y));
    expect(espiao.pegadas).toBe(0);
    expect(espiao.caixasLocais).toBe(0);
    expect(new Set(espiao.resolvidos)).toEqual(new Set([alvo]));
    expect(performance.now() - tSel).toBeLessThan(4000);

    ctx.env.setSelection([alvo]);
    zera();
    for (const id of ['move', 'copy', 'rotate', 'mirror', 'array', 'align'] as const) {
      const t = tool(id, ctx.env);
      t.start();
      t.cancel?.();
    }
    expect(espiao.pegadas).toBe(0);
    expect(espiao.caixas).toBe(0);
    expect(espiao.caixasLocais).toBe(0);
    expect(espiao.resolvidos).toEqual([]);

    const referencias = new Map(ids.map((id) => [id, resolverComponente(ctx.store.project, comp(ctx.store.project, id))]));
    zera();
    const tMove = performance.now();
    const mover = tool('move', ctx.env);
    clickAt(mover, alvoC.x, alvoC.y);
    clickAt(mover, alvoC.x + 0.5, alvoC.y + 0.5);
    const msMove = performance.now() - tMove;
    const movido = comp(ctx.store.project, alvo);
    expect(movido.x).toBeCloseTo(alvoC.x + 0.5, 6);
    expect(movido.trilhosQuadro).toHaveLength(5);
    expect(movido.barramentosQuadro).toHaveLength(3);
    expect(movido.ligacoesQuadro).toHaveLength(2);
    expect(espiao.resolvidos.filter((id) => id !== alvo)).toEqual([]);
    for (const id of ids.slice(1)) expect(resolverComponente(ctx.store.project, comp(ctx.store.project, id))).toBe(referencias.get(id));
    expect(msMove).toBeLessThan(6000);
    ctx.store.undo();

    // Editar barramento e trilho do alvo (comandos) não resolve os outros quadros.
    zera();
    ctx.store.exec({ type: 'setBarramentosQuadro', quadroId: alvo, barramentos: movido.barramentosQuadro!.map((b) => (b.id === 'b1' ? { ...b, terminais: 16 } : b)) });
    expect(comp(ctx.store.project, alvo).barramentosQuadro!.find((b) => b.id === 'b1')!.terminais).toBe(16);
    expect(espiao.resolvidos.filter((id) => id !== alvo)).toEqual([]);
    ctx.store.undo();
    zera();
    ctx.store.exec({ type: 'setTrilhosQuadro', quadroId: alvo, trilhos: movido.trilhosQuadro!.map((t) => (t.id === 't1' ? { ...t, z: 590 } : t)) });
    expect(comp(ctx.store.project, alvo).trilhosQuadro!.find((t) => t.id === 't1')!.z).toBe(590);
    expect(espiao.resolvidos.filter((id) => id !== alvo)).toEqual([]);
    ctx.store.undo();

    const antesInserir = new Map(ids.map((id) => [id, comp(ctx.store.project, id)]));
    zera();
    novo(ctx, 'qNovo', ID_QUADRO_ELETRICO, 'dn20', 80, 80, {
      modulos: MODULOS_54, trilhosQuadro: TRILHOS_54, barramentosQuadro: BARRAS, ligacoesQuadro: LIGACOES, values: { ...VALORES },
    });
    expect(comp(ctx.store.project, 'qNovo')).toMatchObject({ x: 80, y: 80 });
    expect(comp(ctx.store.project, 'qNovo').barramentosQuadro).toHaveLength(3);
    for (const id of ids) expect(comp(ctx.store.project, id)).toBe(antesInserir.get(id));
    expect(espiao.resolvidos.filter((id) => ids.includes(id))).toEqual([]);
    ctx.store.undo();

    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] quadro-trilhos-barramentos 100 quadros (54 módulos): seleção ${(performance.now() - tSel).toFixed(1)} ms, mover ${msMove.toFixed(1)} ms`);
    expect(ids).toHaveLength(100);
  }, 90_000);

  it('cada ferramenta do Modificar altera só o alvo, preserva trilhos/barramentos e não recalcula os outros', () => {
    const { ctx, ids } = cenario();
    const s = ctx.store;
    s.exec({ type: 'addWall', wall: makeWall({ id: 'wAlt', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: -1, y: 3 }, b: { x: 120, y: 3 } }) as Wall });
    const alvo = 'q0';
    const alvoC = comp(s.project, alvo);
    const select = tool('select', ctx.env);
    select.move(P(alvoC.x, alvoC.y));
    select.move(P(alvoC.x + 0.2, alvoC.y + 0.1));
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
    const conferirInterior = (id: string): void => {
      const c = comp(s.project, id);
      expect(c.trilhosQuadro).toEqual(TRILHOS_54);
      expect(c.barramentosQuadro).toEqual(BARRAS);
      expect(c.ligacoesQuadro).toEqual(LIGACOES);
      expect(c.modulos).toHaveLength(54);
    };

    ctx.env.setSelection([alvo]);
    let r = medir('mover', () => { const t = tool('move', ctx.env); clickAt(t, x0, y0); clickAt(t, x0 + 0.5, y0 + 0.5); });
    expect(r.alvoMudou).toBe(true);
    expect(r.novos).toEqual([]);
    conferirInterior(alvo);
    s.undo();

    ctx.env.setSelection([alvo]);
    r = medir('copiar', () => { const t = tool('copy', ctx.env); clickAt(t, x0, y0); clickAt(t, x0 + 2, y0); });
    expect(r.novos).toHaveLength(1);
    conferirInterior(r.novos[0]!);
    s.undo();

    ctx.env.setSelection([alvo]);
    r = medir('rotacionar', () => { const t = tool('rotate', ctx.env); clickAt(t, 0, 0); clickAt(t, 1, 0); expect(t.type?.('90')).toBe(true); });
    expect(r.alvoMudou).toBe(true);
    expect(r.novos).toEqual([]);
    conferirInterior(alvo);
    s.undo();

    ctx.env.setSelection([alvo]);
    r = medir('espelhar', () => { const t = tool('mirror', ctx.env); clickAt(t, 0, 0); clickAt(t, 0, 1); });
    expect(r.alvoMudou).toBe(true);
    expect(r.novos).toEqual([]);
    conferirInterior(alvo);
    s.undo();

    ctx.env.setSelection([alvo]);
    ctx.options.arrayKind = 'linear';
    ctx.options.arrayCount = 3;
    r = medir('matriz', () => { const t = tool('array', ctx.env); clickAt(t, x0, y0); clickAt(t, x0 + 2, y0); });
    expect(r.novos).toHaveLength(2);
    for (const id of r.novos) conferirInterior(id);
    s.undo();

    ctx.env.setSelection([alvo]);
    ctx.env.options().alignPrefer = 'eixos';
    r = medir('alinhar', () => { const t = tool('align', ctx.env); clickAt(t, 20, 3); clickAt(t, x0, y0); });
    expect(r.alvoMudou).toBe(true);
    expect(r.novos).toEqual([]);
    expect(comp(s.project, alvo).y).toBeCloseTo(3, 6);
    conferirInterior(alvo);
    s.undo();

    const clip = clipboardFrom(s.project, [alvo])!;
    expect(copyableIds(s.project, [alvo])).toEqual([alvo]);
    expect(clip.components?.[0]?.barramentosQuadro).toHaveLength(3);
    expect(clip.components?.[0]?.barramentosQuadro).toEqual(BARRAS);
    expect(clip.components?.[0]?.trilhosQuadro).toEqual(TRILHOS_54);
    setPasteClip(clip);
    r = medir('colar', () => { const t = tool('paste', ctx.env); t.move(P(80, 60)); t.click(P(80, 60)); });
    expect(r.novos).toHaveLength(1);
    conferirInterior(r.novos[0]!);
    s.undo();

    r = medir('colar alinhado', () => {
      const alinhado = pasteAlignedCommand(s.project, clip, 'lv_0')!;
      s.exec(alinhado.command);
    });
    expect(r.novos).toHaveLength(1);
    conferirInterior(r.novos[0]!);
    s.undo();

    r = medir('colar em níveis', () => {
      const multi = pasteAlignedToLevelsCommand(s.project, clip, ['lv_1'])!;
      expect(multi.componentIds?.lv_1).toHaveLength(1);
      s.exec(multi.command);
    });
    expect(r.novos).toHaveLength(1);
    const noNivel = componentes(s.project).find((c) => c.levelId === 'lv_1')!;
    expect(noNivel.barramentosQuadro).toEqual(BARRAS);
    expect(noNivel.trilhosQuadro).toEqual(TRILHOS_54);
    s.undo();

    r = medir('excluir', () => s.exec({ type: 'deleteElements', ids: [alvo] }));
    expect(r.novos).toEqual([]);
    expect(s.project.elements[alvo]).toBeUndefined();
    s.undo();
    expect(isComponent(s.project.elements[alvo])).toBe(true);
    conferirInterior(alvo);

    for (const id of ids.slice(1)) expect(resolverComponente(s.project, comp(s.project, id))).toBe(referencias.get(id));
    for (const [nome, ms] of tempos) expect(ms, nome).toBeLessThan(4000);
    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] Modificar quadro-trilhos-barramentos em cenário de 100 quadros: ${tempos.map(([n, ms]) => `${n} ${ms.toFixed(1)} ms`).join(', ')}`);
  }, 90_000);
});
