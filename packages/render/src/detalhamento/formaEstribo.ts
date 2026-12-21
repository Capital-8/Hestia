import type { Vec2 } from '@hestia/geom';
import { ESTILO_DESENHO_DETALHAMENTO, larguraTextoMm, textoCotaMm, textoTrecho } from './estilo.ts';
import type { CotasEstribo } from './formaTrechos.ts';
import type { Lang } from '../i18n.ts';
import type { Pincel } from './pincel.ts';
import { textoEscalaImpresso } from './textos.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;

/** Fator de ampliação da forma desdobrada (as cotas escritas continuam sendo as reais). */
export const AMPLIACAO_FORMA = 2.5;

export interface DadosEstribo {
  /** Cotas dos trechos (cm) da barra desdobrada, as mesmas do detalhe de dobramento; `null` = sem cotas de trecho. */
  cotas: CotasEstribo | null;
  lang?: Lang;
  /** Ângulo de gancho da ponta inicial (graus), do metadado da barra; 0 = sem gancho. */
  anguloGancho: number;
  /** Ampliação da forma desdobrada em relação à escala do desenho (padrão `AMPLIACAO_FORMA`). */
  ampliacao?: number;
}

function interseccao(p0: Vec2, d0: Vec2, p1: Vec2, d1: Vec2): Vec2 | null {
  const den = d0.x * d1.y - d0.y * d1.x;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((p1.x - p0.x) * d1.y - (p1.y - p0.y) * d1.x) / den;
  return { x: p0.x + d0.x * t, y: p0.y + d0.y * t };
}

/** Marca o ângulo de um gancho: arco entre o prolongamento do trecho principal e a perna, com o valor do ângulo. */
function marcarGancho(p: Pincel, pts: readonly Vec2[], angulo: number, perna: string): void {
  if (pts.length < 4 || angulo <= 0) return;
  const t0 = pts[0]!;
  const t1 = pts[1]!;
  const dl = { x: t1.x - t0.x, y: t1.y - t0.y };
  const ll = Math.hypot(dl.x, dl.y);
  if (ll < 1e-9) return;
  const dleg = { x: dl.x / ll, y: dl.y / ll };
  let k = 1;
  while (k + 1 < pts.length && Math.hypot(pts[k + 1]!.x - pts[k]!.x, pts[k + 1]!.y - pts[k]!.y) < ll * 1.5) k++;
  if (k + 1 >= pts.length) return;
  const m0 = pts[k]!;
  const m1 = pts[k + 1]!;
  const dm = { x: m1.x - m0.x, y: m1.y - m0.y };
  const lm = Math.hypot(dm.x, dm.y) || 1;
  const dmain = { x: dm.x / lm, y: dm.y / lm };
  const v = interseccao(t0, dleg, m0, dmain);
  if (!v) return;
  // Prolongamento da barra além do canto: afasta-se do corpo da barra (do lado oposto ao ponto `m0`).
  const sentido = Math.sign((v.x - m0.x) * dmain.x + (v.y - m0.y) * dmain.y) || 1;
  const ext = { x: dmain.x * sentido, y: dmain.y * sentido };
  const leg = { x: t0.x - v.x, y: t0.y - v.y };
  const ll2 = Math.hypot(leg.x, leg.y) || 1;
  const legU = { x: leg.x / ll2, y: leg.y / ll2 };
  const aExt = (Math.atan2(ext.y, ext.x) * 180) / Math.PI;
  let aLeg = (Math.atan2(legU.y, legU.x) * 180) / Math.PI;
  while (aLeg - aExt > 180) aLeg -= 360;
  while (aLeg - aExt < -180) aLeg += 360;
  const rMm = E.simbolo.setaMm * 1.6;
  const r = p.m(rMm);
  p.seg('cota', v, { x: v.x + ext.x * r * 1.5, y: v.y + ext.y * r * 1.5 });
  p.arcoAngular(v, rMm, aExt, aLeg);
  const am = ((aExt + aLeg) / 2) * (Math.PI / 180);
  const bis = { x: Math.cos(am), y: Math.sin(am) };
  const rt = r + p.m(2.6);
  const tAng = `${angulo}°`;
  const larg = p.m(larguraTextoMm(tAng, E.texto.notaMm));
  p.texto({ x: v.x + bis.x * rt - (bis.x < 0 ? larg : 0), y: v.y + bis.y * rt - p.m(E.texto.notaMm * 0.37) }, tAng, { fontMm: E.texto.notaMm });
  if (perna) {
    // A cota da perna fica logo depois da ponta da perna, no espaço livre de dentro do estribo.
    const fora = { x: t0.x - v.x, y: t0.y - v.y };
    const lf = Math.hypot(fora.x, fora.y) || 1;
    const ponto = { x: t0.x + (fora.x / lf) * p.m(2.8), y: t0.y + (fora.y / lf) * p.m(2.8) - p.m(E.texto.notaMm * 0.37) };
    p.texto(ponto, perna, { fontMm: E.texto.notaMm, center: true });
  }
}

