import type { Vec2 } from '@hestia/geom';
import type { Lang } from '../i18n.ts';
import { chamadaDaPosicao } from './chamadas.ts';
import { ESTILO_DESENHO_DETALHAMENTO, larguraTextoMm, textoCota, textoCotaMm, type PerfilCor } from './estilo.ts';
import { desenharEstriboCircular, desenharEstriboDesdobrado } from './formaEstribo.ts';
import { arcoDeAngulo } from './formaBarra.ts';
import { arredondar } from './geometriaBarra.ts';
import { Pincel } from './pincel.ts';
import { textoEscalaImpresso } from './textos.ts';
import type { GrupoBarras } from './baseElemento.ts';
import type { DesenhoDetalhe } from './tipos.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;

/** Leva uma polilinha 3D plana para 2D (eixo x = trecho mais longo, y = lado onde ficam as pernas). */
export function planificar(pts: readonly (readonly [number, number, number])[]): Vec2[] {
  if (pts.length < 2) return [];
  let iMax = 0;
  let dMax = -1;
  for (let i = 0; i + 1 < pts.length; i++) {
    const d = Math.hypot(pts[i + 1]![0] - pts[i]![0], pts[i + 1]![1] - pts[i]![1], pts[i + 1]![2] - pts[i]![2]);
    if (d > dMax) {
      dMax = d;
      iMax = i;
    }
  }
  const a = pts[iMax]!;
  const b = pts[iMax + 1]!;
  const e1 = [(b[0] - a[0]) / dMax, (b[1] - a[1]) / dMax, (b[2] - a[2]) / dMax] as const;
  let melhor: number[] = [0, 0, 0];
  let dist = 1e-6;
  for (const q of pts) {
    const r = [q[0] - a[0], q[1] - a[1], q[2] - a[2]];
    const t = r[0]! * e1[0] + r[1]! * e1[1] + r[2]! * e1[2];
    const o = [r[0]! - t * e1[0], r[1]! - t * e1[1], r[2]! - t * e1[2]];
    const d = Math.hypot(o[0]!, o[1]!, o[2]!);
    if (d > dist) {
      dist = d;
      melhor = o;
    }
  }
  const e2: [number, number, number] = dist > 1e-6 ? [melhor[0]! / dist, melhor[1]! / dist, melhor[2]! / dist] : [0, 0, 0];
  const out = pts.map((q) => {
    const r = [q[0] - a[0], q[1] - a[1], q[2] - a[2]];
    return { x: r[0]! * e1[0] + r[1]! * e1[1] + r[2]! * e1[2], y: r[0]! * e2[0] + r[1]! * e2[1] + r[2]! * e2[2] };
  });
  // Pernas para baixo: o lado com mais pontos vai para y negativo.
  const soma = out.reduce((s, q) => s + q.y, 0);
  return soma > 0 ? out.map((q) => ({ x: q.x, y: -q.y })) : out;
}

/**
 * Forma desdobrada de uma posição (N) de barra dobrada ou de estribo, desenhada pela geometria real da barra gerada pelo
 * app: estribo retangular e circular reaproveitam o desenho do estribo; barras em L, U e gancho ganham as pernas e o
 * trecho reto com as cotas da tabela de ferros. `null` para barra reta (já está inteira no desenho do elemento).
 */
