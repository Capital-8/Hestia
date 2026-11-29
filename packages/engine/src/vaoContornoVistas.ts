/**
 * Vão com contorno (`OpeningShape`) nas vistas 2D: o furo da parede no corte (faixas e hachura), o vão do corte e da elevação
 * com o perfil real, o furo da face na elevação e o símbolo de planta em DXF. Só age sobre os vãos que vão por contorno
 * (`ResolvedWall.furosContorno`); vão retangular ou sem cliente não passa por aqui e sai como antes.
 *
 * Duas direções de corte (docs/estudo-esquadrias/29): o plano PERPENDICULAR à parede (corte transversal: o perfil é
 * `verticalCutProfile` na posição da linha) e o plano PARALELO à parede (elevação: o contorno inteiro, `elevationOutline`).
 * Plano oblíquo fica de fora: o vão sai como antes (retângulo, sem furo de contorno).
 */
import { difference, type MultiPolygon, type OpeningSymbolStroke, type Ring, type Vec2 } from '@hestia/geom';
import { outlineSegments, type Id, type OpeningSegment } from '@hestia/model';
import { outline, type OPt } from '@hestia/model/src/openingShape.ts';
import { fuseBands } from './bandFuse.ts';
import type { FuroContornoDaParede, LayerBand, OpeningGeometry } from './types.ts';
import { bandasRetangulares } from './furoContornoParede.ts';
import { openingPlanSymbolPaths, verticalCutProfile } from './openingShapeViews.ts';
import { tiltPlanMap, type PlanMap } from './wallTiltPlan.ts';
import { arcFromSagitta, arcPointAt, type Arc } from '@hestia/geom';
import { openingTiltGeom } from './openingTilt.ts';

const EPS = 1e-9;
/** Tolerância de paralelismo/perpendicularidade entre a linha de corte e o eixo do vão (cosseno). */
const COS_TOL = 1e-6;

/** Segmento do corte ou da elevação, em (t, z) da vista; `bulge` como em `OpeningSegment` (já com o sentido da vista). */
export interface SecaoSegmento {
  a: Vec2;
  b: Vec2;
  bulge: number;
}

/** Vão com contorno visto no corte ou na elevação: polígonos visíveis e os mesmos anéis em segmentos (para o DXF). */
export interface ContornoDoVaoSecao {
  polygons: MultiPolygon;
  aneis: SecaoSegmento[][];
}

/** Linha de corte: origem `a` e direção unitária `d` (a de `sectionFrame`). */
export interface LinhaDeCorte {
  a: Vec2;
  d: Vec2;
}

/** Vão de contorno da parede, com a cota absoluta da soleira (`rw.baseZ + g.sill`). */
export interface VaoDeContorno {
  g: OpeningGeometry & { forma: NonNullable<OpeningGeometry['forma']> };
  sillAbs: number;
  /** Cosseno da inclinação numa parede inclinada reta (1 na vertical): o contorno aparece comprimido em z na vista (h·cosθ). */
  fatorZ?: number;
}

/** Vãos de contorno de uma parede resolvida (vazio quando nenhum vão vai por contorno: o caso de sempre). */
export function vaosDeContornoDaParede(rw: { baseZ: number; tilt?: number; sag?: number; furosContorno?: FuroContornoDaParede[] }): VaoDeContorno[] {
  const fatorZ = rw.tilt ? Math.cos((rw.tilt * Math.PI) / 180) : 1;
  return (rw.furosContorno ?? []).flatMap((f): VaoDeContorno[] => (f.g.forma ? [{ g: { ...f.g, forma: f.g.forma }, sillAbs: rw.baseZ + f.g.sill, fatorZ }] : []));
}

/** Contorno do vão no plano da vista (z = cota absoluta, comprimido por `fatorZ`), em pontos tesselados. */
function contornoNoPlano(v: VaoDeContorno): OPt[] {
  const f = v.fatorZ ?? 1;
  return outline(v.g.forma).map(([x, z]): OPt => [x, v.sillAbs + z * f]);
}

