import { listaProducao, resumirLista } from '@hestia/engine';
import { CATALOGO_PADRAO, FAMILIA_ARMARIO } from '@hestia/model';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { FamiliaLista } from './FamiliaLista.tsx';
import { FamiliaListaTabela } from './FamiliaListaTabela.tsx';
import { useFamilia } from './familiaStore.ts';

const PECA_CURVA = {
  id: 'curva', nome: 'Balcão curvo', indice: 1, papel: 'painel' as const, eixo: 'z' as const, vazio: false,
  origem: [0, 0, 0] as [number, number, number], tamanho: [0.3, 0.3] as [number, number], espessura: 0.018,
  extensao: [0.3, 0.3, 0.018] as [number, number, number], contorno: null, material: 'mdf18', fita: { n: 'fita_pvc_1' },
  veio: null, grupo: null, chapa: 'mdf18', usinagens: [], deAninhado: null,
  curva: { raio: 0.5, angulo: Math.PI / 2, largura: 0.3, arco: 0.5 * (Math.PI / 2), sobraFita: 0.05 },
};

beforeEach(() => {
  useFamilia.getState().novaFamilia(structuredClone(FAMILIA_ARMARIO));
  useFamilia.getState().set({ dialogo: null, cavilhas: false });
});

describe('lista de produção na tela', () => {
  it('mostra os cinco grupos, o aviso de raio e os totais', () => {
    const producao = listaProducao([PECA_CURVA], [], [{ id: 'dobradica', nome: 'Dobradiça', codigo: 'D35', quantidade: 2, custo: null }], {
      catalogo: CATALOGO_PADRAO,
      sobraFitaMm: 50,
      raioMinimoPorMaterial: { mdf18: 800 },
    });
    const html = renderToStaticMarkup(createElement(FamiliaListaTabela, {
      linhas: [],
      resumo: resumirLista([]),
      ferragens: [],
      catalogo: CATALOGO_PADRAO,
      producao,
    }));
    expect(html).toContain('Peças curvas');
    expect(html).toContain('Fita');
    expect(html).toContain('Estofados');
    expect(html).toContain('Ferragens');
    expect(html).toContain('Balcão curvo');
    expect(html).toContain('Raio abaixo do mínimo');
    expect(html).toContain('Totais');
    expect(html).toContain('Dobradiça');
  });

  it('o painel Lista de peças renderiza os controles de produção', () => {
    const html = renderToStaticMarkup(createElement(FamiliaLista));
    expect(html).toContain('Sobra de fita (mm)');
    expect(html).toContain('Margem de tecido (%)');
    expect(html).toContain('Largura do rolo (m)');
    expect(html).toContain('Densidade da espuma (kg/m³)');
    expect(html).toContain('Espessura da espuma (mm)');
  });
});
