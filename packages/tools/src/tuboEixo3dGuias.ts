import { formatQuantity, unitsOf, type Project, type ResolvedUnits } from '@hestia/model';
import { t as translate, type Lang } from './i18n.ts';
import type { Eixo3D, V3 } from './traco3d.ts';
import type { Raio3DInfo, SegmentoPrevia3D, Tela3DInfo } from './types.ts';

/*
 * Guias de eixo do traçado MEP no 3D: a partir do primeiro ponto do trecho aparecem os três eixos do mundo (Z vertical em
 * cima e embaixo, X e Y), e o cursor encaixa na guia quando passa a até 10 px dela na tela. A conta é pura: o ponto da guia
 * é o mais próximo do raio da câmera (mínima distância raio↔reta do eixo), em z absoluto (ver `quadroZ.ts`).
 */

/** Tolerância em pixels de tela do encaixe na guia projetada. */
export const TOLERANCIA_GUIA_PX = 10;
/** Comprimento (m) de cada lado da guia vertical (Z): generoso para cruzar pavimentos. */
export const COMPRIMENTO_GUIA_Z_M = 40;
/** Comprimento (m) de cada lado das guias horizontais (X e Y). */
export const COMPRIMENTO_GUIA_XY_M = 20;
/** Comprimento mínimo (px) de cada lado das guias de eixo na tela, em qualquer zoom. */
export const COMPRIMENTO_MINIMO_GUIA_PX = 140;

const EPS = 1e-9;
const DIRS: Record<Eixo3D, V3> = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };

const sub = (a: readonly number[], b: readonly number[]): V3 => [a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!];
const add = (a: readonly number[], b: readonly number[]): V3 => [a[0]! + b[0]!, a[1]! + b[1]!, a[2]! + b[2]!];
const mul = (a: readonly number[], f: number): V3 => [a[0]! * f, a[1]! * f, a[2]! * f];
const dot = (a: readonly number[], b: readonly number[]): number => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
const len = (a: readonly number[]): number => Math.hypot(a[0]!, a[1]!, a[2]!);
const norm = (a: readonly number[]): V3 | null => {
  const n = len(a);
  return n > EPS ? [a[0]! / n, a[1]! / n, a[2]! / n] : null;
};

function normalizarDir(d: readonly [number, number, number]): V3 {
  return norm(d) ?? [0, 0, -1];
}

/** Projeção do raio no eixo do mundo que passa por `inicio`: o ponto do eixo mais próximo do raio (mínima distância raio↔reta). */
export interface ProjecaoEixo {
  /** Ponto do eixo (no referencial de `inicio`; mesmo referencial de `inicio`, z absoluto quando ele é absoluto). */
  ponto: V3;
  /** Parâmetro assinado ao longo do eixo (m): deslocamento a partir de `inicio`. */
  parametro: number;
  /** Distância mínima entre o raio e a reta do eixo (m). */
  distancia: number;
}

export function projetarRaioNoEixo(raio: Raio3DInfo, inicio: readonly [number, number, number], eixo: Eixo3D, limite?: number): ProjecaoEixo {
  const d = normalizarDir(raio.direcao);
  const u = DIRS[eixo];
  const o: V3 = [raio.origem[0], raio.origem[1], raio.origem[2]];
  const i: V3 = [inicio[0], inicio[1], inicio[2]];
  const w0 = sub(o, i);
  const a = dot(d, d);
  const b = dot(d, u);
  const c = dot(u, u);
  const d0 = dot(d, w0);
  const e = dot(u, w0);
  const den = a * c - b * b;
  let s: number;
  let t: number;
  if (Math.abs(den) < 1e-8) {
    // Raio paralelo ao eixo: o ponto fica na projeção do raio sobre o eixo (mesma cota do raio).
    t = 0;
    s = e / Math.max(c, EPS);
  } else {
    t = (b * e - c * d0) / den;
    if (t < 0) {
      t = 0;
      s = e / Math.max(c, EPS);
    } else {
      s = (a * e - b * d0) / den;
    }
  }
  if (limite !== undefined && Number.isFinite(limite)) s = Math.max(-limite, Math.min(limite, s));
  const ponto = add(i, mul(u, s)) as V3;
  const noRaio = add(o, mul(d, Math.max(0, t)));
  return { ponto, parametro: s, distancia: len(sub(ponto, noRaio)) };
}

