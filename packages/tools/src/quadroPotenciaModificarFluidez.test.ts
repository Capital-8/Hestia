import { describe, expect, it, vi } from 'vitest';
import {
  ID_QUADRO_ELETRICO,
  ProjectStore,
  createEmptyProject,
  familiaDaBiblioteca,
  isComponent,
  makeLevel,
  type Component,
  type Familia,
  type ModuloQuadro,
  type Project,
  type Wall,
  makeWall,
} from '@hestia/model';
import { resolverComponente } from '@hestia/engine';
import { clipboardFrom, copyableIds, pasteAlignedCommand } from './clipboard.ts';
import { pasteAlignedToLevelsCommand } from './pasteLevels/command.ts';
import { setPasteClip } from './pasteTool.ts';
import { clickAt, makeEnv, P, tool } from './testEnv.ts';

const espiao = vi.hoisted(() => ({ pegadas: 0, caixasLocais: 0, caixas: 0, resolucoes: 0, resolvidos: [] as string[] }));
vi.mock('@hestia/engine', async (orig) => {
  const m = await orig<typeof import('@hestia/engine')>();
  return {
    ...m,
    pegadaDoComponente: (...a: Parameters<typeof m.pegadaDoComponente>) => { espiao.pegadas++; return m.pegadaDoComponente(...a); },
    caixaLocalDoComponente: (...a: Parameters<typeof m.caixaLocalDoComponente>) => { espiao.caixasLocais++; return m.caixaLocalDoComponente(...a); },
    caixaDoComponente: (...a: Parameters<typeof m.caixaDoComponente>) => { espiao.caixas++; return m.caixaDoComponente(...a); },
    resolverComponente: (...a: Parameters<typeof m.resolverComponente>) => {
      espiao.resolucoes++;
      const c = a[1] as { id?: string } | undefined;
      if (typeof c?.id === 'string') espiao.resolvidos.push(c.id);
      return m.resolverComponente(...a);
    },
  };
});

/*
 * Fluidez do quadro com os módulos novos do catálogo de potência (ficha elet-disjuntores-potencia): cenário de 120
 * quadros (100 com módulos novos + 20 caixas) e 36 posições DIN. Selecionar, ativar/desativar e cada ferramenta do
 * Modificar alteram só o alvo, preservam os campos novos (posição/dimensões de potência, capacidade, carcaça, cor,
 * fusível) e não recalculam os outros quadros; teto de tempo folgado e números medidos no console.
 */

