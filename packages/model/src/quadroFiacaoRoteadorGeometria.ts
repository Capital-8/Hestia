import type { FileiraParaRotuloFiacao, OpcoesRoteamentoFiacao, PontoRoteavelFiacao, SegmentoRotaFiacao } from './quadroFiacaoRoteadorTipos.ts';
import type { FioRoteavelFiacao, RetExp, RotaFioFisico } from './quadroFiacaoRoteadorTipos.ts';
import { r3 } from './quadroFiacaoRoteadorTipos.ts';

/*
 * Geometria e utilidades puras do roteador da fiação do quadro (ficha elet-quadro-fiacao): intervalos livres, pistas,
 * simplificação de polilinhas, detecção de cruzamentos e fila de prioridade determinística.
 */

export function uniaoIntervalos(intervalos: Array<[number, number]>): Array<[number, number]> {
  const validos = intervalos.filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b >= a).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const out: Array<[number, number]> = [];
  for (const [a, b] of validos) {
    const ultimo = out[out.length - 1];
    if (ultimo && a <= ultimo[1] + 1e-7) ultimo[1] = Math.max(ultimo[1], b);
    else out.push([a, b]);
  }
  return out;
}

export function complemento(ocupados: Array<[number, number]>, min: number, max: number): Array<[number, number]> {
  const unidos = uniaoIntervalos(ocupados.map(([a, b]) => [Math.max(min, a), Math.min(max, b)] as [number, number]).filter(([a, b]) => b > a));
  const out: Array<[number, number]> = [];
  let cursor = min;
  for (const [a, b] of unidos) {
    if (a > cursor + 1e-6) out.push([cursor, a]);
    cursor = Math.max(cursor, b);
  }
  if (max > cursor + 1e-6) out.push([cursor, max]);
  return out;
}

export function rotuloCanalHorizontal(zCentro: number, fileiras: readonly FileiraParaRotuloFiacao[]): string {
  if (fileiras.length === 0) return 'canal horizontal';
  const ordenadas = [...fileiras].sort((a, b) => ((b.zMin + b.zMax) / 2) - ((a.zMin + a.zMax) / 2));
  let acima = 0;
  for (const f of ordenadas) {
    const centro = (f.zMin + f.zMax) / 2;
    if (centro > zCentro) acima += 1;
  }
  if (acima === 0) return `canal acima da fileira ${ordenadas[0]!.indice}`;
  if (acima >= ordenadas.length) return `canal abaixo da fileira ${ordenadas[ordenadas.length - 1]!.indice}`;
  const filaAcima = ordenadas[acima - 1]!.indice;
  const filaAbaixo = ordenadas[acima]!.indice;
  return `canal entre as fileiras ${Math.min(filaAcima, filaAbaixo)} e ${Math.max(filaAcima, filaAbaixo)}`;
}

export function rotuloCanalVertical(indice: number, total: number): string {
  if (indice === 0) return 'canal lateral esquerdo';
  if (indice === total - 1 && total > 1) return 'canal lateral direito';
  return `canal do vão vertical ${indice}`;
}

export function sugestaoDoCanal(rotulo: string): string {
  if (rotulo.includes('entre as fileiras') || rotulo.includes('acima da fileira')) return 'aumente o espaçamento dos trilhos (ou a altura da caixa)';
  if (rotulo.includes('abaixo da fileira')) return 'mude o barramento de lado ou aumente a altura da caixa';
  if (rotulo.includes('lateral') || rotulo.includes('vão')) return 'aumente a largura da caixa ou use mais um canal lateral';
  return 'aumente o espaço livre do canal ou distribua melhor os fios';
}

export function pontosComoMapa(pontos: OpcoesRoteamentoFiacao['pontos']): ReadonlyMap<string, PontoRoteavelFiacao> {
  if (pontos instanceof Map) return pontos;
  return new Map(Object.entries(pontos));
}

export function normalizarFuga(p: PontoRoteavelFiacao, A: number): { dx: number; dz: number } {
  let { dx, dz } = p.fuga;
  if (!Number.isFinite(dx)) dx = 0;
  if (!Number.isFinite(dz)) dz = 0;
  if (Math.abs(dx) < 1e-9 && Math.abs(dz) < 1e-9) dz = p.posicao[2] < A / 2 ? 1 : -1;
  const m = Math.max(Math.abs(dx), Math.abs(dz));
  return { dx: dx / m, dz: dz / m };
}

