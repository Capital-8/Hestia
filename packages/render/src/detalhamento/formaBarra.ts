import type { Vec2 } from '@hestia/geom';
import { ESTILO_DESENHO_DETALHAMENTO, larguraTextoMm } from './estilo.ts';
import type { Pincel } from './pincel.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;

/** Marca o ângulo de uma dobra: arco entre o prolongamento da barra e a perna, mais o valor do ângulo. */
export function arcoDeAngulo(p: Pincel, v: Vec2, extDir: Vec2, legDir: Vec2, angulo: number, texto?: string): void {
  const rMm = E.simbolo.setaMm * 1.6;
  const r = p.m(rMm);
  const aExt = (Math.atan2(extDir.y, extDir.x) * 180) / Math.PI;
  let aLeg = (Math.atan2(legDir.y, legDir.x) * 180) / Math.PI;
  while (aLeg - aExt > 180) aLeg -= 360;
  while (aLeg - aExt < -180) aLeg += 360;
  p.seg('cota', v, { x: v.x + extDir.x * r * 1.6, y: v.y + extDir.y * r * 1.6 });
  p.arcoAngular(v, rMm, aExt, aLeg);
  const am = ((aExt + aLeg) / 2) * (Math.PI / 180);
  const rt = r + p.m(1.6);
  const tAng = texto ?? `${angulo}°`;
  const larg = p.m(larguraTextoMm(tAng, E.texto.notaMm));
  const dx = Math.cos(am) * rt;
  p.texto({ x: v.x + dx - (dx < 0 ? larg : 0), y: v.y + Math.sin(am) * rt - p.m(E.texto.notaMm * 0.37) }, tAng, { fontMm: E.texto.notaMm });
}
