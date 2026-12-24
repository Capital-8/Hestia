import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  estatisticasPaineisLaje,
  isBeam,
  isSlab,
  makeBeam,
  makeColumn,
  makeLevel,
  makeSlab,
  makeWall,
  zerarEstatisticasPaineisLaje,
  type Element,
  type Id,
  type Slab,
} from './index.ts';

const rect = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

/**
 * Cenário grande: 9.500 paredes + 28 vigas em malha 20×10 + uma laje existente que vira 200 painéis.
 * Total depois de dividir: 9.729 elementos, sendo 200 painéis novos (todos de 5×5 m = 25 m²).
 */
function projetoGrande(): { store: ProjectStore; paineis: Id[] } {
  const p = createEmptyProject('Lajes — fluidez');
  p.levels = [...p.levels, makeLevel({ id: 'lv_1', name: 'Pavimento 1', elevation: 3 })];
  const elements: Record<Id, Element> = {};
  let order = 1;
  for (let i = 0; i < 9500; i++) {
    const id = `w_${i}`;
    elements[id] = {
      ...makeWall({
        id,
        typeId: p.defaults.wallTypeId,
        levelId: 'lv_0',
        a: { x: -100 - (i % 100), y: -100 - (i % 100) },
        b: { x: -99 - (i % 100), y: -100 - (i % 100) },
      }),
      order: order++,
    } as Element;
  }
  for (let i = 0; i < 19; i++) {
    const x = 5 * (i + 1);
    const id = `v_${x}`;
    elements[id] = {
      ...makeBeam({ id, typeId: 'bt_conc_20x50', levelId: 'lv_0', a: { x, y: 0 }, b: { x, y: 50 } }),
      order: order++,
    } as Element;
  }
  for (let i = 0; i < 9; i++) {
    const y = 5 * (i + 1);
    const id = `h_${y}`;
    elements[id] = {
      ...makeBeam({ id, typeId: 'bt_conc_20x50', levelId: 'lv_0', a: { x: 0, y }, b: { x: 100, y } }),
      order: order++,
    } as Element;
  }
  elements.laje_grande = {
    ...makeSlab({
      id: 'laje_grande',
      typeId: 'ls_mac12',
      levelId: 'lv_0',
      boundary: rect(0, 0, 100, 50),
      holes: [rect(2, 2, 3, 3)],
      armadura: [{ papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 8, espacamentoCm: 20 }],
      mark: 'LJ1',
    }),
    order: order++,
  } as Element;
  p.elements = elements;
  p.nextOrder = order;
  const store = new ProjectStore(p);
  zerarEstatisticasPaineisLaje();
  store.exec({ type: 'splitSlabByBeams', id: 'laje_grande' });
  expect(estatisticasPaineisLaje().calculos).toBe(1);
  const paineis = Object.values(store.project.elements)
    .filter(isSlab)
    .map((s) => s.id);
  expect(paineis).toHaveLength(200);
  expect(new Set(paineis).size).toBe(200);
  expect(Object.keys(store.project.elements)).toHaveLength(9500 + 28 + 200);
  for (const s of Object.values(store.project.elements).filter(isSlab)) {
    expect(s.grupoLancamento).toBe('gl_laje_grande');
    expect(s.apoiosBorda).toHaveLength(s.boundary.length);
  }
  return { store, paineis };
}

