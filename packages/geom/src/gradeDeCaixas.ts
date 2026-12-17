import type { Box } from '@hestia/geom';

/**
 * Índice espacial por grade uniforme para vizinhança de caixas: devolve, em ordem crescente de índice, as caixas que
 * encostam numa consulta. Troca o laço de todos contra todos (O(n²)) por uma consulta local (~O(1) por caixa quando elas
 * são pequenas perto da cena). Caixas largas demais (muitas células) ficam à parte e são testadas sempre, para a grade
 * não explodir; o resultado é o mesmo do laço completo, só mais rápido.
 */
const MAX_CELULAS_POR_CAIXA = 64;

export class GradeDeCaixas {
  private readonly celulas = new Map<number, number[]>();
  private readonly grandes: number[] = [];
  private readonly lado: number;
  private readonly marca: Int32Array;
  private rodada = 0;

  constructor(private readonly caixas: ReadonlyArray<Box | null>, lado?: number) {
    this.marca = new Int32Array(caixas.length);
    if (lado && lado > 0) this.lado = lado;
    else {
      const tams: number[] = [];
      for (const b of caixas) if (b) tams.push(Math.max(b.maxX - b.minX, b.maxY - b.minY));
      tams.sort((a, b) => a - b);
      const med = tams.length ? tams[tams.length >> 1]! : 1;
      this.lado = Math.max(med, 1e-3) * 1.5;
    }
    caixas.forEach((b, i) => {
      if (!b) return;
      const [x0, x1, y0, y1] = this.faixa(b, 0);
      if ((x1 - x0 + 1) * (y1 - y0 + 1) > MAX_CELULAS_POR_CAIXA) {
        this.grandes.push(i);
        return;
      }
      for (let x = x0; x <= x1; x++)
        for (let y = y0; y <= y1; y++) {
          const k = this.chave(x, y);
          const l = this.celulas.get(k);
          if (l) l.push(i);
          else this.celulas.set(k, [i]);
        }
    });
  }

  private faixa(b: Box, pad: number): [number, number, number, number] {
    const L = this.lado;
    return [Math.floor((b.minX - pad) / L), Math.floor((b.maxX + pad) / L), Math.floor((b.minY - pad) / L), Math.floor((b.maxY + pad) / L)];
  }

  private chave(x: number, y: number): number {
    return (x + 0x100000) * 0x200000 + (y + 0x100000);
  }

  /** Índices (crescentes) das caixas que encostam em `q` com folga `pad` (mesmo teste de `boxesOverlap`). */
  consulta(q: Box, pad = 0): number[] {
    const out: number[] = [];
    const r = ++this.rodada;
    const teste = (i: number): void => {
      if (this.marca[i] === r) return;
      this.marca[i] = r;
      const b = this.caixas[i]!;
      if (q.minX <= b.maxX + pad && q.maxX >= b.minX - pad && q.minY <= b.maxY + pad && q.maxY >= b.minY - pad) out.push(i);
    };
    const [x0, x1, y0, y1] = this.faixa(q, pad);
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > this.celulas.size) {
      // Consulta enorme: varrer as células ocupadas sai mais barato que enumerar a faixa.
      for (const l of this.celulas.values()) for (const i of l) teste(i);
    } else {
      for (let x = x0; x <= x1; x++)
        for (let y = y0; y <= y1; y++) {
          const l = this.celulas.get(this.chave(x, y));
          if (l) for (const i of l) teste(i);
        }
    }
    for (const i of this.grandes) teste(i);
    return out.sort((a, b) => a - b);
  }
}
