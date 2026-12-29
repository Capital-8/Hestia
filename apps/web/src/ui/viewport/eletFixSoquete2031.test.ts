import { beforeEach, describe, expect, it } from 'vitest';
import { caixaDoComponente } from '@hestia/engine';
import {
  createEmptyProject,
  isComponent,
  makeCeiling,
  matrizDoComponente,
  ProjectStore,
  type Component,
  type Id,
} from '@hestia/model';
import { reencaixarLampadasPorTrocaDeTipo } from '@hestia/tools';
import { useUi } from '../../editor/state.ts';
import { cancelarInsercaoBloco, confirmarInsercaoBloco, iniciarInsercaoBloco, moverInsercaoBloco } from './inserirBloco.ts';

/*
 * Ficha elet-fix-soquete2 (0.3.1): reprodução pelo caminho da Biblioteca (o mesmo do clique real da conferência visual).
 * Forro de gesso a 2,60 m: face inferior 2,5575 m, topo 2,60 m.
 * 1) A60 solta fica no forro (base na face inferior, bulbo para baixo), sem flutuar em 2,20 m;
 * 2) T8 solta fica deitada no forro, centrada no clique, sem atravessar nem ficar vertical;
 * 3) A60 junto do spot embutido GU10 é recusada com aviso GU10 e fica no forro, nunca em 2,20 m;
 * 4) T8 na calha T8 entra no bocal e fica deitada dentro da calha mesmo trocando o tipo depois de inserida;
 * 5) A60 no plafon fica deitada dentro do bojo;
 * 6) forro modular fica rente ao forro (topo na face inferior 2,5575 m), sem subir acima de 2,60 m;
 * 7) GU10 no spot embutido fica dentro do corpo do spot.
 * Números literais escritos à mão; nada é calculado pelo código testado.
 */

