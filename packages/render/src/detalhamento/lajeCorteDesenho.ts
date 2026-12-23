import type { Vec2 } from '@hestia/geom';
import { chamadaDaPosicao, corDaMalha } from './chamadas.ts';
import { type BarraLocal, type GrupoBarras } from './baseElemento.ts';
import { ESTILO_DESENHO_DETALHAMENTO, textoCota, textoCotaMm } from './estilo.ts';
import { Pincel } from './pincel.ts';
import { textoEscalaImpresso, tx } from './textos.ts';
import type { DesenhoDetalhe } from './tipos.ts';
import { direcaoDoGrupo, malhasPorDirecao } from './sapataContexto.ts';
import type { ContextoLaje } from './laje.ts';
import { abreviacaoDirecaoDaLaje, cortesDaLaaje, faceDe, TOL_CORTE_M, type EixoCorte, type PlanoCorte } from './lajeCorte.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;

interface BarraNoCorte {
  perfis: Vec2[][];
  pontos: Vec2[];
}

function intersectarBarraNoPlano(b: BarraLocal, dir: EixoCorte, plano: PlanoCorte): BarraNoCorte {
  const { eixo, cruz, posicao, intervalos } = plano;
  const dentroIntervalos = (x: number): boolean => intervalos.some(([lo, hi]) => x >= lo - TOL_CORTE_M && x <= hi + TOL_CORTE_M);
  const pts = b.pts.map((q) => ({ x: eixo === 'u' ? q.u : q.v, y: cruz === 'u' ? q.u : q.v, z: q.z }));
  const perfis: Vec2[][] = [];
  const pontos: Vec2[] = [];
  if (dir === eixo) {
    const cmin = Math.min(...pts.map((q) => q.y));
    const cmax = Math.max(...pts.map((q) => q.y));
    if (cmax - cmin <= 5e-3 && Math.abs((cmin + cmax) / 2 - posicao) <= TOL_CORTE_M) {
      const xmin = Math.min(...pts.map((q) => q.x));
      const xmax = Math.max(...pts.map((q) => q.x));
      if (intervalos.some(([lo, hi]) => xmax >= lo - TOL_CORTE_M && xmin <= hi + TOL_CORTE_M)) {
        perfis.push(pts.map((q) => ({ x: q.x, y: q.z })));
      }
    }
    return { perfis, pontos };
  }
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]!;
    const c = pts[i + 1]!;
    const da = a.y - posicao;
    const dc = c.y - posicao;
    if (Math.abs(da) <= TOL_CORTE_M && Math.abs(dc) <= TOL_CORTE_M) {
      if (dentroIntervalos(a.x) && dentroIntervalos(c.x)) perfis.push([{ x: a.x, y: a.z }, { x: c.x, y: c.z }]);
      continue;
    }
    if ((da > TOL_CORTE_M && dc < -TOL_CORTE_M) || (da < -TOL_CORTE_M && dc > TOL_CORTE_M) || Math.abs(da) <= TOL_CORTE_M || Math.abs(dc) <= TOL_CORTE_M) {
      const denom = dc - da;
      if (Math.abs(denom) < 1e-12) continue;
      const t = -da / denom;
      if (t < -1e-9 || t > 1 + 1e-9) continue;
      const tt = Math.max(0, Math.min(1, t));
      const x = a.x + (c.x - a.x) * tt;
      const z = a.z + (c.z - a.z) * tt;
      if (dentroIntervalos(x)) pontos.push({ x, y: z });
    }
  }
  const unicos: Vec2[] = [];
  for (const q of pontos) if (!unicos.some((o) => Math.hypot(o.x - q.x, o.y - q.y) < 1e-5)) unicos.push(q);
  return { perfis, pontos: unicos };
}

interface GrupoNoCorte {
  grupo: GrupoBarras;
  papel: 'barra' | 'barra-negativa';
  perfis: Vec2[][];
  pontos: Vec2[];
  raio: number;
}

