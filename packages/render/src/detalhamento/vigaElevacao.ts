import type { Vec2 } from '@hestia/geom';
import { ESTILO_DESENHO_DETALHAMENTO, textoCota, textoEspacamento, textoSecao, larguraTextoMm } from './estilo.ts';
import { chamadaDaPosicao } from './chamadas.ts';
import { Pincel } from './pincel.ts';
import { textoEscalaImpresso, tx } from './textos.ts';
import type { Lang } from '../i18n.ts';
import type { DesenhoDetalhe } from './tipos.ts';
import type { ContextoViga, LinhaBarra } from './vigaContexto.ts';
import { espacamentoNominalCm } from './vigaDados.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;

/** Espaço vertical de cada linha de barra (chamada + traço + cota), em mm de papel. */
const PASSO_LINHA_MM = 9;
const FOLGA_CORPO_MM = 14;
const FOLGA_COTAS_MM = 8.5;
const PROLONGAMENTO_PILAR_MM = 5;

function corpoEPilares(p: Pincel, c: ContextoViga): void {
  const { q, apoios } = c;
  const H = q.altura;
  const ext = p.m(PROLONGAMENTO_PILAR_MM);
  const ap0 = apoios.find((a) => a.s === 0);
  const ap1 = apoios.find((a) => a.s !== 0);
  const x0 = ap0 ? ap0.larguraM / 2 : 0;
  const x1 = q.L - (ap1 ? ap1.larguraM / 2 : 0);
  const tinta = p.paleta.concreto;
  p.preencher([{ x: 0, y: 0 }, { x: q.L, y: 0 }, { x: q.L, y: H }, { x: 0, y: H }], tinta);
  p.seg('contorno-concreto', { x: x0, y: H }, { x: x1, y: H });
  p.seg('contorno-concreto', { x: x0, y: 0 }, { x: x1, y: 0 });
  for (const a of apoios) {
    const w = a.larguraM / 2;
    const fora = a.s === 0 ? a.s - w : a.s + w;
    const dentro = a.s === 0 ? a.s + w : a.s - w;
    p.preencher([{ x: a.s - w, y: -ext }, { x: a.s + w, y: -ext }, { x: a.s + w, y: H + ext }, { x: a.s - w, y: H + ext }], tinta);
    p.seg('contorno-concreto', { x: fora, y: -ext }, { x: fora, y: H + ext });
    p.seg('contorno-concreto', { x: dentro, y: H }, { x: dentro, y: H + ext });
    p.seg('contorno-concreto', { x: dentro, y: 0 }, { x: dentro, y: -ext });
    p.ruptura(Math.min(fora, dentro), Math.max(fora, dentro), H + ext);
    p.ruptura(Math.min(fora, dentro), Math.max(fora, dentro), -ext);
    if (a.nome) {
      const lw = p.m(larguraTextoMm(a.nome, E.texto.corpoMm));
      const x = a.s === 0 ? a.s + w + p.m(1.2) : a.s - w - p.m(1.2) - lw;
      p.texto({ x, y: -p.m(4.2) }, a.nome);
    }
  }
  if (!ap0) p.seg('contorno-concreto', { x: 0, y: 0 }, { x: 0, y: H });
  if (!ap1) p.seg('contorno-concreto', { x: q.L, y: 0 }, { x: q.L, y: H });
}

function armaduraInterna(p: Pincel, c: ContextoViga): void {
  for (const b of c.barras) {
    const pe = b.barra.papel;
    if (pe === 'estribo' || pe === 'estriboVertical') continue;
    p.linha(pe === 'pele' ? 'barra-pele' : 'barra-interna', b.pts.map((q) => ({ x: q.s, y: q.h })));
  }
  for (const e of c.estribos) {
    for (const z of e.zonas) {
      for (const b of z.barras) {
        const s = b.pts.reduce((a, q) => a + q.s, 0) / b.pts.length;
        const hs = b.pts.map((q) => q.h);
        p.seg('estribo', { x: s, y: Math.min(...hs) }, { x: s, y: Math.max(...hs) });
      }
    }
  }
}