export function desenharFormaPosicao(g: GrupoBarras, lang: Lang, perfil: PerfilCor, escalaPadrao = 25): DesenhoDetalhe | null {
  const pos = g.posicao;
  const barra = g.barras[0]!.barra;
  const cod = pos.forma.codigo;
  const nome = `N${pos.numero}`;
  const gancho = barra.ganchos?.[0];
  if (cod === 'estriboRetangular' || cod === 'estriboCircular') {
    const p = new Pincel(escalaPadrao, perfil);
    const caminho = planificar(barra.pontos);
    const dadosGancho = { anguloGancho: gancho?.anguloGraus ?? 0 };
    const perna = (gancho?.comprimentoRetoM ?? 0) * 1000;
    const r =
      cod === 'estriboRetangular'
        ? desenharEstriboDesdobrado(p, caminho, 0, 0, { larguraMm: pos.forma.cotasMm[0] ?? 0, alturaMm: pos.forma.cotasMm[1] ?? 0, ...dadosGancho }, perna, lang)
        : desenharEstriboCircular(p, caminho, 0, 0, { diametroMm: pos.forma.cotasMm[0] ?? 0, ...dadosGancho }, perna, lang);
    p.texto({ x: 0, y: r.yMin - p.m(E.texto.corpoMm * 0.8) }, chamadaDaPosicao(pos, lang), { center: true });
    const cb = p.caixa();
    p.titulo({ x: 0, y: cb.maxY + p.m(2) + p.m(E.texto.tituloMm + 5) }, nome, textoEscalaImpresso(lang, escalaPadrao), { center: true });
    return { id: `forma-${nome}`, tipo: 'forma', titulo: nome, escala: escalaPadrao, textoEscala: textoEscalaImpresso(lang, escalaPadrao), lista: p.lista(), caixa: p.caixa() };
  }
  if (cod !== 'L' && cod !== 'U' && cod !== 'gancho90' && cod !== 'gancho135' && cod !== 'gancho180') return null;

  const c = pos.forma.cotasMm.map((v) => v / 1000);
  const P = planificar(barra.pontos);
  const ang = gancho?.anguloGraus && gancho.anguloGraus > 0 ? gancho.anguloGraus : 90;
  const turno = ang < 180 ? ang : 90;
  const rad = (turno * Math.PI) / 180;
  const raio = gancho?.raioDobraM ?? 0.02;
  let perna0 = 0;
  let perna1 = 0;
  let reto = Math.max(...c);
  if (cod === 'U' && c.length >= 3) {
    perna0 = c[0]!;
    reto = c[1]!;
    perna1 = c[2]!;
  } else if (c.length >= 2) {
    const curta = Math.min(c[0]!, c[1]!);
    reto = Math.max(c[0]!, c[1]!);
    // A perna fica na ponta da barra que sai da reta do trecho principal (a ponta mais afastada do eixo x).
    const yIni = Math.abs(P[0]?.y ?? 0);
    const yFim = Math.abs(P[P.length - 1]?.y ?? 0);
    if (yIni >= yFim) perna0 = curta;
    else perna1 = curta;
  }
  const escala = reto > 6.5 ? 50 : escalaPadrao;
  const p = new Pincel(escala, perfil);
  const pts: Vec2[] = [];
  if (perna0 > 0) pts.push({ x: -Math.cos(rad) * perna0, y: -Math.sin(rad) * perna0 });
  pts.push({ x: 0, y: 0 }, { x: reto, y: 0 });
  if (perna1 > 0) pts.push({ x: reto + Math.cos(rad) * perna1, y: -Math.sin(rad) * perna1 });
  p.linha('forma', arredondar(pts, raio));
  const xm = reto / 2;
  p.textoSobre(xm, 0, textoCota(reto), { center: true });
  const gap = p.m(1);
  const meio = (len: number): number => -(Math.sin(rad) * len) / 2 - p.m(E.texto.corpoMm * 0.37);
  if (perna0 > 0) {
    const a = pts[0]!;
    p.texto({ x: a.x + gap, y: meio(perna0) }, textoCotaMm(perna0 * 1000, lang));
    arcoDeAngulo(p, { x: 0, y: 0 }, { x: -1, y: 0 }, { x: a.x, y: a.y }, turno);
  }
  if (perna1 > 0) {
    const a = pts[pts.length - 1]!;
    const t = textoCotaMm(perna1 * 1000, lang);
    p.texto({ x: a.x - gap - p.m(larguraTextoMm(t, E.texto.corpoMm)), y: meio(perna1) }, t);
    if (perna0 <= 0) arcoDeAngulo(p, { x: reto, y: 0 }, { x: 1, y: 0 }, { x: a.x - reto, y: a.y }, turno);
  }
  const cb = p.caixa();
  p.textoSob(xm, cb.minY + p.m(0.5), chamadaDaPosicao(pos, lang), { center: true });
  const cb2 = p.caixa();
  p.titulo({ x: xm, y: cb2.maxY + p.m(2) + p.m(E.texto.tituloMm + 5) }, nome, textoEscalaImpresso(lang, escala), { center: true });
  return { id: `forma-${nome}`, tipo: 'forma', titulo: nome, escala, textoEscala: textoEscalaImpresso(lang, escala), lista: p.lista(), caixa: p.caixa() };
}
