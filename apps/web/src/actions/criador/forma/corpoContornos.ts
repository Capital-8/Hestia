/**
 * Corpo pelos contornos: topo e base vistos de lado, meia largura vista de cima e a forma da seção vista de frente.
 * Seções montadas ao longo do comprimento (y), simétricas em x, sem interseção de volumes (que deixaria quinas).
 */

import { ActionError } from '@hestia/action-api';
import { reamostrar, comprimento } from './curva.ts';
import { monotona, type No } from './interpolar.ts';
import type { V2, V3 } from './linear.ts';
import type { Triangulos } from './malha3d.ts';

/** Meia seção de baixo-centro a topo-centro; u em [0,1] (meia largura), v em [0,1] (altura). */
export interface Secao {
  y?: number;
  pontos: number[][];
}

export interface Arco {
  /** Centro e raio do recorte de baixo (caixa de roda, vão sob o móvel), vistos de lado. */
  y: number;
  z: number;
  raio: number;
  /** Só a partir desta distância do plano médio (mm). */
  desde: number;
}

export interface Contornos {
  /** Perfil de cima visto de lado. */
  topo: No[];
  /** Perfil de baixo visto de lado. */
  base: No[];
  meiaLargura: No[];
  secoes: Secao[];
  /** Arredondamento da seção padrão (0 = caixa, 1 = elipse). */
  arredondamento: number;
  centroX: number;
  arredondarFrente: number;
  arredondarFundo: number;
  arcos: Arco[];
  /** Passo entre seções (mm) e pontos da meia seção. */
  passo?: number;
  pontosSecao: number;
}

export function secaoPadrao(arredondamento: number, n = 48): number[][] {
  const e = 2 + (1 - Math.max(0, Math.min(1, arredondamento))) * 10;
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = -Math.PI / 2 + (Math.PI * i) / n;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    return [Math.abs(c) ** (2 / e), (1 + Math.sign(s) * Math.abs(s) ** (2 / e)) / 2];
  });
}

/**
 * Contorno inteiro que cada linha horizontal atravessa só duas vezes (braço, almofada de encosto): a meia seção é a
 * metade da largura em cada altura. Um traçado torto ou inclinado na foto não vira ponta nem perde largura na base.
 */
function porLarguras(volta: number[][]): number[][] | null {
  const n = volta.length;
  const alturas = volta.map((p) => p[1]!);
  const [z0, z1] = [Math.min(...alturas), Math.max(...alturas)];
  const meias: number[][] = [];
  for (let k = 0; k <= 40; k++) {
    const z = z0 + (z1 - z0) * (0.004 + 0.992 * (0.5 - 0.5 * Math.cos((Math.PI * k) / 40)));
    const xs = volta.flatMap((a, i) => {
      const b = volta[(i + 1) % n]!;
      return a[1]! > z !== b[1]! > z ? [a[0]! + ((b[0]! - a[0]!) * (z - a[1]!)) / (b[1]! - a[1]!)] : [];
    });
    if (xs.length !== 2) return null;
    meias.push([Math.abs(xs[0]! - xs[1]!) / 2, z, 0]);
  }
  const maior = Math.max(...meias.map((p) => p[0]!));
  if (!(maior > 0)) return null;
  const meia = meias.map((p) => [p[0]! / maior, p[1]!, 0]);
  return [[0, z0, 0], [meia[0]![0]!, z0, 1], ...meia, [meia[meia.length - 1]![0]!, z1, 1], [0, z1, 0]];
}

/**
 * Metade direita de um contorno inteiro, na ordem em que ele anda (ordenar por ângulo desmontava seção côncava, como a
 * de uma concha com assento entre dois braços). Corta em x = 0 e fica com o maior trecho.
 */
