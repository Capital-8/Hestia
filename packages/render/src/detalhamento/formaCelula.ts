import type { Vec2 } from '@hestia/geom';
import { arredondar } from './geometriaBarra.ts';
import type { Lang } from '../i18n.ts';
import { larguraTextoMm, textoTrecho, type PapelTraco, simboloDecimal } from './estilo.ts';
import type { FormaTrechos } from './formaTrechos.ts';
import type { Pincel } from './pincel.ts';
import { anelEsquematico, estriboEsquematico, ladosNaFormaEstribo } from './formaEstribo.ts';

/** Caixa de uma célula da grade em mm de papel (x para a direita, y para baixo a partir do topo da tabela). */
export interface CaixaCelula {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const FONTE_MM = 2.1;

/** Altura de linha (mm) que a forma precisa na tabela: barra reta é baixa; com dobra ou desvio, mais alta. */
export function alturaDaForma(f: FormaTrechos | null): number {
  if (f?.anelRaioM) return 11.5;
  if (!f || f.trechos.length <= 1) return 5.2;
  if (f.trechos.length >= 5) return 17;
  // Trecho principal inclinado (barra de lance): a linha precisa de altura para a inclinação aparecer.
  const k = f.trechos.reduce((m, tr, i) => (tr.mm > f.trechos[m]!.mm ? i : m), 0);
  const [a, b] = [f.vertices[k]!, f.vertices[k + 1]!];
  const inclinacao = (Math.atan2(Math.abs(b.y - a.y), Math.abs(b.x - a.x)) * 180) / Math.PI;
  if (inclinacao > 10 && inclinacao < 80) return 17;
  return f.trechos.length > 2 || f.dobras.some((d) => !d.desvio) ? 11.5 : 8;
}

const fmtGraus = (g: number, lang?: Lang): string => `${Math.abs(g - Math.round(g)) < 0.05 ? Math.round(g) : Math.round(g * 10) / 10}°`.replace('.', simboloDecimal(lang));

/** Caixa do texto (mm, y para baixo) a partir do centro horizontal e da linha de base usada no desenho da célula. */
function caixaDoRotulo(cx: number, cyBase: number, texto: string, fontMm: number): { x0: number; y0: number; x1: number; y1: number } {
  const tw = larguraTextoMm(texto, fontMm);
  return { x0: cx - tw / 2, x1: cx + tw / 2, y0: cyBase - fontMm * 0.45, y1: cyBase + fontMm * 0.35 };
}

const cruzaCaixas = (a: { x0: number; y0: number; x1: number; y1: number }, b: { x0: number; y0: number; x1: number; y1: number }, folga = 0): boolean =>
  a.x0 - folga < b.x1 && b.x0 - folga < a.x1 && a.y0 - folga < b.y1 && b.y0 - folga < a.y1;

/** O segmento a–b toca a caixa (com folga)? */
function segmentoTocaCaixa(a: Vec2, b: Vec2, c: { x0: number; y0: number; x1: number; y1: number }, folga = 0): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const p = [-dx, dx, -dy, dy];
  const q = [a.x - (c.x0 - folga), c.x1 + folga - a.x, a.y - (c.y0 - folga), c.y1 + folga - a.y];
  for (let i = 0; i < 4; i++) {
    const pi = p[i]!;
    const qi = q[i]!;
    if (Math.abs(pi) < 1e-12) {
      if (qi < 0) return false;
      continue;
    }
    const t = qi / pi;
    if (pi < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return false;
  }
  return true;
}

const segmentosDe = (pts: readonly Vec2[]): [Vec2, Vec2][] => {
  const out: [Vec2, Vec2][] = [];
  for (let i = 0; i + 1 < pts.length; i++) out.push([pts[i]!, pts[i + 1]!]);
  return out;
};

/** Mantém o rótulo dentro da célula (sem encostar na linha da tabela). */
function prenderNaCelula(cx: number, cyBase: number, texto: string, fontMm: number, box: CaixaCelula, margem = 0.35): { cx: number; cy: number } {
  const tw = larguraTextoMm(texto, fontMm);
  const meia = tw / 2;
  let x = cx;
  if (box.x1 - box.x0 > tw + 2 * margem) x = Math.min(Math.max(cx, box.x0 + margem + meia), box.x1 - margem - meia);
  else x = (box.x0 + box.x1) / 2;
  let y = cyBase;
  const base = y + fontMm * 0.35;
  if (base > box.y1 - margem) y -= base - (box.y1 - margem);
  if (y - fontMm * 0.45 < box.y0 + margem) y += box.y0 + margem - (y - fontMm * 0.45);
  return { cx: x, cy: y };
}

/**
 * Forma esquemática da barra dentro da célula da tabela, em VERDADEIRA GRANDEZA angular: a barra desenvolvida no plano
 * da dobra, a cota real de cada trecho (cm inteiro; a soma fecha com o comprimento da posição) e o ângulo de cada dobra.
 * Os comprimentos são comprimidos (raiz) só para caber e os trechos curtos não sumirem; nunca é a projeção de uma vista.
 */
export function desenharFormaNaCelula(p: Pincel, f: FormaTrechos | null, box: CaixaCelula, papel: PapelTraco = 'forma', lang?: Lang): void {
  const X = (mm: number): number => p.m(mm);
  const Y = (mm: number): number => -p.m(mm);
  const w = box.x1 - box.x0;
  const h = box.y1 - box.y0;
  if (!f || f.trechos.length === 0) return;
  if (f.anelRaioM) {
    // Estribo circular: o caminho real (anel e ganchos) reduzido à célula, com o diâmetro.
    const r = Math.min(h / 2 - 1.2, 4.6);
    const c = { x: box.x0 + w * 0.32, y: box.y0 + h / 2 };
    const e = anelEsquematico(r, 0, 0, 1.1, 2.6, f.anelGanchoGraus ?? 0);
    p.linha(papel, e.pts.map((q) => ({ x: X(c.x + q.x), y: Y(c.y - q.y) })));
    const diametroMm = (f.anelDiametroExternoM ?? f.anelRaioM * 2) * 1000;
    p.texto({ x: X(c.x + r + 2), y: Y(c.y + FONTE_MM * 0.37) }, `ø${Math.round(diametroMm) / 10}`.replace('.', simboloDecimal(lang)), { fontMm: FONTE_MM });
    return;
  }
  const n = f.trechos.length;
  if (ehEstribo(f)) {
    desenharEstriboNaCelula(p, f, box, papel, lang);
    return;
  }
  const angs = f.trechos.map((_, k) => Math.atan2(f.vertices[k + 1]!.y - f.vertices[k]!.y, f.vertices[k + 1]!.x - f.vertices[k]!.x));
  const maxMm = Math.max(...f.trechos.map((t) => t.mm));
  const larguraAlvo = Math.max(14, w - 8);
  const disp = f.trechos.map((t) => (n === 1 ? larguraAlvo : 3.5 + larguraAlvo * 0.62 * Math.sqrt(t.mm / maxMm)));
  let pts: Vec2[] = [{ x: 0, y: 0 }];
  for (let k = 0; k < n; k++) {
    const q = pts[pts.length - 1]!;
    pts.push({ x: q.x + Math.cos(angs[k]!) * disp[k]!, y: q.y + Math.sin(angs[k]!) * disp[k]! });
  }
  const minX = Math.min(...pts.map((q) => q.x));
  const maxX = Math.max(...pts.map((q) => q.x));
  const minY = Math.min(...pts.map((q) => q.y));
  const maxY = Math.max(...pts.map((q) => q.y));
  const margemTxt = n === 1 ? 2.4 : 3.2;
  const esc = Math.min(1, (w - 4) / Math.max(1e-6, maxX - minX), (h - 2 * margemTxt) / Math.max(1e-6, maxY - minY || 1));
  const cx = box.x0 + w / 2 - ((minX + maxX) / 2) * esc;
  const cy = box.y0 + h / 2 + ((minY + maxY) / 2) * esc;
  // Esquema com y para cima; a caixa da tabela tem y para baixo.
  pts = pts.map((q) => ({ x: cx + q.x * esc, y: cy - q.y * esc }));
  p.linha(papel, arredondar(pts.map((q) => ({ x: X(q.x), y: Y(q.y) })), p.m(0.8)));
  const centro = { x: (Math.min(...pts.map((q) => q.x)) + Math.max(...pts.map((q) => q.x))) / 2, y: (Math.min(...pts.map((q) => q.y)) + Math.max(...pts.map((q) => q.y))) / 2 };
  const fonte = FONTE_MM;
  const feitos: { x: number; y: number; t: string }[] = [];
  const ocupados: { x0: number; y0: number; x1: number; y1: number }[] = [];
  const segmentos = segmentosDe(pts);
  for (let k = 0; k < n; k++) {
    const a = pts[k]!;
    const b = pts[k + 1]!;
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const L = Math.hypot(dx, dy) || 1;
    let nx = -dy / L;
    let ny = dx / L;
    if (n === 1) {
      nx = 0;
      ny = 1;
    } else if ((mx - centro.x) * nx + (my - centro.y) * ny < 0) {
      nx = -nx;
      ny = -ny;
    }
    const txt = f.trechos[k]!.texto ?? textoTrecho(f.trechos[k]!.cm, lang);
    const tw = larguraTextoMm(txt, fonte);
    // Texto fora do trecho: acima (y da caixa menor) quando a normal aponta para cima do papel; abaixo, senão.
    // Barra reta: o comprimento fica acima da linha, dentro da célula e com 0,5 mm de folga em relação à barra.
    const off = n === 1 ? 0.5 + fonte * 0.35 : 1 + (Math.abs(nx) > 0.5 ? tw / 2 : fonte * 0.45);
    let cxT = mx + nx * off;
    let cyT = n === 1 ? my - 0.5 - fonte * 0.35 : my + ny * off;
    ({ cx: cxT, cy: cyT } = prenderNaCelula(cxT, cyT, txt, fonte, box, 0.35));
    // Ganchos iguais sobrepostos: a cota sai uma vez só.
    if (feitos.some((q) => q.t === txt && Math.hypot(q.x - cxT, q.y - cyT) < 4)) continue;
    const caixa = caixaDoRotulo(cxT, cyT, txt, fonte);
    if (caixa.x0 < box.x0 + 0.2 || caixa.x1 > box.x1 - 0.2 || caixa.y0 < box.y0 + 0.2 || caixa.y1 > box.y1 - 0.2) continue;
    feitos.push({ x: cxT, y: cyT, t: txt });
    ocupados.push(caixa);
    p.texto({ x: X(cxT - tw / 2), y: Y(cyT + fonte * 0.35) }, txt, { fontMm: fonte });
  }
  // Barra com muitas dobras (estribo): na célula só as cotas dos trechos; os ângulos de cada dobra ficam no detalhe de dobramento da posição.
  if (n >= 5) return;
  f.dobras.forEach((d, k) => {
    const v = pts[k + 1]!;
    const a = pts[k]!;
    const b = pts[k + 2]!;
    const la = Math.hypot(a.x - v.x, a.y - v.y) || 1;
    const lb = Math.hypot(b.x - v.x, b.y - v.y) || 1;
    const ux = (a.x - v.x) / la + (b.x - v.x) / lb;
    const uy = (a.y - v.y) / la + (b.y - v.y) / lb;
    const ul = Math.hypot(ux, uy);
    const txt = fmtGraus(d.anguloGraus, lang);
    const f2 = fonte * 0.85;
    const tw = larguraTextoMm(txt, f2);
    let bx: number;
    let by: number;
    if (d.desvio || ul <= 0.3) {
      // Quase reta: o ângulo vai para o lado oposto ao do esquema.
      const L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      bx = (b.y - a.y) / L;
      by = -(b.x - a.x) / L;
      if ((v.x - centro.x) * bx + (v.y - centro.y) * by < 0) {
        bx = -bx;
        by = -by;
      }
    } else {
      bx = ux / ul;
      by = uy / ul;
    }
    const dist = d.desvio ? 2.4 : 2.7;
    // O ângulo fica junto do vértice, dentro da célula, sem cruzar a barra nem as outras cotas: procura o lugar livre
    // mais próximo girando em torno do vértice (tangente/afastamento) antes de aceitar um ponto mais longe.
    const tx = -by;
    const ty = bx;
    const tenta = (cx0: number, cy0: number): boolean => {
      const c = caixaDoRotulo(cx0, cy0, txt, f2);
      if (c.x0 < box.x0 + 0.35 || c.x1 > box.x1 - 0.35 || c.y0 < box.y0 + 0.35 || c.y1 > box.y1 - 0.35) return false;
      if (ocupados.some((o) => cruzaCaixas(c, o, 0.18))) return false;
      if (segmentos.some(([s0, s1]) => segmentoTocaCaixa(s0, s1, c, 0.12))) return false;
      return true;
    };
    let achado: { x: number; y: number } | null = null;
    const afastamentos = [dist, dist + 0.9, dist + 1.8, -dist, -dist - 0.9, dist + 2.7, -dist - 1.8];
    const tangentes = [0, 0.55, -0.55, 1.1, -1.1, 1.65, -1.65];
    for (const s of afastamentos) {
      for (const t of tangentes) {
        const cx0 = v.x + bx * s + tx * t;
        const cy0 = v.y + by * s + ty * t;
        if (tenta(cx0, cy0)) {
          achado = { x: cx0, y: cy0 };
          break;
        }
      }
      if (achado) break;
    }
    let cxA = achado?.x ?? v.x + bx * dist;
    let cyA = achado?.y ?? v.y + by * dist;
    if (!achado) ({ cx: cxA, cy: cyA } = prenderNaCelula(cxA, cyA, txt, f2, box, 0.35));
    feitos.push({ x: cxA, y: cyA, t: txt });
    ocupados.push(caixaDoRotulo(cxA, cyA, txt, f2));
    p.texto({ x: X(cxA - tw / 2), y: Y(cyA + f2 * 0.35) }, txt, { fontMm: f2 });
  });
}

/** Ponta, quatro lados e ponta, com ganchos de 135° ou mais. */
const ehEstribo = (f: FormaTrechos): boolean => f.trechos.length === 6 && f.dobras.length === 5 && f.dobras[0]!.anguloGraus > 0 && f.dobras[4]!.anguloGraus > 0 && f.dobras.slice(1, 4).every((d) => Math.abs(d.anguloGraus - 90) < 3);

/** Estribo na célula: o retângulo (proporção comprimida) com os dois ganchos em U no mesmo canto e as cotas dos lados. */
function desenharEstriboNaCelula(p: Pincel, f: FormaTrechos, box: CaixaCelula, papel: PapelTraco, lang?: Lang): void {
  const lados = ladosNaFormaEstribo(f);
  const h = box.y1 - box.y0;
  const w = box.x1 - box.x0;
  const c = { x: box.x0 + w / 2, y: box.y0 + h / 2 };
  const razao = lados ? Math.sqrt(lados.larguraM / lados.alturaM) : 1;
  const Hmax = Math.max(2, h / 2 - 3.2);
  const Wmax = Math.max(4, w / 2 - 9);
  let H = Hmax;
  let W = H * Math.max(1e-9, razao);
  if (W > Wmax) {
    W = Wmax;
    H = Math.min(Hmax, W / Math.max(1e-9, razao));
  }
  const canto = lados?.canto ?? 3;
  const angulo = f.dobras[0]?.anguloGraus ?? 135;
  const e = estriboEsquematico(W, H, 0, 0, 1.1, 2.6, canto, angulo);
  const caminho = e.pts.map((q) => ({ x: c.x + q.x, y: c.y - q.y }));
  p.linha(papel, caminho.map((q) => ({ x: p.m(q.x), y: -p.m(q.y) })));
  const cota = (cm: number): string => textoTrecho(cm, lang);
  const ocupados: { x0: number; y0: number; x1: number; y1: number }[] = [];
  const texto = (x: number, y: number, t: string): void => {
    ocupados.push(caixaDoRotulo(x, y, t, FONTE_MM));
    p.texto({ x: p.m(x - larguraTextoMm(t, FONTE_MM) / 2), y: -p.m(y + FONTE_MM * 0.35) }, t, { fontMm: FONTE_MM });
  };
  const topo = lados?.topo ?? f.trechos[1]!.cm;
  const base = lados?.base ?? f.trechos[3]!.cm;
  const esquerdo = lados?.esquerdo ?? f.trechos[2]!.cm;
  const direito = lados?.direito ?? f.trechos[4]!.cm;
  texto(c.x, c.y - H - 1.3, cota(topo));
  texto(c.x, c.y + H + 1.3, cota(base));
  texto(c.x + W + 1 + larguraTextoMm(cota(direito), FONTE_MM) / 2, c.y, cota(direito));
  texto(c.x - W - 1 - larguraTextoMm(cota(esquerdo), FONTE_MM) / 2, c.y, cota(esquerdo));
  // A ponta do gancho (uma cota só, igual nas duas pontas) fica dentro do estribo, ao lado do gancho, sem encostar na linha.
  const tPonta = cota(f.trechos[0]!.cm);
  const twPonta = larguraTextoMm(tPonta, FONTE_MM);
  const sx = canto === 0 || canto === 1 ? 1 : -1;
  const sy = canto === 0 || canto === 3 ? 1 : -1;
  const alvo = {
    x: c.x + sx * Math.max(0, W - twPonta / 2 - 1.1),
    y: c.y - sy * Math.max(0, H - 3.2),
  };
  const segmentos = segmentosDe(caminho);
  const aceita = (cx0: number, cy0: number): boolean => {
    const caixa = caixaDoRotulo(cx0, cy0, tPonta, FONTE_MM);
    if (caixa.x0 < c.x - W + 0.35 || caixa.x1 > c.x + W - 0.35 || caixa.y0 < c.y - H + 0.35 || caixa.y1 > c.y + H - 0.35) return false;
    if (ocupados.some((o) => cruzaCaixas(caixa, o, 0.2))) return false;
    if (segmentos.some(([a, b]) => segmentoTocaCaixa(a, b, caixa, 0.15))) return false;
    return true;
  };
  let posPonta: { x: number; y: number } | null = aceita(alvo.x, alvo.y) ? alvo : null;
  // Do canto do gancho para dentro do estribo, no sentido do centro, procurando o primeiro lugar livre.
  for (let k = 1; !posPonta && k <= 24; k++) {
    const t = k / 24;
    const cx0 = alvo.x + (c.x - alvo.x) * t;
    const cy0 = alvo.y + (c.y - alvo.y) * t;
    if (aceita(cx0, cy0)) posPonta = { x: cx0, y: cy0 };
  }
  if (!posPonta) {
    const xmin = c.x - W + twPonta / 2 + 0.35;
    const xmax = c.x + W - twPonta / 2 - 0.35;
    const ymin = c.y - H + FONTE_MM * 0.45 + 0.35;
    const ymax = c.y + H - FONTE_MM * 0.35 - 0.35;
    const cands: { x: number; y: number; d: number }[] = [];
    for (let x = xmin; x <= xmax + 1e-9; x += 0.4) {
      for (let y = ymin; y <= ymax + 1e-9; y += 0.4) cands.push({ x, y, d: Math.hypot(x - alvo.x, y - alvo.y) });
    }
    cands.sort((a, b) => a.d - b.d);
    const livre = cands.find((p) => aceita(p.x, p.y));
    posPonta = livre ? { x: livre.x, y: livre.y } : c;
  }
  texto(posPonta.x, posPonta.y, tPonta);
}