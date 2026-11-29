import { definirFolgaFrentes, sincronizarCaixaria, type Caixaria } from '@hestia/model';
import { executarPeca } from './familiaPecaAviso.ts';

/**
 * Grava uma receita sobre a caixaria da família com um passo de desfazer. A receita devolve o motivo da recusa (e nada
 * muda) ou `null`; no sucesso a família é recompilada. Devolve o motivo da recusa, ou `null`.
 */
export function executarNaCaixaria(rotulo: string, receita: (cx: Caixaria) => string | null): string | null {
  return executarPeca(rotulo, (f) => {
    const cx = f.caixaria;
    if (!cx) return 'família sem caixaria';
    const motivo = receita(cx);
    if (motivo !== null) return motivo;
    sincronizarCaixaria(f);
    return null;
  });
}

/** Grava a folga entre frentes (0 a 10 mm) com passo de desfazer; a família é recompilada. Devolve o motivo da recusa, ou `null`. */
export function gravarFolgaFrentes(valor: number): string | null {
  return executarPeca('Alterar folga das frentes', (f) => {
    if (!f.caixaria) return 'família sem caixaria';
    const motivo = definirFolgaFrentes(f.caixaria, valor);
    if (motivo !== null) return motivo;
    sincronizarCaixaria(f);
    return null;
  });
}
