/** Das faces da malha aos painéis: descarta o vazio e entrega à vizinha toda faixa que cabe dentro de uma viga. */
import { boxOf, difference, intersectLines, multiArea, ringArea, type MultiPolygon, type Vec2 } from '@hestia/geom';
import { beamStripPolygon } from './beam.ts';
import { anelParaMulti, cross, dist, distPontoPolilinha, dot, limparAnel, pontoDentro, sub } from './lajePaineisGeometria.ts';
import { aneisDoGrupo, montarMalha, type Malha } from './lajePaineisMalha.ts';
import { pontoViga, type VigaInfo } from './lajePaineisVigas.ts';
import type { Id } from './types.ts';

/** Coordenada sem o ruído das contas (micrômetro). */
export const limpo = (p: Vec2): Vec2 => ({ x: Math.round(p.x * 1e6) / 1e6, y: Math.round(p.y * 1e6) / 1e6 });

export function limparColineares(ring: readonly Vec2[]): Vec2[] {
  const r = limparAnel([...ring]);
  return r.filter((p, i) => {
    const d1 = sub(p, r[(i - 1 + r.length) % r.length]!);
    const d2 = sub(r[(i + 1) % r.length]!, p);
    return Math.abs(cross(d1, d2)) > 1e-6 * Math.hypot(d1.x, d1.y) * Math.hypot(d2.x, d2.y) || dot(d1, d2) < 0;
  });
}

interface Tira {
  anel: Vec2[];
  caixa: ReturnType<typeof boxOf>;
  area: number;
}

/** Tiras das vigas, alongadas meia largura nas pontas para cobrir o nó do encontro. */
function tirasDasVigas(vigas: readonly VigaInfo[]): Tira[] {
  return vigas.map((v) => {
    const beam = v.beam.sag ? v.beam : { ...v.beam, a: pontoViga(v, -v.halfWidth, 0), b: pontoViga(v, v.comp + v.halfWidth, 0) };
    const anel = beamStripPolygon(beam, v.o1, v.o2);
    return { anel, caixa: boxOf(anel), area: Math.abs(ringArea(anel)) };
  });
}

function cabeNasVigas(aneis: readonly Vec2[][], tiras: readonly Tira[], larga: number): boolean {
  // Recusa barata: uma face bem mais "grossa" (2·área/perímetro) que a viga mais larga nunca cabe nas tiras.
  const area = aneis.reduce((s, r) => s + ringArea(r), 0);
  const perimetro = aneis.reduce((s, r) => s + r.reduce((t, p, i) => t + dist(p, r[(i + 1) % r.length]!), 0), 0);
  if ((2 * area) / perimetro > 1.5 * larga) return false;
  const b = boxOf(aneis[0]!);
  const perto = tiras.filter((t) => t.caixa.minX < b.maxX && t.caixa.maxX > b.minX && t.caixa.minY < b.maxY && t.caixa.maxY > b.minY);
  if (perto.length === 0) return false;
  if (area > perto.reduce((s, t) => s + t.area, 0)) return false;
  const face: MultiPolygon = [aneis.map((r) => [...r])];
  return multiArea(difference(face, ...perto.map((t) => anelParaMulti(t.anel)))) < 1e-4;
}

function dentroDaLaje(m: Malha, f: number, laje: MultiPolygon): boolean {
  for (const h of m.externos[f]!) {
    const a = m.pts[m.de[h]!]!;
    const b = m.pts[m.para[h]!]!;
    const l = dist(a, b);
    const delta = Math.min(1e-5, l * 0.05);
    const amostra = { x: (a.x + b.x) / 2 - ((b.y - a.y) / l) * delta, y: (a.y + b.y) / 2 + ((b.x - a.x) / l) * delta };
    return pontoDentro(laje, amostra);
  }
  return false;
}

