import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  estatisticasCacheArmadura,
  gerarArmaduraEstrutural,
  isSlab,
  limparEstatisticasCacheArmadura,
  makeBeam,
  makeLevel,
  makeSlab,
  type Beam,
  type Element,
  type Id,
  type Project,
  type Slab,
} from '@hestia/model';
import { clipboardFrom, pasteAlignedCommand } from './clipboard.ts';
import { pasteAlignedToLevelsCommand } from './pasteLevels/command.ts';
import { makeEnv, P, tool } from './testEnv.ts';

function cenario(n = 200): { store: ProjectStore; ids: Id[]; beamIds: Id[] } {
  const p: Project = createEmptyProject('Laje armadura apoio — Modificar');
  p.levels = [...p.levels, makeLevel({ id: 'lv_1', name: 'Pavimento 1', elevation: 3 })];
  p.slabTypes.ls_mac12 = {
    ...p.slabTypes.ls_mac12!,
    estrutural: true,
    recobrimentoMm: 20,
    armadura: [{ papel: 'malha', face: 'inferior', bitolaMm: 8, espacamentoCm: 20, direcao: 'x' }],
  };
  const elements: Record<Id, Element> = {};
  const ids: Id[] = [];
  const beamIds: Id[] = [];
  let order = 1;
  for (let i = 0; i < n; i++) {
    const x = (i % 20) * 12;
    const y = Math.floor(i / 20) * 12;
    const slabId = `l_${i}`;
    const beamId = `v_${i}`;
    ids.push(slabId);
    beamIds.push(beamId);
    elements[beamId] = {
      ...makeBeam({ id: beamId, typeId: 'bt_conc_20x50', levelId: 'lv_0', a: { x: x + 4, y }, b: { x: x + 4, y: y + 3 }, marca: `V${i + 1}` }),
      order: order++,
    } as Beam;
    elements[slabId] = {
      ...makeSlab({
        id: slabId,
        typeId: 'ls_mac12',
        levelId: 'lv_0',
        boundary: [{ x, y }, { x: x + 4, y }, { x: x + 4, y: y + 3 }, { x, y: y + 3 }],
        marca: `LJ${i + 1}`,
        apoiosBorda: [{ borda: 1, tipo: 'face', vigaId: beamId }],
        armadurasApoio: [{ borda: 1, vigaId: beamId, bitolaMm: 10, espacamentoCm: 20, esquerdaM: 0.8, direitaM: 0 }],
        ...(i % 4 === 0 ? { armaduraBalanco: { bitolaMm: 8, espacamentoCm: 20, dentroPainelM: 0.4, dobraPontaM: 0.04, distBitolaMm: 6.3, distEspacamentoCm: 25 } } : {}),
      }),
      order: order++,
    } as Slab;
  }
  p.elements = elements;
  p.nextOrder = order;
  const store = new ProjectStore(p);
  return { store, ids, beamIds };
}

const slabsDoProjeto = (p: Project): Slab[] => Object.values(p.elements).filter(isSlab);