/** Direção do corte em relação ao eixo do vão: 'corte' (perpendicular), 'elevacao' (paralelo) ou `null` (oblíquo, fora). */
function modoDoVao(v: VaoDeContorno, d: Vec2): 'corte' | 'elevacao' | null {
  const g = v.g;
  const c = Math.abs(d.x * g.u.x + d.y * g.u.y);
  if (c < COS_TOL) return 'corte';
  if (c > 1 - COS_TOL) return 'elevacao';
  // Parede curva: a elevação é paralela à corda (não ao eixo local do vão, que gira com o arco); o contorno é projetado no arco.
  if (g.curve && Math.abs(d.x * corda(g.curve.arc).x + d.y * corda(g.curve.arc).y) > 1 - COS_TOL) return 'elevacao';
  // Plano oblíquo ao eixo do vão: fica de fora (retângulo, como sempre; convenção de docs/estudo-esquadrias/29 e 33).
  return null;
}

/** Direção unitária da corda do arco (do início ao fim do eixo). */
export function corda(arc: Arc): Vec2 {
  const p0 = arcPointAt(arc, 0, 0);
  const p1 = arcPointAt(arc, arc.length, 0);
  const L = Math.hypot(p1.x - p0.x, p1.y - p0.y) || 1;
  return { x: (p1.x - p0.x) / L, y: (p1.y - p0.y) / L };
}

/**
 * Vãos de parede CURVA que o corte/elevação não atende por contorno (linha oblíqua ao eixo do vão no centro, docs/estudo-esquadrias/33
 * §4): a vista os fura com o retângulo de sempre (`bandasRetangulares`), para a parede curva não aparecer maciça no vão.
 */
export const vaosCurvosSemContornoNaVista = (vaos: readonly VaoDeContorno[], linha: LinhaDeCorte): OpeningGeometry[] =>
  vaos.filter((v) => v.g.curve && modoDoVao(v, linha.d) === null).map((v) => v.g);

/** As faixas de uma camada para a vista: com o furo retangular nos vãos curvos que a linha não atende por contorno (senão, as mesmas). */
export function faixasNaVista(faixas: LayerBand[], vaos: readonly VaoDeContorno[], linha: LinhaDeCorte): LayerBand[] {
  const curvos = vaosCurvosSemContornoNaVista(vaos, linha);
  return curvos.length > 0 ? fuseBands(bandasRetangulares(faixas, curvos)) : faixas;
}

/**
 * Geometria vertical do vão na seção: `z0` (soleira absoluta), `zTop` (topo: `h·cosθ` na inclinada), recuo do caixilho em
 * profundidade (`shiftDepth`) e as projeções de `d` em `u` (`du`) e em `n` (`dn`). Parede inclinada (F2.8): 'inclinado' ocupa
 * h·cosθ na vertical e o plano do caixilho desloca (s + h·cosθ/2)·tanθ ao longo de n; 'vertical' fica a prumo, ancorado na face.
 */
export function geometriaDoVaoNaSecao(rw: { baseZ: number; tilt?: number }, g: OpeningGeometry, d: Vec2, n: Vec2): { z0: number; zTop: number; shiftDepth: number; du: number; dn: number } {
  const z0 = rw.baseZ + g.sill;
  const tg = rw.tilt ? openingTiltGeom({ plane: g.tiltPlane ?? 'vertical', theta: (rw.tilt * Math.PI) / 180, t: g.thickness, w: g.width, h: g.height, s: g.sill }) : undefined;
  return {
    z0,
    zTop: tg ? rw.baseZ + tg.topZ : z0 + g.height,
    shiftDepth: tg && g.tiltPlane ? tg.frameShift * (g.n.x * n.x + g.n.y * n.y) : 0,
    du: d.x * g.u.x + d.y * g.u.y,
    dn: d.x * g.n.x + d.y * g.n.y,
  };
}

/** Posição do corte no eixo do vão (m, a partir do centro): é o `along` do perfil. */
const cortePelaLinha = (g: OpeningGeometry, linha: LinhaDeCorte): number => (linha.a.x - g.center.x) * g.u.x + (linha.a.y - g.center.y) * g.u.y;

