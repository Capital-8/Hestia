/** Limpeza do traçado: tira o ruído, mantém as quinas e resume em poucos pontos; reamostra para os limites das formas. */

export interface Quina {
  p: number[];
  quina: boolean;
}

const dist = (a: number[], b: number[]): number => Math.hypot(...a.map((v, d) => v - b[d]!));
const lerp = (a: number[], b: number[], t: number): number[] => a.map((v, d) => v + (b[d]! - v) * t);

export function comprimento(pontos: readonly number[][], fechado = false): number {
  let s = 0;
  for (let i = 1; i < pontos.length; i++) s += dist(pontos[i - 1]!, pontos[i]!);
  return fechado && pontos.length > 1 ? s + dist(pontos[pontos.length - 1]!, pontos[0]!) : s;
}

/** `n` pontos igualmente espaçados sobre a polilinha (aberta: inclui as duas pontas). */
export function reamostrar(pontos: readonly number[][], n: number, fechado = false): number[][] {
  const linha = fechado ? [...pontos, pontos[0]!] : [...pontos];
  const total = comprimento(linha);
  const passo = total / (fechado ? n : n - 1);
  const saida: number[][] = [linha[0]!.slice()];
  let acumulado = 0;
  for (let i = 1; i < linha.length && saida.length < n; i++) {
    const trecho = dist(linha[i - 1]!, linha[i]!);
    while (saida.length < n && trecho > 0 && acumulado + trecho >= saida.length * passo - 1e-9) {
      saida.push(lerp(linha[i - 1]!, linha[i]!, (saida.length * passo - acumulado) / trecho));
    }
    acumulado += trecho;
  }
  while (saida.length < n) saida.push(linha[linha.length - 1]!.slice());
  return saida;
}

/** Índices das quinas numa polilinha de passo constante: virada maior que `graus` medida a `k` amostras de cada lado. */
export function acharQuinas(p: readonly number[][], k: number, graus: number, fechado: boolean): number[] {
  const n = p.length;
  const em = (i: number): number[] => p[fechado ? (i + n) % n : Math.max(0, Math.min(n - 1, i))]!;
  const virada = p.map((q, i) => {
    if (!fechado && (i < k || i >= n - k)) return 0;
    const a = q.map((v, d) => v - em(i - k)[d]!);
    const b = em(i + k).map((v, d) => v - q[d]!);
    const c = a.reduce((s, v, d) => s + v * b[d]!, 0) / (Math.hypot(...a) * Math.hypot(...b) || 1);
    return (Math.acos(Math.max(-1, Math.min(1, c))) * 180) / Math.PI;
  });
  const achadas: number[] = [];
  const ordem = virada.map((v, i) => i).filter((i) => virada[i]! > graus).sort((a, b) => virada[b]! - virada[a]!);
  for (const i of ordem) if (achadas.every((j) => Math.min(Math.abs(i - j), fechado ? n - Math.abs(i - j) : n) > k * 2)) achadas.push(i);
  return achadas.sort((a, b) => a - b);
}

/** Média móvel gaussiana que não atravessa as quinas nem mexe nas pontas. */
export function alisar(p: readonly number[][], sigma: number, quinas: ReadonlySet<number>, fechado: boolean): number[][] {
  const n = p.length;
  const alcance = Math.ceil(sigma * 2);
  return p.map((q, i) => {
    if (quinas.has(i) || (!fechado && (i === 0 || i === n - 1))) return q.slice();
    // Janela simétrica, encurtada perto de pontas e quinas, para não puxar a linha para um lado só.
    let meia = 0;
    for (; meia < alcance; meia++) {
      const a = fechado ? (i - meia - 1 + n) % n : i - meia - 1;
      const b = fechado ? (i + meia + 1) % n : i + meia + 1;
      if (a < 0 || b >= n) break;
      if (quinas.has(a) || quinas.has(b)) {
        meia++;
        break;
      }
    }
    const s = q.map(() => 0);
    let peso = 0;
    for (let j = -meia; j <= meia; j++) {
      const w = Math.exp((-j * j) / (2 * sigma * sigma));
      const r = p[(i + j + n) % n]!;
      r.forEach((v, d) => (s[d]! += v * w));
      peso += w;
    }
    return s.map((v) => v / peso);
  });
}

function desvio(q: number[], a: number[], b: number[]): number {
  const ab = b.map((v, d) => v - a[d]!);
  const t = Math.max(0, Math.min(1, ab.reduce((s, v, d) => s + v * (q[d]! - a[d]!), 0) / (ab.reduce((s, v) => s + v * v, 0) || 1)));
  return dist(q, lerp(a, b, t));
}

/** Poucos pontos (Douglas-Peucker com teto): sempre guarda pontas e quinas; insere onde o desvio é maior. */
export function resumir(p: readonly number[][], quinas: readonly number[], tolerancia: number, maximo: number, fechado: boolean): Quina[] {
  const n = p.length;
  const base = new Set<number>([...quinas, 0, ...(fechado ? [Math.floor(n / 3), Math.floor((2 * n) / 3)] : [n - 1])]);
  const escolhidos = [...base].sort((a, b) => a - b);
  while (escolhidos.length < maximo) {
    let pior = tolerancia;
    let onde = -1;
    const trechos = fechado ? escolhidos.length : escolhidos.length - 1;
    for (let k = 0; k < trechos; k++) {
      const a = escolhidos[k]!;
      const b = k + 1 < escolhidos.length ? escolhidos[k + 1]! : escolhidos[0]! + n;
      for (let i = a + 1; i < b; i++) {
        const v = desvio(p[i % n]!, p[a]!, p[b % n]!);
        if (v > pior) {
          pior = v;
          onde = i % n;
        }
      }
    }
    if (onde < 0) break;
    escolhidos.push(onde);
    escolhidos.sort((a, b) => a - b);
  }
  return escolhidos.map((i) => ({ p: p[i]!, quina: quinas.includes(i) }));
}
