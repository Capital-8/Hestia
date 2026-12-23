import { dimensionamentoHidraulicoDoProjeto } from '@hestia/engine';
import { isComponent, unitsOf, type Project, type SheetViewport } from '@hestia/model';
import { fmtNumLang as fmtNum, t, type Lang } from '../i18n.ts';
import { emptyParts, type ViewportParts } from './types.ts';
import type { DominioHidraulico } from '@hestia/engine';

/*
 * Tabela do dimensionamento hidráulico na prancha (frente c-dimens): desenhada em mm de papel, dentro da caixa da vista, sem
 * escala de desenho. Lê o projeto na hora de montar a prancha, então a tabela acompanha qualquer mudança de bitola ou de nota.
 */

const INK = '#16181c';
const GREY = '#8a929c';

function nomeDoDominio(dominio: DominioHidraulico, lang: Lang): string {
  if (dominio === 'esgoto') return t(lang, 'rn_hidro_dom_esgoto');
  if (dominio === 'agua_fria') return t(lang, 'rn_hidro_dom_agua_fria');
  return t(lang, 'rn_hidro_dom_agua_quente');
}

/** Cabeçalhos das colunas, na ordem da tabela. */
const COLUNAS = [
  { chave: 'trecho', rotulo: 'rn_hidro_col_trecho', fracao: 0.14 },
  { chave: 'sistema', rotulo: 'rn_hidro_col_sistema', fracao: 0.12 },
  { chave: 'comp', rotulo: 'rn_hidro_col_comp', fracao: 0.09 },
  { chave: 'carga', rotulo: 'rn_hidro_col_carga', fracao: 0.09 },
  { chave: 'vazao', rotulo: 'rn_hidro_col_vazao', fracao: 0.11 },
  { chave: 'vel', rotulo: 'rn_hidro_col_vel', fracao: 0.1 },
  { chave: 'dncalc', rotulo: 'rn_hidro_col_dncalc', fracao: 0.11 },
  { chave: 'dnatual', rotulo: 'rn_hidro_col_dnatual', fracao: 0.11 },
  { chave: 'decl', rotulo: 'rn_hidro_col_decl', fracao: 0.11 },
] as const;

/** Tabela do dimensionamento hidráulico em mm de papel na caixa da vista. */
export function tabelaDimensionamentoHidraulicoPartsOf(p: Project, vp: SheetViewport, lang: Lang = 'pt'): ViewportParts {
  const out = emptyParts();
  const x0 = vp.at.x + 3;
  const x1 = vp.at.x + vp.size.w - 3;
  const yTop = vp.at.y + vp.size.h - 5;
  const yBottom = vp.at.y + 4;
  const w = x1 - x0;
  const largura = Math.max(0, w);
  const resultado = dimensionamentoHidraulicoDoProjeto(p);
  // Trechos mínimos (2 a 5 cm) são sobras de peças/derivações: somem quando estão sem alerta ou quando um trecho maior já mostra
  // a mesma informação. A carga é acumulada no cálculo, antes deste filtro; trecho curto com alerta próprio continua na tabela.
  const chaveDaLinha = (l: (typeof resultado.linhas)[number]): string => JSON.stringify([l.dominio, l.acumulado, l.dnAtual, l.dnCalculado, l.status]);
  const corridas = new Set(resultado.linhas.filter((l) => l.comprimentoM >= 0.1).map(chaveDaLinha));
  const linhas = resultado.linhas.filter((l) => l.comprimentoM >= 0.1 || (l.status !== 'ok' && !corridas.has(chaveDaLinha(l))));
  const nomeDoTrecho = (tuboId: string, indice: number): string => {
    const e = p.elements[tuboId];
    const mark = isComponent(e) ? e.mark?.trim() : '';
    if (mark) return mark;
    if (/^cm_[a-z0-9]+$/i.test(tuboId)) return t(lang, 'rn_hidro_trecho', { n: indice });
    return tuboId;
  };
  const dec = unitsOf(p).decimalSymbol;
  const linha = (y: number, color = GREY): void => {
    out.paths.push({ pts: [{ x: x0, y }, { x: x1, y }], closed: false, widthMm: 0.15, color });
  };
  out.paths.push({ pts: [{ x: x0, y: yBottom }, { x: x1, y: yBottom }, { x: x1, y: yTop + 5 }, { x: x0, y: yTop + 5 }], closed: true, widthMm: 0.25, color: INK });
  out.texts.push({ at: { x: x0 + 1.5, y: yTop + 1.2 }, text: t(lang, 'rn_sheet_hidro_table'), sizeMm: 2.7, rotation: 0, center: false, color: INK });
  const conferirY = yBottom + 1.2;
  out.texts.push({ at: { x: x0 + 1.5, y: conferirY }, text: t(lang, 'rn_hidro_conferir'), sizeMm: 1.8, rotation: 0, center: false, color: GREY });
  if (linhas.length === 0) {
    out.texts.push({ at: { x: x0 + 1.5, y: yTop - 2.5 }, text: t(lang, 'rn_hidro_vazio'), sizeMm: 2.2, rotation: 0, center: false, color: GREY });
    return out;
  }
  const headerY = yTop - 3.8;
  for (const c of COLUNAS) {
    const x = x0 + largura * COLUNAS.slice(0, COLUNAS.findIndex((x) => x.chave === c.chave)).reduce((s, q) => s + q.fracao, 0);
    out.texts.push({ at: { x: x + 0.8, y: headerY }, text: t(lang, c.rotulo), sizeMm: 1.6, rotation: 0, center: false, color: GREY });
  }
  linha(headerY - 1.8);
  const topoDasLinhas = headerY - 1.8;
  const alturaDisponivel = topoDasLinhas - conferirY - 2;
  const rowH = Math.max(2.4, Math.min(4.2, alturaDisponivel / Math.max(1, linhas.length)));
  const maxLinhas = Math.max(1, Math.floor(alturaDisponivel / rowH));
  linhas.slice(0, maxLinhas).forEach((l, i) => {
    const y = topoDasLinhas - rowH * (i + 0.7);
    const valores: Record<string, string> = {
      trecho: nomeDoTrecho(l.tuboId, i + 1),
      sistema: nomeDoDominio(l.dominio, lang),
      comp: fmtNum(l.comprimentoM, 2, dec),
      carga: fmtNum(l.acumulado, l.dominio === 'esgoto' ? 0 : 1, dec),
      vazao: fmtNum(l.vazaoLps, 2, dec),
      vel: fmtNum(l.velocidadeMs, 2, dec),
      dncalc: l.dnCalculado === null ? '' : String(l.dnCalculado),
      dnatual: l.dnAtual === null ? '' : String(l.dnAtual),
      decl: l.declividadeAtual === null ? '' : fmtNum(l.declividadeAtual, 2, dec),
    };
    for (const c of COLUNAS) {
      const x = x0 + largura * COLUNAS.slice(0, COLUNAS.findIndex((x) => x.chave === c.chave)).reduce((s, q) => s + q.fracao, 0);
      out.texts.push({ at: { x: x + 0.8, y }, text: valores[c.chave] ?? '', sizeMm: 1.9, rotation: 0, center: false, color: INK });
    }
    if (l.subdimensionado) linha(y - rowH * 0.55, INK);
  });
  return out;
}