/** Contorno do vão na vista da elevação: `t = t_centro + sinal(d·u)·x`, `z = soleira + z` (comprimido na inclinada). */
function pontosDaElevacao(v: VaoDeContorno, linha: LinhaDeCorte): Vec2[] {
  const arco = v.g.curve;
  // Parede curva: cada ponto do contorno (x = comprimento de eixo a partir do centro) vai ao arco e é projetado na direção da linha.
  if (arco) return contornoNoPlano(v).map(([x, z]): Vec2 => {
    const p = arcPointAt(arco.arc, v.g.offset + x, arco.sMid);
    return { x: (p.x - linha.a.x) * linha.d.x + (p.y - linha.a.y) * linha.d.y, y: z };
  });
  const sgn = v.g.u.x * linha.d.x + v.g.u.y * linha.d.y >= 0 ? 1 : -1;
  const tc = (v.g.center.x - linha.a.x) * linha.d.x + (v.g.center.y - linha.a.y) * linha.d.y;
  return contornoNoPlano(v).map(([x, z]): Vec2 => ({ x: tc + sgn * x, y: z }));
}

/** Segmentos do contorno na elevação (com `bulge`, para o DXF): mesma transformação de `pontosDaElevacao`. Inclinada: tesselado. */
function segmentosDaElevacao(v: VaoDeContorno, linha: LinhaDeCorte): SecaoSegmento[] {
  const sgn = v.g.u.x * linha.d.x + v.g.u.y * linha.d.y >= 0 ? 1 : -1;
  if ((v.fatorZ ?? 1) !== 1 || v.g.curve) {
    const pts = pontosDaElevacao(v, linha);
    return pts.map((p, i): SecaoSegmento => ({ a: p, b: pts[(i + 1) % pts.length]!, bulge: 0 }));
  }
  const tc = (v.g.center.x - linha.a.x) * linha.d.x + (v.g.center.y - linha.a.y) * linha.d.y;
  const map = (p: readonly [number, number]): Vec2 => ({ x: tc + sgn * p[0], y: v.sillAbs + p[1] });
  return outlineSegments(v.g.forma).map((s: OpeningSegment): SecaoSegmento => ({ a: map(s.a), b: map(s.b), bulge: sgn < 0 ? -s.bulge : s.bulge }));
}

/** Retângulo (t0..t1 x z0..z1) no formato de `rect` de sectionGeom. */
function rectRing(t0: number, t1: number, z0: number, z1: number): Ring {
  return [
    { x: t0, y: z0 },
    { x: t1, y: z0 },
    { x: t1, y: z1 },
    { x: t0, y: z1 },
  ];
}

/** Intervalos de z (cota absoluta) em que o plano de corte perpendicular atravessa cada vão de contorno. */
export function vaziosDoCorte(vaos: readonly VaoDeContorno[], linha: LinhaDeCorte): [number, number][] {
  return vaos.flatMap(({ g, sillAbs }): [number, number][] => (modoDoVao({ g, sillAbs, fatorZ: 1 }, linha.d) === 'corte' ? verticalCutProfile(g.forma, { along: 0, sill: sillAbs }, cortePelaLinha(g, linha)) : []));
}

/** Subtrai intervalos de z de uma faixa [z0, z1]: os pedaços que sobram (sem os de largura nula). */
export function faixasSemVazio(z0: number, z1: number, vazios: readonly [number, number][]): [number, number][] {
  let cur: [number, number][] = [[z0, z1]];
  for (const [a, b] of vazios) {
    cur = cur.flatMap(([p, q]): [number, number][] => {
      if (b <= p || a >= q) return [[p, q]];
      const out: [number, number][] = [];
      if (a > p) out.push([p, a]);
      if (b < q) out.push([b, q]);
      return out;
    });
  }
  return cur.filter(([p, q]) => q - p > EPS);
}

/**
 * Furo do vão na face da parede vista além do plano (`beyond`), no intervalo de `t` do item: o perfil (corte) como retângulos
 * até as bordas do item, ou o contorno inteiro (elevação). Vazio quando a parede não tem vão de contorno nessa direção.
 */
