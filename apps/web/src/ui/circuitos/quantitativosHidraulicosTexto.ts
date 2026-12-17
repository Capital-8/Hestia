import type { LinhaConexaoHidraulica, LinhaTuboHidraulico, QuantitativosHidraulicos } from '@hestia/engine';
import { numeroMep } from '../orcamentoMep.ts';
import { bitolaTexto } from './quantitativosEletricosTexto.ts';

/*
 * Parte pura do diálogo "Quantitativos hidráulicos" (ficha F6c): achata o quantitativo do engine em linhas e monta o CSV no mesmo padrão do
 * quantitativo elétrico (separador `;`, decimal com vírgula). Texto fixo em português. Só contagem e comprimento de traçado: sem norma.
 */

export interface LinhaQuantitativoHidraulico {
  grupo: string;
  item: string;
  quantidade: number;
  /** Comprimento (m); `null` quando a linha só conta peças. */
  medida: number | null;
  /** Sobra (m) das barras compradas; `null` fora das linhas de barra. */
  sobra: number | null;
}

export const CABECALHO_QUANTITATIVO_HIDRAULICO: readonly string[] = ['Grupo', 'Item', 'Quantidade', 'Medida (m)', 'Sobra (m)'];

const ROTULO_CATEGORIA: Readonly<Record<string, string>> = {
  curva90: 'Curva 90°',
  curva45: 'Curva 45°',
  te: 'Tê',
  juncao45: 'Junção 45°',
  luva: 'Luva (emenda)',
  reducao: 'Redução',
  tampao: 'Tampão',
};

/** "Tubo de esgoto PVC, DN 100": a família e a bitola. */
export const textoDoTubo = (l: LinhaTuboHidraulico): string => `${l.nome}, ${bitolaTexto(l.bitola)}`;

/** "Redução, DN 100 x DN 75": a conexão e as bitolas. */
export const textoDaConexao = (l: LinhaConexaoHidraulica): string => `${l.nome}, ${bitolaTexto(l.bitola)}${l.bitola2 !== null ? ` x ${bitolaTexto(l.bitola2)}` : ''}`;

/** Linhas: por tubo (trechos e comprimento total), por tubo com barra (barras reais e sobra), por conexão e o total de barras e sobras. */
export function linhasQuantitativoHidraulico(q: QuantitativosHidraulicos): LinhaQuantitativoHidraulico[] {
  const linhas: LinhaQuantitativoHidraulico[] = [];
  for (const l of q.tubos) linhas.push({ grupo: 'Tubo', item: textoDoTubo(l), quantidade: l.trechos, medida: l.comprimentoM, sobra: null });
  for (const l of q.tubos) {
    if (l.barras === null || l.comprimentoBarraM === null) continue;
    linhas.push({ grupo: 'Barra', item: `${textoDoTubo(l)}, barra de ${numeroMep(l.comprimentoBarraM, 1)} m`, quantidade: l.barras, medida: l.barras * l.comprimentoBarraM, sobra: l.sobraM });
  }
  for (const l of q.conexoes) linhas.push({ grupo: ROTULO_CATEGORIA[l.categoria] ?? l.categoria, item: textoDaConexao(l), quantidade: l.quantidade, medida: null, sobra: null });
  if (q.totalBarras > 0) linhas.push({ grupo: 'Total', item: 'Barras compradas e sobra', quantidade: q.totalBarras, medida: q.totalTubosM, sobra: q.totalSobraM });
  return linhas;
}

function campoCsv(valor: string): string {
  if (!/[;"\n\r]/.test(valor)) return valor;
  return `"${valor.replace(/"/g, '""')}"`;
}

/** CSV do quantitativo: cabeçalho, uma linha por item, decimal com vírgula e quebra `\n`. */
export function csvQuantitativoHidraulico(linhas: readonly LinhaQuantitativoHidraulico[]): string {
  const corpo = linhas.map((l) => [l.grupo, l.item, String(l.quantidade), l.medida === null ? '' : numeroMep(l.medida, 3), l.sobra === null ? '' : numeroMep(l.sobra, 3)].map(campoCsv).join(';'));
  return [CABECALHO_QUANTITATIVO_HIDRAULICO.map(campoCsv).join(';'), ...corpo].join('\n');
}
