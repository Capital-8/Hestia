// W1-B — métricas puras de comparação de imagem (BENCHMARK §4.1 M1–M3 e §4.4 M6).
//
// Todas as funções são puras e determinísticas: mesma entrada, mesmo número, sem tempo,
// sem aleatoriedade e sem Map iterado para ordenar saída.
//
//   srgbToLinear(v8)              8 bits -> linear (EOTF sRGB exata, nunca pow(2.2))
//   rgbToLab(r8, g8, b8)          sRGB -> linear -> XYZ D65 -> Lab (retorna [L, a, b])
//   deltaE2000(lab1, lab2)        Sharma et al. 2005 (kL = kC = kH = 1)
//   ssimY(a, b)                   M1: canal Y BT.709, janela gaussiana 11×11 σ=1,5
//   deltaEMap(a, b)               mapa Float32 de ΔE2000 por pixel
//   deltaEStats(a, b)             M2: {mean, p95, max} (P95 nearest-rank)
//   histogramLog2(img, bins = 64) M3: 64 caixas log2 da luminância linear em [-12, 4]
//   bhattacharyya(h1, h2)         M3: Σ√(h1·h2), 1 = iguais
//   percentileStops(img, [1, 50, 99]) percentis em stops (log2 da luminância linear)

// ---------------------------------------------------------------------------
// Cor
// ---------------------------------------------------------------------------

