import type { Vec2 } from '@hestia/geom';
import { estriboCircular2D, estriboRetangular2D, FASE_GAIOLA_CIRCULAR } from '@hestia/model';
import { ESTILO_DESENHO_DETALHAMENTO, larguraTextoMm, textoCotaMm, textoTrecho } from './estilo.ts';
import type { CotasEstribo, FormaTrechos } from './formaTrechos.ts';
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
  /** Raio de dobra e ponta reta reais do gancho (m); com eles a forma sai com o U legível. */
  raioM?: number;
  retoM?: number;
}

/** Cotas dos quatro lados do estribo retangular na posição em que a forma desdobrada os mostra. */
export interface LadosNaFormaEstribo {
  topo: number;
  base: number;
  esquerdo: number;
  direito: number;
  /** Canto do gancho na forma: 0 = superior direito, 1 = inferior direito, 2 = inferior esquerdo, 3 = superior esquerdo. */
  canto: 0 | 1 | 2 | 3;
  larguraM: number;
  alturaM: number;
}

/**
 * Lê a orientação já calculada nos vértices da forma (mesma da célula, do desenho grande e da elevação/sseção):
 * associa cada cota ao lado em que ela aparece e descobre o canto do gancho, sem escolher lado por tipo de peça.
 */
export function ladosNaFormaEstribo(f: FormaTrechos): LadosNaFormaEstribo | null {
  if (f.trechos.length !== 6 || f.dobras.length !== 5 || f.vertices.length < 7) return null;
  const v = f.vertices;
  const corners = [v[1]!, v[2]!, v[3]!, v[4]!];
  const xs = corners.map((q) => q.x);
  const ys = corners.map((q) => q.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  let topo: number | null = null;
  let base: number | null = null;
  let esquerdo: number | null = null;
  let direito: number | null = null;
  for (let k = 1; k <= 4; k++) {
    const a = v[k]!;
    const b = v[k + 1]!;
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const cm = f.trechos[k]!.cm;
    if (Math.abs(b.x - a.x) >= Math.abs(b.y - a.y)) {
      if (my >= cy) topo = cm;
      else base = cm;
    } else if (mx >= cx) direito = cm;
    else esquerdo = cm;
  }
  if (topo === null || base === null || esquerdo === null || direito === null) return null;
  // No fecho retangular as pontas dos ganchos chegam ao mesmo canto (v1 e v5); o canto do gancho é esse canto.
  const hx = (v[1]!.x + v[5]!.x) / 2;
  const hy = (v[1]!.y + v[5]!.y) / 2;
  const direita = hx >= cx;
  const cima = hy >= cy;
  const canto: 0 | 1 | 2 | 3 = direita ? (cima ? 0 : 1) : cima ? 3 : 2;
  return { topo, base, esquerdo, direito, canto, larguraM: Math.max(maxX - minX, 1e-6), alturaM: Math.max(maxY - minY, 1e-6) };
}

/** Tamanhos mínimos no papel (mm) do raio e da ponta do gancho: abaixo disso o U vira dois tracinhos que se tocam. */
export const GANCHO_MIN_MM = { raio: 2.2, ponta: 5 };

/**
 * Canto do gancho de um estribo retangular pelo próprio caminho: no canto do gancho o caminho passa duas vezes
 * (os dois arcos do gancho), enquanto nos demais cantos passa uma só vez. Conta os pontos perto de cada canto da
 * caixa envolvente e desempata pela proximidade; independe de as pontas livres cruzarem o meio da forma.
 */
export function cantoDoCaminhoEstribo(pts: readonly Vec2[]): 0 | 1 | 2 | 3 | null {
  if (pts.length < 2) return null;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const q of pts) {
    minX = Math.min(minX, q.x);
    maxX = Math.max(maxX, q.x);
    minY = Math.min(minY, q.y);
    maxY = Math.max(maxY, q.y);
  }
  const w = maxX - minX;
  const h = maxY - minY;
  if (!(w > 1e-9 && h > 1e-9)) return null;
  const cantos: Vec2[] = [{ x: maxX, y: maxY }, { x: maxX, y: minY }, { x: minX, y: minY }, { x: minX, y: maxY }];
  const raio = 0.7 * Math.min(w, h);
  let melhor = 0;
  let melhorContagem = -1;
  let melhorProximidade = -Infinity;
  cantos.forEach((c, i) => {
    let contagem = 0;
    let proximidade = 0;
    for (const q of pts) {
      const d = Math.hypot(q.x - c.x, q.y - c.y);
      if (d <= raio) contagem += 1;
      proximidade += 1 / (d + 1e-6);
    }
    if (contagem > melhorContagem || (contagem === melhorContagem && proximidade > melhorProximidade)) {
      melhorContagem = contagem;
      melhorProximidade = proximidade;
      melhor = i;
    }
  });
  return melhor as 0 | 1 | 2 | 3;
}

