import { beamPolygon, findBeamType, isBeam, normalizarGrausDirecao } from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import { extensao, type GrupoBarras } from './baseElemento.ts';
import { ESTILO_DESENHO_DETALHAMENTO, textoEspacamento } from './estilo.ts';
import { Pincel } from './pincel.ts';
import { tx } from './textos.ts';
import { direcaoDoGrupo, malhasPorDirecao } from './sapataContexto.ts';
import type { ContextoLaje } from './laje.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;

/** Giro do desenho para a direção `graus` (em [0, 180)): o menor que põe as barras na horizontal e na vertical. */
export function giroDoDesenho(graus: number): number {
  return graus > 135 ? graus - 180 : graus > 45 ? graus - 90 : graus;
}

/** Ângulo real (graus do projeto) das barras que correm no eixo `dir` do quadro girado `giro`. */
export function grausDaDirecaoNoDesenho(giro: number, dir: 'u' | 'v'): number {
  return normalizarGrausDirecao(giro + (dir === 'v' ? 90 : 0));
}

const textoAngulo = (graus: number, lang: ContextoLaje['base']['lang']): string => `${textoEspacamento(graus, lang)}°`;

/** Rótulo da direção real das barras no desenho: eixo X/Y nos múltiplos de 90° e o ângulo no intermediário. */
export function rotuloDirecaoDaLaje(lang: ContextoLaje['base']['lang'], giro: number, dir: 'u' | 'v'): string {
  const graus = grausDaDirecaoNoDesenho(giro, dir);
  if (graus === 0) return tx(lang, 'direcaoX');
  if (graus === 90) return tx(lang, 'direcaoY');
  return `${tx(lang, 'direcao')} ${textoAngulo(graus, lang)}`;
}

/** Abreviatura da direção real das barras para as chamadas do corte: X, Y ou o ângulo. */
export function abreviacaoDirecaoDaLaje(giro: number, dir: 'u' | 'v', lang: ContextoLaje['base']['lang']): string {
  const graus = grausDaDirecaoNoDesenho(giro, dir);
  if (graus === 0) return 'X';
  if (graus === 90) return 'Y';
  return textoAngulo(graus, lang);
}

export const faceDe = (g: GrupoBarras): 'sup' | 'inf' => {
  const b = g.barras[0]!;
  return b.barra.face === 'superior' ? 'sup' : b.barra.face === 'inferior' ? 'inf' : b.pts.reduce((a, q) => a + q.z, 0) / b.pts.length > 0.06 ? 'sup' : 'inf';
};

export type EixoCorte = 'u' | 'v';

export interface PlanoCorte {
  letra: 'A' | 'B';
  eixo: EixoCorte;
  cruz: EixoCorte;
  /** Coordenada do plano no eixo perpendicular (v para o corte A, u para o corte B). */
  posicao: number;
  /** Trechos do plano dentro do contorno da laje (vazios e furos fora). */
  intervalos: Array<[number, number]>;
  min: number;
  max: number;
}

interface PlanoCorteAvaliado {
  cruzando: number;
  grupos: number;
  dist: number;
  intervalos: Array<[number, number]>;
}

const CORTES_LAJE = new WeakMap<ContextoLaje, { A: PlanoCorte; B: PlanoCorte }>();

/** Variação aceita (m) para uma barra coincidir com o plano do corte. */
export const TOL_CORTE_M = 1e-4;

const outroEixo = (e: EixoCorte): EixoCorte => (e === 'u' ? 'v' : 'u');

function aneisLocais(c: ContextoLaje): Vec2[][] {
  return [c.contorno, ...(c.slab.holes ?? []).map((h) => h.map((q) => c.local(q)))];
}

function dentroDosAneis(q: Vec2, aneis: readonly Vec2[][]): boolean {
  let dentro = false;
  for (const anel of aneis) {
    for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
      const a = anel[i]!;
      const b = anel[j]!;
      if ((a.y > q.y) !== (b.y > q.y) && q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y || 1e-12) + a.x) dentro = !dentro;
    }
  }
  return dentro;
}

