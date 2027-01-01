import { listaDePecas, resolverFamilia, type PecaResolvida } from '@hestia/engine';
import { CATALOGO_PADRAO, FAMILIA_ARMARIO, definirFitaPreset, type Peca } from '@hestia/model';
import { fitasDaPeca } from '@hestia/render';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { FamiliaFabricacao } from './FamiliaFabricacao.tsx';
import { FamiliaListaCortePainel } from './FamiliaListaCortePainel.tsx';
import { FamiliaListaTabela } from './FamiliaListaTabela.tsx';
import { useFamilia } from './familiaStore.ts';
import { fitaNaPosicao, ladosPorPosicao, posicaoDoLado, POSICOES_DA_FITA } from './ladosFita.ts';

const pecas = resolverFamilia(FAMILIA_ARMARIO, { tipoId: 'A80' }).pecas;
const por = (id: string): PecaResolvida => pecas.find((p) => p.id === id)!;
const comFita = (id: string): string[] => {
  const linha = listaDePecas(pecas).find((l) => l.ids.includes(id))!;
  return POSICOES_DA_FITA.filter((posicao) => fitaNaPosicao(linha, posicao) !== null);
};
/** Colunas de fita marcadas na linha da peça, lidas do HTML da tela. */
const marcadas = (html: string, nome: string): string[] => {
  const titulos = [...html.matchAll(/<th class="fam-lista-fita-col">([^<]*)<\/th>/g)].map((m) => m[1]!);
  const linha = html.split('<tr').find((l) => l.includes(`>${nome}</td>`))!;
  const celulas = [...linha.matchAll(/<td class="fam-lista-fita-col"[^>]*>([^<]*)<\/td>/g)].map((m) => m[1] === '✔');
  expect(celulas).toHaveLength(titulos.length);
  return titulos.filter((_, i) => celulas[i]);
};

beforeEach(() => {
  useFamilia.getState().novaFamilia(structuredClone(FAMILIA_ARMARIO));
  useFamilia.getState().set({ dialogo: null, cavilhas: false, nivel: 'basico' });
});

describe('nome dos lados com fita pela posição da peça no móvel', () => {
  it('a borda nomeada é a mesma que o 3D desenha, nos três eixos', () => {
    for (const id of ['prat', 'latE', 'porta']) {
      const p = { ...por(id), fita: { n: 'f', s: 'f', l: 'f', o: 'f' } };
      const meio = p.origem.map((o, i) => o + p.extensao[i]! / 2);
      for (const faixa of fitasDaPeca(p, { f: {} })) {
        const [dx, dy, dz] = faixa.centro.map((c, i) => c - meio[i]!) as [number, number, number];
        const maior = Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz));
        const esperado = Math.abs(dy) === maior ? (dy < 0 ? 'frente' : 'fundo') : Math.abs(dx) === maior ? (dx < 0 ? 'esq' : 'dir') : dz > 0 ? 'cima' : 'baixo';
        expect(`${id} ${faixa.lado} ${posicaoDoLado(p.eixo, faixa.lado)}`).toBe(`${id} ${faixa.lado} ${esperado}`);
      }
    }
  });

  it('prateleira e lateral têm fita na frente; a porta, em cima, embaixo e dos dois lados', () => {
    expect(comFita('prat')).toEqual(['frente']);
    expect(comFita('latE')).toEqual(['frente']);
    expect(comFita('porta')).toEqual(['esq', 'dir', 'cima', 'baixo']);
    expect(ladosPorPosicao('x').map((l) => l.posicao)).toEqual(['frente', 'fundo', 'cima', 'baixo']);
  });

  it('as duas listas da tela marcam a mesma coluna', () => {
    const linhas = listaDePecas(pecas);
    const resumo = { totalPecas: 1, areaM2: 0, porChapa: [], fitaMetros: [], usinagens: { furos: 0, rasgos: 0, recortes: 0 } };
    const telas = [
      renderToStaticMarkup(createElement(FamiliaListaTabela, { linhas, resumo, ferragens: [], catalogo: CATALOGO_PADRAO })),
      renderToStaticMarkup(createElement(FamiliaListaCortePainel, { linhas, catalogo: CATALOGO_PADRAO, nomeBase: 'x' })),
    ];
    for (const html of telas) {
      expect(marcadas(html, 'Prateleira')).toEqual(['Frente']);
      expect(marcadas(html, 'Lateral esquerda')).toEqual(['Frente']);
      expect(marcadas(html, 'Porta 1')).toEqual(['Esq.', 'Dir.', 'Em cima', 'Embaixo']);
    }
  });

  it('o painel da peça acende o botão da borda com fita, e o padrão pronto acende o que ele diz', () => {
    const acesos = (peca: Peca): string[] => [...renderToStaticMarkup(createElement(FamiliaFabricacao, { peca }))
      .matchAll(/class="fam-fita-borda[^"]* on"[^>]*>([^<]*)</g)].map((m) => m[1]!);
    const familia = structuredClone(FAMILIA_ARMARIO);
    const peca = (id: string): Peca => familia.pecas.find((p) => p.id === id)!;
    for (const id of ['prat', 'latE']) {
      expect(acesos(peca(id))).toEqual(['Frente']);
      delete peca(id).fita;
      definirFitaPreset(familia, id, 'so_frente', 'fita_pvc');
      expect(acesos(peca(id))).toEqual(['Frente']);
    }
    definirFitaPreset(familia, 'porta', 'so_frente', 'fita_pvc');
    expect(acesos(peca('porta'))).toEqual(['Em cima']);
    expect(renderToStaticMarkup(createElement(FamiliaFabricacao, { peca: peca('porta') }))).toContain('Só em cima');
  });
});
