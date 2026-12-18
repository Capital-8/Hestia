import { AMARELO, CINZA, Desenho, formatarMetros, larguraTexto, PAPEL, TEXTO, TEXTO_PEQUENO, TINTA, TRACO, TRACO_CORTE, TRACO_FINO, VERMELHO, VERMELHO_CLARO } from './desenho.ts';
import type { Lang } from '../../i18n.ts';
import { tp, type ChaveTextoPreventivo } from './textos.ts';

/** Idiomas do preventivo: a geometria usa a maior largura entre eles, para o desenho não mudar de forma com o idioma. */
const IDIOMAS: readonly Lang[] = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'];

/** Maior largura (mm de papel) de um texto entre todos os idiomas, na altura padrão. */
function maiorLarguraEntreIdiomas(chave: ChaveTextoPreventivo): number {
  return Math.max(...IDIOMAS.flatMap((l) => tp(l, chave).split('\n').map((x) => larguraTexto(x, TEXTO))));
}

/*
 * Detalhes de extintor: na parede (alça entre 1,00 m e 1,60 m do piso, placa de seta e placas de proibição) e sobre
 * suporte de piso (com cinta na parede, placa e área de piso demarcada). Medidas em mm, valores típicos (conferir).
 */

/** Extintor em vista frontal: corpo vermelho, válvula, alavanca, manômetro e mangueira. Base em (cx, base). */
export function extintorFrente(d: Desenho, cx: number, base: number, diam: number, alt: number): void {
  const corpoH = alt * 0.78;
  d.retArredondado(cx - diam / 2, base, diam, corpoH, diam * 0.4, VERMELHO, { w: TRACO });
  // ombro e gargalo
  const gw = diam * 0.34;
  d.area([[cx - diam * 0.3, base + corpoH - diam * 0.05], [cx + diam * 0.3, base + corpoH - diam * 0.05], [cx + gw / 2, base + corpoH + alt * 0.05], [cx - gw / 2, base + corpoH + alt * 0.05]], VERMELHO, { w: TRACO });
  // válvula
  const vy = base + corpoH + alt * 0.05;
  d.ret(cx - diam * 0.26, vy, diam * 0.52, alt * 0.12, TINTA, { w: TRACO });
  // alavanca: duas placas inclinadas (fixa e móvel)
  const topo = base + alt;
  d.poli([[cx - diam * 0.26, topo - alt * 0.02], [cx + diam * 0.52, topo - alt * 0.02], [cx + diam * 0.52, topo - alt * 0.06]], false, { w: TRACO });
  d.poli([[cx - diam * 0.18, vy + alt * 0.12], [cx + diam * 0.45, vy + alt * 0.09], [cx + diam * 0.5, vy + alt * 0.05]], false, { w: TRACO });
  // manômetro
  d.circulo(cx - diam * 0.33, vy + alt * 0.065, diam * 0.1, PAPEL, { w: TRACO_FINO });
  // etiqueta
  d.ret(cx - diam * 0.3, base + corpoH * 0.32, diam * 0.6, corpoH * 0.34, PAPEL, { w: TRACO_FINO });
  d.linha(cx - diam * 0.24, base + corpoH * 0.55, cx + diam * 0.24, base + corpoH * 0.55, { w: TRACO_FINO, cor: CINZA });
  d.linha(cx - diam * 0.24, base + corpoH * 0.44, cx + diam * 0.24, base + corpoH * 0.44, { w: TRACO_FINO, cor: CINZA });
  // mangueira com bocal: sai da válvula à direita e desce junto ao corpo
  const hx = cx + diam * 0.5;
  const mang = [...d.arco(hx, vy + alt * 0.02 - diam * 0.12, diam * 0.12, 90, 0, 6), [hx + diam * 0.12, base + corpoH * 0.45] as [number, number]];
  d.poli(mang, false, { w: TRACO + 0.15 });
  d.poli([[hx + diam * 0.08, base + corpoH * 0.46], [hx + diam * 0.16, base + corpoH * 0.46], [hx + diam * 0.14, base + corpoH * 0.36], [hx + diam * 0.1, base + corpoH * 0.36]], true, { w: TRACO });
}

