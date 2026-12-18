/* eslint-disable max-lines -- legenda e tabelas MEP no mesmo módulo; cresceu com as linhas de eletroduto da legenda. */
import {
  dimensionarProjeto,
  linhasQuantitativoPreventivoCompleto,
  listarOpcoesQuadroDeCargas,
  montarQuadroDeCargas,
  quantitativosEletricosDoProjeto,
  quantitativosHidraulicosDoProjeto,
  type QuantitativosEletricos,
  type QuantitativosHidraulicos,
} from '@hestia/engine';
import {
  CAMPOS_ESPECIFICACAO,
  RAIO_CHAMADA_PLACA_MM,
  FAMILIA_PISO_ANTIDERRAPANTE,
  conjuntoSimbolosAtivo,
  especificacaoDoEquipamento,
  legendaDaVista,
  itensLegendaPreventivo,
  nomeDoTipoPreventivo,
  notasGeraisPreventivo,
  rotuloCampoEspecificacao,
  rotuloColunaNotasPreventivo,
  rotuloLegendaPlaca,
  tituloNotasGeraisPreventivo,
  tituloQuadroEspecificacao,
  unidadesPisoAntiderrapante,
  unitsOf,
  type Project,
  type SheetViewport,
  type SheetViewSource,
} from '@hestia/model';
import { simboloAtivoParaLegenda } from '@hestia/engine';
import { desenharSimboloNaCaixa } from './simboloNaLegenda.ts';
import { larguraTexto } from './preventivo/desenho.ts';
import { fmtNumLang as fmtNum, nomeSimboloEletrico, t, type Lang } from '../i18n.ts';
import { emptyParts, type SheetPoint, type SheetText, type ViewportParts } from './types.ts';

/*
 * Legendas e tabelas MEP na prancha (G4 da vistoria de 11/12): legenda elétrica automática das famílias usadas na vista,
 * quadro de cargas e quantitativos elétricos/hidráulicos desenhados em mm de papel, como o quadro geral de áreas. O título
 * e os cabeçalhos vêm do i18n do render (sete idiomas); os valores são os mesmos do projeto, sem cálculo novo.
 */

const INK = '#16181c';
const GREY = '#8a929c';
const TITLE_MM = 3.2;
const HEAD_MM = 2;
const BODY_MM = 1.9;
const NOTE_MM = 1.65;
const LINE_MM = 0.15;
const BORDER_MM = 0.25;
const PAD_MM = 3;
const TITLE_H_MM = 10;
const HEAD_H_MM = 6;
const ROW_H_MM = 5;
const NOTE_H_MM = 9;

export type TabelaMep = 'eletrico' | 'hidraulico' | 'placas' | 'incendio';

/** Tamanho da caixa (mm de papel) de cada tipo de legenda/tabela, já contando as linhas. */
export interface TamanhoTabelaMep {
  w: number;
  h: number;
}

const tituloDe = (view: SheetViewSource, lang: Lang): string => {
  if (view.kind === 'mepLegend') return t(lang, 'rn_sheet_legend_electrical');
  if (view.kind === 'loadSchedule') return t(lang, 'rn_sheet_load_schedule');
  if (view.kind === 'mepTable') return t(lang, view.table === 'eletrico' ? 'rn_sheet_mep_table_electrical' : view.table === 'hidraulico' ? 'rn_sheet_mep_table_hydraulic' : view.table === 'incendio' ? 'rn_sheet_fire_table' : 'rn_sheet_plate_table');
  if (view.kind === 'preventivoTable') return tituloQuadroEspecificacao(view.equipamento, lang);
  if (view.kind === 'preventivoNotes') return tituloNotasGeraisPreventivo(lang);
  return '';
};

/** Uma célula já formatada (texto + alinhamento à direita quando número). */
interface Celula {
  texto: string;
  direita?: boolean;
}

interface LinhaTabela {
  celulas: Celula[];
  /** Linha de total/negrito: só recebe uma linha acima, como no quadro de áreas. */
  forte?: boolean;
}

interface ConteudoTabela {
  titulo: string;
  colunas: string[];
  larguras: number[];
  linhas: LinhaTabela[];
  larguraMm: number;
}

