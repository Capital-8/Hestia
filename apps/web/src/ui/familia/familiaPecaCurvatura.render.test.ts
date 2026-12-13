import type { Peca } from '@hestia/model';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FamiliaPecaCurvatura } from './FamiliaPecaCurvatura.tsx';

/* 0.2.9: o painel da chapa mostra inclinação e o campo de raio certo para retângulo ou polígono. */

const peca = (extra: Partial<Peca> = {}): Peca => ({
  id: 'p', nome: 'P', papel: 'painel', eixo: 'z', origem: ['0', '0', '0'], tamanho: ['L', 'P'], espessura: '18', ...extra,
});

describe('painel de inclinação e contorno curvo', () => {
  it('retângulo mostra inclinação e raio dos cantos', () => {
    const html = renderToStaticMarkup(createElement(FamiliaPecaCurvatura, { peca: peca({ inclinacao: '15', contorno: { tipo: 'retangulo', raioCanto: '20' } }) }));
    expect(html).toContain('Inclinação (graus)');
    expect(html).toContain('Raio dos cantos (mm)');
    expect(html).toContain('value="15"');
    expect(html).toContain('value="20"');
  });

  it('polígono troca o raio dos cantos pela lista de raios por vértice', () => {
    const html = renderToStaticMarkup(createElement(FamiliaPecaCurvatura, { peca: peca({ contorno: { tipo: 'poligono', pontos: [['0', '0'], ['L', '0'], ['L', 'P']], raios: ['10', '0', '5'] } }) }));
    expect(html).toContain('Raios nos vértices (mm)');
    expect(html).toContain('value="10; 0; 5"');
    expect(html).not.toContain('Raio dos cantos (mm)');
  });
});
