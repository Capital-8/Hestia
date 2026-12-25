import { describe, expect, it } from 'vitest';
import {
  armaduraEfetiva,
  createEmptyProject,
  estatisticasCacheArmadura,
  limparEstatisticasCacheArmadura,
  makeBeam,
  makeColumn,
  makeLevel,
  ProjectStore,
  type ArmaduraDef,
  type Element,
  type Id,
  type Project,
} from '@hestia/model';
import { planoDaLinhaDeCorte, projetarArmaduras } from './index.ts';

const REGRAS_PILAR: ArmaduraDef[] = [
  { papel: 'longitudinal', direcao: 'vertical', bitolaMm: 12.5, quantidade: 4, face: 'ambas' },
  { papel: 'estribo', direcao: 'horizontal', bitolaMm: 5, espacamentoCm: 15 },
];

const REGRAS_VIGA: ArmaduraDef[] = [
  { papel: 'longitudinal', face: 'superior', bitolaMm: 10, quantidade: 2 },
  { papel: 'longitudinal', face: 'inferior', bitolaMm: 10, quantidade: 2 },
  { papel: 'estribo', bitolaMm: 5, espacamentoCm: 15 },
  { papel: 'pele', face: 'laterais', bitolaMm: 6.3, espacamentoCm: 20 },
];

/** Projeto grande: 10 pavimentos × 40 elementos (20 pilares + 20 vigas) = 400 elementos armados. */
function projetoGrande(): ProjectStore {
  const p = createEmptyProject('Fluidez corte de armaduras');
  p.levels = Array.from({ length: 10 }, (_, i) => makeLevel({ id: `lv_${i}`, name: `Pav. ${i + 1}`, elevation: i * 3 }));
  p.columnTypes!['ct_conc_20x40'] = { ...p.columnTypes!['ct_conc_20x40']!, armadura: REGRAS_PILAR };
  p.beamTypes!['bt_conc_15x40'] = { ...p.beamTypes!['bt_conc_15x40']!, armadura: REGRAS_VIGA };
  const elements: Record<Id, Element> = {};
  let order = 1;
  for (let lv = 0; lv < 10; lv++) {
    for (let k = 0; k < 20; k++) {
      const x = k * 4;
      const y = lv * 6;
      const cid = `c_${lv}_${k}`;
      elements[cid] = {
        ...makeColumn({ id: cid, typeId: 'ct_conc_20x40', levelId: `lv_${lv}`, at: { x, y }, height: 3 }),
        order: order++,
      } as Element;
      const bid = `b_${lv}_${k}`;
      elements[bid] = {
        ...makeBeam({ id: bid, typeId: 'bt_conc_15x40', levelId: `lv_${lv}`, a: { x, y }, b: { x: x + 3.6, y }, zOffset: 3 }),
        order: order++,
      } as Element;
    }
  }
  p.elements = elements;
  return new ProjectStore(p);
}

function idsTocados(antes: Project, depois: Project): Id[] {
  const todos = new Set([...Object.keys(antes.elements), ...Object.keys(depois.elements)]);
  return [...todos].filter((id) => antes.elements[id] !== depois.elements[id]);
}