const decimal = (p: Project): ',' | '.' => unitsOf(p).decimalSymbol;
const numero = (p: Project, n: number, casas: number): string => fmtNum(n, casas, decimal(p));
const ou = (texto: string | null | undefined, vazio = '-'): string => (texto && texto.length > 0 ? texto : vazio);

/** Linhas do quadro de cargas, com a sugestão do dimensionamento básico (a conferir). */
function conteudoQuadroDeCargas(p: Project, view: Extract<SheetViewSource, { kind: 'loadSchedule' }>, lang: Lang): ConteudoTabela {
  const opcoes = listarOpcoesQuadroDeCargas(p);
  const quadroId = view.quadroId === undefined ? (opcoes[0]?.quadroId ?? null) : view.quadroId;
  const quadro = montarQuadroDeCargas(p, quadroId);
  const dim = dimensionarProjeto(p);
  const linhas: LinhaTabela[] = quadro.linhas.map((l) => {
    const d = dim[l.circuitoId]?.final;
    return {
      celulas: [
        { texto: l.nome },
        { texto: ou(l.notas.trim() ? `${l.tipo}: ${l.notas.trim()}` : l.tipo) },
        { texto: String(l.tensao), direita: true },
        { texto: String(l.pontos.tomadas + l.pontos.interruptores + l.pontos.luminarias + l.pontos.outros), direita: true },
        { texto: `${numero(p, l.potenciaVA, 0)} VA`, direita: true },
        { texto: l.comprimentoM === null ? '—' : `${numero(p, l.comprimentoM, 2)} m`, direita: true },
        { texto: d?.secaoSugeridaMm2 === null || d?.secaoSugeridaMm2 === undefined ? '-' : `${numero(p, d.secaoSugeridaMm2, 1)} mm²`, direita: true }, // units-ok: seção sugerida do condutor em mm² (grandeza técnica fixa)
        { texto: d?.disjuntorSugeridoA === null || d?.disjuntorSugeridoA === undefined ? '-' : `${numero(p, d.disjuntorSugeridoA, 0)} A`, direita: true },
        { texto: d?.quedaPct === null || d?.quedaPct === undefined ? '-' : `${numero(p, d.quedaPct, 2)}%`, direita: true },
      ],
    };
  });
  linhas.push({
    forte: true,
    celulas: [
      { texto: `${quadro.circuitos} circuito(s)` },
      { texto: `${numero(p, quadro.totalVA, 0)} VA` },
      { texto: '' },
    ],
  });
  return {
    titulo: `${tituloDe(view, lang)} — ${quadro.nome}`,
    colunas: [
      t(lang, 'rn_col_circuit'),
      t(lang, 'rn_col_description'),
      t(lang, 'rn_col_voltage'),
      t(lang, 'rn_col_points'),
      t(lang, 'rn_col_power'),
      t(lang, 'rn_col_length'),
      t(lang, 'rn_col_conductor'),
      t(lang, 'rn_col_breaker'),
      t(lang, 'rn_col_drop'),
    ],
    larguras: [16, 58, 16, 14, 26, 26, 28, 26, 20],
    linhas,
    larguraMm: 230,
  };
}

/** Linhas do quantitativo elétrico, achatadas como na janela: projeto e circuitos, sem repetir o item. */
function linhasQuantitativoEletrico(q: QuantitativosEletricos, p: Project, lang: Lang): LinhaTabela[] {
  const linhas: LinhaTabela[] = [];
  const add = (escopo: string, grupo: string, item: string, quantidade: number, medida: number | null, unidade: 'm' | 'VA' | null): void => {
    linhas.push({
      celulas: [
        { texto: escopo },
        { texto: grupo },
        { texto: item },
        { texto: String(quantidade), direita: true },
        { texto: medida === null ? '' : numero(p, medida, unidade === 'm' ? 2 : 0), direita: true },
        { texto: unidade ?? '' },
      ],
    });
  };
  const dn = (b: number | null): string => (b === null ? t(lang, 'rn_sheet_no_scale') : `DN ${Math.round(b)}`);
  for (const l of q.eletrodutos) add('Projeto', 'Eletroduto', dn(l.bitola), l.trechos, l.comprimentoM, 'm');
  for (const l of q.curvas) add('Projeto', 'Curva', dn(l.bitola), l.quantidade, null, null);
  for (const l of q.luvas) add('Projeto', 'Luva', dn(l.bitola), l.quantidade, null, null);
  for (const l of q.caixas) add('Projeto', 'Caixa', l.nome, l.quantidade, null, null);
  for (const l of q.quadros) add('Projeto', 'Quadro', l.nome, 1, null, null);
  add('Projeto', 'Ponto', 'Tomada', q.pontos.tomadas, null, null);
  add('Projeto', 'Ponto', 'Interruptor', q.pontos.interruptores, null, null);
  add('Projeto', 'Ponto', 'Luminária', q.pontos.luminarias, null, null);
  for (const c of q.circuitos) {
    const pontos = c.pontos.tomadas + c.pontos.interruptores + c.pontos.luminarias + c.pontos.outros;
    add(c.nome, 'Potência', `${c.rotuloTipo}, ${pontos} ponto(s)`, pontos, c.totalVA, 'VA');
  }
  return linhas.filter((l) => l.celulas[3]?.texto !== '0');
}

