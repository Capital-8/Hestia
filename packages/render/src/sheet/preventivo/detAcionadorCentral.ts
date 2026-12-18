import { AMARELO, CINZA, Desenho, formatarMetros, PAPEL, TEXTO_PEQUENO, TINTA, TRACO, TRACO_FINO, VERDE, VERMELHO } from './desenho.ts';
import type { Lang } from '../../i18n.ts';
import { tp } from './textos.ts';

/*
 * Detalhe: alturas de instalação do acionador manual, da central de alarme e do sinalizador audiovisual. Vista da parede com as
 * cotas de altura (ao centro do aparelho; o sinalizador pela base) e corte com o eletroduto de alarme. Medidas em mm; valores
 * típicos (conferir).
 */

const ACIONADOR = 100;
const SIRENE = 110;

export function desenharAcionadorCentral(v: Record<string, number>, lang: Lang, d: Desenho): void {
  const ha = v.acionadorAltura!;
  const hc = v.centralAltura!;
  const hs = v.sirenePisoAltura!;
  const cw = v.centralLargura!;
  const ch = v.centralAlturaCaixa!;
  const topo = Math.max(2900, hs + SIRENE + 450);
  const meia = 900;

  // ---------------- vista da parede ----------------
  d.ret(-meia, 0, 2 * meia, topo, '#eef0f2', { w: TRACO });
  d.piso(-meia - 150, meia + 150);
  d.linha(-meia, topo, meia, topo, { w: TRACO + 0.15 });
  const xc = -520;
  const xa = -60;
  const xs = 520;

  // central: caixa, visor, indicadores e teclado
  d.ret(xc - cw / 2, hc - ch / 2, cw, ch, '#d9dde1', { w: TRACO });
  d.ret(xc - cw * 0.38, hc + ch * 0.1, cw * 0.76, ch * 0.28, '#cfe4d4', { w: TRACO_FINO });
  [VERDE, AMARELO, VERMELHO].forEach((cor, i) => d.circulo(xc - cw * 0.26 + i * cw * 0.26, hc - ch * 0.05, cw * 0.045, cor, { w: TRACO_FINO }));
  for (let r = 0; r < 2; r++) for (let c = 0; c < 4; c++) d.ret(xc - cw * 0.34 + c * cw * 0.18, hc - ch * 0.2 - r * ch * 0.12, cw * 0.13, ch * 0.08, PAPEL, { w: TRACO_FINO });

  // acionador manual: caixa vermelha com vidro e martelo
  d.ret(xa - ACIONADOR / 2, ha - ACIONADOR / 2, ACIONADOR, ACIONADOR, VERMELHO, { w: TRACO });
  d.ret(xa - ACIONADOR * 0.3, ha - ACIONADOR * 0.22, ACIONADOR * 0.6, ACIONADOR * 0.44, PAPEL, { w: TRACO_FINO });
  d.linha(xa - ACIONADOR * 0.2, ha, xa + ACIONADOR * 0.2, ha, { w: TRACO_FINO, cor: CINZA });
  d.circulo(xa, ha + ACIONADOR * 0.36, ACIONADOR * 0.05, TINTA, false);

  // sinalizador audiovisual: caixa, lente e corneta
  d.ret(xs - SIRENE / 2, hs, SIRENE, SIRENE, VERMELHO, { w: TRACO });
  d.area([[xs - SIRENE * 0.3, hs + SIRENE * 0.2], [xs - SIRENE * 0.3, hs + SIRENE * 0.8], [xs - SIRENE * 0.05, hs + SIRENE * 0.95], [xs - SIRENE * 0.05, hs + SIRENE * 0.05]], PAPEL, { w: TRACO_FINO });
  d.circulo(xs + SIRENE * 0.2, hs + SIRENE / 2, SIRENE * 0.2, '#ffd36b', { w: TRACO_FINO });

  // cotas de altura
  const x0 = -meia - 150;
  d.cotaV(0, hc, -meia - 220, { xObj0: x0, xObj1: xc - cw / 2 });
  d.cotaV(0, ha, -meia - 480, { xObj0: x0, xObj1: xa - ACIONADOR / 2 });
  d.cotaV(0, hs, meia + 330, { lado: 1, xObj0: meia + 150, xObj1: xs + SIRENE / 2 });
  d.cotaH(xc - cw / 2, xc + cw / 2, hc - ch / 2 - 160, { yObj0: hc - ch / 2, yObj1: hc - ch / 2 });
  d.chamada(xc + cw / 2, hc + ch * 0.35, 14, 16, tp(lang, 'dc_central', { h: formatarMetros(hc, d.dec) }));
  d.chamada(xa + ACIONADOR / 2, ha + ACIONADOR * 0.3, 14, 12, tp(lang, 'dc_acionador', { h: formatarMetros(ha, d.dec) }));
  d.chamada(xs + SIRENE / 2, hs + SIRENE * 0.8, -8, 16, tp(lang, 'dc_sinalizador', { h: formatarMetros(hs, d.dec) }), { alinhar: 'd' });
  // faixa permitida do acionador (0,90 a 1,35 m)
  const xf = xa + 360;
  d.linha(xf - 60, 900, xf + 60, 900, { w: TRACO, cor: VERMELHO });
  d.linha(xf - 60, 1350, xf + 60, 1350, { w: TRACO, cor: VERMELHO });
  d.linha(xf, 900, xf, 1350, { w: TRACO_FINO, cor: VERMELHO, tracejado: [2, 1] });
  d.texto(xf + 90, 900 - (TEXTO_PEQUENO * 0.35) / d.k, tp(lang, 'dc_faixa_min'), { tamanho: TEXTO_PEQUENO, cor: VERMELHO });
  d.texto(xf + 90, 1350 - (TEXTO_PEQUENO * 0.35) / d.k, tp(lang, 'dc_faixa_max'), { tamanho: TEXTO_PEQUENO, cor: VERMELHO });
  d.texto(0, -500, tp(lang, 'dp_vista'), { alinhar: 'c' });

  // ---------------- corte ----------------
  const cx = meia + 1250;
  const esp = 150;
  d.corteAlvenaria(cx, 0, esp, topo);
  d.piso(cx - 200, cx + 900);
  // aparelhos de lado
  d.ret(cx + esp, hc - ch / 2, 100, ch, '#d9dde1', { w: TRACO });
  d.ret(cx + esp, ha - ACIONADOR / 2, 40, ACIONADOR, VERMELHO, { w: TRACO });
  d.ret(cx + esp, hs, 70, SIRENE, VERMELHO, { w: TRACO });
  // eletrodutos embutidos (PVC rígido vermelho) subindo para o forro
  const ex = cx + esp * 0.5;
  d.linha(ex - 30, ha, ex - 30, topo - 40, { w: TRACO + 0.15, cor: VERMELHO, tracejado: [2.4, 0.8] });
  d.linha(ex, hc, ex, topo - 40, { w: TRACO + 0.15, cor: VERMELHO, tracejado: [2.4, 0.8] });
  d.linha(ex + 30, hs, ex + 30, topo - 40, { w: TRACO + 0.15, cor: VERMELHO, tracejado: [2.4, 0.8] });
  d.cotaV(0, hc, cx + esp + 420, { lado: 1, xObj0: cx + esp + 100, xObj1: cx + esp + 100 });
  d.cotaV(0, ha, cx + esp + 700, { lado: 1, xObj0: cx + esp + 40, xObj1: cx + esp + 40 });
  d.chamada(ex, topo - 150, 18, 6, tp(lang, 'dc_eletroduto'));
  d.texto(cx + 300, -500, tp(lang, 'dp_corte'), { alinhar: 'c' });

  d.notas([tp(lang, 'dc_nota1'), tp(lang, 'dc_nota2'), tp(lang, 'dc_nota3'), tp(lang, 'dp_conferir')]);
}