export interface GuiaEixo3d {
  eixo: Eixo3D;
  a: V3;
  b: V3;
  rotulo: string;
}

export interface OpcoesGuiasEixo3d {
  /** Metros por pixel na profundidade do ponto inicial; garante o comprimento mínimo em tela. */
  metrosPorPixel?: number;
}

function comprimentoGuia(baseM: number, mpp: number | undefined): number {
  if (mpp === undefined || !Number.isFinite(mpp) || mpp <= 0) return baseM;
  return Math.max(baseM, COMPRIMENTO_MINIMO_GUIA_PX * mpp);
}

/** Guias dos três eixos a partir do ponto inicial (z absoluto): Z para cima e para baixo; X e Y para os dois lados. */
export function guiasDeEixo3d(inicio: readonly [number, number, number], lang: Lang, opcoes?: OpcoesGuiasEixo3d): GuiaEixo3d[] {
  const i: V3 = [inicio[0], inicio[1], inicio[2]];
  const lx = comprimentoGuia(COMPRIMENTO_GUIA_XY_M, opcoes?.metrosPorPixel);
  const lz = comprimentoGuia(COMPRIMENTO_GUIA_Z_M, opcoes?.metrosPorPixel);
  const rotulo = (eixo: Eixo3D): string => translate(lang, eixo === 'z' ? 'tl_3d_guide_vertical' : eixo === 'x' ? 'tl_3d_guide_x' : 'tl_3d_guide_y');
  return [
    { eixo: 'x', a: add(i, mul(DIRS.x, -lx)) as V3, b: add(i, mul(DIRS.x, lx)) as V3, rotulo: rotulo('x') },
    { eixo: 'y', a: add(i, mul(DIRS.y, -lx)) as V3, b: add(i, mul(DIRS.y, lx)) as V3, rotulo: rotulo('y') },
    { eixo: 'z', a: i, b: add(i, mul(DIRS.z, lz)) as V3, rotulo: rotulo('z') },
    { eixo: 'z', a: i, b: add(i, mul(DIRS.z, -lz)) as V3, rotulo: rotulo('z') },
  ];
}

/** Segmentos de prévia das guias (eixo/cor próprios; `fina` para ficarem mais finas que o traço ativo). */
export function guiasSegmentos3d(inicio: readonly [number, number, number], lang: Lang, opcoes?: OpcoesGuiasEixo3d): SegmentoPrevia3D[] {
  return guiasDeEixo3d(inicio, lang, opcoes).map((g, k): SegmentoPrevia3D => ({
    a: g.a,
    b: g.b,
    eixo: g.eixo,
    fina: true,
    // Um rótulo por eixo (o Z repetido embaixo não precisa de segundo texto).
    ...(g.eixo === 'z' && k === 3 ? {} : { label: g.rotulo }),
  }));
}

/** Nome da guia no idioma da interface. */
export function nomeDaGuia(eixo: Eixo3D, lang: Lang): string {
  return translate(lang, eixo === 'z' ? 'tl_3d_guide_vertical' : eixo === 'x' ? 'tl_3d_guide_x' : 'tl_3d_guide_y');
}

/** Rótulo do encaixe na guia: "Vertical · +1,50 m" (cota relativa ao ponto inicial). */
export function textoGuiaSnap(eixo: Eixo3D, deslocamento: number, lang: Lang, units: ResolvedUnits): string {
  const sinal = deslocamento >= 0 ? '+' : '-';
  const valor = formatQuantity(units, 'length', Math.abs(deslocamento), { withUnit: true, decimals: 2, lang });
  return `${nomeDaGuia(eixo, lang)} · ${sinal}${valor}`;
}

function distanciaPontoSegmentoPx(p: readonly [number, number], a: readonly [number, number], b: readonly [number, number]): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 <= EPS ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
  return Math.hypot(p[0] - (a[0] + dx * t), p[1] - (a[1] + dy * t));
}

