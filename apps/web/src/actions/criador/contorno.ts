/**
 * Análise pura de fundo separável e comparação de contorno sobre pixels RGBA (CPU, sem DOM/GPU).
 * Se o fundo da foto não for separável, declara explicitamente que o contorno não foi medido.
 */

export interface CaixaMascara {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

export interface ResultadoFundo {
  readonly fundoSeparavel: boolean;
  readonly motivo?: string;
  readonly fracaoBordaUniforme: number;
  readonly fracaoObjeto: number;
  readonly mascara?: Uint8Array;
  readonly caixa?: CaixaMascara;
}

export interface ResultadoContorno {
  readonly medido: boolean;
  readonly motivo?: string;
  readonly iouPct?: number;
  readonly erroMedioPct?: number;
}

function corDist(rgba: Uint8Array, i: number, r: number, g: number, b: number): number {
  const dr = rgba[i]! - r;
  const dg = rgba[i + 1]! - g;
  const db = rgba[i + 2]! - b;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

/** Detecta se a imagem tem fundo uniforme separável por flood-fill a partir das bordas. */
export function analisarFundoEContorno(
  rgba: Uint8Array,
  width: number,
  height: number,
  toleranciaCor = 36,
): ResultadoFundo {
  const total = width * height;
  if (total === 0 || rgba.length < total * 4) {
    return { fundoSeparavel: false, motivo: 'imagem inválida para medir contorno', fracaoBordaUniforme: 0, fracaoObjeto: 0 };
  }

  let sr = 0;
  let sg = 0;
  let sb = 0;
  let nBorda = 0;
  let transparentes = 0;
  const faixa = Math.max(1, Math.floor(Math.min(width, height) * 0.04));

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (x >= faixa && x < width - faixa && y >= faixa && y < height - faixa) continue;
      const i = (y * width + x) * 4;
      if (rgba[i + 3]! < 20) transparentes += 1;
      sr += rgba[i]!;
      sg += rgba[i + 1]!;
      sb += rgba[i + 2]!;
      nBorda += 1;
    }
  }

  const usaAlfa = transparentes / Math.max(1, nBorda) >= 0.7;
  const mr = sr / Math.max(1, nBorda);
  const mg = sg / Math.max(1, nBorda);
  const mb = sb / Math.max(1, nBorda);

  let uniformes = 0;
  if (usaAlfa) {
    uniformes = transparentes;
  } else {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (x >= faixa && x < width - faixa && y >= faixa && y < height - faixa) continue;
        const i = (y * width + x) * 4;
        if (corDist(rgba, i, mr, mg, mb) <= toleranciaCor) uniformes += 1;
      }
    }
  }
  const fracaoBordaUniforme = uniformes / Math.max(1, nBorda);
  if (fracaoBordaUniforme < 0.75) {
    return {
      fundoSeparavel: false,
      motivo: 'fundo da foto não separável; contorno não foi medido',
      fracaoBordaUniforme: Math.round(fracaoBordaUniforme * 1000) / 10,
      fracaoObjeto: 0,
    };
  }

  const ehFundo = new Uint8Array(total);
  const fila = new Int32Array(total);
  let head = 0;
  let tail = 0;
  const tentar = (x: number, y: number): void => {
    const idx = y * width + x;
    if (ehFundo[idx]) return;
    const i = idx * 4;
    const ok = usaAlfa ? rgba[i + 3]! < 20 : corDist(rgba, i, mr, mg, mb) <= toleranciaCor;
    if (!ok) return;
    ehFundo[idx] = 1;
    fila[tail++] = idx;
  };
  for (let x = 0; x < width; x++) {
    tentar(x, 0);
    tentar(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    tentar(0, y);
    tentar(width - 1, y);
  }
  while (head < tail) {
    const idx = fila[head++]!;
    const x = idx % width;
    const y = (idx - x) / width;
    if (x > 0) tentar(x - 1, y);
    if (x + 1 < width) tentar(x + 1, y);
    if (y > 0) tentar(x, y - 1);
    if (y + 1 < height) tentar(x, y + 1);
  }

  const mascara = new Uint8Array(total);
  let obj = 0;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      if (ehFundo[idx]) continue;
      mascara[idx] = 1;
      obj += 1;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  const fracaoObjeto = obj / total;
  if (fracaoObjeto < 0.03 || fracaoObjeto > 0.9 || maxX < minX) {
    return {
      fundoSeparavel: false,
      motivo: 'fundo da foto não separável; contorno não foi medido',
      fracaoBordaUniforme: Math.round(fracaoBordaUniforme * 1000) / 10,
      fracaoObjeto: Math.round(fracaoObjeto * 1000) / 10,
    };
  }
  return {
    fundoSeparavel: true,
    fracaoBordaUniforme: Math.round(fracaoBordaUniforme * 1000) / 10,
    fracaoObjeto: Math.round(fracaoObjeto * 1000) / 10,
    mascara,
    caixa: { minX, minY, maxX, maxY },
  };
}

