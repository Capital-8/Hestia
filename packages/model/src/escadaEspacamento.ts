/** Repartição das barras de um trecho: a distância entre vizinhas, medida ao longo do trecho, nunca passa da pedida. */

const EPS = 1e-6;

/** Número de barras que cobrem `vao` com uma em cada ponta. */
export const barrasNoVao = (vao: number, espacamento: number): number => Math.max(2, Math.ceil(Math.max(0, vao) / espacamento - EPS) + 1);

/**
 * Posições num trecho de comprimento `total`: meio espaço das pontas, ou mais para dentro onde a ponta pede (`de`, `ate`,
 * e aí há uma barra exatamente ali).
 */
export function repartir(total: number, espacamento: number, de = 0, ate = total): number[] {
  const meio = total / (2 * Math.max(1, Math.ceil(total / espacamento - EPS)));
  const a = Math.max(de, meio);
  const b = Math.min(ate, total - meio);
  if (!(b - a > 0.01)) return [(de + ate) / 2];
  const n = barrasNoVao(b - a, espacamento);
  return Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));
}

/**
 * Comprimento ao longo do lance até cada posição horizontal `s`, por onde as barras passam de fato (`z`): nunca menor que
 * o inclinado, e maior onde as longitudinais sobem mais que o lance para entrar na viga.
 */
export function medidaDoLance(L: number, cos: number, z: (s: number) => number): { total: number; em: (s: number) => number; s: (w: number) => number } {
  const passos = Math.max(1, Math.ceil(L / 0.01));
  const ds = L / passos;
  const w = [0];
  let antes = z(0);
  for (let i = 1; i <= passos; i++) {
    const depois = z(i * ds);
    w.push(w[i - 1]! + Math.max(ds / cos, Math.hypot(ds, depois - antes)));
    antes = depois;
  }
  const total = w[passos]!;
  const em = (s: number): number => {
    const k = Math.max(0, Math.min(passos - 1, Math.floor(s / ds)));
    return w[k]! + ((w[k + 1]! - w[k]!) * (s - k * ds)) / ds;
  };
  const s = (alvo: number): number => {
    let k = 0;
    while (k < passos - 1 && w[k + 1]! < alvo) k++;
    return (k + (alvo - w[k]!) / (w[k + 1]! - w[k]!)) * ds;
  };
  return { total, em, s };
}
