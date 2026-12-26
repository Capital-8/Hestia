import {
  FAMILIA_PISO_ANTIDERRAPANTE,
  conjuntoSimbolosAtivo,
  desenharPlacaPlanta,
  itensLegendaPreventivo,
  meiaAlturaLetraMm,
  rotuloLegendaPlaca,
  type Component,
  type Familia,
  type ItemLegendaPreventivo,
  type Project,
  type SheetViewport,
  type SheetViewSource,
} from '@hestia/model';
import { simboloAtivoParaLegenda, simboloDeLegendaDaFamilia } from '@hestia/engine';
import { desenharSimboloNaCaixa } from '../simboloNaLegenda.ts';
import { emptyParts, type SheetPoint, type ViewportParts } from '../types.ts';
import { tituloLegendaMep } from '../mepTables.ts';
import { idsVisiveisNaPlanta } from '../chamadasPlantaBox.ts';
import { t, type Lang } from '../../i18n.ts';

/*
 * Legenda do preventivo na prancha (A-110): os itens saem com o mesmo símbolo real da planta (conjunto ativo/família) e
 * as placas com o pictograma da face, não siglas em caixas. Mantém a caixa e o título da legenda MEP de incêndio.
 */

const INK = '#16181c';
const GREY = '#8a929c';
const TITLE_MM = 4.2;
const BODY_MM = 2.1;
const LINE_MM = 0.15;
const BORDER_MM = 0.25;
const PAD_MM = 4;
const TITLE_H_MM = 12;
const ROW_H_MM = 6;
const TITLE_ROW_H_MM = ROW_H_MM * 2;
/** Linha de base do subtítulo: deixa uma linha inteira de espaço depois do item anterior. */
const TITLE_BASELINE_MM = ROW_H_MM + 2.2;
const MAX_LEGENDA_H_MM = 250;
const COL_W_MM = 130;
const SYMBOL_W_MM = 18;
const SYMBOL_H_MM = 5.4;

type Linha = { item: ItemLegendaPreventivo } | { titulo: 'placas' };

function linhaDe(item: ItemLegendaPreventivo): Linha {
  return { item };
}

/** Linhas na ordem única da legenda (itens primeiro, placas depois), com o subtítulo de placas quando há os dois. */
function linhasDaLegenda(p: Project, view: Extract<SheetViewSource, { kind: 'mepLegend' }>, lang: Lang): Linha[] {
  const todos = itensLegendaPreventivo(p, { ...(view.levelId === undefined ? {} : { levelId: view.levelId }), ...(view.planId === undefined ? {} : { planId: view.planId }), lang });
  // A legenda da folha lista só o que aparece na planta: esconde famílias sem componente visível no nível/planta.
  const visiveis = view.levelId === undefined ? null : idsVisiveisNaPlanta(p, view.levelId, view.planId);
  const naPlanta = visiveis === null ? todos : todos.filter((i) => i.componentes.some((id) => visiveis.has(id)));
  const itens = naPlanta.filter((i) => i.placa === undefined);
  const placas = naPlanta.filter((i) => i.placa !== undefined);
  const out: Linha[] = itens.map(linhaDe);
  if (placas.length > 0) {
    if (itens.length > 0) out.push({ titulo: 'placas' });
    for (const placa of placas) out.push({ item: placa });
  }
  return out;
}

interface PaginacaoLegenda {
  colunas: Linha[][];
  faltamItens: number;
}

