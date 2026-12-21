import type { Vec2 } from '@hestia/geom';
import { chamadaDaPosicao } from './chamadas.ts';
import { ESTILO_DESENHO_DETALHAMENTO, textoCota } from './estilo.ts';
import { Pincel } from './pincel.ts';
import { marcaCorteGen } from './simbolos.ts';
import { textoEscalaImpresso, tx } from './textos.ts';
import type { DesenhoDetalhe } from './tipos.ts';
import type { ContextoSapata } from './sapataContexto.ts';
import { LinhasUnicas, tracejado } from './linhasUnicas.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;

/** Planta do bloco sobre estacas 1:25: contorno, estacas em círculo com a gaiola, estribos, cotas entre eixos e marcas dos cortes A e B. */
export function desenharPlantaBloco(c: ContextoSapata): DesenhoDetalhe {
  const { lang, perfil } = c.base;
  const p = new Pincel(c.escala, perfil);
  const us = c.contorno.map((q) => q.x);
  const vs = c.contorno.map((q) => q.y);
  const minU = Math.min(...us);
  const maxU = Math.max(...us);
  const minV = Math.min(...vs);
  const maxV = Math.max(...vs);
  p.preencher(c.contorno, p.paleta.concreto);
  p.linha('contorno-concreto', c.contorno, { closed: true });

  // Vigas que chegam ao bloco (contexto, tracejadas).
  for (const [a, b] of c.vigas) tracejado(p, 'lider', a, b);

  // Estribos do bloco (horizontais e verticais) projetados em planta, finos.
  const unicas = new LinhasUnicas(p, 0.8);
  for (const g of c.base.grupos) {
    const forma = g.posicao.forma.codigo;
    if (g.posicao.papel === 'longitudinal' || forma === 'estriboCircular') continue;
    // Tirante/malha do bloco: barras grossas; estribos: traço fino.
    const papelTraco = g.posicao.papel === 'malha' ? 'barra-tirante' : g.posicao.papel === 'arranque' ? 'barra-arranque' : 'estribo-corte';
    for (const b of g.barras) unicas.linha(papelTraco, b.pts.map((q) => ({ x: q.u, y: q.v })));
  }
  // Estacas: círculo do fuste, gaiola e barras em pontos (as barras da estaca ficam por baixo do bloco).
  for (const e of c.estacas) {
    const circulo = p.pontosArco({ x: e.u, y: e.v }, e.raio, 0, 360, 36);
    p.linha('contorno-concreto', circulo, { closed: true, mm: 0.35 });
  }
  for (const g of c.base.grupos) {
    if (g.posicao.papel !== 'longitudinal') continue;
    for (const b of g.barras) p.ponto({ x: b.pts[0]!.u, y: b.pts[0]!.v }, b.barra.raioM ?? b.barra.bitolaMm / 2000, p.paleta.barra);
  }
  for (const g of c.base.grupos) {
    if (g.posicao.forma.codigo !== 'estriboCircular') continue;
    for (const b of g.barras) p.linha('estribo-corte', b.pts.map((q) => ({ x: q.u, y: q.v })));
  }

  // Pilar sobre o bloco: contorno e diagonais, como na sapata.
  if (c.colunaPoly) {
    p.linha('contorno-concreto', c.colunaPoly, { closed: true });
    const q = c.colunaPoly;
    if (q.length === 4) {
      p.seg('lider', q[0]!, q[2]!);
      p.seg('lider', q[1]!, q[3]!);
    }
  }

  p.tracoPonto({ x: minU - p.m(10), y: 0 }, { x: maxU + p.m(10), y: 0 });
  p.tracoPonto({ x: 0, y: minV - p.m(10) }, { x: 0, y: maxV + p.m(10) });

  // Cotas: largura e comprimento do bloco, e as distâncias entre os eixos das estacas.
  p.cotaH(minU, maxU, minV - p.m(6), textoCota(maxU - minU), { abaixo: true });
  p.cotaV(minV, maxV, minU - p.m(6), textoCota(maxV - minV), { lado: 'esq' });
  const eixosU = [...new Set(c.estacas.map((e) => Math.round(e.u * 1000) / 1000))].sort((a, b) => a - b);
  for (let i = 0; i + 1 < eixosU.length; i++) p.cotaH(eixosU[i]!, eixosU[i + 1]!, maxV + p.m(14), textoCota(eixosU[i + 1]! - eixosU[i]!), { yRef: maxV });
  const eixosV = [...new Set(c.estacas.map((e) => Math.round(e.v * 1000) / 1000))].sort((a, b) => a - b);
  for (let i = 0; i + 1 < eixosV.length; i++) p.cotaV(eixosV[i]!, eixosV[i + 1]!, maxU + p.m(6), textoCota(eixosV[i + 1]! - eixosV[i]!), { xRef: maxU });

  marcaCorteGen(p, { x: minU - p.m(1), y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, 'A');
  marcaCorteGen(p, { x: maxU + p.m(1), y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }, 'A');
  marcaCorteGen(p, { x: 0, y: minV - p.m(1) }, { x: 0, y: -1 }, { x: 1, y: 0 }, 'B');
  marcaCorteGen(p, { x: 0, y: maxV + p.m(1) }, { x: 0, y: 1 }, { x: 1, y: 0 }, 'B');

  // Chamadas dos estribos, com a descrição entre parênteses e líder curto.
  const x0 = maxU + p.m(16);
  const passo = p.m(E.texto.corpoMm * 1.7);
  const chamadas = c.base.grupos
    .filter((g) => g.posicao.papel !== 'longitudinal')
    .map((g) => {
      const txt = `${chamadaDaPosicao(g.posicao, lang)} ${g.posicao.papel === 'estribo' || g.posicao.papel === 'estriboVertical' ? tx(lang, 'estribos') : ''}`.trim();
      const alvo = g.barras[0]!.pts.reduce((m, q) => (q.u > m.u ? q : m), g.barras[0]!.pts[0]!);
      return { txt, de: { x: alvo.u, y: alvo.v } as Vec2 };
    })
    .sort((a, b) => b.de.y - a.de.y);
  // Líder em cotovelo (horizontal, vertical, horizontal): nunca atravessa o desenho na diagonal; o texto vai na altura da
  // barra, empurrado para baixo só o necessário para não encostar no anterior.
  let yAnt = Infinity;
  chamadas.forEach((q, k) => {
    const y = Math.min(q.de.y, yAnt - passo);
    yAnt = y;
    const xv = maxU + p.m(4 + 2.4 * (k % 3));
    p.linha('lider', [q.de, { x: xv, y: q.de.y }, { x: xv, y: y + p.m(E.texto.corpoMm * 0.37) }, { x: x0 - p.m(1), y: y + p.m(E.texto.corpoMm * 0.37) }]);
    p.texto({ x: x0, y }, q.txt);
  });

  const diam = c.estacas.length > 0 ? Math.round(c.estacas[0]!.raio * 200) : 0;
  const nome = `${c.base.marca}${c.estacas.length > 0 ? ` ${c.estacas.length}xø${diam}` : ''} ${tx(lang, 'planta')}`;
  // Legenda das famílias de armadura que aparecem na planta (estacas × tirante × estribos).
  {
    const tem = (f: (g: (typeof c.base.grupos)[number]) => boolean): boolean => c.base.grupos.some(f);
    const itens: { papel: 'barra' | 'barra-arranque' | 'barra-tirante' | 'estribo-corte'; nome: string }[] = [
      ...(tem((g) => g.posicao.papel === 'longitudinal') ? [{ papel: 'barra' as const, nome: tx(lang, 'famEstacas') }] : []),
      ...(tem((g) => g.posicao.papel === 'malha') ? [{ papel: 'barra-tirante' as const, nome: tx(lang, 'famTirante') }] : []),
      ...(tem((g) => g.posicao.papel === 'arranque') ? [{ papel: 'barra-arranque' as const, nome: tx(lang, 'famArranque') }] : []),
      ...(tem((g) => g.posicao.papel === 'estribo' || g.posicao.papel === 'estriboVertical') ? [{ papel: 'estribo-corte' as const, nome: tx(lang, 'famEstribo') }] : []),
    ];
    p.legenda(minU - p.m(40), maxV, itens);
  }
  const cb = p.caixa();
  const yVista = cb.maxY + p.m(E.texto.subtituloMm + 6);
  p.titulo({ x: minU, y: yVista }, tx(lang, 'planta').toUpperCase(), textoEscalaImpresso(lang, c.escala));
  const rotuloEstacas = c.estacas.length > 0 ? ` ${c.estacas.length}xø${diam}` : '';
  p.titulo({ x: minU, y: yVista + p.m(E.texto.subtituloMm + E.texto.corpoMm + 7) }, `${c.base.tituloMarca}${rotuloEstacas}`, '', { elemento: true });
  return { id: 'planta', tipo: 'elevacao', titulo: nome, escala: c.escala, textoEscala: textoEscalaImpresso(lang, c.escala), lista: p.lista(), caixa: p.caixa() };
}
