import type { LinhaQuadroDeCargas, QuadroDeCargas } from '@hestia/engine';
import { numeroMep } from '../orcamentoMep.ts';

/*
 * Parte pura do diálogo "Quadro de cargas" (ficha F9): texto e CSV da listagem por circuito. Mesmo padrão do CSV dos quantitativos
 * elétricos (separador `;`, decimal com vírgula, campo entre aspas quando preciso). Texto fixo em português. LISTAGEM do que foi
 * informado: nenhuma coluna de corrente, seção, disjuntor, queda de tensão ou demanda existe aqui.
 */

export const CABECALHO_QUADRO_DE_CARGAS: readonly string[] = [
  'Circuito',
  'Descrição',
  'Tensão (V)',
  'Tomadas',
  'Interruptores',
  'Luminárias',
  'Outros pontos',
  'Potência (VA)',
  'Comprimento (m)',
  'Cor',
  'Alertas',
];

const NAO_SE_APLICA = 'não se aplica';

/** Descrição do circuito: o tipo em português e, se houver, as notas do usuário ("Tomadas de uso geral: cozinha"). */
export function descricaoDoCircuito(l: Pick<LinhaQuadroDeCargas, 'tipo' | 'notas'>): string {
  return l.notas.trim() ? `${l.tipo}: ${l.notas.trim()}` : l.tipo;
}

/** Comprimento com a unidade ("5,000 m"); "sem caminho" quando o traçado não liga o quadro ao circuito. */
export function textoComprimentoDoCircuito(l: Pick<LinhaQuadroDeCargas, 'comprimentoM'>): string {
  return l.comprimentoM === null ? 'sem caminho' : `${numeroMep(l.comprimentoM, 3)} m`;
}

/** Alertas do circuito em uma linha ('' quando não há). */
export function textoAlertas(l: Pick<LinhaQuadroDeCargas, 'alertas'>): string {
  return l.alertas.join('; ');
}

/** Posições do quadro ou "não se aplica" (quadro virtual "Sem quadro"). */
export function textoPosicoes(q: Pick<QuadroDeCargas, 'posicoes'>): string {
  return q.posicoes === null ? NAO_SE_APLICA : String(q.posicoes);
}

/** Posições livres (negativo = circuitos a mais que posições) ou "não se aplica". */
export function textoPosicoesLivres(q: Pick<QuadroDeCargas, 'posicoesLivres'>): string {
  return q.posicoesLivres === null ? NAO_SE_APLICA : String(q.posicoesLivres);
}

/** Resumo do rodapé, na ordem: total de VA, circuitos, posições e posições livres. */
export function resumoDoQuadroDeCargas(q: QuadroDeCargas): Array<[string, string]> {
  return [
    ['Total (VA)', `${numeroMep(q.totalVA, 0)} VA`],
    ['Circuitos', String(q.circuitos)],
    ['Posições do quadro', textoPosicoes(q)],
    ['Posições livres', textoPosicoesLivres(q)],
  ];
}

/** Campo CSV: entre aspas duplas quando contém `;`, `"` ou quebra de linha (aspas duplicadas dentro). */
function campoCsv(valor: string): string {
  if (!/[;"\n\r]/.test(valor)) return valor;
  return `"${valor.replace(/"/g, '""')}"`;
}

/** Campos de uma linha do circuito, na ordem do cabeçalho. */
function camposDaLinha(l: LinhaQuadroDeCargas): string[] {
  return [
    l.nome,
    descricaoDoCircuito(l),
    String(l.tensao),
    String(l.pontos.tomadas),
    String(l.pontos.interruptores),
    String(l.pontos.luminarias),
    String(l.pontos.outros),
    numeroMep(l.potenciaVA, 0),
    l.comprimentoM === null ? 'sem caminho' : numeroMep(l.comprimentoM, 3),
    l.cor,
    textoAlertas(l),
  ];
}

/**
 * CSV da listagem: cabeçalho, uma linha por circuito e, ao fim, o rodapé (rótulo na primeira coluna e valor na segunda).
 * Decimal com vírgula e quebra `\n`, como o CSV dos quantitativos.
 */
export function csvQuadroDeCargas(q: QuadroDeCargas): string {
  const corpo = q.linhas.map((l) => camposDaLinha(l).map(campoCsv).join(';'));
  const pares: Array<[string, string]> = [['Quadro', q.nome], ...resumoDoQuadroDeCargas(q)];
  const rodape = pares.map(([rotulo, valor]) => [campoCsv(rotulo), campoCsv(valor)].join(';'));
  return [CABECALHO_QUADRO_DE_CARGAS.map(campoCsv).join(';'), ...corpo, ...rodape].join('\n');
}
