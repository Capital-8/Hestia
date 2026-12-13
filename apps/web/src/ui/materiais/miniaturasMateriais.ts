import { create } from 'zustand';
import type { Material } from '@hestia/model';

/**
 * Cache global das miniaturas de material renderizadas pelo motor (uma só fonte para o gerenciador, os componentes,
 * o editor de móveis e a aba Materiais do Render). O provedor é registrado pela view Render quando a sessão do motor
 * está de pé; sem ele as miniaturas caem no desenho CSS da forma do material.
 */

export type EstudioMiniatura = 'neutral' | 'light' | 'dark' | 'exterior';

export interface ProvedorMiniaturas {
  solicitar(material: Material, size: 96 | 256, studio?: EstudioMiniatura, yawDeg?: number): void;
}

interface EstadoMiniaturas {
  /** `<hash>_<size>` → URL (data URL do PNG do motor). */
  urls: ReadonlyMap<string, string>;
  publicar(urls: ReadonlyMap<string, string>): void;
}

export const useMiniaturasMateriais = create<EstadoMiniaturas>((set) => ({
  urls: new Map(),
  publicar: (urls) => set({ urls }),
}));

let provedor: ProvedorMiniaturas | null = null;

/** Liga (ou desliga com `null`) o provedor de miniaturas do motor. */
export function registrarProvedorMiniaturas(p: ProvedorMiniaturas | null): void {
  provedor = p;
}

/** Pede a miniatura ao motor quando há provedor; devolve `false` sem motor (a UI usa o desenho CSS). */
export function solicitarMiniatura(material: Material, size: 96 | 256, studio?: EstudioMiniatura, yawDeg = 0): boolean {
  if (!provedor) return false;
  provedor.solicitar(material, size, studio, yawDeg);
  return true;
}
