import { linhasQuantitativoPreventivoCompleto } from '@hestia/engine';
import {
  itensLegendaPreventivo,
  nomeDoTipoPreventivo,
  unidadesPisoAntiderrapante,
  unitsOf,
  type Project,
  type SheetViewport,
  type SheetViewSource,
} from '@hestia/model';
import { fmtNumLang as fmtNum, t, type Lang } from '../../i18n.ts';
import { emptyParts, type SheetPoint, type SheetText, type ViewportParts } from '../types.ts';
import { larguraTexto } from './desenho.ts';

/*
 * Tabelas do preventivo na prancha (A-115): o quantitativo geral e o de sinalização. A quebra de linha da coluna Tipo
 * mantém um corpo único em toda a coluna (sem encolher cada célula), o cabeçalho numérico acompanha o alinhamento à
 * direita dos números e, quando a folha tem as duas tabelas, as placas saem só na tabela de sinalização.
 */

const INK = '#16181c';
const GREY = '#8a929c';
const TITLE_MM = 4.2;
const HEAD_MM = 2.5;
const BODY_MM = 2.5;
const NOTE_MM = 2.1;
const LINE_MM = 0.15;
const BORDER_MM = 0.25;
const PAD_MM = 4;
const TITLE_H_MM = 12;
const HEAD_H_MM = 7.5;
const ROW_H_MM = 6.4;
const NOTE_H_MM = 10;
const LINE_H_MM = 3;

interface ColunaTabela {
  rotulo: string;
  largura: number;
  direita?: boolean;
  quebrar?: boolean;
}

interface CelulaTabela {
  texto: string;
  direita?: boolean;
}

interface LinhaTabela {
  celulas: CelulaTabela[];
}

interface ConteudoTabelaPreventivo {
  titulo: string;
  colunas: ColunaTabela[];
  linhas: LinhaTabela[];
}

const decimal = (p: Project): ',' | '.' => unitsOf(p).decimalSymbol;
const numero = (p: Project, n: number, casas: number): string => fmtNum(n, casas, decimal(p));

/** Quebra o texto em linhas que caibam na largura em mm de papel, sem reduzir o corpo da letra. */
function quebrarEmLinhas(texto: string, tamanho: number, largura: number): string[] {
  const palavras = texto.split(/\s+/).filter((x) => x !== '');
  if (palavras.length === 0) return [''];
  const linhas: string[] = [];
  let atual = '';
  const empurrar = (palavra: string): void => {
    const tenta = atual === '' ? palavra : `${atual} ${palavra}`;
    if (larguraTexto(tenta, tamanho) <= largura || atual === '') {
      atual = tenta;
      return;
    }
    linhas.push(atual);
    atual = palavra;
  };
  for (const palavra of palavras) {
    if (atual === '' && larguraTexto(palavra, tamanho) > largura) {
      let parte = '';
      for (const ch of palavra) {
        if (parte !== '' && larguraTexto(parte + ch, tamanho) > largura) {
          linhas.push(parte);
          parte = ch;
        } else parte += ch;
      }
      atual = parte;
    } else empurrar(palavra);
  }
  if (atual !== '') linhas.push(atual);
  return linhas.length > 0 ? linhas : [''];
}

