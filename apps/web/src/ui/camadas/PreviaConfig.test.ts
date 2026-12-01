import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PreviaConfig } from './PreviaConfig.tsx';
import { FOLGA_PREVIA_CONFIG, lerLarguraGuardada, limitarLarguraPrevia, modoPreviaConfig } from './previaConfigOps.ts';

const mins = { minConfig: 400, minPrevia: 200 };
const limite = mins.minConfig + mins.minPrevia + FOLGA_PREVIA_CONFIG;

describe('PreviaConfig: quando empilhar', () => {
  it('sem medida (0) ou largura suficiente: duas colunas', () => {
    expect(modoPreviaConfig(0, mins)).toBe('lado');
    expect(modoPreviaConfig(limite, mins)).toBe('lado');
    expect(modoPreviaConfig(1200, mins)).toBe('lado');
  });
  it('um pixel abaixo da soma dos mínimos mais a folga: empilha', () => {
    expect(modoPreviaConfig(limite - 1, mins)).toBe('empilhado');
    expect(modoPreviaConfig(300, mins)).toBe('empilhado');
  });
  it('mínimos maiores deslocam o ponto de quebra', () => {
    expect(modoPreviaConfig(700, { minConfig: 440, minPrevia: 300 })).toBe('empilhado');
    expect(modoPreviaConfig(700, { minConfig: 440, minPrevia: 200 })).toBe('lado');
  });
});

describe('PreviaConfig: largura da prévia arrastada', () => {
  it('respeita o mínimo da prévia', () => {
    expect(limitarLarguraPrevia(900, 50, mins)).toBe(200);
  });
  it('nunca deixa a configuração abaixo do mínimo dela', () => {
    expect(limitarLarguraPrevia(900, 800, mins)).toBe(900 - mins.minConfig - FOLGA_PREVIA_CONFIG);
    expect(limitarLarguraPrevia(900, 800, mins, 8)).toBe(900 - mins.minConfig - FOLGA_PREVIA_CONFIG - 8);
  });
  it('valor dentro da faixa passa sem mudar (arredondado)', () => {
    expect(limitarLarguraPrevia(900, 321.4, mins)).toBe(321);
  });
  it('contêiner mínimo: a prévia fica no seu mínimo', () => {
    expect(limitarLarguraPrevia(limite, 5000, mins)).toBe(200);
  });
  it('lê largura guardada só quando é número positivo', () => {
    expect(lerLarguraGuardada('312')).toBe(312);
    expect(lerLarguraGuardada('')).toBeNull();
    expect(lerLarguraGuardada('abc')).toBeNull();
    expect(lerLarguraGuardada('-4')).toBeNull();
    expect(lerLarguraGuardada(null)).toBeNull();
  });
});

describe('PreviaConfig (marcação)', () => {
  const html = (props: Record<string, unknown> = {}): string =>
    renderToStaticMarkup(createElement(PreviaConfig, { config: createElement('i', null, 'CFG'), previa: createElement('b', null, 'PRE'), ...props }));
  it('configuração e prévia em colunas separadas, configuração primeiro por padrão', () => {
    const h = html();
    expect(h).toContain('data-modo="lado"');
    expect(h.indexOf('CFG')).toBeLessThan(h.indexOf('PRE'));
    expect(h).toContain('grid-template-columns:minmax(360px, 1.5fr) minmax(220px, 1fr)');
  });
  it('prévia à esquerda inverte a ordem e as trilhas', () => {
    const h = html({ ladoPrevia: 'esquerda' });
    expect(h.indexOf('PRE')).toBeLessThan(h.indexOf('CFG'));
    expect(h).toContain('grid-template-columns:minmax(220px, 1fr) minmax(360px, 1.5fr)');
  });
  it('mínimos e proporção por diálogo entram nas trilhas', () => {
    expect(html({ minConfig: 440, minPrevia: 200, proporcao: 1.7 })).toContain('grid-template-columns:minmax(440px, 1.7fr) minmax(200px, 1fr)');
  });
  it('barra de redimensionar só quando pedida, com rótulo traduzido e foco por teclado', () => {
    expect(html()).not.toContain('role="separator"');
    const h = html({ redimensionavel: true });
    expect(h).toContain('role="separator"');
    expect(h).toContain('tabindex="0"');
    expect(h).toContain('Redimensionar a prévia');
    expect(h).toContain('grid-template-columns:minmax(360px, 1.5fr) 8px minmax(220px, 1fr)');
  });
});