describe('fluidez: 10 pavimentos, 400 elementos com armadura', () => {
  it('primeira projeção calcula 400 elementos; repetir/desenhar/selecionar não recalcula nenhum', () => {
    const s = projetoGrande();
    expect(Object.keys(s.project.elements)).toHaveLength(400);
    const plano = planoDaLinhaDeCorte({ x: -5, y: -20 }, { x: 100, y: -20 }, 100, {
      janela: { uMin: -10, uMax: 200, vMin: -1, vMax: 40 },
      modo: 'elevacao',
    });
    limparEstatisticasCacheArmadura();
    const t0 = performance.now();
    const r1 = projetarArmaduras(s.project, plano);
    const dt1 = performance.now() - t0;
    const st1 = estatisticasCacheArmadura();
    expect(r1.primitivas.length).toBeGreaterThan(0);
    expect(st1.calculos).toBe(400);
    expect(st1.acertos).toBe(0);
    expect(dt1).toBeLessThan(8000);

    const t1 = performance.now();
    const r2 = projetarArmaduras(s.project, plano);
    const dt2 = performance.now() - t1;
    const st2 = estatisticasCacheArmadura();
    expect(r2.primitivas).toEqual(r1.primitivas);
    expect(st2.calculos).toBe(400);
    expect(st2.acertos).toBe(400);
    expect(dt2).toBeLessThan(3000);

    // Selecionar/ler propriedades não gera armadura nem recalcula ninguém.
    const antesLeitura = estatisticasCacheArmadura();
    for (const id of ['c_0_0', 'b_0_1', 'c_5_3', 'b_9_19']) {
      const e = s.project.elements[id]!;
      if (e.kind !== 'column' && e.kind !== 'beam') throw new Error('elemento inesperado');
      const tipo = e.kind === 'column' ? s.project.columnTypes?.[e.typeId] : s.project.beamTypes?.[e.typeId];
      expect(armaduraEfetiva(e as never, tipo as never).length).toBeGreaterThan(0);
    }
    expect(estatisticasCacheArmadura()).toEqual(antesLeitura);

    console.log(
      `[fluidez] det-corte-armaduras 400 elementos: 1ª projeção ${st1.calculos} cálculos/${dt1.toFixed(1)} ms; ` +
        `2ª projeção ${st2.calculos - st1.calculos} cálculos (${st2.acertos - st1.acertos} reusos)/${dt2.toFixed(1)} ms`,
    );
  }, 30000);

  it('mover, girar, espelhar, copiar, matriz, alinhar, editar, apagar, desfazer, refazer e inserir recalculam só o alvo', () => {
    const s = projetoGrande();
    const plano = planoDaLinhaDeCorte({ x: -5, y: -20 }, { x: 100, y: -20 }, 100, {
      janela: { uMin: -10, uMax: 200, vMin: -1, vMax: 40 },
      modo: 'elevacao',
    });
    // Aquece o cache (1 cálculo por elemento).
    projetarArmaduras(s.project, plano);
    limparEstatisticasCacheArmadura();

    const tempos: Array<[string, number]> = [];
    const medir = (nome: string, fn: () => void, maxCalculos: number): void => {
      const antesProj = s.project;
      const antes = estatisticasCacheArmadura();
      fn();
      const tocados = idsTocados(antesProj, s.project);
      const t0 = performance.now();
      projetarArmaduras(s.project, plano);
      const dt = performance.now() - t0;
      tempos.push([nome, dt]);
      const depois = estatisticasCacheArmadura();
      const calculos = depois.calculos - antes.calculos;
      const acertos = depois.acertos - antes.acertos;
      expect(calculos, `${nome}: cálculos`).toBeLessThanOrEqual(maxCalculos);
      expect(calculos, `${nome}: reaproveita os demais`).toBeLessThan(400);
      expect(acertos, `${nome}: reusos`).toBeGreaterThanOrEqual(390);
      expect(dt, `${nome}: tempo`).toBeLessThan(4000);
      expect(tocados.filter((id) => s.project.elements[id] !== undefined).length).toBeLessThanOrEqual(maxCalculos);
    };

    medir('inserir', () => {
      s.exec({
        type: 'addColumn',
        column: makeColumn({ id: 'novo', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 99, y: 99 }, marca: 'P999' }),
      });
    }, 1);
    medir('mover', () => {
      s.exec({ type: 'transform', ids: ['c_0_0'], transform: { kind: 'translate', d: { x: 0.5, y: 0.25 } } });
    }, 1);
    medir('girar', () => {
      // Gira em torno do próprio início: a viga não vai parar sob outro pilar (o caso de apoio tem teste próprio abaixo).
      s.exec({ type: 'transform', ids: ['b_0_1'], transform: { kind: 'rotate', about: { x: 4, y: 0 }, angle: Math.PI / 2 } });
    }, 1);
    medir('espelhar', () => {
      s.exec({ type: 'transform', ids: ['b_0_2'], transform: { kind: 'mirror', a: { x: 0, y: 0 }, b: { x: 0, y: 1 } } });
    }, 1);
    medir('copiar', () => {
      s.exec({
        type: 'transform',
        ids: ['c_0_0'],
        transform: { kind: 'translate', d: { x: 1, y: 1 } },
        copy: { idMap: { c_0_0: 'c_0_0_copia' } },
      });
    }, 1);
    medir('matriz', () => {
      s.transaction('matriz', () => {
        for (let i = 1; i <= 3; i++) {
          s.exec({
            type: 'transform',
            ids: ['b_0_3'],
            transform: { kind: 'translate', d: { x: 0.2 * i, y: 0 } },
            copy: { idMap: { b_0_3: `b_0_3_m${i}` } },
          });
        }
      });
    }, 3);
    medir('alinhar', () => {
      s.exec({ type: 'transform', ids: ['c_0_1'], transform: { kind: 'translate', d: { x: 1, y: 0 } } });
    }, 1);
    medir('editar armadura', () => {
      s.exec({ type: 'setElementArmadura', ids: ['b_0_4'], armadura: REGRAS_VIGA, recobrimentoMm: 30 });
    }, 1);
    medir('apagar', () => {
      s.exec({ type: 'deleteElements', ids: ['c_0_2'] });
    }, 0);
    medir('desfazer', () => {
      s.undo();
    }, 1);
    medir('refazer', () => {
      s.redo();
    }, 0);

    const total = tempos.reduce((acc, [, ms]) => acc + ms, 0);
    expect(total).toBeLessThan(15000);
    console.log(
      `[fluidez] det-corte-armaduras modificações 400 elementos: ${tempos
        .map(([n, ms]) => `${n} ${ms.toFixed(1)} ms`)
        .join(', ')} (total ${total.toFixed(1)} ms)`,
    );
  }, 30000);

  it('girar uma viga para debaixo de um pilar recalcula só a viga e o pilar que passa a apoiar', () => {
    const s = projetoGrande();
    const plano = planoDaLinhaDeCorte({ x: -5, y: -20 }, { x: 100, y: -20 }, 100, {
      janela: { uMin: -10, uMax: 200, vMin: -1, vMax: 40 },
      modo: 'elevacao',
    });
    projetarArmaduras(s.project, plano);
    limparEstatisticasCacheArmadura();
    // Em torno da origem, b_0_1 passa a ficar (topo em z = 3) sob o pilar c_1_0 em (0, 6).
    s.exec({ type: 'transform', ids: ['b_0_1'], transform: { kind: 'rotate', about: { x: 0, y: 0 }, angle: Math.PI / 2 } });
    const r = projetarArmaduras(s.project, plano);
    const st = estatisticasCacheArmadura();
    expect(st.calculos).toBe(2);
    expect(st.acertos).toBe(398);
    expect(r.avisos.join('\n')).toContain('Elemento c_1_0: 4 barra(s) do pilar sem concreto de viga embaixo');
  }, 30000);
});
