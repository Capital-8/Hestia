import { atualizarTransformacaoMapaMm, normalizarMaterial, type Material, type TransformacaoMapaMm } from '@hestia/model';
import type { CanaisVisiveisMaterial } from '@hestia/model';

export const clampNum = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export function patchMaterial(base: Material, updater: (cur: Material) => Material): Material {
  return normalizarMaterial(updater(structuredClone(base)));
}

export function ensureTextura(m: Material, imagemId = m.aparencia?.textura?.imagemId ?? 'basica:Wood022') {
  const prev = m.aparencia?.textura;
  return {
    imagemId,
    escalaMetros: prev?.escalaMetros ?? 1,
    ...(prev?.escalaMetrosY !== undefined ? { escalaMetrosY: prev.escalaMetrosY } : {}),
    ...(prev?.travarEscala === false ? { travarEscala: false } : {}),
    rotacao: prev?.rotacao ?? 0,
    deslocamento: prev?.deslocamento ?? ([0, 0] as [number, number]),
    repetir: prev?.repetir ?? true,
    ...(prev?.variacao ? { variacao: true } : {}),
  };
}

export function patchTexturaMm(base: Material, patch: Partial<TransformacaoMapaMm>): Material {
  const cur = base.aparencia?.textura;
  if (!cur) return base;
  return patchMaterial(base, (m) => ({
    ...m,
    aparencia: {
      ...(m.aparencia ?? {}),
      textura: atualizarTransformacaoMapaMm(cur, patch),
    },
  }));
}

export interface MaterialChannelCommonProps {
  draft: Material;
  canais: CanaisVisiveisMaterial;
  readOnly: boolean;
  advanced: boolean;
  preview: (next: Material) => void;
  commit: (next: Material) => void;
}