const MODULOS: ModuloQuadro[] = [
  { id: 'cc', tipo: 'CAIXA_MOLDADA', polos: 4, corrente: 250, curva: 'C', ligado: true, fase: 'R', rotulo: 'Geral',
    capacidadeInterrupcaoKa: 36, tamanhoCarcaca: 'media', dimensoesPotenciaMm: { larguraMm: 108, alturaMm: 165, profundidadeMm: 85 },
    posicaoPotenciaMm: { x: 450, z: 20 } },
  { id: 'm4', tipo: '4P', polos: 4, corrente: 63, curva: 'B', ligado: true, fase: 'R', rotulo: 'C1' },
  { id: 'm1n', tipo: '1P_N', polos: 2, corrente: 20, curva: 'C', ligado: true, fase: 'S', rotulo: 'C2' },
  { id: 'alto', tipo: 'DIN_ALTO', polos: 3, corrente: 100, curva: 'D', ligado: false, fase: 'T', rotulo: 'C3', capacidadeInterrupcaoKa: 10 },
  { id: 'gm', tipo: 'GUARDA_MOTOR', polos: 3, corrente: 16, curva: 'C', ligado: true, fase: 'R', rotulo: 'M1', capacidadeInterrupcaoKa: 10 },
  { id: 'fus', tipo: 'FUSIVEL', polos: 1, corrente: 63, curva: 'C', ligado: true, fusivel: '14x51', rotulo: 'F1' },
  { id: 'med', tipo: 'MEDIDOR', polos: 4, corrente: 60, curva: 'C', ligado: true, rotulo: 'Energia' },
  { id: 'tmp', tipo: 'TEMPORIZADOR', polos: 2, corrente: 10, curva: 'C', ligado: true, rotulo: 'T1' },
  { id: 'sig', tipo: 'SINALIZADOR', polos: 1, corrente: 2, curva: 'C', ligado: true, cor: 'amarelo', rotulo: 'S1' },
  { id: 'volt', tipo: 'VOLTIMETRO', polos: 4, corrente: 1, curva: 'C', ligado: true, rotulo: 'V' },
  { id: 'amp', tipo: 'AMPERIMETRO', polos: 4, corrente: 5, curva: 'C', ligado: true, rotulo: 'A' },
  { id: 'rff', tipo: 'RELE_FALTA_FASE', polos: 3, corrente: 10, curva: 'C', ligado: true, rotulo: 'Falta fase' },
  { id: 'bp', tipo: 'BORNE_PASSAGEM', polos: 1, corrente: 32, curva: 'C', ligado: true, cor: 'terra', rotulo: 'PE' },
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
    component: {
      id, kind: 'component', familyId: familiaId, typeId: tipoId, levelId: 'lv_0',
      x, y, z: 0, rotation: 0, mirrored: false, mark: id, ...extra,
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
  espiao.pegadas = 0;
  espiao.caixasLocais = 0;
  espiao.caixas = 0;
  espiao.resolucoes = 0;
  espiao.resolvidos = [];
}

const VALORES = { modulosDIN: 36, montagem: 'embutir', L: 600, A: 520, P: 120, anguloPorta: 60, anguloEspelho: 45, ladoDobradica: 'esquerda', ladoEspelho: 'lateral' } as const;

function cenario(): { ctx: Ctx; ids: string[] } {
  const p = createEmptyProject('quadro-potencia-grande');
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
      modulos: MODULOS,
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

describe('fluidez do quadro com módulos novos de potência (120 quadros no cenário)', () => {
  it('selecionar, ativar/desativar e mover não recalcula os outros quadros', () => {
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
    const msSel = performance.now() - tSel;
    expect(espiao.pegadas).toBe(0);
    expect(espiao.caixasLocais).toBe(0);
    expect(new Set(espiao.resolvidos)).toEqual(new Set([alvo]));
    expect(msSel).toBeLessThan(4000);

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
    expect(comp(ctx.store.project, alvo).x).toBeCloseTo(alvoC.x + 0.5, 6);
    expect(comp(ctx.store.project, alvo).modulos).toHaveLength(MODULOS.length);
    expect(comp(ctx.store.project, alvo).modulos![0]).toMatchObject({ tipo: 'CAIXA_MOLDADA', posicaoPotenciaMm: { x: 450, z: 20 }, capacidadeInterrupcaoKa: 36, tamanhoCarcaca: 'media' });
    expect(new Set(espiao.resolvidos).has('q1')).toBe(false);
    for (const id of ids.slice(1)) expect(resolverComponente(ctx.store.project, comp(ctx.store.project, id))).toBe(referencias.get(id));
    expect(msMove).toBeLessThan(6000);
    ctx.store.undo();

    zera();
    ctx.store.exec({ type: 'updateModuloQuadro', quadroId: alvo, moduloId: 'cc', patch: { posicaoPotenciaMm: { x: 460, z: 20 }, capacidadeInterrupcaoKa: 50 } });
    expect(comp(ctx.store.project, alvo).modulos![0]).toMatchObject({ posicaoPotenciaMm: { x: 460, z: 20 }, capacidadeInterrupcaoKa: 50 });
    expect(espiao.resolvidos.filter((id) => id !== alvo)).toEqual([]);
    ctx.store.undo();
    expect(comp(ctx.store.project, alvo).modulos![0]).toMatchObject({ posicaoPotenciaMm: { x: 450, z: 20 }, capacidadeInterrupcaoKa: 36 });

    const antesInserir = new Map(ids.map((id) => [id, comp(ctx.store.project, id)]));
    zera();
    novo(ctx, 'qNovo', ID_QUADRO_ELETRICO, 'dn20', 80, 80, { modulos: MODULOS, values: { ...VALORES } });
    expect(comp(ctx.store.project, 'qNovo')).toMatchObject({ x: 80, y: 80 });
    for (const id of ids) expect(comp(ctx.store.project, id)).toBe(antesInserir.get(id));
    expect(espiao.resolvidos.filter((id) => ids.includes(id))).toEqual([]);
    ctx.store.undo();

    console.log(`[fluidez] quadro-potencia 120 quadros: seleção ${msSel.toFixed(1)} ms, mover ${msMove.toFixed(1)} ms`);
    expect(ids).toHaveLength(100);
  }, 90_000);

  it('cada ferramenta do Modificar preserva os campos dos módulos novos e não recalcula os outros', () => {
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
    const conferirAlvo = (): void => {
      const mods = comp(s.project, alvo).modulos!;
      expect(mods).toHaveLength(MODULOS.length);
      expect(mods[0]).toMatchObject({
        tipo: 'CAIXA_MOLDADA', polos: 4, corrente: 250, curva: 'C', fase: 'R', rotulo: 'Geral',
        capacidadeInterrupcaoKa: 36, tamanhoCarcaca: 'media', dimensoesPotenciaMm: { larguraMm: 108, alturaMm: 165, profundidadeMm: 85 },
        posicaoPotenciaMm: { x: 450, z: 20 },
      });
      expect(mods.find((m) => m.id === 'fus')).toMatchObject({ tipo: 'FUSIVEL', fusivel: '14x51' });
      expect(mods.find((m) => m.id === 'sig')).toMatchObject({ tipo: 'SINALIZADOR', cor: 'amarelo' });
      expect(mods.find((m) => m.id === 'bp')).toMatchObject({ tipo: 'BORNE_PASSAGEM', cor: 'terra' });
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
    expect(comp(s.project, r.novos[0]!).modulos![0]).toMatchObject({ tipo: 'CAIXA_MOLDADA', posicaoPotenciaMm: { x: 450, z: 20 } });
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
    for (const id of r.novos) expect(comp(s.project, id).modulos![0]).toMatchObject({ tipo: 'CAIXA_MOLDADA', posicaoPotenciaMm: { x: 450, z: 20 } });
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
    expect(clip.components?.[0]?.modulos).toHaveLength(MODULOS.length);
    setPasteClip(clip);
    r = medir('colar', () => { const t = tool('paste', ctx.env); t.move(P(80, 60)); t.click(P(80, 60)); });
    expect(r.novos).toHaveLength(1);
    expect(comp(s.project, r.novos[0]!).modulos![0]).toMatchObject({ tipo: 'CAIXA_MOLDADA', capacidadeInterrupcaoKa: 36, posicaoPotenciaMm: { x: 450, z: 20 } });
    s.undo();

    r = medir('colar alinhado', () => {
      const alinhado = pasteAlignedCommand(s.project, clip, 'lv_0')!;
      s.exec(alinhado.command);
    });
    expect(r.novos).toHaveLength(1);
    expect(comp(s.project, r.novos[0]!).modulos).toHaveLength(MODULOS.length);
    s.undo();

    r = medir('colar em níveis', () => {
      const multi = pasteAlignedToLevelsCommand(s.project, clip, ['lv_1'])!;
      expect(multi.componentIds?.lv_1).toHaveLength(1);
      s.exec(multi.command);
    });
    expect(r.novos).toHaveLength(1);
    const noNivel = componentes(s.project).find((c) => c.levelId === 'lv_1')!;
    expect(noNivel.modulos).toHaveLength(MODULOS.length);
    expect(noNivel.modulos![0]).toMatchObject({ tipo: 'CAIXA_MOLDADA', capacidadeInterrupcaoKa: 36, posicaoPotenciaMm: { x: 450, z: 20 } });
    s.undo();

    r = medir('excluir', () => s.exec({ type: 'deleteElements', ids: [alvo] }));
    expect(r.novos).toEqual([]);
    expect(s.project.elements[alvo]).toBeUndefined();
    s.undo();
    expect(isComponent(s.project.elements[alvo])).toBe(true);
    conferirAlvo();

    for (const id of ids.slice(1)) expect(resolverComponente(s.project, comp(s.project, id))).toBe(referencias.get(id));
    for (const [nome, ms] of tempos) expect(ms, nome).toBeLessThan(4000);
    console.log(`[fluidez] Modificar quadro-potencia em 120 quadros: ${tempos.map(([n, ms]) => `${n} ${ms.toFixed(1)} ms`).join(', ')}`);
  }, 90_000);
});
