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
} from '@hestia/model';
import { resolverComponente } from '@hestia/engine';
import { clipboardFrom, copyableIds, pasteAlignedCommand } from './clipboard.ts';
import { pasteAlignedToLevelsCommand } from './pasteLevels/command.ts';
import { setPasteClip } from './pasteTool.ts';
import { clickAt, makeEnv, P, tool } from './testEnv.ts';

const espiao = vi.hoisted(() => ({ corposDoNivel: 0, pegadas: 0, caixasLocais: 0 }));
vi.mock('@hestia/engine', async (orig) => {
  const m = await orig<typeof import('@hestia/engine')>();
  return {
    ...m,
    corposDoNivel: (...a: Parameters<typeof m.corposDoNivel>) => {
      espiao.corposDoNivel++;
      return m.corposDoNivel(...a);
    },
    pegadaDoComponente: (...a: Parameters<typeof m.pegadaDoComponente>) => {
      espiao.pegadas++;
      return m.pegadaDoComponente(...a);
    },
    caixaLocalDoComponente: (...a: Parameters<typeof m.caixaLocalDoComponente>) => {
      espiao.caixasLocais++;
      return m.caixaLocalDoComponente(...a);
    },
  };
});

const NOVOS = [
  ['abrigo de gás', 'fam_inc_abrigo_gas', 'gas2'],
  ['ventilação permanente', 'fam_inc_ventilacao_permanente', 'par'],
  ['suporte de extintor', 'fam_inc_suporte_extintor', 'parede'],
] as const;

type Ctx = ReturnType<typeof makeEnv>;

function garanteFamilia(ctx: Ctx, familiaId: string): Familia {
  const existente = ctx.store.project.componentFamilies?.[familiaId];
  if (existente) return existente;
  const f = familiaDaBiblioteca(familiaId);
  if (!f) throw new Error(`família ausente: ${familiaId}`);
  ctx.store.exec({ type: 'upsertFamily', family: structuredClone(f) });
  return f;
}

function novo(ctx: Ctx, id: string, familiaId: string, tipoId: string | null, x: number, y: number, levelId = 'lv_0'): void {
  garanteFamilia(ctx, familiaId);
  ctx.store.exec({
    type: 'addComponent',
    component: {
      id, kind: 'component', familyId: familiaId, typeId: tipoId, levelId,
      x, y, z: 0, rotation: 0, mirrored: false, mark: id,
    },
  });
}

const comp = (p: Project, id: string): Component => {
  const c = p.elements[id];
  if (!isComponent(c)) throw new Error(`não é componente: ${id}`);
  return c;
};
const componentes = (p: Project): Component[] => Object.values(p.elements).filter(isComponent);

describe('elementos novos do preventivo nas ferramentas do Modificar', () => {
  for (const [nome, familiaId, tipoId] of NOVOS) {
    it(`${nome}: mover, girar, espelhar, matriz, copiar, colar, colar em níveis, alinhar e apagar`, () => {
      const ctx = makeEnv();
      ctx.store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3.2 }) });
      novo(ctx, 'c0', familiaId, tipoId, 1, 2);
      ctx.env.setSelection(['c0']);

      // Mover
      const mover = tool('move', ctx.env);
      clickAt(mover, 1, 2);
      clickAt(mover, 2, 3);
      expect(comp(ctx.store.project, 'c0')).toMatchObject({ x: 2, y: 3 });
      ctx.store.undo();
      expect(comp(ctx.store.project, 'c0')).toMatchObject({ x: 1, y: 2 });

      // Girar
      const girar = tool('rotate', ctx.env);
      clickAt(girar, 0, 0);
      clickAt(girar, 1, 0);
      expect(girar.type?.('90')).toBe(true);
      expect(comp(ctx.store.project, 'c0').rotation).toBeCloseTo(Math.PI / 2, 6);
      ctx.store.undo();
      expect(comp(ctx.store.project, 'c0').rotation).toBeCloseTo(0, 6);

      // Espelhar
      const espelhar = tool('mirror', ctx.env);
      clickAt(espelhar, 0, 0);
      clickAt(espelhar, 0, 1);
      expect(comp(ctx.store.project, 'c0').mirrored).toBe(true);
      ctx.store.undo();
      expect(comp(ctx.store.project, 'c0').mirrored).toBe(false);

      // Matriz linear (3 cópias num só passo)
      ctx.env.options().arrayKind = 'linear';
      ctx.env.options().arrayCount = 3;
      const antesMatriz = componentes(ctx.store.project).length;
      const matriz = tool('array', ctx.env);
      clickAt(matriz, 1, 2);
      clickAt(matriz, 3, 2);
      expect(componentes(ctx.store.project)).toHaveLength(antesMatriz * 3);
      ctx.store.undo();
      expect(componentes(ctx.store.project)).toHaveLength(antesMatriz);

      // Copiar pela ferramenta Copiar (uma cópia; desfazer devolve)
      const copiar = tool('copy', ctx.env);
      clickAt(copiar, 1, 2);
      clickAt(copiar, 4, 2);
      expect(componentes(ctx.store.project)).toHaveLength(2);
      ctx.store.undo();
      expect(componentes(ctx.store.project)).toHaveLength(1);

      // Copiar (buffer) e colar no mesmo nível
      const clip = clipboardFrom(ctx.store.project, ['c0'])!;
      expect(copyableIds(ctx.store.project, ['c0'])).toEqual(['c0']);
      expect(clip.components).toHaveLength(1);
      setPasteClip(clip);
      const colar = tool('paste', ctx.env);
      colar.move(P(5, 6));
      expect(colar.preview().length).toBeGreaterThan(0);
      colar.click(P(5, 6));
      expect(componentes(ctx.store.project)).toHaveLength(2);
      const colado = componentes(ctx.store.project).find((c) => c.id !== 'c0')!;
      expect(colado.familyId).toBe(familiaId);
      ctx.store.undo();
      expect(componentes(ctx.store.project)).toHaveLength(1);

      // Copiar pelo comando alinhado
      const alinhado = pasteAlignedCommand(ctx.store.project, clip, 'lv_0')!;
      ctx.store.exec(alinhado.command);
      expect(componentes(ctx.store.project)).toHaveLength(2);
      ctx.store.undo();

      // Colar em outro nível
      const multi = pasteAlignedToLevelsCommand(ctx.store.project, clip, ['lv_1'])!;
      ctx.store.exec(multi.command);
      expect(componentes(ctx.store.project).filter((c) => c.levelId === 'lv_1')).toHaveLength(1);
      ctx.store.undo();

      // Alinhar: eixo do componente encosta no eixo da parede (y = 3)
      ctx.store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: -1, y: 3 }, b: { x: 5, y: 3 } }) });
      ctx.env.options().alignPrefer = 'eixos';
      const alinhar = tool('align', ctx.env);
      clickAt(alinhar, 2, 3);
      clickAt(alinhar, 1, 2);
      expect(comp(ctx.store.project, 'c0').y).toBeCloseTo(3, 6);
      expect(comp(ctx.store.project, 'c0').x).toBeCloseTo(1, 6);
      ctx.store.undo();
      expect(comp(ctx.store.project, 'c0').y).toBeCloseTo(2, 6);

      // Apagar e desfazer
      ctx.store.exec({ type: 'deleteElements', ids: ['c0'] });
      expect(ctx.store.project.elements.c0).toBeUndefined();
      ctx.store.undo();
      expect(isComponent(ctx.store.project.elements.c0)).toBe(true);
    });
  }
});