/** Reparte as linhas nas colunas disponíveis (mesma regra do desenho) e conta os itens que não couberam. */
function paginarLinhas(linhas: readonly Linha[], colMax: number, alturaMm: number): PaginacaoLegenda {
  const yInicio = alturaMm - PAD_MM - TITLE_H_MM - 4.5;
  const yMin = PAD_MM + 4;
  const colunas: Linha[][] = [[]];
  let col = 0;
  let y = yInicio;
  let i = 0;
  for (; i < linhas.length; i++) {
    const linha = linhas[i]!;
    const ehTitulo = 'titulo' in linha;
    const passo = ehTitulo ? TITLE_ROW_H_MM : ROW_H_MM;
    if (y - passo < yMin) {
      if (col + 1 >= colMax) break;
      const proximoY = yInicio;
      if (proximoY - passo < yMin) break;
      col++;
      colunas.push([]);
      y = proximoY;
    }
    colunas[col]!.push(linha);
    y -= passo;
  }
  let faltamItens = 0;
  for (; i < linhas.length; i++) if ('item' in linhas[i]!) faltamItens++;
  return { colunas, faltamItens };
}

/** Altura mínima, em mm de papel, para todas as linhas numa única coluna (mesmos passos e margens do desenho). */
function alturaNecessariaUmaColuna(linhas: readonly Linha[]): number {
  let consumido = 0;
  let fim = 0;
  for (const linha of linhas) {
    const ehTitulo = 'titulo' in linha;
    const passo = ehTitulo ? TITLE_ROW_H_MM : ROW_H_MM;
    fim = Math.max(fim, PAD_MM + 4 + passo + consumido);
    consumido += passo;
  }
  return Math.max(35.5, fim + PAD_MM + TITLE_H_MM + 4.5);
}

/** Tamanho da caixa da legenda do preventivo (mm de papel) que cabe todos os itens: colunas extras até 250 mm de altura. */
export function legendaPreventivoSizeMm(p: Project, view: Extract<SheetViewSource, { kind: 'mepLegend' }>, lang: Lang = 'pt'): { w: number; h: number } {
  const linhas = linhasDaLegenda(p, view, lang);
  const natural = alturaNecessariaUmaColuna(linhas);
  if (natural <= MAX_LEGENDA_H_MM) return { w: COL_W_MM, h: natural };
  const { colunas } = paginarLinhas(linhas, Number.MAX_SAFE_INTEGER, MAX_LEGENDA_H_MM);
  return { w: Math.max(1, colunas.length) * COL_W_MM, h: MAX_LEGENDA_H_MM };
}

/** Círculo com o número único da legenda, centrado em `at`. */
function numero(out: ViewportParts, at: SheetPoint, numeroTexto: number): void {
  const r = 2.4;
  const pts = Array.from({ length: 20 }, (_, i) => {
    const a = (2 * Math.PI * i) / 20;
    return { x: at.x + r * Math.cos(a), y: at.y + r * Math.sin(a) };
  });
  out.paths.push({ pts, closed: true, widthMm: LINE_MM, color: INK });
  out.texts.push({ at: { x: at.x, y: at.y - meiaAlturaLetraMm(1.8) }, text: String(numeroTexto), sizeMm: 1.8, rotation: 0, center: true, color: INK });
}

/** Símbolo real do item (o mesmo desenho da planta) dentro da caixa. */
function simboloDoItem(out: ViewportParts, p: Project, item: ItemLegendaPreventivo, caixa: { x: number; y: number; w: number; h: number }, lang: Lang): void {
  if (item.familiaId === FAMILIA_PISO_ANTIDERRAPANTE) {
    const cx = caixa.x + caixa.w / 2;
    const cy = caixa.y + caixa.h / 2;
    const pts = Array.from({ length: 20 }, (_, i) => {
      const a = (i / 20) * Math.PI * 2;
      return { x: cx + Math.cos(a) * 2.2, y: cy + Math.sin(a) * 2.2 };
    });
    out.paths.push({ pts, closed: true, widthMm: LINE_MM, color: '#1f7a3a' });
    out.texts.push({ at: { x: cx, y: cy - meiaAlturaLetraMm(1.7) }, text: 'PAI', sizeMm: 1.7, rotation: 0, center: true, color: '#1f7a3a' });
    return;
  }
  const conjunto = conjuntoSimbolosAtivo(p);
  const simbolo = simboloAtivoParaLegenda(p, item.familiaId, conjunto);
  if (simbolo) {
    desenharSimboloNaCaixa(out, simbolo, caixa, INK);
    return;
  }
  // Sem símbolo no conjunto/família: usa o desenho de planta da família, nunca a sigla em texto solto.
  const componente = item.componentes.map((id) => p.elements[id]).find((e): e is Component => e?.kind === 'component');
  const familia: Familia | undefined = componente ? p.componentFamilies?.[componente.familyId] : undefined;
  if (familia?.simbolos?.some((s) => s.vistas.includes('planta'))) {
    const daFamilia = simboloDeLegendaDaFamilia({ componentFamilies: { [familia.id]: familia } }, familia.id);
    if (daFamilia) {
      desenharSimboloNaCaixa(out, daFamilia, caixa, INK);
      return;
    }
  }
  void lang;
}

