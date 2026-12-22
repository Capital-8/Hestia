import { chamadaDaPosicao } from './chamadas.ts';
import { ESTILO_DESENHO_DETALHAMENTO, textoCota } from './estilo.ts';
import { desenharGrade } from './grade.ts';
import { Pincel } from './pincel.ts';
import { cruzaEmZ } from './pilarSecao.ts';
import { estribosDoPilar, type ContextoPilar } from './pilarContexto.ts';
import { espacamentoNominalCm } from './vigaDados.ts';
import { textoEscalaImpresso, tx } from './textos.ts';
import type { DesenhoDetalhe } from './tipos.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;

/**
 * Quadro do lance do pilar: uma linha com o lance, os níveis de base e topo com o pé-direito, a seção pequena com as barras e
 * as cotas, e a legenda de toda a armadura (barras e estribos). É o quadro por lance da referência, reduzido ao único lance
 * que o app gera por pilar.
 */
export function desenharQuadroLances(c: ContextoPilar, numero = 1): DesenhoDetalhe {
  const { lang, perfil } = c.base;
  const esc = c.escalaVista;
  const p = new Pincel(esc, perfil);
  const larguras = [16, 40, 42, 82];
  const alturaLinha = 38;
  const alturaTitulo = 7;
  const alturaCab = 6;
  const nF = E.texto.notaMm;
  desenharGrade(
    p,
    larguras,
    [
      { alturaMm: alturaTitulo, celulas: [{ texto: `${c.tituloMarca} - ${tx(lang, 'lance').toUpperCase()}`, col: 0, span: 4, fonteMm: E.texto.tituloMm * 0.8 }] },
      {
        alturaMm: alturaCab,
        celulas: [
          { texto: tx(lang, 'lance'), col: 0, fonteMm: nF },
          { texto: tx(lang, 'nivel'), col: 1, fonteMm: nF },
          { texto: tx(lang, 'secao'), col: 2, fonteMm: nF },
          { texto: tx(lang, 'armadura'), col: 3, fonteMm: nF },
        ],
      },
      { alturaMm: alturaLinha, celulas: [{ texto: String(numero), col: 0 }] },
    ],
    5,
  );
  const xs = [0];
  for (const w of larguras) xs.push(xs[xs.length - 1]! + w);
  const yTopLinha = alturaTitulo + alturaCab;
  const X = (mm: number): number => p.m(mm);
  const Y = (mm: number): number => -p.m(mm);

  // Níveis e pé-direito: nome do topo e da base nas pontas e a cota com setas no meio.
  const yTop = yTopLinha + 5;
  const yBase = yTopLinha + alturaLinha - 5;
  const xNivel = xs[1]! + 3;
  p.texto({ x: X(xNivel), y: Y(yTop - 1) }, c.nomeTopo ?? tx(lang, 'topo'), { fontMm: nF });
  p.texto({ x: X(xNivel), y: Y(yBase + 3) }, c.nomeBase, { fontMm: nF });
  p.seg('lider', { x: X(xNivel), y: Y(yTop) }, { x: X(xs[2]! - 3), y: Y(yTop) });
  p.seg('lider', { x: X(xNivel), y: Y(yBase) }, { x: X(xs[2]! - 3), y: Y(yBase) });
  p.cotaVSetas(Y(yBase), Y(yTop), X(xs[1]! + larguras[1]! * 0.72), textoCota(c.altura), { lado: 'dir' });

  // Seção reduzida no centro da célula.
  const cx = X(xs[2]! + larguras[2]! / 2);
  const cy = Y(yTopLinha + alturaLinha / 2);
  const mover = <T extends { x: number; y: number }>(q: T): { x: number; y: number } => ({ x: q.x + cx, y: q.y + cy });
  p.preencher(c.anel.map(mover), p.paleta.concreto);
  p.linha('contorno-concreto', c.anel.map(mover), { closed: true });
  const zCorte = c.altura / 2;
  for (const b of c.base.barras) {
    if (b.barra.papel === 'estribo' || b.barra.papel === 'estriboVertical') continue;
    const q = cruzaEmZ(b, zCorte);
    if (q) p.ponto(mover(q), b.barra.raioM ?? b.barra.bitolaMm / 2000, p.paleta.barra);
  }
  const us = c.anel.map((q) => q.x);
  const vs = c.anel.map((q) => q.y);
  const minU = Math.min(...us);
  const maxU = Math.max(...us);
  const minV = Math.min(...vs);
  const maxV = Math.max(...vs);
  p.cotaH(minU + cx, maxU + cx, maxV + cy + p.m(3.5), textoCota(maxU - minU));
  p.cotaV(minV + cy, maxV + cy, minU + cx - p.m(3.5), textoCota(maxV - minV), { lado: 'esq' });

  // Legenda de toda a armadura, uma linha por posição.
  const linhas: string[] = [];
  const zonas = new Map(estribosDoPilar(c).map((e) => [e.grupo, e.zonas] as const));
  for (const g of c.base.grupos) {
    const zs = zonas.get(g);
    if (zs && zs.length > 0) for (const z of zs) linhas.push(chamadaDaPosicao(g.posicao, lang, z.n, espacamentoNominalCm(z, g.posicao.espacamentoCm)));
    else linhas.push(chamadaDaPosicao(g.posicao, lang));
  }
  const passo = Math.min(5, (alturaLinha - 6) / Math.max(1, linhas.length));
  linhas.forEach((txt, i) => p.texto({ x: X(xs[3]! + 3), y: Y(yTopLinha + 5 + i * passo) }, txt, { fontMm: passo < 4 ? nF : E.texto.corpoMm }));

  const nome = `${c.tituloMarca} ${tx(lang, 'lance')}`;
  void textoEscalaImpresso;
  return { id: 'quadro-lances', tipo: 'tabela', titulo: nome, escala: esc, textoEscala: '', lista: p.lista(), caixa: p.caixa() };
}
