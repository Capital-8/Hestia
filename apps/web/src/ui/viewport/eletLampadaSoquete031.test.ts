import { beforeEach, describe, expect, it } from 'vitest';
import { caixaDoComponente } from '@hestia/engine';
import {
  createEmptyProject,
  familiaDaBiblioteca,
  isComponent,
  makeCeiling,
  matrizDoComponente,
  ProjectStore,
  type Component,
} from '@hestia/model';
import { useUi } from '../../editor/state.ts';
import { cancelarInsercaoBloco, confirmarInsercaoBloco, iniciarInsercaoBloco, moverInsercaoBloco } from './inserirBloco.ts';

/*
 * Inserção pela Biblioteca dos itens da ficha elet-fix-soquete (0.3.1), atualizada pela elet-fix-soquete2:
 * - lâmpada A60 perto de spot GU10 não encaixa, fica apoiada no forro (base em 2,5575 m) e o status diz GU10;
 * - T8 600 clicada na calha encaixa deitada nos bocais das pontas;
 * - luminária de forro modular fica com o topo rente à face inferior do forro (base em 2,4475 m, topo em 2,5575 m).
 */

function setupComForro(): ProjectStore {
  const store = new ProjectStore(createEmptyProject('fix-soquete'));
  const levelId = store.project.levels[0]!.id;
  store.exec({
    type: 'addCeiling',
    ceiling: makeCeiling({
      id: 'cf1', typeId: 'ct_gesso', levelId,
      boundary: [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 6 }, { x: 0, y: 6 }],
    }),
  });
  useUi.setState({ levelId, selection: [], view: '3d' });
  return store;
}

const el = (store: ProjectStore, id: string): Component => {
  const c = store.project.elements[id];
  if (!isComponent(c)) throw new Error(`não é componente: ${id}`);
  return c;
};

function adicionar(store: ProjectStore, id: string, familiaId: string, tipoId: string | null, x: number, y: number, z: number): void {
  const f = familiaDaBiblioteca(familiaId);
  if (!f) throw new Error(`família ausente: ${familiaId}`);
  if (!store.project.componentFamilies?.[familiaId]) store.exec({ type: 'upsertFamily', family: structuredClone(f) });
  store.exec({
    type: 'addComponent',
    component: { id, kind: 'component', familyId: familiaId, typeId: tipoId, levelId: 'lv_0', x, y, z, rotation: 0, mirrored: false, mark: id },
  });
}

describe('elet-fix-soquete pela inserção da Biblioteca', () => {
  beforeEach(() => cancelarInsercaoBloco());

  it('A60 perto de spot GU10 fica apoiada no forro (2,5575 m) e o status informa o tipo GU10', () => {
    const store = setupComForro();
    adicionar(store, 'spot', 'fam_luminaria_spot_embutido', 'dn20', 3, 2, 0);
    const sx = 3.045;
    const sy = 2.045;

    iniciarInsercaoBloco('fam_lampada', 'clique', store, { tipoId: 'a60_led' });
    const mov = moverInsercaoBloco({ x: sx, y: sy }, { semEncaixe: true });
    expect(mov).not.toBeNull();
    expect(mov!.rascunho.z).toBe(2.5575);
    expect(String(useUi.getState().status)).toContain('GU10');
    const id = confirmarInsercaoBloco(false, store);
    expect(id).not.toBeNull();
    expect(el(store, id!).z).toBe(2.5575);
  });

  it('T8 600 clicada na calha encaixa no bocal da ponta, deitada ao longo da calha', () => {
    const store = new ProjectStore(createEmptyProject('fix-calha'));
    useUi.setState({ levelId: 'lv_0', selection: [], view: 'plan' });
    adicionar(store, 'calha', 'fam_luminaria_calha_t8', 't8_1x600', 4, 2, 2.4875);
    // Registra a calha no projeto e também a família da lâmpada para resolver a ligação.
    const famCalha = familiaDaBiblioteca('fam_luminaria_calha_t8')!;
    expect(store.project.componentFamilies?.fam_luminaria_calha_t8?.id).toBe(famCalha.id);

    iniciarInsercaoBloco('fam_lampada', 'clique', store, { tipoId: 't8_600' });
    moverInsercaoBloco({ x: 4.3, y: 2.06 }, { semEncaixe: true });
    const id = confirmarInsercaoBloco(false, store)!;
    const lampada = el(store, id);
    expect(lampada.x).toBeCloseTo(4, 6);
    expect(lampada.y).toBeCloseTo(2.06, 6);
    expect(lampada.z).toBeCloseTo(2.5176, 6);
    const m = matrizDoComponente(lampada);
    expect(m[8]).toBeCloseTo(1, 6);
    expect(m[9]).toBeCloseTo(0, 6);
    expect(m[10]).toBeCloseTo(0, 6);
  });

  it('forro modular fica rente ao forro: topo em 2,5575 m e base em 2,4475 m, sem ultrapassar os 2,60 m', () => {
    const store = setupComForro();
    iniciarInsercaoBloco('fam_luminaria_forro_modular', 'clique', store);
    moverInsercaoBloco({ x: 3, y: 4 }, { semEncaixe: false });
    const id = confirmarInsercaoBloco(false, store)!;
    const c = el(store, id);
    expect(c.z).toBeCloseTo(2.4475, 6);
    const caixa = caixaDoComponente(store.project, c)!;
    expect(caixa.min[2]).toBeCloseTo(2.4475, 6);
    expect(caixa.max[2]).toBeCloseTo(2.5575, 6);
    expect(caixa.max[2]).toBeLessThanOrEqual(2.6 + 1e-9);
  });
});
