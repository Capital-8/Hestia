import { FAMILIA_ARMARIO, createEmptyProject, type Component, type Familia, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { diagnosticarRede } from './diagnosticoRede.ts';

/* "Verificar rede" com o catálogo da série (ficha catálogo): encontro sem peça e peça gravada fora da série. */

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

function tubo(id: string, x: number, dn = 250): Component {
  return { id, kind: 'component', familyId: TUBO, typeId: null, levelId: 'lv_0', order: 0, x, y: 0, z: 0, rotation: 0, mirrored: false, mark: '', values: { DN: dn } };
}

function projeto(instancias: Component[]): Project {
  const p = createEmptyProject('t');
  p.componentFamilies = { [TUBO]: familiaTubo() };
  p.elements = Object.fromEntries(instancias.map((c) => [c.id, c]));
  return p;
}

describe('diagnosticarRede com catálogo', () => {
  it('encontro de duas pontas abertas no DN 250: conexao_sem_peca com a luva e a bitola', () => {
    const lista = diagnosticarRede(projeto([tubo('a', 0), tubo('b', 1)]));
    const semPeca = lista.filter((d) => d.codigo === 'conexao_sem_peca');
    expect(semPeca).toHaveLength(1);
    expect(semPeca[0]).toMatchObject({
      elementId: 'a',
      ligacaoId: 'fim',
      outroId: 'b',
      pecaCatalogo: 'luva',
      motivoCatalogo: 'bitola_fora_da_serie',
      valor: 250,
    });
  });

  it('peça gravada fora da série (tê DN 250) também aparece com o motivo', () => {
    const te: Component = { ...tubo('te', 0), familyId: 'fam_pvc_esgoto_te', values: { DN: 250 } };
    const lista = diagnosticarRede(projeto([te]));
    const semPeca = lista.filter((d) => d.codigo === 'conexao_sem_peca');
    expect(semPeca).toEqual([
      { codigo: 'conexao_sem_peca', elementId: 'te', pecaCatalogo: 'te', motivoCatalogo: 'bitola_fora_da_serie', valor: 250 },
    ]);
  });

  it('DN 100, que a série vende, não gera conexao_sem_peca', () => {
    const p = projeto([tubo('a', 0, 100), tubo('b', 1, 100)]);
    p.componentFamilies![TUBO] = { ...familiaTubo(), ligacoes: (familiaTubo().ligacoes ?? []).map((l) => ({ ...l, diametro: '100' })) };
    expect(diagnosticarRede(p).filter((d) => d.codigo === 'conexao_sem_peca')).toEqual([]);
  });
});