function gruposNoCorte(c: ContextoLaje, plano: PlanoCorte): GrupoNoCorte[] {
  const out: GrupoNoCorte[] = [];
  for (const g of malhasPorDirecao(c.base.grupos)) {
    const dir = direcaoDoGrupo(g);
    const perfis: Vec2[][] = [];
    const pontos: Vec2[] = [];
    const chaves = new Set<string>();
    for (const b of g.barras) {
      const hit = intersectarBarraNoPlano(b, dir, plano);
      for (const p of hit.perfis) perfis.push(p);
      for (const q of hit.pontos) {
        const k = `${Math.round(q.x * 1e4)}|${Math.round(q.y * 1e4)}`;
        if (chaves.has(k)) continue;
        chaves.add(k);
        pontos.push(q);
      }
    }
    if (perfis.length === 0 && pontos.length === 0) continue;
    out.push({
      grupo: g,
      papel: corDaMalha(g),
      perfis,
      pontos,
      raio: g.barras[0]?.barra.raioM ?? (g.barras[0]?.barra.bitolaMm ?? 8) / 2000,
    });
  }
  return out;
}

function pontoNoPerfil(pts: readonly Vec2[], frac: number): Vec2 {
  const segs: number[] = [];
  let total = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const d = Math.hypot(pts[i + 1]!.x - pts[i]!.x, pts[i + 1]!.y - pts[i]!.y);
    segs.push(d);
    total += d;
  }
  if (!(total > 1e-9)) return pts[0] ?? { x: 0, y: 0 };
  let alvo = total * frac;
  for (let i = 0; i < segs.length; i++) {
    const d = segs[i]!;
    if (alvo <= d || i === segs.length - 1) {
      const t = d > 1e-12 ? Math.max(0, Math.min(1, alvo / d)) : 0;
      const a = pts[i]!;
      const b = pts[i + 1]!;
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
    alvo -= d;
  }
  return pts[pts.length - 1]!;
}

function candidatosAncora(item: GrupoNoCorte, deslocamento: number): Vec2[] {
  const out: Vec2[] = [];
  for (const perfil of item.perfis) {
    for (const frac of [0.5, 0.35, 0.65, 0.25, 0.75, 0.15, 0.85]) {
      const q = pontoNoPerfil(perfil, frac);
      out.push({ x: q.x - deslocamento, y: q.y });
    }
  }
  const pts = [...item.pontos].sort((a, b) => a.x - b.x || a.y - b.y);
  const meio = Math.floor(pts.length / 2);
  const ordenados = [pts[meio], ...pts.slice(0, meio), ...pts.slice(meio + 1)].filter((q): q is Vec2 => !!q);
  for (const q of ordenados) out.push({ x: q.x - deslocamento, y: q.y });
  return out;
}

/** Círculo cheio no raio real da barra (sem o mínimo de legibilidade que encostaria na camada vizinha). */
function pontoDoCorte(p: Pincel, centro: Vec2, raio: number, cor: string): void {
  const r = Math.max(raio, p.m(0.12));
  const pts: Vec2[] = [];
  for (let i = 0; i < 14; i++) {
    const a = (2 * Math.PI * i) / 14;
    pts.push({ x: centro.x + r * Math.cos(a), y: centro.y + r * Math.sin(a) });
  }
  p.preencher(pts, cor);
}

/** `N3 ø8 c/15`: a chamada da posição sem a quantidade e sem o comprimento. */
function chamadaNoCorte(posicao: Parameters<typeof chamadaDaPosicao>[0], lang: Parameters<typeof chamadaDaPosicao>[1]): string {
  return chamadaDaPosicao(posicao, lang, posicao.quantidade).replace(/^\S+ /, '').replace(/ (C=\d+|VAR)$/, '');
}

