import { encontrarVao } from './caixaria.ts';
import { preencherVao } from './caixariaEstrutura.ts';
import type { Familia } from './tipos.ts';

/*
 * Nicho e cota do chão, da tela "Montar o móvel": esvaziar um espaço é deixá-lo aberto (sem peça de frente), e a cota de
 * uma prateleira pode ser medida do fundo interno (a face de cima da base) ou do chão. Tudo em mm, funções puras.
 */

const arredonda1 = (n: number): number => Math.round(n * 10) / 10;

/** Esvazia o espaço: porta, gavetas ou frente saem e o vão fica aberto (nicho). Já vazio, não faz nada. */
export function esvaziarNicho(f: Familia, vaoId: string): string | null {
  const cx = f.caixaria;
  if (cx === undefined) return 'família sem árvore de caixaria';
  const achado = encontrarVao(cx.raiz, vaoId);
  if (achado === null) return `vão “${vaoId}” não existe`;
  const tipo = achado.vao.preenchimento?.tipo ?? 'nenhum';
  if (tipo === 'nenhum') return null;
  return preencherVao(f, vaoId, { tipo: 'nenhum' });
}

/** Cota do chão (mm) a partir do espaço medido do fundo do vão: `baseDoVaoMm` é a altura do início do vão acima do chão. */
export function cotaDoChao(espacoMm: number, baseDoVaoMm: number): number {
  return arredonda1(espacoMm + baseDoVaoMm);
}

/** Espaço do vão (mm) a partir de uma cota do chão: a conta inversa de `cotaDoChao`. */
export function espacoDeChao(cotaDoChaoMm: number, baseDoVaoMm: number): number {
  return arredonda1(cotaDoChaoMm - baseDoVaoMm);
}

/** Prateleiras de uma divisão em N partes iguais: N − 1 (zero para uma parte só). */
export function prateleirasDeNPartes(partes: number): number {
  return Math.max(0, Math.round(partes) - 1);
}