/** Uma linha de barra fora do corpo da viga: traço grosso com as pernas, chamada, cota reta e cotas das pernas. */
function linhaDeBarra(p: Pincel, l: LinhaBarra, y: number, acima: boolean, lang: Lang, L: number): void {
  const dir = acima ? -1 : 1;
  const s0 = l.sMin;
  const s1 = l.sMax;
  const pts: Vec2[] = [];
  if (l.perna0 > 0) pts.push({ x: s0, y: y + dir * l.perna0 });
  pts.push({ x: s0, y }, { x: s1, y });
  if (l.perna1 > 0) pts.push({ x: s1, y: y + dir * l.perna1 });
  p.linha('barra', pts);
  const xm = (s0 + s1) / 2;
  const reto = textoCota(l.retoM);
  const chamada = l.face === 'pele' ? `${chamadaDaPosicao(l.posicao, lang)} (${tx(lang, 'pele')})` : chamadaDaPosicao(l.posicao, lang);
  if (acima) {
    p.textoSobre(xm, y, chamada, { center: true });
    p.textoSob(xm, y, reto, { center: true });
  } else {
    p.textoSobre(xm, y, reto, { center: true });
    p.textoSob(xm, y, chamada, { center: true });
  }
  const gap = p.m(1);
  const meio = (perna: number): number => y + (dir * perna) / 2 - p.m(E.texto.corpoMm * 0.37);
  if (l.perna0 > 0) {
    const t = textoCota(l.perna0);
    p.texto({ x: s0 - gap - p.m(larguraTextoMm(t, E.texto.corpoMm)), y: meio(l.perna0) }, t);
  }
  if (l.perna1 > 0) p.texto({ x: s1 + gap, y: meio(l.perna1) }, textoCota(l.perna1));
  // Barra que não chega ao eixo do apoio: cota da distância do eixo até a ponta, do lado do texto do trecho reto.
  const yd = y + (acima ? -p.m(5.2) : p.m(5.2));
  if (l.sMin > 0.06 && l.sMin < L / 3) p.cotaH(0, l.sMin, yd, textoCota(l.sMin), { abaixo: acima });
  if (L - l.sMax > 0.06 && L - l.sMax < L / 3) p.cotaH(l.sMax, L, yd, textoCota(L - l.sMax), { abaixo: acima });
}

function marcaDeCorte(p: Pincel, c: ContextoViga, id: string, s: number, y: number, para: 1 | -1): void {
  const L5 = p.m(E.simbolo.marcaCorteMm) * para;
  const topo = y + L5;
  p.seg('simbolo-corte', { x: s, y }, { x: s, y: topo });
  p.seg('simbolo-corte', { x: s, y: topo }, { x: s + p.m(3.2), y: topo });
  p.seta({ x: s + p.m(4.6), y: topo }, { x: 1, y: 0 }, 'simbolo-corte');
  p.texto({ x: s + p.m(6.2), y: topo - p.m(E.texto.corpoMm * 0.37) }, id);
  void c;
}

