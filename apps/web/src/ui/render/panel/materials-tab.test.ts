import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_MATERIALS } from '@hestia/model';
import { definirAbaPainelRender, useRenderView } from '../../../editor/renderView.ts';
import { MaterialLiveEditor } from './MaterialLiveEditor.tsx';
import { MaterialSphereThumb } from './MaterialSphereThumb.tsx';
import { MaterialsTab } from './MaterialsTab.tsx';
import { RENDER_PANEL_TAB_SPECS, nextTabByArrow, resolveActiveTab, tabFromShortcut } from './panelTabs.ts';

describe('panelTabs — abas verticais e teclado', () => {
  it('define exatamente 6 abas em ordem fixa com atalhos Alt+1..6', () => {
    expect(RENDER_PANEL_TAB_SPECS.map((s) => s.id)).toEqual([
      'quality',
      'sky',
      'lighting',
      'materials',
      'scenes',
      'output',
    ]);
    expect(resolveActiveTab(undefined)).toBe('quality');
    expect(tabFromShortcut({ altKey: true, key: '4' })).toBe('materials');
    expect(tabFromShortcut({ altKey: false, key: '4' })).toBeNull();
    expect(tabFromShortcut({ altKey: true, key: '9' })).toBeNull();
  });

  it('navegação por setas alterna ciclicamente e respeita Home/End', () => {
    expect(nextTabByArrow('quality', 'ArrowDown')).toBe('sky');
    expect(nextTabByArrow('quality', 'ArrowUp')).toBe('output');
    expect(nextTabByArrow('output', 'ArrowDown')).toBe('quality');
    expect(nextTabByArrow('materials', 'Home')).toBe('quality');
    expect(nextTabByArrow('materials', 'End')).toBe('output');
  });

  it('lembra a aba ativa em localStorage ao trocar pela casca', () => {
    const store = new Map<string, string>();
    const orig = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
        removeItem: (k: string) => void store.delete(k),
      },
    });
    try {
      definirAbaPainelRender('materials');
      expect(useRenderView.getState().panel.activeTab).toBe('materials');
      expect(store.get('hestia.render.activeTab')).toBe('materials');
    } finally {
      definirAbaPainelRender('quality');
      if (orig) Object.defineProperty(globalThis, 'localStorage', orig);
    }
  });
});

describe('MaterialSphereThumb, MaterialsTab e MaterialLiveEditor', () => {
  it('MaterialSphereThumb usa imagem PNG quando disponível e cai na esfera CSS sem canvas readback', () => {
    const mat = DEFAULT_MATERIALS[0]!;
    const cssMarkup = renderToStaticMarkup(createElement(MaterialSphereThumb, { material: mat, size: 96 }));
    expect(cssMarkup).toContain('rp-sphere-css');
    expect(cssMarkup).not.toContain('<img');

    const imgMarkup = renderToStaticMarkup(
      createElement(MaterialSphereThumb, {
        material: mat,
        size: 256,
        url: 'data:image/png;base64,AA',
        hoverZoom: true,
      }),
    );
    expect(imgMarkup).toContain('rp-sphere-img');
    expect(imgMarkup).toContain('data:image/png;base64,AA');
  });

  it('MaterialsTab renderiza conta-gotas, filtros de origem, sub-abas e todos botões com type="button"', () => {
    const mat = DEFAULT_MATERIALS[0]!;
    const markup = renderToStaticMarkup(
      createElement(MaterialsTab, {
        materialsMap: { [mat.id]: mat },
        sceneMaterials: [
          {
            materialId: mat.id,
            name: mat.name,
            color: mat.color,
            count: 3,
            elementIds: ['w1', 'w2', 'w3'],
            origens: ['projeto'],
            origemPrincipal: 'projeto',
            filtros: ['arquitetura'],
            categoria: 'tinta',
          },
        ],
        sphereUrls: new Map(),
        selectedMaterialId: null,
        pickedTarget: null,
        eyedropperActive: true,
        onToggleEyedropper: vi.fn(),
        onSelectMaterial: vi.fn(),
        onLiveChange: vi.fn(),
        onCommit: vi.fn(),
        onMakeUnique: vi.fn(),
      }),
    );
    expect(markup).not.toMatch(/<button(?![^>]*type="button")/);
    expect(markup).toContain('rp-mat-eyedropper');
    expect(markup).toContain('aria-pressed="true"');
    expect(markup).toContain('Usado em 3 elementos');
    expect(markup).toContain('Arquitetura');
    expect(markup).toContain('Componentes');
    expect(markup).toContain('Blocos');
  });

  it('MaterialLiveEditor mostra esfera grande, contagem de elementos e Tornar único para bloco/compartilhado', () => {
    const mat = DEFAULT_MATERIALS[0]!;
    const markup = renderToStaticMarkup(
      createElement(MaterialLiveEditor, {
        material: mat,
        usageCount: 2,
        pickedTarget: { entityId: 'f1', materialId: mat.id, origem: 'bloco' },
        onBack: vi.fn(),
        onLiveChange: vi.fn(),
        onCommit: vi.fn(),
        onMakeUnique: vi.fn(),
      }),
    );
    expect(markup).not.toMatch(/<button(?![^>]*type="button")/);
    expect(markup).toContain('material-live-editor');
    expect(markup).toContain('Tornar único');
    expect(markup).toContain('v0.2.7:');
    expect(markup).toContain('Usado em 2 elementos');
  });
});
