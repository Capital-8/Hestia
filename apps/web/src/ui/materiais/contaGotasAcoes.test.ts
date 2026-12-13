import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, normalizarMaterial, type Wall } from '@hestia/model';
import { acaoSubstituir, acaoTornarUnico, elementosQueUsam, resumoDoConta } from './contaGotasAcoes.ts';

function parede(id: string, order: number, levelId: string): Wall {
  return {
    id, kind: 'wall', typeId: 'wt_alv14', levelId,
    a: { x: 0, y: order }, b: { x: 4, y: order }, baseOffset: 0, topLevelId: null, height: 2.8, topOffset: 0,
    locationLine: 'wallCenter', flipped: false, noJoinStart: false, noJoinEnd: false,
    joinStart: { kind: 'butt', flip: false }, joinEnd: { kind: 'butt', flip: false },
    sag: 0, topProfile: null, mark: '', comments: '', order,
  };
}

function loja() {
  const p = createEmptyProject('Conta-gotas');
  p.elements.w1 = parede('w1', 1, 'lv_0');
  p.elements.w2 = parede('w2', 2, 'lv_0');
  p.elements.w3 = parede('w3', 3, 'lv_1');
  const store = new ProjectStore(p);
  return { store, loja: { get project() { return store.project; }, exec: (c: Parameters<ProjectStore['exec']>[0], l?: string) => store.exec(c, l ?? 'x') } };
}
const novo = normalizarMaterial({ id: 'mat_novo', name: 'Novo', color: '#336699', hatch: 'none', gloss: 0.3, opacity: 1, cost: 0, unit: 'm2' });

describe('ações do conta-gotas', () => {
  it('conta faces, elementos e pavimentos', () => {
    const { store } = loja();
    const r = resumoDoConta(store.project, 'mat_tinta~abc');
    expect([r.elementos, r.pavimentos]).toEqual([3, 2]);
    expect(r.faces).toBeGreaterThanOrEqual(3);
    expect(elementosQueUsam(store.project, 'mat_tinta')).toEqual(['w1', 'w2', 'w3']);
  });

  it('tornar único: cópia nomeada só para o elemento, um desfazer', () => {
    const { store, loja: l } = loja();
    const r = acaoTornarUnico(l, { entityId: 'w1', materialId: 'mat_tinta', origem: 'projeto' }, 'elemento', (n) => `${n} (cópia)`);
    expect(r.materialId).not.toBeNull();
    expect(store.project.materials[r.materialId!]?.name).toMatch(/\(cópia\)$/);
    expect(resumoDoConta(store.project, r.materialId!).elementIds).toEqual(['w1']);
    expect(resumoDoConta(store.project, 'mat_tinta').elementIds).toEqual(['w2', 'w3']);
    store.undo();
    expect(resumoDoConta(store.project, 'mat_tinta').elementos).toBe(3);
    expect(store.project.materials[r.materialId!]).toBeUndefined();
  });

  it('substituir em todos e só nos selecionados, cada um com um desfazer', () => {
    const a = loja();
    expect(acaoSubstituir(a.loja, 'mat_tinta', novo).afetados).toBe(3);
    expect(resoma(a.store, 'mat_novo')).toBe(3);
    a.store.undo();
    expect(resoma(a.store, 'mat_tinta')).toBe(3);
    const b = loja();
    expect(acaoSubstituir(b.loja, 'mat_tinta', novo, ['w1', 'w3']).afetados).toBe(2);
    expect(resumoDoConta(b.store.project, 'mat_tinta').elementIds).toEqual(['w2']);
    b.store.undo();
    expect(resoma(b.store, 'mat_tinta')).toBe(3);
  });

  it('sem uso não faz nada', () => {
    const { loja: l } = loja();
    expect(acaoSubstituir(l, 'mat_nada', novo).materialId).toBeNull();
  });
});

function resoma(store: ProjectStore, id: string): number {
  return resumoDoConta(store.project, id).elementos;
}
