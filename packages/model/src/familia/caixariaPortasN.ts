import { definirTipoNoVao, tipoDeFrenteDoModo } from './frenteDoVao.ts';
import { dimensoesDeFrente, sincronizarCaixaria } from './caixariaCompilar.ts';
import { preencherVao } from './caixariaEstrutura.ts';
import { FOLHAS_GIRO_MAX, type MontagemFrente, type PreenchimentoVao } from './tiposCaixaria.ts';
import type { Familia } from './tipos.ts';

/*
 * "N portas neste vão": N folhas de giro lado a lado cobrindo a área do vão (sem divisórias novas). Num vão que é só um
 * pedaço da frente (um quadrante, por exemplo) as portas ocupam só esse pedaço. Com o sistema de frentes ligado grava na
 * frente da área; sem ele, no preenchimento do vão.
 */

/** Preenchimento de porta de giro com `n` folhas (1 = porta simples, 2 = giro duplo, 3 ou mais = lado a lado). */
export function preenchimentoDePortasN(n: number, montagem: MontagemFrente, dobradicaLado?: 'esquerda' | 'direita'): PreenchimentoVao {
  if (n === 1) return { tipo: 'porta', estilo: 'giro_1', montagem, ...(dobradicaLado ? { dobradicaLado } : {}) };
  if (n === 2) return { tipo: 'porta', estilo: 'giro_2', montagem };
  return { tipo: 'porta', estilo: 'giro_n', montagem, folhas: n };
}

/** Põe `n` portas de giro lado a lado (1 a 12) no vão `vaoId`. Devolve o motivo da recusa ou `null`. */
export function portasNoVao(
  f: Familia,
  vaoId: string,
  n: number,
  montagem: MontagemFrente = 'sobreposta',
  dobradicaLado?: 'esquerda' | 'direita',
): string | null {
  if (!Number.isInteger(n) || n < 1 || n > FOLHAS_GIRO_MAX) return `de 1 a ${FOLHAS_GIRO_MAX} portas`;
  const cx = f.caixaria;
  if (cx === undefined) return 'a família não tem caixaria';
  if (cx.frentes === undefined) return preencherVao(f, vaoId, preenchimentoDePortasN(n, montagem, dobradicaLado));
  const [L, A, , esp] = dimensoesDeFrente(f);
  const erro = definirTipoNoVao(cx, vaoId, dobradicaLado ?? 'esquerda', { L, A, esp }, tipoDeFrenteDoModo('porta', { folhas: n, lado: dobradicaLado }));
  if (erro !== null) return erro;
  sincronizarCaixaria(f);
  return null;
}