/** Prolonga as arestas de cada canto reentrante até o outro lado, quando é logo ali. */
function cortesNoReentrante(ring: readonly Vec2[], alcance: number, furos: readonly Vec2[]): Vec2[][] {
  const saida: Vec2[][] = [];
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const v = ring[i]!;
    const antes = ring[(i - 1 + n) % n]!;
    const depois = ring[(i + 1) % n]!;
    // O canto de um furo não separa nada: a faixa ao lado dele é do painel que o contorna.
    if (cross(sub(v, antes), sub(depois, v)) >= -1e-9 || furos.some((f) => dist(f, v) < 1e-5)) continue;
    for (const de of [antes, depois]) {
      const l = dist(v, de);
      const u = { x: (v.x - de.x) / l, y: (v.y - de.y) / l };
      let t = Infinity;
      for (let k = 0; k < n; k++) {
        const hit = intersectLines(v, u, ring[k]!, sub(ring[(k + 1) % n]!, ring[k]!));
        if (hit && hit.t > 1e-6 && hit.t < t && hit.u >= -1e-6 && hit.u <= 1 + 1e-6) t = hit.t;
      }
      if (t <= alcance) saida.push([v, { x: v.x + u.x * t, y: v.y + u.y * t }]);
    }
  }
  return saida;
}

export interface GruposDePainel {
  grupos: Array<{ ring: Vec2[]; holes: Vec2[][] }>;
  /** Vigas que de fato dividem ou apoiam algum painel. */
  usadas: Set<Id>;
  /** Eixos (só o trecho que entrou na malha) e meia largura, para classificar as bordas. */
  apoios: Array<{ vigaId: Id; pts: Vec2[]; meia: number }>;
}

