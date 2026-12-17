import { FAMILIA_ARMARIO, createEmptyProject, ETIQUETAS_MEP_PADRAO, type Component, type EtiquetasMep, type Familia, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { componentsPlanOps } from './planComponents.ts';
import { COR_ETIQUETA_FALTANTE, etiquetaConexaoFaltante } from './planEtiquetasMep.ts';
import { LIGHT } from './types.ts';

/* Etiqueta opcional de conexão faltante (ficha catálogo): encontro sem peça marcado em vermelho na planta. */

const TUBO = 'fam_pvc_esgoto_tubo_corte';

function familiaTubo(): Familia {
  return {
    ...structuredClone(FAMILIA_ARMARIO),
    id: TUBO,
    nome: 'Tubo de teste',
    categoria: 'tubulacao',
    pecas: [], ferragens: [], conectores: [], planos: [], escolhas: [], tipos: [], tipoPadrao: undefined, corpos: [],
    parametros: [],
    ligacoes: [
      { id: 'ini', nome: 'ini', dominio: 'esgoto', secao: 'redonda', diametro: '250', posicao: ['0', '0', '0'], direcao: ['-1', '0', '0'], fluxo: 'entrada' },
      { id: 'fim', nome: 'fim', dominio: 'esgoto', secao: 'redonda', diametro: '250', posicao: ['1000', '0', '0'], direcao: ['1', '0', '0'], fluxo: 'saida' },
    ],
  };
}

function tubo(id: string, x: number): Component {
  return { id, kind: 'component', familyId: TUBO, typeId: null, levelId: 'lv_0', order: 0, x, y: 0, z: 0, rotation: 0, mirrored: false, mark: '', values: { DN: 250 } };
}

function projeto(): Project {
  const p = createEmptyProject('t');
  p.componentFamilies = { [TUBO]: familiaTubo() };
  p.elements = { a: tubo('a', 0), b: tubo('b', 1) };
  return p;
}

const planta = (p: Project, etiquetas: EtiquetasMep) =>
  componentsPlanOps(p, p.levels[0]!.id, LIGHT, undefined, false, 'medium', false, { zoom: 100, etiquetas, escala: 50 });

describe('etiqueta de conexão faltante na planta', () => {
  it('a etiqueta é vermelha e traz o nome da peça que a série não vende', () => {
    const no = { posicao: [1, 0, 0] as const, nomePeca: 'luva DN 250', motivo: { codigo: 'bitola_fora_da_serie' as const, peca: 'luva' as const, nome: 'luva DN 250', serie: 'esgoto PVC' }, elementos: ['a', 'b'], ligacoes: ['fim', 'ini'] };
    const e = etiquetaConexaoFaltante(no, 50);
    expect(e.label.text).toBe('! luva DN 250');
    expect(e.label.color).toBe(COR_ETIQUETA_FALTANTE);
    expect(e.label.papel?.fontMm).toBeCloseTo(2.5, 9);
  });

  it('ligada: a planta do encontro sem peça ganha a etiqueta vermelha', () => {
    const ops = planta(projeto(), { ...ETIQUETAS_MEP_PADRAO, conexaoFaltante: true });
    const faltante = ops.labels.find((l) => l.text.startsWith('! '));
    expect(faltante?.text).toBe('! luva DN 250');
    expect(faltante?.color).toBe(COR_ETIQUETA_FALTANTE);
  });

  it('desligada: nenhuma etiqueta de conexão faltante', () => {
    const ops = planta(projeto(), ETIQUETAS_MEP_PADRAO);
    expect(ops.labels.filter((l) => l.text.startsWith('! '))).toEqual([]);
  });
});
