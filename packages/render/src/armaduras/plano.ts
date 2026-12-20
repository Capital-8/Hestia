import type { Vec2 } from '@hestia/geom';
import { sectionLineOf, type Project, type SectionView } from '@hestia/model';
import {
  EPS_PROJECAO_ARMADURA,
  type CaixaVista,
  type ModoVista,
  type PlanoDeVista,
  type PontoVista,
} from './tipos.ts';

/** Quadro ortonormal normalizado de uma vista: `u × n = v`, `v × u = n`. */
export interface QuadroDeVista {
  origem: readonly [number, number, number];
  u: readonly [number, number, number];
  v: readonly [number, number, number];
  n: readonly [number, number, number];
  janela: CaixaVista;
  modo: ModoVista;
  profundidadeMax: number;
}

export interface PontoProjetado {
  u: number;
  v: number;
  profundidade: number;
}

const finito = (v: number): boolean => typeof v === 'number' && Number.isFinite(v);
const vetorFinito = (p: readonly [number, number, number]): boolean => Array.isArray(p) && p.length === 3 && p.every(finito);
/** Normaliza -0 para +0 (estabilidade de serialização/comparação de planos). */
const zeroLimpo = (v: number): number => (v === 0 ? 0 : v);
const boxValida = (c: CaixaVista | undefined): c is CaixaVista =>
  !!c && finito(c.uMin) && finito(c.uMax) && finito(c.vMin) && finito(c.vMax) && c.uMin < c.uMax && c.vMin < c.vMax;

/** Valida um descritor de plano; devolve mensagens legíveis (vazio = válido). Nunca lança. */
export function validarPlanoDeVista(plano: unknown): string[] {
  const issues: string[] = [];
  if (!plano || typeof plano !== 'object') return ['PlanoDeVista inválido: deve ser um objeto.'];
  const p = plano as Partial<PlanoDeVista>;
  if (!vetorFinito(p.origem as readonly [number, number, number])) issues.push('PlanoDeVista: origem deve ter 3 números finitos.');
  if (!vetorFinito(p.direcao as readonly [number, number, number])) issues.push('PlanoDeVista: direcao deve ter 3 números finitos.');
  if (!vetorFinito(p.normal as readonly [number, number, number])) issues.push('PlanoDeVista: normal deve ter 3 números finitos.');
  if (Array.isArray(p.direcao) && Array.isArray(p.normal) && p.direcao.every(finito) && p.normal.every(finito)) {
    const du = Math.hypot(...(p.direcao as [number, number, number]));
    const dn = Math.hypot(...(p.normal as [number, number, number]));
    if (!(du > 1e-12)) issues.push('PlanoDeVista: direcao não pode ser nula.');
    if (!(dn > 1e-12)) issues.push('PlanoDeVista: normal não pode ser nula.');
    if (du > 1e-12 && dn > 1e-12) {
      const u = (p.direcao as [number, number, number]).map((x) => x / du);
      const ponto = (p.normal as [number, number, number]).reduce((s, x, i) => s + x * u[i]!, 0);
      const perp = (p.normal as [number, number, number]).map((x, i) => x - u[i]! * ponto);
      if (!(Math.hypot(...(perp as [number, number, number])) > 1e-9 * dn)) {
        issues.push('PlanoDeVista: normal não pode ser paralela a direcao.');
      }
    }
  }
  if (!boxValida(p.janela)) issues.push('PlanoDeVista: janela inválida (uMin < uMax e vMin < vMax, todos finitos).');
  if (p.modo !== undefined && p.modo !== 'corte' && p.modo !== 'elevacao') issues.push('PlanoDeVista: modo deve ser "corte" ou "elevacao".');
  if (p.profundidadeMax !== undefined && (!finito(p.profundidadeMax) || p.profundidadeMax < 0)) {
    issues.push('PlanoDeVista: profundidadeMax deve ser um número finito >= 0.');
  }
  return issues;
}