function areaECentro(anel: readonly Vec2[]): { area: number; cx: number; cy: number } | null {
  let a = 0;
  let sx = 0;
  let sy = 0;
  for (let i = 0; i < anel.length; i++) {
    const p = anel[i]!;
    const q = anel[(i + 1) % anel.length]!;
    const cr = p.x * q.y - q.x * p.y;
    a += cr;
    sx += (p.x + q.x) * cr;
    sy += (p.y + q.y) * cr;
  }
  const areaAssinada = a / 2;
  if (Math.abs(areaAssinada) < 1e-9) return null;
  return { area: Math.abs(areaAssinada), cx: sx / (6 * areaAssinada), cy: sy / (6 * areaAssinada) };
}

/** Centro da área do pano (contorno menos furos): a posição preferida quando o corte atravessa o mesmo número de barras. */
function centroDoPano(c: ContextoLaje): Vec2 {
  const aneis = aneisLocais(c);
  let area = 0;
  let sx = 0;
  let sy = 0;
  aneis.forEach((anel, i) => {
    const info = areaECentro(anel);
    if (!info) return;
    const sinal = i === 0 ? 1 : -1;
    area += sinal * info.area;
    sx += sinal * info.area * info.cx;
    sy += sinal * info.area * info.cy;
  });
  if (Math.abs(area) > 1e-9) return { x: sx / area, y: sy / area };
  const xs = c.contorno.map((q) => q.x);
  const ys = c.contorno.map((q) => q.y);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
}

export function intervalosDaLinha(c: ContextoLaje, eixo: EixoCorte, pos: number): Array<[number, number]> {
  const aneis = aneisLocais(c);
  const cruz = outroEixo(eixo);
  const vals: number[] = [];
  for (const anel of aneis) {
    for (let i = 0; i < anel.length; i++) {
      const a = anel[i]!;
      const b = anel[(i + 1) % anel.length]!;
      const ca = cruz === 'u' ? a.x : a.y;
      const cb = cruz === 'u' ? b.x : b.y;
      if ((ca > pos) !== (cb > pos)) {
        const t = (pos - ca) / (cb - ca);
        const aa = eixo === 'u' ? a.x : a.y;
        const ab = eixo === 'u' ? b.x : b.y;
        vals.push(aa + (ab - aa) * t);
      }
    }
  }
  vals.sort((a, b) => a - b);
  const uniq: number[] = [];
  for (const v of vals) if (uniq.length === 0 || Math.abs(v - uniq[uniq.length - 1]!) > 1e-7) uniq.push(v);
  const out: Array<[number, number]> = [];
  for (let i = 0; i + 1 < uniq.length; i++) {
    const lo = uniq[i]!;
    const hi = uniq[i + 1]!;
    if (!(hi - lo > 1e-6)) continue;
    const mid = (lo + hi) / 2;
    const q = eixo === 'u' ? { x: mid, y: pos } : { x: pos, y: mid };
    if (dentroDosAneis(q, aneis)) out.push([lo, hi]);
  }
  return out;
}

/** O que cada pano tem de medir uma vez só por direção de corte, e não a cada posição candidata. */
interface MedidasDoCorte {
  /** Vigas paralelas ao plano: faixa através (lo, hi) e ao longo (aLo, aHi). */
  vigas: { lo: number; hi: number; aLo: number; aHi: number }[];
  /** Malhas com a direção e a extensão de cada barra ao longo do corte e através dele. */
  malhas: { dir: 'u' | 'v'; barras: { along: { min: number; max: number }; cruz: { min: number; max: number } }[] }[];
}

const MEDIDAS = new WeakMap<ContextoLaje, Partial<Record<EixoCorte, MedidasDoCorte>>>();

