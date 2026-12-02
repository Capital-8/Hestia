// Contexto pré-computado: paredes ortogonais, aberturas em coordenadas de mundo, cômodos e consultas.
import { TOL, TIPOS_PORTA, TIPOS_VIDRO, valorOu } from './util.js';
import { retDoComodo, distPontoRet, poligonoRet, setorCircular } from './geom.js';

const FACES = ['N', 'L', 'S', 'O'];

function criarParede(p) {
  const [ax, ay] = p.a;
  const [bx, by] = p.b;
  const horizontal = Math.abs(ay - by) <= TOL;
  const vertical = Math.abs(ax - bx) <= TOL;
  if (horizontal === vertical) {
    throw new Error(`validacao: parede ${p.id} não é ortogonal ou tem comprimento zero (v1 só trata geometria ortogonal)`);
  }
  const comprimento = horizontal ? Math.abs(bx - ax) : Math.abs(by - ay);
  const u = horizontal ? [Math.sign(bx - ax), 0] : [0, Math.sign(by - ay)];
  return {
    ...p,
    horizontal,
    linha: horizontal ? ay : ax,
    ini: horizontal ? Math.min(ax, bx) : Math.min(ay, by),
    fim: horizontal ? Math.max(ax, bx) : Math.max(ay, by),
    comprimento,
    u,
  };
}

/** Ponto do mundo a `s` metros do ponto `a` da parede. */
export const pontoNaParede = (w, s) => [w.a[0] + w.u[0] * s, w.a[1] + w.u[1] * s];

/** Retângulo de um trecho [t0,t1] (medido de `a`) da parede, com a espessura inteira. */
export function retTrecho(w, t0, t1) {
  const [x0, y0] = pontoNaParede(w, t0);
  const [x1, y1] = pontoNaParede(w, t1);
  const h = w.espessura / 2;
  return w.horizontal
    ? { x0: Math.min(x0, x1), x1: Math.max(x0, x1), y0: w.linha - h, y1: w.linha + h }
    : { x0: w.linha - h, x1: w.linha + h, y0: Math.min(y0, y1), y1: Math.max(y0, y1) };
}

export function criarContexto(layout, brief, regras) {
  const b = brief ?? {};
  const pavimentos = new Map(layout.pavimentos.map((p) => [p.indice, p]));
  const comodos = layout.comodos.map((c) => {
    const ret = retDoComodo(c);
    return { ...c, ret, area: c.largura * c.profundidade, cx: (ret.x0 + ret.x1) / 2, cy: (ret.y0 + ret.y1) / 2 };
  });
  const comodoPorId = new Map(comodos.map((c) => [c.id, c]));
  const paredes = layout.paredes.map(criarParede);
  const paredePorId = new Map(paredes.map((p) => [p.id, p]));
  const espMax = paredes.reduce((m, p) => Math.max(m, p.espessura), 0);

  const aberturasSemParede = [];
  const aberturas = [];
  for (const a of layout.aberturas) {
    const parede = paredePorId.get(a.parede);
    if (!parede) {
      aberturasSemParede.push(a);
      continue;
    }
    const lo = a.ao_longo - a.largura / 2;
    const hi = a.ao_longo + a.largura / 2;
    const [cx, cy] = pontoNaParede(parede, a.ao_longo);
    aberturas.push({
      ...a,
      parede,
      pavimento: parede.pavimento,
      lo,
      hi,
      centro: [cx, cy],
      ehPorta: TIPOS_PORTA.includes(a.tipo),
      ehVidro: TIPOS_VIDRO.includes(a.tipo),
    });
  }

  const lb = b.lote ?? {};
  const rec = lb.recuos ?? {};
  const lote = {
    largura: lb.largura,
    profundidade: lb.profundidade,
    rua: lb.rua ?? 'S',
    norte_graus: lb.norte_graus ?? 0,
    recuos: {
      frente: rec.frente ?? valorOu(regras, 'lote.recuo_frente', 0),
      fundos: rec.fundos ?? valorOu(regras, 'lote.recuo_fundos', 1.5),
      laterais: rec.laterais ?? valorOu(regras, 'lote.recuo_laterais', 0),
    },
  };

  const ctx = {
    layout, brief: b, regras, pavimentos, comodos, comodoPorId, paredes, paredePorId, espMax,
    aberturas, aberturasSemParede, lote,
    briefComodo: new Map((b.comodos ?? []).map((c) => [c.id, c])),
    _orientacao: new Map(),
    _arcos: new Map(),
    _janelasPorComodo: null,
  };
  return ctx;
}

export const comodosDoPavimento = (ctx, pav) => ctx.comodos.filter((c) => c.pavimento === pav);

/** Aberturas de uma parede, em ordem do layout. */
export const aberturasDaParede = (ctx, wid) => ctx.aberturas.filter((a) => a.parede.id === wid);

/**
 * Cômodo do pavimento colado a uma face da parede no ponto `p`.
 * sinal +1 = lado de coordenadas maiores (norte/leste), -1 = menores. Devolve { comodo, dist } ou null.
 */