/** Compara duas máscaras normalizando pelas respectivas caixas envolventes (IoU e erro médio de contorno). */
export function compararContornos(
  ref: ResultadoFundo,
  modelo: ResultadoFundo,
  width: number,
  height: number,
  grade = 64,
): ResultadoContorno {
  if (!ref.fundoSeparavel || !ref.mascara || !ref.caixa) {
    return { medido: false, motivo: ref.motivo ?? 'fundo da foto não separável; contorno não foi medido' };
  }
  if (!modelo.fundoSeparavel || !modelo.mascara || !modelo.caixa) {
    return { medido: false, motivo: 'silhueta do modelo indisponível; contorno não foi medido' };
  }
  const amostrar = (mask: Uint8Array, box: CaixaMascara, u: number, v: number): number => {
    const x = Math.min(width - 1, Math.max(0, Math.round(box.minX + u * (box.maxX - box.minX))));
    const y = Math.min(height - 1, Math.max(0, Math.round(box.minY + v * (box.maxY - box.minY))));
    return mask[y * width + x]!;
  };
  let inter = 0;
  let uniao = 0;
  for (let gy = 0; gy < grade; gy++) {
    const v = gy / (grade - 1);
    for (let gx = 0; gx < grade; gx++) {
      const u = gx / (grade - 1);
      const a = amostrar(ref.mascara, ref.caixa, u, v);
      const b = amostrar(modelo.mascara, modelo.caixa, u, v);
      if (a && b) inter += 1;
      if (a || b) uniao += 1;
    }
  }
  const iou = uniao > 0 ? inter / uniao : 0;
  return {
    medido: true,
    iouPct: Math.round(iou * 1000) / 10,
    erroMedioPct: Math.round((1 - iou) * 1000) / 10,
  };
}

/** Desenha o contorno da máscara do modelo em laranja nítido sobre uma cópia da imagem de referência. */
export function desenharContornoSobreposto(
  rgbaRef: Uint8Array,
  maskModelo: Uint8Array,
  width: number,
  height: number,
): Uint8Array {
  const out = new Uint8Array(rgbaRef);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = y * width + x;
      if (!maskModelo[idx]) continue;
      const borda =
        !maskModelo[idx - 1] ||
        !maskModelo[idx + 1] ||
        !maskModelo[idx - width] ||
        !maskModelo[idx + width];
      if (!borda) continue;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const i = ((y + dy) * width + (x + dx)) * 4;
          out[i] = 245;
          out[i + 1] = 130;
          out[i + 2] = 32;
          out[i + 3] = 255;
        }
      }
    }
  }
  return out;
}

/** Rasteriza um polígono de contorno de referência (em pixels) via varredura par-ímpar. */
export function rasterizarContornoPoligono(
  pontos: readonly (readonly [number, number])[],
  width: number,
  height: number,
): ResultadoFundo | null {
  if (pontos.length < 3 || width <= 0 || height <= 0) return null;
  const total = width * height;
  const mascara = new Uint8Array(total);
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  let obj = 0;
  const n = pontos.length;
  const cruzamentos: number[] = [];
  for (let y = 0; y < height; y++) {
    const py = y + 0.5;
    cruzamentos.length = 0;
    for (let i = 0; i < n; i++) {
      const [x1, y1] = pontos[i]!;
      const [x2, y2] = pontos[(i + 1) % n]!;
      if ((y1 <= py && y2 > py) || (y2 <= py && y1 > py)) {
        const t = (py - y1) / (y2 - y1);
        cruzamentos.push(x1 + t * (x2 - x1));
      }
    }
    if (cruzamentos.length < 2) continue;
    cruzamentos.sort((a, b) => a - b);
    for (let k = 0; k + 1 < cruzamentos.length; k += 2) {
      const x0 = Math.max(0, Math.floor(cruzamentos[k]!));
      const x1 = Math.min(width - 1, Math.ceil(cruzamentos[k + 1]!));
      for (let x = x0; x <= x1; x++) {
        mascara[y * width + x] = 1;
        obj += 1;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (obj === 0 || maxX < minX) return null;
  return {
    fundoSeparavel: true,
    fracaoBordaUniforme: 100,
    fracaoObjeto: Math.round((obj / total) * 1000) / 10,
    mascara,
    caixa: { minX, minY, maxX, maxY },
  };
}

/** Desenha o polígono de contorno da referência sobre uma imagem RGBA em laranja nítido. */
export function desenharPoligonoContorno(
  rgbaBase: Uint8Array,
  pontos: readonly (readonly [number, number])[],
  width: number,
  height: number,
  cor: readonly [number, number, number] = [245, 130, 32],
): Uint8Array {
  const out = new Uint8Array(rgbaBase);
  if (pontos.length < 2) return out;
  const pintar = (x: number, y: number): void => {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const px = Math.round(x) + dx;
        const py = Math.round(y) + dy;
        if (px < 0 || px >= width || py < 0 || py >= height) continue;
        const i = (py * width + px) * 4;
        out[i] = cor[0];
        out[i + 1] = cor[1];
        out[i + 2] = cor[2];
        out[i + 3] = 255;
      }
    }
  };
  for (let i = 0; i < pontos.length; i++) {
    const [x1, y1] = pontos[i]!;
    const [x2, y2] = pontos[(i + 1) % pontos.length]!;
    const passos = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1)));
    for (let s = 0; s <= passos; s++) {
      const t = s / passos;
      pintar(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t);
    }
  }
  return out;
}
