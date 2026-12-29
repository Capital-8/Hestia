import type { Vec2 } from '@hestia/geom';
import type { Lang } from '../i18n.ts';
import { ESTILO_DESENHO_DETALHAMENTO, larguraTextoMm, textoBitola } from './estilo.ts';
import type { Pincel } from './pincel.ts';
import { tx } from './textos.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;

export interface PontoLegenda {
  x: number;
  y: number;
  bitolaMm: number;
  raio: number;
  pele?: boolean;
  /** Número da posição (N) da barra, quando a legenda deve dizer qual é. */
  numero?: number;
}

interface LinhaLegenda {
  n: number;
  bitolaMm: number;
  numero?: number | undefined;
  y: number;
  xDireita: number;
  pele: boolean;
}

function agrupar(pts: readonly PontoLegenda[], porBitola: boolean): LinhaLegenda[] {
  const grupos: { itens: PontoLegenda[] }[] = [];
  for (const q of [...pts].sort((a, b) => b.y - a.y)) {
    const g = grupos.find((x) => x.itens[0]!.bitolaMm === q.bitolaMm && x.itens[0]!.numero === q.numero && !!x.itens[0]!.pele === !!q.pele && (q.pele || porBitola || Math.abs(x.itens[0]!.y - q.y) < 0.012));
    if (g) g.itens.push(q);
    else grupos.push({ itens: [q] });
  }
  return grupos
    .map((g) => ({
      n: g.itens.length,
      bitolaMm: g.itens[0]!.bitolaMm,
      y: g.itens.reduce((a, q) => a + q.y, 0) / g.itens.length,
      xDireita: Math.max(...g.itens.map((q) => q.x + q.raio)),
      pele: !!g.itens[0]!.pele,
      numero: g.itens[0]!.numero,
    }))
    .sort((a, b) => b.y - a.y);
}

/** Legendas `n ø bitola` à direita de uma seção, uma por grupo, com líder curto e texto afastado para não colidir. */
export function legendarPontos(p: Pincel, pts: readonly PontoLegenda[], lang: Lang, xBorda: number, porBitola = false): void {
  const linhas = agrupar(pts, porBitola);
  const xTexto = xBorda + p.m(9);
  const passo = p.m(E.texto.corpoMm * 1.3);
  let yAnterior = Infinity;
  for (const l of linhas) {
    const yTxt = Math.min(l.y, yAnterior - passo);
    yAnterior = yTxt;
    const rot = `${l.n} ${l.numero ? `N${l.numero} ` : ''}${textoBitola(l.bitolaMm, lang)}${l.pele ? ` (${tx(lang, 'pele')})` : ''}`;
    const cotovelo = Math.max(l.xDireita, xBorda) + p.m(3);
    p.linha('lider', [{ x: l.xDireita + p.m(0.4), y: l.y }, { x: cotovelo, y: l.y }, { x: xTexto - p.m(1), y: yTxt }]);
    p.texto({ x: xTexto, y: yTxt - p.m(E.texto.corpoMm * 0.37) }, rot);
  }
}

/** Marca de nível: linha, triângulo cheio apontando para ela e o nome do nível. `lado` 1 escreve à direita, -1 à esquerda. */
export function marcaNivel(p: Pincel, x0: number, x1: number, y: number, nome: string, lado: 1 | -1 = 1): void {
  p.seg('lider', { x: x0, y }, { x: x1, y });
  const xt = lado === 1 ? x1 : x0;
  const t = p.m(2.4);
  const xm = xt - lado * t * 0.8;
  p.preencher([{ x: xm, y }, { x: xm - t * 0.6, y: y + t }, { x: xm + t * 0.6, y: y + t }], p.paleta.texto);
  const w = p.m(larguraTextoMm(nome, E.texto.notaMm) * 1.1);
  p.texto({ x: lado === 1 ? xt + p.m(1.5) : xt - p.m(1.5) - w, y: y + p.m(0.8) }, nome, { fontMm: E.texto.notaMm });
}

/** Linha de chamada com cotovelo: do ponto da barra ao texto (que fica à esquerda de `xTexto`, a linha de base em `yTexto`). */
export function chamadaComLider(p: Pincel, de: Vec2, xTexto: number, yTexto: number, texto: string): void {
  p.linha('lider', [de, { x: xTexto - p.m(1), y: yTexto + p.m(E.texto.corpoMm * 0.37) }]);
  p.texto({ x: xTexto, y: yTexto }, texto);
}

/** Marca de corte genérica: haste saindo de `base` na direção `fora`, ressalto e seta na direção `seta`, com a letra do corte. */
export function marcaCorteGen(p: Pincel, base: Vec2, fora: Vec2, seta: Vec2, letra: string): void {
  const L5 = p.m(E.simbolo.marcaCorteMm);
  const topo = { x: base.x + fora.x * L5, y: base.y + fora.y * L5 };
  p.seg('simbolo-corte', base, topo);
  const ponta = { x: topo.x + seta.x * p.m(3.2), y: topo.y + seta.y * p.m(3.2) };
  p.seg('simbolo-corte', topo, ponta);
  const tip = { x: topo.x + seta.x * p.m(4.6), y: topo.y + seta.y * p.m(4.6) };
  p.seta(tip, seta, 'simbolo-corte');
  p.texto({ x: topo.x + seta.x * p.m(6.2) - (seta.x < 0 ? p.m(2) : 0), y: topo.y + seta.y * p.m(6.2) - p.m(E.texto.corpoMm * 0.37) }, letra);
}