function linhasQuantitativoHidraulico(q: QuantitativosHidraulicos, p: Project): LinhaTabela[] {
  const linhas: LinhaTabela[] = [];
  const dn = (b: number | null): string => (b === null ? '-' : `DN ${Math.round(b)}`);
  for (const l of q.tubos) linhas.push({ celulas: [{ texto: 'Tubo' }, { texto: `${l.nome}, ${dn(l.bitola)}` }, { texto: String(l.trechos), direita: true }, { texto: numero(p, l.comprimentoM, 2), direita: true }, { texto: '' }] });
  for (const l of q.conexoes) linhas.push({ celulas: [{ texto: l.categoria }, { texto: `${l.nome}, ${dn(l.bitola)}${l.bitola2 !== null ? ` x ${dn(l.bitola2)}` : ''}` }, { texto: String(l.quantidade), direita: true }, { texto: '', }, { texto: '' }] });
  if (q.totalBarras > 0) linhas.push({ forte: true, celulas: [{ texto: 'Total' }, { texto: 'Barras compradas e sobra' }, { texto: String(q.totalBarras), direita: true }, { texto: numero(p, q.totalTubosM, 2), direita: true }, { texto: numero(p, q.totalSobraM, 2), direita: true }] });
  return linhas;
}

function conteudoMepTable(p: Project, view: Extract<SheetViewSource, { kind: 'mepTable' }>, lang: Lang): ConteudoTabela {
  if (view.table === 'eletrico') {
    return {
      titulo: tituloDe(view, lang),
      colunas: [t(lang, 'rn_col_circuit'), t(lang, 'rn_col_group'), t(lang, 'rn_col_item'), t(lang, 'rn_col_quantity'), t(lang, 'rn_col_measure'), t(lang, 'rn_col_unit')],
      larguras: [28, 34, 68, 20, 22, 14],
      linhas: linhasQuantitativoEletrico(quantitativosEletricosDoProjeto(p), p, lang),
      larguraMm: 210,
    };
  }
  if (view.table === 'placas') {
    return {
      titulo: tituloDe(view, lang),
      colunas: [t(lang, 'rn_col_no'), t(lang, 'rn_col_description'), t(lang, 'rn_col_quantity')],
      larguras: [16, 150, 24],
      linhas: itensLegendaPreventivo(p, { lang })
        .filter((i) => i.placa !== undefined)
        .map((i) => ({
          celulas: [{ texto: String(i.numero) }, { texto: i.rotulo }, { texto: String(i.quantidade), direita: true }],
        })),
      larguraMm: 200,
    };
  }
  if (view.table === 'incendio') {
    return {
      titulo: tituloDe(view, lang),
      colunas: [t(lang, 'rn_col_no'), t(lang, 'rn_col_description'), t(lang, 'rn_col_type'), t(lang, 'rn_col_quantity')],
      larguras: [14, 116, 34, 24],
      linhas: linhasQuantitativoPreventivoCompleto(p, lang).map((l) => ({
        celulas: [
          { texto: l.numero === undefined ? '' : String(l.numero) },
          { texto: l.rotulo },
          { texto: l.unidade === 'm' ? 'm' : l.tipoId === 'combinacao' ? '' : nomeDoTipoPreventivo(p, l.familiaId, l.tipoId, lang) },
          {
            texto: l.unidade === 'm'
              ? `${numero(p, l.quantidade, 1)} m`
              : l.unidade === 'm2'
                ? `${numero(p, l.quantidade, 2)} m² · ${unidadesPisoAntiderrapante(l.unidades ?? 0, lang)}`
                : String(l.quantidade),
            direita: true,
          },
        ],
      })),
      larguraMm: 200,
    };
  }
  return {
    titulo: tituloDe(view, lang),
    colunas: [t(lang, 'rn_col_group'), t(lang, 'rn_col_item'), t(lang, 'rn_col_quantity'), t(lang, 'rn_col_length'), t(lang, 'rn_col_remainder')],
    larguras: [34, 84, 22, 28, 24],
    linhas: linhasQuantitativoHidraulico(quantitativosHidraulicosDoProjeto(p), p),
    larguraMm: 200,
  };
}