function metadeDireita(volta: number[][]): number[][] {
  const trechos: number[][][] = [];
  let atual: number[][] = [];
  const n = volta.length;
  const inicio = Math.max(0, volta.findIndex((p) => p[0]! < 0));
  for (let k = 0; k <= n; k++) {
    const [a, b] = [volta[(inicio + k) % n]!, volta[(inicio + k + 1) % n]!];
    if (k === n) break;
    if (a[0]! >= 0) atual.push(a);
    if (a[0]! >= 0 !== b[0]! >= 0) {
      const t = a[0]! / (a[0]! - b[0]!);
      atual.push([0, a[1]! + (b[1]! - a[1]!) * t, 0]);
      if (a[0]! >= 0) {
        trechos.push(atual);
        atual = [];
      }
    }
  }
  const limpo = (l: number[][]): number[][] => l.filter((p, i) => i === 0 || Math.hypot(p[0]! - l[i - 1]![0]!, p[1]! - l[i - 1]![1]!) > 1e-6);
  return limpo(trechos.sort((a, b) => comprimento(b.map((p) => p.slice(0, 2))) - comprimento(a.map((p) => p.slice(0, 2))))[0] ?? volta);
}

/** Normaliza a seção dada (aceita contorno inteiro ou só a metade direita) e a divide em `m` trechos, guardando as quinas. */
function normalizar(pontos: number[][], m: number, quinas: number[] | null, centroX: number): { p: V2[]; quinas: number[] } {
  if (pontos.length < 3) throw new ActionError('invalid_params', 'cada seção precisa de ao menos 3 pontos [x, z]');
  const xs = pontos.map((p) => p[0]!);
  const zs = pontos.map((p) => p[1]!);
  // Contorno inteiro: passa dos dois lados do zero (medidas relativas) ou do plano médio do corpo (curva traçada).
  const cruza = (v: number): boolean => Math.min(...xs) < v - 1 && Math.max(...xs) > v + 1;
  const sobreZero = Math.min(...xs) < -1e-6 && Math.max(...xs) > 1e-6;
  const inteiro = sobreZero || cruza(centroX);
  // Contorno inteiro espelha no PRÓPRIO meio: no eixo do corpo, um traçado deslocado virava dois picos (coração).
  const cx = inteiro ? (Math.min(...xs) + Math.max(...xs)) / 2 : Math.min(0, Math.min(...xs));
  const [z0, z1] = [Math.min(...zs), Math.max(...zs)];
  const w = Math.max(...xs) - cx;
  if (!(w > 0 && z1 > z0)) throw new ActionError('invalid_params', 'seção sem largura ou sem altura');
  let lado = pontos.map((p) => [(p[0]! - cx) / w, (p[1]! - z0) / (z1 - z0), p[2] ?? 0]);
  if (inteiro) lado = porLarguras(lado) ?? metadeDireita(lado);
  if (lado[0]![1]! > lado[lado.length - 1]![1]!) lado.reverse();
  if (lado[0]![0]! > 0.02) lado.unshift([0, lado[0]![1]!, 0]);
  if (lado[lado.length - 1]![0]! > 0.02) lado.push([0, lado[lado.length - 1]![1]!, 0]);
  const marcadas = lado.flatMap((p, i) => (p[2] === 1 && i > 0 && i < lado.length - 1 ? [i] : []));
  const cortes = [0, ...marcadas, lado.length - 1];
  const total = comprimento(lado.map((p) => p.slice(0, 2)));
  const trechos = cortes.slice(1).map((fim, k) => lado.slice(cortes[k]!, fim + 1).map((p) => p.slice(0, 2)));
  // Todas as seções usam a mesma contagem por trecho quando têm o mesmo número de quinas.
  const indices = quinas && quinas.length === marcadas.length ? quinas : trechos.slice(0, -1).reduce<number[]>((l, t) => [...l, (l[l.length - 1] ?? 0) + Math.max(1, Math.round((comprimento(t) / total) * m))], []);
  const limites = [0, ...indices, m];
  const p: V2[] = [];
  trechos.forEach((t, k) => {
    const n = Math.max(1, limites[k + 1]! - limites[k]!);
    p.push(...(reamostrar(t, n + 1).slice(k === 0 ? 0 : 1) as V2[]));
  });
  return { p: p.slice(0, m + 1), quinas: indices };
}

export interface Superficie extends Triangulos {
  estacoes: number[];
}

