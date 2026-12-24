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

function cenario(n = 160): { store: ProjectStore; ids: Id[]; beamIds: Id[] } {
  const p: Project = createEmptyProject('Laje armadura apoio 031 — fluidez');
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
        armadurasApoio: [{ borda: 1, vigaId: beamId, bitolaMm: 10, espacamentoCm: 20, esquerdaM: 0.8, direitaM: 0, pernaM: 0.12 }],
        ...(i % 4 === 0
          ? {
              armaduraBalanco: {
                bitolaMm: 8,
                espacamentoCm: 20,
                dentroPainelM: 0.4,
                dobraPontaM: 0.04,
                distBitolaMm: 6.3,
                distEspacamentoCm: 25,
                pernaM: 0.12,
              },
            }
          : {}),
      }),
      order: order++,
    } as Slab;
  }
  p.elements = elements;
  p.nextOrder = order;
  return { store: new ProjectStore(p), ids, beamIds };
}

const slabsDoProjeto = (p: Project): Slab[] => Object.values(p.elements).filter(isSlab);

describe('fluidez 031: armadura de apoio/balanço com perna e ferramentas do Modificar', () => {
  it('selecionar, ferramentas, mover, copiar, inserir e desfazer não recalculam as outras lajes (160 lajes)', () => {
    const { store, ids, beamIds } = cenario();
    for (const sl of slabsDoProjeto(store.project)) gerarArmaduraEstrutural(store.project, sl);
    const ctx = makeEnv(store);
    const alvoId = ids[80]!;
    const outroId = ids[40]!;
    const alvoBeam = beamIds[80]!;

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
      expect(ms).toBeLessThan(1200);
      return { recalculadas, ms };
    };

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
    expect(copia.armadurasApoio?.[0]?.pernaM).toBe(0.12);
    const clip = clipboardFrom(store.project, [alvoId])!;
    soma(medir(() => {
      const r = pasteAlignedCommand(store.project, clip, 'lv_0')!;
      store.exec(r.command);
    }, 0));
    soma(medir(() => {
      const r = pasteAlignedToLevelsCommand(store.project, clip, ['lv_1'])!;
      store.exec(r.command);
    }, 0));
    soma(medir(() => store.transaction('Matriz', () => {
      for (let i = 1; i <= 2; i++) {
        store.exec({
          type: 'transform',
          ids: [outroId, beamIds[40]!],
          transform: { kind: 'translate', d: { x: 0, y: 20 * i } },
          copy: { idMap: { [outroId]: `p_mat_${i}`, [beamIds[40]!]: `v_mat_${i}` } },
        });
      }
    }), 0));
    soma(medir(() => store.exec({
      type: 'updateElements',
      ids: [ids[10]!],
      patch: { armadurasApoio: [{ borda: 1, vigaId: beamIds[10]!, bitolaMm: 12.5, espacamentoCm: 18, esquerdaM: 0.9, direitaM: 0, pernaM: 0.2 }] },
    }), 1));
    soma(medir(() => store.exec({ type: 'deleteElements', ids: ['p_copia'] }), 0));
    limparEstatisticasCacheArmadura();
    store.undo();
    for (const id of ids) {
      const el = store.project.elements[id];
      if (el && isSlab(el)) gerarArmaduraEstrutural(store.project, el);
    }
    expect(estatisticasCacheArmadura().calculos).toBeLessThanOrEqual(1);

    const ms = performance.now() - tInicio;
    console.log(`[fluidez 031] laje armadura apoio: ${ids.length} lajes, ${slabsDoProjeto(store.project).length} após edições; recálculos das lajes alteradas ${totalRecalc}; ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(8000);
  }, 60_000);

  it('mover a viga de uma laje, selecionar/ferramentas e inserir uma cópia não recalculam as outras (160 lajes)', () => {
    const { store, ids, beamIds } = cenario();
    for (const sl of slabsDoProjeto(store.project)) gerarArmaduraEstrutural(store.project, sl);
    const ctx = makeEnv(store);
    const alvoId = ids[80]!;
    const alvoBeam = beamIds[80]!;
    const medir = (fn: () => void): { recalculadas: Id[]; ms: number } => {
      const existentes = ids.filter((id) => store.project.elements[id] !== undefined);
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
      return { recalculadas, ms: performance.now() - t0 };
    };
    const tInicio = performance.now();
    for (const id of ['selecionar', 'move', 'copy', 'rotate', 'mirror', 'array', 'offset', 'parallel', 'trim', 'align', 'joins', 'split', 'rehost', 'slope', 'attachroof', 'detachroof', 'detachall'] as const) {
      if (id === 'selecionar') continue;
      const t = tool(id, ctx.env);
      ctx.env.setSelection([alvoId]);
      t.move(P(2, 1));
      t.move(P(4, 1.5));
      t.cancel();
    }
    expect(medir(() => undefined).recalculadas).toEqual([]);
    const rViga = medir(() => store.exec({ type: 'transform', ids: [alvoBeam], transform: { kind: 'translate', d: { x: 0, y: 0.01 } } }));
    expect(rViga.recalculadas).toEqual([alvoId]);
    expect(rViga.ms).toBeLessThan(1200);
    const rCopia = medir(() => store.exec({
      type: 'transform',
      ids: [alvoId, alvoBeam],
      transform: { kind: 'translate', d: { x: 6, y: 6 } },
      copy: { idMap: { [alvoId]: 'p_acerto', [alvoBeam]: 'v_acerto' } },
    }));
    expect(rCopia.recalculadas).toEqual([]);
    expect(rCopia.ms).toBeLessThan(1200);
    expect(performance.now() - tInicio).toBeLessThan(4000);
    console.log(`[fluidez acertos] viga móvel recalculou ${rViga.recalculadas.length} laje(s) em ${rViga.ms.toFixed(1)} ms; cópia ${rCopia.ms.toFixed(1)} ms`);
  }, 60_000);
});