/** Linhas numeradas da legenda de incêndio (itens e placas) da vista, na ordem única 1..N. */
function itensLegendaIncendioDaVista(p: Project, levelId: string | undefined, lang: Lang) {
  return itensLegendaPreventivo(p, { ...(levelId === undefined ? {} : { levelId }), lang });
}

/** A legenda do pavimento só tem placas de sinalização (sem símbolo elétrico nem de incêndio): o título e o rótulo são os da sinalização. */
export function legendaSoDePlacas(p: Project, levelId?: string, planId?: string): boolean {
  if (legendaDaVista(p, levelId, planId).length > 0) return false;
  const itens = itensLegendaIncendioDaVista(p, levelId, 'pt');
  return itens.length > 0 && itens.every((i) => i.placa !== undefined);
}

/** Número de linhas extras (itens + placas) da legenda automática da vista. */
function linhasExtrasLegenda(p: Project, levelId: string | undefined, lang: Lang): number {
  const itens = itensLegendaIncendioDaVista(p, levelId, lang);
  return itens.length + (itens.length > 0 ? 2 : 0);
}

function conteudoPreventivoTable(p: Project, view: Extract<SheetViewSource, { kind: 'preventivoTable' }>, lang: Lang): ConteudoTabela {
  const valores = especificacaoDoEquipamento(p, view.equipamento, lang);
  return {
    titulo: tituloDe(view, lang),
    colunas: CAMPOS_ESPECIFICACAO.map((campo) => rotuloCampoEspecificacao(campo, lang)),
    larguras: [62, 34, 46, 54],
    linhas: [{ celulas: CAMPOS_ESPECIFICACAO.map((campo) => ({ texto: valores[campo] })) }],
    larguraMm: 200,
  };
}

function conteudoPreventivoNotes(p: Project, view: Extract<SheetViewSource, { kind: 'preventivoNotes' }>, lang: Lang): ConteudoTabela {
  const linhas = notasGeraisPreventivo(p, lang);
  return {
    titulo: tituloDe(view, lang),
    colunas: [t(lang, 'rn_col_no'), rotuloColunaNotasPreventivo(lang)],
    larguras: [16, 180],
    linhas: linhas.length === 0
      ? [{ celulas: [{ texto: '—' }, { texto: t(lang, 'rn_sheet_empty') }] }]
      : linhas.map((texto, i) => ({ celulas: [{ texto: String(i + 1) }, { texto }] })),
    larguraMm: 200,
  };
}

function conteudoTabela(p: Project, view: SheetViewSource, lang: Lang): ConteudoTabela | null {
  if (view.kind === 'loadSchedule') return conteudoQuadroDeCargas(p, view, lang);
  if (view.kind === 'mepTable') return conteudoMepTable(p, view, lang);
  if (view.kind === 'preventivoTable') return conteudoPreventivoTable(p, view, lang);
  if (view.kind === 'preventivoNotes') return conteudoPreventivoNotes(p, view, lang);
  return null;
}

