import type { Vec2 } from '@hestia/geom';
import type { V3 } from './rotaPorTuboBase.ts';

/*
 * Perfil de cota de um eletroduto dentro da laje: corre na cota dada e, onde cruzaria (ou correria por cima de) outro eletroduto ou
 * uma caixa, desvia para cima ou para baixo, sempre dentro da faixa estrutural, com rampas suaves. Função pura, cotas absolutas.
 */

export interface Obstaculo {
  a: V3;
  b: V3;
  raio: number;
  /** Meia altura quando difere do raio (caixa baixa e larga). */
  alturaMeia?: number;
}

export interface PerfilNaLaje {
  /** Cota em que o trecho começa e termina (porta ou topo da subida). */
  inicio: number;
  fim: number;
  cota: number;
  zMin: number;
  zMax: number;
  raio: number;
  /** Raio de curvatura do tubo: a rampa de entrada tem de comportar as curvas. */
  curva?: number;
}

const PASSO_M = 0.02;
const FOLGA_M = 0.002;
/** Comprimento em planta de cada rampa de desvio. */
const RAMPA_M = 0.14;
/** Perto das pontas os eletrodutos se juntam na mesma caixa: ali não há desvio. */
const PONTA_M = 0.14;

function distanciaAoSegmento(q: Vec2, o: Obstaculo): { d: number; z: number } {
  const dx = o.b[0] - o.a[0];
  const dy = o.b[1] - o.a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 < 1e-9 ? 0 : Math.max(0, Math.min(1, ((q.x - o.a[0]) * dx + (q.y - o.a[1]) * dy) / l2));
  // Trecho a prumo: em planta é um ponto e ocupa toda a faixa de cota dele.
  return { d: Math.hypot(q.x - o.a[0] - dx * t, q.y - o.a[1] - dy * t), z: o.a[2] + (o.b[2] - o.a[2]) * t };
}

/** Cotas proibidas para o eixo sobre o ponto `q`. */
function proibidas(q: Vec2, raio: number, obst: readonly Obstaculo[]): [number, number][] {
  const out: [number, number][] = [];
  for (const o of obst) {
    const { d, z } = distanciaAoSegmento(q, o);
    if (d >= raio + o.raio + FOLGA_M) continue;
    const meia = raio + (o.alturaMeia ?? o.raio) + FOLGA_M;
    const aPrumo = Math.hypot(o.b[0] - o.a[0], o.b[1] - o.a[1]) < 0.005 && Math.abs(o.b[2] - o.a[2]) > 0.01;
    if (aPrumo) out.push([Math.min(o.a[2], o.b[2]) - meia, Math.max(o.a[2], o.b[2]) + meia]);
    else out.push([z - meia, z + meia]);
  }
  return out;
}

const livre = (z: number, faixas: readonly [number, number][]): boolean => faixas.every(([a, b]) => z <= a + 1e-6 || z >= b - 1e-6);

/** Cota livre mais próxima da preferida dentro da laje; sem nenhuma, a preferida (o conflito fica para quem confere). */
function escolherCota(faixas: readonly [number, number][], p: PerfilNaLaje): number {
  const candidatas = [p.cota, p.zMin, p.zMax, ...faixas.flat()].filter((z) => z >= p.zMin - 1e-6 && z <= p.zMax + 1e-6 && livre(z, faixas));
  candidatas.sort((x, y) => Math.abs(x - p.cota) - Math.abs(y - p.cota));
  return candidatas[0] ?? p.cota;
}

/** Deslocamentos laterais (m) tentados para não correr por cima de um eletroduto paralelo. */
const LADOS_M = [0.045, -0.045, 0.09, -0.09, 0.135, -0.135];
/** Comprimento em planta da transição suave para o lado. */
const TRANSICAO_M = 0.25;

/** Trecho `a`→`b` corre junto de outro na mesma cota por mais de 30 cm. */
function emCima(a: Vec2, b: Vec2, obst: readonly Obstaculo[], raio: number, cota: number): boolean {
  const l = Math.hypot(b.x - a.x, b.y - a.y);
  return obst.some((o) => {
    if (Math.abs((o.a[2] + o.b[2]) / 2 - cota) > raio + o.raio) return false;
    let junto = 0;
    for (let s = 0; s <= l; s += 0.05) {
      const { d } = distanciaAoSegmento({ x: a.x + ((b.x - a.x) * s) / l, y: a.y + ((b.y - a.y) * s) / l }, o);
      if (d < raio + o.raio + FOLGA_M) junto += 0.05;
    }
    return junto > 0.3;
  });
}

