export type RenderPanelTabId = 'quality' | 'sky' | 'lighting' | 'materials' | 'scenes' | 'output';

export type RenderTabLabelKey =
  | 'render.tabs.quality'
  | 'render.tabs.sky'
  | 'render.tabs.lighting'
  | 'render.tabs.materials'
  | 'render.tabs.scenes'
  | 'render.tabs.output';

export type RenderPanelTabResetSectionId =
  | 'quality'
  | 'output'
  | 'shadows'
  | 'ground'
  | 'lighting'
  | 'atmosphere'
  | 'sun'
  | 'camera'
  | 'textures'
  | 'image';

export interface RenderPanelTabSpec {
  id: RenderPanelTabId;
  icon: string;
  labelKey: RenderTabLabelKey;
  shortcut: string;
  resetSections: readonly RenderPanelTabResetSectionId[];
}

export const RENDER_PANEL_TAB_SPECS: readonly RenderPanelTabSpec[] = [
  {
    id: 'quality',
    icon: 'props',
    labelKey: 'render.tabs.quality',
    shortcut: 'Alt+1',
    resetSections: ['quality', 'image', 'camera', 'textures'],
  },
  {
    id: 'sky',
    icon: 'sun',
    labelKey: 'render.tabs.sky',
    shortcut: 'Alt+2',
    resetSections: ['sun', 'atmosphere', 'shadows', 'ground'],
  },
  {
    id: 'lighting',
    icon: 'eye',
    labelKey: 'render.tabs.lighting',
    shortcut: 'Alt+3',
    resetSections: ['lighting'],
  },
  {
    id: 'materials',
    icon: 'materialSphere',
    labelKey: 'render.tabs.materials',
    shortcut: 'Alt+4',
    resetSections: [],
  },
  {
    id: 'scenes',
    icon: 'render',
    labelKey: 'render.tabs.scenes',
    shortcut: 'Alt+5',
    resetSections: [],
  },
  {
    id: 'output',
    icon: 'save',
    labelKey: 'render.tabs.output',
    shortcut: 'Alt+6',
    resetSections: ['output'],
  },
];

const VALID_TABS = new Set<RenderPanelTabId>(RENDER_PANEL_TAB_SPECS.map((t) => t.id));

export function resolveActiveTab(tab?: RenderPanelTabId): RenderPanelTabId {
  return tab && VALID_TABS.has(tab) ? tab : 'quality';
}

export function tabSpecOf(id: RenderPanelTabId): RenderPanelTabSpec {
  return RENDER_PANEL_TAB_SPECS.find((t) => t.id === id) ?? RENDER_PANEL_TAB_SPECS[0]!;
}

/** Navegação por teclado nas abas verticais (`ArrowUp`/`ArrowDown`/`Home`/`End`). */
export function nextTabByArrow(current: RenderPanelTabId, key: string): RenderPanelTabId | null {
  const idx = RENDER_PANEL_TAB_SPECS.findIndex((t) => t.id === current);
  if (idx < 0) return null;
  if (key === 'ArrowDown' || key === 'ArrowRight') {
    return RENDER_PANEL_TAB_SPECS[(idx + 1) % RENDER_PANEL_TAB_SPECS.length]!.id;
  }
  if (key === 'ArrowUp' || key === 'ArrowLeft') {
    return RENDER_PANEL_TAB_SPECS[(idx - 1 + RENDER_PANEL_TAB_SPECS.length) % RENDER_PANEL_TAB_SPECS.length]!.id;
  }
  if (key === 'Home') return RENDER_PANEL_TAB_SPECS[0]!.id;
  if (key === 'End') return RENDER_PANEL_TAB_SPECS[RENDER_PANEL_TAB_SPECS.length - 1]!.id;
  return null;
}

/** Atalho global da view Render (`Alt+1..6`). */
export function tabFromShortcut(e: { altKey?: boolean; ctrlKey?: boolean; metaKey?: boolean; key: string }): RenderPanelTabId | null {
  if (!e.altKey || e.ctrlKey || e.metaKey) return null;
  const n = Number(e.key);
  if (!Number.isInteger(n) || n < 1 || n > RENDER_PANEL_TAB_SPECS.length) return null;
  return RENDER_PANEL_TAB_SPECS[n - 1]!.id;
}