// EOTF sRGB exata (IEC 61966-2-1). Entrada 0–255, saída linear 0–1.
export function srgbToLinear(v8) {
  const c = v8 / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function fLab(t) {
  const delta = 6 / 29;
  return t > delta ** 3 ? Math.cbrt(t) : t / (3 * delta * delta) + 4 / 29;
}

// Matriz sRGB (D65) + branco D65 normalizado; 255,255,255 -> L = 100, a = b = 0.
const XYZ_BRANCO = { x: 0.95047, y: 1.0, z: 1.08883 };

export function rgbToLab(r8, g8, b8) {
  const r = srgbToLinear(r8);
  const g = srgbToLinear(g8);
  const b = srgbToLinear(b8);
  const x = 0.4124564 * r + 0.3575761 * g + 0.1804375 * b;
  const y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
  const z = 0.0193339 * r + 0.119192 * g + 0.9503041 * b;
  const fx = fLab(x / XYZ_BRANCO.x);
  const fy = fLab(y / XYZ_BRANCO.y);
  const fz = fLab(z / XYZ_BRANCO.z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

const GRAUS = Math.PI / 180;
const POT25_7 = 25 ** 7;

function angulo360(graus) {
  const a = graus % 360;
  return a < 0 ? a + 360 : a;
}

// ΔE CIEDE2000 (Sharma, Wu e Dalal 2005), com kL = kC = kH = 1.
export function deltaE2000(lab1, lab2) {
  const [L1, a1, b1] = lab1;
  const [L2, a2, b2] = lab2;

  const C1 = Math.hypot(a1, b1);
  const C2 = Math.hypot(a2, b2);
  const Cbar = (C1 + C2) / 2;
  const Cbar7 = Cbar ** 7;
  const G = 0.5 * (1 - Math.sqrt(Cbar7 / (Cbar7 + POT25_7)));

  const a1p = (1 + G) * a1;
  const a2p = (1 + G) * a2;
  const C1p = Math.hypot(a1p, b1);
  const C2p = Math.hypot(a2p, b2);
  const h1p = angulo360(Math.atan2(b1, a1p) / GRAUS);
  const h2p = angulo360(Math.atan2(b2, a2p) / GRAUS);

  const dLp = L2 - L1;
  const dCp = C2p - C1p;
  let dhp = 0;
  if (C1p * C2p !== 0) {
    dhp = h2p - h1p;
    if (dhp > 180) dhp -= 360;
    else if (dhp < -180) dhp += 360;
  }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin((dhp / 2) * GRAUS);

  const Lbp = (L1 + L2) / 2;
  const Cbp = (C1p + C2p) / 2;
  let hbp = h1p + h2p;
  if (C1p * C2p !== 0) {
    if (Math.abs(h1p - h2p) <= 180) hbp = (h1p + h2p) / 2;
    else if (h1p + h2p < 360) hbp = (h1p + h2p + 360) / 2;
    else hbp = (h1p + h2p - 360) / 2;
  }

  const T =
    1 -
    0.17 * Math.cos((hbp - 30) * GRAUS) +
    0.24 * Math.cos(2 * hbp * GRAUS) +
    0.32 * Math.cos((3 * hbp + 6) * GRAUS) -
    0.2 * Math.cos((4 * hbp - 63) * GRAUS);
  const dTheta = 30 * Math.exp(-(((hbp - 275) / 25) ** 2));
  const Cbp7 = Cbp ** 7;
  const RC = 2 * Math.sqrt(Cbp7 / (Cbp7 + POT25_7));
  const SL = 1 + (0.015 * (Lbp - 50) ** 2) / Math.sqrt(20 + (Lbp - 50) ** 2);
  const SC = 1 + 0.045 * Cbp;
  const SH = 1 + 0.015 * Cbp * T;
  const RT = -Math.sin(2 * dTheta * GRAUS) * RC;

  const tL = dLp / SL;
  const tC = dCp / SC;
  const tH = dHp / SH;
  return Math.sqrt(tL * tL + tC * tC + tH * tH + RT * tC * tH);
}

// ---------------------------------------------------------------------------
// Imagem: luminância e ΔE por pixel
// ---------------------------------------------------------------------------

function validarPar(a, b, quem) {
  if (!a || !b || !a.data || !b.data) throw new Error(`${quem}: imagem ausente`);
  if (a.width !== b.width || a.height !== b.height) {
    throw new Error(`${quem}: as imagens têm tamanhos diferentes (${a.width}x${a.height} × ${b.width}x${b.height})`);
  }
}

// Canal Y (BT.709) sobre valores sRGB/255 — é o que o SSIM usa (BENCHMARK §4.1 M1).
function canalY(img, indice) {
  const o = indice * 4;
  return 0.2126 * (img.data[o] / 255) + 0.7152 * (img.data[o + 1] / 255) + 0.0722 * (img.data[o + 2] / 255);
}

// Luminância LINEAR (M3): R, G, B linearizados antes de ponderar.
function luminanciaLinear(img, indice) {
  const o = indice * 4;
  return (
    0.2126 * srgbToLinear(img.data[o]) +
    0.7152 * srgbToLinear(img.data[o + 1]) +
    0.0722 * srgbToLinear(img.data[o + 2])
  );
}

export function deltaEMap(a, b) {
  validarPar(a, b, 'deltaEMap');
  const n = a.width * a.height;
  const mapa = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const labA = rgbToLab(a.data[o], a.data[o + 1], a.data[o + 2]);
    const labB = rgbToLab(b.data[o], b.data[o + 1], b.data[o + 2]);
    mapa[i] = deltaE2000(labA, labB);
  }
  return mapa;
}

// P95 por nearest-rank: ordem crescente e o valor da posição ceil(0,95·N).
export function estatisticasDoMapa(mapa) {
  const n = mapa.length;
  if (n === 0) return { mean: 0, p95: 0, max: 0 };
  const ordenado = Float64Array.from(mapa);
  ordenado.sort();
  let soma = 0;
  for (let i = 0; i < n; i++) soma += ordenado[i];
  const rank = Math.max(1, Math.ceil(0.95 * n));
  return { mean: soma / n, p95: ordenado[rank - 1], max: ordenado[n - 1] };
}

export function deltaEStats(a, b) {
  return estatisticasDoMapa(deltaEMap(a, b));
}

// ---------------------------------------------------------------------------
// SSIM (M1)
// ---------------------------------------------------------------------------

const JANELA_SSIM = 11;
const RAIO_SSIM = (JANELA_SSIM - 1) / 2; // 5
const SIGMA_SSIM = 1.5;
const C1_SSIM = (0.01 * 1) ** 2; // K1 = 0,01, L = 1 -> 1e-4
const C2_SSIM = (0.03 * 1) ** 2; // K2 = 0,03, L = 1 -> 9e-4

// Kernel gaussiano 11×11 normalizado (separável: 1D de 11 taps com σ = 1,5).
function kernelGaussiano() {
  const k = new Float64Array(JANELA_SSIM);
  let soma = 0;
  for (let i = -RAIO_SSIM; i <= RAIO_SSIM; i++) {
    const v = Math.exp(-(i * i) / (2 * SIGMA_SSIM * SIGMA_SSIM));
    k[i + RAIO_SSIM] = v;
    soma += v;
  }
  for (let i = 0; i < k.length; i++) k[i] /= soma;
  return k;
}

// Convolução separável só com janelas totalmente dentro da imagem ("valid").
function gaussValid(src, width, height, k) {
  const larg = width - 2 * RAIO_SSIM;
  const alt = height - 2 * RAIO_SSIM;
  const tmp = new Float64Array(larg * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < larg; x++) {
      let s = 0;
      for (let i = 0; i < k.length; i++) s += k[i] * src[y * width + x + i];
      tmp[y * larg + x] = s;
    }
  }
  const out = new Float64Array(larg * alt);
  for (let y = 0; y < alt; y++) {
    for (let x = 0; x < larg; x++) {
      let s = 0;
      for (let i = 0; i < k.length; i++) s += k[i] * tmp[(y + i) * larg + x];
      out[y * larg + x] = s;
    }
  }
  return out;
}

function planeY(img) {
  const n = img.width * img.height;
  const p = new Float64Array(n);
  for (let i = 0; i < n; i++) p[i] = canalY(img, i);
  return p;
}

function quadrado(p) {
  const q = new Float64Array(p.length);
  for (let i = 0; i < p.length; i++) q[i] = p[i] * p[i];
  return q;
}

function produto(x, y) {
  const p = new Float64Array(x.length);
  for (let i = 0; i < x.length; i++) p[i] = x[i] * y[i];
  return p;
}

// Imagem menor que a janela 11×11: usa a imagem inteira como uma única janela,
// para a função continuar definida (o caso de uso real sempre passa de 11 px).
function ssimGlobal(x, y) {
  const n = x.length;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    sx += x[i];
    sy += y[i];
    sxx += x[i] * x[i];
    syy += y[i] * y[i];
    sxy += x[i] * y[i];
  }
  const mu1 = sx / n;
  const mu2 = sy / n;
  const v1 = sxx / n - mu1 * mu1;
  const v2 = syy / n - mu2 * mu2;
  const cov = sxy / n - mu1 * mu2;
  const den = (mu1 * mu1 + mu2 * mu2 + C1_SSIM) * (v1 + v2 + C2_SSIM);
  return den === 0 ? 0 : ((2 * mu1 * mu2 + C1_SSIM) * (2 * cov + C2_SSIM)) / den;
}