/** Normaliza o quadro da vista (u, v, n ortonormais). Devolve null se o descritor for inválido. */
export function quadroDaVista(plano: PlanoDeVista): QuadroDeVista | null {
  if (validarPlanoDeVista(plano).length > 0) return null;
  const du = Math.hypot(...plano.direcao);
  const u: [number, number, number] = [plano.direcao[0] / du, plano.direcao[1] / du, plano.direcao[2] / du];
  const dot = plano.normal[0] * u[0] + plano.normal[1] * u[1] + plano.normal[2] * u[2];
  const nx = plano.normal[0] - dot * u[0];
  const ny = plano.normal[1] - dot * u[1];
  const nz = plano.normal[2] - dot * u[2];
  const dn = Math.hypot(nx, ny, nz);
  const n: [number, number, number] = [nx / dn, ny / dn, nz / dn];
  // v = u × n (para a seção vertical: (0, 0, 1), a cota).
  const v: [number, number, number] = [
    u[1] * n[2] - u[2] * n[1],
    u[2] * n[0] - u[0] * n[2],
    u[0] * n[1] - u[1] * n[0],
  ];
  return {
    origem: [plano.origem[0], plano.origem[1], plano.origem[2]],
    u,
    v,
    n,
    janela: { ...plano.janela },
    modo: plano.modo ?? 'corte',
    profundidadeMax: plano.profundidadeMax ?? Number.POSITIVE_INFINITY,
  };
}

/** Projeta um ponto de mundo em (u, v, profundidade) da vista. `null` se o plano for inválido. */
export function projetarPontoNoPlano(plano: PlanoDeVista, ponto: readonly [number, number, number]): PontoProjetado | null {
  const q = quadroDaVista(plano);
  if (!q) return null;
  return projetarComQuadro(q, ponto);
}

/** Projeção com quadro já normalizado (uso interno). */
export function projetarComQuadro(q: QuadroDeVista, ponto: readonly [number, number, number]): PontoProjetado {
  const dx = ponto[0] - q.origem[0];
  const dy = ponto[1] - q.origem[1];
  const dz = ponto[2] - q.origem[2];
  return {
    u: dx * q.u[0] + dy * q.u[1] + dz * q.u[2],
    v: dx * q.v[0] + dy * q.v[1] + dz * q.v[2],
    profundidade: dx * q.n[0] + dy * q.n[1] + dz * q.n[2],
  };
}

/** Ponto 2D dentro da caixa (com tolerância numérica). */
export function pontoNaCaixa(p: PontoVista, caixa: CaixaVista, tol = 1e-9): boolean {
  return p.u >= caixa.uMin - tol && p.u <= caixa.uMax + tol && p.v >= caixa.vMin - tol && p.v <= caixa.vMax + tol;
}

/** Recorta um segmento 2D pela caixa (Liang–Barsky). Devolve null se não sobrar trecho de comprimento > 0. */
export function recortarSegmentoNaCaixa(a: PontoVista, b: PontoVista, caixa: CaixaVista): [PontoVista, PontoVista] | null {
  const du = b.u - a.u;
  const dv = b.v - a.v;
  let t0 = 0;
  let t1 = 1;
  const clip = (p: number, q: number): boolean => {
    if (Math.abs(p) < 1e-15) return q >= 0;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };
  if (!clip(-du, a.u - caixa.uMin)) return null;
  if (!clip(du, caixa.uMax - a.u)) return null;
  if (!clip(-dv, a.v - caixa.vMin)) return null;
  if (!clip(dv, caixa.vMax - a.v)) return null;
  if (!(t1 > t0 + 1e-12)) return null;
  const p0: PontoVista = { u: a.u + du * t0, v: a.v + dv * t0 };
  const p1: PontoVista = { u: a.u + du * t1, v: a.v + dv * t1 };
  if (Math.hypot(p1.u - p0.u, p1.v - p0.v) <= 1e-12) return null;
  return [p0, p1];
}

