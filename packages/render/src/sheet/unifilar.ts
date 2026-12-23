import { montarDiagramaUnifilar, type CircuitoDoDiagramaUnifilar, type DiagramaUnifilar } from '@hestia/engine';
import { unitsOf, type Project, type SheetViewport, type TipoCircuito } from '@hestia/model';
import { emptyParts, type ViewportParts } from './types.ts';
import { fmtNumLang as fmtNum, t, type DictKey, type Lang } from '../i18n.ts';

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

/** Símbolo de terra: três traços horizontais paralelos, de cima para baixo cada vez menores. */
function terra(out: ViewportParts, x: number, y: number, em: number): void {
  linha(out, [{ x: x - em * 1.2, y }, { x: x + em * 1.2, y }], 0.3, INK);
  linha(out, [{ x: x - em * 0.78, y: y - em * 0.32 }, { x: x + em * 0.78, y: y - em * 0.32 }], 0.3, INK);
  linha(out, [{ x: x - em * 0.36, y: y - em * 0.64 }, { x: x + em * 0.36, y: y - em * 0.64 }], 0.3, INK);
}

function rotuloComGrandeza(base: string, correnteA: number | null, extra: { valor: number; unidade: string; casas: number } | null, dec: ',' | '.'): string {
  let texto = base;
  if (correnteA !== null) texto += ` ${fmtNum(correnteA, 0, dec)} A`;
  if (extra !== null) texto += ` · ${fmtNum(extra.valor, extra.casas, dec)} ${extra.unidade}`;
  return texto;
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
  const em = clamp(Math.min(largura / 44, altura / 28), 1.35, 3.4);
  const dec = unitsOf(p).decimalSymbol;

  const titulo = diagrama.quadroId === null ? t(lang, 'rn_unif_no_panel') : diagrama.nome;
  const tamTitulo = em * 1.25;
  texto(out, x0, y1 - tamTitulo * 1.08, trunc(titulo, Math.floor(largura / (0.56 * tamTitulo))), tamTitulo);
  const subtitulo = [
    ...(diagrama.alimentacao.tensoesV.length ? [`${diagrama.alimentacao.tensoesV.map((v) => fmtNum(v, 0, dec)).join(' / ')} V`] : []),
    ...(diagrama.circuitos.length ? [t(lang, 'rn_unif_total', { v: fmtNum(diagrama.totalVA, 0, dec) })] : []),
  ].join(' · ');
  const tamSub = em * 0.78;
  if (subtitulo) texto(out, x0, y1 - tamSub * 2.75, trunc(subtitulo, Math.floor(largura / (0.56 * tamSub))), tamSub, GREY);

  if (diagrama.circuitos.length === 0) {
    texto(out, (x0 + x1) / 2, (y0 + y1) / 2, t(lang, 'rn_unif_no_circuits'), em, GREY, true);
    return out;
  }

  const busX = x0 + Math.min(em * 12, largura * 0.24);
  const feedTop = y1 - em * 2.9;
  const mainH = em * 2.3;
  const mainW = em * 3.4;
  const yMainTop = feedTop - em * 1.0;
  const yMainBottom = yMainTop - mainH;
  const secao = diagrama.alimentacao.secaoMm2;
  const rotuloAlimentacao = secao === null
    ? t(lang, 'rn_unif_feed')
    // units-ok: seção do condutor em mm² (grandeza do projeto, não formatação livre)
    : `${t(lang, 'rn_unif_feed')} ${fmtNum(secao, Number.isInteger(secao) ? 0 : 1, dec)} mm²`;
  const tamAlim = em * 0.78;
  texto(out, busX + mainW / 2 + em * 0.6, feedTop - tamAlim * 0.25, trunc(rotuloAlimentacao, Math.max(4, Math.floor((x1 - (busX + mainW / 2 + em * 0.6)) / (0.56 * tamAlim)))), tamAlim, GREY);
  disjuntor(out, busX - mainW / 2, yMainBottom, mainW, mainH);
  const geral = diagrama.alimentacao.disjuntorGeralA;
  const tamGeral = em * 0.8;
  const rotuloGeral = geral === null
    ? t(lang, 'rn_unif_general_none')
    : t(lang, diagrama.alimentacao.disjuntorGeralSugerido ? 'rn_unif_general_suggestion' : 'rn_unif_general', { a: fmtNum(geral, 0, dec) });
  texto(
    out,
    busX + mainW / 2 + em * 0.6,
    yMainBottom + mainH * 0.35,
    rotuloGeral,
    tamGeral,
  );

  let yProtecao = yMainBottom;
  if (diagrama.alimentacao.dr) {
    const h = em * 2.0;
    const w = em * 4.2;
    const y = yProtecao - em * 0.85 - h;
    disjuntor(out, busX - w / 2, y, w, h);
    const sensibilidade = diagrama.alimentacao.drSensibilidadeMa;
    const casasSens = sensibilidade !== null && Math.abs(sensibilidade - Math.round(sensibilidade)) > 1e-9 ? 2 : 0;
    const rotulo = rotuloComGrandeza(
      t(lang, 'rn_unif_dr'),
      diagrama.alimentacao.drCorrenteA,
      sensibilidade === null ? null : { valor: sensibilidade, unidade: 'mA', casas: casasSens },
      dec,
    );
    const tamDr = em * 0.78;
    texto(out, busX + w / 2 + em * 0.6, y + h * 0.32, trunc(rotulo, Math.max(4, Math.floor((x1 - (busX + w / 2 + em * 0.6)) / (0.56 * tamDr)))), tamDr, GREY);
    yProtecao = y;
  }

  const busTop = yProtecao - em * 1.0;
  const rowTop = busTop - em * 1.25;
  const rowBottom = y0 + em * 4.4;
  const n = diagrama.circuitos.length;
  const passo = Math.max(0, (rowTop - rowBottom) / n);
  const primeiroY = rowTop - passo / 2;
  const ultimoY = primeiroY - passo * (n - 1);
  const busBottom = Math.max(rowBottom, ultimoY - passo / 2);
  linha(out, [{ x: busX, y: feedTop }, { x: busX, y: busBottom }], 1.1, INK);

  // O protetor de surto é uma derivação em paralelo do barramento para a terra, no ponto depois do diferencial.
  if (diagrama.alimentacao.dps) {
    const xDps = Math.max(x0 + em * 3.6, busX - em * 6.5);
    const wDps = em * 3.6;
    const hDps = em * 2.0;
    const yRamal = busTop - em * 0.35;
    const yBoxTop = yRamal - em * 0.9;
    const yBoxBottom = yBoxTop - hDps;
    const yTerra = yBoxBottom - em * 0.95;
    linha(out, [{ x: busX, y: yRamal }, { x: xDps, y: yRamal }, { x: xDps, y: yBoxTop }], 0.25, INK);
    disjuntor(out, xDps - wDps / 2, yBoxBottom, wDps, hDps);
    linha(out, [{ x: xDps, y: yBoxBottom }, { x: xDps, y: yTerra }], 0.25, INK);
    terra(out, xDps, yTerra, em);
    const capacidade = diagrama.alimentacao.dpsCapacidadeInterrupcaoKa;
    const casasCap = capacidade !== null && Math.abs(capacidade - Math.round(capacidade)) > 1e-9 ? 1 : 0;
    const rotulo = rotuloComGrandeza(
      t(lang, 'rn_unif_dps'),
      diagrama.alimentacao.dpsCorrenteA,
      capacidade === null ? null : { valor: capacidade, unidade: 'kA', casas: casasCap },
      dec,
    );
    const tamDps = em * 0.62;
    const espacoCentro = Math.max(1, Math.min(xDps - x0, busX - xDps));
    const maxChars = Math.max(4, Math.floor((2 * espacoCentro) / (0.56 * tamDps)));
    texto(out, xDps, yTerra - tamDps * 1.5, trunc(rotulo, maxChars), tamDps, GREY, true);
    texto(out, xDps + em * 1.15, yTerra + tamDps * 0.15, t(lang, 'rn_unif_ground'), em * 0.62, LIGHT);
  }

  const compacto = passo < em * 3.2;
  diagrama.circuitos.forEach((c, i) => {
    const y = primeiroY - passo * i;
    const bw = em * 3.1;
    const bh = clamp(passo * 0.55, em * 1.2, em * 2.0);
    const xb = busX + em * 3.2;
    linha(out, [{ x: busX, y }, { x: xb, y }], 0.25, INK);
    disjuntor(out, xb, y - bh / 2, bw, bh);
    const xt = xb + bw + em * 1.0;
    const sw = em * 1.0;
    out.fills.push({ polygons: [[rectPts(xt, y - sw / 2, xt + sw, y + sw / 2)]], color: c.cor });
    const xTexto = xt + sw + em * 0.6;
    const linhas = linhaDoCircuito(c, lang, dec, compacto);
    const linha1 = linhas[0] ?? '';
    const linha2 = linhas[1] ?? '';
    const tam1 = em * 0.86;
    // units-ok: seção do condutor em mm²; a largura em caracteres usa a mesma métrica do texto da prancha
    const maxChars = Math.max(6, Math.floor((x1 - xTexto) / (0.56 * tam1)));
    texto(out, xTexto, y + (compacto ? tam1 * 0.1 : tam1 * 0.55), trunc(linha1, maxChars), tam1);
    if (!compacto) {
      const tam2 = em * 0.74;
      texto(out, xTexto, y - em * 0.72, trunc(linha2, Math.max(6, Math.floor((x1 - xTexto) / (0.56 * tam2)))), tam2, GREY);
    }
  });

  const tamTotal = em * 0.82;
  texto(out, x0, y0 + tamTotal * 2.25, t(lang, 'rn_unif_total', { v: fmtNum(diagrama.totalVA, 0, dec) }), tamTotal, INK);
  const tamAviso = em * 0.66;
  texto(
    out,
    x0,
    y0 + tamAviso * 1.25,
    trunc(t(lang, 'rn_unif_warning'), Math.floor(largura / (0.56 * tamAviso))),
    tamAviso,
    LIGHT,
  );
  return out;
}