export interface PedidoEncaixeGuia3d {
  inicioAbs: readonly [number, number, number];
  raio: Raio3DInfo;
  tela: Tela3DInfo;
  lang: Lang;
  units: ResolvedUnits;
  toleranciaPx?: number;
  comprimentoZ?: number;
  comprimentoXY?: number;
}

export interface EncaixeGuia3d {
  eixo: Eixo3D;
  /** Ponto do eixo mais próximo do raio (z absoluto). */
  pontoAbs: V3;
  /** Deslocamento assinado a partir do início (m). */
  deslocamento: number;
  rotulo: string;
  /** Distância em pixels entre o cursor e a guia projetada. */
  px: number;
}

/** Encaixe em tela nas guias: se o cursor está a até `toleranciaPx` (10 px) da guia projetada, devolve o ponto da guia mais próximo do raio. */
export function encaixarNaGuia3d(o: PedidoEncaixeGuia3d): EncaixeGuia3d | null {
  const tol = o.toleranciaPx ?? TOLERANCIA_GUIA_PX;
  const i: V3 = [o.inicioAbs[0], o.inicioAbs[1], o.inicioAbs[2]];
  const mpp = o.tela.metrosPorPixel(i);
  const lz = o.comprimentoZ ?? comprimentoGuia(COMPRIMENTO_GUIA_Z_M, mpp);
  const lxy = o.comprimentoXY ?? comprimentoGuia(COMPRIMENTO_GUIA_XY_M, mpp);
  let melhor: EncaixeGuia3d | null = null;
  let melhorZ: EncaixeGuia3d | null = null;
  for (const eixo of ['z', 'x', 'y'] as const) {
    const limite = eixo === 'z' ? lz : lxy;
    const proj = projetarRaioNoEixo(o.raio, i, eixo, limite);
    const u = DIRS[eixo];
    const pa = o.tela.projetar(add(i, mul(u, -limite)));
    const pb = o.tela.projetar(add(i, mul(u, limite)));
    let px: number;
    if (pa && pb) px = distanciaPontoSegmentoPx(o.tela.cursorPx, pa, pb);
    else {
      const pp = o.tela.projetar(proj.ponto);
      if (!pp) continue;
      px = Math.hypot(pp[0] - o.tela.cursorPx[0], pp[1] - o.tela.cursorPx[1]);
    }
    if (px > tol + 1e-6) continue;
    const cand: EncaixeGuia3d = {
      eixo,
      pontoAbs: proj.ponto,
      deslocamento: proj.parametro,
      rotulo: textoGuiaSnap(eixo, proj.parametro, o.lang, o.units),
      px,
    };
    if (eixo === 'z') melhorZ = cand;
    if (!melhor || cand.px < melhor.px) melhor = cand;
  }
  if (!melhor) return null;
  // Prioridade a Z quando duas guias estão igualmente perto (empate na origem ou perto dela).
  if (melhorZ && melhorZ.px <= melhor.px + 1.5) return melhorZ;
  return melhor;
}

/** Nível mais alto cuja elevação não passa de `zAbs` (o pavimento em que a cota final cai). */
export function nivelDaCotaAbsoluta(projeto: Project, zAbs: number): { id: string; name: string; elevation: number } | null {
  const ordenados = [...projeto.levels].sort((a, b) => a.elevation - b.elevation);
  if (ordenados.length === 0) return null;
  let escolhido = ordenados[0]!;
  for (const lv of ordenados) if (lv.elevation <= zAbs + 0.01) escolhido = lv;
  return escolhido;
}

/** Texto da cota final absoluta e do pavimento atingido (z absoluto, ver `quadroZ.ts`). */
export function textoCotaAbsoluta3d(projeto: Project, zAbs: number, lang: Lang): string {
  const units = unitsOf(projeto);
  const cota = formatQuantity(units, 'length', zAbs, { withUnit: true, decimals: 2, lang });
  const lv = nivelDaCotaAbsoluta(projeto, zAbs);
  const base = translate(lang, 'tl_3d_final_elevation', { cota });
  return lv ? `${base} · ${translate(lang, 'tl_3d_reached_level', { nivel: lv.name })}` : base;
}
