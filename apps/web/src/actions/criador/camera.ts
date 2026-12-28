/** Câmera da foto do móvel isolado: azimute (0 = de frente, 90 = lado direito, 180 = costas), elevação e enquadramento. */

export type V3 = [number, number, number];

export interface Tomada {
  azimute: number;
  elevacao: number;
  /** Recorte próximo: caixa (mm) a enquadrar em vez do móvel inteiro. */
  recorte?: { min: V3; max: V3 };
  semPortas?: boolean;
  fov?: number;
}

export const TOMADAS = {
  perspectiva: { azimute: -35, elevacao: 18 },
  frente: { azimute: 0, elevacao: 0, fov: 12 },
  lado: { azimute: 90, elevacao: 0, fov: 12 },
  costas: { azimute: 145, elevacao: 18 },
} as const satisfies Record<string, Tomada>;

/** Olho e alvo em metros para a caixa (mm) caber inteira no quadro de proporção `aspecto`. */
export function enquadrar(caixa: { min: V3; max: V3 }, tomada: Tomada, aspecto: number): { olho: V3; alvo: V3; fov: number } {
  const fov = tomada.fov ?? 30;
  const az = (tomada.azimute * Math.PI) / 180;
  const el = (tomada.elevacao * Math.PI) / 180;
  const dir: V3 = [Math.sin(az) * Math.cos(el), -Math.cos(az) * Math.cos(el), Math.sin(el)];
  const alvo = [0, 1, 2].map((d) => (caixa.min[d]! + caixa.max[d]!) / 2000) as V3;
  const direita: V3 = [Math.cos(az), Math.sin(az), 0];
  const cima: V3 = [-Math.sin(az) * Math.sin(el), Math.cos(az) * Math.sin(el), Math.cos(el)];
  const meiaV = Math.tan((fov * Math.PI) / 360) * 0.92;
  const meiaH = meiaV * aspecto;
  let distancia = 0.05;
  for (let c = 0; c < 8; c++) {
    const p = [0, 1, 2].map((d) => (c & (1 << d) ? caixa.max[d]! : caixa.min[d]!) / 1000 - alvo[d]!) as V3;
    const escalar = (v: V3): number => p[0] * v[0] + p[1] * v[1] + p[2] * v[2];
    distancia = Math.max(distancia, escalar(dir) + Math.abs(escalar(direita)) / meiaH, escalar(dir) + Math.abs(escalar(cima)) / meiaV);
  }
  return { olho: [0, 1, 2].map((d) => alvo[d]! + dir[d]! * distancia) as V3, alvo, fov };
}