function conteudoIncendio(p: Project, lang: Lang, semPlacas: boolean): ConteudoTabelaPreventivo {
  const linhas = linhasQuantitativoPreventivoCompleto(p, lang).filter((l) => !(semPlacas && l.tipoId === 'combinacao'));
  return {
    titulo: t(lang, 'rn_sheet_fire_table'),
    colunas: [
      { rotulo: t(lang, 'rn_col_no'), largura: 14 },
      { rotulo: t(lang, 'rn_col_description'), largura: 102 },
      { rotulo: t(lang, 'rn_col_type'), largura: 48, quebrar: true },
      { rotulo: t(lang, 'rn_col_quantity'), largura: 24, direita: true },
    ],
    linhas: linhas.map((l) => ({
      celulas: [
        { texto: l.numero === undefined ? '' : String(l.numero) },
        { texto: l.rotulo },
        {
          texto: l.unidade === 'm'
            ? 'm'
            : l.tipoId === 'combinacao'
              ? ''
              : nomeDoTipoPreventivo(p, l.familiaId, l.tipoId, lang),
        },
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
  };
}

function conteudoPlacas(p: Project, lang: Lang): ConteudoTabelaPreventivo {
  return {
    titulo: t(lang, 'rn_sheet_plate_table'),
    colunas: [
      { rotulo: t(lang, 'rn_col_no'), largura: 16 },
      { rotulo: t(lang, 'rn_col_description'), largura: 150 },
      { rotulo: t(lang, 'rn_col_quantity'), largura: 24, direita: true },
    ],
    linhas: itensLegendaPreventivo(p, { lang })
      .filter((i) => i.placa !== undefined)
      .map((i) => ({
        celulas: [
          { texto: String(i.numero) },
          { texto: i.rotulo },
          { texto: String(i.quantidade), direita: true },
        ],
      })),
  };
}

function textoEm(
  out: ViewportParts,
  at: SheetPoint,
  valor: string,
  sizeMm: number,
  color: string,
  center = false,
): void {
  out.texts.push({ at, text: valor, sizeMm, rotation: 0, center, color } as SheetText);
}

function desenharCelula(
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
  textoEm(out, { x, y }, textoFinal, tam, cor);
}

/** Desenha a tabela com coluna Tipo em quebra de linha e cabeçalho numérico alinhado aos números. */
function desenharTabelaPreventivo(out: ViewportParts, vp: SheetViewport, conteudo: ConteudoTabelaPreventivo, lang: Lang): void {
  const x0 = vp.at.x + PAD_MM;
  const x1 = vp.at.x + vp.size.w - PAD_MM;
  const yTop = vp.at.y + vp.size.h - PAD_MM;
  const yBottom = vp.at.y + PAD_MM;
  textoEm(out, { x: x0, y: yTop - 3.2 }, conteudo.titulo, TITLE_MM, INK);
  const total = conteudo.colunas.reduce((s, c) => s + c.largura, 0);
  const escala = (x1 - x0) / Math.max(1, total);
  const xs: number[] = [];
  let cx = x0;
  for (const col of conteudo.colunas) {
    xs.push(cx);
    cx += col.largura * escala;
  }
  const headY = yTop - TITLE_H_MM - 2;
  conteudo.colunas.forEach((col, i) => {
    desenharCelula(out, xs[i]!, xs[i + 1] ?? x1, headY, col.rotulo, HEAD_MM, GREY, col.direita === true);
  });
  out.paths.push({ pts: [{ x: x0, y: headY - 2 }, { x: x1, y: headY - 2 }], closed: false, widthMm: LINE_MM, color: INK });
  let y = headY - HEAD_H_MM;
  for (const linha of conteudo.linhas) {
    const quebras = conteudo.colunas.map((col, i) => {
      if (col.quebrar !== true) return null;
      const disp = Math.max(0.2, (xs[i + 1] ?? x1) - xs[i]! - 2);
      return quebrarEmLinhas(linha.celulas[i]?.texto ?? '', BODY_MM, disp);
    });
    const nLinhas = Math.max(1, ...quebras.map((q) => (q === null ? 1 : q.length)));
    const alturaLinha = Math.max(ROW_H_MM, 1.6 + (nLinhas - 1) * LINE_H_MM + 1.4);
    if (y - alturaLinha < yBottom + NOTE_H_MM) {
      textoEm(out, { x: x0, y: yBottom + NOTE_H_MM - 2 }, '…', BODY_MM, GREY);
      break;
    }
    linha.celulas.forEach((c, i) => {
      const x = xs[i] ?? x0;
      const xDir = xs[i + 1] ?? x1;
      const q = quebras[i];
      if (q !== null && q !== undefined) {
        if (c.texto === '') return;
        for (let k = 0; k < q.length; k++) {
          const valor = q[k]!;
          textoEm(out, { x: x + 1, y: y - 1.6 - k * LINE_H_MM }, valor, BODY_MM, INK);
        }
        return;
      }
      desenharCelula(out, x, xDir, y - 1.6, c.texto, BODY_MM, INK, c.direita === true);
    });
    y -= alturaLinha;
  }
  out.paths.push({ pts: [{ x: x0, y: yBottom }, { x: x1, y: yBottom }, { x: x1, y: yTop + 2 }, { x: x0, y: yTop + 2 }], closed: true, widthMm: BORDER_MM, color: INK });
  textoEm(out, { x: x0, y: yBottom + 2 }, t(lang, 'rn_sheet_mep_check'), NOTE_MM, GREY);
}

/** Partes de uma tabela de quantitativo do preventivo (incendio/placas) na caixa da vista. */
export function tabelaPreventivoPartsOf(
  p: Project,
  vp: SheetViewport,
  view: Extract<SheetViewSource, { kind: 'mepTable' }>,
  lang: Lang,
  semPlacasNaGeral: boolean,
): ViewportParts {
  const out = emptyParts();
  if (view.table === 'incendio') {
    desenharTabelaPreventivo(out, vp, conteudoIncendio(p, lang, semPlacasNaGeral), lang);
    return out;
  }
  if (view.table === 'placas') {
    desenharTabelaPreventivo(out, vp, conteudoPlacas(p, lang), lang);
    return out;
  }
  return out;
}
