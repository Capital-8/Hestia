/**
 * Barras de reforço (apoio e balanço) que cairiam sobre uma barra já posta na mesma face e direção vão amarradas ao lado
 * dela, encostadas: duas barras não ocupam o mesmo lugar.
 */
interface Posta { eixo: 'x' | 'y'; k: number; a: number; b: number; raio: number }
type P3 = [number, number, number];

export class BarrasLadoALado {
  private readonly postas: Posta[] = [];

  /** `centro`: para que lado desviar (sempre para dentro da peça). Pontos no quadro da armadura da laje. */
  constructor(
    private readonly centro: { x: number; y: number },
    private readonly bordas: readonly { a: { x: number; y: number }; b: { x: number; y: number }; dentro: { x: number; y: number } }[] = [],
  ) {}

  /** A posição `k` deixaria a barra sem cobrimento ao lado de uma borda paralela? */
  private semCobrimento({ eixo, a, b }: Posta, k: number, margem: number): boolean {
    const [ao, cr] = eixo === 'x' ? (['x', 'y'] as const) : (['y', 'x'] as const);
    return this.bordas.some((s) => {
      if (Math.abs(s.a[cr] - s.b[cr]) > 0.02 * Math.abs(s.a[ao] - s.b[ao])) return false;
      if (Math.min(Math.max(s.a[ao], s.b[ao]), b) - Math.max(Math.min(s.a[ao], s.b[ao]), a) <= 1e-6) return false;
      const folga = (k - s.a[cr]) * Math.sign(s.dentro[cr]);
      return folga > -1e-6 && folga < margem - 1e-6;
    });
  }

  private medir(pontos: readonly P3[], raio: number): Posta {
    const xs = pontos.map((q) => q[0]);
    const ys = pontos.map((q) => q[1]);
    const eixo = Math.max(...xs) - Math.min(...xs) >= Math.max(...ys) - Math.min(...ys) ? 'x' : 'y';
    const [ao, cr] = eixo === 'x' ? [xs, ys] : [ys, xs];
    return { eixo, k: cr[0]!, a: Math.min(...ao), b: Math.max(...ao), raio };
  }

  registrar(pontos: readonly P3[], raio: number): void {
    this.postas.push(this.medir(pontos, raio));
  }

  /** Devolve os pontos já desviados (ou os mesmos, sem vizinha no lugar) e registra a barra. */
  acomodar(pontos: readonly P3[], raio: number, cobrimento: number): P3[] {
    const m = this.medir(pontos, raio);
    const sentido = (m.eixo === 'x' ? this.centro.y : this.centro.x) >= m.k ? 1 : -1;
    const desviar = (para: number): number => {
      let k = m.k;
      for (let volta = 0; volta < 8; volta++) {
        const ocupada = this.postas.find((o) => o.eixo === m.eixo && Math.abs(o.k - k) < o.raio + raio - 1e-6 && Math.min(o.b, m.b) - Math.max(o.a, m.a) > 1e-3);
        if (!ocupada) break;
        k = ocupada.k + para * (ocupada.raio + raio);
      }
      return k;
    };
    let k = desviar(sentido);
    // Se o lado de dentro encosta demais num vão, a barra vai amarrada do outro lado.
    if (this.semCobrimento(m, k, cobrimento + raio)) {
      const outro = desviar(-sentido);
      if (!this.semCobrimento(m, outro, cobrimento + raio)) k = outro;
    }
    this.postas.push({ ...m, k });
    const d = k - m.k;
    return pontos.map(([x, y, z]) => (m.eixo === 'x' ? [x, y + d, z] : [x + d, y, z]));
  }
}