export function comodoNoLado(ctx, w, p, sinal) {
  let melhor = null;
  for (const c of ctx.comodos) {
    if (c.pavimento !== w.pavimento) continue;
    const r = c.ret;
    const ok = w.horizontal
      ? (sinal > 0 ? r.y0 >= w.linha - TOL : r.y1 <= w.linha + TOL)
      : (sinal > 0 ? r.x0 >= w.linha - TOL : r.x1 <= w.linha + TOL);
    if (!ok) continue;
    const d = distPontoRet(p[0], p[1], r);
    if (d > w.espessura + TOL) continue;
    if (!melhor || d < melhor.dist - TOL) melhor = { comodo: c, dist: d };
  }
  return melhor;
}

/** Cômodo ao qual uma janela (ou abertura em parede externa) pertence. */
export function comodoDaAbertura(ctx, ab) {
  const mais = comodoNoLado(ctx, ab.parede, ab.centro, 1);
  const menos = comodoNoLado(ctx, ab.parede, ab.centro, -1);
  if (mais && (!menos || mais.dist <= menos.dist + TOL)) return mais.comodo;
  return menos ? menos.comodo : null;
}

/** Ids dos cômodos ligados por uma porta: usa `liga`; senão deduz pela geometria ('externo' sem cômodo). */
export function comodosDaPorta(ctx, ab) {
  if (Array.isArray(ab.liga) && ab.liga.length >= 2) return [ab.liga[0], ab.liga[1]];
  const a = comodoNoLado(ctx, ab.parede, ab.centro, -1);
  const b = comodoNoLado(ctx, ab.parede, ab.centro, 1);
  return [a ? a.comodo.id : 'externo', b ? b.comodo.id : 'externo'];
}

/** Orientação real (compasso) da face externa de uma parede externa, considerando norte_graus. */
export function orientacaoReal(ctx, w) {
  if (w.papel !== 'externa') return null;
  if (ctx._orientacao.has(w.id)) return ctx._orientacao.get(w.id);
  const m = pontoNaParede(w, w.comprimento / 2);
  const n = w.horizontal ? [0, 1] : [1, 0];
  const sonda = w.espessura / 2 + TOL;
  const dist = (s) => {
    const px = m[0] + n[0] * s * sonda;
    const py = m[1] + n[1] * s * sonda;
    let d = Infinity;
    for (const c of ctx.comodos) if (c.pavimento === w.pavimento) d = Math.min(d, distPontoRet(px, py, c.ret));
    return d;
  };
  const dMais = dist(1);
  const dMenos = dist(-1);
  let res = w.orientacao ?? null;
  if (Number.isFinite(dMais) && Number.isFinite(dMenos) && Math.abs(dMais - dMenos) > TOL) {
    const s = dMais > dMenos ? 1 : -1; // lado externo = o mais distante dos cômodos
    const graus = (Math.atan2(n[0] * s, n[1] * s) * 180) / Math.PI;
    const rel = (((graus - ctx.lote.norte_graus) % 360) + 360) % 360;
    res = FACES[Math.round(rel / 90) % 4];
  }
  ctx._orientacao.set(w.id, res);
  return res;
}

/** Janelas/portas de vidro em paredes externas agrupadas por cômodo (id -> aberturas). */
export function vidrosPorComodo(ctx) {
  if (ctx._janelasPorComodo) return ctx._janelasPorComodo;
  const mapa = new Map();
  for (const a of ctx.aberturas) {
    if (!a.ehVidro || a.parede.papel !== 'externa') continue;
    const c = comodoDaAbertura(ctx, a);
    if (!c) continue;
    if (!mapa.has(c.id)) mapa.set(c.id, []);
    mapa.get(c.id).push(a);
  }
  ctx._janelasPorComodo = mapa;
  return mapa;
}

/** Polígono do arco de giro de uma porta (quarto de disco na face do lado em que abre), ou null. */
export function arcoDaPorta(ctx, ab) {
  if (ctx._arcos.has(ab.id)) return ctx._arcos.get(ab.id);
  let poly = null;
  const sala = ab.abre_para ? ctx.comodoPorId.get(ab.abre_para) : null;
  if (ab.ehPorta && sala && (ab.dobradica === 'a' || ab.dobradica === 'b')) {
    const w = ab.parede;
    const sinal = Math.sign((w.horizontal ? sala.cy : sala.cx) - w.linha);
    if (sinal !== 0) {
      const n = w.horizontal ? [0, sinal] : [sinal, 0];
      const th = ab.dobradica === 'a' ? ab.lo : ab.hi;
      const dsin = ab.dobradica === 'a' ? 1 : -1;
      const [px, py] = pontoNaParede(w, th);
      const base = [px + n[0] * (w.espessura / 2), py + n[1] * (w.espessura / 2)];
      poly = setorCircular(base, [w.u[0] * dsin, w.u[1] * dsin], n, ab.largura);
    }
  }
  ctx._arcos.set(ab.id, poly);
  return poly;
}

/** Retângulo do vão de uma abertura na parede. */
export const retDoVao = (ab) => retTrecho(ab.parede, ab.lo, ab.hi);

/** Polígono do vão (para SAT). */
export const poligonoDoVao = (ab) => poligonoRet(retDoVao(ab));
