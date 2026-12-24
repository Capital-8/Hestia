import { montarDiagramaUnifilar, type CircuitoDoDiagramaUnifilar, type DiagramaUnifilar } from '@hestia/engine';
import { unitsOf, type Project, type SheetViewport, type TipoCircuito } from '@hestia/model';
import { emptyParts, type ViewportParts } from './types.ts';
import { fmtNumLang as fmtNum, t, type DictKey, type Lang } from '../i18n.ts';
import { usoLegivel } from './usoDoQuadro.ts';

/*
 * Vista de prancha do diagrama unifilar: monta o diagrama a partir do quadro de cargas (motor puro) e desenha os
 * símbolos em mm de papel, dentro da caixa da vista. O desenho é derivado a cada leitura, então acompanha sozinho as
 * mudanças de circuito, de disjuntor e de seção. O layout se adapta à caixa (a escala da vista decide o tamanho que a
 * vista ocupa na folha); a legenda e a escala saem no mobiliário da prancha, como nas outras vistas.
 */

const INK = '#16181c';
const GREY = '#5b6169';
const LIGHT = '#8a929c';

const TIPO_KEY: Record<TipoCircuito, DictKey> = {
  iluminacao: 'rn_unif_type_iluminacao',
  tomadas_uso_geral: 'rn_unif_type_tomadas_uso_geral',
  tomadas_uso_especifico: 'rn_unif_type_tomadas_uso_especifico',
  alarme: 'rn_unif_type_alarme',
  emergencia: 'rn_unif_type_emergencia',
};

const rectPts = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));

const trunc = (text: string, maxChars: number): string => (text.length <= maxChars ? text : maxChars <= 1 ? '…' : `${text.slice(0, maxChars - 1)}…`);

/** Texto: `at` é a linha de base (mm de papel), como no resto da prancha. */
function texto(out: ViewportParts, x: number, y: number, text: string, size: number, color = INK, center = false): void {
  out.texts.push({ at: { x, y }, text, sizeMm: size, rotation: 0, center, color });
}

function linha(out: ViewportParts, pts: Array<{ x: number; y: number }>, widthMm = 0.25, color = INK, closed = false): void {
  out.paths.push({ pts, closed, widthMm, color });
}

/** Símbolo de disjuntor desenhado do zero: caixa fina com o contato oblíquo. */
function disjuntor(out: ViewportParts, x: number, y: number, w: number, h: number): void {
  linha(out, rectPts(x, y, x + w, y + h), 0.3, INK, true);
  linha(out, [{ x: x + w * 0.18, y: y + h * 0.18 }, { x: x + w * 0.82, y: y + h * 0.82 }], 0.35, INK);
}

/** Uma linha de texto do circuito, com o tipo, o nome e a potência. */
function linhaDoCircuito(c: CircuitoDoDiagramaUnifilar, lang: Lang, dec: ',' | '.', compact: boolean): string[] {
  const tipo = t(lang, TIPO_KEY[c.tipo]);
  const potencia = `${fmtNum(c.potenciaVA, 0, dec)} VA`;
  const primeira = `${c.nome} — ${tipo} — ${potencia}`;
  const disjuntorA = c.disjuntorA === null ? '—' : `${fmtNum(c.disjuntorA, 0, dec)} A`;
  // units-ok: seção do condutor em mm² (grandeza do projeto, não formatação livre)
  const secao = c.secaoMm2 === null ? '—' : `${fmtNum(c.secaoMm2, Number.isInteger(c.secaoMm2) ? 0 : 1, dec)} mm²`;
  const tensao = `${fmtNum(c.tensaoV, 0, dec)} V`;
  if (compact) return [`${primeira} · ${disjuntorA} · ${secao} · ${tensao}`];
  const notas = c.notas.trim() ? ` (${c.notas.trim()})` : '';
  return [primeira + notas, `${disjuntorA} · ${secao} · ${tensao}`];
}

/**
 * Diagrama unifilar de um quadro desenhado na caixa da vista, em mm de papel. Sem circuito: o aviso no centro. Quadro
 * inexistente não quebra a prancha: o nome vem do quadro de cargas como "Quadro inexistente" e a vista fica vazia.
 */
