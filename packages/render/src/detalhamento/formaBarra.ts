import type { Vec2 } from '@hestia/geom';
import { ESTILO_DESENHO_DETALHAMENTO, larguraTextoMm } from './estilo.ts';
import type { Pincel } from './pincel.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;

/** Caixa ocupada por um texto já escrito (unidades do desenho), para as anotações não se sobreporem. */
export interface CaixaTexto {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  texto: string;
}

export const caixaDoTexto = (p: Pincel, x: number, y: number, texto: string, fontMm: number): CaixaTexto => ({ x0: x, y0: y, x1: x + p.m(larguraTextoMm(texto, fontMm)), y1: y + p.m(fontMm * 0.75), texto });

/** O traço da barra como caixas miúdas, para nenhum texto cair em cima dele. */
export function caixasDoTraco(p: Pincel, pts: readonly Vec2[]): CaixaTexto[] {
  const out: CaixaTexto[] = [];
  const meia = p.m(0.3);
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / p.m(1)));
    for (let k = 0; k <= n; k++) {
      const x = a.x + ((b.x - a.x) * k) / n;
      const y = a.y + ((b.y - a.y) * k) / n;
      out.push({ x0: x - meia, y0: y - meia, x1: x + meia, y1: y + meia, texto: '' });
    }
  }
  return out;
}

export const cruzaTexto = (p: Pincel, c: CaixaTexto, outras: readonly CaixaTexto[]): boolean => {
  const f = p.m(0.4);
  return outras.some((o) => c.x0 < o.x1 + f && c.x1 > o.x0 - f && c.y0 < o.y1 + f && c.y1 > o.y0 - f);
};

/**
 * Marca o ângulo de uma dobra: arco entre o prolongamento da barra e a perna, mais o valor do ângulo. Com `ocupado`, o
 * valor procura um lugar livre ao longo da bissetriz; sem lugar, o mesmo valor já escrito ali perto basta.
 */
export function arcoDeAngulo(p: Pincel, v: Vec2, extDir: Vec2, legDir: Vec2, angulo: number, texto?: string, ocupado?: CaixaTexto[]): void {
  const rMm = E.simbolo.setaMm * 1.6;
  const r = p.m(rMm);
  const aExt = (Math.atan2(extDir.y, extDir.x) * 180) / Math.PI;
  let aLeg = (Math.atan2(legDir.y, legDir.x) * 180) / Math.PI;
  while (aLeg - aExt > 180) aLeg -= 360;
  while (aLeg - aExt < -180) aLeg += 360;
  p.seg('cota', v, { x: v.x + extDir.x * r * 1.6, y: v.y + extDir.y * r * 1.6 });
  p.arcoAngular(v, rMm, aExt, aLeg);
  const am = ((aExt + aLeg) / 2) * (Math.PI / 180);
  const tAng = texto ?? `${angulo}°`;
  const f = E.texto.notaMm;
  const larg = p.m(larguraTextoMm(tAng, f));
  const emRaio = (rt: number): { x: number; y: number } => {
    const dx = Math.cos(am) * rt;
    return { x: v.x + dx - (dx < 0 ? larg : 0), y: v.y + Math.sin(am) * rt - p.m(f * 0.37) };
  };
  const candidatos = [1.6, 4.2, 7].map((mm) => emRaio(r + p.m(mm)));
  // Reservas para quando a bissetriz está tomada: mais longe nela, acima e abaixo do vértice e do lado de fora.
  const reservas = [
    ...[10, 13].map((mm) => emRaio(r + p.m(mm))),
    ...[3, 6, 9].flatMap((mm) => [-1, 1].flatMap((s) => [{ x: v.x - larg / 2, y: v.y + p.m(s > 0 ? mm : -mm - f) }, { x: v.x + (s > 0 ? p.m(mm + 3) : -p.m(mm + 3) - larg), y: v.y - p.m(f * 0.37) }])),
  ];
  // Desvio suave: a bissetriz corre em cima da própria barra, então o valor vai por baixo ou por cima do vértice.
  if (angulo < 25) candidatos.unshift({ x: v.x - larg / 2, y: v.y - p.m(f + 1.6) }, { x: v.x - larg / 2, y: v.y + p.m(2) });
  if (!ocupado) {
    p.texto(candidatos[0]!, tAng, { fontMm: f });
    return;
  }
  // Duas dobras juntas com o mesmo ângulo (as duas pontas de um gancho) levam um valor só.
  if (ocupado.some((o) => o.texto === tAng && Math.hypot(o.x0 - v.x, o.y0 - v.y) < p.m(14))) return;
  const livre = [...candidatos, ...reservas].find((q) => !cruzaTexto(p, caixaDoTexto(p, q.x, q.y, tAng, f), ocupado));
  if (!livre && ocupado.some((o) => o.texto === tAng && Math.hypot(o.x0 - v.x, o.y0 - v.y) < p.m(20))) return;
  const q = livre ?? candidatos[2]!;
  ocupado.push(caixaDoTexto(p, q.x, q.y, tAng, f));
  p.texto(q, tAng, { fontMm: f });
}