/** Extintor em vista lateral (a parede à esquerda): corpo, válvula, alavanca. Face posterior em x. */
export function extintorLado(d: Desenho, x: number, base: number, diam: number, alt: number): void {
  const corpoH = alt * 0.78;
  d.retArredondado(x, base, diam, corpoH, diam * 0.4, VERMELHO, { w: TRACO });
  const cx = x + diam / 2;
  const gw = diam * 0.34;
  d.area([[cx - diam * 0.3, base + corpoH - diam * 0.05], [cx + diam * 0.3, base + corpoH - diam * 0.05], [cx + gw / 2, base + corpoH + alt * 0.05], [cx - gw / 2, base + corpoH + alt * 0.05]], VERMELHO, { w: TRACO });
  const vy = base + corpoH + alt * 0.05;
  d.ret(cx - diam * 0.26, vy, diam * 0.52, alt * 0.12, TINTA, { w: TRACO });
  const topo = base + alt;
  d.poli([[cx - diam * 0.2, topo - alt * 0.01], [cx + diam * 0.62, topo - alt * 0.01], [cx + diam * 0.62, topo - alt * 0.07]], false, { w: TRACO });
  d.poli([[cx - diam * 0.1, vy + alt * 0.1], [cx + diam * 0.52, vy + alt * 0.07]], false, { w: TRACO });
}

/** Placa de seta vertical (extintor): corpo vermelho com texto girado e ponta de seta para baixo. */
function placaSeta(d: Desenho, cx: number, pontaY: number, largura: number, total: number, seta: number, lang: Lang): void {
  const w = largura;
  d.area([[cx, pontaY], [cx + w / 2, pontaY + seta], [cx + w / 2, pontaY + total], [cx - w / 2, pontaY + total], [cx - w / 2, pontaY + seta]], VERMELHO, { w: TRACO });
  const tam = Math.min(3.4, w * d.k * 0.34);
  d.texto(cx + (tam * 0.34) / d.k, pontaY + seta + (total - seta) / 2, tp(lang, 'de_extintor'), { alinhar: 'c', tamanho: tam, cor: PAPEL, rotacao: 90 });
}

/** Placa circular de proibição: fundo branco, borda vermelha, barra oblíqua e texto em três linhas. */
function placaProibido(d: Desenho, cx: number, cy: number, diam: number, lang: Lang): void {
  const r = diam / 2;
  d.circulo(cx, cy, r, PAPEL, { w: TRACO });
  d.circulo(cx, cy, r * 0.84, undefined, { w: TRACO, cor: VERMELHO });
  d.circulo(cx, cy, r * 0.9, undefined, { w: TRACO + 0.3, cor: VERMELHO });
  const linhas = tp(lang, 'de_proibido').split('\n');
  const tam = Math.min(1.9, diam * d.k * 0.075);
  linhas.forEach((l, i) => d.texto(cx, cy + ((linhas.length - 1) / 2 - i) * ((tam * 1.5) / d.k) - (tam * 0.35) / d.k, l, { alinhar: 'c', tamanho: tam }));
  const o = r * 0.64;
  d.linha(cx - o, cy - o, cx + o, cy + o, { w: TRACO + 0.3, cor: VERMELHO });
}

/** Cinta de fixação na parede: tira escura em volta do corpo, presa à parede por duas placas. */
function cinta(d: Desenho, cx: number, y: number, diam: number): void {
  d.ret(cx - diam / 2 - 55, y - 28, 55, 56, CINZA, { w: TRACO_FINO });
  d.ret(cx + diam / 2, y - 28, 55, 56, CINZA, { w: TRACO_FINO });
  d.ret(cx - diam / 2 - 5, y - 20, diam + 10, 40, TINTA, { w: TRACO });
}

