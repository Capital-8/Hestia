import { differenceClipper, offsetMulti, unionClipper, type MultiPolygon, type Ring } from '@hestia/geom';
import type { SectionOrigin, SectionRegion, SectionResult } from '@hestia/engine';

type Pt = { x: number; y: number };

/** Espessura mínima do solo abaixo da linha do terreno, em mm de papel. */
export const FAIXA_TERRENO_MM = 8;
/** Espessura mínima do solo abaixo da peça enterrada mais funda, em mm de papel. */
export const FAIXA_PECA_MM = 5;
/** Fresta (m) entre peças do corte que ainda fecha um ambiente enterrado (cantos que só se tocam num ponto). */
const FRESTA_M = 0.01;
const EPS = 1e-6;

/**
 * Peça que define a cota do fundo do solo: sapata/bloco, baldrame/viga, piscina, parede e muro, laje e piso enterrados. A estaca não:
 * ela atravessa a linha do fundo.
 */
const defineOFundo = (o: SectionOrigin): boolean =>
  o.pileId === undefined &&
  (o.footingId !== undefined || o.beamId !== undefined || o.poolId !== undefined || o.wallId !== undefined || o.slabId !== undefined || o.floorId !== undefined);

function poligonosDoFundo(cut: readonly SectionRegion[]): MultiPolygon {
  const out: MultiPolygon = [];
  for (const r of cut) {
    if (r.parts) {
      for (const part of r.parts) if (defineOFundo(part.origin)) out.push(...part.polygons);
    } else if (r.sources.some(defineOFundo)) out.push(...r.polygons);
  }
  return out;
}

/**
 * Cota única do fundo do solo para o corte inteiro (todos os terrenos): o ponto mais baixo entre os perfis cortados e a folga da faixa,
 * e o fundo das peças enterradas sob o terreno e a folga da peça. Peça acima do solo nunca é a mais baixa, então não precisa ser excluída.
 * `null` sem perfil cortado.
 */
export function fundoDoSolo(topos: ReadonlyArray<readonly Pt[]>, s: SectionResult, scale: number): number | null {
  let menorTopo = Infinity;
  const lances: Array<[number, number]> = [];
  for (const topo of topos) {
    if (topo.length < 2) continue;
    for (const q of topo) menorTopo = Math.min(menorTopo, q.y);
    lances.push([topo[0]!.x, topo[topo.length - 1]!.x]);
  }
  if (!Number.isFinite(menorTopo)) return null;
  let fundo = menorTopo - (FAIXA_TERRENO_MM * scale) / 1000;
  const folga = (FAIXA_PECA_MM * scale) / 1000;
  for (const [anel] of poligonosDoFundo(s.cut)) {
    if (!anel || anel.length < 3) continue;
    let x0 = Infinity, x1 = -Infinity, z = Infinity;
    for (const q of anel) {
      x0 = Math.min(x0, q.x);
      x1 = Math.max(x1, q.x);
      z = Math.min(z, q.y);
    }
    if (lances.some(([a, b]) => x1 > a + EPS && x0 < b - EPS)) fundo = Math.min(fundo, z - folga);
  }
  return fundo;
}

/** Tudo o que o plano cortou (qualquer origem): o solo não cobre nada disso. */
export function pecasCortadas(s: SectionResult): MultiPolygon {
  const list: MultiPolygon[] = [];
  for (const r of s.cut) for (const poly of r.polygons) list.push([poly]);
  return list.length > 1 ? unionClipper(...list) : (list[0] ?? []);
}

/** O polígono encosta na linha do fundo? O que não encosta está cercado por peças (piscina, subsolo) e não é solo. */
const chegaAoFundo = (anel: Ring, fundo: number): boolean => anel.some((q) => q.y <= fundo + EPS);

/**
 * Solo cortado de um terreno: do perfil até a linha reta do fundo, sem as peças cortadas e sem os vazios que elas cercam (só é solo o que
 * está ligado à linha do fundo).
 */
export function soloDoCorte(topo: readonly Pt[], fundo: number, pecas: MultiPolygon): MultiPolygon {
  if (topo.length < 2) return [];
  const anel: Ring = topo.map((q) => ({ x: q.x, y: q.y }));
  anel.push({ x: topo[topo.length - 1]!.x, y: fundo }, { x: topo[0]!.x, y: fundo });
  const regiao: MultiPolygon = [[anel]];
  if (pecas.length === 0) return regiao;
  const solo = differenceClipper(regiao, pecas).filter((poly) => chegaAoFundo(poly[0]!, fundo));
  const vazios = differenceClipper(regiao, offsetMulti(pecas, FRESTA_M)).filter((poly) => !chegaAoFundo(poly[0]!, fundo));
  return vazios.length > 0 ? differenceClipper(solo, offsetMulti(vazios, FRESTA_M * 1.1)) : solo;
}