export interface FormaEsquematica {
  /** Caminho do eixo da barra, centrado em (0, 0). */
  pts: Vec2[];
  /** Barra de canto (ou longitudinal) que o gancho envolve: centro e raio. */
  canto: { c: Vec2; r: number };
  raio: number;
}

/**
 * Estribo retangular esquemático de meias dimensões `W`×`H`, com o raio de dobra e a ponta nunca menores que os mínimos
 * pedidos (`raioMin`, `pontaMin`, na unidade do desenho). Os dois ganchos dobram em volta do MESMO canto, com o mesmo
 * raio: ficam duas pernas retas paralelas, a `2·R` uma da outra, abraçando a barra do canto. A geometria é a mesma do
 * modelo 3D (`estriboRetangular2D`), só com o gancho legível. `canto`: 0 = superior direito, 1 = inferior direito,
 * 2 = inferior esquerdo, 3 = superior esquerdo.
 */
export function estriboEsquematico(W: number, H: number, raio: number, ponta: number, raioMin: number, pontaMin: number, canto = 3, angulo = 135): FormaEsquematica {
  const lim = Math.min(W, H);
  const R = Math.min(Math.max(raio, raioMin), lim * 0.45);
  const reto = Math.min(Math.max(ponta, pontaMin), lim * 0.9);
  const g = estriboRetangular2D(W, H, R, canto, angulo, reto, R);
  const sx = canto < 2 ? 1 : -1;
  const sy = canto === 0 || canto === 3 ? 1 : -1;
  return { pts: g.pontos, canto: { c: { x: sx * (W - R), y: sy * (H - R) }, r: R * 0.55 }, raio: R };
}

/** Estribo circular esquemático de raio de eixo `Rc`: o anel com o gancho em U legível (mesma regra do retangular). */
export function anelEsquematico(Rc: number, raio: number, ponta: number, raioMin: number, pontaMin: number, angulo = 135): FormaEsquematica {
  const R = Math.min(Math.max(raio, raioMin), Rc * 0.3);
  const reto = Math.min(Math.max(ponta, pontaMin), Rc * 0.8);
  const g = estriboCircular2D(Rc, R, angulo, reto, R, FASE_GAIOLA_CIRCULAR);
  // a barra abraçada encosta por dentro do anel, na posição do fecho (a mesma do 3D)
  const rb = R * 0.55;
  const d = Rc - rb;
  return { pts: g.pontos, canto: { c: { x: d * Math.cos(FASE_GAIOLA_CIRCULAR), y: d * Math.sin(FASE_GAIOLA_CIRCULAR) }, r: rb }, raio: R };
}