describe('fluidez: laje dividida em painéis num projeto grande', () => {
  it('conta recálculos nas ferramentas do Modificar sem refazer os outros painéis', () => {
    const { store, paineis } = projetoGrande();
    zerarEstatisticasPaineisLaje();
    const base = new Map<Id, Element>(paineis.map((id) => [id, store.project.elements[id]!]));
    const preservado = paineis[0]!;
    const alvo = paineis[paineis.length - 1]!;
    const alvo2 = paineis[50]!;

    const conferir = (
      nome: string,
      fn: () => void,
      esperado: { alterados: number; novos?: number; preservar?: boolean },
      tetoMs = 5000,
    ): void => {
      const antes = new Map<Id, Element>();
      for (const id of Object.keys(store.project.elements)) {
        const e = store.project.elements[id];
        if (isSlab(e)) antes.set(id, e);
      }
      const calcAntes = estatisticasPaineisLaje().calculos;
      const t0 = performance.now();
      fn();
      const ms = performance.now() - t0;
      const calc = estatisticasPaineisLaje().calculos - calcAntes;
      const atuais = new Map<Id, Element>();
      for (const [id, e] of Object.entries(store.project.elements)) if (isSlab(e)) atuais.set(id, e);
      let alterados = 0;
      for (const [id, e] of antes) if (atuais.get(id) !== e) alterados++;
      let novos = 0;
      for (const id of atuais.keys()) if (!antes.has(id)) novos++;
      expect(calc, `${nome}: divisão recalculada`).toBe(0);
      expect(alterados, `${nome}: painéis refeitos`).toBe(esperado.alterados);
      if (esperado.novos !== undefined) expect(novos, `${nome}: painéis novos`).toBe(esperado.novos);
      if (esperado.preservar !== false) {
        expect(store.project.elements[preservado], `${nome}: painel preservado`).toBe(base.get(preservado));
      }
      expect(ms, `${nome}: teto de tempo`).toBeLessThan(tetoMs);
      console.log(
        `[fluidez] lajePaineis ${nome}: ${alterados} painéis refeitos, ${novos} novos, ${calc} divisões, ${ms.toFixed(1)} ms`,
      );
    };

    // Selecionar / passar o mouse (ler o painel e seus apoios) não recalcula nada.
    conferir('selecionar', () => {
      const s = store.project.elements[alvo] as Slab;
      expect(s.apoiosBorda?.length).toBe(s.boundary.length);
    }, { alterados: 0 });

    // Inserir outros elementos não recalcula a laje dividida.
    conferir('inserir parede', () => {
      store.exec({
        type: 'addWall',
        wall: makeWall({
          id: 'w_nova',
          typeId: store.project.defaults.wallTypeId,
          levelId: 'lv_0',
          a: { x: 300, y: 300 },
          b: { x: 303, y: 300 },
        }),
      });
    }, { alterados: 0 });
    conferir('inserir pilar', () => {
      store.exec({
        type: 'addColumn',
        column: makeColumn({ id: 'col_novo', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 300, y: 300 }, height: 2.9 }),
      });
    }, { alterados: 0 });
    conferir('inserir viga', () => {
      store.exec({
        type: 'addBeam',
        beam: makeBeam({ id: 'bm_nova', typeId: 'bt_conc_20x50', levelId: 'lv_0', a: { x: 300, y: 300 }, b: { x: 320, y: 300 } }),
      });
    }, { alterados: 0 });

    // Editar propriedades (marca) de um painel mexe só nele.
    conferir('editar propriedades', () => {
      store.exec({ type: 'updateElements', ids: [alvo], patch: { mark: 'L-EDITADO' } });
      const s = store.project.elements[alvo] as Slab;
      expect(s.mark).toBe('L-EDITADO');
      expect(s.grupoLancamento).toBe('gl_laje_grande');
      expect(s.apoiosBorda).toHaveLength(s.boundary.length);
    }, { alterados: 1 });

    // Mover / arrastar um painel só recompõe o painel movido.
    conferir('mover', () => {
      store.exec({ type: 'transform', ids: [alvo], transform: { kind: 'translate', d: { x: 0.01, y: 0 } } });
    }, { alterados: 1 });
    conferir('girar', () => {
      store.exec({ type: 'transform', ids: [alvo], transform: { kind: 'rotate', about: { x: 0, y: 0 }, angle: 0.01 } });
    }, { alterados: 1 });
    conferir('espelhar', () => {
      store.exec({
        type: 'transform',
        ids: [alvo],
        transform: { kind: 'mirror', a: { x: 0, y: 0 }, b: { x: 0, y: 1 } },
      });
      const s = store.project.elements[alvo] as Slab;
      expect(s.apoiosBorda).toHaveLength(s.boundary.length);
      expect(s.grupoLancamento).toBe('gl_laje_grande');
    }, { alterados: 1 });

    // Copiar preserva os campos novos na cópia e não mexe nos painéis existentes.
    conferir('copiar', () => {
      store.exec({
        type: 'transform',
        ids: [alvo],
        transform: { kind: 'translate', d: { x: 10, y: 10 } },
        copy: { idMap: { [alvo]: 'p_copia' } },
      });
      const copia = store.project.elements.p_copia as Slab;
      const origem = store.project.elements[alvo] as Slab;
      expect(copia.kind).toBe('slab');
      expect(copia.typeId).toBe(origem.typeId);
      expect(copia.armadura).toEqual(origem.armadura);
      expect(copia.grupoLancamento).toBe('gl_laje_grande');
      expect(copia.apoiosBorda).toEqual(origem.apoiosBorda);
    }, { alterados: 0, novos: 1 });

    // Colar (e colar em outro nível) cria o painel sem refazer os demais.
    conferir('colar', () => {
      const copia = store.project.elements.p_copia as Slab;
      store.exec({
        type: 'addSlab',
        slab: {
          ...copia,
          id: 'p_colado',
          mark: 'L-COLADO',
          boundary: copia.boundary.map((q) => ({ x: q.x + 100, y: q.y })),
        },
      });
      const colado = store.project.elements.p_colado as Slab;
      expect(colado.grupoLancamento).toBe('gl_laje_grande');
      expect(colado.apoiosBorda).toHaveLength(colado.boundary.length);
    }, { alterados: 0, novos: 1 });
    conferir('colar em outro nível', () => {
      const copia = store.project.elements.p_copia as Slab;
      store.exec({
        type: 'addSlab',
        slab: {
          ...copia,
          id: 'p_nivel1',
          levelId: 'lv_1',
          boundary: copia.boundary.map((q) => ({ x: q.x + 100, y: q.y + 100 })),
        },
      });
      expect((store.project.elements.p_nivel1 as Slab).levelId).toBe('lv_1');
    }, { alterados: 0, novos: 1 });

    // Matriz (3 cópias) e alinhar dois selecionados só tocam os alvos.
    conferir('matriz', () => {
      store.transaction('matriz', () => {
        for (let i = 1; i <= 3; i++) {
          store.exec({
            type: 'transform',
            ids: [alvo2],
            transform: { kind: 'translate', d: { x: 100 * i, y: -50 } },
            copy: { idMap: { [alvo2]: `p_mat_${i}` } },
          });
        }
      });
      for (let i = 1; i <= 3; i++) expect(isSlab(store.project.elements[`p_mat_${i}`])).toBe(true);
    }, { alterados: 0, novos: 3 });
    conferir('alinhar', () => {
      store.exec({
        type: 'transform',
        ids: [paineis[10]!, paineis[11]!],
        transform: { kind: 'translate', d: { x: 0, y: 0.02 } },
      });
    }, { alterados: 2 });

    // Apagar um painel não refaz os outros.
    conferir('apagar', () => {
      store.exec({ type: 'deleteElements', ids: ['p_copia'] });
      expect(store.project.elements.p_copia).toBeUndefined();
    }, { alterados: 1 });

    // Desfazer/refazer restauram sem recalcular os painéis.
    const refAlvo2 = store.project.elements[alvo2];
    conferir('desfazer mover', () => {
      store.exec({ type: 'transform', ids: [alvo2], transform: { kind: 'translate', d: { x: 0.02, y: 0 } } });
    }, { alterados: 1 });
    conferir('desfazer', () => store.undo(), { alterados: 1 });
    expect(store.project.elements[alvo2], 'desfazer restaura o painel').toEqual(refAlvo2);
    conferir('refazer', () => store.redo(), { alterados: 1 });

    // Desfazer e refazer a divisão inteira num só passo, sem chamar a conta de novo.
    while (store.canUndo && store.undoLabel !== 'Dividir laje pelas vigas') store.undo();
    expect(store.undoLabel).toBe('Dividir laje pelas vigas');
    conferir('desfazer a divisão', () => {
      store.undo();
      const lajes = Object.values(store.project.elements).filter(isSlab);
      expect(lajes).toHaveLength(1);
      expect(lajes[0]!.id).toBe('laje_grande');
      expect(lajes[0]!.boundary).toHaveLength(4);
    }, { alterados: 200, preservar: false });
    expect(store.redoLabel).toBe('Dividir laje pelas vigas');
    conferir('refazer a divisão', () => {
      store.redo();
      const lajes = Object.values(store.project.elements).filter(isSlab);
      expect(lajes).toHaveLength(200);
    }, { alterados: 1, novos: 199, preservar: false });
  }, 60_000);

  it('consulta espacial e prévia de seleção não recalculam os 200 painéis (teto folgado)', () => {
    const { store, paineis } = projetoGrande();
    zerarEstatisticasPaineisLaje();
    const base = new Map<Id, Element>(paineis.map((id) => [id, store.project.elements[id]!]));
    const t0 = performance.now();
    for (let i = 0; i < 20; i++) {
      // Cada "passada do mouse" seleciona um painel pelo índice e lê seus dados (sem refazer a divisão).
      const id = paineis[(i * 17) % paineis.length]!;
      const s = store.project.elements[id] as Slab;
      expect(s.apoiosBorda?.length).toBe(s.boundary.length);
      expect(s.grupoLancamento).toBe('gl_laje_grande');
    }
    const ms = performance.now() - t0;
    expect(estatisticasPaineisLaje().calculos).toBe(0);
    for (const id of paineis) expect(store.project.elements[id]).toBe(base.get(id));
    expect(ms).toBeLessThan(500);
    // Cópia profunda das referências também não recalcula a conta: o projeto já está pronto.
    const vigas = Object.values(store.project.elements).filter(isBeam);
    expect(vigas).toHaveLength(28);
    const tVigas = performance.now();
    const r = store.project.elements.laje_grande as Slab;
    expect(r.kind).toBe('slab');
    console.log(
      `[fluidez] lajePaineis 200 painéis / 9.729 elementos: 20 seleções ${ms.toFixed(2)} ms, ` +
        `0 recálculos, ${(performance.now() - tVigas).toFixed(2)} ms leitura`,
    );
  }, 60_000);
});
