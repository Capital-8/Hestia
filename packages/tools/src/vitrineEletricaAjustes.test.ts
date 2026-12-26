import { createEmptyProject, familiaDaBiblioteca, ProjectStore, type Component, type Project } from '../../model/src/index.ts';
import { describe, expect, it } from 'vitest';
import { conferirVitrine, eletrodutosVazios, removerEletrodutosVazios } from './vitrineEletricaAjustes.ts';

/* A vitrine não pode sair com eletroduto desenhado por onde não passa fio. */

function cena(): Project {
  const p = createEmptyProject('t');
  const familias = ['fam_eletroduto_rigido', 'fam_caixa_octogonal'].map((id) => structuredClone(familiaDaBiblioteca(id)!));
  p.componentFamilies = Object.fromEntries(familias.map((f) => [f.id, f]));
  const comp = (id: string, familyId: string, extra: Partial<Component>): void => {
    p.elements[id] = { id, kind: 'component', familyId, typeId: null, levelId: 'lv_0', order: 0, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: id, ...extra };
  };
  comp('cx', 'fam_caixa_octogonal', { ligacoes: { b: { componenteId: 't', ligacaoId: 'a' } } });
  comp('t', 'fam_eletroduto_rigido', { typeId: 'dn20', values: { L: 3000 }, inclinacao: [Math.PI / 2, 0], ligacoes: { a: { componenteId: 'cx', ligacaoId: 'b' } } });
  return p;
}

describe('eletroduto sem fio na vitrine', () => {
  it('reprova na conferência e é removido pelo script, sem levar a caixa', () => {
    const store = new ProjectStore(cena());
    expect(eletrodutosVazios(store.project)).toEqual(['t']);
    expect(conferirVitrine(store.project)).toContain('1 peças de eletroduto sem fio');
    expect(removerEletrodutosVazios(store)).toBe(1);
    expect(Object.keys(store.project.elements)).toEqual(['cx']);
    expect(conferirVitrine(store.project)).toEqual([]);
  });
});
