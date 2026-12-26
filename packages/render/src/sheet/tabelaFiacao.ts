import { conjuntoSimbolosAtivo, hiddenElementIdsOf, planHiddenOf, planViewFor, projectSheets, type Project, type SheetViewport, type SheetViewSource } from '@hestia/model';
import { layoutEletrico, RAIO_NUMERO_MM, type LayoutEletrico, type LinhaDaTabela } from '../plan/planFiacao.ts';
import { desenharGrupos, TEXTO_FIO_MM, type DesenhoFios } from '../plan/planFiacaoGrupos.ts';
import { LIGHT } from '../plan/types.ts';
import { fmtNumLang, t, type Lang } from '../i18n.ts';
import type { SheetText, ViewportParts } from './types.ts';

/*
 * Tabela "Legenda de fiação" da folha: o desenho dos fios de cada número no círculo da planta, em linhas de até 6 circuitos,
 * e as notas do que a planta não escreve (seção e diâmetro usuais). Usa o mesmo cálculo da planta da mesma escala.
 */

export type VistaFiacao = Extract<SheetViewSource, { kind: 'mepTable' }>;

export const CIRCUITOS_POR_LINHA = 6;
const MARGEM = 4;
const TITULO = 9;
const COLUNA_NUMERO = 12;
const FOLGA_LINHA = 2.5;
const LINHA_NOTA = 4;
const LARGURA_MINIMA = 84;

/** Planta da vista e a escala em que ela está numa prancha (1:50 quando ainda não está em nenhuma). */
function layoutDaVista(p: Project, view: VistaFiacao, lang: Lang): LayoutEletrico | null {
  const levelId = view.levelId ?? p.levels[0]?.id;
  if (levelId === undefined) return null;
  const planId = view.planId ?? (p.planViews ?? []).find((v) => v.discipline === 'eletrico' && v.levelId === levelId)?.id;
  const vp = projectSheets(p).flatMap((s) => s.viewports).find((v) => v.view.kind === 'plan' && v.view.planId === planId && v.view.levelId === levelId);
  const pid = planViewFor(p, levelId, planId)?.id;
  const ocultos = new Set(hiddenElementIdsOf(p, planHiddenOf(p, levelId, pid)));
  const conjunto = conjuntoSimbolosAtivo(p, { planId });
  return layoutEletrico(p, levelId, ocultos, vp?.scale ?? 50, LIGHT, { pontos: true, lang, ...(conjunto === undefined ? {} : { conjunto }) });
}

function linhasDoDesenho(linha: LinhaDaTabela, secaoUsual: number, lang: Lang): DesenhoFios[] {
  const out: DesenhoFios[] = [];
  for (let i = 0; i < linha.grupos.length; i += CIRCUITOS_POR_LINHA) out.push(desenharGrupos(linha.grupos.slice(i, i + CIRCUITOS_POR_LINHA), secaoUsual, lang));
  return out;
}

export function tituloDaTabelaDeFiacao(p: Project, view: VistaFiacao, lang: Lang): string {
  const nivel = p.levels.find((l) => l.id === view.levelId)?.name;
  return nivel ? `${t(lang, 'rn_sheet_wiring_table')} — ${nivel}` : t(lang, 'rn_sheet_wiring_table');
}

/** Notas do que a planta não repete em cada trecho. */
export function notasDaFiacao(secaoUsual: number, dnUsual: string | null, lang: Lang): string[] {
  const secao = fmtNumLang(secaoUsual, secaoUsual % 1 === 0 ? 0 : 1, lang === 'en' ? '.' : ',');
  return [t(lang, 'rn_sheet_wiring_default_section', { s: secao }), ...(dnUsual === null ? [] : [t(lang, 'rn_sheet_wiring_default_conduit', { dn: dnUsual })])];
}

