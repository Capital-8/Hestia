import type { Vec2 } from '@hestia/geom';
import { alcanceNaUniao, discoNaUniao, noContorno, type VigaDeArranque } from './pilarArranqueViga.ts';

/**
 * Arranque em L reto do pilar que nasce em viga: a barra nasce na viga já na posição do traspasse, encostada por dentro
 * na barra do pilar, com uma dobra só (peça plana: todas iguais em qualquer giro). Aqui se escolhe o lado interno e a
 * direção do gancho de cada barra sem passar por dentro de barra das vigas, do pilar ou de outro arranque.
 */
type P3 = [number, number, number];

export interface BarraDoPilarNaViga {
  /** Posição do eixo da barra longitudinal, em planta (mundo). */
  eixo: Vec2;
  /** Lados internos possíveis para o arranque, em planta (mundo, m), na ordem de preferência. */
  lados: Vec2[];
  dBar: number;
  cobrimento: number;
  raioDobra: number;
  gancho: number;
  /** Direção radial (do centro do pilar para a barra), ou nula na barra central. */
  radial: Vec2;
}

export interface Obstaculo {
  pontos: readonly P3[];
  raio: number;
  /** Peso da invasão na escolha (estribo do próprio pilar pesa pouco: a barra é amarrada junto). */
  peso: number;
}

export interface ArranqueReto {
  inicio: Vec2;
  direcao: Vec2;
  zPe: number;
  gancho: number;
}

export interface SemConcreto {
  semConcreto: true;
}

const sub = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: P3, b: P3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const lim = (v: number): number => Math.max(0, Math.min(1, v));

/** Menor distância entre dois segmentos. */
export function distanciaSegmentos(p1: P3, q1: P3, p2: P3, q2: P3): number {
  const d1 = sub(q1, p1);
  const d2 = sub(q2, p2);
  const r = sub(p1, p2);
  const a = dot(d1, d1);
  const e = dot(d2, d2);
  const f = dot(d2, r);
  let s = 0;
  let t = 0;
  if (a <= 1e-12) t = lim(f / (e || 1));
  else {
    const c = dot(d1, r);
    if (e <= 1e-12) s = lim(-c / a);
    else {
      const b = dot(d1, d2);
      const den = a * e - b * b;
      s = den > 1e-12 ? lim((b * f - c * e) / den) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = lim(-c / a);
      } else if (t > 1) {
        t = 1;
        s = lim((b - c) / a);
      }
    }
  }
  return Math.hypot(r[0] + d1[0] * s - d2[0] * t, r[1] + d1[1] * s - d2[1] * t, r[2] + d1[2] * s - d2[2] * t);
}

/** Polilinha aproximada da peça (ponta do gancho, dobra, fuste até o topo). */
function peca(inicio: Vec2, dir: Vec2, zPe: number, zTopo: number, Rb: number, gancho: number): P3[] {
  const em = (d: number, z: number): P3 => [inicio.x + dir.x * d, inicio.y + dir.y * d, z];
  const out: P3[] = [em(Rb + gancho, zPe)];
  for (let k = 0; k <= 4; k++) {
    const a = (k / 4) * (Math.PI / 2);
    out.push(em(Rb - Rb * Math.sin(a), zPe + Rb - Rb * Math.cos(a)));
  }
  out.push(em(0, zTopo));
  return out;
}

/** Quanto a peça entra nos obstáculos (soma, por obstáculo, da maior invasão vezes o peso). */
function invasao(pts: readonly P3[], raio: number, obstaculos: readonly Obstaculo[]): number {
  let total = 0;
  for (const o of obstaculos) {
    const min = raio + o.raio - 0.0005;
    let pior = 0;
    for (let i = 1; i < pts.length; i++) {
      for (let k = 1; k < o.pontos.length; k++) {
        const d = distanciaSegmentos(pts[i - 1]!, pts[i]!, o.pontos[k - 1]!, o.pontos[k]!);
        if (d < min) pior = Math.max(pior, min - d);
      }
    }
    total += pior * o.peso;
  }
  return total;
}

/** Só os obstáculos que passam perto do pilar (os demais nunca tocam o arranque). */
export function obstaculosPerto(obstaculos: readonly Obstaculo[], centro: Vec2, alcance: number): Obstaculo[] {
  const perto = (a: P3, b: P3): boolean =>
    Math.min(a[0], b[0]) <= centro.x + alcance && Math.max(a[0], b[0]) >= centro.x - alcance &&
    Math.min(a[1], b[1]) <= centro.y + alcance && Math.max(a[1], b[1]) >= centro.y - alcance;
  return obstaculos.flatMap((o) => (o.pontos.some((p, i) => i > 0 && perto(o.pontos[i - 1]!, p)) ? [o] : []));
}

interface Opcao {
  inicio: Vec2;
  dir: Vec2;
  gancho: number;
}

