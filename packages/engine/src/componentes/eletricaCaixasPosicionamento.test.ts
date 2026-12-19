import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, isComponent, levelElevation, makeWall, matrizDoComponente, ProjectStore, zInicialNoNivel, type Component, type Familia } from '@hestia/model';
import { v2 } from '@hestia/geom';
import { caixaLocalDoComponente } from './encaixeProjeto.ts';
import { encaixarNaParede } from './encaixeParede.ts';
import { resolverComponente } from './instancia.ts';

/*
 * Posicionamento das caixas reais (ficha elet-caixas): as de embutir encostam a face aberta (y = 0) na parede e entram na
 * espessura; a de sobrepor encosta o fundo (y = 0 do envelope, corpo para −Y) na parede e fica para a sala; a de piso fica
 * abaixo da face do piso com a tampa em z = hInst; a de luminária fica acima do forro com a frente em z = 0. O encaixe de
 * `encaixeParede.ts` encosta o fundo (max y) no lado livre, que é exatamente a face de contato da sobrepor.
 */

const MEIA_ALVENARIA = 0.092;

function cena(): ProjectStore {
  const store = new ProjectStore(createEmptyProject('caixas'));
  store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 6, y: 0 } }) });
  return store;
}

function familia(store: ProjectStore, id: string): Familia {
  const f = familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  store.exec({ type: 'upsertFamily', family: structuredClone(f) });
  return f;
}

function adicionar(store: ProjectStore, id: string, familiaId: string, extra: Partial<Omit<Component, 'id' | 'kind' | 'order'>>): Component {
  familia(store, familiaId);
  store.exec({ type: 'addComponent', component: { id, kind: 'component', familyId: familiaId, typeId: null, levelId: 'lv_0', x: 2, y: 2, z: 0, rotation: 0, mirrored: false, mark: id, ...extra } });
  const c = store.project.elements[id];
  if (!isComponent(c)) throw new Error(`componente ausente: ${id}`);
  return c;
}

/** Caixa do mundo (m) pelos 8 cantos da caixa dos corpos, com a cota do nível. */
function caixaNoMundo(store: ProjectStore, c: Component): { min: [number, number, number]; max: [number, number, number] } {
  const res = resolverComponente(store.project, c);
  const cc = res.caixaCorpos;
  if (!cc) throw new Error(`sem caixa de corpos: ${c.id}`);
  const m = matrizDoComponente({ ...c, z: levelElevation(store.project, c.levelId) + c.z });
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const x of [cc.min[0], cc.max[0]]) for (const y of [cc.min[1], cc.max[1]]) for (const z of [cc.min[2], cc.max[2]]) {
    const w = [
      m[0]! * x + m[4]! * y + m[8]! * z + m[12]!,
      m[1]! * x + m[5]! * y + m[9]! * z + m[13]!,
      m[2]! * x + m[6]! * y + m[10]! * z + m[14]!,
    ];
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k]!, w[k]!);
      max[k] = Math.max(max[k]!, w[k]!);
    }
  }
  return { min, max };
}

describe('caixas reais: encostam na face certa e a rotação acompanha a parede', () => {
  it('caixa 4×2 de embutir: frente em y = 0 na face da parede, corpo para dentro, rotação de parede', () => {
    const store = cena();
    const c = adicionar(store, 'cx42', 'fam_caixa_4x2', { x: 2, y: 0.4, z: 0.3, hospedeiro: { tipo: 'parede', id: 'w1', lado: 'esquerda', aoLongo: 2, profundidadeMm: 0 } });
    expect(c.rotation).toBeCloseTo(Math.PI, 6);
    const b = caixaNoMundo(store, c);
    expect(b.max[1]).toBeCloseTo(MEIA_ALVENARIA, 5);
    expect(b.min[1]).toBeLessThan(MEIA_ALVENARIA - 0.04);
  });

  it('caixa de passagem de sobrepor: fundo na face da parede, corpo para a sala, sem entrar na parede', () => {
    const store = cena();
    const c = adicionar(store, 'cp', 'fam_caixa_passagem', { x: 2, y: 0.4, z: 1.1, hospedeiro: { tipo: 'parede', id: 'w1', lado: 'esquerda', aoLongo: 2, profundidadeMm: 0 } });
    expect(c.rotation).toBeCloseTo(Math.PI, 6);
    const b = caixaNoMundo(store, c);
    expect(b.min[1]).toBeCloseTo(MEIA_ALVENARIA, 5);
    expect(b.max[1]).toBeGreaterThan(MEIA_ALVENARIA + 0.05);
  });

  it('encaixeParede encosta o fundo da caixa de passagem na face e deixa a caixa fora da parede', () => {
    const store = cena();
    const c = adicionar(store, 'cpLivre', 'fam_caixa_passagem', { x: 2, y: 1.2, z: 1.1, rotation: 0 });
    const caixa = caixaLocalDoComponente(store.project, c);
    expect(caixa).not.toBeNull();
    const r = encaixarNaParede({ x: 2, y: 1.2, rotation: 0, mirrored: false, z: 0.2 }, caixa!, [{ a: v2(0, 0), b: v2(6, 0) }], 2);
    expect(r).not.toBeNull();
    const dirigido = { ...c, ...r!.pose, rotation: r!.pose.rotation } as Component;
    const b = caixaNoMundo(store, { ...dirigido, z: 0 });
    expect(b.min[1]).toBeCloseTo(0, 5);
    expect(b.max[1]).toBeGreaterThan(0.05);
    expect(b.min[1]).toBeGreaterThanOrEqual(-1e-6);
  });

  it('caixa de passagem de piso: tampa em z = 0 (face do piso) e corpo embutido abaixo', () => {
    const store = cena();
    const c = adicionar(store, 'cpPiso', 'fam_caixa_passagem_piso', { x: 2, y: 2, z: 0 });
    const b = caixaNoMundo(store, c);
    expect(b.max[2]).toBeCloseTo(0, 6);
    expect(b.min[2]).toBeLessThanOrEqual(-0.055);
  });

  it('caixa de luminária: frente no forro (z = pé-direito) e corpo acima do forro', () => {
    const store = cena();
    const fam = familia(store, 'fam_caixa_luminaria');
    const z = zInicialNoNivel(store.project, fam, 'lv_0', { A: 50 });
    expect(z).toBe(3);
    const c = adicionar(store, 'cxl', 'fam_caixa_luminaria', { x: 3, y: 3, z: z! });
    const b = caixaNoMundo(store, c);
    expect(b.min[2]).toBeCloseTo(3, 6);
    expect(b.max[2]).toBeGreaterThan(3.04);
    expect(b.min[2]).toBeGreaterThanOrEqual(3 - 1e-6);
  });
});