/** Desloca para o lado os trechos da planta que correriam sobre um eletroduto paralelo; só onde a placa permite. */
export function afastarParalelos(
  plano: readonly Vec2[],
  obst: readonly Obstaculo[],
  raio: number,
  cota: number,
  cabe: (a: Vec2, b: Vec2) => boolean,
): Vec2[] {
  const out: Vec2[] = [plano[0]!];
  for (let i = 1; i < plano.length; i++) {
    const a = plano[i - 1]!;
    const b = plano[i]!;
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    if (l > 2 * TRANSICAO_M + 0.3 && emCima(a, b, obst, raio, cota)) {
      const [ux, uy] = [(b.x - a.x) / l, (b.y - a.y) / l];
      for (const d of LADOS_M) {
        const c = { x: a.x + ux * TRANSICAO_M - uy * d, y: a.y + uy * TRANSICAO_M + ux * d };
        const e = { x: b.x - ux * TRANSICAO_M - uy * d, y: b.y - uy * TRANSICAO_M + ux * d };
        if (emCima(c, e, obst, raio, cota) || !cabe(c, e)) continue;
        out.push(c, e);
        break;
      }
    }
    out.push(b);
  }
  return out;
}

/** Aplica o perfil de cota à polilinha em planta. */
export function desviarNaLaje(plano: readonly Vec2[], p: PerfilNaLaje, obst: readonly Obstaculo[]): V3[] {
  const acum = [0];
  for (let i = 1; i < plano.length; i++) acum.push(acum[i - 1]! + Math.hypot(plano[i]!.x - plano[i - 1]!.x, plano[i]!.y - plano[i - 1]!.y));
  const total = acum[acum.length - 1]!;
  const em = (s: number): Vec2 => {
    let i = 1;
    while (i < plano.length - 1 && acum[i]! < s) i++;
    const l = acum[i]! - acum[i - 1]! || 1;
    const t = Math.max(0, Math.min(1, (s - acum[i - 1]!) / l));
    return { x: plano[i - 1]!.x + (plano[i]!.x - plano[i - 1]!.x) * t, y: plano[i - 1]!.y + (plano[i]!.y - plano[i - 1]!.y) * t };
  };
  // Onde a cota corrente bate em algo; conflitos próximos viram um desvio só.
  const conflitos: { s0: number; s1: number; faixas: [number, number][] }[] = [];
  for (let s = PONTA_M; s <= total - PONTA_M; s += PASSO_M) {
    const faixas = proibidas(em(s), p.raio, obst);
    if (livre(p.cota, faixas)) continue;
    const ult = conflitos[conflitos.length - 1];
    if (ult && s - ult.s1 < 2 * RAMPA_M + 0.04) {
      ult.s1 = s;
      ult.faixas.push(...faixas);
    } else conflitos.push({ s0: s, s1: s, faixas: [...faixas] });
  }
  const perfil: [number, number][] = [[0, p.inicio]];
  // Da cota de entrada à de cruzeiro numa rampa (quando há comprimento para isso).
  const rampaDe = Math.min(Math.max(RAMPA_M * 1.5, 2 * (p.curva ?? 0)), total / 3);
  if (Math.abs(p.inicio - p.cota) > 1e-4) perfil.push([rampaDe, p.cota]);
  for (const c of conflitos) {
    const z = escolherCota(c.faixas, p);
    if (Math.abs(z - p.cota) < 1e-4) continue;
    const [a, b] = [Math.max(0.05, c.s0 - 0.02), Math.min(total - 0.05, c.s1 + 0.02)];
    perfil.push([Math.max(0.03, a - RAMPA_M), p.cota], [a, z], [Math.max(a + 0.01, b), z], [Math.min(total - 0.03, b + RAMPA_M), p.cota]);
  }
  if (Math.abs(p.fim - p.cota) > 1e-4) perfil.push([total - rampaDe, p.cota]);
  perfil.push([total, p.fim]);
  const nos = perfil
    .filter(([s], i) => i === 0 || i === perfil.length - 1 || (s > 0.02 && s < total - 0.02))
    .sort((x, y) => x[0] - y[0])
    .filter(([s], i, v) => i === 0 || s - v[i - 1]![0] > 0.03 || i === v.length - 1);
  const zEm = (s: number): number => {
    let i = 1;
    while (i < nos.length - 1 && nos[i]![0] < s) i++;
    const [s0, z0] = nos[i - 1]!;
    const [s1, z1] = nos[i]!;
    return s1 - s0 < 1e-9 ? z1 : z0 + (z1 - z0) * Math.max(0, Math.min(1, (s - s0) / (s1 - s0)));
  };
  const todos = [...nos.map(([s]) => s), ...acum].sort((a, b) => a - b).filter((s, i, v) => i === 0 || s - v[i - 1]! > 0.03 || s === total);
  return todos.map((s): V3 => {
    const q = em(s);
    return [q.x, q.y, zEm(s)];
  });
}