/** Onde pôr as seções: pontas adensadas, mais cada quina dos contornos e as bordas dos arcos. */
function estacoes(c: Contornos, y0: number, y1: number): number[] {
  const L = y1 - y0;
  const n = Math.max(8, Math.min(160, Math.round(L / (c.passo ?? L / 50))));
  const base = Array.from({ length: n + 1 }, (_, i) => y0 + L * (0.6 * (i / n) + 0.4 * (0.5 - 0.5 * Math.cos((Math.PI * i) / n))));
  const fixas = [
    ...[c.topo, c.base, c.meiaLargura].flatMap((l) => l.filter((q) => q.quina).map((q) => q.y)),
    ...c.secoes.flatMap((s) => (s.y === undefined ? [] : [s.y])),
    ...c.arcos.flatMap((a) => Array.from({ length: 13 }, (_, i) => a.y - a.raio * Math.cos((Math.PI * i) / 12))),
    ...[[c.arredondarFrente, y0, 1], [c.arredondarFundo, y1, -1]].flatMap(([r, y, s]) => (r! > 0 ? [0.03, 0.1, 0.22, 0.4, 0.65, 1].map((k) => y! + s! * r! * k) : [])),
  ].filter((y) => y > y0 && y < y1);
  const folga = Math.min(3, L / (n * 4));
  const todas = [...base.filter((y, i) => i === 0 || i === n || fixas.every((f) => Math.abs(f - y) > L / n / 3)), ...fixas].sort((a, b) => a - b);
  return todas.filter((y, i) => i === 0 || y - todas[i - 1]! > folga * 0.2);
}

export function gerarSuperficie(c: Contornos): Superficie {
  for (const [nome, l] of [['topo', c.topo], ['base', c.base], ['meiaLargura', c.meiaLargura]] as const) {
    if (l.length < 2) throw new ActionError('invalid_params', `"${nome}" precisa de ao menos 2 pontos ao longo do comprimento (y)`);
  }
  const faixa = (l: No[]): [number, number] => [Math.min(...l.map((q) => q.y)), Math.max(...l.map((q) => q.y))];
  const faixas = [faixa(c.topo), faixa(c.base), faixa(c.meiaLargura)];
  const y0 = Math.max(...faixas.map((f) => f[0]));
  const y1 = Math.min(...faixas.map((f) => f[1]));
  if (!(y1 - y0 > 10)) throw new ActionError('invalid_params', `topo, base e meiaLargura precisam cobrir o mesmo trecho em y (faixas: ${faixas.map((f) => f.map(Math.round).join('..')).join(', ')})`);
  const [topo, base, meia] = [monotona(c.topo), monotona(c.base), monotona(c.meiaLargura)];
  const M = Math.max(8, Math.min(48, Math.round(c.pontosSecao)));
  const dadas = c.secoes.length ? c.secoes : [{ pontos: secaoPadrao(c.arredondamento) }];
  let quinas: number[] | null = null;
  const secoes = [...dadas].sort((a, b) => (a.y ?? 0) - (b.y ?? 0)).map((s) => {
    const r = normalizar(s.pontos, M, quinas, c.centroX);
    quinas ??= r.quinas;
    return { y: s.y ?? y0, p: r.p };
  });
  const forma = Array.from({ length: M + 1 }, (_, k) => [0, 1].map((d) => monotona(secoes.map((s) => ({ y: s.y, v: s.p[k]![d]! })))));

  const ys = estacoes(c, y0, y1);
  const anel = (y: number): V3[] => {
    let [zt, zb, w] = [topo(y), base(y), meia(y)];
    for (const [r, d] of [[c.arredondarFrente, y - y0], [c.arredondarFundo, y1 - y]]) {
      if (r! > 0 && d! < r!) {
        const recuo = r! - Math.sqrt(Math.max(0, r! * r! - (r! - d!) ** 2));
        w -= recuo;
        zt -= recuo;
        zb += recuo;
      }
    }
    w = Math.max(2, w);
    if (zt - zb < 4) [zt, zb] = [(zt + zb) / 2 + 2, (zt + zb) / 2 - 2];
    const meio: V3[] = forma.map(([fu, fv]) => {
      const u = Math.max(0, fu!(y));
      let z = zb + Math.max(0, Math.min(1, fv!(y))) * (zt - zb);
      for (const a of c.arcos) {
        const dy = y - a.y;
        if (u * w >= a.desde && Math.abs(dy) < a.raio) z = Math.max(z, Math.min(zt - 2, a.z + Math.sqrt(a.raio ** 2 - dy * dy)));
      }
      return [u * w, y, z];
    });
    meio[0]![0] = 0;
    meio[M]![0] = 0;
    const direita = meio.map((p): V3 => [c.centroX + p[0], p[1], p[2]]);
    const esquerda = meio.slice(1, M).reverse().map((p): V3 => [c.centroX - p[0], p[1], p[2]]);
    return [...direita, ...esquerda];
  };

  const N = 2 * M;
  const p: V3[] = [];
  const t: [number, number, number][] = [];
  const aneis = ys.map((y) => anel(y));
  for (const a of aneis) p.push(...a);
  for (let j = 0; j + 1 < ys.length; j++) {
    for (let k = 0; k < N; k++) {
      const [a, b, d, e] = [j * N + k, (j + 1) * N + k, (j + 1) * N + ((k + 1) % N), j * N + ((k + 1) % N)];
      // Diagonal espelhada de um lado para o outro, para a malha sair simétrica.
      if (k < M) t.push([a, b, d], [a, d, e]);
      else t.push([a, b, e], [b, d, e]);
    }
  }
  for (const [j, inverter] of [[0, false], [ys.length - 1, true]] as const) tampar(p, t, j * N, aneis[j]!, inverter);
  return { p, t, estacoes: ys };
}

