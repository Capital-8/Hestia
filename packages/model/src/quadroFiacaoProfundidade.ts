/*
 * Profundidade dos condutores do quadro (ficha quadro-medidas-rotas): de frente o desenho já está traçado; aqui quem se
 * encontra ganha uma camada própria, e o condutor passa do borne para ela numa curva suave, sem degrau. Só cálculo,
 * puro e determinístico (mm).
 */
import { amostrar, type Ponto2 } from './quadroFiacaoCurvas.ts';

export interface FioNaProfundidade {
  id: string;
  pontos: ReadonlyArray<Ponto2>;
  diametro: number;
  yDe: number;
  yPara: number;
  tronco?: string;
  terminalDe: string;
  terminalPara: string;
}

const Y_MINIMO = 22;
const Y_MAXIMO = 94;
const PASSO_DE_PROFUNDIDADE_MM = 1;
const PASSADAS = 3;
const PERTO_DA_PONTA_MM = 14;
const CELULA_MM = 12;
const PASSO_MM = 3;

/** Camada (índice) de cada fio: vizinhos de frente ficam separados em profundidade sempre que há camada livre. */
export function camadasDosFios(fios: readonly FioNaProfundidade[], yBase: number, yMaximo = Y_MAXIMO): { camada: number[]; y: number[] } {
  const yMax = Math.max(Y_MINIMO, Math.min(Y_MAXIMO, yMaximo));
  // Profundidades possíveis, da preferida (um pouco à frente dos bornes) para as mais afastadas.
  const preferido = Math.min(yMax, Math.max(Y_MINIMO, yBase - 5));
  const ys: number[] = [];
  for (let y = Y_MINIMO; y <= yMax; y += PASSO_DE_PROFUNDIDADE_MM) ys.push(y);
  ys.sort((a, b) => Math.abs(a - preferido) - Math.abs(b - preferido) || a - b);
  const nuvens = fios.map((f) => amostrar(f.pontos, PASSO_MM));
  const celulas = new Map<number, number[]>();
  // Quantas amostras cada par tem uma em cima da outra, vistas de frente, e a distância somada entre elas.
  const vizinhos = fios.map(() => new Map<number, { n: number; soma: number }>());
  const anotar = (i: number, j: number, d: number): void => {
    const v = vizinhos[i]!.get(j);
    if (v) { v.n += 1; v.soma += d; } else vizinhos[i]!.set(j, { n: 1, soma: d });
  };
  const chave = (i: number, k: number): number => (i + 4096) * 8192 + k + 4096;
  for (let i = 0; i < fios.length; i++) {
    const f = fios[i]!;
    const nuvem = nuvens[i]!;
    for (let s = 0; s < nuvem.length; s += 4) {
      const x = nuvem[s]!;
      const z = nuvem[s + 1]!;
      const ci = Math.floor(x / CELULA_MM);
      const ck = Math.floor(z / CELULA_MM);
      for (let di = -1; di <= 1; di++) {
        for (let dk = -1; dk <= 1; dk++) {
          const lista = celulas.get(chave(ci + di, ck + dk));
          if (!lista) continue;
          for (let n = 0; n < lista.length; n += 2) {
            const j = lista[n]!;
            if (j === i) continue;
            const g = fios[j]!;
            if (f.tronco !== undefined && f.tronco === g.tronco) continue;
            const o = lista[n + 1]!;
            const distancia = Math.hypot(nuvens[j]![o]! - x, nuvens[j]![o + 1]! - z);
            if (distancia >= (f.diametro + g.diametro) / 2 + 0.3) continue;
            // Junto do borne comum os dois têm de se encontrar.
            const comum = [f.terminalDe, f.terminalPara].some((t) => t === g.terminalDe || t === g.terminalPara);
            if (comum && [f.pontos[0]!, f.pontos[f.pontos.length - 1]!].some((p) => Math.hypot(p[0] - x, p[1] - z) < PERTO_DA_PONTA_MM)) continue;
            anotar(i, j, distancia);
            anotar(j, i, distancia);
          }
        }
      }
    }
    for (let s = 0; s < nuvem.length; s += 4) {
      const c = chave(Math.floor(nuvem[s]! / CELULA_MM), Math.floor(nuvem[s + 1]! / CELULA_MM));
      const lista = celulas.get(c);
      if (lista) lista.push(i, s);
      else celulas.set(c, [i, s]);
    }
  }
  const y: number[] = fios.map(() => Number.NaN);
  const peso = vizinhos.map((v) => [...v.values()].reduce((t, q) => t + q.n, 0));
  const ordem = fios.map((_, i) => i).sort((a, b) => peso[b]! - peso[a]! || fios[b]!.diametro - fios[a]!.diametro || fios[a]!.id.localeCompare(fios[b]!.id));
  // Cada fio escolhe a profundidade em que menos entra nos vizinhos; as passadas seguintes reacomodam os primeiros.
  for (let passada = 0; passada < PASSADAS; passada++) {
    for (const i of ordem) {
      let melhor = ys[0]!;
      let menor = Infinity;
      for (const candidato of ys) {
        let choque = 0;
        for (const [j, q] of vizinhos[i]!) {
          if (Number.isNaN(y[j]!)) continue;
          const vao = (fios[i]!.diametro + fios[j]!.diametro) / 2 + 0.3;
          // Lado a lado de frente, a profundidade que falta é menor.
          const lado = (q.soma / q.n) / 2;
          const preciso = Math.sqrt(Math.max(0, vao * vao - lado * lado));
          const falta = preciso - Math.abs(y[j]! - candidato);
          if (falta > 0) choque += (q.n * falta) / vao;
        }
        if (choque < menor - 1e-9) { menor = choque; melhor = candidato; }
        if (menor === 0) break;
      }
      y[i] = melhor;
    }
  }
  const final = reacomodarNoEspaco(fios, y, yMax);
  return { camada: final.map((v) => Math.round((v - Y_MINIMO) / 3)), y: final };
}

