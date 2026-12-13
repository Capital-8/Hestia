import type { AlcaFamilia, Familia, Parametro, Valor } from './tipos.ts';
import { tentar } from './expressao.ts';

/*
 * Alças de arrasto dos parâmetros do gerador (0.2.9). O modelo só resolve a POSIÇÃO da alça e grava o valor do
 * parâmetro; a seta 3D e o gesto ficam no render/app. Funções puras e defensivas: nunca lançam.
 */

export interface AlcaResolvida {
  id: string;
  parametro: string;
  /** Posição no sistema da família, em metros. */
  posicao: [number, number, number];
  /** 0 = X, 1 = Y, 2 = Z. */
  eixo: 0 | 1 | 2;
  sentido: 1 | -1;
  ganho: number;
  valor: number;
  min?: number;
  max?: number;
  passo: number;
}

const EIXOS: Readonly<Record<string, 0 | 1 | 2>> = { x: 0, y: 1, z: 2 };

function numero(src: string, env: Record<string, Valor>): number | null {
  const r = tentar(src, env);
  if (!r.ok || typeof r.valor !== 'number' || !Number.isFinite(r.valor)) return null;
  return r.valor;
}

/** Valor efetivo (número) de um parâmetro numérico no ambiente dado. */
export function valorNumericoDoParametro(f: Familia, id: string, env: Record<string, Valor>): number | null {
  if (typeof env[id] === 'number' && Number.isFinite(env[id])) return Number(env[id]);
  const p = f.parametros.find((x) => x.id === id);
  return p !== undefined && typeof p.padrao === 'number' ? p.padrao : null;
}

/** Todas as alças válidas da família, com posição em metros e faixa do parâmetro. */
export function resolverAlcas(f: Familia, env: Record<string, Valor>): AlcaResolvida[] {
  const out: AlcaResolvida[] = [];
  for (const a of f.alcas ?? []) out.push(...resolverAlca(f, a, env));
  return out;
}

function resolverAlca(f: Familia, a: AlcaFamilia, env: Record<string, Valor>): AlcaResolvida[] {
  if (a.quando !== undefined) {
    const r = tentar(a.quando, env);
    if (!r.ok) return [];
    if (typeof r.valor === 'string' ? r.valor === '' : !r.valor) return [];
  }
  const p = f.parametros.find((x) => x.id === a.parametro);
  if (p === undefined || !numerico(p) || p.formula !== undefined) return [];
  if (a.posicao.length !== 3) return [];
  const mm = a.posicao.map((s) => numero(s, env));
  if (mm.some((v) => v === null)) return [];
  const valor = valorNumericoDoParametro(f, a.parametro, env);
  if (valor === null) return [];
  const eixo = EIXOS[a.eixo];
  if (eixo === undefined) return [];
  return [{
    id: a.id,
    parametro: a.parametro,
    posicao: [mm[0]! / 1000, mm[1]! / 1000, mm[2]! / 1000],
    eixo,
    sentido: a.sentido === -1 ? -1 : 1,
    ganho: Number.isFinite(a.ganho) && a.ganho > 0 ? a.ganho : 1000,
    valor,
    ...(p.min === undefined ? {} : { min: p.min }),
    ...(p.max === undefined ? {} : { max: p.max }),
    passo: Number.isFinite(a.passo) && (a.passo ?? 0) > 0 ? a.passo! : (p.passo !== undefined && p.passo > 0 ? p.passo : 1),
  }];
}

function numerico(p: Parametro): boolean {
  return p.tipo === 'comprimento' || p.tipo === 'numero' || p.tipo === 'inteiro' || p.tipo === 'angulo';
}

/**
 * Grava um valor numérico no parâmetro (padrão e tipo padrão), limitado à faixa e arredondado ao passo. Recusa parâmetro
 * com fórmula, tipo não numérico, valor não finito ou fora de faixa. Não altera a família quando devolve motivo.
 */
export function definirValorParametro(f: Familia, id: string, valor: number): string | null {
  const p = f.parametros.find((x) => x.id === id);
  if (p === undefined) return `parâmetro “${id}” não existe`;
  if (!numerico(p)) return `parâmetro “${id}” não é numérico`;
  if (p.formula !== undefined) return `parâmetro “${id}” é calculado por fórmula`;
  if (typeof valor !== 'number' || !Number.isFinite(valor)) return 'valor inválido';
  if (p.min !== undefined && valor < p.min) return `valor abaixo do mínimo (${p.min})`;
  if (p.max !== undefined && valor > p.max) return `valor acima do máximo (${p.max})`;
  const passo = p.tipo === 'inteiro' ? 1 : (p.passo !== undefined && p.passo > 0 ? p.passo : null);
  const final = passo === null ? valor : Math.round(valor / passo) * passo;
  const arredondado = Math.round(final * 1000) / 1000;
  p.padrao = arredondado;
  const tipo = f.tipos.find((t) => t.id === f.tipoPadrao);
  if (tipo !== undefined) tipo.valores[id] = arredondado;
  return null;
}
