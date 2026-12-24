import type { Vec2 } from '@hestia/geom';
import { chamadaDaPosicao } from './chamadas.ts';
import { ESTILO_DESENHO_DETALHAMENTO, larguraTextoMm, textoCota } from './estilo.ts';
import { Pincel } from './pincel.ts';
import { marcaCorteGen } from './simbolos.ts';
import { textoEscalaImpresso, tx } from './textos.ts';
import type { DesenhoDetalhe } from './tipos.ts';
import type { ContextoSapata } from './sapataContexto.ts';
import { LinhasUnicas, tracejado } from './linhasUnicas.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;

/** Camada de armadura desenhada numa planta própria do bloco. `todas` reúne o que existir (compatibilidade). */
export type CamadaBloco = 'arranque' | 'tirante' | 'estribo' | 'todas';

export function camadaDoGrupo(g: { posicao: { papel: string } }): Exclude<CamadaBloco, 'todas'> {
  if (g.posicao.papel === 'arranque') return 'arranque';
  if (g.posicao.papel === 'malha') return 'tirante';
  return 'estribo';
}

const gruposDaCamada = (c: ContextoSapata, camada: CamadaBloco) =>
  camada === 'todas' ? c.base.grupos : c.base.grupos.filter((g) => camadaDoGrupo(g) === camada);

