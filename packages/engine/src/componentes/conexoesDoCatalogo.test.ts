import { FAMILIA_ARMARIO, createEmptyProject, type Component, type Familia, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { nosSemPeca } from './conexoesDoCatalogo.ts';

/* Encontros de tubo sem peça (ficha catálogo): duas pontas abertas no mesmo ponto e a série sem a conexão. */

const TUBO = 'fam_pvc_esgoto_tubo_corte';

/** Família de tubo de teste com as duas pontas no eixo X (0 e 1000 mm), sob o id do tubo de esgoto real para achar o tipo. */
function familia(dn: number): Familia {
  return {
    ...structuredClone(FAMILIA_ARMARIO),
    id: TUBO,
    nome: 'Tubo de teste',
    categoria: 'tubulacao',
    pecas: [], ferragens: [], conectores: [], planos: [], escolhas: [], tipos: [], tipoPadrao: undefined, corpos: [],
    parametros: [],
    ligacoes: [
      { id: 'ini', nome: 'ini', dominio: 'esgoto', secao: 'redonda', diametro: String(dn), posicao: ['0', '0', '0'], direcao: ['-1', '0', '0'], fluxo: 'entrada' },
      { id: 'fim', nome: 'fim', dominio: 'esgoto', secao: 'redonda', diametro: String(dn), posicao: ['1000', '0', '0'], direcao: ['1', '0', '0'], fluxo: 'saida' },
    ],
  };
}

function inst(id: string, x: number, dn: number, ligacoes?: Component['ligacoes']): Component {
  return { id, kind: 'component', familyId: TUBO, typeId: null, levelId: 'lv_0', order: 0, x, y: 0, z: 0, rotation: 0, mirrored: false, mark: '', values: { DN: dn }, ligacoes };
}

function projeto(dn: number, ligacoes?: { a?: Component['ligacoes']; b?: Component['ligacoes'] }): Project {
  const p = createEmptyProject('t');
  p.componentFamilies = { [TUBO]: familia(dn) };
  p.elements = {
    a: inst('a', 0, dn, ligacoes?.a),
    b: inst('b', 1, dn, ligacoes?.b),
  };
  return p;
}

describe('nosSemPeca', () => {
  it('duas pontas abertas no mesmo ponto com DN 250: luva que a série não vende', () => {
    const nos = nosSemPeca(projeto(250));
    expect(nos).toHaveLength(1);
    expect(nos[0]?.nomePeca).toBe('luva DN 250');
    expect(nos[0]?.motivo).toMatchObject({ codigo: 'bitola_fora_da_serie', peca: 'luva', dn: 250 });
    expect(nos[0]?.elementos).toEqual(['a', 'b']);
    expect(nos[0]?.ligacoes).toEqual(['fim', 'ini']);
    expect(nos[0]?.posicao[0]).toBeCloseTo(1, 9);
  });

  it('DN 100: a série vende a luva, então não há nó sem peça', () => {
    expect(nosSemPeca(projeto(100))).toEqual([]);
  });

  it('pontas conectadas (peça no lugar) não são encontro sem peça', () => {
    const ligado = { a: { fim: { componenteId: 'b', ligacaoId: 'ini' } }, b: { ini: { componenteId: 'a', ligacaoId: 'fim' } } };
    expect(nosSemPeca(projeto(250, ligado))).toEqual([]);
  });

  it('pontas abertas distantes não formam encontro', () => {
    const p = projeto(250);
    p.elements.b = inst('b', 2, 250);
    expect(nosSemPeca(p)).toEqual([]);
  });
});
