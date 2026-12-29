import type { Vec2 } from '@hestia/geom';
import { beamProfileRingSZ, type ArmaduraBarra } from '@hestia/model';
import { ESTILO_DESENHO_DETALHAMENTO, textoBitola, textoCota, larguraTextoMm } from './estilo.ts';
import { chamadaDaPosicao } from './chamadas.ts';
import { desenharEstriboDesdobrado } from './formaEstribo.ts';
import { cotasDoEstribo, formaDaPosicao } from './formaTrechos.ts';
import { Pincel } from './pincel.ts';
import { textoEscalaImpresso, tx } from './textos.ts';
import type { DesenhoDetalhe } from './tipos.ts';
import { cruzamentoNoCorte, espacamentoNominalCm, type BarraProjetada, type ZonaEstribo } from './vigaDados.ts';
import type { ContextoViga, CorteViga, PosicaoEstribo } from './vigaContexto.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;

interface Ponto {
  x: number;
  h: number;
  bitolaMm: number;
  raio: number;
  pele: boolean;
  neg: boolean;
  numero: number | undefined;
}

interface LinhaLegenda {
  n: number;
  bitolaMm: number;
  numero: number | undefined;
  hMedia: number;
  xDireita: number;
  pele: boolean;
}

function pontosNoCorte(c: ContextoViga, s: number): Ponto[] {
  const out: Ponto[] = [];
  for (const b of c.barras) {
    const papel = b.barra.papel;
    if (papel === 'estribo' || papel === 'estriboVertical') continue;
    const x = cruzamentoNoCorte(b, s);
    if (!x) continue;
    out.push({ x: -x.n, h: x.h, bitolaMm: b.barra.bitolaMm, raio: barraRaio(b.barra), pele: papel === 'pele', neg: ehNegativa(c, b.barra, b.pts.map((q) => q.s)), numero: c.numeros.get(b.barra) });
  }
  return out;
}

/** A barra é uma das negativas lançadas sobre apoio (mesma bitola e mesmo trecho)? */
function ehNegativa(c: ContextoViga, barra: ArmaduraBarra, ss: readonly number[]): boolean {
  if (c.negativas.length === 0 || barra.face !== 'superior') return false;
  const a = Math.min(...ss);
  const b = Math.max(...ss);
  return c.negativas.some((n) => {
    const ini = Math.max(0, n.negativa.s - n.negativa.esquerdaM);
    const fim = Math.min(c.q.L, n.negativa.s + n.negativa.direitaM);
    return n.negativa.bitolaMm === barra.bitolaMm && Math.abs(a - ini) < 0.06 && Math.abs(b - fim) < 0.06;
  });
}

const barraRaio = (b: ArmaduraBarra): number => b.raioM ?? b.bitolaMm / 2000;

/** Linhas da legenda: pontos da mesma bitola e altura (a menos de 1,2 cm) formam uma linha; a pele forma uma só. */
function agruparLegenda(pts: readonly Ponto[]): LinhaLegenda[] {
  const grupos: Ponto[][] = [];
  for (const p of [...pts].sort((a, b) => b.h - a.h)) {
    const g = grupos.find((gr) => gr[0]!.pele === p.pele && gr[0]!.bitolaMm === p.bitolaMm && gr[0]!.numero === p.numero && (p.pele || Math.abs(gr[0]!.h - p.h) < 0.012));
    if (g) g.push(p);
    else grupos.push([p]);
  }
  return grupos
    .map((g) => ({
      n: g.length,
      bitolaMm: g[0]!.bitolaMm,
      numero: g[0]!.numero,
      hMedia: g.reduce((a, q) => a + q.h, 0) / g.length,
      xDireita: Math.max(...g.map((q) => q.x + q.raio)),
      pele: g[0]!.pele,
    }))
    .sort((a, b) => b.hMedia - a.hMedia);
}