describe('fluidez dos elementos novos do preventivo em projeto grande (300 componentes)', () => {
  it('selecionar, mover ou inserir um não recalcula os outros; teto de tempo folgado', () => {
    const ctx = makeEnv(new ProjectStore(createEmptyProject('preventivo-grande')));
    const ids: string[] = [];
    for (let i = 0; i < 300; i++) {
      const [, familiaId, tipoId] = NOVOS[i % NOVOS.length]!;
      const id = `c${i}`;
      ids.push(id);
      novo(ctx, id, familiaId, tipoId, (i % 20) * 2 + 1, Math.floor(i / 20) * 2 + 1);
    }
    const select = tool('select', ctx.env);
    // Aquece o índice espacial e a pegada de c0 e c1.
    for (let k = 0; k < 5; k++) select.move(P(1 + k * 0.01, 1));
    select.move(P(3, 1));
    const referencias = new Map(ids.map((id) => [id, resolverComponente(ctx.store.project, comp(ctx.store.project, id))]));

    espiao.pegadas = 0;
    espiao.caixasLocais = 0;
    const tSel = performance.now();
    for (let k = 0; k < 20; k++) select.move(P(1 + (k % 5) * 0.01, 1));
    expect(espiao.pegadas).toBe(0);
    expect(espiao.caixasLocais).toBe(0);
    expect(performance.now() - tSel).toBeLessThan(2000);

    // Mover c0: só ele muda; a resolução dos outros 299 continua a mesma e o arrasto lê o entorno uma vez.
    ctx.env.setSelection(['c0']);
    const outrosAntes = ids.slice(1).map((id) => structuredClone(comp(ctx.store.project, id)));
    espiao.corposDoNivel = 0;
    espiao.pegadas = 0;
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
    expect(espiao.corposDoNivel).toBe(1);
    expect(comp(ctx.store.project, 'c0').x).not.toBeCloseTo(1, 6);
    expect(ids.slice(1).map((id) => structuredClone(comp(ctx.store.project, id)))).toEqual(outrosAntes);
    for (const id of ids.slice(1)) expect(resolverComponente(ctx.store.project, comp(ctx.store.project, id))).toBe(referencias.get(id));
    expect(msMove).toBeLessThan(4000);

    // Selecionar outro depois de mover usa a pegada em cache: só o movido tem caixa nova; o segundo gesto não recalcula nada.
    espiao.pegadas = 0;
    espiao.caixasLocais = 0;
    select.move(P(3, 1));
    expect(espiao.pegadas).toBe(0);
    expect(espiao.caixasLocais).toBe(1);
    espiao.pegadas = 0;
    espiao.caixasLocais = 0;
    select.move(P(3, 1));
    expect(espiao.pegadas).toBe(0);
    expect(espiao.caixasLocais).toBe(0);

    // Inserir um componente novo: só ele é preparado; os 300 anteriores não são recalculados.
    espiao.pegadas = 0;
    espiao.caixasLocais = 0;
    ctx.store.exec({
      type: 'addComponent',
      component: {
        id: 'cNovo', kind: 'component', familyId: 'fam_inc_abrigo_gas', typeId: 'gas2', levelId: 'lv_0',
        x: 50, y: 50, z: 0, rotation: 0, mirrored: false, mark: 'cNovo',
      },
    });
    select.move(P(3, 1));
    expect(espiao.caixasLocais).toBeLessThanOrEqual(1);
    expect(espiao.pegadas).toBe(0);
    expect(comp(ctx.store.project, 'cNovo')).toMatchObject({ x: 50, y: 50 });

    ctx.store.undo();
    expect(ctx.store.project.elements.cNovo).toBeUndefined();
    expect(comp(ctx.store.project, 'c0')).toEqual(depoisDoMove);
    ctx.store.undo();
    expect(comp(ctx.store.project, 'c0')).toMatchObject({ x: 1, y: 1 });
  }, 60_000);
});
