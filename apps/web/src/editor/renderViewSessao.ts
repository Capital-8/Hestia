/**
 * Casca da view Render na sessão da aba (A3/F1.13): painel, modo de navegação e câmera sobrevivem ao
 * fechar/reabrir a aba e ao F5. Fica em `sessionStorage` pela mesma razão da sessão do editor
 * (`editor/sessao.ts`): morre quando a aba/app fecha, sem virar preferência global.
 *
 * A pausa real e o job são da `RenderSession`; aqui só o que a casca desenha. A câmera é a da sessão
 * (`RenderCamera` do contrato) e é validada antes de voltar — um valor estragado cai na câmera inicial.
 */

import type { RenderCamera } from '@hestia/plugin-api';
import type { RenderNavMode } from '../render/session/types.ts';
import {
  RENDER_PANEL_TABS,
  type RenderPanelTabId,
  type RenderViewPanelState,
  type RenderViewSectionId,
  type RenderViewSessionState,
} from './renderView.ts';

const CHAVE = 'hestia.render.casca';

const SECOES: readonly RenderViewSectionId[] = ['atmosphere', 'lighting', 'sun', 'shadows', 'textures', 'ground', 'camera', 'quality', 'output'];

export interface CascaRenderSalva {
  navMode: RenderNavMode;
  panel: RenderViewPanelState;
  panelSession: RenderViewSessionState;
  scenesStripOpen?: boolean;
  camera?: RenderCamera;
}

function armazem(): Storage | null {
  try {
    return (globalThis as { sessionStorage?: Storage }).sessionStorage ?? null;
  } catch {
    return null;
  }
}

function numero(valor: unknown): number | null {
  return typeof valor === 'number' && Number.isFinite(valor) ? valor : null;
}

function vetor(valor: unknown): { x: number; y: number; z: number } | null {
  if (!valor || typeof valor !== 'object') return null;
  const v = valor as Record<string, unknown>;
  const x = numero(v.x);
  const y = numero(v.y);
  const z = numero(v.z);
  return x === null || y === null || z === null ? null : { x, y, z };
}

/** Câmera válida do contrato; qualquer campo faltando/NaN descarta a restauração. */
export function cameraValidaSalva(valor: unknown): RenderCamera | null {
  if (!valor || typeof valor !== 'object') return null;
  const c = valor as Record<string, unknown>;
  const target = vetor(c.target);
  const position = vetor(c.position);
  const up = vetor(c.up);
  const fovY = numero(c.fovY);
  const near = numero(c.near);
  const far = numero(c.far);
  if (!target || !position || !up || fovY === null || near === null || far === null) return null;
  if (fovY <= 0 || near <= 0 || far <= near) return null;
  return {
    projection: c.projection === 'orthographic' ? 'orthographic' : 'perspective',
    target,
    position,
    up,
    fovY,
    orthoHeight: numero(c.orthoHeight) ?? 0,
    near,
    far,
  };
}

function painelValido(valor: unknown): RenderViewPanelState | null {
  if (!valor || typeof valor !== 'object') return null;
  const p = valor as Record<string, unknown>;
  const width = numero(p.width);
  if (width === null || width <= 0) return null;
  const abertas = Array.isArray(p.openSections)
    ? p.openSections.filter((s): s is RenderViewSectionId => typeof s === 'string' && SECOES.includes(s as RenderViewSectionId))
    : [];
  const activeTab = typeof p.activeTab === 'string' && (RENDER_PANEL_TABS as readonly string[]).includes(p.activeTab)
    ? (p.activeTab as RenderPanelTabId)
    : undefined;
  return { advanced: p.advanced === true, ...(activeTab ? { activeTab } : {}), openSections: abertas, width };
}

function sessaoValida(valor: unknown): RenderViewSessionState | null {
  if (!valor || typeof valor !== 'object') return null;
  const s = valor as Record<string, unknown>;
  const preview = s.preview === 'draft' || s.preview === 'high' ? s.preview : 'balanced';
  const maxFps = s.maxFps === 0 || s.maxFps === 30 ? s.maxFps : 60;
  // r13/FP-13: `previewScale` saiu do painel; sessões antigas com a chave continuam legíveis e
  // a chave é ignorada na leitura (sem migração e sem quebrar o F5).
  return { preview, temporalAA: s.temporalAA !== false, maxFps, ...(s.previewFog === false ? { previewFog: false } : {}) };
}

/** Casca guardada, ou `null` quando não há nada válido. */
export function lerCascaRender(): CascaRenderSalva | null {
  const s = armazem();
  if (!s) return null;
  try {
    const bruto = s.getItem(CHAVE);
    if (!bruto) return null;
    const o = JSON.parse(bruto) as Record<string, unknown>;
    const panel = painelValido(o.panel);
    const panelSession = sessaoValida(o.panelSession);
    if (!panel || !panelSession) return null;
    const camera = cameraValidaSalva(o.camera);
    return {
      navMode: o.navMode === 'fly' ? 'fly' : o.navMode === 'livre' ? 'livre' : o.navMode === 'caminhada' ? 'caminhada' : 'orbit',
      panel,
      panelSession,
      ...(typeof o.scenesStripOpen === 'boolean' ? { scenesStripOpen: o.scenesStripOpen } : {}),
      ...(camera ? { camera } : {}),
    };
  } catch {
    return null;
  }
}

/** Grava a casca (falha silenciosa: sem armazenamento, o F5 volta ao padrão). */
export function guardarCascaRender(casca: CascaRenderSalva | null): void {
  const s = armazem();
  if (!s) return;
  try {
    if (!casca) s.removeItem(CHAVE);
    else s.setItem(CHAVE, JSON.stringify(casca));
  } catch {
    // Cota cheia ou armazenamento bloqueado: a restauração é opcional.
  }
}

/** Esquece a casca (ex.: projeto fechado/voltou à tela de projetos). */
export function limparCascaRender(): void {
  guardarCascaRender(null);
}
