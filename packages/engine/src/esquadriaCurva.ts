/**
 * Lei da esquadria curva (0.3.0), única para 3D e IFC: leva um ponto do referencial do vão (x ao longo da tangente no
 * centro do vão, y na normal à esquerda, z a partir do peitoril) ao arco da parede. Em parede inclinada, `y` já inclui o
 * deslocamento `(peitoril + z)·tanθ` da superfície média (o referencial da inclinação, ou o cisalhamento no IFC).
 *
 * Ao longo do arco o ângulo é `x / R_z`, com `R_z = R + k·(peitoril + z)·tanθ` (o raio da superfície média na cota do ponto,
 * com o alargamento do cone do `tiltMap`, a mesma lei do furo por contorno do sólido da parede: largura tangencial constante);
 * o raio do ponto é `R + k·y`. Vão SEM forma (retângulo) é furado em prisma de planta, cujas ombreiras são geratrizes do cone
 * (ângulo constante em z): ali a lei é a radial (`radial`), `x / R`, e o caixilho encosta nas ombreiras sem folga.
 */
export interface CurvaDoVao {
  radius: number;
  /** +1: a parede abaula à esquerda (centro à direita); −1: o contrário. */
  k: number;
  /** tan(θ) da inclinação da parede (0 = prumo). */
  tn: number;
  /** Peitoril (cota do vão em relação à base da parede). */
  sill: number;
  /** Ombreiras nas geratrizes do cone (furo retangular em prisma de planta): ângulo `x / R`, sem o alargamento com a cota. */
  radial?: boolean;
}

/** Flecha máxima da corda entre vértices da peça curva (m): o encaixe no furo fica abaixo de 1 mm. */
export const FLECHA_MAX_CURVA = 0.0001;

/** Corda máxima ao longo de x (m) entre dois vértices consecutivos da peça curva. */
export const cordaMaximaCurva = (radius: number): number => Math.sqrt(8 * radius * FLECHA_MAX_CURVA);

export function curvarPontoNoVao(c: CurvaDoVao, x: number, y: number, z: number): [number, number, number] {
  const rz = c.radial ? c.radius : c.radius + c.k * (c.sill + z) * c.tn;
  const phi = x / rz;
  const rho = c.radius + c.k * y;
  return [rho * Math.sin(phi), -c.k * c.radius + c.k * rho * Math.cos(phi), z];
}