function estriboDoCorte(c: ContextoViga, s: number): { e: PosicaoEstribo; barra: BarraProjetada; n: number; zona: ZonaEstribo } | null {
  let melhor: { e: PosicaoEstribo; barra: BarraProjetada; n: number; zona: ZonaEstribo; d: number } | null = null;
  for (const e of c.estribos) {
    for (const z of e.zonas) {
      for (const b of z.barras) {
        const sb = b.pts.reduce((a, q) => a + q.s, 0) / b.pts.length;
        const d = Math.abs(sb - s);
        if (!melhor || d < melhor.d) melhor = { e, barra: b, n: z.n, zona: z, d };
      }
    }
  }
  return melhor;
}

/** Corte transversal com concreto sólido claro, barras em círculos cheios, estribo fino e legendas à direita. */
export function desenharCorte(c: ContextoViga, corte: CorteViga): DesenhoDetalhe {
  const p = new Pincel(c.escalaCorte, c.perfil);
  const H = c.q.altura;
  const anel: Vec2[] = beamProfileRingSZ(c.beam, c.tipo, 0, H).map((q) => ({ x: -q.x, y: q.y }));
  p.preencher(anel, p.paleta.concreto);
  p.linha('contorno-concreto', anel, { closed: true });

  const est = estriboDoCorte(c, corte.s);
  // A forma do estribo é sempre a da barra representativa da posição (a mesma da tabela, do detalhe e da célula).
  const estriboForma = est ? est.e.modelo : null;
  const anelEstribo = estriboForma ? estriboForma.pts.map((q) => ({ x: -q.n, y: q.h })) : anel;
  if (est) p.linha('estribo-corte', anelEstribo);
  const pts = pontosNoCorte(c, corte.s);
  // O contorno do estribo inclui as pernas do gancho (para dentro da seção). Para manter o círculo inteiro dentro
  // do estribo sem deslocar a barra do lugar, mede-se a folga no contorno externo (envoltória convexa), ignorando as
  // pernas do gancho; o centro do círculo fica sempre na posição real da barra.
  const envoltorio = (poly: readonly Vec2[]): Vec2[] => {
    const ps = [...poly].map((q) => ({ x: q.x, y: q.y })).sort((a, b) => a.x - b.x || a.y - b.y);
    const uniq: Vec2[] = [];
    for (const q of ps) {
      const u = uniq[uniq.length - 1];
      if (!u || Math.abs(u.x - q.x) > 1e-12 || Math.abs(u.y - q.y) > 1e-12) uniq.push(q);
    }
    if (uniq.length <= 2) return uniq;
    const cross = (o: Vec2, a: Vec2, b: Vec2): number => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
    const lower: Vec2[] = [];
    for (const q of uniq) {
      while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, q) <= 0) lower.pop();
      lower.push(q);
    }
    const upper: Vec2[] = [];
    for (let i = uniq.length - 1; i >= 0; i--) {
      const q = uniq[i]!;
      while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, q) <= 0) upper.pop();
      upper.push(q);
    }
    lower.pop();
    upper.pop();
    return [...lower, ...upper];
  };
  const contorno = envoltorio(anelEstribo);
  const dentroDe = (q: Vec2, poly: readonly Vec2[]): boolean => {
    let dentro = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i]!;
      const b = poly[j]!;
      if ((a.y > q.y) !== (b.y > q.y) && q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y || 1e-12) + a.x) dentro = !dentro;
    }
    return dentro;
  };
  const distArestas = (q: Vec2, poly: readonly Vec2[]): number => {
    let d = Infinity;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]!;
      const b = poly[(i + 1) % poly.length]!;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const l2 = dx * dx + dy * dy;
      const u = l2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / l2));
      d = Math.min(d, Math.hypot(q.x - (a.x + dx * u), q.y - (a.y + dy * u)));
    }
    return d;
  };
  for (const q of pts) {
    const c = { x: q.x, y: q.h };
    const rMin = p.m(E.simbolo.barraSecaoMinMm);
    let r = Math.max(q.raio, rMin);
    const folga = dentroDe(c, contorno) ? distArestas(c, contorno) : 0;
    // O círculo pode encolher para caber na envoltória, mas nunca abaixo do diâmetro mínimo legível;
    // o centro NUNCA sai da posição real da barra.
    if (folga > 0) r = Math.max(rMin, Math.min(r, Math.max(p.m(0.12), folga * 0.88)));
    else r = rMin;
    const circ: Vec2[] = [];
    for (let i = 0; i < 20; i++) {
      const a = (2 * Math.PI * i) / 20;
      circ.push({ x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) });
    }
    p.preencher(circ, q.neg ? p.paleta.negativa : p.paleta.barra);
    p.linha('barra', circ, { closed: true, mm: 0.18, cor: p.paleta.texto });
  }

  const xs = anel.map((q) => q.x);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const base = anel.filter((q) => q.y < 1e-9).map((q) => q.x);
  const bx0 = Math.min(...base);
  const bx1 = Math.max(...base);
  p.cotaH(bx0, bx1, -p.m(4), textoCota(bx1 - bx0), { abaixo: true });
  p.cotaV(0, H, minX - p.m(4), textoCota(H), { lado: 'esq' });
  if (c.tipo.shape !== 'rect') p.cotaH(minX, maxX, H + p.m(4), textoCota(maxX - minX));

  // Legendas à direita: uma linha por grupo, afastadas para o texto não se sobrepor, com líder curto.
  const linhas = agruparLegenda(pts);
  const xTexto = maxX + p.m(9);
  const passo = p.m(E.texto.corpoMm * 1.3);
  let yAnterior = Infinity;
  for (const l of linhas) {
    const yTxt = Math.min(l.hMedia, yAnterior - passo);
    yAnterior = yTxt;
    const rot = `${l.n} ${l.numero ? `N${l.numero} ` : ''}${textoBitola(l.bitolaMm, c.lang)}${l.pele ? ` (${tx(c.lang, 'pele')})` : ''}`;
    const cotovelo = Math.max(l.xDireita, maxX) + p.m(3);
    p.linha('lider', [{ x: l.xDireita + p.m(0.4), y: l.hMedia }, { x: cotovelo, y: l.hMedia }, { x: xTexto - p.m(1), y: yTxt }]);
    p.texto({ x: xTexto, y: yTxt - p.m(E.texto.corpoMm * 0.37) }, rot);
  }

  // Estribo desdobrado com a chamada completa (a quantidade é a da zona que contém o corte).
  let yAbaixo = -p.m(4) - p.m(E.texto.corpoMm + 14);
  if (est && estriboForma) {
    const cx = (minX + maxX) / 2;
    const forma = est.e.posicao.forma;
    const barra = estriboForma.barra;
    const gancho = barra.ganchos?.[0];
    const caminho = estriboForma.pts.map((q) => ({ x: -q.n, y: q.h }));
    const cotas = cotasDoEstribo(formaDaPosicao(barra, est.e.posicao.comprimentoUnitarioCm), forma.cotasMm[0] ?? 0, forma.cotasMm[1] ?? 0);
    const r = desenharEstriboDesdobrado(p, caminho, cx, yAbaixo, { cotas, anguloGancho: gancho?.anguloGraus ?? 0, lang: c.lang, ...(gancho ? { raioM: gancho.raioDobraM, retoM: gancho.comprimentoRetoM } : {}) });
    const chamada = chamadaDaPosicao(est.e.posicao, c.lang, est.n, espacamentoNominalCm(est.zona, est.e.posicao.espacamentoCm));
    p.texto({ x: cx, y: r.yMin - p.m(E.texto.corpoMm * 0.8) }, chamada, { center: true });
    yAbaixo = r.yMin;
  }

  const nome = `${tx(c.lang, 'secao')} ${corte.id}-${corte.id}`;
  const cb = p.caixa();
  p.titulo({ x: (minX + maxX) / 2, y: Math.max(cb.maxY, H) + p.m(4) + p.m(E.texto.subtituloMm + 6) }, nome, textoEscalaImpresso(c.lang, c.escalaCorte), { center: true });
  void larguraTextoMm;
  return {
    id: `corte-${corte.id}`,
    tipo: 'corte',
    titulo: nome,
    escala: c.escalaCorte,
    textoEscala: textoEscalaImpresso(c.lang, c.escalaCorte),
    lista: p.lista(),
    caixa: p.caixa(),
  };
}
