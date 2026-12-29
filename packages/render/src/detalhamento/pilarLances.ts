import type { Vec2 } from '@hestia/geom';
import type { Project } from '@hestia/model';
import { chamadaDaPosicao } from './chamadas.ts';
import { blocoLivre, tamanhoDoDesenhoMm, type Bloco } from './compor.ts';
import { ESTILO_DESENHO_DETALHAMENTO, larguraTextoMm, numeroNoIdioma, textoCota } from './estilo.ts';
import { Pincel } from './pincel.ts';
import { marcaNivel } from './simbolos.ts';
import { textoEscalaImpresso, tx } from './textos.ts';
import type { DesenhoDetalhe, OpcoesDetalhe } from './tipos.ts';
import { espacamentoNominalCm } from './vigaDados.ts';
import { estribosDoPilar, montarContextoPilar, type ContextoPilar } from './pilarContexto.ts';
import { desenharSecaoPilar } from './pilarSecao.ts';
import type { LancePilha } from './pilarPilha.ts';
import type { GrupoBarras, PontoLocal } from './baseElemento.ts';
import type { PosicaoBarra } from '@hestia/model';
import { arranquesDoPilar, fundacaoDoPilar } from './pilarArranque.ts';
import { recortarPorCota, type JanelaPilar } from './pilarRecorte.ts';
import { tracejado } from './linhasUnicas.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;

/** Passo entre colunas de barras (mm de papel), margem de segurança entre barras da mesma coluna (m) e alcance da barra até o nível. */
const PASSO_COLUNA_MM = 7;
const X_BARRAS0_MM = 24;
const X_COTA_MM = 15;
const FOLGA_MESMA_COLUNA = 0.02;
const ALCANCE_NIVEL = 0.12;

interface BarraDoLance {
  posicao: PosicaoBarra;
  /** Marca da fundação de onde sai (arranque); vazio nas barras do próprio pilar. */
  marcaOrigem?: string;
  /** Trajeto real (u, v, z) quando a barra é desenhada com a perna da dobra (arranque). */
  trajeto?: PontoLocal[];
  /** Altura (m acima da base do lance mais baixo) do pé e do topo da barra. */
  z0: number;
  z1: number;
  /** (u, v) do ponto mais alto de cada barra do grupo, para marcar a continuação na seção do lance de cima. */
  topoUV: Vec2[];
  coluna: number;
  /** Barra do lance de baixo com que esta se alinha (continuação). */
  deBaixo?: BarraDoLance;
}

const ehLongitudinal = (g: GrupoBarras): boolean => g.posicao.papel !== 'estribo' && g.posicao.papel !== 'estriboVertical' && g.posicao.papel !== 'arranque';

function barrasDoLance(c: ContextoPilar, zBaseLance: number): BarraDoLance[] {
  const out: BarraDoLance[] = [];
  for (const g of c.base.grupos) {
    if (!ehLongitudinal(g)) continue;
    const b = g.barras[0];
    if (!b || b.pts.length === 0) continue;
    const zs = b.pts.map((q) => q.z);
    out.push({ posicao: g.posicao, z0: zBaseLance + Math.min(...zs), z1: zBaseLance + Math.max(...zs), topoUV: g.barras.map((o) => {
      const alto = o.pts.reduce((m, q) => (q.z > m.z ? q : m), o.pts[0]!);
      return { x: alto.u, y: alto.v };
    }), coluna: -1 });
  }
  return out.sort((a, b) => b.posicao.bitolaMm - a.posicao.bitolaMm || a.posicao.numero - b.posicao.numero);
}

export interface ComposicaoLances {
  desenhos: DesenhoDetalhe[];
  bloco: Bloco;
  /** Número de lances desenhados. */
  lances: number;
  /** Janela vertical mostrada (m acima da base do primeiro lance desenhado), igual para as vistas H e B. */
  janela: JanelaPilar;
}

