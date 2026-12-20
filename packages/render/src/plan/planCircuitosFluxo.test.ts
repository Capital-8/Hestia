import { describe, expect, it } from 'vitest';
import {
  ID_QUADRO_ELETRICO,
  createEmptyProject,
  familiaDaBiblioteca,
  type CircuitoEletrico,
  type Component,
  type Familia,
  type ModuloQuadro,
  type Project,
} from '@hestia/model';
import { destaquesDoFluxoSelecionado } from './planCircuitos.ts';

const comp = (id: string, familyId: string, x: number, y: number, extra: Partial<Component> = {}): Component => ({
  id, kind: 'component', familyId, typeId: null, levelId: 'lv_0', order: 1, x, y, z: 0, rotation: 0, mirrored: false, mark: id, ...extra,
});
function projeto(): Project {
  const p = createEmptyProject('fluxo-planta');
  p.componentFamilies = Object.fromEntries(['fam_quadro_distribuicao_eletrico', 'fam_tomada_2p_t', 'fam_caixa_4x2', 'fam_eletroduto_rigido'].map((id) => [id, structuredClone(familiaDaBiblioteca(id)!) as Familia]));
  const mods: ModuloQuadro[] = [{ id: 'm1', tipo: '1P', polos: 1, corrente: 16, circuitoId: 'C1' }];
  p.elements.qd = comp('qd', ID_QUADRO_ELETRICO, 0, 0, { typeId: 'dn20', modulos: mods, values: { modulosDIN: 12, mostrarInterior: true, anguloEspelho: 90 } });
  p.elements.tub = comp('tub', 'fam_eletroduto_rigido', 1.5, 0, {
    typeId: 'dn20',
    ligacoes: { a: { componenteId: 'qd', ligacaoId: 'a' }, b: { componenteId: 'cx', ligacaoId: 'c' } },
  });
  p.elements.qd = { ...p.elements.qd, ligacoes: { a: { componenteId: 'tub', ligacaoId: 'a' } } };
  p.elements.cx = comp('cx', 'fam_caixa_4x2', 3, 0, { typeId: 'dn20', ligacoes: { c: { componenteId: 'tub', ligacaoId: 'b' } } });
  p.elements.t1 = comp('t1', 'fam_tomada_2p_t', 3, 0, { typeId: 'dn20', z: 2.2, caixaId: 'cx' });
  const circ: CircuitoEletrico = { id: 'C1', nome: 'C1', tipo: 'tomadas_uso_geral', quadroId: 'qd', tensao: 127, cor: '#d9480f', pontos: [{ componenteId: 't1', potenciaVA: 100 }] };
  p.circuitosEletricos = { C1: circ };
  return p;
}

describe('realce do fluxo selecionado na planta', () => {
  it('sem seleção não gera nada', () => {
    const p = projeto();
    const r = destaquesDoFluxoSelecionado(p, 'lv_0', undefined, {});
    expect(r.fills).toEqual([]);
    expect(r.strokes).toEqual([]);
  });

  it('selecionar o disjuntor destaca o circuito inteiro: ponto, caixa, eletroduto e trajeto externo', () => {
    const p = projeto();
    const r = destaquesDoFluxoSelecionado(p, 'lv_0', undefined, { moduloDestaque: { quadroId: 'qd', moduloId: 'm1' } });
    expect(r.fills.length).toBeGreaterThanOrEqual(3);
    expect(r.strokes.every((s) => s.color === '#d9480f')).toBe(true);
    expect(r.strokes.some((s) => s.widthPx >= 3 && s.closed === false)).toBe(true);
    const ids = new Set(r.strokes.map((s) => JSON.stringify(s.pts.length)));
    expect(ids.size).toBeGreaterThan(0);
  });

  it('selecionar o circuito também destaca o conjunto, inclusive sem o módulo no estado', () => {
    const p = projeto();
    const r = destaquesDoFluxoSelecionado(p, 'lv_0', undefined, { circuitoDestaque: 'C1' });
    expect(r.strokes.length).toBeGreaterThanOrEqual(3);
    expect(r.strokes.some((s) => !s.closed && s.color === '#d9480f')).toBe(true);
    const vazio = destaquesDoFluxoSelecionado(p, 'outro', undefined, { circuitoDestaque: 'C1' });
    expect(vazio.strokes).toEqual([]);
  });
});
