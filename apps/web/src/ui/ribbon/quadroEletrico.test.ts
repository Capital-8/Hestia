import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject, makeWall, ProjectStore } from '@hestia/model';
import { useUi } from '../../editor/state.ts';
import { cancelarInsercaoBloco, confirmarInsercaoBloco, moverInsercaoBloco, useInsercaoBloco } from '../viewport/inserirBloco.ts';
import { iniciarQuadroEletrico } from './quadroEletrico.ts';

/*
 * Onda 1 (0.2.9): a prévia do quadro de distribuição mostra a pose que o clique grava (centro na altura da nota de projeto),
 * pelo MESMO planejador (`planejarQuadroDoClique`). Antes a prévia ficava no piso e o quadro nascia a 1,25 m.
 */

describe('quadro de distribuição: prévia = clique', () => {
  beforeEach(() => cancelarInsercaoBloco());

  it('a prévia já está na altura final e o quadro gravado coincide (x, y, z, giro, altura)', () => {
    const store = new ProjectStore(createEmptyProject('quadro'));
    const levelId = store.project.levels[0]!.id;
    store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId, a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, height: 2.8 }) });
    useUi.setState({ levelId, selection: [], view: 'plan' });
    expect(iniciarQuadroEletrico(store)).toBe(true);
    moverInsercaoBloco({ x: 3, y: 0.05 }, { semEncaixe: true });
    const previa = useInsercaoBloco.getState().ativo!.rascunho;
    const id = confirmarInsercaoBloco(false, store)!;
    expect(id).toBeTruthy();
    const q = store.project.elements[id] as { x: number; y: number; z: number; rotation: number; values?: Record<string, unknown> };
    expect(q.x).toBeCloseTo(previa.x, 9);
    expect(q.y).toBeCloseTo(previa.y, 9);
    expect(q.z).toBeCloseTo(previa.z, 9);
    expect(q.rotation).toBeCloseTo(previa.rotation, 9);
    // Junção elet-hosp (hInst): o centro do quadro fica na altura da nota em `values.hInst` (padrão 1,50 m), com z = 0.
    expect(Number(q.values?.hInst) / 1000).toBeGreaterThan(1);
    expect(Number(previa.values?.hInst ?? 0)).toBeCloseTo(Number(q.values?.hInst), 9);
  });
});