export function unifilarPartsOf(p: Project, vp: SheetViewport, lang: Lang = 'pt'): ViewportParts {
  if (vp.view.kind !== 'unifilar') return emptyParts();
  const diagrama: DiagramaUnifilar = montarDiagramaUnifilar(p, vp.view.quadroId ?? null);
  const out = emptyParts();
  const x0 = vp.at.x + 5;
  const x1 = vp.at.x + vp.size.w - 5;
  const y0 = vp.at.y + 4;
  const y1 = vp.at.y + vp.size.h - 4;
  const largura = Math.max(1, x1 - x0);
  const altura = Math.max(1, y1 - y0);
  const em = clamp(Math.min(largura / 58, altura / 36), 1.35, 2.6);
  const dec = unitsOf(p).decimalSymbol;

  const titulo = diagrama.quadroId === null ? t(lang, 'rn_unif_no_panel') : `${diagrama.nome}${usoLegivel(diagrama.uso, lang)}`;
  texto(out, x0, y1 - em * 0.6, trunc(titulo, Math.floor(largura / (0.56 * em * 1.35))), em * 1.35);
  const subtitulo = [
    ...(diagrama.alimentacao.tensoesV.length ? [`${diagrama.alimentacao.tensoesV.map((v) => fmtNum(v, 0, dec)).join(' / ')} V`] : []),
    ...(diagrama.circuitos.length ? [t(lang, 'rn_unif_total', { v: fmtNum(diagrama.totalVA, 0, dec) })] : []),
  ].join(' · ');
  if (subtitulo) texto(out, x0, y1 - em * 2.0, trunc(subtitulo, Math.floor(largura / (0.56 * em * 0.85))), em * 0.85, GREY);

  if (diagrama.circuitos.length === 0) {
    texto(out, (x0 + x1) / 2, (y0 + y1) / 2, t(lang, 'rn_unif_no_circuits'), em, GREY, true);
    return out;
  }

  const busX = x0 + Math.min(em * 12, largura * 0.24);
  const feedTop = y1 - em * 2.6;
  const mainH = em * 2.8;
  const mainW = em * 3.4;
  const yMainTop = feedTop - em * 1.5;
  const yMainBottom = yMainTop - mainH;
  // Entrada: a linha de alimentação desce até o barramento passando pelo disjuntor geral e, se houver, por DR e DPS.
  const entradaBottom = yMainBottom;
  texto(out, busX + mainW / 2 + em * 0.6, feedTop - em * 0.2, t(lang, 'rn_unif_feed'), em * 0.85, GREY);
  disjuntor(out, busX - mainW / 2, yMainBottom, mainW, mainH);
  const geral = diagrama.alimentacao.disjuntorGeralA;
  texto(
    out,
    busX + mainW / 2 + em * 0.6,
    yMainBottom + mainH * 0.35,
    geral === null ? t(lang, 'rn_unif_general_none') : t(lang, 'rn_unif_general', { a: fmtNum(geral, 0, dec) }),
    em * 0.85,
  );

  let yProtecao = entradaBottom;
  const protecao = (rotulo: string): void => {
    const h = em * 2.2;
    const w = em * 4.2;
    const y = yProtecao - em * 0.5 - h;
    disjuntor(out, busX - w / 2, y, w, h);
    texto(out, busX + w / 2 + em * 0.6, y + h * 0.3, rotulo, em * 0.8, GREY);
    yProtecao = y;
  };
  if (diagrama.alimentacao.dr) protecao(t(lang, 'rn_unif_dr'));
  if (diagrama.alimentacao.dps) protecao(t(lang, 'rn_unif_dps'));

  const busTop = yProtecao - em * 1.5;
  const rowTop = busTop - em * 1.4;
  const rowBottom = y0 + em * 4.2;
  const n = diagrama.circuitos.length;
  const passo = Math.min(em * 7.5, Math.max(0, (rowTop - rowBottom) / n));
  const primeiroY = rowTop - passo / 2;
  const ultimoY = primeiroY - passo * (n - 1);
  const busBottom = ultimoY - Math.max(passo / 2, em * 1.2);
  linha(out, [{ x: busX, y: feedTop }, { x: busX, y: busBottom }], 1.1, INK);

  const compacto = passo < em * 3.6;
  diagrama.circuitos.forEach((c, i) => {
    const y = primeiroY - passo * i;
    const bw = em * 3.2;
    const bh = clamp(passo * 0.62, em * 1.4, em * 2.2);
    const xb = busX + em * 3.4;
    linha(out, [{ x: busX, y }, { x: xb, y }], 0.25, INK);
    disjuntor(out, xb, y - bh / 2, bw, bh);
    const xt = xb + bw + em * 1.1;
    const sw = em * 1.1;
    out.fills.push({ polygons: [[rectPts(xt, y - sw / 2, xt + sw, y + sw / 2)]], color: c.cor });
    const xTexto = xt + sw + em * 0.6;
    const linhas = linhaDoCircuito(c, lang, dec, compacto);
    const linha1 = linhas[0] ?? '';
    const linha2 = linhas[1] ?? '';
    const tam1 = em * 0.9;
    // units-ok: seção do condutor em mm²; a largura em caracteres usa a mesma métrica do texto da prancha
    const maxChars = Math.max(6, Math.floor((x1 - xTexto) / (0.56 * tam1)));
    texto(out, xTexto, y + (compacto ? tam1 * 0.1 : tam1 * 0.6), trunc(linha1, maxChars), tam1);
    if (!compacto) {
      const tam2 = em * 0.78;
      texto(out, xTexto, y - em * 0.75, trunc(linha2, Math.max(6, Math.floor((x1 - xTexto) / (0.56 * tam2)))), tam2, GREY);
    }
  });

  texto(out, x0, y0 + em * 1.9, t(lang, 'rn_unif_total', { v: fmtNum(diagrama.totalVA, 0, dec) }), em * 0.85, INK);
  texto(
    out,
    x0,
    y0 + em * 0.8,
    trunc(t(lang, 'rn_unif_warning'), Math.floor(largura / (0.56 * em * 0.68))),
    em * 0.68,
    LIGHT,
  );
  return out;
}