function opcoesDe(barra: BarraDoPilarNaViga, vigas: readonly VigaDeArranque[], margem: number): Opcao[] {
  const sob = vigas.filter((v) => noContorno(barra.eixo, v.poly));
  if (sob.length === 0 || !discoNaUniao(barra.eixo, margem, vigas)) return [];
  const dirs: Vec2[] = [];
  if (Math.hypot(barra.radial.x, barra.radial.y) > 0.5) dirs.push(barra.radial);
  for (const { u, n } of sob) dirs.push(u, { x: -u.x, y: -u.y }, n, { x: -n.x, y: -n.y });
  const fora = (d: Vec2): number => d.x * barra.radial.x + d.y * barra.radial.y;
  const inteiro = barra.raioDobra + barra.gancho;
  const todas: Array<Opcao & { alcance: number; lado: number }> = [];
  barra.lados.forEach((l, lado) => {
    const inicio = { x: barra.eixo.x + l.x, y: barra.eixo.y + l.y };
    if (!discoNaUniao(inicio, margem, vigas)) return;
    for (const dir of dirs) {
      const alcance = alcanceNaUniao(inicio, dir, vigas, margem, inteiro + 0.05);
      if (alcance >= barra.raioDobra + 1e-3) todas.push({ inicio, dir, alcance, lado, gancho: Math.min(barra.gancho, alcance - barra.raioDobra) });
    }
  });
  // Gancho inteiro primeiro; depois o lado preferido; depois o gancho que abre para fora do pilar.
  return todas.sort((a, b) => Math.min(b.alcance, inteiro) - Math.min(a.alcance, inteiro) || a.lado - b.lado || fora(b.dir) - fora(a.dir));
}

/**
 * Escolhe lado, gancho e cota do pé de cada barra. A mais apertada é colocada primeiro; a que ainda invadir algo sobe
 * um diâmetro (até quatro) e, sem posição livre, fica com a que invade menos.
 */
export function arranquesRetos(
  barras: readonly BarraDoPilarNaViga[],
  vigas: readonly VigaDeArranque[],
  obstaculos: readonly Obstaculo[],
  zTraspasse: (barra: BarraDoPilarNaViga) => number,
): Array<ArranqueReto | SemConcreto> {
  const dados = barras.map((barra) => {
    const margem = Math.max(barra.cobrimento, ...vigas.map((v) => v.cobrimento)) + barra.dBar / 2;
    const opcoes = opcoesDe(barra, vigas, margem);
    const sob = vigas.filter((v) => noContorno(barra.eixo, v.poly));
    const zPe = Math.max(...sob.map((v) => v.z0 + v.profundidadeBaixo)) + barra.dBar / 2;
    const zTopo = zTraspasse(barra);
    const inteiras = opcoes.filter((o) => o.gancho >= barra.gancho - 1e-6);
    const usaveis = inteiras.length > 0 ? inteiras : opcoes;
    const livres = usaveis.filter((o) => invasao(peca(o.inicio, o.dir, zPe, zTopo, barra.raioDobra, o.gancho), barra.dBar / 2, obstaculos) === 0).length;
    return { barra, usaveis, zPe, zTopo, livres };
  });
  const colocar = (ordem: readonly number[]): { out: Array<ArranqueReto | SemConcreto>; custos: number[]; total: number } => {
    const out: Array<ArranqueReto | SemConcreto> = barras.map(() => ({ semConcreto: true }));
    const custos = barras.map(() => 0);
    const colocados: Obstaculo[] = [];
    for (const i of ordem) {
      const { barra, usaveis, zPe, zTopo } = dados[i]!;
      let melhor: { o: Opcao; z: number; custo: number; pts: P3[] } | null = null;
      for (let k = 0; k <= 4 && !(melhor && melhor.custo === 0); k++) {
        const z = zPe + k * barra.dBar;
        for (const o of usaveis) {
          const pts = peca(o.inicio, o.dir, z, zTopo, barra.raioDobra, o.gancho);
          // Outro arranque nunca pode ser atravessado: pesa muito mais que o resto.
          const custo = invasao(pts, barra.dBar / 2, colocados) * 1000 + invasao(pts, barra.dBar / 2, obstaculos);
          if (!melhor || custo < melhor.custo - 1e-9) melhor = { o, z, custo, pts };
          if (custo === 0) break;
        }
      }
      if (!melhor) continue;
      custos[i] = melhor.custo;
      colocados.push({ pontos: melhor.pts, raio: barra.dBar / 2, peso: 1 });
      out[i] = { inicio: melhor.o.inicio, direcao: melhor.o.dir, zPe: melhor.z, gancho: melhor.o.gancho };
    }
    return { out, custos, total: custos.reduce((a, v) => a + v, 0) };
  };
  let ordem = dados.map((_, i) => i).sort((a, b) => dados[a]!.livres - dados[b]!.livres || a - b);
  let melhor = colocar(ordem);
  // Quem ficou invadindo passa para a frente da fila e escolhe primeiro na tentativa seguinte.
  let atual = melhor;
  for (let n = 0; n < 2 * barras.length && melhor.total > 0; n++) {
    const pior = atual.custos.indexOf(Math.max(...atual.custos));
    ordem = [pior, ...ordem.filter((i) => i !== pior)];
    atual = colocar(ordem);
    if (atual.total < melhor.total - 1e-9) melhor = atual;
  }
  return melhor.out;
}