/** Tamanho (mm de papel) da legenda/tabela, contando as linhas — o mesmo usado na inserção e no desenho. */
export function mepSheetSizeMm(p: Project, view: SheetViewSource, lang: Lang = 'pt'): TamanhoTabelaMep | null {
  if (view.kind === 'mepLegend') {
    const linhas = legendaDaVista(p, view.levelId, view.planId).length + linhasExtrasLegenda(p, view.levelId, lang);
    return { w: 130, h: TITLE_H_MM + HEAD_H_MM + Math.max(1, linhas) * 6 + PAD_MM * 2 + 2 };
  }
  const conteudo = conteudoTabela(p, view, lang);
  if (!conteudo) return null;
  return {
    w: conteudo.larguraMm,
    h: TITLE_H_MM + HEAD_H_MM + Math.max(1, conteudo.linhas.length) * ROW_H_MM + NOTE_H_MM + PAD_MM * 2 + 4,
  };
}

const texto = (at: SheetPoint, texto: string, sizeMm: number, color = INK, center = false, rotation = 0): SheetText => ({ at, text: texto, sizeMm, rotation, center, color });

function linha(out: ViewportParts, x0: number, x1: number, y: number, color = GREY, widthMm = LINE_MM): void {
  out.paths.push({ pts: [{ x: x0, y }, { x: x1, y }], closed: false, widthMm, color });
}

/**
 * Texto de uma célula sempre dentro da coluna: alinha à esquerda ou à direita pela largura estimada e, se não couber,
 * reduz o corpo antes de cortar com reticências. Devolve o texto já desenhado.
 */
function textoDaCelula(
  out: ViewportParts,
  xEsq: number,
  xDir: number,
  y: number,
  valor: string,
  tamanho: number,
  cor: string,
  direita: boolean,
): void {
  if (valor === '') return;
  const disp = Math.max(0.2, xDir - xEsq - 2);
  let textoFinal = valor;
  let tam = tamanho;
  const w0 = larguraTexto(textoFinal, tam);
  if (w0 > disp) {
    tam = Math.max(1.05, (tam * disp) / w0);
    if (larguraTexto(textoFinal, tam) > disp) {
      while (textoFinal.length > 1 && larguraTexto(`${textoFinal}…`, tam) > disp) textoFinal = textoFinal.slice(0, -1);
      if (textoFinal.length < valor.length) textoFinal = `${textoFinal}…`;
    }
  }
  const largura = larguraTexto(textoFinal, tam);
  const x = direita ? xDir - 2 - largura : xEsq + 1;
  out.texts.push({ at: { x, y }, text: textoFinal, sizeMm: tam, rotation: 0, center: false, color: cor });
}

/** Desenha a tabela na caixa da vista; as colunas usam as larguras pedidas (mm) e a última absorve a sobra. */
function desenharTabela(out: ViewportParts, vp: SheetViewport, conteudo: ConteudoTabela, lang: Lang): void {
  const x0 = vp.at.x + PAD_MM;
  const x1 = vp.at.x + vp.size.w - PAD_MM;
  const yTop = vp.at.y + vp.size.h - PAD_MM;
  const yBottom = vp.at.y + PAD_MM;
  out.texts.push(texto({ x: x0, y: yTop - 2.5 }, conteudo.titulo, TITLE_MM));
  const total = conteudo.larguras.reduce((s, w) => s + w, 0);
  const escala = (x1 - x0) / Math.max(1, total);
  let cx = x0;
  const xs: number[] = [];
  for (const w of conteudo.larguras) {
    xs.push(cx);
    cx += w * escala;
  }
  const headY = yTop - TITLE_H_MM - 2;
  conteudo.colunas.forEach((col, i) => textoDaCelula(out, xs[i]!, xs[i + 1] ?? x1, headY, col, HEAD_MM, GREY, false));
  linha(out, x0, x1, headY - 2, INK);
  let y = headY - HEAD_H_MM;
  for (const l of conteudo.linhas) {
    if (y - ROW_H_MM < yBottom + NOTE_H_MM) {
      out.texts.push(texto({ x: x0, y: yBottom + NOTE_H_MM - 2 }, '…', BODY_MM, GREY));
      break;
    }
    l.celulas.forEach((c, i) => {
      const x = xs[i] ?? x0;
      textoDaCelula(out, x, xs[i + 1] ?? x1, y - 1.6, c.texto, BODY_MM, INK, c.direita === true);
    });
    if (l.forte) linha(out, x0, x1, y - 0.8, INK);
    y -= ROW_H_MM;
  }
  out.paths.push({ pts: [{ x: x0, y: yBottom }, { x: x1, y: yBottom }, { x: x1, y: yTop + 1 }, { x: x0, y: yTop + 1 }], closed: true, widthMm: BORDER_MM, color: INK });
  out.texts.push(texto({ x: x0, y: yBottom + 2 }, t(lang, 'rn_sheet_mep_check'), NOTE_MM, GREY));
}

