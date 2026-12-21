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
 * Fluidez dos bornes reais e da fiação do quadro em cenário grande (ficha elet-quadro-bornes-corretos): 100 quadros
 * com módulos variados (geral, DPS, DR, disjuntores mono/bi/tri, contator, relé, medidor), trilhos, barramentos e
 * ligações pelos bornes nomeados. Selecionar, ativar/desativar e TODAS as ferramentas do Modificar alteram só o alvo,
 * preservam bornes/ligações e não recalculam os outros 99 quadros; teto de tempo folgado e números medidos no console.
 */

const MODULOS: ModuloQuadro[] = [
  { id: 'm1', tipo: 'GERAL', polos: 3, corrente: 63, curva: 'C', ligado: true, fase: 'R', rotulo: 'Geral', trilho: 1, slot: 0 },
  { id: 'm2', tipo: 'DPS', polos: 2, corrente: 20, curva: 'C', ligado: true, rotulo: 'DPS', trilho: 1, slot: 3 },
  { id: 'm3', tipo: 'DR4P', polos: 4, corrente: 40, curva: 'C', ligado: true, rotulo: 'DR', trilho: 1, slot: 5 },
  { id: 'm4', tipo: '1P', polos: 1, corrente: 16, curva: 'B', ligado: true, fase: 'R', rotulo: 'C1', trilho: 1, slot: 9, circuitoId: 'c1' },
  { id: 'm5', tipo: '2P', polos: 2, corrente: 25, curva: 'C', ligado: true, fase: 'S', rotulo: 'C2', trilho: 1, slot: 10 },
  { id: 'm6', tipo: '3P', polos: 3, corrente: 32, curva: 'C', ligado: true, fase: 'R', rotulo: 'C3', trilho: 1, slot: 12 },
  { id: 'm7', tipo: 'CONTATOR', polos: 3, corrente: 32, curva: 'C', ligado: true, rotulo: 'Contator', trilho: 2, slot: 0 },
  { id: 'm8', tipo: 'RELE_IMPULSO', polos: 2, corrente: 16, curva: 'C', ligado: true, rotulo: 'Relé', trilho: 2, slot: 3 },
  { id: 'm9', tipo: 'MEDIDOR', polos: 6, corrente: 60, curva: 'C', ligado: true, rotulo: 'Medidor', trilho: 2, slot: 5 },
  { id: 'm10', tipo: '1P_N', polos: 2, corrente: 20, curva: 'C', ligado: true, fase: 'T', rotulo: 'C4', trilho: 2, slot: 11 },
];
const TRILHOS: TrilhoQuadro[] = [
  { id: 't1', z: 390, recuoEsquerdo: 43, recuoDireito: 43, comprimentoModulos: 18, tipo: 'din35', rotulo: '' },
  { id: 't2', z: 260, recuoEsquerdo: 43, recuoDireito: 43, comprimentoModulos: 18, tipo: 'din35', rotulo: '' },
];
const BARRAS: BarramentoQuadro[] = [
  { id: 'b1', funcao: 'neutro', terminais: 12, montagem: 'fundo', lado: 'base', xMm: 80, zMm: 27, distanciaMm: 20, rotacao: 0, rotulo: '' },
  { id: 'b2', funcao: 'terra', terminais: 12, montagem: 'fundo', lado: 'base', xMm: 250, zMm: 27, distanciaMm: 20, rotacao: 0, rotulo: '' },
];
const LIGACOES = [
  { id: 'l1', origem: 'entrada_geral', destino: 'borne_entrada_m1', tipo: 'fase' as const, secaoMm2: 10 },
  { id: 'l2', origem: 'borne_saida_m4', destino: 'circuito_c1_m4_T1', tipo: 'fase' as const, secaoMm2: 2.5 },
  { id: 'l3', origem: 'bus_b1_t1', destino: 'borne_neutro_m4', tipo: 'neutro' as const, secaoMm2: 2.5 },
  { id: 'l4', origem: 'bus_b2_t1', destino: 'borne_terra_m4', tipo: 'terra' as const, secaoMm2: 2.5 },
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
  espiao.corposDoNivel = 0;
  espiao.pegadas = 0;
  espiao.caixasLocais = 0;
  espiao.caixas = 0;
  espiao.resolucoes = 0;
  espiao.malhas = 0;
  espiao.resolvidos = [];
}