/** Detalhe: extintor fixado na parede (vista frontal e corte). */
export function desenharExtintorParede(v: Record<string, number>, lang: Lang, d: Desenho): void {
  const alca = v.alcaAltura!;
  const alt = v.extintorAltura!;
  const diam = v.extintorDiametro!;
  const st = v.placaTotal!;
  const sw = v.placaLargura!;
  const pd = v.placaProibidoDiametro!;
  const base = alca - alt;
  const seta = Math.min(200, st * 0.3);
  const pontaY = alca + 120;
  const topoPlaca = pontaY + st;
  const topoParede = topoPlaca + 220;
  const xp = diam * 0.72 + 50 + pd / 2;
  // o quadro cresce, se preciso, para o texto "Placa de seta" (mais largo em alguns idiomas) caber dentro dele
  const larguraSeta = maiorLarguraEntreIdiomas('de_placa_seta');
  const meia = Math.max(xp + pd / 2 + 120, (10.8 + larguraSeta) / d.k);

  // ---------------- vista frontal ----------------
  d.ret(-meia, 0, 2 * meia, topoParede, '#eef0f2', { w: TRACO });
  d.piso(-meia - 120, meia + 120);
  const cintaY = base + alt * 0.78 * 0.6;
  cinta(d, 0, cintaY, diam);
  extintorFrente(d, 0, base, diam, alt);
  placaSeta(d, 0, pontaY, sw, st, seta, lang);
  const yp = cintaY - pd / 2 - 70;
  placaProibido(d, -xp, yp, pd, lang);
  placaProibido(d, xp, yp, pd, lang);

  // cotas da vista frontal
  const xc = -meia - 120 - 70;
  d.cotaV(0, alca, xc, { texto: tp(lang, 'de_alca', { h: formatarMetros(alca, d.dec) }), xObj0: -meia - 120, xObj1: -meia });
  d.cotaV(0, base, xc - 260, { texto: tp(lang, 'de_base', { h: formatarMetros(base, d.dec) }), xObj0: -meia - 120, xObj1: -diam / 2 });
  d.cotaV(pontaY, topoPlaca, meia + 270, { lado: 1, xObj0: sw / 2, xObj1: sw / 2 });
  d.cotaH(-sw / 2, sw / 2, topoPlaca + 110, { yObj0: topoPlaca, yObj1: topoPlaca });
  d.cotaH(xp - pd / 2, xp + pd / 2, yp - pd / 2 - 130, { yObj0: yp - pd / 2, yObj1: yp - pd / 2 });
  // texto à esquerda da placa, dentro do quadro (à direita bateria na cota de extensão do topo da placa)
  d.chamada(0, pontaY + seta + (st - seta) * 0.7, -8, 10, tp(lang, 'de_placa_seta'), { alinhar: 'd' });
  d.chamada(xp + pd * 0.36, yp + pd * 0.36, 12, 20, tp(lang, 'de_placa_proibido'));
  // "Suporte de parede": o texto fica fora do quadro, à esquerda da borda (3 mm de papel), e a chamada vai até a cinta.
  const xCinta = -diam / 2 - 55;
  const xTextoCinta = -meia - 3 / d.k;
  d.chamada(xCinta, cintaY + 28, (xTextoCinta - xCinta) * d.k, 22, tp(lang, 'de_cinta'), { alinhar: 'd' });
  d.texto(0, -420, tp(lang, 'dp_vista'), { alinhar: 'c' });

  // ---------------- corte ----------------
  // o corte fica depois do texto mais largo da placa de proibição à direita (alguns idiomas passam da cota do corte)
  const direitaProibido = (xp + pd * 0.36) * d.k + 12 + 0.8 + maiorLarguraEntreIdiomas('de_placa_proibido');
  const cx = Math.max(meia + 1050, (direitaProibido + 4) / d.k + 590);
  const esp = 150;
  d.corteAlvenaria(cx, 0, esp, topoParede);
  d.piso(cx - 200, cx + 800);
  d.ret(cx + esp, cintaY - 20, 50, 40, TINTA, { w: TRACO });
  extintorLado(d, cx + esp + 40, base, diam, alt);
  // faixa permitida para a alça: 1,00 a 1,60 m
  const xf = cx + esp + diam + 330;
  d.linha(xf - 70, 1000, xf + 70, 1000, { w: TRACO, cor: VERMELHO });
  d.linha(xf - 70, 1600, xf + 70, 1600, { w: TRACO, cor: VERMELHO });
  d.linha(xf, 1000, xf, 1600, { w: TRACO_FINO, cor: VERMELHO, tracejado: [2, 1] });
  d.texto(xf + 100, 1000 - (TEXTO_PEQUENO * 0.35) / d.k, tp(lang, 'de_min', { min: '1,00' }), { tamanho: TEXTO_PEQUENO, cor: VERMELHO });
  d.texto(xf + 100, 1600 - (TEXTO_PEQUENO * 0.35) / d.k, tp(lang, 'de_max', { max: '1,60' }), { tamanho: TEXTO_PEQUENO, cor: VERMELHO });
  d.cotaV(0, alca, cx - 330, { texto: tp(lang, 'de_alca', { h: formatarMetros(alca, d.dec) }), xObj0: cx - 200, xObj1: cx });
  d.cotaV(0, base, cx - 330 - 260, { texto: tp(lang, 'de_base', { h: formatarMetros(base, d.dec) }), xObj0: cx - 200, xObj1: cx + esp + 40 });
  d.chamada(cx + esp + 40 + diam * 0.9, base + alt * 0.35, 14, -14, tp(lang, 'de_extintor_txt'));
  d.texto(cx + 300, -420, tp(lang, 'dp_corte'), { alinhar: 'c' });

  d.notas([
    tp(lang, 'de_nota1', { min: '1,00', max: '1,60' }),
    tp(lang, 'de_nota2'),
    tp(lang, 'de_nota3'),
    tp(lang, 'dp_conferir'),
  ]);
}

