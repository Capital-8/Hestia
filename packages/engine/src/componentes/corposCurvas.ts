/*
 * Resolução das curvas pelo tamanho: o número de trechos de um arco sai da flecha máxima admitida (distância entre a corda
 * e o arco), então um canto pequeno gasta poucos triângulos e um aro grande não mostra facetas.
 */

/** Flecha máxima (m) entre a corda e o arco nas formas novas. */
export const FLECHA_M = 0.0001;

const passo = (raio: number): number => (raio > FLECHA_M ? 2 * Math.acos(1 - FLECHA_M / raio) : Math.PI);

/** Trechos de um arco de `angulo` rad e `raio` m (3 a 32). */
export function trechosDoArco(raio: number, angulo: number): number {
  return Math.max(3, Math.min(32, Math.ceil(angulo / passo(raio))));
}

/** Lados de um círculo completo de `raio` m: múltiplo de 4, de 16 a 128. */
export function ladosDoCirculo(raio: number): number {
  return Math.max(16, Math.min(128, 4 * Math.ceil((2 * Math.PI) / passo(raio) / 4)));
}

/** Maior giro (rad) entre duas cordas seguidas de uma curva livre. */
export const GIRO_MAX = (5 * Math.PI) / 180;

/**
 * Braço da Bézier, como fração da distância do ponto ao cruzamento das duas tangentes: com giro `teta`, reproduz o arco de
 * círculo (e a elipse dada pelos pontos dos eixos) em vez de um losango arredondado.
 */
export const fatorDoBraco = (teta: number): number => ((4 / 3) * Math.tan(teta / 4)) / Math.tan(teta / 2);

/**
 * Braços de um trecho de curva entre `p` e `q` com tangentes unitárias `t0` e `t1` (2D ou 3D). Devolve o comprimento de
 * cada braço. Sem cruzamento à frente (reta, inflexão, retorno), usa a fórmula do arco sobre a corda.
 */
export function bracosDoTrecho(p: readonly number[], q: readonly number[], t0: readonly number[], t1: readonly number[]): [number, number] {
  const d = q.map((v, i) => v - p[i]!);
  const escalar = (a: readonly number[], b: readonly number[]): number => a.reduce((s, v, i) => s + v * b[i]!, 0);
  const corda = Math.sqrt(escalar(d, d));
  const c = Math.max(-1, Math.min(1, escalar(t0, t1)));
  const teta = Math.acos(c);
  const doArco = corda / (3 * Math.cos(teta / 4) ** 2);
  const den = 1 - c * c;
  if (den < 1e-4 || teta > (150 * Math.PI) / 180) return [doArco, doArco];
  // Cruzamento (mais próximo, em 3D) das retas p + a·t0 e q − b·t1.
  const d0 = escalar(d, t0), d1 = escalar(d, t1);
  const a = (d0 - c * d1) / den;
  const b = (d1 - c * d0) / den;
  if (!(a > corda * 0.05 && b > corda * 0.05 && a < corda * 3 && b < corda * 3)) return [doArco, doArco];
  const k = fatorDoBraco(teta);
  return [a * k, b * k];
}

/** Parâmetros (0..1, sem o fim) de uma Bézier cúbica, subdividida até cada corda girar pouco e ficar perto da curva. */
export function parametrosDaBezier(c: readonly (readonly number[])[]): number[] {
  const meio = (a: readonly number[], b: readonly number[]): number[] => a.map((v, i) => (v + b[i]!) / 2);
  const saida: number[] = [];
  const dividir = (p: readonly (readonly number[])[], t0: number, t1: number, nivel: number): void => {
    const [a, b, cc, d] = [p[0]!, p[1]!, p[2]!, p[3]!];
    const corda = d.map((v, i) => v - a[i]!);
    const l = Math.hypot(...corda);
    const fora = (x: readonly number[]): number => {
      const v = x.map((n, i) => n - a[i]!);
      const u = l > 0 ? v.reduce((s, n, i) => s + n * corda[i]!, 0) / (l * l) : 0;
      return Math.hypot(...v.map((n, i) => n - u * corda[i]!));
    };
    const pernas = [b.map((v, i) => v - a[i]!), cc.map((v, i) => v - b[i]!), d.map((v, i) => v - cc[i]!)].filter((v) => Math.hypot(...v) > 1e-9);
    let giro = 0;
    for (let i = 1; i < pernas.length; i++) {
      const x = pernas[i - 1]!, y = pernas[i]!;
      const cos = x.reduce((s, n, k) => s + n * y[k]!, 0) / (Math.hypot(...x) * Math.hypot(...y));
      giro += Math.acos(Math.max(-1, Math.min(1, cos)));
    }
    if (nivel >= 7 || (l < 0.0008 && nivel > 0) || (giro <= GIRO_MAX && Math.max(fora(b), fora(cc)) <= FLECHA_M * 2)) {
      saida.push(t0);
      return;
    }
    const ab = meio(a, b), bc = meio(b, cc), cd = meio(cc, d);
    const abc = meio(ab, bc), bcd = meio(bc, cd), m = meio(abc, bcd);
    const tm = (t0 + t1) / 2;
    dividir([a, ab, abc, m], t0, tm, nivel + 1);
    dividir([m, bcd, cd, d], tm, t1, nivel + 1);
  };
  dividir(c, 0, 1, 0);
  return saida;
}