/** Corte da laje pela linha definida em planta: concreto nos trechos da linha, barras que cruzam/coincidem e chamadas. */
export function desenharCorte(c: ContextoLaje, eixo: EixoCorte = 'u'): DesenhoDetalhe {
  const { lang, perfil } = c.base;
  const p = new Pincel(c.escalaCorte, perfil);
  const letra = eixo === 'u' ? 'A' : 'B';
  const plano = cortesDaLaaje(c)[letra];
  const T = c.espessura;
  const W = plano.max - plano.min;
  for (const [a, b] of plano.intervalos) {
    const x0 = a - plano.min;
    const x1 = b - plano.min;
    const corpo: Vec2[] = [{ x: x0, y: 0 }, { x: x1, y: 0 }, { x: x1, y: T }, { x: x0, y: T }];
    p.preencher(corpo, p.paleta.concreto);
    p.linha('contorno-concreto', corpo, { closed: true });
  }
  const itens = gruposNoCorte(c, plano);
  for (const item of itens) {
    for (const linha of item.perfis) p.linha(item.papel, linha.map((q) => ({ x: q.x - plano.min, y: q.y })));
    for (const q of item.pontos) {
      pontoDoCorte(p, { x: q.x - plano.min, y: q.y }, item.raio, item.papel === 'barra-negativa' ? p.paleta.negativa : p.paleta.barra);
    }
  }
  p.cotaV(0, T, -p.m(6), textoCotaMm(T * 1000, lang), { lado: 'esq' });
  p.cotaH(0, W, -p.m(6), textoCota(W), { abaixo: true });
  const faces = new Set<'sup' | 'inf'>();
  const alvos: { texto: string; ponto: Vec2 }[] = [];
  const usados: Vec2[] = [];
  const tolAncora = p.m(1.5);
  for (const item of itens) {
    const g = item.grupo;
    const dir = direcaoDoGrupo(g);
    const face = faceDe(g);
    faces.add(face);
    // No corte vai só posição, bitola e espaçamento: o total da laje fica na planta e na tabela.
    const texto = `${chamadaNoCorte(g.posicao, lang)} (${tx(lang, face === 'sup' ? 'abrevSup' : 'abrevInf')} ${abreviacaoDirecaoDaLaje(c.giro, dir, lang)})`;
    const cands = candidatosAncora(item, plano.min);
    let ponto = cands.find((q) => !usados.some((u) => Math.hypot(u.x - q.x, u.y - q.y) < tolAncora));
    if (!ponto && cands.length > 0) {
      let maior = -1;
      for (const q of cands) {
        const d = usados.length > 0 ? Math.min(...usados.map((u) => Math.hypot(u.x - q.x, u.y - q.y))) : 1;
        if (d > maior) {
          maior = d;
          ponto = q;
        }
      }
    }
    if (!ponto) continue;
    usados.push(ponto);
    alvos.push({ texto, ponto });
  }
  alvos.sort((a, b) => b.ponto.y - a.ponto.y || a.ponto.x - b.ponto.x);
  const passo = p.m(E.texto.corpoMm * 1.7);
  alvos.forEach((a, i) => {
    const y = T + p.m(6) - i * passo;
    p.linha('lider', [a.ponto, { x: W + p.m(8), y: y + p.m(E.texto.corpoMm * 0.37) }]);
    p.texto({ x: W + p.m(9), y }, a.texto);
  });
  const nome = `${c.base.marca} ${tx(lang, 'corte')} ${letra}${faces.size > 1 ? ` (${tx(lang, 'positivaENegativa')})` : ''}`;
  const cb = p.caixa();
  p.titulo({ x: 0, y: cb.maxY + p.m(E.texto.tituloMm + 6) }, nome, textoEscalaImpresso(lang, c.escalaCorte));
  return { id: `corte-${letra}`, tipo: 'corte', titulo: nome, escala: c.escalaCorte, textoEscala: textoEscalaImpresso(lang, c.escalaCorte), lista: p.lista(), caixa: p.caixa() };
}
