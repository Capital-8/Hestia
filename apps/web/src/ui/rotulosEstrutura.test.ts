import { describe, expect, it } from 'vitest';
import { resolverRotulos, type LabelOp } from '@hestia/render';
import { mesmaEstruturaDeRotulos, mesmoQuadroDaVista } from './rotulosEstrutura.ts';

const rotulos = (n: number): LabelOp[] =>
  Array.from({ length: n }, (_, i) => ({ at: { x: i, y: i % 7 }, text: `R${i}`, tone: 'soft', fontPx: 12, center: i % 2 === 0, papel: { fontMm: 2.5, widthMm: 20, escala: 100, desvio: { mm: 3, uy: 1 } } }));

describe('estrutura dos rótulos durante pan e zoom', () => {
  it('o zoom troca fonte, largura e deslocamento a cada quadro, mas a estrutura (o que o React renderiza) é a mesma', () => {
    const base = rotulos(5000);
    let anterior = resolverRotulos(base, 40);
    let reRenderizariaAntes = 0;
    let reRenderizaAgora = 0;
    for (let z = 41; z < 140; z++) {
      const atual = resolverRotulos(base, z);
      // Antes, qualquer diferença (aqui, o corpo da fonte do primeiro rótulo) trocava o estado do React.
      if (anterior[0]!.fontPx !== atual[0]!.fontPx) reRenderizariaAntes++;
      if (!mesmaEstruturaDeRotulos(anterior, atual)) reRenderizaAgora++;
      anterior = atual;
    }
    expect(reRenderizariaAntes).toBeGreaterThan(90);
    expect(reRenderizaAgora).toBe(0);
  });

  it('mudança de texto, posição, cor ou quantidade é estrutural', () => {
    const a = resolverRotulos(rotulos(10), 60);
    const mexe = (f: (l: LabelOp) => LabelOp): LabelOp[] => a.map((l, i) => (i === 3 ? f(l) : l));
    expect(mesmaEstruturaDeRotulos(a, mexe((l) => ({ ...l, text: 'outro' })))).toBe(false);
    expect(mesmaEstruturaDeRotulos(a, mexe((l) => ({ ...l, at: { x: 99, y: 0 } })))).toBe(false);
    expect(mesmaEstruturaDeRotulos(a, mexe((l) => ({ ...l, color: '#f00' })))).toBe(false);
    expect(mesmaEstruturaDeRotulos(a, mexe((l) => ({ ...l, selected: true })))).toBe(false);
    expect(mesmaEstruturaDeRotulos(a, a.slice(1))).toBe(false);
    // Rótulo que passa a ter (ou deixa de ter) corpo em px muda de ramo de desenho.
    expect(mesmaEstruturaDeRotulos(a, mexe((l) => { const { fontPx, ...resto } = l; void fontPx; return resto; }))).toBe(false);
  });

  it('a vista só vai ao React quando o tamanho muda', () => {
    const v = { cx: 0, cy: 0, zoom: 50, width: 800, height: 600 };
    expect(mesmoQuadroDaVista(v, { ...v, cx: 4, cy: 9, zoom: 77 })).toBe(true);
    expect(mesmoQuadroDaVista(v, { ...v, width: 801 })).toBe(false);
    expect(mesmoQuadroDaVista(null, v)).toBe(false);
    expect(mesmoQuadroDaVista(null, null)).toBe(true);
  });
});
