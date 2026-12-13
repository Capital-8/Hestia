/** Aba Materiais do Render: painel do conta-gotas aparece com a contagem e as ações quando há material capturado. */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_MATERIALS } from '@hestia/model';
import { MaterialsTab, type RenderPanelMaterialsProps } from './panel/MaterialsTab.tsx';

const mat = DEFAULT_MATERIALS[0]!;
const base: RenderPanelMaterialsProps = {
  materialsMap: { [mat.id]: mat },
  sceneMaterials: [],
  catalogMaterials: DEFAULT_MATERIALS.slice(0, 6),
  sphereUrls: new Map(),
  selectedMaterialId: mat.id,
  pickedTarget: { entityId: 'w1', materialId: mat.id, origem: 'projeto' },
  eyedropperActive: false,
  onToggleEyedropper: vi.fn(),
  onSelectMaterial: vi.fn(),
  onLiveChange: vi.fn(),
  onCommit: vi.fn(),
  onMakeUnique: vi.fn(),
};

describe('MaterialsTab com conta-gotas', () => {
  it('mostra contagem e ações quando há material capturado', () => {
    const html = renderToStaticMarkup(
      createElement(MaterialsTab, {
        ...base,
        resumoUso: { materialId: mat.id, faces: 7, elementos: 3, pavimentos: 2, elementIds: [], levelIds: [] },
        onTornarUnicoEscopo: vi.fn(),
        onSubstituir: vi.fn(),
        onSelecionarTodos: vi.fn(),
        onDesfazer: vi.fn(),
      }),
    );
    expect(html).toContain('7 faces em 3 elementos, 2 pavimentos');
    for (const a of ['editar', 'unico', 'substituir', 'selecionar', 'desfazer']) expect(html).toContain(`data-acao="${a}"`);
    expect(html).toContain('material-previa-giratoria');
  });
  it('sem material capturado não mostra o painel', () => {
    const html = renderToStaticMarkup(createElement(MaterialsTab, { ...base, pickedTarget: null, selectedMaterialId: null }));
    expect(html).not.toContain('conta-gotas-painel');
  });
});
