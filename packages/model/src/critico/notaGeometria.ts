import { type RetNota, type AmbienteNota, type LigacaoNota } from './notaTipos.ts';

/*
 * Geometria da nota arquitetônica (`notaArquitetonica.ts`) sobre as uniões de retângulos ortogonais.
 */

export const area = (r: RetNota): number => (r.x1 - r.x0) * (r.y1 - r.y0);

export const areaDe = (a: AmbienteNota): number => a.rets.reduce((s, r) => s + area(r), 0);

const EPS = 1e-6;

const unicos = (v: number[]): number[] => [...v].sort((a, b) => a - b).filter((n, i, t) => i === 0 || n - t[i - 1]! > 1e-4);

/** Maior retângulo alinhado aos eixos contido na união dos retângulos (planta ortogonal). */
export function maiorRetangulo(rets: readonly RetNota[]): RetNota {
  if (rets.length === 1) return rets[0]!;
  const xs = unicos(rets.flatMap((r) => [r.x0, r.x1]));
  const ys = unicos(rets.flatMap((r) => [r.y0, r.y1]));
  const cheia = xs.slice(1).map((x1, i) => {
    const mx = (xs[i]! + x1) / 2;
    return ys.slice(1).map((y1, j) => {
      const my = (ys[j]! + y1) / 2;
      return rets.some((r) => mx > r.x0 && mx < r.x1 && my > r.y0 && my < r.y1);
    });
  });
  let melhor = rets[0]!;
  for (let i = 0; i < xs.length - 1; i++) {
    for (let j = 0; j < ys.length - 1; j++) {
      let limite = ys.length - 1;
      for (let k = i; k < xs.length - 1; k++) {
        let l = j;
        while (l < limite && cheia[k]![l]) l++;
        limite = l;
        if (limite === j) break;
        const cand = { x0: xs[i]!, y0: ys[j]!, x1: xs[k + 1]!, y1: ys[limite]! };
        if (area(cand) > area(melhor) + EPS) melhor = cand;
      }
    }
  }
  return melhor;
}

/** Área da união que nenhum retângulo `largura` × `largura` alcança: braços e nichos estreitos demais. */
export function areaEstreita(rets: readonly RetNota[], largura: number): number {
  const xs = unicos(rets.flatMap((r) => [r.x0, r.x1]));
  const ys = unicos(rets.flatMap((r) => [r.y0, r.y1]));
  const cheia = xs.slice(1).map((x1, i) => {
    const mx = (xs[i]! + x1) / 2;
    return ys.slice(1).map((y1, j) => {
      const my = (ys[j]! + y1) / 2;
      return rets.some((r) => mx > r.x0 && mx < r.x1 && my > r.y0 && my < r.y1);
    });
  });
  const util = cheia.map((coluna) => coluna.map(() => false));
  for (let i = 0; i < xs.length - 1; i++) {
    for (let j = 0; j < ys.length - 1; j++) {
      let limite = ys.length - 1;
      for (let k = i; k < xs.length - 1; k++) {
        let l = j;
        while (l < limite && cheia[k]![l]) l++;
        limite = l;
        if (limite === j) break;
        if (xs[k + 1]! - xs[i]! < largura - 0.005 || ys[limite]! - ys[j]! < largura - 0.005) continue;
        for (let a = i; a <= k; a++) for (let b = j; b < limite; b++) util[a]![b] = true;
      }
    }
  }
  let soma = 0;
  cheia.forEach((coluna, i) => coluna.forEach((c, j) => {
    if (c && !util[i]![j]) soma += (xs[i + 1]! - xs[i]!) * (ys[j + 1]! - ys[j]!);
  }));
  return soma;
}

/** O ponto está dentro da união dos retângulos, a pelo menos `folga` das bordas (pelos quatro cantos). */
export function dentroComFolga(rets: readonly RetNota[], x: number, y: number, folga: number): boolean {
  return [-1, 1].every((dx) => [-1, 1].every((dy) => rets.some((r) => x + dx * folga > r.x0 && x + dx * folga < r.x1 && y + dy * folga > r.y0 && y + dy * folga < r.y1)));
}

/** Ambientes alcançáveis a partir de `origem` sem atravessar os ids de `bloqueados` (que podem ser destino). */
export function alcancaveis(ligacoes: readonly LigacaoNota[], origem: string, bloqueados: ReadonlySet<string>): Set<string> {
  const vizinhos = new Map<string, string[]>();
  for (const l of ligacoes) {
    (vizinhos.get(l.a) ?? vizinhos.set(l.a, []).get(l.a)!).push(l.b);
    (vizinhos.get(l.b) ?? vizinhos.set(l.b, []).get(l.b)!).push(l.a);
  }
  const vistos = new Set<string>([origem]);
  const fila = [origem];
  while (fila.length > 0) {
    const atual = fila.shift()!;
    if (atual !== origem && bloqueados.has(atual)) continue;
    for (const v of vizinhos.get(atual) ?? []) {
      if (!vistos.has(v)) {
        vistos.add(v);
        fila.push(v);
      }
    }
  }
  return vistos;
}

const PASSO_DA_BUSCA = 0.05;

interface Caixa {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** Há um quadrado de lado `lado` dentro dos retângulos e fora dos obstáculos? */
export function cabeQuadrado(rets: readonly Caixa[], obstaculos: readonly Caixa[], lado: number): boolean {
  const comum = (a: Caixa, b: Caixa): number => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  // Basta testar os quadrados encostados numa borda de retângulo ou de obstáculo, em x e em y.
  const xs = [...rets.map((r) => r.x0), ...rets.map((r) => r.x1 - lado), ...obstaculos.map((r) => r.x1), ...obstaculos.map((r) => r.x0 - lado)];
  const ys = [...rets.map((r) => r.y0), ...rets.map((r) => r.y1 - lado), ...obstaculos.map((r) => r.y1), ...obstaculos.map((r) => r.y0 - lado)];
  return xs.some((x) =>
    ys.some((y) => {
      const q = { x0: x + PASSO_DA_BUSCA, y0: y + PASSO_DA_BUSCA, x1: x + lado - PASSO_DA_BUSCA, y1: y + lado - PASSO_DA_BUSCA };
      const dentro = rets.reduce((s, r) => s + comum(q, r), 0);
      return dentro >= (q.x1 - q.x0) * (q.y1 - q.y0) - 0.01 && obstaculos.every((o) => comum(q, o) < 0.01);
    }),
  );
}
