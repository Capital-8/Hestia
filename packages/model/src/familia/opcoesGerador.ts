import type { Familia, Parametro, Valor } from './tipos.ts';
import { definirValorParametro } from './alcasFamilia.ts';

/*
 * Opções do móvel gerador (0.2.9): quais parâmetros a pessoa escolhe no painel "Opções do móvel" e como gravar uma escolha.
 * Só funções puras sobre a família; o painel (apps/web) chama `definirOpcaoParametro` dentro de `executar`.
 */

const NUMERICOS = new Set(['comprimento', 'numero', 'inteiro', 'angulo']);

/** Parâmetros que a pessoa pode mudar: sem fórmula e de tipo escolhível. */
export function parametrosEditaveis(f: Familia): Parametro[] {
  return f.parametros.filter((p) => p.formula === undefined && (p.tipo === 'enum' || p.tipo === 'booleano' || NUMERICOS.has(p.tipo)));
}

/**
 * Móvel com opções para mostrar: categoria mobiliário e ao menos uma opção editável (enum ou sim/não) ou mais de um
 * modelo na lista de modelos (puff, banco e cabeceira escolhem o modelo mesmo sem outro parâmetro de opção).
 */
export function temOpcoesDeMovel(f: Familia): boolean {
  if (f.categoria !== 'mobiliario') return false;
  if (f.tipos.length > 1) return true;
  return parametrosEditaveis(f).some((p) => p.tipo === 'enum' || p.tipo === 'booleano');
}

/** Grava o valor de um parâmetro (padrão e tipo padrão). Números respeitam faixa e passo. Devolve o motivo da recusa ou `null`. */
export function definirOpcaoParametro(f: Familia, id: string, valor: Valor): string | null {
  const p = f.parametros.find((x) => x.id === id);
  if (p === undefined) return `parâmetro “${id}” não existe`;
  if (p.formula !== undefined) return `parâmetro “${id}” é calculado por fórmula`;
  if (NUMERICOS.has(p.tipo)) return typeof valor === 'number' ? definirValorParametro(f, id, valor) : 'valor inválido';
  if (p.tipo === 'enum') {
    if (!(p.opcoes ?? []).some((o) => o.valor === valor)) return `“${String(valor)}” não está entre as opções`;
  } else if (p.tipo === 'booleano') {
    if (typeof valor !== 'boolean') return 'valor inválido';
  } else {
    return `parâmetro “${id}” não é editável aqui`;
  }
  p.padrao = valor;
  const tipo = f.tipos.find((t) => t.id === f.tipoPadrao);
  if (tipo !== undefined) tipo.valores[id] = valor;
  return null;
}
