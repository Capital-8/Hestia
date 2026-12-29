/**
 * Vista de uma referência: câmera em perspectiva (foto) ou desenho ortogonal (frente, lado, topo). Converte ponto do
 * móvel (mm) em pixel e pixel em raio. Contrato da câmera igual ao de `enquadrar`: olho e alvo em metros, fov vertical.
 */

import { escalar, menos, soma, unitario, vetorial, vezes, type V2, type V3 } from './linear.ts';

export interface CameraFoto {
  olho: V3;
  alvo: V3;
  /** Giro em torno do eixo de visão, em graus. */
  giro: number;
  fov: number;
}

export const VISTAS_ORTO = ['frente', 'tras', 'lado_direito', 'lado_esquerdo', 'topo'] as const;
export type VistaOrto = (typeof VISTAS_ORTO)[number];

/** Direita e cima do desenho, no quadro do móvel (frente em y=0, +x à direita de quem olha de frente). */
const EIXOS_ORTO: Record<VistaOrto, [V3, V3]> = {
  frente: [[1, 0, 0], [0, 0, 1]],
  tras: [[-1, 0, 0], [0, 0, 1]],
  lado_direito: [[0, 1, 0], [0, 0, 1]],
  lado_esquerdo: [[0, -1, 0], [0, 0, 1]],
  topo: [[1, 0, 0], [0, 1, 0]],
};

export interface Raio {
  origem: V3;
  direcao: V3;
}

export interface Vista {
  largura: number;
  altura: number;
  /** Pixel de um ponto em mm; `null` se atrás da câmera. */
  projetar(p: V3): V2 | null;
  /** Raio (mm) que sai do pixel. */
  raio(px: V2): Raio;
  /** Direção do ponto até quem olha (para achar o contorno aparente). */
  paraOlho(p: V3): V3;
}

export function baseDaCamera(c: CameraFoto): { frente: V3; direita: V3; cima: V3 } {
  const frente = unitario(menos(c.alvo, c.olho));
  const lado = vetorial(frente, [0, 0, 1]);
  const d0: V3 = Math.hypot(...lado) < 1e-9 ? [1, 0, 0] : unitario(lado);
  const u0 = vetorial(d0, frente);
  const g = (c.giro * Math.PI) / 180;
  const direita = soma(vezes(d0, Math.cos(g)), vezes(u0, Math.sin(g)));
  return { frente, direita, cima: vetorial(direita, frente) };
}

export function vistaDaCamera(c: CameraFoto, largura: number, altura: number): Vista {
  const { frente, direita, cima } = baseDaCamera(c);
  const olho = vezes(c.olho, 1000);
  const f = altura / 2 / Math.tan((c.fov * Math.PI) / 360);
  return {
    largura,
    altura,
    projetar(p) {
      const d = menos(p, olho);
      const z = escalar(d, frente);
      return z < 1 ? null : [largura / 2 + (f * escalar(d, direita)) / z, altura / 2 - (f * escalar(d, cima)) / z];
    },
    raio([u, v]) {
      const direcao = unitario(soma(frente, soma(vezes(direita, (u - largura / 2) / f), vezes(cima, (altura / 2 - v) / f))));
      return { origem: olho, direcao };
    },
    paraOlho: (p) => unitario(menos(olho, p)),
  };
}

export interface MarcaOrto {
  px: V2;
  mm: V3;
}

/** Desenho ortogonal calibrado por dois pontos: escala, giro da folha e deslocamento. */
export function vistaOrto(nome: VistaOrto, marcas: readonly [MarcaOrto, MarcaOrto], largura: number, altura: number): Vista & { pxPorMm: number; giro: number } {
  const [dir, cima] = EIXOS_ORTO[nome];
  // Coordenadas do desenho em mm, com v para baixo como no pixel.
  const plano = (p: V3): V2 => [escalar(p, dir), -escalar(p, cima)];
  const [a, b] = marcas;
  const m0 = plano(a.mm);
  const m1 = plano(b.mm);
  const dm: V2 = [m1[0] - m0[0], m1[1] - m0[1]];
  const dp: V2 = [b.px[0] - a.px[0], b.px[1] - a.px[1]];
  const escala = Math.hypot(...dp) / Math.hypot(...dm);
  if (!Number.isFinite(escala) || escala <= 0) throw new Error('os dois pontos de escala precisam ser diferentes no pixel e em mm, neste plano');
  const g = Math.atan2(dp[1], dp[0]) - Math.atan2(dm[1], dm[0]);
  const [cg, sg] = [Math.cos(g), Math.sin(g)];
  const normal = unitario(vetorial(dir, cima));
  const projetar = (p: V3): V2 => {
    const q = plano(p);
    const x = q[0] - m0[0];
    const y = q[1] - m0[1];
    return [a.px[0] + escala * (cg * x - sg * y), a.px[1] + escala * (sg * x + cg * y)];
  };
  return {
    largura,
    altura,
    pxPorMm: escala,
    giro: (g * 180) / Math.PI,
    projetar,
    raio([u, v]) {
      const x = (cg * (u - a.px[0]) + sg * (v - a.px[1])) / escala + m0[0];
      const y = (-sg * (u - a.px[0]) + cg * (v - a.px[1])) / escala + m0[1];
      const base = soma(vezes(dir, x), vezes(cima, -y));
      return { origem: soma(base, vezes(normal, 1e5)), direcao: vezes(normal, -1) };
    },
    paraOlho: () => normal,
  };
}