export function tamanhoDaTabelaDeFiacao(p: Project, view: VistaFiacao, lang: Lang): { w: number; h: number } | null {
  const layout = layoutDaVista(p, view, lang);
  if (!layout || layout.chamadas.length === 0) return null;
  let h = TITULO + MARGEM * 2;
  let w = LARGURA_MINIMA;
  for (const linha of layout.tabela) {
    const desenhos = linhasDoDesenho(linha, layout.secaoUsual, lang);
    h += desenhos.reduce((s, d) => s + d.alto - d.baixo + FOLGA_LINHA, 0);
    w = Math.max(w, COLUNA_NUMERO + Math.max(...desenhos.map((d) => d.largura)) + 8 + MARGEM * 2);
  }
  h += notasDaFiacao(layout.secaoUsual, layout.dnUsual, lang).length * LINHA_NOTA + 2;
  return { w, h };
}

/** Desenha a tabela dentro da caixa da vista, com uma moldura só e margem interna. */
export function desenharTabelaDeFiacao(out: ViewportParts, p: Project, vp: SheetViewport, view: VistaFiacao, lang: Lang): void {
  const layout = layoutDaVista(p, view, lang);
  if (!layout) return;
  const ink = LIGHT.ink;
  const texto = (x: number, y: number, s: string, mm: number, center = false): SheetText => ({ at: { x, y }, text: s, sizeMm: mm, rotation: 0, center, color: ink });
  const reta = (pts: [number, number][], mm: number, color = ink, closed = false): void => {
    out.paths.push({ pts: pts.map(([x, y]) => ({ x, y })), closed, widthMm: mm, color });
  };
  // Meio milímetro para dentro: a moldura na borda da caixa seria cortada pela metade.
  const x0 = vp.at.x + 0.5;
  const x1 = vp.at.x + vp.size.w - 0.5;
  const topo = vp.at.y + vp.size.h - 0.5;
  let y = topo - MARGEM - 4;
  out.texts.push(texto(x0 + MARGEM, y, tituloDaTabelaDeFiacao(p, view, lang), 3.5));
  y = topo - MARGEM - TITULO;
  reta([[x0, y], [x1, y]], 0.2);
  for (const linha of layout.tabela) {
    const desenhos = linhasDoDesenho(linha, layout.secaoUsual, lang);
    const altura = desenhos.reduce((s, d) => s + d.alto - d.baixo + FOLGA_LINHA, 0);
    const meio = y - altura / 2;
    const cx = x0 + COLUNA_NUMERO / 2 + 1;
    reta(Array.from({ length: 24 }, (_, i) => [cx + RAIO_NUMERO_MM * Math.cos((i * Math.PI) / 12), meio + RAIO_NUMERO_MM * Math.sin((i * Math.PI) / 12)]), 0.13, ink, true);
    out.texts.push(texto(cx, meio - 0.8, String(linha.numero), TEXTO_FIO_MM + 0.2, true));
    const xf = x0 + COLUNA_NUMERO + MARGEM;
    let yl = y - FOLGA_LINHA / 2;
    const bases: number[] = [];
    for (const d of desenhos) {
      const base = yl - d.alto;
      bases.push(base);
      reta([[xf, base], [xf + d.largura + 1, base]], 0.13);
      for (const tr of d.tracos) reta(tr.pts.map(([a, b]) => [xf + 0.5 + a, base + b] as [number, number]), 0.22, tr.cor);
      for (const tx of d.textos) out.texts.push(texto(xf + 0.5 + tx.x, base + tx.y - tx.mm * 0.36, tx.texto, tx.mm, true));
      yl -= d.alto - d.baixo + FOLGA_LINHA;
    }
    // Várias linhas do mesmo número são um conjunto só: a barra à esquerda as une.
    if (bases.length > 1) reta([[xf, bases[0]!], [xf, bases[bases.length - 1]!]], 0.13);
    y -= altura;
    reta([[x0, y], [x1, y]], 0.13);
  }
  reta([[x0 + COLUNA_NUMERO + 2, topo - MARGEM - TITULO], [x0 + COLUNA_NUMERO + 2, y]], 0.13);
  let yn = y - LINHA_NOTA;
  for (const nota of notasDaFiacao(layout.secaoUsual, layout.dnUsual, lang)) {
    out.texts.push(texto(x0 + MARGEM, yn, nota, 2.2));
    yn -= LINHA_NOTA;
  }
  reta([[x0, vp.at.y + 0.5], [x1, vp.at.y + 0.5], [x1, topo], [x0, topo]], 0.25, ink, true);
}