/** Planta do bloco sobre estacas 1:25: contorno, estacas em círculo, pilar, cotas, marcas A/B e UMA camada de armadura. */
export function desenharPlantaBloco(c: ContextoSapata, camada: CamadaBloco = 'todas', id = 'planta'): DesenhoDetalhe {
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

  // Vigas que chegam ao bloco (contexto): só o toco encostado no contorno, tracejado curto.
  if (camada === 'todas' || camada === 'arranque') for (const [a, b] of c.vigas) tracejado(p, 'lider', a, b);

  const grupos = gruposDaCamada(c, camada);
  // Barras da camada escolhida, agrupadas: tirante/malha e arranque grossos, estribos finos.
  const unicas = new LinhasUnicas(p, 0.8);
  for (const g of grupos) {
    const forma = g.posicao.forma.codigo;
    if (g.posicao.papel === 'longitudinal' || forma === 'estriboCircular') continue;
    const papelTraco = g.posicao.papel === 'malha' ? 'barra-tirante' : g.posicao.papel === 'arranque' ? 'barra-arranque' : 'estribo-corte';
    for (const b of g.barras) unicas.linha(papelTraco, b.pts.map((q) => ({ x: q.u, y: q.v })));
  }
  // Estacas: só o círculo do fuste (a armadura delas está no detalhe da estaca).
  for (const e of c.estacas) {
    const circulo = p.pontosArco({ x: e.u, y: e.v }, e.raio, 0, 360, 36);
    p.linha('contorno-concreto', circulo, { closed: true, mm: 0.35 });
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

  // Eixos das estacas: só tocos junto ao contorno, sem atravessar o concreto nem as cotas.
  const eixoU = [...new Set(c.estacas.map((e) => Math.round(e.u * 1000) / 1000))];
  const eixoV = [...new Set(c.estacas.map((e) => Math.round(e.v * 1000) / 1000))];
  for (const v of eixoV) {
    if (v < minV || v > maxV) continue;
    p.tracoPonto({ x: minU - p.m(3), y: v }, { x: minU - p.m(0.6), y: v });
    p.tracoPonto({ x: maxU + p.m(0.6), y: v }, { x: maxU + p.m(3), y: v });
  }
  for (const u of eixoU) {
    if (u < minU || u > maxU) continue;
    p.tracoPonto({ x: u, y: minV - p.m(3) }, { x: u, y: minV - p.m(0.6) });
    p.tracoPonto({ x: u, y: maxV + p.m(0.6) }, { x: u, y: maxV + p.m(3) });
  }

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

  // Chamadas da camada, todas fora da peça, com líder em cotovelo a partir do ponto mais à direita da barra.
  const x0 = maxU + p.m(18);
  const passo = p.m(E.texto.corpoMm * 1.7);
  const chamadas = grupos
    .filter((g) => g.posicao.papel !== 'longitudinal')
    .map((g) => {
      const txt = `${chamadaDaPosicao(g.posicao, lang)} ${g.posicao.papel === 'estribo' || g.posicao.papel === 'estriboVertical' ? tx(lang, 'estribos') : ''}`.trim();
      const alvo = g.barras[0]!.pts.reduce((m, q) => (q.u > m.u || (q.u === m.u && q.v > m.v) ? q : m), g.barras[0]!.pts[0]!);
      return { txt, de: { x: alvo.u, y: alvo.v } as Vec2 };
    })
    .sort((a, b) => b.de.y - a.de.y);
  let yAnt = Infinity;
  chamadas.forEach((q, k) => {
    const y = Math.min(q.de.y, yAnt - passo);
    yAnt = y;
    const xv = maxU + p.m(4 + (k % 3) * 1.2);
    p.linha('lider', [q.de, { x: maxU + p.m(2), y: q.de.y }, { x: xv, y: q.de.y }, { x: xv, y: y + p.m(E.texto.corpoMm * 0.37) }, { x: x0 - p.m(1), y: y + p.m(E.texto.corpoMm * 0.37) }]);
    p.texto({ x: x0, y }, q.txt);
  });

  const diam = c.estacas.length > 0 ? Math.round(c.estacas[0]!.raio * 200) : 0;
  const chaveCamada: Record<CamadaBloco, 'famArranque' | 'famTirante' | 'famEstribo' | null> = {
    arranque: 'famArranque',
    tirante: 'famTirante',
    estribo: 'famEstribo',
    todas: null,
  };
  const nomeCamada = chaveCamada[camada] ? tx(lang, chaveCamada[camada]!) : '';
  const nomeBase = `${c.base.marca}${c.estacas.length > 0 ? ` ${c.estacas.length}xø${diam}` : ''} ${tx(lang, 'planta')}`;
  // Na lista lateral o texto é cortado à direita: a camada (o que diferencia as três plantas) vem primeiro.
  const nome = nomeCamada ? `${nomeCamada} — ${nomeBase}` : nomeBase;
  // Legenda das famílias de armadura que aparecem nesta planta.
  {
    const tem = (f: (g: (typeof grupos)[number]) => boolean): boolean => grupos.some(f);
    const itens: { papel: 'barra-arranque' | 'barra-tirante' | 'estribo-corte'; nome: string }[] = [
      ...(tem((g) => g.posicao.papel === 'malha') ? [{ papel: 'barra-tirante' as const, nome: tx(lang, 'famTirante') }] : []),
      ...(tem((g) => g.posicao.papel === 'arranque') ? [{ papel: 'barra-arranque' as const, nome: tx(lang, 'famArranque') }] : []),
      ...(tem((g) => g.posicao.papel === 'estribo' || g.posicao.papel === 'estriboVertical') ? [{ papel: 'estribo-corte' as const, nome: tx(lang, 'famEstribo') }] : []),
    ];
    if (itens.length > 0) p.legenda(minU - p.m(40), maxV, itens);
  }
  const cb = p.caixa();
  const yVista = cb.maxY + p.m(E.texto.subtituloMm + 6);
  const tituloPlanta = tx(lang, 'planta').toUpperCase();
  p.titulo({ x: minU, y: yVista }, tituloPlanta, textoEscalaImpresso(lang, c.escalaPlanta));
  if (nomeCamada) {
    // O nome da camada fica na mesma linha e no mesmo corpo do título ("PLANTA - ARRANQUE"), não como expoente.
    const fonte = E.texto.subtituloMm;
    const yBase = yVista - p.m(fonte * 0.8);
    const xSeparador = minU + p.m(larguraTextoMm(tituloPlanta, fonte) + 1.2);
    p.texto({ x: xSeparador, y: yBase }, '-', { fontMm: fonte, cor: p.paleta.titulo });
    p.texto({ x: xSeparador + p.m(larguraTextoMm('-', fonte) + 1.2), y: yBase }, nomeCamada, { fontMm: fonte });
  }
  const rotuloEstacas = c.estacas.length > 0 ? ` ${c.estacas.length}xø${diam}` : '';
  p.titulo({ x: minU, y: yVista + p.m(E.texto.subtituloMm + E.texto.corpoMm + 7) }, `${c.base.tituloMarca}${rotuloEstacas}`, '', { elemento: true });
  return { id, tipo: 'elevacao', titulo: nome, escala: c.escalaPlanta, textoEscala: textoEscalaImpresso(lang, c.escalaPlanta), lista: p.lista(), caixa: p.caixa() };
}
