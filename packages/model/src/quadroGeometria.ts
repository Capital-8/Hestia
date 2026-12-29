import type { Component, Project } from './types.ts';
import type { ModuloQuadro } from './quadroModulos.ts';
import { disporModulosQuadro, type DisposicaoModuloQuadro } from './quadroModulos.ts';
import type { TrilhoQuadro } from './quadroTipos.ts';
import { tentar } from './familia/expressao.ts';

/*
 * Geometria 2D compartilhada do interior do quadro (ficha elet-quadro-trilhos): layout dos módulos sobre trilhos
 * configuráveis, retângulos de colisão, sobreposição e pontos das entradas de eletroduto da família. Tudo em mm no
 * sistema local da família (x para a direita, z para cima, y para o fundo da caixa).
 */

export interface RetanguloQuadro {
  /** Canto inferior esquerdo no plano frontal (mm). */
  x: number;
  z: number;
  largura: number;
  altura: number;
}

export interface Ponto3Mm {
  x: number;
  y: number;
  z: number;
}

export function retanguloSobrepoe(a: RetanguloQuadro, b: RetanguloQuadro, eps = 1e-6): boolean {
  return a.x < b.x + b.largura - eps && b.x < a.x + a.largura - eps && a.z < b.z + b.altura - eps && b.z < a.z + a.altura - eps;
}

export function pontoDentroDoRetangulo(x: number, z: number, r: RetanguloQuadro, eps = 1e-6): boolean {
  return x >= r.x - eps && x <= r.x + r.largura + eps && z >= r.z - eps && z <= r.z + r.altura + eps;
}

export function retanguloDoModuloDisposto(d: Pick<DisposicaoModuloQuadro, 'xInicioMm' | 'xCentroMm' | 'zCentroMm' | 'alturaMm' | 'larguraMm'>): RetanguloQuadro {
  return { x: d.xInicioMm, z: d.zCentroMm - d.alturaMm / 2, largura: d.larguraMm, altura: d.alturaMm };
}

/** Disposição dos módulos respeitando os trilhos configuráveis (ou o padrão quando ausentes). */
export function layoutDosModulosDoQuadro(
  modulos: readonly ModuloQuadro[],
  dim: { L: number; A: number; P: number; posicoesPorTrilho: number },
  trilhos: readonly TrilhoQuadro[],
): DisposicaoModuloQuadro[] {
  const maiorCap = Math.max(1, ...trilhos.map((t) => Math.max(0, Math.round(t.comprimentoModulos))), dim.posicoesPorTrilho);
  return disporModulosQuadro(modulos, {
    L: dim.L,
    A: dim.A,
    P: dim.P,
    trilhos: Math.max(1, trilhos.length),
    posicoesPorTrilho: maiorCap,
    trilhosConfig: trilhos,
  });
}

/** Retângulo de um trilho (faixa do perfil) no plano frontal. */
export function retanguloDoTrilho(t: TrilhoQuadro, alturaMm: number): RetanguloQuadro {
  const largura = Math.max(0, Math.round(t.comprimentoModulos)) * 18;
  return { x: t.recuoEsquerdo, z: t.z - alturaMm / 2, largura, altura: alturaMm };
}

export interface PontoDeEntradaQuadro {
  id: string;
  nome: string;
  posicao: [number, number, number];
  direcao: [number, number, number];
}

/** Avalia uma expressão numérica de ligação da família com os valores já conhecidos. */
function avaliarNumero(expr: unknown, env: Record<string, number>): number | null {
  if (typeof expr === 'number' && Number.isFinite(expr)) return expr;
  if (typeof expr !== 'string') return null;
  const r = tentar(expr, env);
  return r.ok && typeof r.valor === 'number' && Number.isFinite(r.valor) ? r.valor : null;
}

/** Pontos das entradas de eletroduto do quadro (liga ids da família a posições em mm no sistema local). */
export function pontosDasEntradasDeEletroduto(
  p: Pick<Project, 'componentFamilies'>,
  c: Component,
  dim: { L: number; A: number; P: number },
): PontoDeEntradaQuadro[] {
  const familia = p.componentFamilies?.[c.familyId];
  const ligacoes = familia?.ligacoes ?? [];
  const env: Record<string, number> = { L: dim.L, A: dim.A, P: dim.P, posicoes: c.modulos?.length ?? 0 };
  const tipo = familia?.tipos.find((t) => t.id === (c.typeId ?? familia.tipoPadrao));
  for (const param of familia?.parametros ?? []) {
    // L, A e P já vêm resolvidos (instância ou tabela do tamanho); o valor do tipo não os substitui.
    if (param.id === 'L' || param.id === 'A' || param.id === 'P') continue;
    const bruto = c.values?.[param.id] ?? tipo?.valores[param.id] ?? param.padrao;
    const n = typeof bruto === 'number' ? bruto : typeof bruto === 'string' ? Number(bruto) : Number.NaN;
    if (Number.isFinite(n)) env[param.id] = n;
  }
  const out: PontoDeEntradaQuadro[] = [];
  for (const l of ligacoes) {
    if (l.dominio !== 'eletroduto') continue;
    const pos = l.posicao ?? ['L / 2', 'P / 2', 'A'];
    const dir = l.direcao ?? ['0', '0', '1'];
    const x = avaliarNumero(pos[0], env) ?? dim.L / 2;
    const y = avaliarNumero(pos[1], env) ?? dim.P / 2;
    const z = avaliarNumero(pos[2], env) ?? dim.A;
    const dx = avaliarNumero(dir[0], env) ?? 0;
    const dy = avaliarNumero(dir[1], env) ?? 0;
    const dz = avaliarNumero(dir[2], env) ?? 0;
    out.push({
      id: `eletroduto_${l.id}`,
      nome: l.nome || `Entrada de eletroduto ${l.id}`,
      posicao: [x, y, z],
      direcao: [dx, dy, dz],
    });
  }
  return out;
}

/** Aproxima um valor para o passo (encaixe magnético) com tolerância em mm. */
export function encaixarMagnetico(valor: number, passo: number, tolerancia = passo / 2): number {
  if (!(passo > 0)) return valor;
  const arredondado = Math.round(valor / passo) * passo;
  return Math.abs(valor - arredondado) <= tolerancia ? arredondado : valor;
}

/** Imprime milímetros sem cauda desnecessária (para Corpo). */
export function mmTexto(v: number): string {
  const r = Math.round(v * 1000) / 1000;
  return Object.is(r, -0) ? '0' : String(r);
}
