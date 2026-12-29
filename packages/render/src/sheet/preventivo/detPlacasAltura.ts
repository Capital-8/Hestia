import { CINZA, CINZA_CLARO, Desenho, PAPEL, TEXTO, TRACO, TRACO_CORTE, TRACO_FINO, VERDE } from './desenho.ts';
import type { Lang } from '../../i18n.ts';
import { tp } from './textos.ts';

/*
 * Detalhe: altura de instalação de placas e de iluminação de emergência sobre a porta. Vista frontal à esquerda e corte à
 * direita; a placa fica logo acima da abertura (folga até a verga) e o bloco de emergência ao lado da porta. Medidas em mm,
 * valores típicos (conferir) vindos dos parâmetros do detalhe.
 */

/** Seta branca (saída) horizontal de largura `w`, centrada em (cx, cy). */
function setaSaida(d: Desenho, cx: number, cy: number, w: number): void {
  const h = w * 0.36;
  const e = h * 0.2;
  d.area(
    [[cx - w / 2, cy - e], [cx + w * 0.12, cy - e], [cx + w * 0.12, cy - h / 2], [cx + w / 2, cy], [cx + w * 0.12, cy + h / 2], [cx + w * 0.12, cy + e], [cx - w / 2, cy + e]],
    PAPEL,
    false,
  );
}

export function desenharPlacasAltura(v: Record<string, number>, lang: Lang, d: Desenho): void {
  const pd = v.peDireito!;
  const ph = v.portaAltura!;
  const pw = v.portaLargura!;
  const sw = v.placaLargura!;
  const sh = v.placaAltura!;
  const folga = v.folgaVerga!;
  const lum = v.luminariaAltura!;
  const baseSinal = ph + folga;
  const margem = 750;

  // ---------------- vista frontal ----------------
  const x0 = -margem;
  const x1 = pw + margem;
  d.ret(x0, 0, x1 - x0, pd, '#eef0f2', { w: TRACO });
  // abertura com batente
  const bat = 60;
  d.ret(-bat, 0, pw + 2 * bat, ph + bat, '#d9dde1', { w: TRACO });
  d.ret(0, 0, pw, ph, PAPEL, { w: TRACO });
  // folha da porta: painel e maçaneta
  d.ret(40, 0, pw - 80, ph - 40, undefined, { w: TRACO_FINO, cor: CINZA });
  d.circulo(pw - 130, ph * 0.46, 25, undefined, { w: TRACO_FINO });
  d.linha(pw - 130, ph * 0.46, pw - 60, ph * 0.46, { w: TRACO });
  d.piso(x0 - 150, x1 + 150);
  d.linha(x0, pd, x1, pd, { w: TRACO_CORTE });

  // placa de saída acima da porta
  const sx = pw / 2 - sw / 2;
  d.ret(sx, baseSinal, sw, sh, VERDE, { w: TRACO });
  const tamTexto = Math.min(2.4, sh * d.k * 0.3);
  d.texto(pw / 2, baseSinal + sh * 0.56, tp(lang, 'dp_saida'), { alinhar: 'c', tamanho: tamTexto, cor: PAPEL });
  setaSaida(d, pw / 2, baseSinal + sh * 0.24, sw * 0.62);

  // bloco de emergência ao lado da porta
  const lw = 320;
  const lh = 120;
  const lx = pw + 150 + lw / 2 + 100;
  d.retArredondado(lx - lw / 2, lum, lw, lh, 30, PAPEL, { w: TRACO });
  d.circulo(lx - lw / 4, lum + lh / 2, 28, CINZA_CLARO, { w: TRACO_FINO });
  d.circulo(lx + lw / 4, lum + lh / 2, 28, CINZA_CLARO, { w: TRACO_FINO });
  d.linha(lx - lw / 2 + 40, lum + lh / 2, lx + lw / 2 - 40, lum + lh / 2, { w: TRACO_FINO, cor: CINZA });

  // cotas da vista frontal
  d.cotaH(0, pw, -250, { yObj0: 0, yObj1: 0 });
  d.cotaH(sx, sx + sw, baseSinal + sh + 200, { yObj0: baseSinal + sh, yObj1: baseSinal + sh });
  d.chamada(sx, baseSinal + sh, -8, 12, tp(lang, 'dp_placa'));
  d.chamada(lx, lum + lh, -4, 9, tp(lang, 'dp_luminaria'), { alinhar: 'd' });
  d.chamada(-bat, ph * 0.62, -6, 6, tp(lang, 'dp_porta'), { alinhar: 'd' });
  d.texto(pw / 2, -560, tp(lang, 'dp_vista'), { alinhar: 'c', tamanho: TEXTO });

  // ---------------- corte ----------------
  const cx = x1 + 1500;
  const espParede = 150;
  const laje = 150;
  const larg = 800;
  d.piso(cx - 350, cx + larg);
  d.corteConcreto(cx - 350, pd, larg + 350, laje);
  d.corteAlvenaria(cx, ph, espParede, pd - ph);
  // folha da porta (fina) e batente
  d.ret(cx + 45, 0, 38, ph, PAPEL, { w: TRACO });
  d.ret(cx - 5, ph - bat, espParede + 10, bat, CINZA_CLARO, { w: TRACO_FINO });
  // placa na face do corredor (esquerda), desenhada com espessura mínima legível
  const espPlaca = 22;
  d.ret(cx - espPlaca, baseSinal, espPlaca, sh, VERDE, { w: TRACO });
  // bloco de emergência visto ao lado (tracejado: fora do plano de corte)
  d.ret(cx - 110, lum, 110, lh, undefined, { w: TRACO_FINO, cor: CINZA, tracejado: [1.4, 0.8] });
  d.linha(cx - 350, ph, cx, ph, { w: TRACO_FINO, cor: CINZA, tracejado: [1.4, 0.8] });

  const xc = cx - 520;
  d.cotaV(0, ph, xc, { xObj0: cx - 350, xObj1: cx - 350 });
  d.cotaV(ph, baseSinal, xc, { xObj1: cx - espPlaca });
  d.cotaV(baseSinal, baseSinal + sh, xc, { xObj1: cx - espPlaca });
  d.cotaV(0, lum, xc - 520, { xObj0: cx - 110 });
  // Extensão na base do bloco, interrompida onde fica o texto da cota de 16 cm.
  d.linha(xc - 520, lum, xc - 220, lum, { w: TRACO_FINO });
  d.linha(xc + 40, lum, cx - 110, lum, { w: TRACO_FINO });
  d.cotaV(0, pd, cx + larg + 330, { lado: 1, xObj0: cx + larg, xObj1: cx + larg });
  d.chamada(cx + espParede / 2, ph + (pd - ph) / 2, 12, -3, tp(lang, 'dp_verga'));
  d.chamada(cx + 400, pd + laje / 2, 8, 7, tp(lang, 'dp_laje'));
  d.chamada(cx + 60, ph * 0.3, 12, -4, tp(lang, 'dp_porta'));
  d.texto(cx + 220, -560, tp(lang, 'dp_corte'), { alinhar: 'c', tamanho: TEXTO });

  d.notas([
    tp(lang, 'dp_nota1', { folga: Math.round(folga / 10) }),
    tp(lang, 'dp_nota2', { de: '2,10', ate: '2,50' }),
    tp(lang, 'dp_nota3'),
    tp(lang, 'dp_conferir'),
  ]);
}
