import type { Vec2 } from '@hestia/geom';
import { chamadaDaPosicao, papelDaPosicao } from './chamadas.ts';
import { ESTILO_DESENHO_DETALHAMENTO, textoCota } from './estilo.ts';
import { Pincel } from './pincel.ts';
import { marcaCorteGen } from './simbolos.ts';
import { textoEscalaImpresso, tx } from './textos.ts';
import { extensao } from './baseElemento.ts';
import type { DesenhoDetalhe } from './tipos.ts';
import { direcaoDoGrupo, malhasPorDirecao, type ContextoSapata } from './sapataContexto.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;

/** Planta da sapata 1:25: contorno, pilar com diagonais, as malhas em duas direções, cotas, eixos e marcas do corte A. */
export function desenharPlantaSapata(c: ContextoSapata): DesenhoDetalhe {
  const { lang, perfil } = c.base;
  const p = new Pincel(c.escalaPlanta, perfil);
  const us = c.contorno.map((q) => q.x);
  const vs = c.contorno.map((q) => q.y);
  const minU = Math.min(...us);
  const maxU = Math.max(...us);
  const minV = Math.min(...vs);
  const maxV = Math.max(...vs);
  p.preencher(c.contorno, p.paleta.concreto);
  p.linha('contorno-concreto', c.contorno, { closed: true });

  // Barras da malha: todas finas, a primeira e a última de cada grupo grossas.
  const malhas = malhasPorDirecao(c.base.grupos);
  for (const g of malhas) {
    const dir = direcaoDoGrupo(g);
    const cruz = dir === 'u' ? 'v' : 'u';
    const ord = [...g.barras].sort((a, b) => extensao(a, cruz).min - extensao(b, cruz).min);
    ord.forEach((b, i) => {
      const e = extensao(b, dir);
      const k = extensao(b, cruz).min;
      const pts: Vec2[] = dir === 'u' ? [{ x: e.min, y: k }, { x: e.max, y: k }] : [{ x: k, y: e.min }, { x: k, y: e.max }];
      // Todas as barras na cor da posição (a mesma da tabela); as das bordas grossas.
      const papel = papelDaPosicao(g.posicao, b.barra);
      const borda = i === 0 || i === ord.length - 1;
      p.linha(borda ? papel : 'barra-interna', pts, !borda && papel === 'barra-negativa' ? { cor: p.paleta.negativa } : {});
    });
  }

  if (c.topo) {
    // Sapata piramidal: o topo do tronco aparece como retângulo fino dentro do contorno.
    const w = c.topo.u / 2;
    const l = c.topo.v / 2;
    p.linha('lider', [{ x: -w, y: -l }, { x: w, y: -l }, { x: w, y: l }, { x: -w, y: l }], { closed: true });
  }
  if (c.colunaPoly) {
    p.linha('contorno-concreto', c.colunaPoly, { closed: true });
    const q = c.colunaPoly;
    if (q.length === 4) {
      p.seg('lider', q[0]!, q[2]!);
      p.seg('lider', q[1]!, q[3]!);
    }
  }
  p.tracoPonto({ x: minU - p.m(8), y: 0 }, { x: maxU + p.m(8), y: 0 });
  p.tracoPonto({ x: 0, y: minV - p.m(8) }, { x: 0, y: maxV + p.m(8) });

  // Cotas externas: largura embaixo, comprimento à esquerda.
  p.cotaH(minU, maxU, minV - p.m(6), textoCota(maxU - minU), { abaixo: true });
  p.cotaV(minV, maxV, minU - p.m(6), textoCota(maxV - minV), { lado: 'esq' });

  // Chamadas das malhas: cota do trecho das barras com a chamada ao lado (direita para as que correm em u, em cima para as que correm em v).
  let nDir = 0;
  let nTopo = 0;
  for (const g of malhas) {
    const dir = direcaoDoGrupo(g);
    const cruz = dir === 'u' ? 'v' : 'u';
    const ks = g.barras.map((b) => extensao(b, cruz).min).sort((a, b) => a - b);
    const txt = chamadaDaPosicao(g.posicao, lang, g.barras.length);
    if (dir === 'u') {
      const x = maxU + p.m(8 + nDir * 0);
      p.cotaV(ks[0]!, ks[ks.length - 1]!, x, txt, { xRef: maxU });
      nDir++;
    } else {
      const y = maxV + p.m(8 + nTopo * 7);
      p.cotaH(ks[0]!, ks[ks.length - 1]!, y, txt, { yRef: maxV });
      nTopo++;
    }
  }

  // Marcas do corte A (horizontal, pelo eixo do pilar).
  marcaCorteGen(p, { x: minU - p.m(1), y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, 'A');
  marcaCorteGen(p, { x: maxU + p.m(1), y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }, 'A');

  const nome = `${c.base.marca} ${tx(lang, 'planta')}`;
  const cb = p.caixa();
  const yVista = cb.maxY + p.m(E.texto.subtituloMm + 6);
  p.titulo({ x: minU, y: yVista }, tx(lang, 'planta').toUpperCase(), textoEscalaImpresso(lang, c.escalaPlanta));
  p.titulo({ x: minU, y: yVista + p.m(E.texto.subtituloMm + E.texto.corpoMm + 7) }, c.base.tituloMarca, '', { elemento: true });
  return { id: 'planta', tipo: 'elevacao', titulo: nome, escala: c.escalaPlanta, textoEscala: textoEscalaImpresso(lang, c.escalaPlanta), lista: p.lista(), caixa: p.caixa() };
}