/** Opções para montar o plano a partir de uma linha de corte/elevação ou de uma `SectionView`. */
export interface OpcoesPlanoDaVista {
  /** Janela de recorte em (u, v) metros. Obrigatória: a vista decide o enquadramento/recorte. */
  janela: CaixaVista;
  /** Força o modo; ausente = `'corte'`, ou derivado de `view.kind` em `planosDaSecaoView`. */
  modo?: ModoVista;
  profundidadeMax?: number;
  /** Cota do mundo que vira v = 0. Padrão 0 (v = cota absoluta). */
  origemZ?: number;
}

/**
 * Plano de vista para uma linha reta de corte/elevação em planta (`a → b`), na convenção do motor de seção:
 * observador olha para a esquerda de `a→b` (`n = (-d.y, d.x)`), `u = distância ao longo da linha`, `v = cota - origemZ`.
 * A profundidade limite padrão é `depth` (a profundidade visível da vista), se informada.
 */
export function planoDaLinhaDeCorte(a: Vec2, b: Vec2, depth: number | undefined, opts: OpcoesPlanoDaVista): PlanoDeVista {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (!(len > 1e-12)) throw new Error('Linha de corte inválida: a e b coincidem.');
  const dxn = zeroLimpo(dx / len);
  const dyn = zeroLimpo(dy / len);
  const limite = opts.profundidadeMax ?? (depth !== undefined && Number.isFinite(depth) && depth >= 0 ? depth : undefined);
  return {
    origem: [zeroLimpo(a.x), zeroLimpo(a.y), zeroLimpo(opts.origemZ ?? 0)],
    direcao: [dxn, dyn, 0],
    normal: [zeroLimpo(-dyn), dxn, 0],
    janela: { ...opts.janela },
    modo: opts.modo ?? 'corte',
    ...(limite !== undefined ? { profundidadeMax: limite } : {}),
  };
}

/** Converte uma `SectionView` em plano de vista (vista reta). Retorna null se a vista for segmentada (`vertices`). */
export function planoDaSecaoView(project: Pick<Project, 'elements'>, view: SectionView, opts: OpcoesPlanoDaVista): PlanoDeVista | null {
  if (view.vertices && view.vertices.length > 0) return null;
  const line = sectionLineOf(project, view);
  const modo = opts.modo ?? (view.kind === 'elevation' ? 'elevacao' : 'corte');
  return planoDaLinhaDeCorte(line.a, line.b, line.depth, { ...opts, modo });
}

/**
 * Planos dos trechos retos de uma `SectionView` (uma vista segmentada gera um plano por trecho, com o `u` global da
 * vista acumulado: a origem é deslocada de −offset·d). O chamador projeta cada trecho e junta as primitivas.
 */
export function planosDaSecaoView(project: Pick<Project, 'elements'>, view: SectionView, opts: OpcoesPlanoDaVista): PlanoDeVista[] {
  const line = sectionLineOf(project, view);
  const pontos: Vec2[] = [
    { x: line.a.x, y: line.a.y },
    ...(line.vertices ?? []).map((p) => ({ x: p.x, y: p.y })),
    { x: line.b.x, y: line.b.y },
  ];
  const modo = opts.modo ?? (view.kind === 'elevation' ? 'elevacao' : 'corte');
  const limite = opts.profundidadeMax ?? (Number.isFinite(line.depth) && line.depth >= 0 ? line.depth : undefined);
  const out: PlanoDeVista[] = [];
  let offset = 0;
  for (let i = 1; i < pontos.length; i++) {
    const a = pontos[i - 1]!;
    const b = pontos[i]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (!(len > 1e-12)) continue;
    const dxn = zeroLimpo(dx / len);
    const dyn = zeroLimpo(dy / len);
    out.push({
      // u global = offset + (p - a)·d ⇒ origem' = a - offset·d.
      origem: [zeroLimpo(a.x - offset * dxn), zeroLimpo(a.y - offset * dyn), zeroLimpo(opts.origemZ ?? 0)],
      direcao: [dxn, dyn, 0],
      normal: [zeroLimpo(-dyn), dxn, 0],
      janela: { ...opts.janela },
      modo,
      ...(limite !== undefined ? { profundidadeMax: limite } : {}),
    });
    offset += len;
  }
  return out;
}

export { EPS_PROJECAO_ARMADURA };
