import { CINZA, CINZA_CLARO, Desenho, PAPEL, TINTA, TRACO, TRACO_CORTE, TRACO_FINO, VERMELHO } from './desenho.ts';
import type { Lang } from '../../i18n.ts';
import { tp } from './textos.ts';

/*
 * Detalhe: registro de recalque na calçada, em corte. Caixa de alvenaria sob tampão de ferro fundido, sobre concreto magro e
 * brita, com registro de gaveta, curva, niple, adaptador de engate rápido com tampão e dreno. Planta da tampa ao lado.
 * Medidas em mm, valores típicos (conferir). Tubo de 2½" (DN 65, Ø externo ≈ 76 mm).
 */

export function desenharRegistroRecalque(v: Record<string, number>, lang: Lang, d: Desenho): void {
  const tw = v.tampaLargura!;
  const tpf = v.tampaProfundidade!;
  const t = v.paredeAlvenaria!;
  const wi = v.caixaInternaLargura!;
  const hi = v.caixaInternaAltura!;
  const brita = v.lastroBrita!;
  const cm = v.concretoMagro!;
  const dren = v.diametroDreno!;
  const calcada = 60;
  const od = 76;
  const xi = wi / 2;
  const xe = xi + t;
  const meia = Math.max(xe + 500, 900);
  const prof = 300;

  const yFundo = -calcada - hi; // piso interno da caixa
  const yBase = yFundo - cm; // base do concreto magro (sem a brita, que fica dentro)
  const yTerra = yBase - prof;

  // solo em volta da caixa
  d.corteSolo(-meia, yTerra, meia - xe, -calcada - yTerra);
  d.corteSolo(xe, yTerra, meia - xe, -calcada - yTerra);
  d.corteSolo(-xe, yTerra, 2 * xe, yBase - yTerra);
  d.linha(-meia, yTerra, meia, yTerra, { w: TRACO_FINO, cor: CINZA, tracejado: [3, 1] });
  d.linha(-meia, -calcada, -xe, -calcada, { w: TRACO_FINO });
  d.linha(xe, -calcada, meia, -calcada, { w: TRACO_FINO });
  // calçada (concreto) com a abertura da tampa
  d.corteConcreto(-meia, -calcada, meia - tw / 2, calcada);
  d.corteConcreto(tw / 2, -calcada, meia - tw / 2, calcada);
  d.piso(-meia - 80, -tw / 2, 0);
  d.piso(tw / 2, meia + 80, 0);
  // interior da caixa limpo (fundo branco) e paredes de alvenaria
  d.ret(-xi, yFundo, 2 * xi, hi, PAPEL, false);
  d.corteAlvenaria(-xe, yFundo, t, hi);
  d.corteAlvenaria(xi, yFundo, t, hi);
  d.corteConcreto(-xe, yBase, 2 * xe, cm);
  d.corteBrita(-xi, yFundo, 2 * xi, brita);
  // tampão de ferro fundido sobre aro
  d.ret(-tw / 2, -40, tw, 40, '#5b6068', { w: TRACO_CORTE });
  d.ret(-tw / 2 + 25, -60, tw - 50, 20, '#80858c', { w: TRACO });
  // dreno atravessando a brita e o concreto magro
  const xd = 0;
  d.ret(xd - dren / 2, yBase - 160, dren, 160 + cm + brita, PAPEL, { w: TRACO });
  d.linha(xd - dren / 2 - 20, yBase - 160, xd + dren / 2 + 20, yBase - 160, { w: TRACO_FINO });

  // hidráulica: entrada pela esquerda, registro de gaveta, curva de 90° para cima, niple, adaptador e tampão
  const yEixo = yFundo + brita + 115;
  const xReg = -xi * 0.52;
  const xRis = xi * 0.58;
  const h = od / 2;
  const yTopo = -calcada - 95;
  d.area([[-xe - 130, yEixo - h], [xRis + h, yEixo - h], [xRis + h, yTopo - 55], [xRis - h, yTopo - 55], [xRis - h, yEixo + h], [-xe - 130, yEixo + h]], PAPEL, { w: TRACO });
  // registro: corpo com flanges, castelo, haste e volante
  d.ret(xReg - 55, yEixo - 78, 110, 156, '#d9dde1', { w: TRACO });
  d.ret(xReg - 66, yEixo - 90, 14, 180, TINTA, false);
  d.ret(xReg + 52, yEixo - 90, 14, 180, TINTA, false);
  d.ret(xReg - 26, yEixo + 78, 52, 70, '#d9dde1', { w: TRACO });
  d.ret(xReg - 7, yEixo + 148, 14, 80, PAPEL, { w: TRACO });
  d.retArredondado(xReg - 60, yEixo + 226, 120, 24, 12, VERMELHO, { w: TRACO });
  // curva: arco de raio externo na quina de baixo da prumada
  d.poli(d.arco(xRis - h - 40, yEixo + h + 40, 40, 0, -90, 8), false, { w: TRACO_FINO, cor: CINZA });
  // niple duplo, adaptador de engate rápido e tampão
  d.ret(xRis - 48, yTopo - 55, 96, 38, '#b7bcc3', { w: TRACO });
  d.ret(xRis - 60, yTopo - 20, 120, 28, CINZA, { w: TRACO });
  d.retArredondado(xRis - 64, yTopo + 8, 128, 24, 8, '#5b6068', { w: TRACO });

  // cotas
  d.cotaH(-tw / 2, tw / 2, 150, { yObj0: 0, yObj1: 0 });
  d.cotaH(-xi, xi, yBase - 210, { yObj0: yFundo, yObj1: yFundo, texto: tp(lang, 'dr_interna', { v: Math.round(wi / 10) }) });
  d.cotaH(-xe, -xi, -calcada + 10, {});
  d.cotaH(xi, xe, -calcada + 10, {});
  d.cotaV(yFundo, -calcada, xe + 230, { lado: 1, xObj0: xe, xObj1: xe });
  d.cotaV(yBase, yFundo, xe + 230, { lado: 1, xObj0: xe, xObj1: xe });
  d.cotaV(-calcada, 0, -meia - 160, { xObj0: -meia, xObj1: -meia });
  // chamadas: esquerda para o que está à esquerda, direita para o que está à direita
  d.chamada(xReg - 66, yEixo + 100, -34, 24, tp(lang, 'dr_registro'), { alinhar: 'd', fundo: PAPEL });
  d.chamada(-xe - 100, yEixo, -22, -9, tp(lang, 'dr_entrada'), { alinhar: 'd' });
  d.chamada(-xe, -calcada - hi * 0.35, -26, 9, tp(lang, 'dr_alvenaria'), { alinhar: 'd' });
  d.chamada(-xi + 40, yBase + cm * 0.5, -30, -10, tp(lang, 'dr_magro', { v: Math.round(cm / 10) }), { alinhar: 'd' });
  d.chamada(xRis + h, yEixo + 110, 52, -8, tp(lang, 'dr_curva'));
  d.chamada(xRis + 48, yTopo - 36, 65.9, 32.5, tp(lang, 'dr_niple'), { fundo: PAPEL });
  d.chamada(xRis + 64, yTopo + 20, 64.3, 16.5, tp(lang, 'dr_adaptador'), { fundo: PAPEL });
  d.chamada(tw / 2, -20, 28, 22, tp(lang, 'dr_tampa', { l: Math.round(tw / 10), p: Math.round(tpf / 10) }));
  d.chamada(meia - 120, -calcada / 2, 6, 12, tp(lang, 'dr_calcada'));
  d.chamada(xi - 90, yFundo + brita / 2, 34, -12, tp(lang, 'dr_brita', { v: Math.round(brita / 10) }));
  d.chamada(xd + dren / 2, yBase - 100, 34, -10, tp(lang, 'dr_dreno', { d: dren }));
  d.texto(0, yTerra - 330, tp(lang, 'dp_corte'), { alinhar: 'c' });

  // ---------------- planta do tampão ----------------
  const px = meia + 380;
  const py = -calcada - hi / 2 - tpf / 2 + 150;
  d.retArredondado(px, py, tw, tpf, 30, '#5b6068', { w: TRACO_CORTE });
  d.retArredondado(px + 25, py + 25, tw - 50, tpf - 50, 20, undefined, { w: TRACO_FINO, cor: CINZA_CLARO });
  const tam = Math.min(4.2, tpf * d.k * 0.3);
  d.texto(px + tw / 2, py + tpf / 2 - (tam * 0.35) / d.k, tp(lang, 'dr_incendio'), { alinhar: 'c', tamanho: tam, cor: PAPEL });
  d.cotaH(px, px + tw, py - 130, { yObj0: py, yObj1: py });
  d.cotaV(py, py + tpf, px + tw + 230, { lado: 1, xObj0: px + tw, xObj1: px + tw });
  d.texto(px + tw / 2, py + tpf + 180, tp(lang, 'dp_planta'), { alinhar: 'c' });

  d.notas([tp(lang, 'dr_nota1'), tp(lang, 'dr_nota2'), tp(lang, 'dr_nota3'), tp(lang, 'dp_conferir')]);
}
