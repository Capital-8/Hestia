import { describe, expect, it } from 'vitest';
import {
  armaduraEfetiva,
  createEmptyProject,
  makeBeam,
  makeColumn,
  makeFooting,
  makeLevel,
  ProjectStore,
  type ArmaduraDef,
  type Element,
  type Id,
  type Project,
} from '@hestia/model';
import { planoDaLinhaDeCorte, projetarArmaduras } from './index.ts';
import { contagemGeracoesArmadura } from './cache.ts';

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
const REGRAS_SAPATA: ArmaduraDef[] = [
  { papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 10, espacamentoCm: 20 },
  { papel: 'malha', direcao: 'y', face: 'inferior', bitolaMm: 10, espacamentoCm: 20 },
  { papel: 'arranque', bitolaMm: 12.5, quantidade: 4, gancho: 90 },
];

/** Projeto grande: 10 pavimentos × (8 pilares + 8 vigas + 4 sapatas com arranque) = 200 elementos armados. */
function projetoGrande(): ProjectStore {
  const p = createEmptyProject('Fluidez corte detalhes');
  p.levels = Array.from({ length: 10 }, (_, i) => makeLevel({ id: `lv_${i}`, name: `Pav. ${i + 1}`, elevation: i * 3 }));
  p.columnTypes!['ct_conc_20x40'] = { ...p.columnTypes!['ct_conc_20x40']!, armadura: REGRAS_PILAR };
  p.beamTypes!['bt_conc_15x40'] = { ...p.beamTypes!['bt_conc_15x40']!, armadura: REGRAS_VIGA };
  p.footingTypes!['ft_iso_100x100'] = { ...p.footingTypes!['ft_iso_100x100']!, armadura: REGRAS_SAPATA };
  const elements: Record<Id, Element> = {};
  let order = 1;
  for (let lv = 0; lv < 10; lv++) {
    for (let k = 0; k < 8; k++) {
      const x = k * 4;
      const y = lv * 30;
      const cid = `c_${lv}_${k}`;
      elements[cid] = {
        ...makeColumn({ id: cid, typeId: 'ct_conc_20x40', levelId: `lv_${lv}`, at: { x, y }, height: 3 }),
        order: order++,
      } as Element;
      const bid = `b_${lv}_${k}`;
      elements[bid] = {
        ...makeBeam({ id: bid, typeId: 'bt_conc_15x40', levelId: `lv_${lv}`, a: { x, y }, b: { x: x + 3, y }, zOffset: 3 }),
        order: order++,
      } as Element;
    }
    for (let k = 0; k < 4; k++) {
      const fid = `f_${lv}_${k}`;
      elements[fid] = {
        ...makeFooting({ id: fid, typeId: 'ft_iso_100x100', levelId: `lv_${lv}`, at: { x: k * 4, y: lv * 30 }, columnId: `c_${lv}_${k}` }),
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

describe('fluidez: corte/detalhes em projeto grande (200 elementos, 10 pavimentos)', () => {
  it('primeira projeção calcula 200 elementos; repetir e ler propriedades não recalcula nenhum', () => {
    const s = projetoGrande();
    expect(Object.keys(s.project.elements)).toHaveLength(200);
    const plano = planoDaLinhaDeCorte({ x: -5, y: -20 }, { x: 100, y: -20 }, 100, {
      janela: { uMin: -10, uMax: 60, vMin: -2, vMax: 36 },
      modo: 'elevacao',
    });
    contagemGeracoesArmadura.total = 0;
    contagemGeracoesArmadura.porElemento.clear();
    const t0 = performance.now();
    const r1 = projetarArmaduras(s.project, plano);
    const dt1 = performance.now() - t0;
    const calculos1 = contagemGeracoesArmadura.total;
    expect(r1.primitivas.length).toBeGreaterThan(0);
    expect(r1.linhas.some((l) => l.papel === 'arranque')).toBe(true);
    expect(r1.linhas.some((l) => l.papel === 'pele')).toBe(true);
    expect(r1.linhas.some((l) => l.gancho?.anguloGraus === 135)).toBe(true);
    expect(calculos1).toBe(200);
    expect(dt1).toBeLessThan(8000);

    const t1 = performance.now();
    const r2 = projetarArmaduras(s.project, plano);
    const dt2 = performance.now() - t1;
    expect(r2.primitivas).toEqual(r1.primitivas);
    expect(contagemGeracoesArmadura.total).toBe(200);
    expect(dt2).toBeLessThan(3000);

    for (const id of ['c_0_0', 'b_0_1', 'f_0_0', 'b_9_7']) {
      const e = s.project.elements[id]!;
      const tipo =
        e.kind === 'column' ? s.project.columnTypes?.[e.typeId] :
        e.kind === 'beam' ? s.project.beamTypes?.[e.typeId] :
        e.kind === 'footing' ? s.project.footingTypes?.[e.typeId] :
        undefined;
      expect(armaduraEfetiva(e as never, tipo as never).length).toBeGreaterThan(0);
    }
    expect(contagemGeracoesArmadura.total).toBe(200);
    console.log(
      `[fluidez] det-corte-detalhes 200 elementos: 1ª projeção ${calculos1} cálculos/${dt1.toFixed(1)} ms; ` +
        `2ª projeção ${contagemGeracoesArmadura.total - calculos1} cálculos (200 reusos)/${dt2.toFixed(1)} ms`,
    );
  }, 30000);

  it('mover, selecionar e inserir, além das ferramentas de Modificar, recalculam só o alvo', () => {
    const s = projetoGrande();
    const plano = planoDaLinhaDeCorte({ x: -5, y: -20 }, { x: 100, y: -20 }, 100, {
      janela: { uMin: -10, uMax: 60, vMin: -2, vMax: 36 },
      modo: 'elevacao',
    });
    projetarArmaduras(s.project, plano);
    contagemGeracoesArmadura.total = 0;
    contagemGeracoesArmadura.porElemento.clear();

    const tempos: Array<[string, number]> = [];
    const medir = (nome: string, fn: () => void, maxCalculos: number): void => {
      const antesProj = s.project;
      const antes = contagemGeracoesArmadura.total;
      fn();
      const tocados = idsTocados(antesProj, s.project);
      const t0 = performance.now();
      projetarArmaduras(s.project, plano);
      const dt = performance.now() - t0;
      tempos.push([nome, dt]);
      const calculos = contagemGeracoesArmadura.total - antes;
      expect(calculos, `${nome}: cálculos`).toBeLessThanOrEqual(maxCalculos);
      expect(calculos, `${nome}: reaproveita os demais`).toBeLessThan(200);
      expect(dt, `${nome}: tempo`).toBeLessThan(4000);
      expect(tocados.filter((id) => s.project.elements[id] !== undefined).length).toBeLessThanOrEqual(maxCalculos);
    };

    medir('selecionar', () => {}, 0);
    medir('inserir pilar', () => {
      s.exec({ type: 'addColumn', column: makeColumn({ id: 'novo', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 99, y: 99 } }) });
    }, 1);
    medir('mover viga com pele', () => {
      s.exec({ type: 'transform', ids: ['b_0_1'], transform: { kind: 'translate', d: { x: 0.5, y: 0.25 } } });
    }, 1);
    medir('girar viga com pele', () => {
      s.exec({ type: 'transform', ids: ['b_0_2'], transform: { kind: 'rotate', about: { x: 0, y: 0 }, angle: Math.PI / 2 } });
    }, 1);
    medir('espelhar viga com pele', () => {
      s.exec({ type: 'transform', ids: ['b_0_3'], transform: { kind: 'mirror', a: { x: 0, y: 0 }, b: { x: 0, y: 1 } } });
    }, 1);
    medir('copiar pilar', () => {
      s.exec({
        type: 'transform',
        ids: ['c_0_7'],
        transform: { kind: 'translate', d: { x: 1, y: 1 } },
        copy: { idMap: { c_0_7: 'c_0_7_copia' } },
      });
    }, 1);
    medir('matriz', () => {
      s.transaction('matriz', () => {
        for (let i = 1; i <= 3; i++) {
          s.exec({
            type: 'transform',
            ids: ['b_0_4'],
            transform: { kind: 'translate', d: { x: 0.2 * i, y: 0 } },
            copy: { idMap: { b_0_4: `b_0_4_m${i}` } },
          });
        }
      });
    }, 3);
    medir('alinhar', () => {
      s.exec({ type: 'transform', ids: ['c_0_6'], transform: { kind: 'translate', d: { x: 1, y: 0 } } });
    }, 1);
    medir('editar armadura', () => {
      s.exec({ type: 'setElementArmadura', ids: ['b_0_5'], armadura: REGRAS_VIGA, recobrimentoMm: 30 });
    }, 1);
    medir('inserir sapata com arranque', () => {
      s.exec({ type: 'addFooting', footing: makeFooting({ id: 'f_nova', typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: 20, y: 0 }, columnId: 'c_0_0' }) });
    }, 1);
    medir('apagar', () => {
      s.exec({ type: 'deleteElements', ids: ['c_0_5'] });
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
      `[fluidez] det-corte-detalhes modificações 200 elementos: ${tempos
        .map(([n, ms]) => `${n} ${ms.toFixed(1)} ms`)
        .join(', ')} (total ${total.toFixed(1)} ms)`,
    );
  }, 30000);
});