/**
 * Fecha uma ponta. Seção que o centro "enxerga" inteira: anéis concêntricos (malha regular para os recortes). Côncava
 * (assento entre braços): recorte de orelhas, senão a tampa atravessaria o vão.
 */
function tampar(p: V3[], t: [number, number, number][], inicio: number, borda: V3[], inverter: boolean): void {
  const N = borda.length;
  const centro = [0, 1, 2].map((d) => borda.reduce((s, q) => s + q[d]!, 0) / N) as V3;
  const giro = (a: V3, b: V3, c: V3): number => (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]);
  const sentido = Math.sign(borda.reduce((s, q, k) => s + giro(centro, q, borda[(k + 1) % N]!), 0)) || 1;
  const tri = (a: number, b: number, d: number): void => void t.push(inverter ? [a, d, b] : [a, b, d]);
  let fora = Array.from({ length: N }, (_, k) => inicio + k);
  if (borda.every((q, k) => giro(centro, q, borda[(k + 1) % N]!) * sentido > -1e-6)) {
    for (const f of [0.75, 0.5, 0.25]) {
      const dentro = borda.map((q) => p.push([0, 1, 2].map((d) => centro[d]! + (q[d]! - centro[d]!) * f) as V3) - 1);
      for (let k = 0; k < N; k++) {
        const s = (k + 1) % N;
        tri(fora[k]!, fora[s]!, dentro[s]!);
        tri(fora[k]!, dentro[s]!, dentro[k]!);
      }
      fora = dentro;
    }
    const meio = p.push(centro) - 1;
    for (let k = 0; k < N; k++) tri(fora[k]!, fora[(k + 1) % N]!, meio);
    return;
  }
  const orelha = (i: number): boolean => {
    const [a, b, c] = [fora[(i - 1 + fora.length) % fora.length]!, fora[i]!, fora[(i + 1) % fora.length]!];
    if (giro(p[a]!, p[b]!, p[c]!) * sentido <= 1e-6) return false;
    return !fora.some((v) => v !== a && v !== b && v !== c && [[a, b], [b, c], [c, a]].every(([x, y]) => giro(p[x!]!, p[y!]!, p[v]!) * sentido > 1e-6));
  };
  while (fora.length > 3) {
    let i = fora.findIndex((_, k) => orelha(k));
    if (i < 0) i = 0;
    tri(fora[(i - 1 + fora.length) % fora.length]!, fora[i]!, fora[(i + 1) % fora.length]!);
    fora = fora.filter((_, k) => k !== i);
  }
  tri(fora[0]!, fora[1]!, fora[2]!);
}
