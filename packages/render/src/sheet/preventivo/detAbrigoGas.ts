import { AZUL, CINZA, CINZA_CLARO, Desenho, PAPEL, TINTA, TRACO, TRACO_FINO } from './desenho.ts';
import type { Lang } from '../../i18n.ts';
import { tp } from './textos.ts';

/*
 * Detalhe: abrigo de gás (botijões P13) com ventilação permanente (aberturas junto ao piso e ao teto) e registro de corte
 * rápido fora do abrigo, a poucos centímetros da parede. Vista com a porta fechada, vista com a porta aberta e corte.
 * Medidas em mm, valores típicos (conferir). O botijão P13 mede cerca de Ø 360 × 480 mm.
 */

const P13_D = 360;
const P13_H = 480;

/** Veneziana: abertura quadrada com palhetas horizontais. */
function veneziana(d: Desenho, x: number, y: number, lado: number, corFundo = PAPEL): void {
  d.ret(x, y, lado, lado, corFundo, { w: TRACO });
  const n = Math.max(3, Math.round(lado / 20));
  for (let i = 1; i < n; i++) d.linha(x + 6, y + (lado * i) / n, x + lado - 6, y + (lado * i) / n, { w: TRACO_FINO });
}

/** Botijão P13 de frente: corpo, ombro, válvula e alça. */
function botijao(d: Desenho, cx: number, base: number): void {
  d.retArredondado(cx - P13_D / 2, base, P13_D, P13_H * 0.82, 60, '#dfe6ee', { w: TRACO });
  d.area([[cx - P13_D * 0.4, base + P13_H * 0.8], [cx + P13_D * 0.4, base + P13_H * 0.8], [cx + P13_D * 0.22, base + P13_H * 0.93], [cx - P13_D * 0.22, base + P13_H * 0.93]], '#dfe6ee', { w: TRACO });
  d.ret(cx - 40, base + P13_H * 0.93, 80, P13_H * 0.07 + 30, TINTA, { w: TRACO });
  // alça (aro)
  d.poli([[cx - 150, base + P13_H * 0.8], [cx - 150, base + P13_H * 0.95], [cx + 150, base + P13_H * 0.95], [cx + 150, base + P13_H * 0.8]], false, { w: TRACO });
  d.linha(cx - P13_D / 2, base + 30, cx + P13_D / 2, base + 30, { w: TRACO_FINO, cor: CINZA });
}