function medidasDoCorte(c: ContextoLaje, eixo: EixoCorte): MedidasDoCorte {
  let porEixo = MEDIDAS.get(c);
  if (!porEixo) MEDIDAS.set(c, (porEixo = {}));
  const pronta = porEixo[eixo];
  if (pronta) return pronta;
  const vigas: MedidasDoCorte['vigas'] = [];
  for (const e of Object.values(c.project.elements)) {
    if (!e || !isBeam(e) || e.levelId !== c.slab.levelId) continue;
    const dx = e.b.x - e.a.x;
    const dy = e.b.y - e.a.y;
    const comp = Math.hypot(dx, dy);
    if (!(comp > 1e-9)) continue;
    const alongPlano = eixo === 'u' ? Math.abs(dx) / comp : Math.abs(dy) / comp;
    if (alongPlano < 0.985) continue;
    const tipo = findBeamType(c.project, e.typeId);
    if (!(tipo.width > 0)) continue;
    const poly = beamPolygon(e, tipo).map((q) => c.local(q));
    const cru = poly.map((q) => (eixo === 'u' ? q.y : q.x));
    const alo = poly.map((q) => (eixo === 'u' ? q.x : q.y));
    vigas.push({ lo: Math.min(...cru), hi: Math.max(...cru), aLo: Math.min(...alo), aHi: Math.max(...alo) });
  }
  const cruz = outroEixo(eixo);
  const malhas = malhasPorDirecao(c.base.grupos).map((g) => ({
    dir: direcaoDoGrupo(g),
    barras: g.barras.map((b) => ({ along: extensao(b, eixo), cruz: extensao(b, cruz) })),
  }));
  return (porEixo[eixo] = { vigas, malhas });
}

/** O plano do corte coincide com o eixo de uma viga paralela a ele? */
export function posicaoEmVigaParalela(c: ContextoLaje, eixo: EixoCorte, s: number, intervalos: readonly [number, number][]): boolean {
  const alongMin = Math.min(...intervalos.map(([a]) => a));
  const alongMax = Math.max(...intervalos.map(([, b]) => b));
  return medidasDoCorte(c, eixo).vigas.some((v) => s >= v.lo - 1e-5 && s <= v.hi + 1e-5 && v.aHi > alongMin + 1e-4 && v.aLo < alongMax - 1e-4);
}

function candidatosDeCorte(c: ContextoLaje, eixo: EixoCorte): number[] {
  const cruz = outroEixo(eixo);
  const cands: number[] = [];
  const criticos: number[] = [];
  for (const anel of aneisLocais(c)) for (const q of anel) criticos.push(cruz === 'u' ? q.x : q.y);
  criticos.sort((a, b) => a - b);
  const uniq: number[] = [];
  for (const v of criticos) if (uniq.length === 0 || Math.abs(v - uniq[uniq.length - 1]!) > 1e-6) uniq.push(v);
  for (let i = 0; i + 1 < uniq.length; i++) if (uniq[i + 1]! - uniq[i]! > 1e-6) cands.push((uniq[i]! + uniq[i + 1]!) / 2);
  const centro = centroDoPano(c);
  cands.push(cruz === 'u' ? centro.x : centro.y);
  for (const g of malhasPorDirecao(c.base.grupos)) {
    if (direcaoDoGrupo(g) !== eixo) continue;
    for (const b of g.barras) {
      const e = extensao(b, cruz);
      cands.push((e.min + e.max) / 2);
    }
  }
  cands.sort((a, b) => a - b);
  const unicos: number[] = [];
  for (const s of cands) if (unicos.length === 0 || Math.abs(s - unicos[unicos.length - 1]!) > 1e-4) unicos.push(s);
  return unicos;
}

function avaliarCorte(c: ContextoLaje, eixo: EixoCorte, s: number, centroCruz: number): PlanoCorteAvaliado | null {
  const intervalos = intervalosDaLinha(c, eixo, s);
  if (intervalos.length === 0) return null;
  const comprimento = intervalos.reduce((a, [lo, hi]) => a + hi - lo, 0);
  if (!(comprimento > 1e-6)) return null;
  let cruzando = 0;
  let grupos = 0;
  for (const { dir, barras } of medidasDoCorte(c, eixo).malhas) {
    const estacoes = new Set<number>();
    let presente = false;
    for (const { along: eAlong, cruz: eCruz } of barras) {
      if (!intervalos.some(([lo, hi]) => eAlong.max >= lo - TOL_CORTE_M && eAlong.min <= hi + TOL_CORTE_M)) continue;
      if (dir === eixo) {
        if (eCruz.max - eCruz.min <= 5e-3 && Math.abs((eCruz.min + eCruz.max) / 2 - s) <= TOL_CORTE_M) presente = true;
      } else if (eCruz.min <= s + TOL_CORTE_M && eCruz.max >= s - TOL_CORTE_M) {
        presente = true;
        // Peças emendadas no mesmo eixo são uma linha de barra só: não contam nem desenham em dobro.
        estacoes.add(Math.round(((eAlong.min + eAlong.max) / 2) * 1000));
      }
    }
    if (presente) {
      grupos += 1;
      cruzando += estacoes.size;
    }
  }
  if (grupos === 0) return null;
  return { cruzando, grupos, dist: Math.abs(s - centroCruz), intervalos };
}