function setupComForro(): ProjectStore {
  const store = new ProjectStore(createEmptyProject('fix-soquete2'));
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

const el = (store: ProjectStore, id: Id): Component => {
  const c = store.project.elements[id];
  if (!isComponent(c)) throw new Error(`não é componente: ${id}`);
  return c;
};

const caixa = (store: ProjectStore, id: Id) => {
  const c = caixaDoComponente(store.project, el(store, id));
  if (!c) throw new Error(`sem caixa: ${id}`);
  return c;
};

function inserir(store: ProjectStore, familiaId: Id, ponto: { x: number; y: number }, tipoId?: Id): { id: Id; status: string } {
  const ok = iniciarInsercaoBloco(familiaId, 'clique', store, tipoId ? { tipoId } : {});
  expect(ok, familiaId).toBe(true);
  moverInsercaoBloco(ponto, { semEncaixe: false });
  const status = String(useUi.getState().status);
  const id = confirmarInsercaoBloco(false, store);
  expect(id, familiaId).not.toBeNull();
  return { id: id!, status };
}

describe('elet-fix-soquete2: clique real pela Biblioteca com forro de gesso', () => {
  beforeEach(() => cancelarInsercaoBloco());

  it('A60 solta fica no forro com o bulbo para baixo (2,4495 a 2,5575 m) e avisa que está fora de soquete', () => {
    const store = setupComForro();
    const { id, status } = inserir(store, 'fam_lampada', { x: 5, y: 3 }, 'a60_led');
    const c = el(store, id);
    expect(c.x).toBeCloseTo(5, 6);
    expect(c.y).toBeCloseTo(3, 6);
    expect(c.z).toBeCloseTo(2.5575, 6);
    expect(status).toMatch(/fora de soquete/i);
    const b = caixa(store, id);
    expect(b.min[2]).toBeCloseTo(2.4495, 6);
    expect(b.max[2]).toBeCloseTo(2.5575, 6);
    expect(b.max[2]).toBeLessThanOrEqual(2.5575 + 1e-9);
    expect(matrizDoComponente(c)[10]).toBeCloseTo(-1, 6);
  });

  it('T8 solta fica deitada no forro, centrada no clique, entre 2,5275 e 2,5575 m, sem atravessar o forro', () => {
    const store = setupComForro();
    const { id, status } = inserir(store, 'fam_lampada', { x: 5, y: 3 }, 't8_600');
    const c = el(store, id);
    expect(status).toMatch(/fora de soquete/i);
    const m = matrizDoComponente(c);
    expect(m[10]).toBeCloseTo(0, 6);
    expect(Math.abs(m[8]!)).toBeCloseTo(1, 6);
    const b = caixa(store, id);
    expect(b.min[0]).toBeCloseTo(4.7, 6);
    expect(b.max[0]).toBeCloseTo(5.3, 6);
    expect(b.min[1]).toBeCloseTo(2.985, 6);
    expect(b.max[1]).toBeCloseTo(3.015, 6);
    expect(b.min[2]).toBeCloseTo(2.5275, 6);
    expect(b.max[2]).toBeCloseTo(2.5575, 6);
    expect(b.max[2]).toBeLessThanOrEqual(2.5575 + 1e-9);
  });

  it('A60 junto do spot embutido GU10 é recusada com aviso GU10 e fica no forro, não em 2,20 m', () => {
    const store = setupComForro();
    inserir(store, 'fam_luminaria_spot_embutido', { x: 3, y: 2 });
    const { id, status } = inserir(store, 'fam_lampada', { x: 3, y: 2 }, 'a60_led');
    expect(status).toMatch(/GU10/);
    const b = caixa(store, id);
    expect(b.min[2]).toBeCloseTo(2.4495, 6);
    expect(b.max[2]).toBeCloseTo(2.5575, 6);
    expect(b.max[2]).toBeLessThanOrEqual(2.5575 + 1e-9);
  });

  it('T8 clicada na calha entra no bocal, deitada dentro da calha, mesmo trocando o tipo após inserir', () => {
    const store = setupComForro();
    store.derive = (before, after, patches) => reencaixarLampadasPorTrocaDeTipo(before, after, patches);
    inserir(store, 'fam_luminaria_calha_t8', { x: 4, y: 2 }, 't8_1x600');
    // Caminho da conferência: a lâmpada entra pelo tipo padrão (A60) e depois o tipo vira T8 600.
    const { id } = inserir(store, 'fam_lampada', { x: 4.3, y: 2.06 });
    expect(el(store, id).z).toBeCloseTo(2.5575, 6);
    store.exec({ type: 'updateComponent', id, patch: { typeId: 't8_600' } });
    const c = el(store, id);
    expect(c.x).toBeCloseTo(4, 6);
    expect(c.y).toBeCloseTo(2.06, 6);
    expect(c.z).toBeCloseTo(2.5176, 6);
    const m = matrizDoComponente(c);
    expect(m[8]).toBeCloseTo(1, 6);
    expect(m[9]).toBeCloseTo(0, 6);
    expect(m[10]).toBeCloseTo(0, 6);
    const b = caixa(store, id);
    expect(b.min[0]).toBeGreaterThanOrEqual(4 - 1e-6);
    expect(b.max[0]).toBeLessThanOrEqual(4.6 + 1e-6);
    expect(b.min[2]).toBeGreaterThanOrEqual(2.4875 - 1e-6);
    expect(b.max[2]).toBeLessThanOrEqual(2.5575 + 1e-6);
  });

  it('A60 no plafon fica deitada dentro do bojo (x 1,646–1,754; z 2,4875–2,5475)', () => {
    const store = setupComForro();
    const plafon = inserir(store, 'fam_luz_plafon', { x: 1.7, y: 2.0 });
    const { id } = inserir(store, 'fam_lampada', { x: 1.7, y: 2.0 }, 'a60_led');
    const c = el(store, id);
    expect(c.x).toBeCloseTo(1.646, 6);
    expect(c.y).toBeCloseTo(2, 6);
    expect(c.z).toBeCloseTo(2.5175, 6);
    const m = matrizDoComponente(c);
    expect(m[8]).toBeCloseTo(1, 6);
    expect(m[10]).toBeCloseTo(0, 6);
    const b = caixa(store, id);
    expect(b.min[0]).toBeCloseTo(1.646, 6);
    expect(b.max[0]).toBeCloseTo(1.754, 6);
    expect(b.min[2]).toBeCloseTo(2.4875, 6);
    expect(b.max[2]).toBeCloseTo(2.5475, 6);
    const bp = caixa(store, plafon.id);
    expect(b.min[0]).toBeGreaterThanOrEqual(bp.min[0] - 1e-6);
    expect(b.max[0]).toBeLessThanOrEqual(bp.max[0] + 1e-6);
    expect(b.min[2]).toBeGreaterThanOrEqual(bp.min[2] - 1e-6);
    expect(b.max[2]).toBeLessThanOrEqual(bp.max[2] + 1e-6);
  });

  it('forro modular fica rente ao forro: topo em 2,5575 m (rente à face) e nada acima de 2,60 m', () => {
    const store = setupComForro();
    const { id } = inserir(store, 'fam_luminaria_forro_modular', { x: 3, y: 4 });
    const b = caixa(store, id);
    expect(b.min[2]).toBeCloseTo(2.4475, 6);
    expect(b.max[2]).toBeCloseTo(2.5575, 6);
    expect(b.max[2]).toBeLessThanOrEqual(2.6 + 1e-9);
  });

  it('GU10 no spot embutido fica dentro do corpo do spot, no soquete elevado', () => {
    const store = setupComForro();
    const spot = inserir(store, 'fam_luminaria_spot_embutido', { x: 3, y: 2 });
    const { id } = inserir(store, 'fam_lampada', { x: 3.045, y: 2.045 }, 'gu10');
    const c = el(store, id);
    expect(c.x).toBeCloseTo(3.045, 6);
    expect(c.y).toBeCloseTo(2.045, 6);
    // Ficha elet-soquete3: boca a 1 mm do plano dos pinos do sub-corpo (hInst + A - 1 = 2,561 m + 0,0575 m).
    expect(c.z).toBeCloseTo(2.6185, 6);
    const b = caixa(store, id);
    const bs = caixa(store, spot.id);
    expect(b.min[2]).toBeGreaterThanOrEqual(bs.min[2] - 1e-6);
    expect(b.max[2]).toBeLessThanOrEqual(bs.max[2] + 1e-6);
    expect(b.min[2]).toBeCloseTo(2.5655, 6);
    const m = matrizDoComponente(c);
    expect(m[10]).toBeCloseTo(-1, 6);
  });
});
