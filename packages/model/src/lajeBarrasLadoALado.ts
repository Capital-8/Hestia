/**
 * Barras de reforço (apoio e balanço) que cairiam sobre uma barra já posta na mesma face e direção vão amarradas ao lado
 * dela, encostadas: duas barras não ocupam o mesmo lugar.
 */
interface Posta { eixo: 'x' | 'y'; k: number; a: number; b: number; raio: number }
type P3 = [number, number, number];

export class BarrasLadoALado {
  private readonly postas: Posta[] = [];

  /** `centro`: para que lado desviar (sempre para dentro da peça). Pontos no quadro da armadura da laje. */
  constructor(private readonly centro: { x: number; y: number }) {}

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
  acomodar(pontos: readonly P3[], raio: number): P3[] {
    const m = this.medir(pontos, raio);
    const sentido = (m.eixo === 'x' ? this.centro.y : this.centro.x) >= m.k ? 1 : -1;
    let k = m.k;
    for (let volta = 0; volta < 8; volta++) {
      const ocupada = this.postas.find((o) => o.eixo === m.eixo && Math.abs(o.k - k) < o.raio + raio - 1e-6 && Math.min(o.b, m.b) - Math.max(o.a, m.a) > 1e-3);
      if (!ocupada) break;
      k = ocupada.k + sentido * (ocupada.raio + raio);
    }
    this.postas.push({ ...m, k });
    const d = k - m.k;
    return pontos.map(([x, y, z]) => (m.eixo === 'x' ? [x, y + d, z] : [x + d, y, z]));
  }
}