export function desenharAbrigoGas(v: Record<string, number>, lang: Lang, d: Desenho): void {
  const W = v.abrigoLargura!;
  const H = v.abrigoAltura!;
  const P = v.abrigoProfundidade!;
  const t = v.paredeEspessura!;
  const ven = v.ventilacaoLado!;
  const regD = v.registroDistancia!;
  const gap = 820;

  // ---------------- porta fechada ----------------
  const fx = 0;
  d.corteAlvenaria(fx - t, 0, t, H + t);
  d.corteAlvenaria(fx + W, 0, t, H + t);
  d.corteAlvenaria(fx - t, H, W + 2 * t, t);
  d.ret(fx, 0, W, H, '#d9dde1', { w: TRACO });
  d.ret(fx + 30, 0, W - 60, H - 30, CINZA_CLARO, { w: TRACO_FINO });
  // dois folhas da porta com vedação central
  d.linha(fx + W / 2, 0, fx + W / 2, H, { w: TRACO });
  const lado = ven;
  veneziana(d, fx + W * 0.25 - lado / 2, 50, lado);
  veneziana(d, fx + W * 0.75 - lado / 2, 50, lado);
  veneziana(d, fx + W * 0.25 - lado / 2, H - 50 - lado, lado);
  veneziana(d, fx + W * 0.75 - lado / 2, H - 50 - lado, lado);
  d.texto(fx + W / 2, H * 0.52, tp(lang, 'dg_gas'), { alinhar: 'c', tamanho: Math.min(4, W * d.k * 0.09) });
  d.piso(fx - t - 150, fx + W + t + 150);
  d.cotaH(fx, fx + W, H + t + 190, { yObj0: H + t, yObj1: H + t });
  d.cotaV(0, H, fx - t - 220, { xObj0: fx - t - 100, xObj1: fx });
  d.cotaH(fx + W * 0.25 - lado / 2, fx + W * 0.25 + lado / 2, 50 + lado + 160, { yObj0: 50 + lado, yObj1: 50 + lado, texto: `${Math.round(lado / 10)}` });
  d.chamada(fx + W * 0.75 + lado / 2, 50 + lado / 2, 24, -12, tp(lang, 'dg_vent_baixa', { l: Math.round(ven / 10), a: Math.round((ven * ven) / 100) }));
  d.chamada(fx + W * 0.75 + lado / 2, H - 50 - lado / 2, 24, 8, tp(lang, 'dg_vent_alta'));
  d.texto(fx + W / 2, -440, tp(lang, 'da_fechado'), { alinhar: 'c' });

  // ---------------- porta aberta (interior com dois P13) ----------------
  const ax = W + 2 * t + gap;
  d.corteAlvenaria(ax - t, 0, t, H + t);
  d.corteAlvenaria(ax + W, 0, t, H + t);
  d.corteAlvenaria(ax - t, H, W + 2 * t, t);
  d.ret(ax, 0, W, H, PAPEL, { w: TRACO });
  d.piso(ax - t - 150, ax + W + t + 150);
  botijao(d, ax + W * 0.28, 0);
  botijao(d, ax + W * 0.72, 0);
  // reguladores e mangote até o ponto de saída (pelo alto, à esquerda)
  const saidaY = H * 0.78;
  d.circulo(ax + W * 0.28, P13_H * 1.08, 28, AZUL, { w: TRACO });
  d.circulo(ax + W * 0.72, P13_H * 1.08, 28, AZUL, { w: TRACO });
  d.poli([[ax + W * 0.28, P13_H * 1.08 + 28], [ax + W * 0.28, saidaY], [ax + W * 0.72, saidaY], [ax + W * 0.72, P13_H * 1.08 + 28]], false, { w: TRACO + 0.2, cor: AZUL });
  d.linha(ax + W * 0.28, saidaY, ax - t - 220, saidaY, { w: TRACO + 0.2, cor: AZUL });
  // abertura da porta (folha aberta em escorço, à direita)
  d.area([[ax + W, 0], [ax + W + 120, 50], [ax + W + 120, H - 50], [ax + W, H]], '#d9dde1', { w: TRACO });
  d.chamada(ax + W * 0.28, 30, 0, -9, tp(lang, 'dg_botijao'));
  d.chamada(ax + W * 0.5, saidaY, 0, 5, tp(lang, 'dg_tubulacao'));
  d.texto(ax + W / 2, -440, tp(lang, 'da_aberto'), { alinhar: 'c' });

  // ---------------- corte ----------------
  const cx = ax + W + t + gap + 380;
  d.piso(cx - 200, cx + P + t + 900);
  d.corteConcreto(cx - 80, -100, P + t + 160 + 0, 100);
  d.corteAlvenaria(cx + P, 0, t, H + t);
  d.corteAlvenaria(cx - 80, H, P + t + 80, t);
  // aberturas de ventilação na parede de fundo: junto ao piso e junto ao teto
  d.ret(cx + P, 50, t, ven, PAPEL, { w: TRACO });
  d.ret(cx + P, H - 50 - ven, t, ven, PAPEL, { w: TRACO });
  d.linha(cx + P, 50 + ven / 2, cx + P + t, 50 + ven / 2, { w: TRACO_FINO, tracejado: [1, 0.7] });
  d.linha(cx + P, H - 50 - ven / 2, cx + P + t, H - 50 - ven / 2, { w: TRACO_FINO, tracejado: [1, 0.7] });
  // botijão de lado e regulador
  d.retArredondado(cx + P / 2 - P13_D / 2, 0, P13_D, P13_H * 0.82, 60, '#dfe6ee', { w: TRACO });
  d.ret(cx + P / 2 - 40, P13_H * 0.82, 80, P13_H * 0.2, TINTA, { w: TRACO });
  d.circulo(cx + P / 2, P13_H * 1.08, 28, AZUL, { w: TRACO });
  // tubulação sai pelo fundo, na altura da saída, e desce junto à parede externa
  const xs = cx + P + t;
  const xReg = xs + regD;
  d.poli([[cx + P / 2, P13_H * 1.08 + 28], [cx + P / 2, saidaY], [xs + regD + 30, saidaY]], false, { w: TRACO + 0.2, cor: AZUL });
  d.ret(xReg + 8, saidaY - 120, 30, 240, PAPEL, { w: TRACO + 0.2, cor: AZUL });
  d.poli([[xReg + 23, saidaY - 120], [xReg + 23, -40]], false, { w: TRACO + 0.2, cor: AZUL });
  // registro de fecho rápido (magenta, como na legenda real), com alavanca
  d.circulo(xReg + 23, saidaY - 260, 55, '#d8a3c9', { w: TRACO });
  d.linha(xReg + 23 - 40, saidaY - 260 - 40, xReg + 23 + 40, saidaY - 260 + 40, { w: TRACO + 0.2, cor: TINTA });
  d.linha(xReg + 23 - 40, saidaY - 260 + 40, xReg + 23 + 40, saidaY - 260 - 40, { w: TRACO + 0.2, cor: TINTA });
  // cotas
  d.cotaH(xs, xReg + 8, saidaY - 260 - 240, { texto: '', yObj0: saidaY - 260 - 60, yObj1: saidaY - 260 - 60 });
  d.chamada(xs + regD / 2, saidaY - 260 - 240, 12, -8, tp(lang, 'dg_dist', { v: Math.round(regD / 10) }));
  d.cotaV(0, H, cx - 190, { xObj0: cx - 80, xObj1: cx - 80 });
  d.cotaH(cx, cx + P, H + t + 190, { yObj0: H + t, yObj1: H + t });
  d.cotaH(cx + P, cx + P + t, -260, { yObj0: -100, yObj1: -100 });
  d.chamada(xReg + 23, saidaY - 260 + 55, 14, 12, tp(lang, 'dg_registro'));
  d.chamada(cx + P + t / 2, H - 50 - ven / 2, 20, 16, tp(lang, 'dg_vent_alta'));
  d.chamada(cx + P + t / 2, 50 + ven / 2, 20, -14, tp(lang, 'dg_vent_baixa', { l: Math.round(ven / 10), a: Math.round((ven * ven) / 100) }));
  d.chamada(cx + P / 2 - 100, P13_H * 0.3, -12, -2, tp(lang, 'dg_botijao'), { alinhar: 'd' });
  d.texto(cx + P / 2 + 100, -440, tp(lang, 'dp_corte'), { alinhar: 'c' });

  d.notas([tp(lang, 'dg_nota1'), tp(lang, 'dg_nota2', { v: Math.round(regD / 10) }), tp(lang, 'dg_nota3'), tp(lang, 'dp_conferir')]);
}