describe('fluidez: armadura de apoio/balanço em projeto grande (200 lajes) e ferramentas do Modificar', () => {
  it('mover, copiar, girar, espelhar, matriz, alinhar, apagar, colar e desfazer não recalculam as outras lajes', () => {
    const { store, ids, beamIds } = cenario();
    for (const s of slabsDoProjeto(store.project)) gerarArmaduraEstrutural(store.project, s);
    const ctx = makeEnv(store);
    const alvoId = ids[100]!;
    const outroId = ids[50]!;
    const alvoBeam = beamIds[100]!;
    const medir = (fn: () => void, esperado: number): { recalculadas: Id[]; ms: number } => {
      const existentes = new Set(ids.filter((id) => store.project.elements[id] !== undefined));
      limparEstatisticasCacheArmadura();
      fn();
      const t0 = performance.now();
      const recalculadas: Id[] = [];
      for (const id of existentes) {
        const el = store.project.elements[id];
        if (!el || !isSlab(el)) continue;
        const antes = estatisticasCacheArmadura().calculos;
        gerarArmaduraEstrutural(store.project, el);
        if (estatisticasCacheArmadura().calculos > antes) recalculadas.push(id);
      }
      const ms = performance.now() - t0;
      expect(recalculadas.length, `recalculadas: ${recalculadas.join(',')}`).toBeLessThanOrEqual(esperado);
      expect(ms).toBeLessThan(1000);
      return { recalculadas, ms };
    };

    // Selecionar, passar o mouse e abrir cada ferramenta do Modificar não recalcula nenhuma armadura.
    const tInicio = performance.now();
    for (const id of ['move', 'copy', 'rotate', 'mirror', 'array', 'offset', 'parallel', 'trim', 'align', 'joins', 'split', 'rehost', 'slope', 'attachroof', 'detachroof', 'detachall'] as const) {
      const t = tool(id, ctx.env);
      ctx.env.setSelection([alvoId]);
      t.move(P(2, 1));
      t.move(P(4, 1.5));
      t.cancel();
    }
    expect(medir(() => undefined, 0).recalculadas).toEqual([]);

    let totalRecalc = 0;
    const soma = (r: { recalculadas: Id[] }): void => { totalRecalc += r.recalculadas.length; };

    soma(medir(() => store.exec({ type: 'transform', ids: [alvoId], transform: { kind: 'translate', d: { x: 0.02, y: 0 } } }), 1));
    soma(medir(() => store.exec({ type: 'transform', ids: [alvoId], transform: { kind: 'rotate', about: { x: 0, y: 0 }, angle: 0.001 } }), 1));
    soma(medir(() => store.exec({ type: 'transform', ids: [alvoId], transform: { kind: 'mirror', a: { x: 0, y: 0 }, b: { x: 0, y: 1 } } }), 1));

    soma(medir(() => store.exec({
      type: 'transform',
      ids: [alvoId, alvoBeam],
      transform: { kind: 'translate', d: { x: 0, y: 1 } },
      copy: { idMap: { [alvoId]: 'p_copia', [alvoBeam]: 'v_copia' } },
    }), 0));
    const copia = store.project.elements.p_copia as Slab;
    expect(copia.armadurasApoio?.[0]?.vigaId).toBe('v_copia');
    expect(copia.armadurasApoio?.[0]?.bitolaMm).toBe(10);

    const clip = clipboardFrom(store.project, [alvoId])!;
    let coladoId = '';
    soma(medir(() => {
      const r = pasteAlignedCommand(store.project, clip, 'lv_0')!;
      coladoId = r.slabIds[0]!;
      store.exec(r.command);
    }, 0));
    expect(coladoId).toBeTruthy();
    soma(medir(() => {
      const r = pasteAlignedToLevelsCommand(store.project, clip, ['lv_1'])!;
      store.exec(r.command);
    }, 0));
    expect(slabsDoProjeto(store.project).filter((s) => s.levelId === 'lv_1')).toHaveLength(1);

    soma(medir(() => store.transaction('Matriz', () => {
      for (let i = 1; i <= 2; i++) {
        store.exec({
          type: 'transform',
          ids: [outroId, beamIds[50]!],
          transform: { kind: 'translate', d: { x: 0, y: 20 * i } },
          copy: { idMap: { [outroId]: `p_mat_${i}`, [beamIds[50]!]: `v_mat_${i}` } },
        });
      }
    }), 0));
    expect(slabsDoProjeto(store.project).filter((s) => s.id.startsWith('p_mat_')).length).toBe(2);

    soma(medir(() => store.exec({
      type: 'transform',
      ids: [ids[10]!, ids[11]!],
      transform: { kind: 'translate', d: { x: 0, y: 0.01 } },
    }), 2));

    soma(medir(() => store.exec({ type: 'updateElements', ids: [ids[0]!], patch: { armadurasApoio: [{ borda: 1, vigaId: beamIds[0]!, bitolaMm: 12.5, espacamentoCm: 18, esquerdaM: 0.9, direitaM: 0 }] } }), 1));
    soma(medir(() => store.exec({ type: 'updateElements', ids: [ids[1]!], patch: { armaduraBalanco: { bitolaMm: 10, espacamentoCm: 20, dentroPainelM: 0.5, dobraPontaM: 0.05, distBitolaMm: 8, distEspacamentoCm: 25 } } }), 1));

    soma(medir(() => store.exec({ type: 'deleteElements', ids: ['p_copia'] }), 0));
    expect(store.project.elements.p_copia).toBeUndefined();
    limparEstatisticasCacheArmadura();
    store.undo();
    expect(store.project.elements.p_copia).toBeDefined();
    for (const id of ids) {
      const el = store.project.elements[id];
      if (el && isSlab(el)) gerarArmaduraEstrutural(store.project, el);
    }
    const recalcUndo = estatisticasCacheArmadura().calculos;
    store.redo();
    expect(store.project.elements.p_copia).toBeUndefined();
    expect(recalcUndo).toBeLessThanOrEqual(1);

    const ms = performance.now() - tInicio;
    console.log(`[fluidez] laje armadura apoio: ${ids.length} lajes, ${slabsDoProjeto(store.project).length} após edições; recálculos das lajes alteradas ${totalRecalc}; ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(6000);
  }, 60_000);
});