export function simplificarPlan(pontos: Array<[number, number]>): Array<[number, number]> {
  const limpos: Array<[number, number]> = [];
  for (const p of pontos) {
    const u = limpos[limpos.length - 1];
    if (u && Math.hypot(p[0] - u[0], p[1] - u[1]) < 1e-5) continue;
    limpos.push([p[0], p[1]]);
  }
  for (let i = 1; i < limpos.length - 1;) {
    const a = limpos[i - 1]!;
    const b = limpos[i]!;
    const c = limpos[i + 1]!;
    const abx = b[0] - a[0], abz = b[1] - a[1];
    const bcx = c[0] - b[0], bcz = c[1] - b[1];
    const cross = Math.abs(abx * bcz - abz * bcx);
    const dot = abx * bcx + abz * bcz;
    if (cross < 1e-5 && dot >= 0) limpos.splice(i, 1);
    else i += 1;
  }
  return limpos;
}

export function segmentosDe(plan: ReadonlyArray<[number, number]>): SegmentoRotaFiacao[] {
  const out: SegmentoRotaFiacao[] = [];
  for (let i = 0; i + 1 < plan.length; i++) {
    const a = plan[i]!;
    const b = plan[i + 1]!;
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-5) continue;
    out.push({ x1: a[0], z1: a[1], x2: b[0], z2: b[1] });
  }
  return out;
}

export function cruzamSegmentos(a: SegmentoRotaFiacao, b: SegmentoRotaFiacao): { x: number; z: number } | null {
  const aH = Math.abs(a.z1 - a.z2) < 1e-5;
  const bH = Math.abs(b.z1 - b.z2) < 1e-5;
  const aV = Math.abs(a.x1 - a.x2) < 1e-5;
  const bV = Math.abs(b.x1 - b.x2) < 1e-5;
  if (aH && bV) {
    const x = b.x1, z = a.z1;
    const ax0 = Math.min(a.x1, a.x2), ax1 = Math.max(a.x1, a.x2);
    const bz0 = Math.min(b.z1, b.z2), bz1 = Math.max(b.z1, b.z2);
    if (x >= ax0 - 1e-5 && x <= ax1 + 1e-5 && z >= bz0 - 1e-5 && z <= bz1 + 1e-5) return { x, z };
    return null;
  }
  if (aV && bH) return cruzamSegmentos(b, a);
  if (aH && bH && Math.abs(a.z1 - b.z1) < 1e-5) {
    const a0 = Math.min(a.x1, a.x2), a1 = Math.max(a.x1, a.x2);
    const b0 = Math.min(b.x1, b.x2), b1 = Math.max(b.x1, b.x2);
    const lo = Math.max(a0, b0), hi = Math.min(a1, b1);
    if (hi - lo > 1e-3) return { x: (lo + hi) / 2, z: a.z1 };
    return null;
  }
  if (aV && bV && Math.abs(a.x1 - b.x1) < 1e-5) {
    const a0 = Math.min(a.z1, a.z2), a1 = Math.max(a.z1, a.z2);
    const b0 = Math.min(b.z1, b.z2), b1 = Math.max(b.z1, b.z2);
    const lo = Math.max(a0, b0), hi = Math.min(a1, b1);
    if (hi - lo > 1e-3) return { x: a.x1, z: (lo + hi) / 2 };
    return null;
  }
  return null;
}

/** Segmento (axis-aligned) cruza o interior de um retângulo? */
export function segmentoCruzaRect(ax: number, az: number, bx: number, bz: number, r: RetExp, eps = 1e-4): boolean {
  const xmin = r.x0 + eps, xmax = r.x1 - eps;
  const zmin = r.z0 + eps, zmax = r.z1 - eps;
  if (xmax <= xmin || zmax <= zmin) return false;
  const dx = bx - ax;
  const dz = bz - az;
  let t0 = 0, t1 = 1;
  const p = [-dx, dx, -dz, dz];
  const q = [ax - xmin, xmax - ax, az - zmin, zmax - az];
  for (let i = 0; i < 4; i++) {
    if (Math.abs(p[i]!) < 1e-12) {
      if (q[i]! < 0) return false;
    } else {
      const t = q[i]! / p[i]!;
      if (p[i]! < 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t);
      if (t0 > t1) return false;
    }
  }
  return t1 - t0 > 1e-7;
}