/** Desenha a barra envolvida pelo gancho (ponto cheio dentro do U). */
export function desenharBarraDoCanto(p: Pincel, c: Vec2, r: number): void {
  const pts = p.pontosArco(c, r, 0, 360, 20).slice(0, 20);
  p.preencher(pts, p.paleta.barra);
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
  let pts = caminho.map((q) => ({ x: cx + (q.x - (minX + maxX) / 2) * k, y: yTopo - (maxY - q.y) * k }));
  const canto = d.anguloGancho > 0 && d.raioM !== undefined && d.retoM !== undefined && pts.length > 2
    ? cantoDoCaminhoEstribo(pts)
    : null;
  if (canto !== null) {
    const meio = { x: cx, y: yTopo - ((maxY - minY) / 2) * k };
    const f = estriboEsquematico(((maxX - minX) / 2) * k, ((maxY - minY) / 2) * k, d.raioM! * k, d.retoM! * k, p.m(GANCHO_MIN_MM.raio), p.m(GANCHO_MIN_MM.ponta), canto, d.anguloGancho);
    pts = f.pts.map((q) => ({ x: meio.x + q.x, y: meio.y + q.y }));
    desenharBarraDoCanto(p, { x: meio.x + f.canto.c.x, y: meio.y + f.canto.c.y }, f.canto.r);
  }
  p.linha('estribo-corte', pts);
  const bx0 = cx - ((maxX - minX) / 2) * k;
  const bx1 = cx + ((maxX - minX) / 2) * k;
  const by1 = yTopo - (maxY - minY) * k;
  const c = d.cotas;
  if (c) {
    const ganchoNaDireita = canto !== null ? canto === 0 || canto === 1 : (pts[0]?.x ?? cx) > cx;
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

/** Estribo circular desdobrado: o anel ampliado, com o gancho em U legível, a cota do diâmetro e o ângulo do gancho. */
export function desenharEstriboCircular(p: Pincel, caminho: readonly Vec2[], cx: number, yTopo: number, d: { diametroMm: number; anguloGancho: number; raioM?: number; retoM?: number; raioAnelM?: number }, lang: Lang): { yMin: number } {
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
  let pts = caminho.map((q) => ({ x: cx + (q.x - (minX + maxX) / 2), y: yTopo - (maxY - q.y) }));
  const Rc = d.raioAnelM ?? d.diametroMm / 2000;
  if (d.anguloGancho > 0 && d.raioM !== undefined && d.retoM !== undefined && Rc > 0) {
    const f = anelEsquematico(Rc, d.raioM, d.retoM, p.m(GANCHO_MIN_MM.raio), p.m(GANCHO_MIN_MM.ponta), d.anguloGancho);
    const meio = { x: cx, y: yTopo - Rc };
    pts = f.pts.map((q) => ({ x: meio.x + q.x, y: meio.y + q.y }));
    minX = -Rc; maxX = Rc; minY = 0; maxY = 2 * Rc;
    desenharBarraDoCanto(p, { x: meio.x + f.canto.c.x, y: meio.y + f.canto.c.y }, f.canto.r);
  }
  p.linha('estribo-corte', pts);
  const bx0 = cx - (maxX - minX) / 2;
  const bx1 = cx + (maxX - minX) / 2;
  const by1 = yTopo - (maxY - minY);
  p.cotaH(bx0, bx1, by1 - p.m(3.2), `ø${textoCotaMm(d.diametroMm, lang)}`, { abaixo: true });
  // No anel não há canto para o arco do ângulo: o valor vai logo adiante das duas pontas, no núcleo.
  if (d.anguloGancho > 0 && pts.length > 3) {
    const a = pts[0]!;
    const b = pts[pts.length - 1]!;
    const perna = { x: a.x - pts[1]!.x, y: a.y - pts[1]!.y };
    const l = Math.hypot(perna.x, perna.y) || 1;
    const q = { x: (a.x + b.x) / 2 + (perna.x / l) * p.m(3), y: (a.y + b.y) / 2 + (perna.y / l) * p.m(3) };
    p.texto({ x: q.x, y: q.y - p.m(E.texto.notaMm * 0.37) }, `${d.anguloGancho}°`, { fontMm: E.texto.notaMm, center: true });
  }
  return { yMin: by1 - p.m(3.2) - p.m(E.texto.corpoMm + 1.5) };
}