/** Elevação longitudinal da viga: corpo e pilares, barras e estribos nos lugares reais, chamadas e cotas. */
export function desenharElevacao(c: ContextoViga): DesenhoDetalhe {
  const p = new Pincel(c.escalaElevacao, c.perfil);
  const { q } = c;
  const H = q.altura;
  const ext = p.m(PROLONGAMENTO_PILAR_MM);
  corpoEPilares(p, c);
  armaduraInterna(p, c);

  // Cotas sob a viga: pilares e vão livre, seção e faixas de estribo.
  const y1 = -ext - p.m(FOLGA_COTAS_MM);
  const faces: number[] = [];
  const ap0 = c.apoios.find((a) => a.s === 0);
  const ap1 = c.apoios.find((a) => a.s !== 0);
  const xa = ap0 ? ap0.larguraM / 2 : 0;
  const xb = q.L - (ap1 ? ap1.larguraM / 2 : 0);
  if (ap0) faces.push(-ap0.larguraM / 2);
  faces.push(xa, xb);
  if (ap1) faces.push(q.L + ap1.larguraM / 2);
  for (let i = 0; i + 1 < faces.length; i++) {
    const a = faces[i]!;
    const b = faces[i + 1]!;
    const vao = a === xa && b === xb;
    p.cotaH(a, b, y1, textoCota(b - a), { yRef: vao ? undefined : undefined });
    if (vao) p.textoSob((a + b) / 2, y1, textoSecao(c.tipo.width, c.tipo.depth), { center: true });
  }
  let yFaixa = y1 - p.m(9.5);
  for (const e of c.estribos) {
    for (const z of e.zonas) {
      const esp = espacamentoNominalCm(z, e.posicao.espacamentoCm);
      const rotulo = `${z.n} N${e.posicao.numero}${esp !== undefined ? ` c/${textoEspacamento(esp, c.lang)}` : ''}`;
      if (z.n > 1) p.cotaH(z.sIni, z.sFim, yFaixa, textoCota(z.sFim - z.sIni));
      else p.tique({ x: z.sIni, y: yFaixa });
      p.textoSob((z.sIni + z.sFim) / 2, yFaixa, rotulo, { center: true });
    }
    yFaixa -= p.m(9.5);
  }

  // Linhas de barra: pele e superiores acima; inferiores abaixo (as mais compridas ficam mais longe da viga).
  const sup = c.linhas.filter((l) => l.face !== 'inf').sort((a, b) => (a.face === 'pele' ? -1 : 0) - (b.face === 'pele' ? -1 : 0) || a.retoM - b.retoM);
  const inf = c.linhas.filter((l) => l.face === 'inf').sort((a, b) => a.retoM - b.retoM);
  let yTopo = H + p.m(FOLGA_CORPO_MM) - p.m(1);
  for (const l of sup) {
    linhaDeBarra(p, l, yTopo, true, c.lang, q.L);
    yTopo += p.m(PASSO_LINHA_MM);
  }
  let yBase = yFaixa + p.m(1.5) - p.m(PASSO_LINHA_MM) * 0 - p.m(6);
  for (const l of inf) {
    linhaDeBarra(p, l, yBase, false, c.lang, q.L);
    yBase -= p.m(PASSO_LINHA_MM);
  }
  // Marcas de corte (seta + letra) acima e abaixo da viga.
  for (const cr of c.cortes) {
    marcaDeCorte(p, c, cr.id, cr.s, H + p.m(1), 1);
    marcaDeCorte(p, c, cr.id, cr.s, -p.m(1) - (c.apoios.length > 0 ? 0 : 0), -1);
  }

  // Eixos de apoio em traço-ponto, de ponta a ponta do desenho.
  const cx = p.caixa();
  const eixos = c.apoios.length > 0 ? c.apoios.map((a) => a.s) : [0, q.L];
  for (const s of eixos) p.tracoPonto({ x: s, y: cx.maxY + p.m(2) }, { x: s, y: cx.minY - p.m(2) });

  const cb = p.caixa();
  p.titulo({ x: cb.minX, y: cb.maxY + p.m(3) + p.m(E.texto.tituloMm + 9) }, c.marca, textoEscalaImpresso(c.lang, c.escalaElevacao));
  p.texto({ x: cb.minX, y: cb.minY - p.m(4) }, tx(c.lang, 'cotasCm'), { fontMm: E.texto.notaMm });
  return {
    id: 'elevacao',
    tipo: 'elevacao',
    titulo: c.marca,
    escala: c.escalaElevacao,
    textoEscala: textoEscalaImpresso(c.lang, c.escalaElevacao),
    lista: p.lista(),
    caixa: p.caixa(),
  };
}
