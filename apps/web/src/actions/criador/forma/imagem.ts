/** Imagem de referência em memória (RGB) e o gradiente de cor usado para prender o traçado na borda. */

export interface Raster {
  largura: number;
  altura: number;
  /** RGB intercalado, linha a linha. */
  rgb: Uint8ClampedArray;
}

export interface Gradiente {
  largura: number;
  altura: number;
  gx: Float32Array;
  gy: Float32Array;
}

function borrar(r: Raster): Float32Array {
  const { largura: w, altura: h, rgb } = r;
  const meio = new Float32Array(w * h * 3);
  const saida = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      for (let c = 0; c < 3; c++) {
        const em = (i: number): number => rgb[(y * w + Math.max(0, Math.min(w - 1, i))) * 3 + c]!;
        meio[(y * w + x) * 3 + c] = (em(x - 1) + 2 * em(x) + em(x + 1)) / 4;
      }
    }
  }
  for (let y = 0; y < h; y++) {
    const antes = Math.max(0, y - 1) * w;
    const depois = Math.min(h - 1, y + 1) * w;
    for (let x = 0; x < w; x++) {
      for (let c = 0; c < 3; c++) {
        saida[(y * w + x) * 3 + c] = (meio[(antes + x) * 3 + c]! + 2 * meio[(y * w + x) * 3 + c]! + meio[(depois + x) * 3 + c]!) / 4;
      }
    }
  }
  return saida;
}

/** Sobel por canal; em cada pixel vale o canal de maior contraste (borda de cor também conta). */
export function gradiente(r: Raster): Gradiente {
  const { largura: w, altura: h } = r;
  const p = borrar(r);
  const gx = new Float32Array(w * h);
  const gy = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      let forte = 0;
      for (let c = 0; c < 3; c++) {
        const em = (dx: number, dy: number): number => p[((y + dy) * w + x + dx) * 3 + c]!;
        const a = (em(1, -1) + 2 * em(1, 0) + em(1, 1) - em(-1, -1) - 2 * em(-1, 0) - em(-1, 1)) / 4;
        const b = (em(-1, 1) + 2 * em(0, 1) + em(1, 1) - em(-1, -1) - 2 * em(0, -1) - em(1, -1)) / 4;
        if (a * a + b * b > forte) {
          forte = a * a + b * b;
          gx[y * w + x] = a;
          gy[y * w + x] = b;
        }
      }
    }
  }
  return { largura: w, altura: h, gx, gy };
}