const suave = (t: number): number => {
  const u = Math.min(1, Math.max(0, t));
  return u * u * (3 - 2 * u);
};

/**
 * Leva a linha plana para o espaço: sai da profundidade do borne, chega à camada e desce ao outro borne, sempre em S
 * suave (raio de curva de pelo menos três diâmetros quando o comprimento permite).
 */
export function darProfundidade(pontos: ReadonlyArray<Ponto2>, yDe: number, yPara: number, yCamada: number, diametro: number): Array<[number, number, number]> {
  const s: number[] = [0];
  for (let i = 1; i < pontos.length; i++) s.push(s[i - 1]! + Math.hypot(pontos[i]![0] - pontos[i - 1]![0], pontos[i]![1] - pontos[i - 1]![1]));
  const total = s[s.length - 1] ?? 0;
  const raio = 3 * diametro;
  const passagem = (dy: number): number => Math.sqrt(6 * Math.abs(dy) * raio);
  let y = yCamada;
  // Condutor curto: a camada se aproxima dos bornes até as duas passagens caberem.
  const meio = (yDe + yPara) / 2;
  for (let k = 0; k < 12 && passagem(y - yDe) + passagem(y - yPara) > total; k++) y = meio + (y - meio) * 0.7;
  let ta = passagem(y - yDe);
  let tb = passagem(y - yPara);
  if (ta + tb > total) { y = yDe; ta = 0; tb = total; }
  const fundo = (q: number): number => yDe + (y - yDe) * (ta > 0 ? suave(q / ta) : 1) + (yPara - y) * (tb > 0 ? suave((q - (total - tb)) / tb) : q >= total ? 1 : 0);
  const out: Array<[number, number, number]> = [[pontos[0]![0], yDe, pontos[0]![1]]];
  for (let i = 1; i < pontos.length; i++) {
    const a = s[i - 1]!;
    const b = s[i]!;
    const emPassagem = (ta > 0 && a < ta) || (tb > 0 && b > total - tb);
    const n = emPassagem ? Math.max(1, Math.ceil((b - a) / (PASSO_MM * 1.6))) : 1;
    for (let k = 1; k <= n; k++) {
      const q = a + ((b - a) * k) / n;
      const u = b > a ? (q - a) / (b - a) : 1;
      out.push([
        pontos[i - 1]![0] + (pontos[i]![0] - pontos[i - 1]![0]) * u,
        i === pontos.length - 1 && k === n ? yPara : fundo(q),
        pontos[i - 1]![1] + (pontos[i]![1] - pontos[i - 1]![1]) * u,
      ]);
    }
  }
  return out;
}

