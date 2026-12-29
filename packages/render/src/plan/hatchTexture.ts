import * as THREE from 'three';
import { hatchFamilies, type HatchKind, type TamanhoPeca } from '@hestia/model';

/** Texels por família na textura do padrão. */
export const HATCH_TEXELS = 4;
/** Máximo de traços de uma família (dois texels). */
export const HATCH_MAX_DASHES = 8;

/** Dados imutáveis do padrão (o que o shader lê); sem recurso de GPU e sem dono de renderer. */
export interface DadosHachura {
  readonly data: Float32Array;
  readonly familias: number;
}

/** Só os dados do padrão ficam no módulo: a textura de GPU pertence à cena que a desenha. */
const cache = new Map<string, DadosHachura>();
const chave = (kind: HatchKind, tamanho?: TamanhoPeca): string => (tamanho ? `${kind}|${tamanho.larguraM}|${tamanho.alturaM}` : kind);

/**
 * Padrão como dados para a textura do fragment shader, uma linha por família: (cos, sin, s0, u0), (passo, avanço da fase,
 * período, nº de traços), traços 0–3 e traços 4–7 (o último componente do 2º par marca o traço grosso). Montado uma vez
 * por padrão e reusado por todos os donos.
 */
export function hatchTexture(kind: HatchKind, tamanho?: TamanhoPeca): DadosHachura {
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
  out = { data, familias: fams.length };
  cache.set(k, out);
  return out;
}

/** Materializa a textura de GPU a partir dos dados do padrão; quem cria é o dono e precisa chamar `dispose()`. */
export function criarTexturaHachura(dados: DadosHachura): THREE.DataTexture {
  const linhas = Math.max(1, dados.data.length / (HATCH_TEXELS * 4));
  const textura = new THREE.DataTexture(dados.data, HATCH_TEXELS, linhas, THREE.RGBAFormat, THREE.FloatType);
  textura.needsUpdate = true;
  return textura;
}
