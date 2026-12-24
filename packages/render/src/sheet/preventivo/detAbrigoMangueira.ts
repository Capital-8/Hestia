import { CINZA, CINZA_CLARO, Desenho, PAPEL, TINTA, TRACO, TRACO_FINO, VERMELHO } from './desenho.ts';
import type { Lang } from '../../i18n.ts';
import { tp } from './textos.ts';

/*
 * Detalhe: abrigo de mangueiras de incêndio (porta, caixa e mangueira). Vista com a porta fechada, vista aberta (rolo de
 * mangueira, registro, esguicho e chave) e corte lateral na parede. Medidas em mm; valores típicos (conferir).
 */

/** Rolo de mangueira em vista frontal: anéis concêntricos entre o raio interno e o externo. */
function rolo(d: Desenho, cx: number, cy: number, rExt: number, rInt: number, anéis: number): void {
  d.circulo(cx, cy, rExt, '#f6e3e1', { w: TRACO });
  for (let i = 1; i < anéis; i++) d.circulo(cx, cy, rInt + ((rExt - rInt) * i) / anéis, undefined, { w: TRACO_FINO, cor: CINZA });
  d.circulo(cx, cy, rInt, PAPEL, { w: TRACO });
}

export function desenharAbrigoMangueira(v: Record<string, number>, lang: Lang, d: Desenho): void {
  const L = v.caixaLargura!;
  const H = v.caixaAltura!;
  const P = v.caixaProfundidade!;
  const base = v.baseAltura!;
  const dn = v.mangueiraDiametro!;
  const topoParede = base + H + 450;
  const meiaParede = 220;
  const gap = 520;

  // ---------------- vista com a porta fechada ----------------
  const fechX = 0;
  d.ret(fechX - meiaParede, 0, L + 2 * meiaParede, topoParede, '#eef0f2', { w: TRACO });
  d.piso(fechX - meiaParede - 120, fechX + L + meiaParede + 120);
  d.ret(fechX - 25, base - 25, L + 50, H + 50, CINZA_CLARO, { w: TRACO });
  d.ret(fechX, base, L, H, VERMELHO, { w: TRACO });
  // letreiro e ventilação
  const tam = Math.min(3.4, L * d.k * 0.14);
  d.texto(fechX + L / 2, base + H * 0.62, tp(lang, 'da_incendio'), { alinhar: 'c', tamanho: tam, cor: PAPEL });
  for (let i = 0; i < 5; i++) {
    const y = base + H * 0.1 + i * 25;
    d.ret(fechX + L * 0.2, y, L * 0.6, 12, PAPEL, { w: TRACO_FINO });
  }
  // chaveta de abertura
  d.ret(fechX + L - 90, base + H * 0.46, 55, 28, PAPEL, { w: TRACO });
  d.circulo(fechX + L - 62, base + H * 0.46 + 14, 7, TINTA, false);
  d.cotaH(fechX, fechX + L, base + H + 190, { yObj0: base + H, yObj1: base + H });
  d.cotaV(base, base + H, fechX - meiaParede - 180, { xObj0: fechX - 25, xObj1: fechX - 25 });
  d.cotaV(0, base, fechX - meiaParede - 180 - 280, { xObj0: fechX - meiaParede - 120, xObj1: fechX - meiaParede - 120 });
  d.chamada(fechX + L, base + H * 0.9, 14, 30, tp(lang, 'da_porta'), { fundo: PAPEL });
  d.chamada(fechX + L * 0.8, base + H * 0.14, 16.8, -9, tp(lang, 'da_ventilacao'), { fundo: PAPEL });
  d.texto(fechX + L / 2, -440, tp(lang, 'da_fechado'), { alinhar: 'c' });

  // ---------------- vista aberta ----------------
  const abX = L + 2 * meiaParede + gap;
  d.ret(abX - meiaParede, 0, L + 2 * meiaParede, topoParede, '#eef0f2', { w: TRACO });
  d.piso(abX - meiaParede - 120, abX + L + meiaParede + 120);
  d.ret(abX - 25, base - 25, L + 50, H + 50, CINZA_CLARO, { w: TRACO });
  d.ret(abX, base, L, H, PAPEL, { w: TRACO });
  // porta aberta (de lado, vista em escorço) à direita
  d.area([[abX + L, base], [abX + L + 70, base + 35], [abX + L + 70, base + H - 35], [abX + L, base + H]], VERMELHO, { w: TRACO });
  // rolo de mangueira
  const rc = Math.min(L * 0.3, H * 0.3);
  const rcx = abX + L * 0.36;
  const rcy = base + H * 0.5;
  rolo(d, rcx, rcy, rc, rc * 0.36, 5);
  // registro de globo/ângulo no alto, à direita do rolo, com união e ligação ao rolo
  const rgx = abX + L * 0.72;
  const rgy = base + H * 0.82;
  d.linha(abX + L * 0.5, rgy, rgx + 70, rgy, { w: TRACO + 0.2 });
  d.linha(rgx, rgy, rgx, rgy - 130, { w: TRACO + 0.2 });
  d.circulo(rgx, rgy, 34, PAPEL, { w: TRACO });
  d.ret(rgx - 8, rgy + 34, 16, 70, PAPEL, { w: TRACO });
  d.retArredondado(rgx - 45, rgy + 100, 90, 22, 10, TINTA, { w: TRACO });
  d.poli([[rgx, rgy - 130], [rcx + rc * 0.2, rcy + rc * 0.2]], false, { w: TRACO_FINO, tracejado: [1.2, 0.8] });
  // esguicho regulável apoiado no fundo, à direita
  const ex = abX + L * 0.62;
  const ey = base + H * 0.12;
  d.area([[ex, ey], [ex + 150, ey + 12], [ex + 150, ey + 52], [ex, ey + 64]], '#d9dde1', { w: TRACO });
  d.area([[ex + 150, ey + 12], [ex + 215, ey + 22], [ex + 215, ey + 42], [ex + 150, ey + 52]], CINZA, { w: TRACO });
  // chave de mangueira (T) pendurada à esquerda
  const kx = abX + L * 0.1;
  d.linha(kx, base + H - 40, kx, base + H - 150, { w: TRACO + 0.2 });
  d.linha(kx - 28, base + H - 150, kx + 28, base + H - 150, { w: TRACO + 0.2 });
  d.chamada(rcx - rc * 0.7, rcy - rc * 0.7, -10, -14, tp(lang, 'da_mangueira', { dn }), { alinhar: 'd' });
  d.chamada(rgx, rgy + 122, 12, 8, tp(lang, 'da_registro'));
  d.chamada(ex + 215, ey + 32, 14, -14, tp(lang, 'da_esguicho'));
  d.chamada(kx, base + H - 150, -13.7, -6, tp(lang, 'da_chave'), { alinhar: 'd', fundo: PAPEL });
  d.cotaH(abX, abX + L, base - 160, { yObj0: base, yObj1: base });
  d.texto(abX + L / 2, -440, tp(lang, 'da_aberto'), { alinhar: 'c' });

  // ---------------- corte lateral ----------------
  const cx = abX + L + meiaParede + gap + 250;
  const parede = Math.max(P + 40, 190);
  const x0 = cx;
  const xf = x0 + parede;
  d.piso(x0 - 200, xf + 450);
  // parede cortada em três faixas (abaixo, acima e atrás do nicho)
  d.corteAlvenaria(x0, 0, parede, base - 20);
  d.corteAlvenaria(x0, base + H + 20, parede, topoParede - (base + H + 20));
  d.corteAlvenaria(x0, base - 20, parede - P - 20, H + 40);
  // caixa metálica (chapa) em torno do nicho
  d.poli([[xf, base - 20], [xf - P - 20, base - 20], [xf - P - 20, base + H + 20], [xf, base + H + 20]], false, { w: TRACO + 0.2 });
  // rolo visto de lado e tubulação
  d.ret(xf - P + 10, base + H * 0.22, P - 40, H * 0.5, '#f6e3e1', { w: TRACO });
  for (let i = 1; i < 4; i++) d.linha(xf - P + 10, base + H * 0.22 + (H * 0.5 * i) / 4, xf - 30, base + H * 0.22 + (H * 0.5 * i) / 4, { w: TRACO_FINO, cor: CINZA });
  d.linha(xf - P - 10, base + H * 0.82, xf - P - 10, topoParede - 80, { w: TRACO + 0.2 });
  d.circulo(xf - P - 10, base + H * 0.82, 25, PAPEL, { w: TRACO });
  // porta
  d.ret(xf, base - 20, 25, H + 40, VERMELHO, { w: TRACO });
  d.cotaV(0, base, xf + 330, { lado: 1, xObj0: xf + 25, xObj1: xf });
  d.cotaV(base, base + H, xf + 330, { lado: 1, xObj0: xf + 25, xObj1: xf + 25 });
  d.chamada(xf - P / 2, base + H * 0.1, -14.9, -25, tp(lang, 'da_caixa', { l: Math.round(L / 10), a: Math.round(H / 10), p: Math.round(P / 10) }), { alinhar: 'd', fundo: PAPEL });
  d.texto(x0 + parede / 2 + 100, -440, tp(lang, 'dp_corte'), { alinhar: 'c' });

  d.notas([tp(lang, 'da_nota1'), tp(lang, 'da_nota2'), tp(lang, 'da_nota3', { dn }), tp(lang, 'dp_conferir')]);
}
