import type { PosicaoBarra } from '@hestia/model';
import type { Lang } from '../i18n.ts';
import { ESTILO_DESENHO_DETALHAMENTO, numeroNoIdioma, textoBitola, type PerfilCor } from './estilo.ts';
import { Pincel } from './pincel.ts';
import { tx } from './textos.ts';
import type { DesenhoDetalhe } from './tipos.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;

/**
 * Resumo de aço de um elemento em grade de desenho: uma linha por bitola (comprimento e peso) e o peso total, a partir
 * das posições da tabela de ferros que o app já calcula. Sem escala (tabela).
 */
export function desenharResumoAco(posicoes: readonly PosicaoBarra[], marca: string, lang: Lang, perfil: PerfilCor, volumeM3?: number): DesenhoDetalhe {
  const p = new Pincel(1, perfil);
  const porBitola = new Map<number, { m: number; kg: number }>();
  for (const q of posicoes) {
    const e = porBitola.get(q.bitolaMm) ?? { m: 0, kg: 0 };
    e.m += q.comprimentoTotalM;
    e.kg += q.pesoTotalKg;
    porBitola.set(q.bitolaMm, e);
  }
  const linhas = [...porBitola.entries()].sort((a, b) => a[0] - b[0]);
  const cols = [20, 24, 20];
  const h = 5;
  const largura = p.m(cols.reduce((a, b) => a + b, 0));
  const y0 = 0;
  const cabecalho = [tx(lang, 'bitola'), `${tx(lang, 'comprimento')} (m)`, `${tx(lang, 'pesoCol')} (kg)`];
  const nLin = linhas.length + 2;
  const alturaTab = p.m(h * nLin);
  const topo = y0 + alturaTab;
  // Grade: linhas horizontais e verticais.
  for (let i = 0; i <= nLin; i++) p.seg('tabela', { x: 0, y: topo - p.m(h * i) }, { x: largura, y: topo - p.m(h * i) });
  let xc = 0;
  for (const w of [0, ...cols]) {
    xc += p.m(w);
    p.seg('tabela', { x: xc, y: topo }, { x: xc, y: y0 });
  }
  const celula = (col: number, lin: number, texto: string): void => {
    const x = p.m(cols.slice(0, col).reduce((a, b) => a + b, 0)) + p.m(1.2);
    p.texto({ x, y: topo - p.m(h * (lin + 1)) + p.m(1.4) }, texto, { fontMm: E.texto.notaMm });
  };
  cabecalho.forEach((t, i) => celula(i, 0, t));
  let kgTotal = 0;
  linhas.forEach(([bitola, v], i) => {
    celula(0, i + 1, textoBitola(bitola, lang));
    celula(1, i + 1, numeroNoIdioma(v.m, 2, lang));
    celula(2, i + 1, numeroNoIdioma(v.kg, 1, lang));
    kgTotal += v.kg;
  });
  celula(0, nLin - 1, tx(lang, 'pesoTotal'));
  celula(2, nLin - 1, numeroNoIdioma(kgTotal, 1, lang));
  p.texto({ x: 0, y: topo + p.m(2) }, `${tx(lang, 'resumoAco')} ${marca}`, { fontMm: E.texto.corpoMm });
  if (volumeM3 !== undefined) p.texto({ x: 0, y: y0 - p.m(E.texto.corpoMm + 1) }, `${tx(lang, 'volumeConcreto')} = ${numeroNoIdioma(volumeM3, 2, lang)} m³`, { fontMm: E.texto.notaMm });
  return { id: 'resumo', tipo: 'simbologia', titulo: tx(lang, 'resumoAco'), escala: 1, textoEscala: '', lista: p.lista(), caixa: p.caixa() };
}