/** Pictograma da face da placa reduzido à caixa da legenda (sem a chamada nem a anotação externas). */
function pictogramaDaPlaca(out: ViewportParts, p: Project, item: ItemLegendaPreventivo, caixa: { x: number; y: number; w: number; h: number }, lang: Lang): void {
  const placa = item.placa;
  if (!placa) return;
  const origem = p.elements[placa.componentes[0] ?? item.componentes[0] ?? ''] as Component | undefined;
  const base: Component = origem ?? {
    id: 'legenda_placa', kind: 'component', familyId: item.familiaId, typeId: null, levelId: '',
    order: 0, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: '',
  };
  const c: Component = { ...base, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, chamadaPlaca: undefined };
  const desenho = desenharPlacaPlanta(c, placa.dados, { escala: 100, modo: 'deitada', numero: item.numero, lang, corTinta: INK });
  const xs = desenho.caixa.map((q) => q[0]);
  const ys = desenho.caixa.map((q) => q[1]);
  const bx0 = Math.min(...xs);
  const bx1 = Math.max(...xs);
  const by0 = Math.min(...ys);
  const by1 = Math.max(...ys);
  const margem = 0.8;
  const dw = Math.max(1e-9, bx1 - bx0);
  const dh = Math.max(1e-9, by1 - by0);
  const escala = Math.min((caixa.w - margem * 2) / dw, (caixa.h - margem * 2) / dh);
  const ox = caixa.x + caixa.w / 2 - ((bx0 + bx1) / 2) * escala;
  const oy = caixa.y + caixa.h / 2 - ((by0 + by1) / 2) * escala;
  const mv = (q: [number, number]): SheetPoint => ({ x: ox + q[0] * escala, y: oy + q[1] * escala });
  const dentro = (q: [number, number]): boolean => q[0] >= bx0 - 1e-6 && q[0] <= bx1 + 1e-6 && q[1] >= by0 - 1e-6 && q[1] <= by1 + 1e-6;
  for (const f of desenho.fills) {
    if (!f.anel.every(dentro)) continue;
    const furos = (f.furos ?? []).filter((h) => h.every(dentro));
    out.fills.push({ polygons: [[f.anel.map(mv), ...furos.map((h) => h.map(mv))]], color: f.cor });
  }
  for (const s of desenho.strokes) {
    if (!s.pts.every(dentro)) continue;
    out.paths.push({ pts: s.pts.map(mv), closed: s.fechado, widthMm: LINE_MM, color: s.cor, ...(s.tracejado ? { dashMm: [1.2, 0.8] as [number, number] } : {}) });
  }
  for (const tx of desenho.texts) {
    if (!dentro(tx.at)) continue;
    const at = mv(tx.at);
    out.texts.push({ at, text: tx.texto, sizeMm: Math.max(0.7, Math.min(2, tx.fonteMm)), rotation: tx.rotacao ?? 0, center: tx.centro === true, color: tx.cor });
  }
}