export function ssimY(a, b) {
  validarPar(a, b, 'ssimY');
  const { width, height } = a;
  if (width < JANELA_SSIM || height < JANELA_SSIM) {
    return ssimGlobal(planeY(a), planeY(b));
  }
  const k = kernelGaussiano();
  const x = planeY(a);
  const y = planeY(b);
  const muX = gaussValid(x, width, height, k);
  const muY = gaussValid(y, width, height, k);
  const muXX = gaussValid(quadrado(x), width, height, k);
  const muYY = gaussValid(quadrado(y), width, height, k);
  const muXY = gaussValid(produto(x, y), width, height, k);

  let soma = 0;
  let janelas = 0;
  for (let i = 0; i < muX.length; i++) {
    const m1 = muX[i];
    const m2 = muY[i];
    const v1 = muXX[i] - m1 * m1;
    const v2 = muYY[i] - m2 * m2;
    const cov = muXY[i] - m1 * m2;
    const den = (m1 * m1 + m2 * m2 + C1_SSIM) * (v1 + v2 + C2_SSIM);
    soma += den === 0 ? 0 : ((2 * m1 * m2 + C1_SSIM) * (2 * cov + C2_SSIM)) / den;
    janelas++;
  }
  return janelas === 0 ? 0 : soma / janelas;
}

// ---------------------------------------------------------------------------
// Histograma de luminância (M3) e percentis
// ---------------------------------------------------------------------------

// Faixa do M3 (BENCHMARK §4.1): log2(L) ∈ [-12, 4], `bins` caixas iguais.
const LOG2_MIN = -12;
const LOG2_MAX = 4;

export function histogramLog2(img, bins = 64) {
  if (!img || !img.data) throw new Error('histogramLog2: imagem ausente');
  if (!Number.isInteger(bins) || bins < 1) throw new Error(`histogramLog2: bins inválido (${bins})`);
  const n = img.width * img.height;
  const histograma = new Float64Array(bins);
  const escala = bins / (LOG2_MAX - LOG2_MIN);
  for (let i = 0; i < n; i++) {
    const l = luminanciaLinear(img, i);
    const log = l > 0 ? Math.log2(l) : Number.NEGATIVE_INFINITY;
    let caixa = Math.floor((log - LOG2_MIN) * escala);
    if (!Number.isFinite(caixa) || caixa < 0) caixa = 0; // abaixo da faixa -> primeira
    else if (caixa >= bins) caixa = bins - 1; // acima da faixa -> última
    histograma[caixa] += 1;
  }
  for (let i = 0; i < bins; i++) histograma[i] /= n;
  return histograma;
}

export function bhattacharyya(h1, h2) {
  if (h1.length !== h2.length) throw new Error('bhattacharyya: histogramas de tamanhos diferentes');
  let soma = 0;
  for (let i = 0; i < h1.length; i++) soma += Math.sqrt(h1[i] * h2[i]);
  return soma;
}

// Percentis em stops: nearest-rank sobre log2(L), recortado na faixa do M3
// ([-12, 4]) para nunca emitir −∞/null no metrics.json de uma imagem preta.
export function percentileStops(img, percentis = [1, 50, 99]) {
  if (!img || !img.data) throw new Error('percentileStops: imagem ausente');
  const n = img.width * img.height;
  const logs = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const l = luminanciaLinear(img, i);
    logs[i] = l > 0 ? Math.log2(l) : Number.NEGATIVE_INFINITY;
  }
  logs.sort();
  return percentis.map((p) => {
    if (!(p > 0 && p <= 100)) throw new Error(`percentileStops: percentil inválido (${p})`);
    const rank = Math.max(1, Math.min(n, Math.ceil((p / 100) * n)));
    const v = logs[rank - 1];
    if (!Number.isFinite(v)) return LOG2_MIN;
    return Math.min(LOG2_MAX, Math.max(LOG2_MIN, v));
  });
}