function escolherPlanoCorte(c: ContextoLaje, letra: 'A' | 'B', eixo: EixoCorte): PlanoCorte {
  const cruz = outroEixo(eixo);
  const centro = centroDoPano(c);
  const centroCruz = cruz === 'u' ? centro.x : centro.y;
  let melhor: { s: number; av: PlanoCorteAvaliado } | null = null;
  for (const s of candidatosDeCorte(c, eixo)) {
    const av = avaliarCorte(c, eixo, s, centroCruz);
    if (!av) continue;
    if (posicaoEmVigaParalela(c, eixo, s, av.intervalos)) continue;
    const melhorQue =
      !melhor ||
      av.cruzando > melhor.av.cruzando ||
      (av.cruzando === melhor.av.cruzando && av.grupos > melhor.av.grupos) ||
      (av.cruzando === melhor.av.cruzando &&
        av.grupos === melhor.av.grupos &&
        (av.dist < melhor.av.dist - 1e-9 || (Math.abs(av.dist - melhor.av.dist) <= 1e-9 && s < melhor.s)));
    if (melhorQue) melhor = { s, av };
  }
  let posicao = melhor?.s ?? centroCruz;
  let intervalos = melhor?.av.intervalos ?? intervalosDaLinha(c, eixo, posicao);
  if (intervalos.length === 0) {
    const xs = c.contorno.map((q) => q.x);
    const ys = c.contorno.map((q) => q.y);
    const alternativas = [centroCruz, cruz === 'v' ? (Math.min(...ys) + Math.max(...ys)) / 2 : (Math.min(...xs) + Math.max(...xs)) / 2];
    for (const s of alternativas) {
      const iv = intervalosDaLinha(c, eixo, s);
      if (iv.length > 0 && !posicaoEmVigaParalela(c, eixo, s, iv)) {
        posicao = s;
        intervalos = iv;
        break;
      }
    }
  }
  if (posicaoEmVigaParalela(c, eixo, posicao, intervalos)) {
    const xs = c.contorno.map((q) => q.x);
    const ys = c.contorno.map((q) => q.y);
    const lo = eixo === 'u' ? Math.min(...ys) : Math.min(...xs);
    const hi = eixo === 'u' ? Math.max(...ys) : Math.max(...xs);
    let achou = false;
    for (let k = 1; k < 40 && !achou; k++) {
      const s = lo + ((hi - lo) * k) / 41;
      const iv = intervalosDaLinha(c, eixo, s);
      if (iv.length > 0 && !posicaoEmVigaParalela(c, eixo, s, iv)) {
        posicao = s;
        intervalos = iv;
        achou = true;
      }
    }
  }
  if (intervalos.length === 0) intervalos = [[0, eixo === 'u' ? c.larguraU : c.larguraV]];
  const min = Math.min(...intervalos.map(([a]) => a));
  const max = Math.max(...intervalos.map(([, b]) => b));
  return { letra, eixo, cruz, posicao, intervalos, min, max };
}

export function cortesDaLaaje(c: ContextoLaje): { A: PlanoCorte; B: PlanoCorte } {
  let cortes = CORTES_LAJE.get(c);
  if (!cortes) {
    cortes = { A: escolherPlanoCorte(c, 'A', 'u'), B: escolherPlanoCorte(c, 'B', 'v') };
    CORTES_LAJE.set(c, cortes);
  }
  return cortes;
}

interface ExtremidadeCorte {
  base: Vec2;
  fora: Vec2;
  seta: Vec2;
  letra: 'A' | 'B';
}

