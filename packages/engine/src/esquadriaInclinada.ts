/**
 * Referencial da esquadria numa parede inclinada (C3, decisões E1/E11), única para o 3D e o IFC. O vão vive no sistema local
 * (x ao longo da parede, y normal à esquerda, z a partir do peitoril). A transformação é `p' = T(0, ty, 0) · Rx(rx) · p`:
 *  - plano 'inclinado': todo o conjunto no plano da face, rotação −θ em torno de x e deslocamento `peitoril·tanθ`;
 *  - plano 'vertical': caixilho em prumo ancorado na face de ancoragem (translação só), com a peça mais saliente encostada.
 * `peças` são as caixas fechadas (s0, s1, dy) usadas para achar a ponta que encosta na face no plano vertical.
 */
export interface RefInclinado {
  /** Rotação em torno de x (rad). */
  rx: number;
  /** Translação em y (m). */
  ty: number;
}

export interface CaixaS {
  s0: number;
  s1: number;
  dy?: number;
}

export function refDaEsquadriaInclinada(tiltDeg: number, plano: 'inclinado' | 'vertical', sill: number, espessura: number, pecas: readonly CaixaS[]): RefInclinado | null {
  if (!tiltDeg) return null;
  const th = (tiltDeg * Math.PI) / 180;
  const tn = Math.tan(th);
  const cs = Math.cos(th);
  if (plano === 'inclinado') return { rx: -th, ty: sill * tn };
  const sgn = th >= 0 ? 1 : -1;
  let ponta = 0;
  for (const b of pecas) {
    const dy = b.dy ?? 0;
    ponta = Math.max(ponta, sgn > 0 ? b.s1 + dy : -(b.s0 + dy));
  }
  return { rx: 0, ty: sill * tn + sgn * (espessura / (2 * cs) - ponta) };
}

/** Aplica o referencial a um ponto local do vão. */
export function aplicarRefInclinado(r: RefInclinado, x: number, y: number, z: number): [number, number, number] {
  const c = Math.cos(r.rx);
  const s = Math.sin(r.rx);
  return [x, y * c - z * s + r.ty, y * s + z * c];
}

/**
 * Furo da parede inclinada no referencial do vão: no plano 'inclinado' o furo é perpendicular às faces (mesmo referencial da
 * esquadria); no plano 'vertical' é o prisma do plano da parede, cisalhado pelo `tiltMap` (y + (peitoril + z)·tanθ).
 */
export function pontoDoFuroInclinado(tiltDeg: number, plano: 'inclinado' | 'vertical', sill: number, x: number, y: number, z: number): [number, number, number] {
  if (!tiltDeg) return [x, y, z];
  if (plano === 'inclinado') return aplicarRefInclinado({ rx: -(tiltDeg * Math.PI) / 180, ty: sill * Math.tan((tiltDeg * Math.PI) / 180) }, x, y, z);
  return [x, y + (sill + z) * Math.tan((tiltDeg * Math.PI) / 180), z];
}