/**
 * Estribo desdobrado desenhado com a geometria real da barra gerada pelo app (caminho, dobras e ganchos), ampliado
 * `AMPLIACAO_FORMA` vezes, com a cota de cada lado igual à do detalhe de dobramento e o ângulo do gancho. Alinha o topo em `yTopo` e centra em `cx`.
 * Devolve a altura ocupada (m) para o chamador empilhar o texto da chamada.
 */
export function desenharEstriboDesdobrado(p: Pincel, caminho: readonly Vec2[], cx: number, yTopo: number, d: DadosEstribo): { yMin: number } {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const q of caminho) {
    minX = Math.min(minX, q.x);
    maxX = Math.max(maxX, q.x);
    minY = Math.min(minY, q.y);
    maxY = Math.max(maxY, q.y);
  }
  // Estribos grandes (blocos) são ampliados menos para a forma não passar de cerca de 70 mm de papel.
  const kMax = Math.max(1, Math.min(d.ampliacao ?? AMPLIACAO_FORMA, p.m(70) / Math.max(maxX - minX, maxY - minY, 1e-6)));
  // A forma ampliada leva a própria escala: só escalas redondas, para o "ESC" escrito ser verdadeiro.
  const escalaForma = [5, 10, 15, 20, 25, 50].find((x) => x >= p.escala / kMax - 1e-9 && x <= p.escala) ?? p.escala;
  const k = p.escala / escalaForma;
  const pts = caminho.map((q) => ({ x: cx + (q.x - (minX + maxX) / 2) * k, y: yTopo - (maxY - q.y) * k }));
  p.linha('estribo-corte', pts);
  const bx0 = cx - ((maxX - minX) / 2) * k;
  const bx1 = cx + ((maxX - minX) / 2) * k;
  const by1 = yTopo - (maxY - minY) * k;
  const c = d.cotas;
  if (c) {
    const ganchoNaDireita = (pts[0]?.x ?? cx) > cx;
    const lado = (v: number, direita: boolean): void => {
      if (direita) p.cotaV(by1, yTopo, bx1 + p.m(4), textoTrecho(v, d.lang));
      else p.cotaV(by1, yTopo, bx0 - p.m(4), textoTrecho(v, d.lang), { lado: 'esq' });
    };
    p.cotaH(bx0, bx1, by1 - p.m(3.2), textoTrecho(c.larguras[0]!, d.lang), { abaixo: true });
    if (c.larguras[1] !== c.larguras[0]) p.cotaH(bx0, bx1, yTopo + p.m(3.2), textoTrecho(c.larguras[1]!, d.lang));
    lado(c.alturas[0]!, !ganchoNaDireita);
    if (c.alturas[1] !== c.alturas[0]) lado(c.alturas[1]!, ganchoNaDireita);
  }
  marcarGancho(p, pts, d.anguloGancho, c ? [...new Set(c.ganchos)].map((v) => textoTrecho(v, d.lang)).join('/') : '');
  let yMin = by1 - p.m(3.2) - p.m(E.texto.corpoMm + 1.5);
  if (escalaForma !== p.escala) {
    p.texto({ x: cx, y: yMin - p.m(E.texto.notaMm) }, textoEscalaImpresso(d.lang ?? 'pt', escalaForma), { fontMm: E.texto.notaMm, center: true });
    yMin -= p.m(E.texto.notaMm + 1.5);
  }
  return { yMin };
}

/** Estribo circular desdobrado: o caminho real (arco e ganchos) ampliado, com a cota do diâmetro e o ângulo do gancho. */
export function desenharEstriboCircular(p: Pincel, caminho: readonly Vec2[], cx: number, yTopo: number, d: { diametroMm: number; anguloGancho: number }, lang: Lang): { yMin: number } {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const q of caminho) {
    minX = Math.min(minX, q.x);
    maxX = Math.max(maxX, q.x);
    minY = Math.min(minY, q.y);
    maxY = Math.max(maxY, q.y);
  }
  const k = 1;
  const pts = caminho.map((q) => ({ x: cx + (q.x - (minX + maxX) / 2) * k, y: yTopo - (maxY - q.y) * k }));
  p.linha('estribo-corte', pts);
  const bx0 = cx - ((maxX - minX) / 2) * k;
  const bx1 = cx + ((maxX - minX) / 2) * k;
  const by1 = yTopo - (maxY - minY) * k;
  p.cotaH(bx0, bx1, by1 - p.m(3.2), `ø${textoCotaMm(d.diametroMm, lang)}`, { abaixo: true });
  marcarGancho(p, pts, d.anguloGancho, '');
  return { yMin: by1 - p.m(3.2) - p.m(E.texto.corpoMm + 1.5) };
}
