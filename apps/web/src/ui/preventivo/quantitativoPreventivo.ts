import { nomeDoTipoPreventivo, unidadesPisoAntiderrapante, type Lang, type LinhaQuantitativoPreventivo, type Project } from '@hestia/model';
import { linhasQuantitativoPreventivoCompleto } from '@hestia/engine';
import { I18N } from '../../editor/i18n.ts';

/*
 * Parte pura do painel de quantitativo do preventivo: as linhas da legenda numerada única e o CSV (mesmo padrão dos
 * outros quantitativos: separador `;`, decimal com vírgula, quebra `\n`). Os textos do cabeçalho saem nos sete idiomas.
 */

export type { LinhaQuantitativoPreventivo };

export function linhasDoPreventivo(p: Project, lang: Lang = 'pt'): LinhaQuantitativoPreventivo[] {
  return linhasQuantitativoPreventivoCompleto(p, lang);
}

function campoCsv(valor: string): string {
  if (!/[;"\n\r]/.test(valor)) return valor;
  return `"${valor.replace(/"/g, '""')}"`;
}

function numeroCsv(n: number): string {
  return String(Math.round(n * 1000) / 1000).replace('.', ',');
}

/** CSV do quantitativo do preventivo: cabeçalho no idioma pedido, uma linha por item e o total de peças ao final. */
export function csvQuantitativoPreventivo(p: Project, lang: Lang = 'pt'): string {
  const dic = I18N[lang] as Record<string, string>;
  const cab = [dic.prv_qt_num ?? 'Nº', dic.prv_qt_item ?? 'Item', dic.prv_qt_tipo ?? 'Tipo', dic.prv_qt_qtd ?? 'Quantidade', dic.prv_qt_unidade ?? 'Unidade'];
  const linhas = linhasDoPreventivo(p, lang);
  let pecas = 0;
  const corpo = linhas.map((l) => {
    if (l.unidade === 'un') pecas += l.quantidade;
    if (l.unidade === 'm2') pecas += l.unidades ?? 0;
    const unidade = l.unidade === 'm2'
      ? `m² · ${unidadesPisoAntiderrapante(l.unidades ?? 0, lang)}`
      : l.unidade;
    return [
      l.numero === undefined ? '' : String(l.numero),
      l.rotulo,
      l.unidade === 'm' ? 'm' : l.tipoId === 'combinacao' ? '' : nomeDoTipoPreventivo(p, l.familiaId, l.tipoId, lang),
      numeroCsv(l.quantidade),
      unidade,
    ].map(campoCsv).join(';');
  });
  const total = ['', 'Total', '', String(pecas), ''].map(campoCsv).join(';');
  return [cab.map(campoCsv).join(';'), ...corpo, total].join('\n');
}
