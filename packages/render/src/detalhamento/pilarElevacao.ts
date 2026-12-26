import type { Vec2 } from '@hestia/geom';
import type { Project } from '@hestia/model';
import { ESTILO_DESENHO_DETALHAMENTO, larguraTextoMm, numeroNoIdioma, textoCota } from './estilo.ts';
import { chamadaDaPosicao } from './chamadas.ts';
import { Pincel } from './pincel.ts';
import { marcaNivel } from './simbolos.ts';
import { textoEscalaImpresso, tx } from './textos.ts';
import type { DesenhoDetalhe } from './tipos.ts';
import { espacamentoNominalCm } from './vigaDados.ts';
import { estribosDoPilar, type ContextoPilar } from './pilarContexto.ts';
import { extensao, type GrupoBarras } from './baseElemento.ts';
import { arranquesDoPilar, fundacaoDoPilar } from './pilarArranque.ts';
import type { LancePilha } from './pilarPilha.ts';
import { recortarPorCota, type JanelaPilar } from './pilarRecorte.ts';
import { LinhasUnicas, tracejado } from './linhasUnicas.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;

const ehEstribo = (g: GrupoBarras): boolean => g.posicao.papel === 'estribo' || g.posicao.papel === 'estriboVertical';

/**
 * Vista lateral do pilar por lances (H olhando pelo lado da largura em u, B pelo lado em v): toda a pilha na mesma
 * elevação, com o corpo cinza de cada lance, as barras como linhas grossas, os estribos como
 * traços curtos, os níveis nomeados com triângulo e cota, o pé-direito de cada lance e, à direita, as chamadas verticais.
 * Usa o mesmo eixo vertical do desenho dos lances (y = cota acima da base do lance mais baixo).
 */
