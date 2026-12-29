import { classePisoAntiderrapanteDe, nomeDoTipoPreventivo, unidadesPisoAntiderrapante, type Lang, type LinhaQuantitativoPreventivo, type Project } from '@hestia/model';
import { linhasQuantitativoPreventivoCompleto } from '@hestia/engine';
import { I18N } from '../../editor/i18n.ts';

/*
 * Parte pura do painel de quantitativo do preventivo: as linhas da legenda numerada única e o CSV (mesmo padrão dos
 * outros quantitativos: separador `;`, decimal com vírgula, quebra `\n`). Os textos do cabeçalho saem nos sete idiomas.
 */

export type { LinhaQuantitativoPreventivo };

const CACHE_LINHAS = new Map<string, { fontes: readonly unknown[]; valor: LinhaQuantitativoPreventivo[] }>();
const estatisticasLinhas = { calculos: 0, acertos: 0 };

/** Contadores do quantitativo do painel: cálculos efetivos e reaproveitamentos por fontes iguais. */
export function estatisticasLinhasPreventivoPainel(): { calculos: number; acertos: number } {
  return { ...estatisticasLinhas };
}

export function zerarEstatisticasLinhasPreventivoPainel(): void {
  estatisticasLinhas.calculos = 0;
  estatisticasLinhas.acertos = 0;
}

function mesmasFontes(a: readonly unknown[], b: readonly unknown[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function fontesDoQuantitativo(p: Project, lang: Lang): readonly unknown[] {
  const out: unknown[] = [lang];
  for (const k of Object.keys(p).sort()) {
    if (k === 'elements' || k === 'name' || k === 'thumbnail' || k === 'nextOrder') continue;
    out.push((p as unknown as Record<string, unknown>)[k]);
  }
  let temPiso = false;
  for (const id of Object.keys(p.elements)) {
    const e = p.elements[id];
    if (!e) continue;
    if (e.kind === 'component') out.push(e);
    else if ((e.kind === 'room' || e.kind === 'stair' || e.kind === 'ramp') && classePisoAntiderrapanteDe(e) !== undefined) temPiso = true;
  }
  // Com piso antiderrapante marcado o relatório lê também paredes, vãos e ambientes (contorno das áreas).
  if (temPiso) {
    for (const id of Object.keys(p.elements)) {
      const e = p.elements[id];
      if (e && e.kind !== 'component') out.push(e);
    }
  }
  return out;
}

export function linhasDoPreventivo(p: Project, lang: Lang = 'pt'): LinhaQuantitativoPreventivo[] {
  const fontes = fontesDoQuantitativo(p, lang);
  const guardado = CACHE_LINHAS.get(lang);
  if (guardado && mesmasFontes(guardado.fontes, fontes)) {
    estatisticasLinhas.acertos += 1;
    return guardado.valor;
  }
  estatisticasLinhas.calculos += 1;
  const valor = linhasQuantitativoPreventivoCompleto(p, lang);
  CACHE_LINHAS.set(lang, { fontes, valor });
  return valor;
}

function campoCsv(valor: string): string {
  if (!/[;"\n\r]/.test(valor)) return valor;
  return `"${valor.replace(/"/g, '""')}"`;
}

function numeroCsv(n: number): string {
  return String(Math.round(n * 1000) / 1000).replace('.', ','); // units-ok: arquivo CSV de troca: valor em SI com a unidade na coluna própria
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
      ? `m² · ${unidadesPisoAntiderrapante(l.unidades ?? 0, lang)}` // units-ok: arquivo CSV de troca: valor em SI com a unidade na coluna própria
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
