import type { Catalogo } from '@hestia/model';
import { CATALOGO_PADRAO } from '@hestia/model';
import { planoDeChapas, type ChapaParaCorte, type LinhaLista, type PecaParaCorte } from '@hestia/engine';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FamiliaListaCorte } from './FamiliaListaCorte.tsx';
import { explicarNaoCoube } from './familiaCorte.ts';
import { criarMemoDePlanoChapas, erroDoCampo } from './familiaPlanoChapa.ts';

const CHAPA: ChapaParaCorte = { largura: 300, altura: 500, refilo: 0, veio: true, kerf: 0 };

describe('peças livres no plano de corte (interface)', () => {
  it('o aviso usa a caixa envolvente do contorno, não as medidas nominais', () => {
    const peca: PecaParaCorte = {
      id: 'Recorte #1',
      comprimento: 900,
      largura: 600,
      veio: 'comprimento',
      contorno: [0, 0, 400, 0, 400, 200, 0, 200],
    };
    const fora = explicarNaoCoube(peca, CHAPA);
    expect(fora.medida).toBe('400 × 200 mm');
    expect(fora.veioTravou).toBe(true);
    expect(fora.motivo).toContain('veio trava a rotação');
  });

  it('margem é um campo validado do plano', () => {
    expect(erroDoCampo('margem', 0)).toBeNull();
    expect(erroDoCampo('margem', 5)).toBeNull();
    expect(erroDoCampo('margem', -1)).toBe('famcorte_erro_margem');
    expect(erroDoCampo('margem', Number.NaN)).toBe('famcorte_erro_margem');
  });

  it('o painel mostra o campo de margem e desenha caixa e contorno real da peça livre', () => {
    const catalogo: Catalogo = {
      ...CATALOGO_PADRAO,
      chapas: [{ id: 'mdf18', nome: 'MDF 18 mm', material: 'MDF', espessura: 18, largura: 2000, altura: 1000, veio: false, refilo: 0 }],
    };
    const linha: LinhaLista = {
      nome: 'Recorte', nomes: ['Recorte'], papel: 'painel', quantidade: 1, comprimento: 600, largura: 400,
      espessura: 18, chapa: 'mdf18', material: null, veio: 'livre', fita: { c1: null, c2: null, l1: null, l2: null },
      furos: 0, rasgos: 0, recortes: 0, area: 0.1275, ids: ['r'], contorno: [0, 0, 600, 0, 600, 150, 150, 150, 150, 400, 0, 400],
    };
    const html = renderToStaticMarkup(createElement(FamiliaListaCorte, { linhas: [linha], catalogo }));
    expect(html).toContain('Margem (mm)');
    expect(html).toContain('Sobra');
    expect(html).toContain('<polygon class="fam-lista-peca-contorno"');
    expect(html).toContain('Contorno livre');
  });

  it('cenário grande: 200 peças calculam em < 300 ms e leituras iguais não recalculam o plano', () => {
    const catalogo: Catalogo = {
      ...CATALOGO_PADRAO,
      chapas: [{ id: 'mdf18', nome: 'MDF 18 mm', material: 'MDF', espessura: 18, largura: 2750, altura: 1850, veio: false, refilo: 10 }],
    };
    const linhas: LinhaLista[] = Array.from({ length: 200 }, (_, i) => {
      const w = 180 + (i % 7) * 20;
      const h = 120 + (i % 5) * 15;
      return {
        nome: `Peça ${i}`, nomes: [`Peça ${i}`], papel: 'painel', quantidade: 1, comprimento: w, largura: h, espessura: 18,
        chapa: 'mdf18', material: null, veio: 'livre', fita: { c1: null, c2: null, l1: null, l2: null },
        furos: 0, rasgos: 0, recortes: 0, area: (w * h) / 1e6, ids: [`p${i}`], contorno: [0, 0, w, 0, w, h, 0, h],
      };
    });
    let diretos = 0;
    const memo = criarMemoDePlanoChapas((l, c, a) => { diretos++; return planoDeChapas(l, c, a); });
    const ajustes = { mdf18: { kerf: 4, margem: 2 } };
    const t0 = performance.now();
    const um = memo.obter(linhas, catalogo, ajustes);
    const ms = performance.now() - t0;
    expect(um.totalChapas).toBeGreaterThan(0);
    expect(ms).toBeLessThan(300);
    const dois = memo.obter(linhas, catalogo, { mdf18: { kerf: 4, margem: 2 } });
    expect(dois).toBe(um);
    expect(diretos).toBe(1);
    expect(memo.recalculos()).toBe(1);
    const outro = memo.obter(linhas, catalogo, { mdf18: { kerf: 3, margem: 2 } });
    expect(outro).not.toBe(um);
    expect(memo.recalculos()).toBe(2);
    const novaLista = memo.obter([...linhas], catalogo, ajustes);
    expect(novaLista).toEqual(um);
    expect(memo.recalculos()).toBe(3);
  });
});