function extremidadesDosCortes(c: ContextoLaje, p: Pincel): ExtremidadeCorte[] {
  const cortes = cortesDaLaaje(c);
  const out: ExtremidadeCorte[] = [];
  for (const plano of [cortes.A, cortes.B]) {
    const { letra, eixo, posicao, min, max } = plano;
    if (eixo === 'u') {
      out.push({ base: { x: min - p.m(1), y: posicao }, fora: { x: -1, y: 0 }, seta: { x: 0, y: 1 }, letra });
      out.push({ base: { x: max + p.m(1), y: posicao }, fora: { x: 1, y: 0 }, seta: { x: 0, y: 1 }, letra });
    } else {
      out.push({ base: { x: posicao, y: min - p.m(1) }, fora: { x: 0, y: -1 }, seta: { x: 1, y: 0 }, letra });
      out.push({ base: { x: posicao, y: max + p.m(1) }, fora: { x: 0, y: 1 }, seta: { x: 1, y: 0 }, letra });
    }
  }
  return out;
}

export function marcarLinhasDosCortes(c: ContextoLaje, p: Pincel): { a: Vec2; b: Vec2 }[] {
  const out: { a: Vec2; b: Vec2 }[] = [];
  const cortes = cortesDaLaaje(c);
  for (const plano of [cortes.A, cortes.B]) {
    const { eixo, posicao, min, max } = plano;
    const a = eixo === 'u' ? { x: min, y: posicao } : { x: posicao, y: min };
    const b = eixo === 'u' ? { x: max, y: posicao } : { x: posicao, y: max };
    p.seg('simbolo-corte', a, b, { mm: 0.18 });
    out.push({ a, b });
  }
  for (const e of extremidadesDosCortes(c, p)) {
    const L = p.m(E.simbolo.marcaCorteMm);
    const topo = { x: e.base.x + e.fora.x * L, y: e.base.y + e.fora.y * L };
    p.seg('simbolo-corte', e.base, topo);
    out.push({ a: e.base, b: topo });
    const ponta = { x: topo.x + e.seta.x * p.m(3.2), y: topo.y + e.seta.y * p.m(3.2) };
    p.seg('simbolo-corte', topo, ponta);
    out.push({ a: topo, b: ponta });
    const tip = { x: topo.x + e.seta.x * p.m(4.6), y: topo.y + e.seta.y * p.m(4.6) };
    p.seta(tip, e.seta, 'simbolo-corte');
    // Contorno da seta também é obstáculo para os textos.
    const t = p.m(E.simbolo.setaMm);
    const nx = -e.seta.y;
    const ny = e.seta.x;
    const base = { x: tip.x - e.seta.x * t, y: tip.y - e.seta.y * t };
    const q1 = { x: base.x + nx * t * 0.28, y: base.y + ny * t * 0.28 };
    const q2 = { x: base.x - nx * t * 0.28, y: base.y - ny * t * 0.28 };
    out.push({ a: tip, b: q1 }, { a: q1, b: q2 }, { a: q2, b: tip });
  }
  return out;
}

export function marcarLetrasDosCortes(c: ContextoLaje, p: Pincel): void {
  for (const e of extremidadesDosCortes(c, p)) {
    const L = p.m(E.simbolo.marcaCorteMm);
    const topo = { x: e.base.x + e.fora.x * L, y: e.base.y + e.fora.y * L };
    const ideal = {
      x: topo.x + e.seta.x * p.m(6.2) - (e.seta.x < 0 ? p.m(2) : 0),
      y: topo.y + e.seta.y * p.m(6.2) - p.m(E.texto.corpoMm * 0.37),
    };
    const passo = p.m(3.2);
    const cands: Vec2[] = [];
    for (const dFora of [0, 1, -1, 2, -2, 3, -3]) {
      for (const dSeta of [0, 1, -1, 2, -2]) {
        cands.push({
          x: ideal.x + e.fora.x * passo * dFora + e.seta.x * passo * dSeta,
          y: ideal.y + e.fora.y * passo * dFora + e.seta.y * passo * dSeta,
        });
      }
    }
    p.textoEmLugar(e.letra, cands);
  }
}

