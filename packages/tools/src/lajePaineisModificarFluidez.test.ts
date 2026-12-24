import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  estatisticasPaineisLaje,
  isSlab,
  makeBeam,
  makeLevel,
  makeSlab,
  zerarEstatisticasPaineisLaje,
  type Beam,
  type Element,
  type Id,
  type Slab,
} from '@hestia/model';
import { clipboardFrom, pasteAlignedCommand } from './clipboard.ts';
import { pasteAlignedToLevelsCommand } from './pasteLevels/command.ts';
import { makeEnv, P, tool } from './testEnv.ts';

const reto = (id: string, ax: number, ay: number, bx: number, by: number): Omit<Beam, 'order'> =>
  makeBeam({ id, typeId: 'bt_conc_20x50', levelId: 'lv_0', a: { x: ax, y: ay }, b: { x: bx, y: by } });

function cenario200Vigas(): { store: ProjectStore; paineis: Id[] } {
  const p = createEmptyProject('Laje 200 vigas — Modificar');
  p.levels = [...p.levels, makeLevel({ id: 'lv_1', name: 'Pavimento 1', elevation: 3 })];
  const elements: Record<Id, Element> = {};
  let order = 1;
  for (let i = 0; i < 200; i++) {
    const id = `v${i}`;
    elements[id] = { ...reto(id, i + 1.5, 0, i + 1.5, 4), order: order++ } as Beam;
  }
  elements.laje = {
    ...makeSlab({ id: 'laje', typeId: 'ls_mac12', levelId: 'lv_0', boundary: [{ x: 0, y: 0 }, { x: 202, y: 0 }, { x: 202, y: 4 }, { x: 0, y: 4 }], mark: 'LJ1' }),
    order: order++,
  } as Slab;
  p.elements = elements;
  p.nextOrder = order;
  const store = new ProjectStore(p);
  zerarEstatisticasPaineisLaje();
  store.exec({ type: 'splitSlabByBeams', id: 'laje' });
  expect(estatisticasPaineisLaje().calculos).toBe(1);
  const paineis = Object.values(store.project.elements).filter(isSlab).map((s) => s.id);
  expect(paineis).toHaveLength(201);
  return { store, paineis };
}

const slabs = (store: ProjectStore): Slab[] => Object.values(store.project.elements).filter(isSlab);

describe('fluidez: ferramentas do Modificar em 201 painéis com 200 vigas', () => {
  it('selecionar, ativar cada ferramenta do Modificar, mover, copiar, girar, espelhar, matriz, alinhar, apagar e colar não recalculam os outros painéis', () => {
    const { store, paineis } = cenario200Vigas();
    const ctx = makeEnv(store);
    const antes = new Map<Id, Slab>(paineis.map((id) => [id, store.project.elements[id] as Slab]));
    const alvo = paineis[100]!;
    const outro = paineis[50]!;
    zerarEstatisticasPaineisLaje();
    const t0 = performance.now();

    // Todas as ferramentas do grupo Modificar abrem e reagem ao cursor sem divisão nem alteração dos painéis.
    for (const id of ['move', 'copy', 'rotate', 'mirror', 'array', 'offset', 'parallel', 'trim', 'align', 'joins', 'split', 'rehost', 'slope', 'attachroof', 'detachroof', 'detachall'] as const) {
      const t = tool(id, ctx.env);
      t.move(P(2, 1));
      t.move(P(4, 1.5));
      t.cancel();
    }
    expect(estatisticasPaineisLaje().calculos).toBe(0);
    for (const id of paineis) expect(store.project.elements[id]).toBe(antes.get(id));

    const conferir = (nome: string, fn: () => void, alterados: number): void => {
      const antesJson = new Map(paineis.map((id) => [id, store.project.elements[id]]));
      const calc = estatisticasPaineisLaje().calculos;
      fn();
      expect(estatisticasPaineisLaje().calculos, `${nome}: divisão`).toBe(calc);
      let mudaram = 0;
      for (const id of paineis) if (store.project.elements[id] !== antesJson.get(id)) mudaram++;
      expect(mudaram, `${nome}: painéis refeitos`).toBe(alterados);
    };

    // Mover / girar / espelhar um painel: só ele muda.
    conferir('mover', () => store.exec({ type: 'transform', ids: [alvo], transform: { kind: 'translate', d: { x: 0.02, y: 0 } } }), 1);
    conferir('girar', () => store.exec({ type: 'transform', ids: [alvo], transform: { kind: 'rotate', about: { x: 0, y: 0 }, angle: 0.001 } }), 1);
    conferir('espelhar', () => store.exec({ type: 'transform', ids: [alvo], transform: { kind: 'mirror', a: { x: 0, y: 0 }, b: { x: 0, y: 1 } } }), 1);

    // Copiar e colar (inclusive em outro nível) cria painéis sem refazer os existentes.
    const copia = store.project.elements[alvo] as Slab;
    const copiaAntes = copia.grupoLancamento;
    conferir('copiar', () => store.exec({
      type: 'transform', ids: [alvo], transform: { kind: 'translate', d: { x: 0, y: 10 } }, copy: { idMap: { [alvo]: 'p_copia' } },
    }), 0);
    expect((store.project.elements.p_copia as Slab).grupoLancamento).toBeTruthy();
    expect((store.project.elements.p_copia as Slab).grupoLancamento).not.toBe(copiaAntes);
    const clip = clipboardFrom(store.project, [alvo])!;
    let coladoId = '';
    conferir('colar', () => {
      const r = pasteAlignedCommand(store.project, clip, 'lv_0')!;
      coladoId = r.slabIds[0]!;
      store.exec(r.command);
    }, 0);
    expect(coladoId).toBeTruthy();
    conferir('colar em níveis', () => {
      const r = pasteAlignedToLevelsCommand(store.project, clip, ['lv_1'])!;
      store.exec(r.command);
    }, 0);
    expect(slabs(store).filter((s) => s.levelId === 'lv_1')).toHaveLength(1);

    // Matriz (2 cópias) e alinhar (2 painéis) só mudam os alvos.
    conferir('matriz', () => store.transaction('Matriz', () => {
      for (let i = 1; i <= 2; i++) store.exec({
        type: 'transform', ids: [outro], transform: { kind: 'translate', d: { x: 0, y: 20 * i } }, copy: { idMap: { [outro]: `p_mat_${i}` } },
      });
    }), 0);
    expect(slabs(store).filter((s) => s.id.startsWith('p_mat_')).length).toBe(2);
    conferir('alinhar', () => store.exec({
      type: 'transform', ids: [paineis[10]!, paineis[11]!], transform: { kind: 'translate', d: { x: 0, y: 0.01 } },
    }), 2);

    // Apagar um painel não refaz os outros; desfazer e refazer restauram sem divisão.
    conferir('apagar', () => store.exec({ type: 'deleteElements', ids: ['p_copia'] }), 0);
    expect(store.project.elements.p_copia).toBeUndefined();
    const calcUndo = estatisticasPaineisLaje().calculos;
    store.undo();
    expect(store.project.elements.p_copia).toBeDefined();
    store.redo();
    expect(store.project.elements.p_copia).toBeUndefined();
    expect(estatisticasPaineisLaje().calculos).toBe(calcUndo);

    const ms = performance.now() - t0;
    expect(estatisticasPaineisLaje().calculos).toBe(0);
    expect(ms).toBeLessThan(4000);
    console.log(`[fluidez] lajePaineis Modificar 201 painéis / 200 vigas: 0 divisões, ${ms.toFixed(1)} ms`);
  }, 60_000);
});
