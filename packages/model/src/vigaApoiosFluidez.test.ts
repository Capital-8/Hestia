import { describe, expect, it } from 'vitest';
import { apoiosIntermediariosDaViga, estatisticasApoiosViga, isBeam, type Beam } from './index.ts';
import { makeBeam } from './beam.ts';
import { makeColumn } from './column.ts';
import { createEmptyProject } from './defaults.ts';
import { ProjectStore } from './history.ts';
import { makeLevel } from './level.ts';
import type { Element, Id, Project } from './types.ts';
import { makeWall } from './wall.ts';
import { zerarEstatisticasApoiosViga } from './vigaApoios.ts';

/** Projeto de 12 pavimentos com 180 pilares, 264 vigas e mais 9.556 paredes (10.000 elementos no total). */
function projetoGrande(): { store: ProjectStore; project: Project; vigas: Beam[] } {
  const p = createEmptyProject('Vãos e apoios — fluidez');
  p.levels = Array.from({ length: 12 }, (_, i) => makeLevel({ id: `lv_${i}`, name: `Pavimento ${i + 1}`, elevation: i * 3 }));
  const elements: Record<Id, Element> = {};
  let hold = 1;
  for (let lv = 0; lv < 12; lv++) {
    for (let gy = 0; gy < 3; gy++) {
      for (let gx = 0; gx < 5; gx++) {
        const id = `col_${lv}_${gy}_${gx}`;
        elements[id] = { ...makeColumn({ id, typeId: 'ct_conc_20x40', levelId: `lv_${lv}`, at: { x: gx * 10, y: gy * 10 }, height: 2.9 }), order: hold++ } as Element;
      }
    }
    const vigasDoNivel: Array<{ key: string; a: { x: number; y: number }; b: { x: number; y: number } }> = [];
    for (let gy = 0; gy < 3; gy++) {
      for (let gx = 0; gx < 2; gx++) {
        vigasDoNivel.push({ key: `h_${gy}_${gx}`, a: { x: gx * 20, y: gy * 10 }, b: { x: (gx + 1) * 20, y: gy * 10 } });
      }
    }
    for (let gx = 0; gx < 5; gx++) {
      vigasDoNivel.push({ key: `v_${gx}`, a: { x: gx * 10, y: 0 }, b: { x: gx * 10, y: 20 } });
    }
    for (let set = 0; set < 2; set++) {
      for (const v of vigasDoNivel) {
        const id = `bm_${set}_${lv}_${v.key}`;
        elements[id] = {
          ...makeBeam({ id, typeId: 'bt_conc_15x40', levelId: `lv_${lv}`, a: v.a, b: v.b }),
          order: hold++,
        } as Element;
      }
    }
  }
  for (let i = 0; i < 9556; i++) {
    const id = `w_${i}`;
    elements[id] = {
      ...makeWall({ id, typeId: p.defaults.wallTypeId, levelId: 'lv_0', a: { x: -100 - (i % 100), y: -100 }, b: { x: -100 - (i % 100), y: -99 } }),
      order: hold++,
    } as Element;
  }
  p.elements = elements;
  p.nextOrder = hold;
  const vigas = Object.values(elements).filter(isBeam);
  return { store: new ProjectStore(p), project: p, vigas };
}

const consultarTodas = (project: Project, vigas: readonly Beam[]): number => {
  let total = 0;
  for (const b of vigas) total += apoiosIntermediariosDaViga(project, b).length;
  return total;
};

