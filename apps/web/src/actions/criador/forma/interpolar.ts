/** Curva y → valor sem ondulação (cúbica monótona por trechos), com quinas onde o contorno tem quina. */

export interface No {
  y: number;
  v: number;
  quina?: boolean;
}

export function monotona(nos: readonly No[]): (y: number) => number {
  const p = [...nos].sort((a, b) => a.y - b.y).filter((q, i, l) => i === 0 || q.y - l[i - 1]!.y > 1e-6);
  const n = p.length;
  if (n === 1) return () => p[0]!.v;
  const sec = p.slice(1).map((q, i) => (q.v - p[i]!.v) / (q.y - p[i]!.y));
  // Inclinação de cada lado do nó: igual nos dois quando liso, a da própria corda quando é quina.
  const lado = (i: number, seg: number): number => {
    if (i === 0 || i === n - 1) return sec[seg]!;
    if (p[i]!.quina) return sec[seg]!;
    const [a, b] = [sec[i - 1]!, sec[i]!];
    if (a * b <= 0) return 0;
    const [h0, h1] = [p[i]!.y - p[i - 1]!.y, p[i + 1]!.y - p[i]!.y];
    const [w1, w2] = [2 * h1 + h0, h1 + 2 * h0];
    return (w1 + w2) / (w1 / a + w2 / b);
  };
  return (y) => {
    if (y <= p[0]!.y) return p[0]!.v;
    if (y >= p[n - 1]!.y) return p[n - 1]!.v;
    let i = 0;
    while (y > p[i + 1]!.y) i++;
    const h = p[i + 1]!.y - p[i]!.y;
    const t = (y - p[i]!.y) / h;
    const [t2, t3] = [t * t, t * t * t];
    return (2 * t3 - 3 * t2 + 1) * p[i]!.v + (t3 - 2 * t2 + t) * h * lado(i, i) + (-2 * t3 + 3 * t2) * p[i + 1]!.v + (t3 - t2) * h * lado(i + 1, i);
  };
}