export function gruposDePainel(
  laje: MultiPolygon,
  rings: readonly (readonly Vec2[])[],
  linhas: readonly (readonly Vec2[])[],
  vigas: readonly VigaInfo[],
  nos: readonly Vec2[][] = [],
  furos: readonly Vec2[] = [],
): GruposDePainel {
  const facesDe = (m: Malha): number[] => m.externos.map((_, f) => f).filter((f) => dentroDaLaje(m, f, laje));
  // Os nós das bordas em ângulo agudo passam das tiras: entram como mais uma faixa de viga.
  const tiras = [...tirasDasVigas(vigas), ...nos.map((anel) => ({ anel, caixa: boxOf(anel), area: Math.abs(ringArea(anel)) }))];
  const maior = vigas.reduce((s, v) => Math.max(s, v.halfWidth), 0);
  let m = montarMalha(rings, linhas);
  // Nos cantos reentrantes, cortes provisórios soltam a perna que cabe numa viga; o resto é reunido logo abaixo.
  const cortes = facesDe(m).flatMap((f) => aneisDoGrupo(m, new Set([f])).flatMap((r) => cortesNoReentrante(limparColineares(r), 4 * maior, furos)));
  if (cortes.length > 0) m = montarMalha(rings, [...linhas, ...cortes]);
  const faces = facesDe(m);
  const grupoDe = new Map<number, number>(faces.map((f) => [f, f]));
  const grupos = new Map<number, { faces: Set<number>; faixa: boolean }>(
    faces.map((f) => [f, { faces: new Set([f]), faixa: cabeNasVigas(aneisDoGrupo(m, new Set([f])), tiras, 2 * maior) }]),
  );
  const juntar = (de: number, em: number): void => {
    const origem = grupos.get(de)!;
    for (const f of origem.faces) {
      grupos.get(em)!.faces.add(f);
      grupoDe.set(f, em);
    }
    grupos.delete(de);
  };
  // Dois pedaços de verdade separados só por um corte provisório continuam um painel só.
  const noCorte = (p: Vec2): boolean =>
    cortes.some(([a, b]) => Math.abs(cross(sub(p, a!), sub(b!, a!))) < 1e-6 * dist(a!, b!) && dot(sub(p, a!), sub(p, b!)) <= 1e-9);
  for (let h = 0; h < m.de.length; h += 2) {
    const g1 = grupoDe.get(m.face[h]!);
    const g2 = grupoDe.get(m.face[h + 1]!);
    if (g1 === undefined || g2 === undefined || g1 === g2 || grupos.get(g1)!.faixa || grupos.get(g2)!.faixa) continue;
    const a = m.pts[m.de[h]!]!;
    const b = m.pts[m.para[h]!]!;
    const meio = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    if (noCorte(meio) && !linhas.some((l) => distPontoPolilinha(meio, l) < 1e-6)) juntar(g2, g1);
  }
  const vertices = (ids: ReadonlySet<number>): number =>
    aneisDoGrupo(m, ids).reduce((s, r) => s + limparColineares(r).length, 0);
  // Cada faixa vai para o painel com a maior divisa (no empate, o que fica com o contorno mais simples). A maior
  // divisa de todas primeiro: o quadradinho do nó só decide depois que as pernas já têm dono.
  // Vértices a mais que o vizinho ganha com a faixa. As faces de um grupo só aumentam: a contagem identifica a versão,
  // e o desempate não refaz a cada volta o contorno de grupos que não mudaram.
  const acrescimos = new Map<string, number>();
  const com = (de: number, em: number): number => {
    const [a, b] = [grupos.get(de)!.faces, grupos.get(em)!.faces];
    const chave = `${de}:${a.size}+${em}:${b.size}`;
    let n = acrescimos.get(chave);
    if (n === undefined) acrescimos.set(chave, (n = vertices(new Set([...a, ...b])) - vertices(b)));
    return n;
  };
  for (;;) {
    let melhor: { de: number; em: number; l: number } | null = null;
    for (const [id, g] of grupos) {
      if (!g.faixa) continue;
      const divisas = new Map<number, number>();
      for (const f of g.faces) {
        for (const h of [m.externos[f]!, ...m.internos[f]!].flat()) {
          const viz = grupoDe.get(m.face[h ^ 1]!);
          if (viz === undefined || viz === id || grupos.get(viz)!.faixa) continue;
          divisas.set(viz, (divisas.get(viz) ?? 0) + dist(m.pts[m.de[h]!]!, m.pts[m.para[h]!]!));
        }
      }
      for (const [em, l] of divisas) {
        if (melhor && l < melhor.l - 1e-6) continue;
        if (melhor && l <= melhor.l + 1e-6 && com(id, em) >= com(melhor.de, melhor.em)) continue;
        melhor = { de: id, em, l };
      }
    }
    if (!melhor) break;
    juntar(melhor.de, melhor.em);
  }
  const saida: GruposDePainel['grupos'] = [];
  for (const g of grupos.values()) {
    const aneis = aneisDoGrupo(m, g.faces);
    const externos = aneis.filter((r) => ringArea(r) > 0);
    const furos = aneis.filter((r) => ringArea(r) < 0);
    externos.forEach((ring, i) => saida.push({ ring, holes: i === 0 ? furos : [] }));
  }

  // Apoios: só o que a malha manteve de cada eixo (ponta solta não apoia nada), mais as vigas de borda do contorno.
  const usadas = new Set<Id>();
  const apoios: GruposDePainel['apoios'] = [];
  for (const v of vigas) {
    // A ponta pode ter sido esticada até a face: o apoio acompanha.
    const folga = Math.max(0.15, v.halfWidth + 0.1, maior + 0.05);
    const ts: number[] = [];
    const a = v.eixo[0]!;
    const d = sub(v.eixo[v.eixo.length - 1]!, a);
    const l = Math.hypot(d.x, d.y);
    if (!v.beam.sag) {
      for (let h = 0; h < m.de.length; h++) {
        const p = m.pts[m.de[h]!]!;
        const q = m.pts[m.para[h]!]!;
        if (Math.abs(cross(sub(p, a), d)) / l > 2e-4 || Math.abs(cross(sub(q, a), d)) / l > 2e-4) continue;
        const t0 = dot(sub(p, a), d) / l;
        const t1 = dot(sub(q, a), d) / l;
        if (Math.min(t0, t1) < -folga - 1e-3 || Math.max(t0, t1) > l + folga + 1e-3) continue;
        ts.push(t0, t1);
      }
    }
    if (ts.length > 0) usadas.add(v.beam.id);
    const meio = v.beam.sag ? v.eixo : ts.length > 0 ? [pontoViga(v, Math.min(...ts), v.sMid), pontoViga(v, Math.max(...ts), v.sMid)] : v.eixo;
    if (v.beam.sag && v.eixo.some((p) => m.pts.some((q) => dist(p, q) < 1e-3))) usadas.add(v.beam.id);
    apoios.push({ vigaId: v.beam.id, pts: meio, meia: v.halfWidth });
  }
  return { grupos: saida, usadas, apoios };
}