export function vazioDoVaoNaVista(vaos: readonly VaoDeContorno[], linha: LinhaDeCorte, tMin: number, tMax: number): MultiPolygon {
  const out: MultiPolygon = [];
  for (const v of vaos) {
    const modo = modoDoVao(v, linha.d);
    if (modo === 'corte') {
      for (const [a, b] of verticalCutProfile(v.g.forma, { along: 0, sill: v.sillAbs }, cortePelaLinha(v.g, linha))) {
        out.push([rectRing(tMin - 1e-3, tMax + 1e-3, a, b)]);
      }
    } else if (modo === 'elevacao') {
      out.push([pontosDaElevacao(v, linha)]);
    }
  }
  return out;
}

/** Parede inclinada reta vista de perto: a planta premap (`tiltPlanMap`), o eixo da parede e a referência do cisalhamento. */
export interface MapaDoFuroInclinado {
  mapa: PlanMap;
  a: Vec2;
  u: Vec2;
  n: Vec2;
  /** Eixo do arco (parede curva inclinada): o ponto da premap é `arcPointAt(arc, x, s)`, e `s` é o raio desvio com o sinal de `k`. */
  arc?: Arc;
  baseZ: number;
  /** Faces da parede na premap (`sLo`, `sHi`) e o meio da espessura, referência do cisalhamento (FURO-INCLINADO §4). */
  sLo: number;
  sHi: number;
  sRef: number;
  /** Inclinação em radianos, com sinal (mesmo sinal do `tiltMap`). */
  theta: number;
}

/** Campos da parede resolvida que o mapa do furo usa. */
export interface ParedeDoMapa {
  a: Vec2;
  b: Vec2;
  u: Vec2;
  n: Vec2;
  baseZ: number;
  sLo: number;
  sHi: number;
  tilt?: number;
  sag?: number;
}

/** Mapa do furo de uma parede inclinada reta (sem junção). `rw` é a parede resolvida; `mapa` o mapa de planta da camada. */
export function mapaDoFuroInclinado(rw: ParedeDoMapa, mapa: PlanMap): MapaDoFuroInclinado {
  const arc = (rw.sag ? arcFromSagitta(rw.a, rw.b, rw.sag) : null) ?? undefined;
  return { mapa, a: rw.a, u: rw.u, n: rw.n, arc, baseZ: rw.baseZ, sLo: rw.sLo, sHi: rw.sHi, sRef: (rw.sLo + rw.sHi) / 2, theta: ((rw.tilt ?? 0) * Math.PI) / 180 };
}

/**
 * Furo perpendicular às faces (FURO-INCLINADO §4) na vista de corte: um paralelogramo por intervalo do perfil do vão no plano
 * perpendicular à parede. No plano premap a cota relativa é `z = soleira + z_c − (s − sRef)·sen θ` (o mesmo cisalhamento do
 * cortador do Rust), e o paralelogramo sai do mapa de planta com as cotas do mundo. Anéis em (t, z) da vista.
 */
export function furosInclinadosNaSecao(v: VaoDeContorno, linha: LinhaDeCorte, m: MapaDoFuroInclinado, sa: number, sb: number): Ring[] {
  const f = v.fatorZ ?? 1;
  const cut = cortePelaLinha(v.g, linha);
  // Ponto da premap a (x0, s): na reta, a + u·x0 + n·s; na curva, o arco a partir do início (x0 = comprimento de eixo do vão).
  const x0 = m.arc ? v.g.offset + cut : (linha.a.x - m.a.x) * m.u.x + (linha.a.y - m.a.y) * m.u.y;
  const sn = Math.sin(m.theta);
  // Vão no piso (soleira 0): a base fica horizontal e o cisalhamento cresce até o topo (rampa do cortador, `z/H`).
  const zmax = Math.max(...outline(v.g.forma).map(([, z]) => z)) * f;
  const rampa = Math.abs(v.g.sill) < 1e-6 && zmax > 1e-9;
  const aneis: Ring[] = [];
  for (const [za, zb] of verticalCutProfile(v.g.forma, { along: 0, sill: 0 }, cut)) {
    const pt = (s: number, z: number): Vec2 => {
      const dz = z - (s - m.sRef) * sn * (rampa ? (z - v.g.sill) / zmax : 1);
      // Curva inclinada: o ângulo do furo é x0/R_z(z) (largura tangencial constante, FURO-INCLINADO §8), com z a cota do pré-mapa.
      const P = m.arc ? arcPointAt(m.arc, (x0 * m.arc.radius) / (m.arc.radius + m.arc.k * dz * Math.tan(m.theta)), s) : { x: m.a.x + m.u.x * x0 + m.n.x * s, y: m.a.y + m.u.y * x0 + m.n.y * s };
      const [x, y] = m.mapa(P.x, P.y, dz);
      return { x: (x - linha.a.x) * linha.d.x + (y - linha.a.y) * linha.d.y, y: m.baseZ + dz };
    };
    const lo = v.g.sill + za * f;
    const hi = v.g.sill + zb * f;
    aneis.push([pt(sa, lo), pt(sa, hi), pt(sb, hi), pt(sb, lo)]);
  }
  return aneis;
}