/** Legenda do preventivo (parte incêndio/sinalização) na caixa da vista. */
export function legendaPreventivoPartsOf(p: Project, vp: SheetViewport, view: Extract<SheetViewSource, { kind: 'mepLegend' }>, lang: Lang = 'pt'): ViewportParts {
  const out = emptyParts();
  const x0 = vp.at.x + PAD_MM;
  const x1 = vp.at.x + vp.size.w - PAD_MM;
  const yTop = vp.at.y + vp.size.h - PAD_MM;
  const yBottom = vp.at.y + PAD_MM;
  out.texts.push({ at: { x: x0, y: yTop - 3.2 }, text: tituloLegendaMep(p, view, lang), sizeMm: TITLE_MM, rotation: 0, center: false, color: INK });
  out.paths.push({ pts: [{ x: x0, y: yTop - TITLE_H_MM }, { x: x1, y: yTop - TITLE_H_MM }], closed: false, widthMm: LINE_MM, color: INK });
  const linhas = linhasDaLegenda(p, view, lang);
  if (linhas.length === 0) {
    out.texts.push({ at: { x: x0, y: yTop - TITLE_H_MM - 4.5 }, text: t(lang, 'rn_sheet_empty'), sizeMm: BODY_MM, rotation: 0, center: false, color: GREY });
  }
  const colMax = Math.max(1, Math.floor((vp.size.w + 1e-6) / COL_W_MM));
  const { colunas, faltamItens } = paginarLinhas(linhas, colMax, vp.size.h);
  for (let col = 0; col < colunas.length; col++) {
    const colX0 = vp.at.x + col * COL_W_MM + PAD_MM;
    let y = yTop - TITLE_H_MM - 4.5;
    for (const linha of colunas[col]!) {
      if ('titulo' in linha) {
        out.texts.push({ at: { x: colX0, y: y - TITLE_BASELINE_MM }, text: t(lang, 'rn_sheet_legend_plates'), sizeMm: 2.5, rotation: 0, center: false, color: GREY });
        y -= TITLE_ROW_H_MM;
        continue;
      }
      const cy = y - ROW_H_MM / 2;
      const caixa = { x: colX0, y: cy - SYMBOL_H_MM / 2, w: SYMBOL_W_MM, h: SYMBOL_H_MM };
      if (linha.item.placa) pictogramaDaPlaca(out, p, linha.item, caixa, lang);
      else simboloDoItem(out, p, linha.item, caixa, lang);
      const xNum = colX0 + SYMBOL_W_MM + 4;
      numero(out, { x: xNum, y: cy }, linha.item.numero);
      const rotulo = linha.item.placa ? rotuloLegendaPlaca(linha.item.placa, lang) : linha.item.rotulo;
      out.texts.push({ at: { x: xNum + 4.5, y: cy - 0.75 }, text: rotulo, sizeMm: BODY_MM, rotation: 0, center: false, color: INK });
      y -= ROW_H_MM;
    }
  }
  if (faltamItens > 0) {
    const xUlt = vp.at.x + Math.max(0, colunas.length - 1) * COL_W_MM + PAD_MM;
    out.texts.push({
      at: { x: xUlt, y: yBottom + 2.2 },
      text: t(lang, 'rn_sheet_legend_missing_items', { n: faltamItens }),
      sizeMm: BODY_MM, rotation: 0, center: false, color: INK,
    });
  }
  for (let ci = 1; ci < colMax; ci++) {
    const xSep = vp.at.x + ci * COL_W_MM;
    out.paths.push({ pts: [{ x: xSep, y: yBottom }, { x: xSep, y: yTop + 1 }], closed: false, widthMm: LINE_MM, color: GREY });
  }
  out.paths.push({ pts: [{ x: x0, y: yBottom }, { x: x1, y: yBottom }, { x: x1, y: yTop + 2 }, { x: x0, y: yTop + 2 }], closed: true, widthMm: BORDER_MM, color: INK });
  return out;
}
