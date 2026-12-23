import { boxOf, convexHull, minAreaRect, pointInPolygon, polygonArea, type Polygon, type Ring, type Vec2 } from '@hestia/geom';

export const distancia = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);

export function perimetroDoAnel(r: Ring): number {
  let s = 0;
  for (let i = 0; i < r.length; i++) s += distancia(r[i]!, r[(i + 1) % r.length]!);
  return s;
}

/** Centroide do anel externo (fórmula do polígono); cai no centro da caixa se a área é nula. */
export function centroideDoAnel(r: Ring): Vec2 {
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < r.length; i++) {
    const p = r[i]!;
    const q = r[(i + 1) % r.length]!;
    const k = p.x * q.y - q.x * p.y;
    a += k;
    cx += (p.x + q.x) * k;
    cy += (p.y + q.y) * k;
  }
  if (Math.abs(a) < 1e-9) {
    const b = boxOf(r);
    return { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
  }
  return { x: cx / (3 * a), y: cy / (3 * a) };
}

/** Ponto garantidamente dentro do polígono (o centroide, ou o ponto médio de uma varredura horizontal quando ele cai fora). */
export function pontoInterno(poly: Polygon): Vec2 {
  const c = centroideDoAnel(poly[0]!);
  if (pointInPolygon(c, poly)) return c;
  const b = boxOf(poly[0]!);
  for (let k = 1; k < 20; k++) {
    const y = b.minY + ((b.maxY - b.minY) * k) / 20;
    const xs: number[] = [];
    const r = poly[0]!;
    for (let i = 0; i < r.length; i++) {
      const p = r[i]!;
      const q = r[(i + 1) % r.length]!;
      if ((p.y <= y && q.y > y) || (q.y <= y && p.y > y)) xs.push(p.x + ((y - p.y) / (q.y - p.y)) * (q.x - p.x));
    }
    xs.sort((m, n) => m - n);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const pt = { x: (xs[i]! + xs[i + 1]!) / 2, y };
      if (pointInPolygon(pt, poly)) return pt;
    }
  }
  return c;
}

export interface MedidasPoligono {
  area: number;
  perimetro: number;
  comprimento: number;
  largura: number;
  larguraUtil: number;
  proporcao: number;
  comprimentoCaixa: number;
  larguraCaixa: number;
}

/** Anéis cujas arestas definem as orientações candidatas do retângulo dominante: as duas direções de aresta mais longas. */
function orientacoes(outer: Ring): number[] {
  const pesos = new Map<number, number>();
  for (let i = 0; i < outer.length; i++) {
    const p = outer[i]!;
    const q = outer[(i + 1) % outer.length]!;
    const L = distancia(p, q);
    if (L < 0.05) continue;
    let a = Math.atan2(q.y - p.y, q.x - p.x) % (Math.PI / 2);
    if (a < 0) a += Math.PI / 2;
    const k = Math.round(a * 1000) / 1000;
    pesos.set(k, (pesos.get(k) ?? 0) + L);
  }
  return [...pesos.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map((e) => e[0]);
}

/**
 * Maior retângulo inscrito no anel externo (orientação das arestas dominantes), por grade de varredura. É o "retângulo
 * dominante" do ambiente: em L ou T acompanha o braço principal, em vez de a caixa envolvente ou uma média.
 */
export function retanguloDominante(outer: Ring): { comprimento: number; largura: number } {
  let melhor = { area: 0, comprimento: 0, largura: 0 };
  const boxAll = boxOf(outer);
  const passo = Math.max(0.04, Math.sqrt(((boxAll.maxX - boxAll.minX) * (boxAll.maxY - boxAll.minY)) / 250000));
  for (const ang of orientacoes(outer)) {
    const c = Math.cos(-ang);
    const s = Math.sin(-ang);
    const rot = outer.map((p) => ({ x: p.x * c - p.y * s, y: p.x * s + p.y * c }));
    const b = boxOf(rot);
    const nx = Math.max(1, Math.floor((b.maxX - b.minX) / passo));
    const ny = Math.max(1, Math.floor((b.maxY - b.minY) / passo));
    const alt = new Array<number>(nx).fill(0);
    for (let j = 0; j < ny; j++) {
      const y = b.minY + (j + 0.5) * passo;
      const xs: number[] = [];
      for (let k = 0; k < rot.length; k++) {
        const p = rot[k]!;
        const q = rot[(k + 1) % rot.length]!;
        if ((p.y <= y && q.y > y) || (q.y <= y && p.y > y)) xs.push(p.x + ((y - p.y) / (q.y - p.y)) * (q.x - p.x));
      }
      xs.sort((m, n) => m - n);
      const dentro = new Array<boolean>(nx).fill(false);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        for (let i = 0; i < nx; i++) {
          const x = b.minX + (i + 0.5) * passo;
          if (x >= xs[k]! && x <= xs[k + 1]!) dentro[i] = true;
        }
      }
      for (let i = 0; i < nx; i++) alt[i] = dentro[i] ? alt[i]! + 1 : 0;
      // maior retângulo no histograma desta linha
      const pilha: number[] = [];
      for (let i = 0; i <= nx; i++) {
        const h = i === nx ? 0 : alt[i]!;
        while (pilha.length && alt[pilha[pilha.length - 1]!]! >= h) {
          const hh = alt[pilha.pop()!]!;
          const w = pilha.length ? i - pilha[pilha.length - 1]! - 1 : i;
          const area = hh * w;
          if (area > melhor.area) {
            const lado1 = hh * passo;
            const lado2 = w * passo;
            melhor = { area, comprimento: Math.max(lado1, lado2), largura: Math.min(lado1, lado2) };
          }
        }
        pilha.push(i);
      }
    }
  }
  return { comprimento: melhor.comprimento, largura: melhor.largura };
}