/** Rótulo da linha da legenda no idioma pedido, com o nome traduzido do desenho e a altura das variantes usadas. */
function rotuloDaLegenda(p: Project, item: { familiaId: string; rotulo: string; chave?: string; variante?: string; alturaMm?: number; alturasMm?: number[] }, lang: Lang): string {
  const nome = nomeSimboloEletrico(lang, item.chave ?? item.familiaId, item.rotulo);
  const alturas = item.alturasMm ?? (item.alturaMm === undefined ? [] : [item.alturaMm]);
  if (item.variante !== undefined && alturas.length > 0) {
    const texto = alturas.map((mm) => `${numero(p, mm / 1000, 2)} m`).join(' / ');
    return `${nome} (${texto})`;
  }
  return nome;
}

/** Legenda elétrica automática: uma linha por família/variante usada, com o símbolo em caixa e o rótulo. */
function desenharLegenda(out: ViewportParts, p: Project, vp: SheetViewport, view: Extract<SheetViewSource, { kind: 'mepLegend' }>, lang: Lang): void {
  const x0 = vp.at.x + PAD_MM;
  const x1 = vp.at.x + vp.size.w - PAD_MM;
  const yTop = vp.at.y + vp.size.h - PAD_MM;
  const yBottom = vp.at.y + PAD_MM;
  const itens = legendaDaVista(p, view.levelId, view.planId);
  const incendioTodos = itensLegendaIncendioDaVista(p, view.levelId, lang);
  const incendio = incendioTodos.filter((i) => i.placa === undefined);
  const placas = incendioTodos.filter((i) => i.placa !== undefined);
  // Só placas no pavimento: o título é o da sinalização, não o da legenda elétrica.
  out.texts.push(texto({ x: x0, y: yTop - 2.5 }, legendaSoDePlacas(p, view.levelId, view.planId) ? t(lang, 'rn_sheet_legend_plates') : tituloDe(view, lang), TITLE_MM));
  const conjunto = conjuntoSimbolosAtivo(p, { planId: view.planId });
  linha(out, x0, x1, yTop - TITLE_H_MM, INK);
  let y = yTop - TITLE_H_MM - 4.5;
  if (itens.length === 0 && incendio.length === 0 && placas.length === 0) out.texts.push(texto({ x: x0, y }, t(lang, 'rn_sheet_empty'), BODY_MM, GREY));
  for (const item of itens) {
    const boxW = 15;
    out.paths.push({ pts: [{ x: x0, y: y - 4.2 }, { x: x0 + boxW, y: y - 4.2 }, { x: x0 + boxW, y: y + 1.2 }, { x: x0, y: y + 1.2 }], closed: true, widthMm: LINE_MM, color: GREY });
    if (item.linha !== undefined) {
      out.paths.push({
        pts: [{ x: x0 + 2, y: y - 1.5 }, { x: x0 + boxW - 2, y: y - 1.5 }],
        closed: false,
        widthMm: LINE_MM,
        color: INK,
        ...(item.linha === 'tracejada' ? { dashMm: [2, 1] as [number, number] } : {}),
      });
    } else {
      const simbolo = simboloAtivoParaLegenda(p, item.familiaId, conjunto, item.variante);
      if (simbolo) desenharSimboloNaCaixa(out, simbolo, { x: x0, y: y - 4.2, w: boxW, h: 5.4 }, INK);
      else out.texts.push(texto({ x: x0 + boxW / 2, y: y - 2.7 }, item.simbolo, BODY_MM, INK, true));
    }
    out.texts.push(texto({ x: x0 + boxW + 2, y: y - 1.3 }, rotuloDaLegenda(p, item, lang), BODY_MM, INK));
    y -= 6;
    if (y - 5 < yBottom) break;
  }
  if (y - 5 >= yBottom && incendio.length > 0) {
    out.texts.push(texto({ x: x0, y: y - 2.2 }, t(lang, 'rn_sheet_legend_fire'), HEAD_MM, GREY));
    y -= HEAD_H_MM + 1;
    for (const item of incendio) {
      if (y - 5 < yBottom) break;
      const boxW = 15;
      out.paths.push({ pts: [{ x: x0, y: y - 4.2 }, { x: x0 + boxW, y: y - 4.2 }, { x: x0 + boxW, y: y + 1.2 }, { x: x0, y: y + 1.2 }], closed: true, widthMm: LINE_MM, color: GREY });
      if (item.familiaId === FAMILIA_PISO_ANTIDERRAPANTE) {
        const pisoCentro = { x: x0 + boxW / 2, y: y - 1.5 };
        const pts = Array.from({ length: 20 }, (_, i) => {
          const a = (i / 20) * Math.PI * 2;
          return { x: pisoCentro.x + Math.cos(a) * 2.2, y: pisoCentro.y + Math.sin(a) * 2.2 };
        });
        out.paths.push({ pts, closed: true, widthMm: LINE_MM, color: '#1f7a3a' });
        out.texts.push(texto({ x: pisoCentro.x, y: pisoCentro.y - 0.7 }, 'PAI', NOTE_MM, '#1f7a3a', true));
      } else {
        out.texts.push(texto({ x: x0 + boxW / 2, y: y - 2.7 }, item.simbolo ?? '', BODY_MM, INK, true));
      }
      const cx = x0 + boxW + 5;
      const cy = y - 1.6;
      const raio = 2.2;
      const pts = Array.from({ length: 20 }, (_, i) => ({ x: cx + raio * Math.cos((2 * Math.PI * i) / 20), y: cy + raio * Math.sin((2 * Math.PI * i) / 20) }));
      out.paths.push({ pts, closed: true, widthMm: LINE_MM, color: INK });
      out.texts.push(texto({ x: cx, y: cy - 0.8 }, String(item.numero), BODY_MM, INK, true));
      out.texts.push(texto({ x: x0 + boxW + 10, y: y - 1.3 }, item.rotulo, BODY_MM, INK));
      y -= 6;
    }
  }
  if (y - 5 >= yBottom && placas.length > 0) {
    // Só placas: o título da legenda já é o da sinalização, sem repetir o subtítulo.
    if (itens.length > 0 || incendio.length > 0) {
      out.texts.push(texto({ x: x0, y: y - 2.2 }, t(lang, 'rn_sheet_legend_plates'), HEAD_MM, GREY));
      y -= HEAD_H_MM + 1;
    }
    for (const item of placas) {
      if (y - 5 < yBottom) break;
      const cx = x0 + 3;
      const cy = y - 2.7;
      const raio = RAIO_CHAMADA_PLACA_MM;
      const pts = Array.from({ length: 20 }, (_, i) => ({ x: cx + raio * Math.cos((2 * Math.PI * i) / 20), y: cy + raio * Math.sin((2 * Math.PI * i) / 20) }));
      out.paths.push({ pts, closed: true, widthMm: LINE_MM, color: INK });
      out.texts.push(texto({ x: cx, y: cy - 0.8 }, String(item.numero), BODY_MM, INK, true));
      out.texts.push(texto({ x: x0 + 8, y: y - 1.3 }, item.placa ? rotuloLegendaPlaca(item.placa, lang) : item.rotulo, 1.8, INK));
      y -= 6;
    }
  }
  out.paths.push({ pts: [{ x: x0, y: yBottom }, { x: x1, y: yBottom }, { x: x1, y: yTop + 1 }, { x: x0, y: yTop + 1 }], closed: true, widthMm: BORDER_MM, color: INK });
}

/** Partes da legenda/tabela MEP na caixa da vista (mm de papel). Origem inválida: sem partes. */
export function mepSheetPartsOf(p: Project, vp: SheetViewport, view: SheetViewSource, lang: Lang = 'pt'): ViewportParts {
  const out = emptyParts();
  if (view.kind === 'mepLegend') {
    desenharLegenda(out, p, vp, view, lang);
    return out;
  }
  const conteudo = conteudoTabela(p, view, lang);
  if (!conteudo) return out;
  desenharTabela(out, vp, conteudo, lang);
  return out;
}
