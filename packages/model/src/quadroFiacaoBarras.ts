/*
 * Barras no caminho dos condutores do quadro: quem não se liga numa barra só passa por cima dela à frente da face,
 * nunca por dentro da peça. A profundidade cresce para o fundo da caixa. Só cálculo, puro (mm).
 */

export interface BarraNoCaminho {
  id: string;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  /** Profundidade da face da frente da barra. */
  yFrente: number;
  /** Barra de distribuição no vão entre as fileiras, no caminho de quem passa de uma à outra. */
  noVao?: boolean;
}

/** Folga de frente em torno da barra e recuo do eixo do condutor à frente da face. */
const FOLGA_EM_VOLTA_MM = 1;
const RECUO_DA_FACE_MM = 0.8;

/** Profundidade máxima do condutor em cada ponto do desenho de frente (`Infinity` onde não há barra alheia). */
export function tetoNasBarras(barras: readonly BarraNoCaminho[], terminais: readonly string[], x: ArrayLike<number>, z: ArrayLike<number>): Float64Array {
  const alheias = barras.filter((b) => !terminais.some((t) => t.startsWith(`bus_${b.id}_`)));
  const teto = new Float64Array(x.length).fill(Infinity);
  for (let k = 0; k < x.length; k++) {
    for (const b of alheias) {
      if (x[k]! < b.x0 - FOLGA_EM_VOLTA_MM || x[k]! > b.x1 + FOLGA_EM_VOLTA_MM || z[k]! < b.z0 - FOLGA_EM_VOLTA_MM || z[k]! > b.z1 + FOLGA_EM_VOLTA_MM) continue;
      teto[k] = Math.min(teto[k]!, b.yFrente - RECUO_DA_FACE_MM);
    }
  }
  return teto;
}