export function pontoInteriorRect(x: number, z: number, r: RetExp, eps = 0.01): boolean {
  return x > r.x0 - eps && x < r.x1 + eps && z > r.z0 - eps && z < r.z1 + eps;
}

export function idxIntervalo(intervalos: ReadonlyArray<[number, number]>, v: number): number {
  for (let i = 0; i < intervalos.length; i++) {
    const [a, b] = intervalos[i]!;
    if (v >= a - 1e-6 && v <= b + 1e-6) return i;
  }
  return -1;
}

export function gerarPistas(limites: ReadonlyArray<[number, number]>, min: number, max: number, passo: number): number[] {
  const arestas: number[] = [min, max];
  for (const [a, b] of limites) {
    if (a > min + 1e-6 && a < max - 1e-6) arestas.push(a);
    if (b > min + 1e-6 && b < max - 1e-6) arestas.push(b);
  }
  arestas.sort((a, b) => a - b);
  const unicas: number[] = [];
  for (const v of arestas) if (unicas.length === 0 || Math.abs(v - unicas[unicas.length - 1]!) > 1e-5) unicas.push(v);
  const tracks: number[] = [];
  for (let i = 0; i + 1 < unicas.length; i++) {
    const a = unicas[i]!;
    const b = unicas[i + 1]!;
    const h = b - a;
    if (h <= 0.2) continue;
    if (h <= passo * 1.05) {
      tracks.push((a + b) / 2);
    } else {
      const n = Math.max(1, Math.floor(h / passo));
      const esp = h / n;
      for (let k = 0; k < n; k++) tracks.push(a + (k + 0.5) * esp);
    }
  }
  if (tracks.length === 0) tracks.push((min + max) / 2);
  return tracks;
}

export interface OccupiedInterval {
  a: number;
  b: number;
  fio: string;
}

export class FilaFiacao {
  private custo: number[] = [];
  private valor: number[] = [];
  private tie: number[] = [];
  get vazia(): boolean { return this.valor.length === 0; }
  push(custo: number, valor: number, tie = 0): void {
    const c = this.custo, v = this.valor, t = this.tie;
    c.push(custo); v.push(valor); t.push(tie);
    let i = c.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (c[p]! < c[i]! || (c[p] === c[i] && (t[p]! < t[i]! || (t[p] === t[i] && v[p]! <= v[i]!)))) break;
      [c[p], c[i]] = [c[i]!, c[p]!];
      [v[p], v[i]] = [v[i]!, v[p]!];
      [t[p], t[i]] = [t[i]!, t[p]!];
      i = p;
    }
  }
  pop(): { custo: number; valor: number } | undefined {
    const c = this.custo, v = this.valor, t = this.tie;
    if (v.length === 0) return undefined;
    const topo = { custo: c[0]!, valor: v[0]! };
    const uc = c.pop()!, uv = v.pop()!, ut = t.pop()!;
    if (v.length > 0) {
      c[0] = uc; v[0] = uv; t[0] = ut;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        const menor = (a: number, b: number): boolean => c[a]! < c[b]! || (c[a] === c[b] && (t[a]! < t[b]! || (t[a] === t[b] && v[a]! < v[b]!)));
        if (l < v.length && menor(l, m)) m = l;
        if (r < v.length && menor(r, m)) m = r;
        if (m === i) break;
        [c[i], c[m]] = [c[m]!, c[i]!];
        [v[i], v[m]] = [v[m]!, v[i]!];
        [t[i], t[m]] = [t[m]!, t[i]!];
        i = m;
      }
    }
    return topo;
  }
}

export function criarRotaVaziaFiacao(fio: FioRoteavelFiacao, semRota: boolean, fatorRaio: number): RotaFioFisico {
  return {
    fioId: fio.id, de: fio.de, para: fio.para, pontos: [], pontos2d: [], raios: [], comprimentoMm: 0,
    diametroMm: fio.diametroMm, raioMinimoMm: r3(fatorRaio * fio.diametroMm), camada: 0, deslocamentoCamadaMm: 0,
    canais: [], excedeCanal: false, semRota, cruzamentos: 0, trechos: [],
  };
}