/** Fração do vão mínimo abaixo da qual dois condutores contam como um dentro do outro. */
const FOLGA_ACEITA = 0.6;
/** Teto de comparações da segunda passada: um emaranhado sem solução não pode travar a edição. */
const TETO_DE_COMPARACOES = 60e6;

/**
 * Segunda passada, sobre o desenho no espaço: a escolha de camada não vê as passagens entre o borne e a camada. Quem
 * ainda entra em outro condutor ali tenta outras profundidades e fica com a que menos entra.
 */
export function reacomodarNoEspaco(fios: readonly FioNaProfundidade[], y: readonly number[], yMaximo = Y_MAXIMO): number[] {
  const yMax = Math.max(Y_MINIMO, Math.min(Y_MAXIMO, yMaximo));
  const out = [...y];
  type P3 = [number, number, number];
  const amostras = (i: number, yi: number): P3[] => {
    const f = fios[i]!;
    const linha = darProfundidade(f.pontos, f.yDe, f.yPara, yi, f.diametro);
    const pontas = [f.pontos[0]!, f.pontos[f.pontos.length - 1]!];
    const saida: P3[] = [];
    for (let k = 0; k + 1 < linha.length; k++) {
      const a = linha[k]!;
      const b = linha[k + 1]!;
      const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) / PASSO_MM));
      for (let s = 0; s < n; s++) {
        const t = (s + 0.5) / n;
        const q: P3 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
        if (!pontas.some((p) => Math.hypot(p[0] - q[0], p[1] - q[2]) < PERTO_DA_PONTA_MM)) saida.push(q);
      }
    }
    return saida;
  };
  const nuvens = fios.map((_, i) => amostras(i, out[i]!));
  const chave = (x: number, z: number): number => (Math.floor(x / CELULA_MM) + 4096) * 8192 + Math.floor(z / CELULA_MM) + 4096;
  // Trocar a profundidade não muda a célula: a lista de quem passa em cada uma continua valendo.
  const donos = new Map<number, Set<number>>();
  nuvens.forEach((nuvem, i) => {
    for (const q of nuvem) {
      const c = chave(q[0], q[2]);
      (donos.get(c) ?? donos.set(c, new Set()).get(c)!).add(i);
    }
  });
  const vizinhos = fios.map((f, i) => {
    const s = new Set<number>();
    for (const q of nuvens[i]!) for (let di = -1; di <= 1; di++) for (let dk = -1; dk <= 1; dk++) for (const j of donos.get(chave(q[0] + di * CELULA_MM, q[2] + dk * CELULA_MM)) ?? []) s.add(j);
    s.delete(i);
    const meus = [f.terminalDe, f.terminalPara];
    return [...s].filter((j) => !meus.includes(fios[j]!.terminalDe) && !meus.includes(fios[j]!.terminalPara));
  });
  let comparacoes = 0;
  const choque = (i: number, nuvem: readonly P3[], teto: number): number => {
    let n = 0;
    for (const j of vizinhos[i]!) {
      const lim = ((fios[i]!.diametro + fios[j]!.diametro) / 2) * FOLGA_ACEITA;
      const outra = nuvens[j]!;
      comparacoes += nuvem.length * outra.length;
      for (const q of nuvem) {
        for (const w of outra) {
          if (Math.abs(w[0] - q[0]) < lim && Math.abs(w[2] - q[2]) < lim && Math.abs(w[1] - q[1]) < lim && Math.hypot(w[0] - q[0], w[1] - q[1], w[2] - q[2]) < lim) { n += 1; break; }
        }
        if (n >= teto) return n;
      }
    }
    return n;
  };
  for (let passada = 0; passada < 2; passada++) {
    for (let i = 0; i < fios.length && comparacoes < TETO_DE_COMPARACOES; i++) {
      let menor = choque(i, nuvens[i]!, Infinity);
      if (menor < 2) continue;
      for (let c = Y_MINIMO; c <= yMax && menor > 0 && comparacoes < TETO_DE_COMPARACOES; c += 4) {
        const nuvem = amostras(i, c);
        const n = choque(i, nuvem, menor);
        if (n < menor) { menor = n; out[i] = c; nuvens[i] = nuvem; }
      }
    }
  }
  return out;
}
