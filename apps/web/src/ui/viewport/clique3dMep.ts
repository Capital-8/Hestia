/*
 * Roteamento do botão esquerdo na vista 3D (MEP 0.2.9): com Tubo, Eletroduto ou Ligar ativos o clique é do traçado —
 * nunca seleciona nem arma o arrasto do corpo da peça; só a Selecionar move componentes e trata as alças "+".
 */

/** Ferramentas de traçado MEP: o clique no 3D pertence à ferramenta, não à seleção. */
export const FERRAMENTAS_DE_TRACADO_MEP: ReadonlySet<string> = new Set(['tubo', 'duto', 'eletroduto', 'bandeja', 'ligar']);

export function ferramentaDeTracadoMep(id: string): boolean {
  return FERRAMENTAS_DE_TRACADO_MEP.has(id);
}

/**
 * O conector MEP (porta livre) só pertence ao clique da ligação com Eletroduto/Tubo/Ligar ativo. Nas demais
 * ferramentas (Selecionar, anotação...) o clique é da peça; ligar a partir do conector exige o arrasto explícito da
 * alça da peça já selecionada (que só aparece nela).
 */
export function conectorLigaNoClique(id: string): boolean {
  // A bandeja não tem porta de tubo: o clique dela segue direto para o traçado.
  return id !== 'bandeja' && ferramentaDeTracadoMep(id);
}

/** Com Tubo/Eletroduto/Ligar o corpo da peça não é arrastado: o clique é do traçado. Nas demais ferramentas, mantém o arrasto. */
export function permiteArrastoDeCorpo3d(id: string): boolean {
  // Mover e Copiar usam o clique nos pontos de ancoragem, não o arrasto do corpo.
  return !ferramentaDeTracadoMep(id) && id !== 'move' && id !== 'copy';
}
