import type { Vec2 } from '@hestia/geom';
import { arredondar } from './geometriaBarra.ts';
import type { Lang } from '../i18n.ts';
import { larguraTextoMm, textoTrecho, type PapelTraco } from './estilo.ts';
import type { FormaTrechos } from './formaTrechos.ts';
import type { Pincel } from './pincel.ts';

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
  return f.trechos.length > 2 || f.dobras.some((d) => !d.desvio) ? 11.5 : 8;
}

const fmtGraus = (g: number): string => `${Math.abs(g - Math.round(g)) < 0.05 ? Math.round(g) : Math.round(g * 10) / 10}°`.replace('.', ',');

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
    const k = r / f.anelRaioM;
    const caminho = f.anelPontos ? f.anelPontos.map((q) => ({ x: X(c.x + q.x * k), y: Y(c.y - q.y * k) })) : p.pontosArco({ x: X(c.x), y: Y(c.y) }, p.m(r), 0, 360, 36);
    p.linha(papel, caminho);
    p.texto({ x: X(c.x + r + 2), y: Y(c.y + FONTE_MM * 0.37) }, `ø${Math.round(f.anelRaioM * 2000) / 10}`.replace('.', ','), { fontMm: FONTE_MM });
    return;
  }
  const n = f.trechos.length;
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
    const txt = textoTrecho(f.trechos[k]!.cm, lang);
    const tw = larguraTextoMm(txt, fonte);
    // Texto fora do trecho: acima (y da caixa menor) quando a normal aponta para cima do papel; abaixo, senão.
    const off = 1 + (Math.abs(nx) > 0.5 ? tw / 2 : fonte * 0.45);
    const cxT = mx + nx * off;
    const cyT = my + ny * off;
    // Ganchos iguais sobrepostos: a cota sai uma vez só.
    if (feitos.some((q) => q.t === txt && Math.hypot(q.x - cxT, q.y - cyT) < 4)) continue;
    feitos.push({ x: cxT, y: cyT, t: txt });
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
    const txt = fmtGraus(d.anguloGraus);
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
    p.texto({ x: X(v.x + bx * dist - tw / 2), y: Y(v.y + by * dist + f2 * 0.3) }, txt, { fontMm: f2 });
  });
}
