// Barra mais longa que o comprimento comercial: divide em pedaços iguais, emendados por transpasse. Puro e sem estado.
type P3 = [number, number, number];

/** Comprimento de barra comprada, quando a regra não diz outro (`comprimentoMaximoMm`). */
export const COMPRIMENTO_BARRA_PADRAO_MM = 12000;
/** Transpasse da emenda em diâmetros da barra, quando a regra não diz outro (`emendaDiametros`). */
export const EMENDA_PADRAO_DIAMETROS = 40;

const dist = (a: P3, b: P3): number => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);

/** Trecho da polilinha entre os comprimentos de arco `de` e `ate`. */
function recorte(pts: readonly P3[], de: number, ate: number): P3[] {
  const out: P3[] = [];
  let s = 0;
  const em = (a: P3, b: P3, t: number): P3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const l = dist(a, b);
    if (l <= 0) continue;
    const s1 = s + l;
    if (s1 > de + 1e-9 && s < ate - 1e-9) {
      if (out.length === 0) out.push(em(a, b, Math.max(0, (de - s) / l)));
      out.push(em(a, b, Math.min(1, (ate - s) / l)));
    }
    s = s1;
  }
  return out;
}

/**
 * Divide o caminho em pedaços de no máximo `maximoM`, cada um sobrepondo o anterior em `transpasseM`. Os pedaços têm o
 * mesmo comprimento (menos tipos de peça). Os pedaços ímpares saem deslocados `afastamentoM` na horizontal, para o lado
 * de `centro`, porque barras emendadas ficam lado a lado. `null` quando a barra cabe inteira ou o caminho é fechado.
 */
export function partirNoComprimentoMaximo(pts: readonly P3[], maximoM: number, transpasseM: number, afastamentoM: number, centro?: { x: number; y: number }): P3[][] | null {
  if (!(maximoM > 0) || pts.length < 2 || dist(pts[0]!, pts[pts.length - 1]!) < 1e-6) return null;
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += dist(pts[i - 1]!, pts[i]!);
  if (total <= maximoM + 1e-6 || maximoM - transpasseM < 1) return null;
  const n = Math.ceil((total - transpasseM) / (maximoM - transpasseM) - 1e-9);
  const L = (total + (n - 1) * transpasseM) / n;
  return Array.from({ length: n }, (_, k) => {
    const de = k * (L - transpasseM);
    const peca = recorte(pts, de, k === n - 1 ? total : de + L);
    if (k % 2 === 0) return peca;
    const a = peca[0]!;
    const b = peca[peca.length - 1]!;
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let nx = d > 1e-6 ? -(b[1] - a[1]) / d : 1;
    let ny = d > 1e-6 ? (b[0] - a[0]) / d : 0;
    if (centro && (centro.x - (a[0] + b[0]) / 2) * nx + (centro.y - (a[1] + b[1]) / 2) * ny < 0) {
      nx = -nx;
      ny = -ny;
    }
    return peca.map((q): P3 => [q[0] + nx * afastamentoM, q[1] + ny * afastamentoM, q[2]]);
  });
}
