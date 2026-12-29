import { describe, expect, it, vi } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  familiaDaBiblioteca,
  isComponent,
  type Component,
  type Id,
  type Project,
} from '@hestia/model';
import { clipboardFrom, copyableIds, pasteAlignedCommand } from './clipboard.ts';
import { setPasteClip } from './pasteTool.ts';
import { clickAt, makeEnv, P, tool } from './testEnv.ts';

const espiao = vi.hoisted(() => ({ corposDoNivel: 0, pegadas: 0 }));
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
  };
});

const PLACA = 'fam_inc_placa_saida';

type Ctx = ReturnType<typeof makeEnv>;

function garanteFamilia(ctx: Ctx, familiaId: string): void {
  const f = familiaDaBiblioteca(familiaId);
  if (!f) throw new Error(`família ausente: ${familiaId}`);
  if (!ctx.store.project.componentFamilies?.[familiaId]) ctx.store.exec({ type: 'upsertFamily', family: structuredClone(f) });
}

function placa(ctx: Ctx, id: string, x: number, y: number, familiaId = PLACA): void {
  garanteFamilia(ctx, familiaId);
  const f = familiaDaBiblioteca(familiaId)!;
  const c: Omit<Component, 'order'> = {
    id, kind: 'component', familyId: familiaId, typeId: f.tipoPadrao ?? f.tipos[0]?.id ?? null,
    levelId: 'lv_0', x, y, z: 0, rotation: 0, mirrored: false, mark: id,
  };
  ctx.store.exec({ type: 'addComponent', component: c });
}

const placaDe = (p: Project, id: Id): Component => {
  const c = p.elements[id];
  if (!isComponent(c)) throw new Error(`sem componente: ${id}`);
  return c;
};
const placas = (p: Project): Component[] => Object.values(p.elements).filter(isComponent);

describe('placas de sinalização nas ferramentas de Modificar', () => {
  it('Mover: translada a placa e um único desfazer devolve', () => {
    const ctx = makeEnv();
    placa(ctx, 'p1', 1, 2);
    const antes = structuredClone(placaDe(ctx.store.project, 'p1'));
    ctx.env.setSelection(['p1']);
    const m = tool('move', ctx.env);
    clickAt(m, 1, 2);
    clickAt(m, 2.5, 3.25);
    const depois = placaDe(ctx.store.project, 'p1');
    expect(depois.x).toBeCloseTo(2.5, 6);
    expect(depois.y).toBeCloseTo(3.25, 6);
    ctx.store.undo();
    expect(placaDe(ctx.store.project, 'p1')).toEqual(antes);
  });

  it('Copiar e colar: o buffer leva a placa e a família; colar no nível funciona e desfaz', () => {
    const ctx = makeEnv();
    placa(ctx, 'p1', 1, 2);
    const clip = clipboardFrom(ctx.store.project, ['p1'])!;
    expect(copyableIds(ctx.store.project, ['p1'])).toEqual(['p1']);
    expect(clip.components).toHaveLength(1);
    const r = pasteAlignedCommand(ctx.store.project, clip, 'lv_0')!;
    expect(r.componentIds).toHaveLength(1);
    ctx.store.exec(r.command);
    expect(placas(ctx.store.project)).toHaveLength(2);
    ctx.store.undo();
    expect(placas(ctx.store.project)).toHaveLength(1);

    setPasteClip(clip);
    const paste = tool('paste', ctx.env);
    paste.move(P(2, 3));
    expect(paste.preview().length).toBeGreaterThan(0);
    paste.click(P(2, 3));
    expect(placas(ctx.store.project)).toHaveLength(2);
    ctx.store.undo();
    expect(placas(ctx.store.project)).toHaveLength(1);
  });

  it('Girar, Espelhar e Matriz funcionam na placa selecionada e cada um desfaz num passo', () => {
    const ctx = makeEnv();
    placa(ctx, 'p1', 2, 2);
    ctx.env.setSelection(['p1']);
    const r = tool('rotate', ctx.env);
    clickAt(r, 1, 2);
    expect(r.type('90')).toBe(true);
    const girada = placaDe(ctx.store.project, 'p1');
    expect(girada.x).toBeCloseTo(1, 6);
    expect(girada.y).toBeCloseTo(3, 6);
    expect(girada.rotation).toBeCloseTo(Math.PI / 2, 6);
    ctx.store.undo();
    expect(placaDe(ctx.store.project, 'p1')).toMatchObject({ x: 2, y: 2, rotation: 0 });

    const esp = tool('mirror', ctx.env);
    clickAt(esp, 0, 0);
    clickAt(esp, 0, 1);
    expect(placaDe(ctx.store.project, 'p1').x).toBeCloseTo(-2, 6);
    ctx.store.undo();
    expect(placaDe(ctx.store.project, 'p1')).toMatchObject({ x: 2, y: 2, rotation: 0 });

    ctx.options.arrayCount = 3;
    const arr = tool('array', ctx.env);
    clickAt(arr, 2, 2);
    clickAt(arr, 4, 2);
    expect(placas(ctx.store.project)).toHaveLength(3);
    expect(placas(ctx.store.project).map((c) => c.x).sort((a, b) => a - b).map((x) => Math.round(x * 1e6) / 1e6)).toEqual([2, 4, 6]);
    ctx.store.undo();
    expect(placas(ctx.store.project)).toHaveLength(1);
  });

  it('Apagar remove a placa; desfazer devolve', () => {
    const ctx = makeEnv();
    placa(ctx, 'p1', 1, 2);
    ctx.store.exec({ type: 'deleteElements', ids: ['p1'] });
    expect(ctx.store.project.elements.p1).toBeUndefined();
    ctx.store.undo();
    expect(isComponent(ctx.store.project.elements.p1)).toBe(true);
  });
});

