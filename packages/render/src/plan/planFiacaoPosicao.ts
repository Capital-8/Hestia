/*
 * Área ocupada no papel (mm) e busca de posição livre para os textos e chamadas elétricas: caixas de texto e de símbolo,
 * linhas de eletroduto, linhas de chamada e paredes (estas só pesam na escolha). Puro, com grade para não varrer tudo.
 */

export interface CaixaMm {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export type SegmentoMm = readonly [number, number, number, number];

const CELULA = 10;

class Grade<T> {
  private readonly celulas = new Map<string, T[]>();
  private *chaves(c: CaixaMm): Iterable<string> {
    for (let i = Math.floor(c.x0 / CELULA); i <= Math.floor(c.x1 / CELULA); i++) {
      for (let j = Math.floor(c.y0 / CELULA); j <= Math.floor(c.y1 / CELULA); j++) yield `${i},${j}`;
    }
  }
  inserir(c: CaixaMm, item: T): void {
    for (const k of this.chaves(c)) {
      const lista = this.celulas.get(k);
      if (lista) lista.push(item);
      else this.celulas.set(k, [item]);
    }
  }
  perto(c: CaixaMm): Set<T> {
    const out = new Set<T>();
    for (const k of this.chaves(c)) for (const item of this.celulas.get(k) ?? []) out.add(item);
    return out;
  }
}

export const caixaDoSegmento = (s: SegmentoMm): CaixaMm => ({ x0: Math.min(s[0], s[2]), y0: Math.min(s[1], s[3]), x1: Math.max(s[0], s[2]), y1: Math.max(s[1], s[3]) });

export const caixasSeCobrem = (a: CaixaMm, b: CaixaMm): boolean => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

const areaComum = (a: CaixaMm, b: CaixaMm): number => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));

/** O segmento passa por dentro da caixa (recorte paramétrico). */
export function segmentoCruzaCaixa(s: SegmentoMm, c: CaixaMm): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = s[2] - s[0];
  const dy = s[3] - s[1];
  const lados: [number, number][] = [[-dx, s[0] - c.x0], [dx, c.x1 - s[0]], [-dy, s[1] - c.y0], [dy, c.y1 - s[1]]];
  for (const [p, q] of lados) {
    if (Math.abs(p) < 1e-12) {
      if (q <= 0) return false;
      continue;
    }
    const r = q / p;
    if (p < 0) t0 = Math.max(t0, r);
    else t1 = Math.min(t1, r);
    if (t0 >= t1) return false;
  }
  return true;
}

/** Os dois segmentos se cortam num ponto interior de ambos. */
export function segmentosSeCruzam(a: SegmentoMm, b: SegmentoMm): boolean {
  const lado = (s: SegmentoMm, x: number, y: number): number => (s[2] - s[0]) * (y - s[1]) - (s[3] - s[1]) * (x - s[0]);
  return lado(a, b[0], b[1]) * lado(a, b[2], b[3]) < -1e-9 && lado(b, a[0], a[1]) * lado(b, a[2], a[3]) < -1e-9;
}

export class Ocupacao {
  private readonly textos = new Grade<CaixaMm>();
  private readonly simbolos = new Grade<CaixaMm>();
  private readonly linhas = new Grade<SegmentoMm>();
  private readonly lideres = new Grade<SegmentoMm>();
  private readonly paredes = new Grade<SegmentoMm>();
  private readonly areas = new Grade<CaixaMm>();

  texto(c: CaixaMm): void { this.textos.inserir(c, c); }
  simbolo(c: CaixaMm): void { this.simbolos.inserir(c, c); }
  linha(s: SegmentoMm): void { this.linhas.inserir(caixaDoSegmento(s), s); }
  lider(s: SegmentoMm): void { this.lideres.inserir(caixaDoSegmento(s), s); }
  parede(s: SegmentoMm): void { this.paredes.inserir(caixaDoSegmento(s), s); }
  /** Área que os textos devem evitar, sem proibir (escada). */
  area(c: CaixaMm): void { this.areas.inserir(c, c); }

  /** Quanto a caixa de um texto invade o que não pode cobrir (0 = livre). */
  invasaoDaCaixa(c: CaixaMm): number {
    let v = 0;
    for (const t of this.textos.perto(c)) v += areaComum(c, t) * 3;
    for (const s of this.simbolos.perto(c)) v += areaComum(c, s) * 2;
    for (const l of this.linhas.perto(c)) if (segmentoCruzaCaixa(l, c)) v += 4;
    for (const l of this.lideres.perto(c)) if (segmentoCruzaCaixa(l, c)) v += 4;
    return v;
  }

  /** Quanto uma linha de chamada atrapalha: cortar texto, outra chamada ou o símbolo de outro ponto é proibido. */
  invasaoDoLider(s: SegmentoMm): { proibido: number; peso: number } {
    const c = caixaDoSegmento(s);
    let proibido = 0;
    let peso = 0;
    for (const t of this.textos.perto(c)) if (segmentoCruzaCaixa(s, t)) proibido += 1;
    for (const l of this.lideres.perto(c)) if (segmentosSeCruzam(s, l)) proibido += 1;
    for (const q of this.simbolos.perto(c)) {
      if (!segmentoCruzaCaixa(s, q)) continue;
      // Sair do símbolo em que a linha começa é inevitável; atravessar o de outro ponto, não.
      if (s[0] > q.x0 && s[0] < q.x1 && s[1] > q.y0 && s[1] < q.y1) peso += 4;
      else proibido += 1;
    }
    for (const l of this.linhas.perto(c)) if (segmentosSeCruzam(s, l)) peso += 0.6;
    return { proibido, peso };
  }

  paredesSob(c: CaixaMm): number {
    let n = 0;
    for (const s of this.paredes.perto(c)) if (segmentoCruzaCaixa(s, c)) n += 1;
    for (const a of this.areas.perto(c)) if (caixasSeCobrem(a, c)) n += 2;
    return n;
  }

  dentroDeSimbolo(x: number, y: number): boolean {
    for (const s of this.simbolos.perto({ x0: x, y0: y, x1: x, y1: y })) if (x > s.x0 && x < s.x1 && y > s.y0 && y < s.y1) return true;
    return false;
  }
}
