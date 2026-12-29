import { arcSample, orientedRect, type MultiPolygon, type Ring } from '@hestia/geom';
import type { WallFrame } from './frame.ts';
import { openingPlaneOf, type Opening, type OpeningShape } from '@hestia/model';
import { inclinedFitsArc, type TiltCut } from './openingTilt.ts';
import type { OpeningGeometry } from './types.ts';

/** A forma de contorno livre do vão entra na geometria por aqui (despacho do furo em `furoContornoDespacho.ts`). */
export { formaDoVao } from './furoContornoDespacho.ts';

/** Folga do furo além das faces (m). */
const CUT_MARGIN = 0.02;

/**
 * Meia profundidade do furo numa parede curva: o retângulo é reto (tangente no centro do vão, o mesmo do batente, da folha e
 * do retorno) e as faces se afastam dele até R − √(R² − h²) nas ombreiras (h = meia largura do furo).
 */
export function cutHalfOf(f: WallFrame, half: number): number {
  const R = f.arc!.radius;
  const drift = R - Math.sqrt(Math.max(0, R * R - half * half));
  return f.thickness / 2 + CUT_MARGIN + drift;
}

/** Meia profundidade do retângulo do furo (m). */
export const openingCutHalf = (g: OpeningGeometry): number => g.cutHalf ?? g.thickness / 2 + CUT_MARGIN;

export const openingRect = (g: OpeningGeometry): MultiPolygon => [
  [orientedRect(g.center.x, g.center.y, g.u.x, g.u.y, g.roughWidth / 2, openingCutHalf(g))],
];

/** Anel da abertura (setor curvo em parede curva, retângulo na parede reta), com meia-largura/meia-profundidade informadas. */
export function openingBandRing(g: OpeningGeometry, halfWidth = g.width / 2, halfDepth = g.thickness / 2 + CUT_MARGIN): Ring {
  if (g.curve) {
    return [
      ...arcSample(g.curve.arc, g.offset - halfWidth, g.offset + halfWidth, g.curve.sMid + halfDepth, 0.005),
      ...arcSample(g.curve.arc, g.offset + halfWidth, g.offset - halfWidth, g.curve.sMid - halfDepth, 0.005),
    ];
  }
  return orientedRect(g.center.x, g.center.y, g.u.x, g.u.y, halfWidth, halfDepth);
}

/** Furo real que recorta as camadas da parede: setor radial em paredes curvas para acompanhar o batente/alizar. */
export const openingHole = (g: OpeningGeometry): MultiPolygon => [[openingBandRing(g, g.roughWidth / 2, g.thickness / 2 + CUT_MARGIN)]];

/**
 * Vão cortado perpendicular às faces numa parede inclinada de `tiltDeg` graus (F2.8): o mesmo retângulo de planta de
 * `openingRect`, com topo e peitoril deslocados pelo sólido (ver `tiltCutZ`). Cotas relativas à base da parede.
 */
export function openingTiltCut(g: OpeningGeometry, tiltDeg: number): TiltCut {
  const th = (tiltDeg * Math.PI) / 180;
  return {
    cx: g.center.x, cy: g.center.y, ux: g.u.x, uy: g.u.y, nx: g.n.x, ny: g.n.y,
    halfW: g.roughWidth / 2, halfD: openingCutHalf(g),
    z0: g.sill, z1: g.sill + g.roughHeight, sn: Math.sin(th), cs: Math.cos(th),
  };
}

/**
 * Plano efetivo do vão na parede inclinada (F2.8): `{ tiltPlane: 'inclinado' }` só quando vale o corte inclinado e ele cabe.
 * O limite `w² ≤ 0,4·R` é do corte em RETÂNGULO (prisma reto em planta, que se afasta das faces em arco). O vão com FORMA
 * (`shaped`) é furado pelo contorno, com o cortador radial e a largura tangencial do caixilho (`cortador_curvo`), sem esse
 * desvio: ele segue o plano inclinado em qualquer raio. Se o furo por contorno não estiver disponível (sem o cliente do kernel)
 * o vão cai no retângulo e `openingShapeIssues` já avisa que a forma foi ignorada.
 */
export function openingTiltPlane(o: Opening, f: WallFrame, roughWidth: number, shaped = false): { tiltPlane?: 'inclinado' } {
  return f.wall.tilt && openingPlaneOf(o) === 'inclinado' && (shaped || inclinedFitsArc(roughWidth, f.arc?.radius)) ? { tiltPlane: 'inclinado' } : {};
}

/**
 * Vão RETANGULAR em parede em arco e inclinada, no plano inclinado e dentro do limite do corte reto: sai pelo contorno (o mesmo
 * caminho do vão com forma, com o retângulo do vão bruto como polígono). O prisma de planta do corte reto deixava, nessa parede,
 * fresta na verga, dentes sob a peitoril e leques de triangulação; o cortador radial do contorno encosta o caixilho no furo.
 * Fora do limite `w² ≤ 0,4·R` segue o corte vertical e o aviso (`openingPlaneIssues`).
 */
export function formaRetangularNoArcoInclinado(o: Opening, f: WallFrame, rough: { width: number; height: number }): { forma?: OpeningShape } {
  if (!f.arc || !f.wall.tilt || openingPlaneOf(o) !== 'inclinado' || !inclinedFitsArc(rough.width, f.arc.radius)) return {};
  const { width: w, height: h } = rough;
  return { forma: { kind: 'polygon', width: w, height: h, points: [{ u: 0, v: 0 }, { u: w, v: 0 }, { u: w, v: h }, { u: 0, v: h }] } };
}

/** Vãos 'inclinado' da parede inclinada para o sólido; objeto vazio quando não há. */
export function openingTiltCuts(opens: OpeningGeometry[], wallId: string, tilt: number | undefined): { tiltCuts?: TiltCut[] } {
  if (!tilt) return {};
  const cuts = opens.filter((g) => g.hostId === wallId && g.tiltPlane).map((g) => openingTiltCut(g, tilt));
  return cuts.length ? { tiltCuts: cuts } : {};
}