describe('vãos e apoios em projeto grande', () => {
  it('mede mover e desfazer consultando as 264 vigas', () => {
    const { store, project, vigas } = projetoGrande();
    expect(Object.keys(project.elements)).toHaveLength(10_000);
    expect(vigas).toHaveLength(264);
    const tWarm = performance.now();
    const total0 = consultarTodas(store.project, vigas);
    const msWarm = performance.now() - tWarm;
    expect(total0).toBeGreaterThan(0);

    const tMove = performance.now();
    store.exec({ type: 'transform', ids: ['col_0_1_1'], transform: { kind: 'translate', d: { x: 1.5, y: 0.5 } } });
    const msExecMove = performance.now() - tMove;
    const tMoveQ = performance.now();
    consultarTodas(store.project, vigas);
    const msMoveQuery = performance.now() - tMoveQ;

    const tUndo = performance.now();
    store.undo();
    const msExecUndo = performance.now() - tUndo;
    const tUndoQ = performance.now();
    consultarTodas(store.project, vigas);
    const msUndoQuery = performance.now() - tUndoQ;

    console.log(
      `[fluidez] vigaApoios 10.000 elementos / 264 vigas: aquece ${msWarm.toFixed(1)} ms; ` +
        `mover exec ${msExecMove.toFixed(1)} ms + consulta ${msMoveQuery.toFixed(1)} ms; ` +
        `desfazer exec ${msExecUndo.toFixed(1)} ms + consulta ${msUndoQuery.toFixed(1)} ms`,
    );
    expect(msMoveQuery).toBeLessThan(100);
    expect(msUndoQuery).toBeLessThan(100);
  }, 60_000);

  it('conta recálculos: selecionar, inserir, mover, girar, espelhar, copiar, matriz, alinhar, apagar, desfazer e refazer não refazem as outras 264 vigas', () => {
    const { store } = projetoGrande();
    const vigasAtuais = (p: Project): Beam[] => Object.values(p.elements).filter(isBeam);
    zerarEstatisticasApoiosViga();
    const base = new Map<string, { viga: Beam; resultado: ReturnType<typeof apoiosIntermediariosDaViga> }>();
    for (const viga of vigasAtuais(store.project)) base.set(viga.id, { viga, resultado: apoiosIntermediariosDaViga(store.project, viga) });
    expect(base).toHaveLength(264);
    expect(estatisticasApoiosViga().calculos).toBe(264);

    const conferir = (
      nome: string,
      fn: () => void,
      tetoCalculos: number,
      preservar: string | null = 'bm_0_0_h_0_0',
    ): Map<string, { viga: Beam; resultado: ReturnType<typeof apoiosIntermediariosDaViga> }> => {
      fn();
      const p = store.project;
      const vigas = vigasAtuais(p);
      const antes = estatisticasApoiosViga();
      const t0 = performance.now();
      const res = new Map<string, { viga: Beam; resultado: ReturnType<typeof apoiosIntermediariosDaViga> }>();
      for (const viga of vigas) res.set(viga.id, { viga, resultado: apoiosIntermediariosDaViga(p, viga) });
      const ms = performance.now() - t0;
      const depois = estatisticasApoiosViga();
      const calculos = depois.calculos - antes.calculos;
      const reusos = depois.reaproveitamentos - antes.reaproveitamentos;
      expect(calculos, `${nome}: cálculos`).toBeLessThanOrEqual(tetoCalculos);
      expect(calculos + reusos, `${nome}: consultou todas`).toBe(vigas.length);
      expect(calculos, `${nome}: não recalcula os outros`).toBeLessThan(vigas.length - 100);
      expect(ms, `${nome}: tempo`).toBeLessThan(300);
      if (preservar) {
        const antigo = base.get(preservar);
        const agora = res.get(preservar);
        if (antigo && agora) {
          expect(agora.viga, `${nome}: viga preservada`).toBe(antigo.viga);
          expect(agora.resultado, `${nome}: resultado em cache`).toBe(antigo.resultado);
        }
      }
      console.log(`[fluidez] ${nome}: ${calculos} recálculos, ${reusos} reusos, ${ms.toFixed(1)} ms`);
      return res;
    };

    // Selecionar (ler o elemento e consultar de novo o mesmo projeto) não recalcula nada.
    conferir('selecionar', () => { void store.project.elements['col_0_1_1']; }, 0);
    // Inserir elementos longe das vigas não recalcula as existentes; a viga nova só calcula a si mesma.
    conferir('inserir parede', () => {
      store.exec({ type: 'addWall', wall: makeWall({ id: 'w_nova', typeId: store.project.defaults.wallTypeId, levelId: 'lv_0', a: { x: 200, y: 200 }, b: { x: 203, y: 200 } }) });
    }, 0);
    conferir('inserir pilar', () => {
      store.exec({ type: 'addColumn', column: makeColumn({ id: 'col_novo', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 200, y: 200 }, height: 2.9 }) });
    }, 0);
    conferir('inserir viga', () => {
      store.exec({ type: 'addBeam', beam: makeBeam({ id: 'bm_nova', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 200, y: 210 }, b: { x: 220, y: 210 } }) });
    }, 1);

    // Mover um pilar do encontro só recalcula as vigas vizinhas; as demais ficam com o mesmo objeto em cache.
    conferir('mover pilar', () => {
      store.exec({ type: 'updateElements', ids: ['col_0_1_1'], patch: { at: { x: 10.5, y: 10 } } });
    }, 20, 'bm_0_0_h_0_0');
    // Desfazer o movimento restaura os resultados e recalcula só as mesmas vizinhas.
    const desfeito = conferir('desfazer', () => store.undo(), 20, 'bm_0_0_h_0_0');
    for (const [id, antes] of base) if (id !== 'bm_nova') expect(desfeito.get(id)!.resultado, `desfazer ${id}`).toEqual(antes.resultado);

    conferir('girar viga', () => {
      store.exec({ type: 'transform', ids: ['bm_0_0_h_1_0'], transform: { kind: 'rotate', about: { x: 10, y: 10 }, angle: 0.03 } });
    }, 4);
    conferir('espelhar viga', () => {
      store.exec({ type: 'transform', ids: ['bm_0_0_h_2_1'], transform: { kind: 'mirror', a: { x: 30, y: 0 }, b: { x: 30, y: 1 } } });
    }, 4);
    conferir('copiar viga', () => {
      store.exec({
        type: 'transform',
        ids: ['bm_0_0_h_0_0'],
        transform: { kind: 'translate', d: { x: 200, y: 0 } },
        copy: { idMap: { bm_0_0_h_0_0: 'bm_copia' } },
      });
    }, 1);
    conferir('matriz', () => {
      store.transaction('matriz', () => {
        for (let i = 1; i <= 3; i++) {
          store.exec({
            type: 'transform',
            ids: ['bm_0_0_h_0_1'],
            transform: { kind: 'translate', d: { x: 100 * i, y: 200 } },
            copy: { idMap: { bm_0_0_h_0_1: `bm_mat_${i}` } },
          });
        }
      });
    }, 3);
    conferir('alinhar', () => {
      store.exec({ type: 'transform', ids: ['w_nova'], transform: { kind: 'translate', d: { x: 1, y: 0 } } });
    }, 0);
    conferir('apagar', () => {
      store.exec({ type: 'deleteElements', ids: ['bm_nova'] });
    }, 0);

    // Desfazer/refazer o apagar restaura as mesmas referências em cache sem recalcular as outras vigas.
    conferir('desfazer o apagar', () => store.undo(), 1);
    conferir('refazer o apagar', () => store.redo(), 0);
  }, 60_000);
});