/** Faixa de s (espessura na premap) de um polígono de planta da faixa: a referência do furo por camada. */
export function intervaloS(poly: MultiPolygon, m: { a: Vec2; n: Vec2; b?: Vec2; sag?: number }): [number, number] {
  const arc = (m.sag ? arcFromSagitta(m.a, m.b!, m.sag) : null) ?? undefined;
  const ss = poly.flatMap((pl) => pl.flatMap((r) => r.map((p) => (arc ? arc.k * (Math.hypot(p.x - arc.center.x, p.y - arc.center.y) - arc.radius) : (p.x - m.a.x) * m.n.x + (p.y - m.a.y) * m.n.y))));
  return [Math.min(...ss), Math.max(...ss)];
}

/**
 * Face além do plano (`beyond`) de uma faixa inclinada reta sem o furo do vão: o paralelogramo do corte perpendicular ou o
 * contorno comprimido da elevação. Sem vão de contorno inclinado, devolve a face como está.
 */
export function faceComFuros(poligonos: MultiPolygon, vaos: readonly VaoDeContorno[], linha: LinhaDeCorte, m: MapaDoFuroInclinado, s: [number, number]): MultiPolygon {
  const furos: MultiPolygon = vaos.flatMap((v): MultiPolygon => {
    if ((v.fatorZ ?? 1) === 1) return [];
    const modo = modoDoVao(v, linha.d);
    if (modo === 'corte') return furosInclinadosNaSecao(v, linha, m, s[0], s[1]).map((r): Ring[] => [r]);
    return modo === 'elevacao' ? [[pontosDaElevacao(v, linha)]] : [];
  });
  return furos.length ? difference(poligonos, furos) : poligonos;
}

/**
 * Cortes de UMA faixa inclinada (anéis em (t, z), `tiltBandCut`) com os furos dos vãos de contorno subtraídos: a parede
 * aparece aberta exatamente onde o prisma perpendicular atravessa o plano. Sem vão de contorno, devolve os anéis como estão.
 */
export function recortaFurosInclinados(aneis: Ring[], vaos: readonly VaoDeContorno[], linha: LinhaDeCorte, m: MapaDoFuroInclinado, sa: number, sb: number): MultiPolygon {
  const furos: MultiPolygon = vaos.flatMap((v): MultiPolygon => (modoDoVao(v, linha.d) === 'corte' && (v.fatorZ ?? 1) !== 1 ? furosInclinadosNaSecao(v, linha, m, sa, sb).map((r): Ring[] => [r]) : []));
  return aneis.flatMap((r): MultiPolygon => (furos.length ? difference([[r]], furos) : [[r]]));
}

/**
 * Vão de contorno no corte ou na elevação: os polígonos visíveis e os anéis em segmentos. No corte perpendicular, um retângulo
 * por intervalo do perfil (largura `t0..t1`, a espessura do vão); na parede inclinada reta, o paralelogramo do furo perpendicular
 * às faces (com `m`). Na elevação, o contorno inteiro (comprimido em z na inclinada). `null` quando o vão não é de contorno nessa
 * direção (oblíquo): o chamador usa o retângulo de sempre.
 */
