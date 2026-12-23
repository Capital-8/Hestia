import * as THREE from 'three';
import { hatchFamilies, type HatchKind, type TamanhoPeca } from '@hestia/model';

/** Texels por família na textura do padrão. */
export const HATCH_TEXELS = 4;
/** Máximo de traços de uma família (dois texels). */
export const HATCH_MAX_DASHES = 8;

const cache = new Map<string, { textura: THREE.DataTexture; familias: number }>();
const chave = (kind: HatchKind, tamanho?: TamanhoPeca): string => (tamanho ? `${kind}|${tamanho.larguraM}|${tamanho.alturaM}` : kind);

/**
 * Padrão como textura de dados para o fragment shader, uma linha por família: (cos, sin, s0, u0), (passo, avanço da fase,
 * período, nº de traços), traços 0–3 e traços 4–7 (o último componente do 2º par marca o traço grosso). Montada uma vez
 * por padrão e reusada por todos os materiais.
 */
export function hatchTexture(kind: HatchKind, tamanho?: TamanhoPeca): { textura: THREE.DataTexture; familias: number } {
  const k = chave(kind, tamanho);
  let out = cache.get(k);
  if (out) return out;
  const fams = hatchFamilies(kind, tamanho);
  const linhas = Math.max(1, fams.length);
  const data = new Float32Array(linhas * HATCH_TEXELS * 4);
  fams.forEach((f, i) => {
    const o = i * HATCH_TEXELS * 4;
    data.set([f.cos, f.sin, f.s0, f.u0, f.spacing, f.shift, f.period, f.dashes.length], o);
    data.set(f.dashes.slice(0, HATCH_MAX_DASHES), o + 8);
    data[o + 15] = f.thick ? 1 : 0;
  });
  const textura = new THREE.DataTexture(data, HATCH_TEXELS, linhas, THREE.RGBAFormat, THREE.FloatType);
  textura.needsUpdate = true;
  out = { textura, familias: fams.length };
  cache.set(k, out);
  return out;
}