/** Detalhe: extintor sobre suporte de piso, com cinta na parede, placa e área de piso demarcada. */
export function desenharExtintorPiso(v: Record<string, number>, lang: Lang, d: Desenho): void {
  const sup = v.suporteAltura!;
  const alt = v.extintorAltura!;
  const diam = v.extintorDiametro!;
  const cintaH = v.cintaAltura!;
  const placaH = v.placaAltura!;
  const lado = v.areaLado!;
  const pw = 300;
  const ph = 300;
  const meia = 560;
  const topo = placaH + ph + 260;

  // ---------------- vista frontal ----------------
  d.ret(-meia, 0, 2 * meia, topo, '#eef0f2', { w: TRACO });
  d.piso(-meia - 120, meia + 120);
  // suporte de piso: bandeja com dois pés
  const sw = diam + 120;
  d.ret(-sw / 2, sup - 35, sw, 35, TINTA, { w: TRACO });
  d.ret(-sw / 2 + 20, 0, 30, sup - 35, CINZA, { w: TRACO_FINO });
  d.ret(sw / 2 - 50, 0, 30, sup - 35, CINZA, { w: TRACO_FINO });
  extintorFrente(d, 0, sup, diam, alt);
  cinta(d, 0, cintaH, diam);
  // placa de sinalização acima
  d.ret(-pw / 2, placaH, pw, ph, VERMELHO, { w: TRACO });
  d.circulo(0, placaH + ph * 0.64, ph * 0.1, PAPEL, false);
  d.ret(-ph * 0.06, placaH + ph * 0.24, ph * 0.12, ph * 0.34, PAPEL, false);
  d.texto(0, placaH + ph * 0.07, tp(lang, 'de_extintor'), { alinhar: 'c', tamanho: Math.min(2.2, ph * d.k * 0.16), cor: PAPEL });
  // cotas
  const xc = -meia - 120 - 70;
  d.cotaV(0, sup, xc, { xObj0: -meia - 120, xObj1: -sw / 2 });
  d.cotaV(0, cintaH, xc - 250, { xObj0: -meia - 120, xObj1: -diam / 2 - 55 });
  d.cotaV(0, placaH, xc - 500, { xObj0: -meia - 120, xObj1: -pw / 2 });
  d.cotaV(sup, sup + alt, meia + 270, { lado: 1, xObj0: diam * 0.8, xObj1: diam * 0.8 });
  d.chamada(sw / 2, sup * 0.5, 14, -14, tp(lang, 'dpiso_suporte'));
  d.chamada(diam / 2 + 55, cintaH, 14, 10, tp(lang, 'de_cinta'));
  d.chamada(pw / 2, placaH + ph * 0.8, 12, 8, tp(lang, 'dpiso_placa'));
  d.texto(0, -420, tp(lang, 'dp_vista'), { alinhar: 'c' });

  // ---------------- planta da área de piso ----------------
  const px = meia + 1050;
  const borda = 80;
  d.ret(px, 0, lado, lado, VERMELHO_CLARO, { w: TRACO, cor: VERMELHO });
  d.ret(px + borda, borda, lado - 2 * borda, lado - 2 * borda, PAPEL, { w: TRACO_FINO, cor: VERMELHO });
  d.ret(px, 0, lado, lado, undefined, { w: TRACO + 0.25, cor: AMARELO });
  d.ret(px + borda / 2, borda / 2, lado - borda, lado - borda, undefined, { w: TRACO_FINO, cor: AMARELO });
  d.circulo(px + lado / 2, lado / 2, diam / 2, VERMELHO, { w: TRACO });
  d.circulo(px + lado / 2, lado / 2, diam * 0.18, TINTA, false);
  // parede ao fundo (traço grosso e hachura)
  d.ret(px - 200, lado, lado + 400, 150, PAPEL, false);
  d.hachuraRet(px - 200, lado, lado + 400, 150, 1.4, CINZA);
  d.linha(px - 200, lado, px + lado + 200, lado, { w: TRACO_CORTE });
  d.cotaH(px, px + lado, -200, { yObj0: 0, yObj1: 0 });
  d.cotaV(0, lado, px + lado + 250, { lado: 1, xObj0: px + lado, xObj1: px + lado });
  d.chamada(px + lado * 0.1, lado * 0.12, -12, -12, tp(lang, 'dpiso_area'), { alinhar: 'd' });
  d.texto(px + lado / 2, -420, tp(lang, 'dp_planta'), { alinhar: 'c' });

  d.notas([tp(lang, 'dpiso_nota1'), tp(lang, 'dpiso_nota2'), tp(lang, 'dp_conferir')]);
}
