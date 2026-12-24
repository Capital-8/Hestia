import { describe, expect, it } from 'vitest';
import { BIBLIOTECA_MEP, createEmptyProject, familiaDaBiblioteca, makePlanView, type CircuitoEletrico, type Component, type Familia, type Project } from '../../index.ts';
import { legendaDaVista } from './legendaEletrica.ts';

/*
 * Item 4: fase, neutro, terra e retorno só entram na legenda quando a VISTA desenha condutores elétricos; um projeto
 * com água e circuitos não polui a planta hidráulica. O DN do eletroduto só entra quando há eletroduto na vista.
 */

function familia(id: string): Familia {
  const f = BIBLIOTECA_MEP.find((x) => x.id === id) ?? familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return structuredClone(f);
}

let ordem = 0;
function comp(p: Project, id: string, familyId: string, values?: Record<string, number>): Component {
  const c: Component = {
    id, kind: 'component', familyId, typeId: null, levelId: p.levels[0]!.id, order: ++ordem,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: id,
    ...(values ? { values } : {}),
  };
  p.elements[id] = c;
  return c;
}

function projetoCom(ids: string[]): Project {
  const p = createEmptyProject('legenda-mep-031');
  p.componentFamilies = {};
  for (const id of ids) p.componentFamilies[id] = familia(id);
  return p;
}

describe('item 4: legenda elétrica só com o que a vista desenha', () => {
  it('projeto com água e circuitos, mas vista só de água: sem fase, neutro, terra ou retorno', () => {
    const p = projetoCom(['fam_pvc_esgoto_tubo_corte']);
    comp(p, 'agua', 'fam_pvc_esgoto_tubo_corte', { DN: 100, L: 1000 });
    p.circuitosEletricos = {
      c1: { id: 'c1', nome: 'C1', tipo: 'iluminacao', tensao: 127, cor: '#d9480f', pontos: [] } as CircuitoEletrico,
    };
    const rotulos = legendaDaVista(p, p.levels[0]!.id).map((i) => i.rotulo);
    for (const nome of ['Fase', 'Neutro', 'Terra', 'Retorno']) expect(rotulos, nome).not.toContain(nome);
  });

  it('vista elétrica com tomada e circuitos ganha os condutores, mas o DN só aparece com eletroduto', () => {
    const p = projetoCom(['fam_tomada_2p_t', 'fam_eletrica_tubo_corte']);
    comp(p, 't1', 'fam_tomada_2p_t');
    p.circuitosEletricos = {
      c1: { id: 'c1', nome: 'C1', tipo: 'iluminacao', tensao: 127, cor: '#d9480f', pontos: [{ componenteId: 't1', potenciaVA: 100 }] } as CircuitoEletrico,
    };
    const semEletroduto = legendaDaVista(p, p.levels[0]!.id).map((i) => i.rotulo);
    for (const nome of ['Fase', 'Neutro', 'Terra', 'Retorno']) expect(semEletroduto, nome).toContain(nome);
    expect(semEletroduto.some((r) => r.startsWith('Eletroduto DN'))).toBe(false);

    comp(p, 'ele', 'fam_eletrica_tubo_corte', { DN: 20, L: 1000 });
    // Novo mapa de elementos (como no store imutável) invalida o cache da legenda.
    const comEletroduto = legendaDaVista({ ...p, elements: { ...p.elements } }, p.levels[0]!.id);
    expect(comEletroduto.filter((i) => i.rotulo === 'Eletroduto DN 20')).toHaveLength(1);
  });

  it('na planta hidráulica do mesmo pavimento (com água, tomada e circuitos) os condutores e o DN não entram', () => {
    const p = projetoCom(['fam_pvc_esgoto_tubo_corte', 'fam_tomada_2p_t', 'fam_eletrica_tubo_corte']);
    p.planViews = [makePlanView({ id: 'pv_hidro', levelId: p.levels[0]!.id, name: 'Hidro', discipline: 'hidrossanitario' })];
    comp(p, 'agua', 'fam_pvc_esgoto_tubo_corte', { DN: 100, L: 1000 });
    comp(p, 't1', 'fam_tomada_2p_t');
    comp(p, 'ele', 'fam_eletrica_tubo_corte', { DN: 20, L: 1000 });
    p.circuitosEletricos = {
      c1: { id: 'c1', nome: 'C1', tipo: 'iluminacao', tensao: 127, cor: '#d9480f', pontos: [{ componenteId: 't1', potenciaVA: 100 }] } as CircuitoEletrico,
    };
    const rotulos = legendaDaVista(p, p.levels[0]!.id, 'pv_hidro').map((i) => i.rotulo);
    for (const nome of ['Fase', 'Neutro', 'Terra', 'Retorno']) expect(rotulos, nome).not.toContain(nome);
    expect(rotulos.some((r) => r.startsWith('Eletroduto DN'))).toBe(false);
  });
});
