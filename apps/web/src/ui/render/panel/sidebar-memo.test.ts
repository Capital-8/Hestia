import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_MATERIALS, normalizarMaterial, type Material } from '@hestia/model';
import { ImageSection } from './ImageSection.tsx';
import { LightingSection } from './LightingSection.tsx';
import { MaterialsTab } from './MaterialsTab.tsx';
import { OutputSection } from './OutputSection.tsx';
import { QualitySection } from './QualitySection.tsx';
import { RenderPanel } from './RenderPanel.tsx';
import { RenderPanelTabBody } from './RenderPanelTabBody.tsx';
import {
  VirtualMaterialGrid,
  calcularJanelaVirtual,
  hashEsferaMemoizado,
  type VirtualMaterialGridItem,
} from './VirtualMaterialGrid.tsx';

function mockItems(count: number): VirtualMaterialGridItem[] {
  const base = DEFAULT_MATERIALS[0]!;
  return Array.from({ length: count }, (_, i) => {
    const material: Material = normalizarMaterial({
      ...base,
      id: `m_${i}`,
      name: `Material ${i}`,
      color: `#${((0x112233 + i * 1234) & 0xffffff).toString(16).padStart(6, '0')}`,
    });
    return { id: material.id, material, name: material.name };
  });
}

describe('performance da lateral (virtualização e memoização)', () => {
  it('VirtualMaterialGrid renderiza apenas a janela visível para 120 materiais', () => {
    const items = mockItems(120);
    const janela = calcularJanelaVirtual(120, 2, 120, 0, 360, 2);
    expect(janela).toEqual({ totalRows: 60, startRow: 0, endRow: 5 });

    const markup = renderToStaticMarkup(
      createElement(VirtualMaterialGrid, {
        items,
        sphereUrls: new Map(),
        rowHeight: 120,
        cols: 2,
        overscan: 2,
        defaultViewportHeight: 360,
        onSelectItem: vi.fn(),
        onRequestSphere: vi.fn(),
      }),
    );

    const cards = (markup.match(/class="rp-mat-card"/g) ?? []).length;
    expect(cards).toBe(10);
    expect(cards).toBeLessThan(20);
    expect(markup).toContain('height:7200px');
  });

  it('hashEsferaMemoizado guarda o resultado por identidade do material', () => {
    const m1 = normalizarMaterial({ ...DEFAULT_MATERIALS[0]!, id: 'm1', color: '#336699' });
    const m2 = normalizarMaterial({ ...m1, color: '#993366' });
    const h1a = hashEsferaMemoizado(m1);
    const h1b = hashEsferaMemoizado(m1);
    const h2 = hashEsferaMemoizado(m2);
    expect(h1a).toBe(h1b);
    expect(h1a).not.toBe(h2);
  });

  it('painel, corpo das abas, grade virtual e seções são envolvidos em React.memo', () => {
    const memoSymbol = Symbol.for('react.memo');
    for (const cmp of [
      RenderPanel,
      RenderPanelTabBody,
      MaterialsTab,
      VirtualMaterialGrid,
      QualitySection,
      ImageSection,
      LightingSection,
      OutputSection,
    ]) {
      expect((cmp as unknown as { $$typeof?: symbol }).$$typeof).toBe(memoSymbol);
    }
  });
});
