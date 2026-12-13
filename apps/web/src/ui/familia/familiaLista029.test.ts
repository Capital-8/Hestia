import type { LinhaLista } from '@hestia/engine';
import { CATALOGO_PADRAO } from '@hestia/model';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FamiliaListaCortePainel } from './FamiliaListaCortePainel.tsx';
import { FamiliaListaEtiquetas } from './FamiliaListaEtiquetas.tsx';
import { FamiliaListaTabela } from './FamiliaListaTabela.tsx';
import { agruparPorMaterial } from './familiaPlanoChapa.ts';
import { nomeDoIdentificador } from './familiaLista.ts';
import { eixoDaEspessura } from './pecaArrasto.ts';

/*
 * Nomes legíveis, m² sem duplicar e espessura da peça maciça na lista (0.2.9). As referências são literais do catálogo.
 */

const linha = (extra: Partial<LinhaLista>): LinhaLista => ({
  nome: 'Peça',
  nomes: ['Peça'],
  papel: 'painel',
  quantidade: 1,
  comprimento: 500,
  largura: 400,
  espessura: 18,
  chapa: null,
  material: 'mat_mdf_branco',
  veio: null,
  fita: { c1: null, c2: null, l1: null, l2: null },
  furos: 0,
  rasgos: 0,
  recortes: 0,
  area: 0.2,
  ids: ['p'],
  ...extra,
});

describe('nomeDoIdentificador', () => {
  it('resolve chapa, material do projeto, acabamento, fita e ferragem; sem correspondência devolve o id', () => {
    expect(nomeDoIdentificador(CATALOGO_PADRAO, [], 'mdf6')).toBe('MDF 6 mm');
    expect(nomeDoIdentificador(CATALOGO_PADRAO, [], 'mat_mdf_branco')).toBe('MDF Branco');
    expect(nomeDoIdentificador(CATALOGO_PADRAO, [], 'comp_carvalho')).toBe('MDF Carvalho Natural');
    expect(nomeDoIdentificador(CATALOGO_PADRAO, [], 'fita_pvc')).toBe('Fita PVC 0,45 × 22 (padrão das famílias)');
    expect(nomeDoIdentificador(CATALOGO_PADRAO, [], 'dobradica')).toBe('Dobradiça 35 mm');
    expect(nomeDoIdentificador(CATALOGO_PADRAO, [], 'madeira_macica')).toBe('Madeira maciça');
    expect(nomeDoIdentificador(CATALOGO_PADRAO, [], 'mat_estofado')).toBe('Estofado');
    expect(nomeDoIdentificador(CATALOGO_PADRAO, [], 'nao_existe')).toBe('nao_existe');
    expect(nomeDoIdentificador(CATALOGO_PADRAO, [], null)).toBe('—');
  });

  it('usa o material do projeto quando ele existe (idioma e nome do projeto)', () => {
    const material = { id: 'mat_mdf_branco', name: 'MDF Branco do projeto', color: '#ffffff', hatch: 'none' as const, gloss: 0, opacity: 1, cost: 0, unit: 'm2' as const };
    expect(nomeDoIdentificador(CATALOGO_PADRAO, [material], 'mat_mdf_branco')).toBe('MDF Branco do projeto');
  });
});

describe('lista e lista de corte com nomes', () => {
  const linhas = [linha({})];
  const resumo = { totalPecas: 1, areaM2: 0.2, porChapa: [{ chapa: null, material: 'mat_mdf_branco', espessura: 18, area: 0.2, pecas: 1 }], fitaMetros: [], usinagens: { furos: 0, rasgos: 0, recortes: 0 } };

  it('a tabela mostra o nome do material, não o id', () => {
    const html = renderToStaticMarkup(createElement(FamiliaListaTabela, {
      linhas, resumo, ferragens: [], catalogo: CATALOGO_PADRAO,
    }));
    expect(html).toContain('MDF Branco');
    expect(html).not.toContain('mat_mdf_branco');
  });

  it('a lista de corte agrupa pelo nome do material e não repete o m²', () => {
    const html = renderToStaticMarkup(createElement(FamiliaListaCortePainel, {
      linhas, catalogo: CATALOGO_PADRAO, nomeBase: 'teste',
    }));
    expect(html).toContain('MDF Branco');
    expect(html).not.toContain('mat_mdf_branco');
    expect(html).not.toContain('m² m²');
  });

  it('agruparPorMaterial recebe a lista de materiais e devolve o nome do grupo', () => {
    const grupos = agruparPorMaterial(linhas, CATALOGO_PADRAO, []);
    expect(grupos.map((g) => g.nome)).toEqual(['MDF Branco']);
  });

  it('a etiqueta impressa usa o nome do material', () => {
    const html = renderToStaticMarkup(createElement(FamiliaListaEtiquetas, {
      linhas, catalogo: CATALOGO_PADRAO,
    }));
    expect(html).toContain('MDF Branco');
    expect(html).not.toContain('mat_mdf_branco');
  });
});

describe('eixoDaEspessura', () => {
  it('peça de chapa continua no eixo da chapa', () => {
    expect(eixoDaEspessura({ eixo: 'x', extensao: [0.018, 0.5, 0.4] })).toBe(0);
    expect(eixoDaEspessura({ eixo: 'y', extensao: [0.5, 0.018, 0.4] })).toBe(1);
    expect(eixoDaEspessura({ eixo: 'z' })).toBe(2);
  });

  it('peça maciça usa o menor dos três lados: perna 40 × 40 × 420 tem espessura 40', () => {
    expect(eixoDaEspessura({ eixo: 'z', extensao: [0.04, 0.04, 0.42] })).toBe(0);
  });
});