/**
 * Medidas do ambiente. Área líquida (com furos). `comprimento` e `largura` são os lados do retângulo dominante (maior
 * retângulo inscrito); `larguraUtil` é a largura dele, que em ambiente em L ou T é a do braço principal. A caixa mínima
 * orientada fica em `comprimentoCaixa` e `larguraCaixa`.
 */
export function medirPoligono(poly: Polygon): MedidasPoligono {
  const outer = poly[0]!;
  const area = polygonArea(poly);
  const perimetro = perimetroDoAnel(outer);
  const rect = minAreaRect(outer);
  const l1 = distancia(rect[0]!, rect[1]!);
  const l2 = distancia(rect[1]!, rect[2]!);
  const comprimentoCaixa = Math.max(l1, l2);
  const larguraCaixa = Math.min(l1, l2);
  const dom = retanguloDominante(outer);
  // Retângulo (ou quase): a grade subestima até um passo; usa a caixa, que é exata.
  const retangular = Math.abs(polygonArea([outer])) >= 0.98 * l1 * l2;
  const comprimento = retangular || dom.largura <= 0 ? comprimentoCaixa : dom.comprimento;
  const largura = retangular || dom.largura <= 0 ? larguraCaixa : dom.largura;
  return { area, perimetro, comprimento, largura, larguraUtil: largura, proporcao: largura > 1e-6 ? comprimento / largura : Infinity, comprimentoCaixa, larguraCaixa };
}

/** Extensão e separação das divisas paralelas de dois anéis (≤ `maxSep`): usado para adjacência por parede e divisa aberta. */
export function divisaComum(a: Ring, b: Ring, maxSep: number): { compartilhado: number; separacao: number; encostado: number } | null {
  let total = 0;
  // Trecho sem parede entre os dois: a média da separação não o esconde quando há também um lado com parede.
  let encostado = 0;
  let sepSoma = 0;
  for (let i = 0; i < a.length; i++) {
    const p = a[i]!;
    const q = a[(i + 1) % a.length]!;
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    const L = Math.hypot(dx, dy);
    if (L < 0.05) continue;
    const ux = dx / L;
    const uy = dy / L;
    for (let j = 0; j < b.length; j++) {
      const r = b[j]!;
      const s = b[(j + 1) % b.length]!;
      const ex = s.x - r.x;
      const ey = s.y - r.y;
      const M = Math.hypot(ex, ey);
      if (M < 0.05) continue;
      // Paralelas (e de sentido oposto, por ser anel anti-horário vizinho): |sen| pequeno.
      const sen = Math.abs(ux * (ey / M) - uy * (ex / M));
      if (sen > 0.02) continue;
      const sep = Math.abs((r.x - p.x) * -uy + (r.y - p.y) * ux);
      if (sep > maxSep) continue;
      const t0 = (r.x - p.x) * ux + (r.y - p.y) * uy;
      const t1 = (s.x - p.x) * ux + (s.y - p.y) * uy;
      const lo = Math.max(0, Math.min(t0, t1));
      const hi = Math.min(L, Math.max(t0, t1));
      if (hi - lo > 0.05) {
        total += hi - lo;
        sepSoma += (hi - lo) * sep;
        if (sep < 0.02) encostado += hi - lo;
      }
    }
  }
  return total > 0.1 ? { compartilhado: total, separacao: sepSoma / total, encostado } : null;
}

export { convexHull };

/** Retângulo girado (cantos anti-horários) a partir da caixa local, pose e espelhamento. */
export function retanguloNoMundo(
  pose: { x: number; y: number; rotation: number; mirrored: boolean },
  min: [number, number],
  max: [number, number],
): [Vec2, Vec2, Vec2, Vec2] {
  const cos = Math.cos(pose.rotation);
  const sen = Math.sin(pose.rotation);
  const pt = (x: number, y: number): Vec2 => {
    const lx = pose.mirrored ? -x : x;
    return { x: pose.x + lx * cos - y * sen, y: pose.y + lx * sen + y * cos };
  };
  return [pt(min[0], min[1]), pt(max[0], min[1]), pt(max[0], max[1]), pt(min[0], max[1])];
}

export const centroDoRetangulo = (r: readonly Vec2[]): Vec2 => ({
  x: r.reduce((s, p) => s + p.x, 0) / r.length,
  y: r.reduce((s, p) => s + p.y, 0) / r.length,
});

/** Distância de um ponto a um segmento. */
export function distSeg(pt: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const L2 = dx * dx + dy * dy;
  const t = L2 === 0 ? 0 : Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / L2));
  return Math.hypot(pt.x - (a.x + t * dx), pt.y - (a.y + t * dy));
}
