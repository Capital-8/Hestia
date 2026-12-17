import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TuboSistema } from './TuboSistema.tsx';

/* Painel do Tubo, seletor "Sistema" (ficha M31): aparece com o sistema da família escolhida e as sete opções. */

const html = (atual: string): string => renderToStaticMarkup(createElement(TuboSistema, { atual, dnAtual: 100, onEscolher: () => {} }));

describe('seletor de sistema do Tubo', () => {
  it('mostra o rótulo, o campo e o sistema da família escolhida', () => {
    const h = html('fam_pvc_soldavel_tubo_corte');
    expect(h).toContain('id="place-tubo-sistema"');
    expect(h).toContain('Sistema');
    expect(h).toMatch(/<option value="agua_fria" selected="">Água fria<\/option>/);
  });

  it('lista os sete sistemas e nenhum elétrico', () => {
    const h = html('fam_tubo_gas');
    for (const v of ['esgoto', 'agua_fria', 'agua_quente', 'ventilacao', 'pluvial', 'gas', 'incendio']) expect(h).toContain(`value="${v}"`);
    expect(h).not.toContain('eletroduto');
    expect(h).not.toContain('eletrocalha');
  });
});
