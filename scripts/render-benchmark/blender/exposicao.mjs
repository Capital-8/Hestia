// W23a — iguala a exposição de duas imagens por UM fator global.
//
// A comparação Cycles × Hestia só vale depois de alinhar a exposição: os dois renderizadores
// escolhem exposição própria (o Hestia usa ACES + EV do projeto; o Cycles desta bancada usa
// `view_transform = Standard` + um EV fixo). Aqui o fator é calculado em luz **linear**:
//
//   k = Σ(L_nossa · L_cycles) / Σ(L_cycles²)
//
// (mínimos quadrados sobre a luminância BT.709), ignorando pixels recortados (algum canal
// >= 0,996) ou quase pretos. O MESMO k multiplica os três canais lineares de todos os pixels do
// Cycles; depois a imagem volta ao sRGB 8 bits pela OETF exata. Nada de ganho por canal nem por
// região — se a cor não bater depois de k, isso é conteúdo do relatório, não da exposição.

import { srgbToLinear } from '../../render-compare/metrics.mjs';

const LIMITE_CLIP = 0.996;
const MINIMO_LUMINANCIA = 1e-4;
const MINIMO_PIXELS = 16;

/** OETF sRGB exata (IEC 61966-2-1): linear 0–1 -> sRGB 0–1. */
export function linearParaSrgb(valor) {
  const l = Math.min(1, Math.max(0, valor));
  if (l <= 0) return 0;
  if (l >= 1) return 1;
  return l <= 0.0031308 ? 12.92 * l : 1.055 * Math.pow(l, 1 / 2.4) - 0.055;
}

function luminanciaLinear(img, indice) {
  const o = indice * 4;
  return (
    0.2126 * srgbToLinear(img.data[o]) +
    0.7152 * srgbToLinear(img.data[o + 1]) +
    0.0722 * srgbToLinear(img.data[o + 2])
  );
}

function canaisLineares(img, indice) {
  const o = indice * 4;
  return [srgbToLinear(img.data[o]), srgbToLinear(img.data[o + 1]), srgbToLinear(img.data[o + 2])];
}

function mediana(valores) {
  if (valores.length === 0) return Number.NaN;
  const ordenado = Float64Array.from(valores).sort();
  const meio = ordenado.length >> 1;
  return ordenado.length % 2 === 1 ? ordenado[meio] : (ordenado[meio - 1] + ordenado[meio]) / 2;
}

/**
 * Fator global que leva a luminância da imagem `cycles` para a da imagem `nossa`.
 * As duas precisam ter o mesmo tamanho (mesmo enquadramento).
 */
export function fatorDeExposicao(nossa, cycles, { limiteClip = LIMITE_CLIP, minimoLuminancia = MINIMO_LUMINANCIA } = {}) {
  if (!nossa?.data || !cycles?.data) throw new Error('fatorDeExposicao: imagem ausente');
  if (nossa.width !== cycles.width || nossa.height !== cycles.height) {
    throw new Error(
      `fatorDeExposicao: as imagens têm tamanhos diferentes (${nossa.width}x${nossa.height} × ${cycles.width}x${cycles.height})`,
    );
  }
  const n = nossa.width * nossa.height;
  let somaCC = 0;
  let somaNC = 0;
  let usados = 0;
  const razoes = [];
  for (let i = 0; i < n; i++) {
    const a = canaisLineares(nossa, i);
    const b = canaisLineares(cycles, i);
    if (a.some((c) => c >= limiteClip) || b.some((c) => c >= limiteClip)) continue;
    const la = luminanciaLinear(nossa, i);
    const lb = luminanciaLinear(cycles, i);
    if (la < minimoLuminancia || lb < minimoLuminancia) continue;
    somaCC += lb * lb;
    somaNC += la * lb;
    razoes.push(la / lb);
    usados++;
  }
  const avisos = [];
  let fator = 1;
  if (usados < MINIMO_PIXELS || somaCC <= 0) {
    avisos.push(
      `exposição: só ${usados} pixel(s) útil(eis) para alinhar (recortados/pretos demais); fator 1 aplicado`,
    );
  } else {
    fator = somaNC / somaCC;
  }
  if (!Number.isFinite(fator) || fator <= 0) {
    avisos.push(`exposição: fator calculado inválido (${fator}); fator 1 aplicado`);
    fator = 1;
  } else if (fator < 0.05 || fator > 20) {
    avisos.push(`exposição: fator ${fator.toFixed(3)} fora da faixa usual 0,05–20; confira o EV do Cycles`);
  }
  return {
    fator,
    metodo: 'mínimos quadrados sobre a luminância BT.709 linear, pixels não recortados',
    pixelsUsados: usados,
    pixelsTotais: n,
    razaoMediana: Number.isFinite(mediana(razoes)) ? mediana(razoes) : null,
    avisos,
  };
}

/** Aplica `fator` em luz linear aos três canais RGB; devolve uma imagem RGBA 8 bits nova. */
export function aplicarFator(imagem, fator) {
  if (!imagem?.data) throw new Error('aplicarFator: imagem ausente');
  if (!Number.isFinite(fator) || fator <= 0) throw new Error(`aplicarFator: fator inválido (${fator})`);
  const data = new Uint8Array(imagem.data.length);
  for (let i = 0; i < imagem.width * imagem.height; i++) {
    const o = i * 4;
    for (let c = 0; c < 3; c++) {
      const linear = srgbToLinear(imagem.data[o + c]) * fator;
      data[o + c] = Math.max(0, Math.min(255, Math.round(linearParaSrgb(linear) * 255)));
    }
    data[o + 3] = imagem.data[o + 3];
  }
  return { width: imagem.width, height: imagem.height, data };
}