export function contornoDoVaoNaSecao(v: VaoDeContorno, linha: LinhaDeCorte, t0: number, t1: number, m?: MapaDoFuroInclinado): ContornoDoVaoSecao | null {
  const modo = modoDoVao(v, linha.d);
  if (modo === 'corte' && (v.fatorZ ?? 1) !== 1) {
    if (!m) return null;
    const aneis = furosInclinadosNaSecao(v, linha, m, m.sLo, m.sHi);
    return { polygons: aneis.map((r): Ring[] => [r]), aneis: aneis.map((r): SecaoSegmento[] => r.map((q, i): SecaoSegmento => ({ a: q, b: r[(i + 1) % r.length]!, bulge: 0 }))) };
  }
  if (modo === 'corte') {
    const perfil = verticalCutProfile(v.g.forma, { along: 0, sill: v.sillAbs }, cortePelaLinha(v.g, linha));
    return {
      polygons: perfil.map(([a, b]): Ring[] => [rectRing(t0, t1, a, b)]),
      aneis: perfil.map(([a, b]): SecaoSegmento[] => {
        const p: Vec2[] = [
          { x: t0, y: a },
          { x: t1, y: a },
          { x: t1, y: b },
          { x: t0, y: b },
        ];
        return p.map((q, i): SecaoSegmento => ({ a: q, b: p[(i + 1) % p.length]!, bulge: 0 }));
      }),
    };
  }
  if (modo === 'elevacao') {
    return { polygons: [[pontosDaElevacao(v, linha)]], aneis: [segmentosDaElevacao(v, linha)] };
  }
  return null;
}

/** Contorno do vão `openingId` no corte ou na elevação, se a parede o tem de contorno; `null` (retângulo, oblíquo) senão. */
export function contornoDoOpeningNaSecao(vaos: readonly VaoDeContorno[], openingId: Id, linha: LinhaDeCorte, t0: number, t1: number, rw?: ParedeDoMapa): ContornoDoVaoSecao | null {
  const v = vaos.find((x) => x.g.openingId === openingId);
  if (!v) return null;
  // Furo perpendicular na inclinada: o paralelogramo cobre a espessura inteira da parede (a faixa de cada camada sai em `recortaFurosInclinados`).
  const m = rw && (v.fatorZ ?? 1) !== 1 ? mapaDoFuroInclinado(rw, tiltPlanMap({ a: rw.a, b: rw.b, n: rw.n, sag: rw.sag }, rw.tilt ?? 0)) : undefined;
  return contornoDoVaoNaSecao(v, linha, t0, t1, m);
}

/**
 * Símbolo de planta do vão com contorno, folha zero: o `openingPlanSymbolPaths` com os traços de caixilho na meia-largura real
 * da cota `cutAbs` (cota absoluta). `null` sem forma ou com folha (o símbolo do modelo segue, fase 3).
 */
export function simboloPlantaDoContorno(g: OpeningGeometry, baseZ: number, cutAbs: number, fatorZ = 1): OpeningSymbolStroke[] | null {
  if (!g.forma || g.leaves !== 0) return null;
  const sill = baseZ + g.sill;
  // Parede inclinada: a cota do corte é lida no contorno comprimido por `fatorZ` (cosseno), como em `furoDePlanta`.
  return openingPlanSymbolPaths(
    { kind: g.kind, center: g.center, u: g.u, n: g.n, width: g.forma.width, thickness: g.thickness, sHi: g.sHi, sLo: g.sLo, leaves: g.leaves, plan: g.plan, flipHand: g.flipHand, flipFacing: g.flipFacing },
    g.forma,
    { along: g.offset, sill },
    sill + (cutAbs - sill) / fatorZ,
  );
}

/** Identificadores dos vãos que vão por contorno nesta parede. */
export function idsDeContorno(rw: { furosContorno?: FuroContornoDaParede[] }): Set<Id> {
  return new Set((rw.furosContorno ?? []).map((f) => f.g.openingId));
}