describe('fluidez das placas em projeto grande (300 placas)', () => {
  it('mover uma placa não recalcula os outros a cada movimento do cursor nem no clique final', () => {
    const ctx = makeEnv(new ProjectStore(createEmptyProject('placas-grande')));
    const ids: string[] = [];
    for (let i = 0; i < 300; i++) {
      const id = `p${i}`;
      ids.push(id);
      placa(ctx, id, (i % 20) * 2 + 1, Math.floor(i / 20) * 2 + 1);
    }
    // Aquece pegadas e resolução das instâncias (fora da medição do gesto).
    const select = tool('select', ctx.env);
    for (let k = 0; k < 5; k++) select.move?.(P(1 + k * 0.1, 1));
    expect(espiao.pegadas).toBeGreaterThan(0);
    espiao.pegadas = 0;
    const tSel = performance.now();
    for (let k = 0; k < 20; k++) select.move?.(P(1 + (k % 5) * 0.1, 1));
    expect(espiao.pegadas).toBe(0);
    expect(performance.now() - tSel).toBeLessThan(3000);
    const outrosAntes = ids.slice(1).map((id) => structuredClone(placaDe(ctx.store.project, id)));
    ctx.env.setSelection(['p0']);
    espiao.corposDoNivel = 0;
    espiao.pegadas = 0;
    const t0 = performance.now();
    const m = tool('move', ctx.env);
    clickAt(m, 1, 1);
    for (let k = 1; k <= 60; k++) {
      m.move?.(P(1 + k * 0.005, 1 + k * 0.0025));
      m.preview();
    }
    clickAt(m, 1.3, 1.15);
    const ms = performance.now() - t0;
    expect(espiao.corposDoNivel).toBe(1);
    expect(placaDe(ctx.store.project, 'p0').x).not.toBeCloseTo(1, 6);
    expect(ids.slice(1).map((id) => structuredClone(placaDe(ctx.store.project, id)))).toEqual(outrosAntes);
    expect(ms).toBeLessThan(5000);
    // Selecionar depois de mover recalcula só a pegada da placa movida, não as outras 299; a placa movida está na posição nova.
    const movida = placaDe(ctx.store.project, 'p0');
    espiao.pegadas = 0;
    select.move?.(P(movida.x, movida.y));
    expect(espiao.pegadas).toBe(1);
    expect(select.preview().some((i) => i.kind === 'highlight' && i.ids.includes('p0'))).toBe(true);
    // A posição antiga não é mais a pegada da placa movida: ela foi redesenhada na posição nova, não sobrou cache velho.
    select.move?.(P(1, 1));
    expect(select.preview().some((i) => i.kind === 'highlight' && i.ids.includes('p0'))).toBe(false);
    ctx.store.undo();
    expect(placaDe(ctx.store.project, 'p0')).toMatchObject({ x: 1, y: 1 });
  }, 60_000);
});