const VALORES = { modulosDIN: 54, montagem: 'embutir', anguloPorta: 60, anguloEspelho: 45, ladoDobradica: 'esquerda', ladoEspelho: 'lateral' } as const;

function cenario(): { ctx: Ctx; ids: string[] } {
  const p = createEmptyProject('quadro-bornes-grande');
  const familias: Record<string, Familia> = {};
  for (const id of [ID_QUADRO_ELETRICO, 'fam_caixa_4x2']) familias[id] = structuredClone(familiaDaBiblioteca(id)!);
  p.componentFamilies = familias;
  p.levels.push(makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3.2 }));
  let order = 1;
  const ids: string[] = [];
  for (let i = 0; i < 100; i++) {
    const id = `q${i}`;
    p.elements[id] = {
      id, kind: 'component', familyId: ID_QUADRO_ELETRICO, typeId: 'dn20', levelId: 'lv_0', order: order++,
      x: (i % 20) * 2 + 1, y: Math.floor(i / 20) * 2 + 1, z: 0, rotation: 0, mirrored: false, mark: id,
      modulos: structuredClone(MODULOS), trilhosQuadro: structuredClone(TRILHOS), barramentosQuadro: structuredClone(BARRAS), ligacoesQuadro: structuredClone(LIGACOES),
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

describe('fluidez dos bornes e fiação do quadro (100 quadros de 54 DIN com módulos variados)', () => {
  it('selecionar, ativar/desativar, mover, inserir módulo/quadro não recalcula os outros', () => {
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
    expect(movido.modulos).toEqual(MODULOS);
    expect(movido.ligacoesQuadro).toEqual(LIGACOES);
    expect(espiao.resolvidos.filter((id) => id !== alvo)).toEqual([]);
    for (const id of ids.slice(1)) expect(resolverComponente(ctx.store.project, comp(ctx.store.project, id))).toBe(referencias.get(id));
    expect(msMove).toBeLessThan(6000);
    ctx.store.undo();

    zera();
    ctx.store.exec({ type: 'updateModuloQuadro', quadroId: alvo, moduloId: 'm4', patch: { curva: 'C', ligado: false } });
    expect(comp(ctx.store.project, alvo).modulos!.find((m) => m.id === 'm4')).toMatchObject({ curva: 'C', ligado: false });
    expect(espiao.resolvidos.filter((id) => id !== alvo)).toEqual([]);
    ctx.store.undo();
    expect(comp(ctx.store.project, alvo).modulos!.find((m) => m.id === 'm4')).toMatchObject({ curva: 'B', ligado: true });

    const antesInserir = new Map(ids.map((id) => [id, comp(ctx.store.project, id)]));
    zera();
    novo(ctx, 'qNovo', ID_QUADRO_ELETRICO, 'dn20', 80, 80, {
      modulos: MODULOS, trilhosQuadro: TRILHOS, barramentosQuadro: BARRAS, ligacoesQuadro: LIGACOES, values: { ...VALORES },
    });
    expect(comp(ctx.store.project, 'qNovo')).toMatchObject({ x: 80, y: 80 });
    expect(comp(ctx.store.project, 'qNovo').ligacoesQuadro).toEqual(LIGACOES);
    for (const id of ids) expect(comp(ctx.store.project, id)).toBe(antesInserir.get(id));
    expect(espiao.resolvidos.filter((id) => ids.includes(id))).toEqual([]);
    ctx.store.undo();

    console.log(`[fluidez] bornes/quadro 100 quadros: seleção ${(performance.now() - tSel).toFixed(1)} ms, mover ${msMove.toFixed(1)} ms`);
    expect(ids).toHaveLength(100);
  }, 90_000);

  it('cada ferramenta do Modificar altera só o alvo, preserva bornes/trilhos/barramentos/ligações e não recalcula os outros', () => {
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
    const conferirAlvo = (id = alvo): void => {
      const c = comp(s.project, id);
      expect(c.modulos).toEqual(MODULOS);
      expect(c.trilhosQuadro).toEqual(TRILHOS);
      expect(c.barramentosQuadro).toEqual(BARRAS);
      expect(c.ligacoesQuadro).toEqual(LIGACOES);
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
    conferirAlvo(r.novos[0]!);
    s.undo();

    ctx.env.setSelection([alvo]);
    r = medir('rotacionar', () => { const t = tool('rotate', ctx.env); clickAt(t, 0, 0); clickAt(t, 1, 0); expect(t.type?.('90')).toBe(true); });
    expect(r.alvoMudou).toBe(true);
    expect(r.novos).toEqual([]);
    conferirAlvo();
    s.undo();

    ctx.env.setSelection([alvo]);
    r = medir('espelhar', () => { const t = tool('mirror', ctx.env); clickAt(t, 0, 0); clickAt(t, 0, 1); });
    expect(r.alvoMudou).toBe(true);
    expect(r.novos).toEqual([]);
    conferirAlvo();
    s.undo();

    ctx.env.setSelection([alvo]);
    ctx.options.arrayKind = 'linear';
    ctx.options.arrayCount = 3;
    r = medir('matriz', () => { const t = tool('array', ctx.env); clickAt(t, x0, y0); clickAt(t, x0 + 2, y0); });
    expect(r.novos).toHaveLength(2);
    for (const id of r.novos) conferirAlvo(id);
    s.undo();

    ctx.env.setSelection([alvo]);
    ctx.env.options().alignPrefer = 'eixos';
    r = medir('alinhar', () => { const t = tool('align', ctx.env); clickAt(t, 20, 3); clickAt(t, x0, y0); });
    expect(r.alvoMudou).toBe(true);
    expect(r.novos).toEqual([]);
    expect(comp(s.project, alvo).y).toBeCloseTo(3, 6);
    conferirAlvo();
    s.undo();

    const clip = clipboardFrom(s.project, [alvo])!;
    expect(copyableIds(s.project, [alvo])).toEqual([alvo]);
    expect(clip.components?.[0]?.ligacoesQuadro).toEqual(LIGACOES);
    expect(clip.components?.[0]?.barramentosQuadro).toEqual(BARRAS);
    expect(clip.components?.[0]?.trilhosQuadro).toEqual(TRILHOS);
    setPasteClip(clip);
    r = medir('colar', () => { const t = tool('paste', ctx.env); t.move(P(80, 60)); t.click(P(80, 60)); });
    expect(r.novos).toHaveLength(1);
    conferirAlvo(r.novos[0]!);
    s.undo();

    r = medir('colar alinhado', () => {
      const alinhado = pasteAlignedCommand(s.project, clip, 'lv_0')!;
      s.exec(alinhado.command);
    });
    expect(r.novos).toHaveLength(1);
    conferirAlvo(r.novos[0]!);
    s.undo();

    r = medir('colar em níveis', () => {
      const multi = pasteAlignedToLevelsCommand(s.project, clip, ['lv_1'])!;
      expect(multi.componentIds?.lv_1).toHaveLength(1);
      s.exec(multi.command);
    });
    expect(r.novos).toHaveLength(1);
    const noNivel = componentes(s.project).find((c) => c.levelId === 'lv_1')!;
    expect(noNivel.ligacoesQuadro).toEqual(LIGACOES);
    expect(noNivel.barramentosQuadro).toEqual(BARRAS);
    expect(noNivel.trilhosQuadro).toEqual(TRILHOS);
    s.undo();

    r = medir('excluir', () => s.exec({ type: 'deleteElements', ids: [alvo] }));
    expect(r.novos).toEqual([]);
    expect(s.project.elements[alvo]).toBeUndefined();
    s.undo();
    expect(isComponent(s.project.elements[alvo])).toBe(true);
    conferirAlvo();

    for (const id of ids.slice(1)) expect(resolverComponente(s.project, comp(s.project, id))).toBe(referencias.get(id));
    for (const [nome, ms] of tempos) expect(ms, nome).toBeLessThan(4000);
    console.log(`[fluidez] Modificar bornes/quadro em 100 quadros: ${tempos.map(([n, ms]) => `${n} ${ms.toFixed(1)} ms`).join(', ')}`);
  }, 90_000);
});
