import type { Component, CorCondutorQuadro } from '@hestia/model';

/*
 * Cores dos fios no desenho: fases diferentes entre si, neutro azul claro e terra verde com faixa amarela. A cor que a
 * pessoa escolheu no quadro vale no lugar da padrão.
 */

const HEX: Readonly<Record<CorCondutorQuadro, string>> = {
  vermelho: '#d9362b', azul: '#45a9e6', verde: '#2f9e44', amarelo: '#e8b400', verdeAmarelo: '#2f9e44',
  preto: '#26282d', branco: '#e9ecef', marrom: '#8a5a2b', cinza: '#868e96',
};

export function corDoFio(c: Pick<Component, 'coresLigacoesQuadro'>, funcao: string): string {
  if (funcao === 'neutro') return HEX[c.coresLigacoesQuadro?.neutro ?? 'azul'];
  if (funcao === 'terra') return HEX[c.coresLigacoesQuadro?.terra ?? 'verdeAmarelo'];
  const escolhida = c.coresLigacoesQuadro?.fase;
  if (escolhida) return HEX[escolhida];
  return funcao === 'faseS' ? HEX.preto : funcao === 'faseT' ? HEX.marrom : HEX.vermelho;
}

export function temFaixaAmarela(c: Pick<Component, 'coresLigacoesQuadro'>, funcao: string): boolean {
  return funcao === 'terra' && (c.coresLigacoesQuadro?.terra ?? 'verdeAmarelo') === 'verdeAmarelo';
}