export interface OpcoesLances {
  /** Índice do pilar pedido entre os lances desenhados, número do lance na pilha inteira e total de lances da pilha. */
  alvo: number;
  numero: number;
  total: number;
  /** Os lances desenhados começam no lance mais baixo da pilha (só então há arranque da fundação). */
  comFundacao: boolean;
  /** Marca do pilar (a do lance mais baixo da pilha, com as dos pilares iguais); vale para todos os lances. */
  marcaBase?: string;
}

/**
 * Detalhamento do pilar do SEU lance, com um pequeno trecho do lance de baixo e do de cima quando existem: uma coluna, com as linhas de nível nomeadas (triângulo, nome e cota), a seção
 * de cada lance ao lado do respectivo trecho (com as legendas e o estribo desdobrado daquele lance), a cota do pé-direito
 * com setas, as barras de cada lance (as que continuam o lance de baixo ficam na mesma coluna, ligadas por traço fino, e a
 * emenda sobreposta ganha cota) e a chamada vertical dos estribos. Só apresentação: usa as barras que o app já gerou.
 */
export function desenharLances(project: Project, pilha: readonly LancePilha[], rec: OpcoesLances, opcoes: OpcoesDetalhe = {}): ComposicaoLances | null {
  const ctxs: ContextoPilar[] = [];
  for (const l of pilha) {
    const c = montarContextoPilar(project, l.coluna.id, opcoes);
    if (!c) return null;
    ctxs.push(c);
  }
  const c0 = ctxs[0]!;
  const { lang, perfil } = c0.base;
  const escala = c0.escalaVista;
  const p = new Pincel(escala, perfil);
  const m = (mm: number): number => p.m(mm);
  const zBase = pilha[0]!.z0;
  const faixas = pilha.map((l) => ({ z0: l.z0 - zBase, z1: l.z1 - zBase }));
  const H = faixas[faixas.length - 1]!.z1;

  // Barras de cada lance e atribuição de colunas (a continuação do lance de baixo usa a mesma coluna).
  const barras: BarraDoLance[][] = ctxs.map((c, i) => barrasDoLance(c, faixas[i]!.z0));
  // Arranques que saem da fundação sob o lance mais baixo (com a perna da dobra abaixo da base e a cota de ancoragem).
  const arranques = rec.comFundacao ? arranquesDoPilar(project, pilha[0]!.coluna, zBase) : [];
  for (const a of arranques) {
    const pts = a.barras[0]!;
    const alto = pts.reduce((mx, q) => (q.z > mx.z ? q : mx), pts[0]!);
    barras[0]!.push({ posicao: a.posicao, marcaOrigem: a.marcaOrigem, trajeto: pts, z0: a.z0, z1: a.z1, topoUV: [{ x: alto.u, y: alto.v }], coluna: -1 });
  }
  const ocupado: { coluna: number; a: number; b: number }[] = [];
  const livre = (coluna: number, a: number, b: number): boolean => !ocupado.some((o) => o.coluna === coluna && o.a < b + FOLGA_MESMA_COLUNA && o.b > a - FOLGA_MESMA_COLUNA);
  const usados = new Set<BarraDoLance>();
  barras.forEach((lista, i) => {
    for (const b of lista) {
      if (i > 0) {
        const junta = faixas[i]!.z0;
        const par = barras[i - 1]!.find(
          (o) => !usados.has(o) && o.posicao.bitolaMm === b.posicao.bitolaMm && o.z1 >= junta - ALCANCE_NIVEL && o.z1 - b.z0 <= 0.001,
        );
        if (par && livre(par.coluna, b.z0, b.z1)) {
          usados.add(par);
          b.coluna = par.coluna;
          b.deBaixo = par;
        }
      }
      if (b.coluna < 0) {
        let k = 0;
        while (!livre(k, b.z0, b.z1)) k++;
        b.coluna = k;
      }
      ocupado.push({ coluna: b.coluna, a: b.z0, b: b.z1 });
    }
  });
  // Janela: o lance pedido inteiro e, de cada vizinho, o trecho que cobre a emenda/ancoragem das barras de continuação
  // (50 diâmetros, no mínimo 0,60 m, e a sobreposição real mais 0,30 m), nunca mais que o lance vizinho.
  const alvo = rec.alvo;
  const trecho = (viz: number, lap: number): number => {
    const d = Math.max(0, ...barras[alvo]!.map((b) => b.posicao.bitolaMm), ...barras[viz]!.map((b) => b.posicao.bitolaMm)) / 1000;
    const alt = faixas[viz]!.z1 - faixas[viz]!.z0;
    return Math.min(alt, Math.max(0.6, Math.ceil((50 * d) / 0.05) * 0.05, lap + 0.3));
  };
  const lapAbaixo = Math.max(0, ...barras[alvo]!.map((b) => faixas[alvo]!.z0 - b.z0));
  const lapAcima = Math.max(0, ...barras[alvo]!.map((b) => b.z1 - faixas[alvo]!.z1), ...(barras[alvo + 1] ?? []).map((b) => faixas[alvo + 1]!.z0 - b.z0));
  const zLo = alvo > 0 ? faixas[alvo]!.z0 - trecho(alvo - 1, lapAbaixo) : -Infinity;
  const zHi = alvo < pilha.length - 1 ? faixas[alvo]!.z1 + trecho(alvo + 1, lapAcima) : Infinity;
  const nCol = Math.max(1, ...barras.flat().map((b) => b.coluna + 1));
  const xCol = (k: number): number => m(X_BARRAS0_MM + k * PASSO_COLUNA_MM);
  const nEstZonas = Math.max(1, ...ctxs.map((c) => estribosDoPilar(c).reduce((s, e) => s + e.zonas.length, 0)));
  const xEst0 = xCol(nCol) + m(4);
  const xFim = xEst0 + m(5 + (nEstZonas - 1) * 6) + m(8);

  // Fundação sob o lance mais baixo: faixa cinza com o arranque dentro dela (a dobra e a ancoragem ficam visíveis).
  const fund = rec.comFundacao ? fundacaoDoPilar(project, pilha[0]!.coluna, zBase) : null;
  if (fund) {
    const x1 = xFim - m(8);
    const caixa = [{ x: m(2), y: fund.z0 }, { x: x1, y: fund.z0 }, { x: x1, y: fund.z1 }, { x: m(2), y: fund.z1 }];
    p.preencher(caixa, p.paleta.concreto);
    p.linha('contorno-concreto', caixa, { closed: true });
    if (fund.marca) p.texto({ x: x1 - m(larguraTextoMm(fund.marca, E.texto.notaMm) + 2), y: fund.z0 + m(1) }, fund.marca, { fontMm: E.texto.notaMm });
    // Apoio real sem barras de arranque geradas: no pilar sobre viga a folha diz quantas entraram (inclusive zero);
    // nos demais apoios sem espera, avisa no próprio desenho, sem inventar armadura.
    const totalArranques = arranques.reduce((n, a) => n + a.barras.length, 0);
    if (fund.tipo === 'viga' && totalArranques > 0) {
      p.texto({ x: m(2), y: fund.z0 - m(E.texto.notaMm + 1.2) }, tx(lang, 'arranqueQtd').replace('{n}', String(totalArranques)), { fontMm: E.texto.notaMm });
    } else if (arranques.length === 0) {
      p.texto({ x: m(2), y: fund.z0 - m(E.texto.notaMm + 1.2) }, tx(lang, 'semArranque'), { fontMm: E.texto.notaMm });
    }
  }
  // Barras: traço grosso, chamada vertical centrada no trecho e emenda cotada quando há sobreposição.
  barras.forEach((lista, i) => {
    // A armadura própria do lance de cima não aparece (só o concreto dele); as barras que sobem do lance pedido, sim.
    if (i > alvo) return;
    for (const b of lista) {
      // Do lance de baixo só interessa o que sobe para este lance: em cinza interrompido, só o número e o lance.
      const antigo = i < alvo;
      if (antigo && b.z1 <= faixas[alvo]!.z0 + 0.02) continue;
      const x = xCol(b.coluna);
      const junta = faixas[i]!.z1;
      // Cada família com a sua cor: barra do lance (âmbar), arranque da fundação (tijolo) e o que passa do nível para o lance
      // de cima, o transpasse (verde-azulado).
      const desenhaBarra = (pts: Vec2[], arranque: boolean): void => {
        if (antigo) {
          for (const parte of recortarPorCota(pts, zLo, zHi)) {
            for (let k = 0; k + 1 < parte.length; k++) tracejado(p, 'lider', parte[k]!, parte[k + 1]!, 2, 1.2, 0.5);
          }
          return;
        }
        if (arranque) {
          for (const parte of recortarPorCota(pts, zLo, zHi)) p.linha('barra-arranque', parte);
          return;
        }
        for (const parte of recortarPorCota(pts, zLo, Math.min(zHi, junta))) p.linha('barra', parte);
        for (const parte of recortarPorCota(pts, Math.max(zLo, junta), zHi)) p.linha('barra', parte);
      };
      if (b.trajeto) {
        const uRef = b.trajeto.reduce((mx, q) => (q.z > mx.z ? q : mx), b.trajeto[0]!).u;
        desenhaBarra(b.trajeto.map((q) => ({ x: x + (q.u - uRef), y: q.z })), true);
        // Ancoragem: da ponta da barra até a base do pilar.
        // (uma só cota para todos os arranques de mesma ancoragem, na coluna mais à esquerda, para não bater nas chamadas vizinhas)
        const jaCotado = lista.some((o) => o.trajeto && o !== b && o.z0 === b.z0 && xCol(o.coluna) < x);
        if (!jaCotado && b.z0 < faixas[0]!.z0 - 0.02 && b.z0 >= zLo) p.cotaVTextoVertical(b.z0, faixas[0]!.z0, x - m(2.6), textoCota(faixas[0]!.z0 - b.z0), { lado: 'esq' });
      } else if (Math.min(b.z1, zHi) > Math.max(b.z0, zLo)) {
        const lap = b.z1 - junta;
        if (lap > 0.05) {
          // Sobe reta até o nível, desvia em rampa para dentro e segue reta até o fim do transpasse.
          const rampa = Math.min(0.25, lap / 2);
          desenhaBarra([{ x, y: b.z0 }, { x, y: junta }, { x: x + m(1.4), y: junta + rampa }, { x: x + m(1.4), y: b.z1 }], false);
        } else desenhaBarra([{ x, y: b.z0 }, { x, y: b.z1 }], false);
      }
      // Nos trechos dos lances vizinhos só a posição (a chamada completa está no detalhamento do próprio lance).
      const txt = i === alvo ? chamadaDaPosicao(b.posicao, lang) + (b.marcaOrigem ? ` (${b.marcaOrigem})` : '') : `N${b.posicao.numero} (${tx(lang, 'lanceTitulo').toLowerCase()} ${rec.numero + i - alvo})`;
      const meia = m((txt.length * E.texto.corpoMm * E.larguraCaractere) / 2);
      // A chamada do arranque fica acima do nível, para não passar sobre a linha do piso nem sobre a fundação.
      const pe = b.trajeto ? faixas[i]!.z0 + m(1) : Math.min(faixas[i]!.z0, b.z0);
      const lim = { z0: Math.max(pe, zLo), z1: Math.min(faixas[i]!.z1, zHi) };
      if (lim.z1 <= lim.z0) continue;
      const centro = Math.min(Math.max((Math.max(b.z0, zLo) + Math.min(b.z1, zHi)) / 2, lim.z0 + meia), Math.max(lim.z0 + meia, lim.z1 - meia));
      p.textoVertical(x + m(4.8), centro, txt, { cor: b.trajeto ? p.paleta.arranque : undefined });
      if (b.deBaixo && b.deBaixo.z1 < zHi && b.z0 > zLo) p.seg('lider', { x, y: b.deBaixo.z1 }, { x, y: b.z0 }, { cor: p.paleta.continuacao });
    }
  });
  // Emenda sobreposta: barra do lance de baixo que passa do pé da barra de cima (colunas distintas).
  for (let i = 1; i < barras.length; i++) {
    if (i !== alvo) continue;
    const junta = faixas[i]!.z0;
    for (const baixo of barras[i - 1]!) {
      if (baixo.z1 <= junta + 0.01) continue;
      const cima = barras[i]!.find((b) => b.deBaixo !== baixo && b.posicao.bitolaMm === baixo.posicao.bitolaMm && b.z0 < baixo.z1 - 0.01);
      if (!cima) continue;
      p.cotaVTextoVertical(cima.z0, baixo.z1, xCol(baixo.coluna) + m(2.2), textoCota(baixo.z1 - cima.z0), { lado: 'dir' });
    }
  }
  // Transpasse superior: as barras do lance pedido que sobem acima do nível para o pilar de cima.
  const topoAlvo = faixas[alvo]!.z1;
  const colunasCotadas = new Set<number>();
  for (const b of barras[alvo]!) {
    if (b.trajeto || b.z1 <= topoAlvo + 0.05 || colunasCotadas.has(b.coluna) || Math.min(b.z1, zHi) <= topoAlvo) continue;
    colunasCotadas.add(b.coluna);
    p.cotaVTextoVertical(topoAlvo, Math.min(b.z1, zHi), xCol(b.coluna) + m(5.2), textoCota(b.z1 - topoAlvo), { lado: 'dir' });
  }

  // Níveis: linha de ponta a ponta com o triângulo, o nome à esquerda e a cota (m) logo depois do triângulo.
  const ca = ctxs[alvo]!;
  const niveis: { z: number; nome: string; abs: number }[] = [
    { z: faixas[alvo]!.z0, nome: ca.nomeBase || ctxs[alvo - 1]?.nomeTopo || tx(lang, 'base'), abs: pilha[alvo]!.z0 },
    { z: faixas[alvo]!.z1, nome: ca.nomeTopo ?? ctxs[alvo + 1]?.nomeBase ?? tx(lang, 'topo'), abs: pilha[alvo]!.z1 },
  ];
  // Cortes (ruptura) onde o desenho continua no lance vizinho.
  const rotuloVizinho = (i: number): string => `${tx(lang, 'lanceTitulo')} ${rec.numero + i - alvo}`;
  if (Number.isFinite(zLo)) {
    // Coluna das barras (sem concreto): sem linha de ruptura; só o rótulo do lance vizinho, afastado das barras.
    p.texto({ x: m(5), y: zLo - m(E.texto.notaMm + 1.2) }, rotuloVizinho(alvo - 1), { fontMm: E.texto.notaMm });
  }
  if (Number.isFinite(zHi)) {
    p.texto({ x: m(5), y: zHi + m(1.6) }, rotuloVizinho(alvo + 1), { fontMm: E.texto.notaMm });
  }
  for (const n of niveis) {
    marcaNivel(p, 0, xFim, n.z, n.nome, -1);
    const cota = `${n.abs >= 0 ? '+' : ''}${numeroNoIdioma(n.abs, 2, lang)}`;
    p.texto({ x: m(5), y: n.z + m(0.9) }, cota, { fontMm: E.texto.notaMm });
  }

  // Pé-direito de cada lance, com setas, e a chamada vertical dos estribos de cada zona.
  ctxs.forEach((c, i) => {
    if (i !== alvo) return;
    const f = faixas[i]!;
    p.cotaVSetas(f.z0 + m(2), f.z1 - m(2), m(X_COTA_MM), textoCota(f.z1 - f.z0), { lado: 'dir' });
    let k = 0;
    for (const e of estribosDoPilar(c)) {
      for (const z of e.zonas) {
        const esp = espacamentoNominalCm(z, e.grupo.posicao.espacamentoCm);
        const t = chamadaDaPosicao(e.grupo.posicao, lang, z.n, esp);
        const a = f.z0 + (z.n > 1 ? z.sIni : Math.max(0, z.sIni - 0.05));
        const b = f.z0 + (z.n > 1 ? z.sFim : Math.min(c.altura, z.sFim + 0.05));
        p.cotaVTextoVertical(a, b, xEst0 + m(5 + k * 6), t, { limites: [f.z0, f.z1] });
        k++;
      }
    }
  });

  // Seções de cada lance (1:20): largura reservada à esquerda das linhas de nível.
  const secoes: DesenhoDetalhe[] = ctxs.flatMap((c, i) => {
    if (i !== alvo) return [];
    const deBaixo: Vec2[] = i > 0 ? barras[i - 1]!.filter((b) => !b.trajeto && b.z1 >= faixas[i]!.z0 - ALCANCE_NIVEL).flatMap((b) => b.topoUV) : [];
    const d = desenharSecaoPilar(c, { titulo: false, deBaixo, setasVista: true });
    return [{ ...d, id: `secao-lance-${rec.numero}` }];
  });
  const larguraNiveisMm = Math.max(0, ...niveis.map((n) => larguraTextoMm(n.nome, E.texto.notaMm))) + 8;
  const wSec = Math.max(...secoes.map((d) => tamanhoDoDesenhoMm(d).w));
  const nome = `${rec.marcaBase ?? c0.tituloMarca} - ${tx(lang, 'lanceTitulo')} ${rec.numero}`;
  const topoMostrado = Number.isFinite(zHi) ? zHi : H;
  p.reservar({ x: -m(wSec + larguraNiveisMm + 28), y: 0 });
  const escalaTxt = `${textoEscalaImpresso(lang, escala)} / 1:${c0.escalaSecao}`;
  p.titulo({ x: -m(wSec + larguraNiveisMm + 28), y: topoMostrado + m(E.texto.tituloMm + 14) }, nome, escalaTxt, { elemento: true });
  // Legenda das famílias de armadura (amostra + nome), no canto da composição, só das que aparecem.
  {
    const temArranque = barras.some((l) => l.some((b) => b.trajeto));
    const familias: { papel: 'barra' | 'barra-arranque' | 'estribo-corte'; nome: string }[] = [
      { papel: 'barra', nome: tx(lang, 'famPilar') },
      ...(temArranque ? [{ papel: 'barra-arranque' as const, nome: tx(lang, 'famArranque') }] : []),
      { papel: 'estribo-corte', nome: tx(lang, 'famEstribo') },
    ];
    const x0 = -m(wSec + larguraNiveisMm + 28);
    familias.forEach((f, k) => {
      const y = topoMostrado - m(2 + k * (E.texto.notaMm + 1.8));
      p.seg(f.papel, { x: x0, y }, { x: x0 + m(8), y });
      p.texto({ x: x0 + m(10), y: y - m(E.texto.notaMm * 0.35) }, f.nome, { fontMm: E.texto.notaMm });
    });
  }
  const cb = p.caixa();
  const k = 1000 / escala;
  const originX = (0 - cb.minX) * k;
  const desenho: DesenhoDetalhe = { id: 'lances', tipo: 'elevacao', titulo: nome, escala, textoEscala: escalaTxt, lista: p.lista(), caixa: cb };
  const itens: { d: DesenhoDetalhe; x: number; y: number }[] = [{ d: desenho, x: 0, y: 0 }];
  secoes.forEach((d) => {
    const t = tamanhoDoDesenhoMm(d);
    const f = faixas[alvo]!;
    const yMeio = (((f.z0 + f.z1) / 2 - cb.minY) * k);
    itens.push({ d, x: originX - 6 - larguraNiveisMm - t.w, y: yMeio - t.h / 2 });
  });
  const bloco = blocoLivre(itens);
  bloco.ref = (0 - cb.minY) * k + bloco.itens[0]!.y;
  return { desenhos: itens.map((it) => it.d), bloco, lances: pilha.length, janela: { zLo, zHi } };
}