export function desenharElevacaoPilha(
  project: Project,
  pilha: readonly LancePilha[],
  ctxs: readonly ContextoPilar[],
  vista: 'H' | 'B',
  rec: { alvo: number; numero: number; comFundacao: boolean; marcaBase?: string },
  janela: JanelaPilar,
): DesenhoDetalhe {
  const { zLo, zHi } = janela;
  const alvo = rec.alvo;
  const c0 = ctxs[0]!;
  const { lang, perfil } = c0.base;
  const eixo = vista === 'H' ? 'u' : 'v';
  const p = new Pincel(c0.escalaVista, perfil);
  const zBase = pilha[0]!.z0;
  const larguras = ctxs.map((c) => (vista === 'H' ? c.larguraU : c.larguraV));
  const larg = Math.max(...larguras);
  const xe = -larg / 2;
  const xd = larg / 2;

  // Fundação sob o pilar (quando o lance mais baixo nasce nela): corpo cinza abaixo da base.
  const fund = rec.comFundacao ? fundacaoDoPilar(project, pilha[0]!.coluna, zBase) : null;
  if (fund) {
    const [fa, fb] = vista === 'H' ? fund.u : fund.v;
    const caixa = [{ x: fa, y: fund.z0 }, { x: fb, y: fund.z0 }, { x: fb, y: fund.z1 }, { x: fa, y: fund.z1 }];
    p.preencher(caixa, p.paleta.concreto);
    p.linha('contorno-concreto', caixa, { closed: true });
    if (fund.marca) p.texto({ x: fb + p.m(2), y: fund.z0 + p.m(1) }, fund.marca, { fontMm: E.texto.notaMm });
  }
  const vistas = new Set<string>();
  const unicas = new LinhasUnicas(p);
  const barrasDoLance: { y0: number; y1: number; txt: string; x: number }[] = [];
  const colunasTexto: { x: number; z0: number; z1: number }[] = [];
  ctxs.forEach((c, i) => {
    const z0 = pilha[i]!.z0 - zBase;
    const z1 = pilha[i]!.z1 - zBase;
    const l = larguras[i]!;
    const a = -l / 2;
    const b = l / 2;
    const yA = Math.max(z0, zLo);
    const yB = Math.min(z1, zHi);
    if (yB <= yA) return;
    p.preencher([{ x: a, y: yA }, { x: b, y: yA }, { x: b, y: yB }, { x: a, y: yB }], p.paleta.concreto);
    p.linha('contorno-concreto', [{ x: a, y: yA }, { x: b, y: yA }, { x: b, y: yB }, { x: a, y: yB }], { closed: true });
    // Barras: cada linha distinta uma vez; o texto da chamada vai para a direita, com líder até a barra.
    c.base.grupos.forEach((g) => {
      // A armadura própria do lance de cima não aparece: só o concreto dele e as barras que sobem do lance pedido; o
      // arranque fica na elevação do lance, não nas vistas H/B.
      if (ehEstribo(g) || g.posicao.papel === 'arranque' || i > alvo) return;
      // Do lance de baixo só interessa o que sobe para este lance (em cinza interrompido, só o número).
      const deBaixo = i < alvo;
      if (deBaixo && !g.barras.some((bl) => z0 + extensao(bl, 'z').max > pilha[alvo]!.z0 - zBase + 0.02)) return;
      let xBarra = 0;
      for (const bl of g.barras) {
        const linha: Vec2[] = bl.pts.map((q) => ({ x: q[eixo], y: z0 + q.z }));
        const chave = linha.map((q) => `${q.x.toFixed(3)},${q.y.toFixed(3)}`).join(';'); // units-ok: chave de cache ou de deduplicação em memória, nunca exibida
        if (vistas.has(chave)) continue;
        vistas.add(chave);
        // Parte da barra do lance (âmbar) e o que passa do topo do lance, o transpasse (verde-azulado).
        if (deBaixo) {
          for (const parte of recortarPorCota(linha, zLo, zHi)) {
            for (let k = 0; k + 1 < parte.length; k++) tracejado(p, 'lider', parte[k]!, parte[k + 1]!, 2, 1.2, 0.5);
          }
        } else for (const parte of recortarPorCota(linha, zLo, zHi)) unicas.linha('barra', parte);
        xBarra = linha[0]!.x;
      }
      const ext = extensao(g.barras[0]!, 'z');
      barrasDoLance.push({ y0: Math.max(zLo, z0 + Math.max(0, ext.min)), y1: Math.min(zHi, z0 + Math.min(c.altura, ext.max)), txt: deBaixo ? `N${g.posicao.numero} (${tx(lang, 'lanceTitulo').toLowerCase()} ${rec.numero + i - alvo})` : chamadaDaPosicao(g.posicao, lang, undefined, undefined), x: xBarra });
    });
    for (const e of i !== alvo ? [] : estribosDoPilar(c)) {
      for (const bl of e.grupo.barras) {
        const ex = extensao(bl, eixo);
        const z = z0 + bl.pts.reduce((s, q) => s + q.z, 0) / bl.pts.length;
        if (z < zLo || z > zHi) continue;
        p.seg('estribo', { x: ex.min, y: z }, { x: ex.max, y: z });
      }
    }
  });
  // O arranque (da fundação ou da viga que apoia o pilar) aparece nas duas vistas, na posição real, na cor própria:
  // o pé/dobra dentro do apoio e a espera subindo no concreto do pilar. A chamada já está na elevação da armadura ao
  // lado, então aqui só o traço (sem repetir o texto). Cada linha distinta uma vez, como as demais barras da vista.
  if (rec.comFundacao) {
    // Tolerância menor que a das outras barras: um arranque levantado de um diâmetro (para não cruzar ferro) continua aparecendo.
    const esperas = new LinhasUnicas(p, 0.4);
    for (const a of arranquesDoPilar(project, pilha[0]!.coluna, zBase)) {
      for (const barra of a.barras) {
        const linha: Vec2[] = barra.map((q) => ({ x: q[eixo], y: q.z }));
        for (const parte of recortarPorCota(linha, zLo, zHi)) esperas.linha('barra-arranque', parte);
      }
    }
  }

  // Níveis à esquerda (triângulo, nome e cota) e o pé-direito de cada lance com setas.
  const nivelX0 = xe - p.m(34);
  const ca = ctxs[alvo]!;
  const niveis: { z: number; nome: string; abs: number }[] = [
    { z: pilha[alvo]!.z0 - zBase, nome: ca.nomeBase || ctxs[alvo - 1]?.nomeTopo || tx(lang, 'base'), abs: pilha[alvo]!.z0 },
    { z: pilha[alvo]!.z1 - zBase, nome: ca.nomeTopo ?? ctxs[alvo + 1]?.nomeBase ?? tx(lang, 'topo'), abs: pilha[alvo]!.z1 },
  ];
  for (const n of niveis) {
    marcaNivel(p, nivelX0, xd + p.m(6), n.z, n.nome, -1);
    p.texto({ x: nivelX0 + p.m(5), y: n.z + p.m(0.9) }, `${n.abs >= 0 ? '+' : ''}${numeroNoIdioma(n.abs, 2, lang)}`, { fontMm: E.texto.notaMm });
  }
  p.cotaVSetas(pilha[alvo]!.z0 - zBase + p.m(2), pilha[alvo]!.z1 - zBase - p.m(2), xe - p.m(8), textoCota(pilha[alvo]!.z1 - pilha[alvo]!.z0), { lado: 'esq' });
  p.cotaH(xe, xd, (Number.isFinite(zLo) ? zLo - p.m(E.texto.notaMm + 5) : fund ? fund.z0 : 0) - p.m(5), textoCota(larg), { abaixo: true });

  // Cortes (ruptura) onde o pilar continua no lance vizinho, com o nome do lance.
  if (Number.isFinite(zLo)) {
    p.quebra(xe - p.m(0.6), xd + p.m(0.6), zLo);
    p.texto({ x: nivelX0 + p.m(5), y: zLo - p.m(E.texto.notaMm + 1.2) }, `${tx(lang, 'lanceTitulo')} ${rec.numero - 1}`, { fontMm: E.texto.notaMm });
  }
  if (Number.isFinite(zHi)) {
    p.quebra(xe - p.m(0.6), xd + p.m(0.6), zHi);
    p.texto({ x: nivelX0 + p.m(5), y: zHi + p.m(1.6) }, `${tx(lang, 'lanceTitulo')} ${rec.numero + 1}`, { fontMm: E.texto.notaMm });
  }

  // À direita do corpo, em texto vertical: chamadas das barras (coladas ao corpo, com líder até a barra) e, depois, uma
  // coluna por zona de estribo com a cota do trecho.
  const passoCol = p.m(5);
  const xCol0 = xd + p.m(5);
  const ocupados: { x: number; z0: number; z1: number }[] = [];
  const larguraTxt = (t: string): number => p.m(larguraTextoMm(t, E.texto.corpoMm));
  barrasDoLance.forEach((l, i) => {
    const meia = larguraTxt(l.txt) / 2 + p.m(1);
    const desejado = (l.y0 + l.y1) / 2;
    const centro = Math.min(Math.max(desejado, l.y0 + 0 * meia), Math.max(l.y0, l.y1));
    const lo = Math.max(l.y0, centro - meia);
    void lo;
    const c = Math.min(Math.max(desejado, l.y0 + meia), Math.max(l.y0 + meia, l.y1 - meia));
    let col = 0;
    while (ocupados.some((o) => o.x === col && o.z0 < c + meia && o.z1 > c - meia)) col++;
    ocupados.push({ x: col, z0: c - meia, z1: c + meia });
    const xTxt = xCol0 + col * passoCol;
    p.linha('lider', [{ x: l.x, y: c }, { x: xTxt - p.m(1.4), y: c }]);
    p.textoVertical(xTxt, c, l.txt);
    void i;
  });
  void colunasTexto;
  const nCols = ocupados.reduce((mx, o) => Math.max(mx, o.x + 1), 0);
  let k = 0;
  ctxs.forEach((c, i) => {
    if (i !== alvo) return;
    const z0 = pilha[i]!.z0 - zBase;
    for (const e of estribosDoPilar(c)) {
      for (const z of e.zonas) {
        const txt = chamadaDaPosicao(e.grupo.posicao, lang, z.n, espacamentoNominalCm(z, e.grupo.posicao.espacamentoCm));
        const a = z0 + (z.n > 1 ? z.sIni : Math.max(0, z.sIni - 0.05));
        const b = z0 + (z.n > 1 ? z.sFim : Math.min(c.altura, z.sFim + 0.05));
        p.cotaVTextoVertical(a, b, xCol0 + (nCols + 0.6) * passoCol + k * p.m(6), txt, { limites: [z0, z0 + c.altura] });
        k++;
      }
    }
  });

  const nome = `${rec.marcaBase ?? c0.tituloMarca} ${tx(lang, vista === 'H' ? 'vistaH' : 'vistaB')}`;
  const cb = p.caixa();
  p.titulo({ x: xe, y: cb.maxY + p.m(E.texto.subtituloMm + 5) }, nome, textoEscalaImpresso(lang, c0.escalaVista));
  return { id: `vista-${vista}`, tipo: 'elevacao', titulo: nome, escala: c0.escalaVista, textoEscala: textoEscalaImpresso(lang, c0.escalaVista), lista: p.lista(), caixa: p.caixa() };
}
