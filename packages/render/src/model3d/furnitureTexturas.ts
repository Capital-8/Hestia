import * as THREE from 'three';
import { furnitureTextureBytes, type FurnitureTexture } from '@hestia/model';

/** Textura embutida só entra na versão leve quando a imagem tem até este lado (px). Acima: só a cor. */
export const LADO_MAX_TEXTURA_LEVE = 1024;

/** Orientação da imagem no 3D: `'top-left'` = bitmap como veio; `'legado'` = bitmap espelhado (`flipY`). */
export type OrientacaoDaTextura = 'top-left' | 'legado';

const CACHE_MAX = 64;
const CACHE_MAX_BYTES = 64 * 1024 * 1024;
const cache = new Map<string, { textura: THREE.Texture; bytes: number }>();
let cacheBytes = 0;

function soltarEntrada(chave: string): void {
  const entrada = cache.get(chave);
  if (!entrada) return;
  cache.delete(chave);
  cacheBytes = Math.max(0, cacheBytes - entrada.bytes);
  entrada.textura.dispose();
}

function guardarEntrada(chave: string, textura: THREE.Texture, bytes: number): void {
  cache.delete(chave);
  while (cache.size > 0 && (cache.size >= CACHE_MAX || cacheBytes + bytes > CACHE_MAX_BYTES)) {
    const primeira = cache.keys().next().value;
    if (primeira === undefined) break;
    soltarEntrada(primeira);
  }
  cache.set(chave, { textura, bytes });
  cacheBytes += bytes;
}

/** A textura cabe na versão leve? Precisa de dimensões conhecidas e lado até `LADO_MAX_TEXTURA_LEVE`. */
export function texturaServeNaLeve(t: FurnitureTexture): boolean {
  return t.width !== undefined && t.height !== undefined && t.width > 0 && t.height > 0 && Math.max(t.width, t.height) <= LADO_MAX_TEXTURA_LEVE;
}

/**
 * Orientação da imagem conforme o marcador do asset: `'top-left'` (W9f) ou `'legado'` quando o campo
 * `uvConvention` está ausente (asset salvo antes da W9f, com UV cru do leitor compensado por espelho no 3D).
 */
export function orientacaoDaTextura(uvConvention: 'top-left' | undefined): OrientacaoDaTextura {
  return uvConvention === 'top-left' ? 'top-left' : 'legado';
}

/**
 * Textura THREE da imagem embutida (PNG/JPEG), repetida. A decodificação é assíncrona (Blob + createImageBitmap): devolve
 * já o objeto, e `aoCarregar` roda quando a imagem chega (o material troca a cor pela textura). Em ambiente sem
 * `createImageBitmap` (testes em node) devolve null: a vista fica só com a cor. Uma textura por SHA-256 + orientação,
 * compartilhada.
 *
 * UV/V: asset NOVO (`uvConvention: 'top-left'`) usa a convenção do contrato (origem no canto superior esquerdo, v para
 * baixo): a imagem é decodificada SEM espelho e `v = 0` amostra a primeira linha do PNG. Asset LEGADO (sem o campo) foi
 * importado com UV cru do leitor: para manter o pixel antigo, o bitmap é decodificado com `imageOrientation: 'flipY'`
 * (a base do PNG passa a ser `v = 0`), exatamente como antes da W9f. Para `ImageBitmap` o `texture.flipY` do three não
 * tem efeito (documentado em `Texture.flipY`); ele fica `false` só para o caso de uma fonte `HTMLImageElement`.
 */
export function texturaDoMovel(t: FurnitureTexture, aoCarregar?: () => void, orientacao: OrientacaoDaTextura = 'top-left'): THREE.Texture | null {
  if (typeof createImageBitmap !== 'function' || typeof Blob === 'undefined') return null;
  // A orientação faz parte da chave: a mesma imagem (mesmo sha256) pode servir um asset legado e um novo, e cada um
  // precisa da sua textura decodificada (uma espelhada, outra não).
  const chave = `${orientacao}|${t.sha256}`;
  const velha = cache.get(chave);
  if (velha) {
    cache.delete(chave);
    cache.set(chave, velha);
    return velha.textura;
  }
  const tex = new THREE.Texture();
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false;
  tex.anisotropy = 4;
  const bytes = furnitureTextureBytes(t);
  const estimativa = Math.max(1, (t.width ?? 512) * (t.height ?? 512) * 4);
  guardarEntrada(chave, tex, estimativa);
  const blob = new Blob([bytes as BlobPart], { type: t.mime });
  const bitmap = orientacao === 'legado' ? createImageBitmap(blob, { imageOrientation: 'flipY' }) : createImageBitmap(blob);
  bitmap
    .then((bmp) => {
      tex.image = bmp;
      tex.needsUpdate = true;
      aoCarregar?.();
    })
    .catch(() => {
      if (cache.get(chave)?.textura === tex) soltarEntrada(chave);
    });
  return tex;
}

/** Libera as texturas guardadas (ao descartar a cena ou nos testes). */
export function liberarTexturasDeMoveis(): void {
  for (const t of cache.values()) t.textura.dispose();
  cache.clear();
  cacheBytes = 0;
}
