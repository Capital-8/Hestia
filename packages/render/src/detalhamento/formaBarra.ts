import type { Vec2 } from '@hestia/geom';
import { ESTILO_DESENHO_DETALHAMENTO, textoCota, textoCotaMm, larguraTextoMm } from './estilo.ts';
import { arredondar } from './geometriaBarra.ts';
import { chamadaDaPosicao } from './chamadas.ts';
import { Pincel } from './pincel.ts';
import { textoEscalaImpresso } from './textos.ts';
import type { DesenhoDetalhe } from './tipos.ts';
import type { ContextoViga, LinhaBarra } from './vigaContexto.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;

/** Barras que têm dobra (pernas) ganham o desenho desdobrado; a reta já está inteira na elevação. */
export const temForma = (l: LinhaBarra): boolean => l.perna0 > 0 || l.perna1 > 0;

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

/**
 * Barra longitudinal dobrada desdobrada: o eixo reto com as pernas pelos ângulos e raios que o app gerou, cotas das
 * pernas e do trecho reto em cm, ângulo da dobra e a chamada completa embaixo.
 */
export function desenharFormaLongitudinal(c: ContextoViga, l: LinhaBarra): DesenhoDetalhe {
  const escala = l.retoM > 6.5 ? c.escalaElevacao : c.escalaCorte;
  const p = new Pincel(escala, c.perfil);
  const barra = l.barraProj.barra;
  const ang = barra.ganchos?.[0]?.anguloGraus ?? 90;
  const turno = ang >= 90 && ang < 180 ? ang : 90;
  const rad = (turno * Math.PI) / 180;
  const raio = barra.ganchos?.[0]?.raioDobraM ?? 0.02;
  const x0 = 0;
  const x1 = l.retoM;
  const pts: Vec2[] = [];
  // Pernas: a da esquerda sai do início do trecho reto e vira para baixo girando `turno` graus; a da direita é simétrica.
  if (l.perna0 > 0) pts.push({ x: x0 - Math.cos(rad) * l.perna0, y: -Math.sin(rad) * l.perna0 });
  pts.push({ x: x0, y: 0 }, { x: x1, y: 0 });
  if (l.perna1 > 0) pts.push({ x: x1 + Math.cos(rad) * l.perna1, y: -Math.sin(rad) * l.perna1 });
  p.linha('forma', arredondar(pts, raio));
  const xm = (x0 + x1) / 2;
  p.textoSobre(xm, 0, textoCota(l.retoM), { center: true });
  const gap = p.m(1);
  const meio = (len: number): number => -(Math.sin(rad) * len) / 2 - p.m(E.texto.corpoMm * 0.37);
  if (l.perna0 > 0) {
    const a = pts[0]!;
    // A cota da perna fica por dentro da dobra, longe do arco do ângulo.
    p.texto({ x: a.x + gap, y: meio(l.perna0) }, textoCotaMm(l.perna0 * 1000, c.lang));
    arcoDeAngulo(p, { x: x0, y: 0 }, { x: -1, y: 0 }, { x: a.x - x0, y: a.y }, turno);
  }
  if (l.perna1 > 0) {
    const a = pts[pts.length - 1]!;
    const t = textoCotaMm(l.perna1 * 1000, c.lang);
    p.texto({ x: a.x - gap - p.m(larguraTextoMm(t, E.texto.corpoMm)), y: meio(l.perna1) }, t);
    if (l.perna0 <= 0) arcoDeAngulo(p, { x: x1, y: 0 }, { x: 1, y: 0 }, { x: a.x - x1, y: a.y }, turno);
  }
  const cb = p.caixa();
  p.textoSob(xm, cb.minY + p.m(0.5), chamadaDaPosicao(l.posicao, c.lang), { center: true });
  const nome = `N${l.posicao.numero}`;
  const cb2 = p.caixa();
  p.titulo({ x: xm, y: cb2.maxY + p.m(2) + p.m(E.texto.tituloMm + 5) }, nome, textoEscalaImpresso(c.lang, escala), { center: true });
  return { id: `forma-${nome}`, tipo: 'forma', titulo: nome, escala, textoEscala: textoEscalaImpresso(c.lang, escala), lista: p.lista(), caixa: p.caixa() };
}
