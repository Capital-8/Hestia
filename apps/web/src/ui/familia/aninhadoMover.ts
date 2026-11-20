import { deslocarOrigem, editarAninhado } from '@hestia/model';
import { executarPeca } from './familiaPecaAviso.ts';

/*
 * Gravação do arrasto de módulo aninhado (D1c): move a origem do aninhado `id` por `deltaMm` (mm, eixos X/Y/Z da família)
 * em UM passo de desfazer. Delta zero não grava e não cria passo. Devolve o motivo da recusa ou null.
 */

export function moverAninhado(id: string, deltaMm: [number, number, number]): string | null {
  if (deltaMm.every((d) => d === 0)) return null;
  return executarPeca('Mover módulo aninhado', (f) => {
    const alvo = Array.isArray(f.aninhados) ? f.aninhados.find((a) => a.id === id) : undefined;
    if (alvo === undefined) return 'módulo aninhado não encontrado';
    try {
      return editarAninhado(f, id, { origem: deslocarOrigem(alvo.origem, deltaMm) });
    } catch (erro) {
      return erro instanceof Error ? erro.message : 'origem inválida';
    }
  });
}
