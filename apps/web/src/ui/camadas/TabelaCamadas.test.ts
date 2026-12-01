import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Layer } from '@hestia/model';
import { TabelaCamadas } from './TabelaCamadas.tsx';
import type { TipoCamadas } from './camadasOps.ts';

const layers: Layer[] = [
  { function: 'finish1', materialId: 'm1', thickness: 0.02, wraps: true },
  { function: 'structure', materialId: 'm2', thickness: 0.15, wraps: false },
  { function: 'finish1', materialId: 'm1', thickness: 0.02, wraps: true },
];
const materials = { m1: { name: 'Reboco', color: '#ddd' }, m2: { name: 'Tijolo', color: '#c66' } };

const html = (tipo: TipoCamadas): string =>
  renderToStaticMarkup(createElement(TabelaCamadas, { tipo, layers, materials, onChange: () => undefined, onPickMaterial: () => undefined, idPrefix: 'x-layer', faceTopo: 'TOPO', faceFundo: 'FUNDO', rotuloAdicionar: 'ADD' }));
const cabecalhos = (h: string): number => (h.match(/role="columnheader"/g) ?? []).length;

describe('TabelaCamadas (marcação)', () => {
  it('parede tem a coluna Envolve (cabeçalho + uma caixa por camada); o piso não', () => {
    const w = html('wall');
    expect(w).toContain('com-envolve');
    expect(w.match(/type="checkbox"/g)).toHaveLength(3);
    const f = html('floor');
    expect(f).not.toContain('com-envolve');
    expect(f).not.toContain('type="checkbox"');
    expect(cabecalhos(w)).toBe(cabecalhos(f) + 1);
  });
  it('selo de prioridade só onde o tipo tem; telhado e forro não', () => {
    expect(html('wall').match(/class="pbadge"/g)).toHaveLength(3);
    expect(html('slab').match(/class="pbadge"/g)).toHaveLength(3);
    expect(html('roof')).not.toContain('pbadge');
    expect(html('ceiling')).not.toContain('pbadge');
  });
  it('núcleo realçado só nos tipos com núcleo', () => {
    expect(html('wall').match(/camadas-item core/g)).toHaveLength(1);
    expect(html('roof')).not.toContain('camadas-item core');
  });
  it('rótulos das colunas vêm do dicionário, não do CSS', () => {
    const h = html('wall');
    expect(h).toContain('Função');
    expect(h).toContain('Material');
    expect(h).toContain('Envolve');
    expect(h).toContain('Esp. (cm)');
  });
  it('faces, botão de adicionar, alça e ações por camada', () => {
    const h = html('floor');
    expect(h).toContain('TOPO');
    expect(h).toContain('FUNDO');
    expect(h).toContain('>ADD<');
    expect(h.match(/camadas-alca/g)).toHaveLength(3);
    expect(h).toContain('id="x-layer-0-more"');
    expect(h).toContain('id="x-layer-2-more"');
  });
  it('a alça é um botão alcançável pelo teclado (sem tabindex negativo)', () => {
    const h = html('floor');
    expect(h).toMatch(/<button[^>]*camadas-alca[^>]*>/);
    expect(h).not.toContain('tabindex="-1"');
  });
});
