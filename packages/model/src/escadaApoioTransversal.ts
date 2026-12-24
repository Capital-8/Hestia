import type { EmitirBarraEscada } from './escadaArmadura.ts';

type P3 = [number, number, number];

export interface BarraNaFila {
  args: Parameters<EmitirBarraEscada>;
  longitudinal: boolean;
  /** Transversal de patamar: precisa de uma longitudinal encostada. */
  apoiar: boolean;
}

const PASSO = 0.005;
const ALCANCE = 0.3;
const FOLGA = 0.006;

function distancia(p: readonly number[], a: readonly number[], b: readonly number[]): number {
  const v = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
  const t = Math.max(0, Math.min(1, v.reduce((s, x, i) => s + x * (p[i]! - a[i]!), 0) / (v.reduce((s, x) => s + x * x, 0) || 1)));
  return Math.hypot(...v.map((x, i) => p[i]! - a[i]! - x * t));
}

/** O trecho principal da barra: o maior em planta (as pernas saem quase na vertical). */
function principal(pts: readonly P3[]): [P3, P3] {
  let melhor: [P3, P3] = [pts[0]!, pts[1]!];
  for (let i = 1; i < pts.length; i++) {
    const comp = Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
    if (comp > Math.hypot(melhor[1][0] - melhor[0][0], melhor[1][1] - melhor[0][1])) melhor = [pts[i - 1]!, pts[i]!];
  }
  return melhor;
}

/**
 * No canto reentrante a longitudinal sai do fundo do patamar antes da borda: a transversal que ficaria sem apoio
 * anda em planta, para o lado mais perto, até encostar numa longitudinal.
 */
export function apoiarTransversais(fila: readonly BarraNaFila[]): void {
  const apoios = fila.filter((b) => b.longitudinal);
  for (const barra of fila) {
    if (!barra.apoiar) continue;
    const [regra, , , pts] = barra.args;
    const [a, b] = principal(pts);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!(len > 1e-6)) continue;
    const normal = [-(b[1] - a[1]) / len, (b[0] - a[0]) / len] as const;
    const encosta = (d: number): boolean =>
      apoios.some((o) => {
        const alcance = (regra.bitolaMm + o.args[0].bitolaMm) / 2000 + FOLGA;
        const q = o.args[3];
        for (let t = 0; t <= 1.0001; t += 0.01) {
          const p = [a[0] + (b[0] - a[0]) * t + normal[0] * d, a[1] + (b[1] - a[1]) * t + normal[1] * d, a[2] + (b[2] - a[2]) * t];
          if (q.some((ponto, i) => i > 0 && distancia(p, q[i - 1]!, ponto) <= alcance)) return true;
        }
        return false;
      });
    if (encosta(0)) continue;
    for (let d = PASSO; d <= ALCANCE; d += PASSO) {
      const achado = encosta(d) ? d : encosta(-d) ? -d : null;
      if (achado === null) continue;
      barra.args[3] = pts.map((p): P3 => [p[0] + normal[0] * achado, p[1] + normal[1] * achado, p[2]]);
      break;
    }
  }
}
