/**
 * Vigas trecho a trecho: cada trecho (entre cruzamentos e vértices do contorno) é interno ou de borda por si. O trecho
 * de borda leva o contorno à face de fora e apara a sobra menor que meia largura.
 */
import { difference, intersectLines, union, type MultiPolygon, type Vec2 } from '@hestia/geom';
import { beamStripPolygon } from './beam.ts';
import { anelParaMulti, cross, dist, dot, sub } from './lajePaineisGeometria.ts';
import { classificarViga, pontoViga, type VigaInfo } from './lajePaineisVigas.ts';

export interface TrechoBorda {
  info: VigaInfo;
  lado: 'esq' | 'dir';
}

function trecho(info: VigaInfo, t0: number, t1: number): VigaInfo {
  const a = pontoViga(info, t0, 0);
  const b = pontoViga(info, t1, 0);
  return { ...info, beam: { ...info.beam, a, b }, comp: t1 - t0, eixo: [pontoViga(info, t0, info.sMid), pontoViga(info, t1, info.sMid)] };
}

/** Posições (m, a partir de `a`) onde a viga reta pode mudar de interna para borda. */
function cortesDaViga(info: VigaInfo, vigas: readonly VigaInfo[], vertices: readonly Vec2[]): number[] {
  const { a, b } = info.beam;
  const u = { x: (b.x - a.x) / info.comp, y: (b.y - a.y) / info.comp };
  const ts = [0, info.comp];
  const entra = (t: number): void => {
    if (t > 1e-3 && t < info.comp - 1e-3) ts.push(t);
  };
  for (const v of vertices) {
    if (Math.abs(cross(sub(v, a), u)) <= info.width + 0.05) entra(dot(sub(v, a), u));
  }
  for (const o of vigas) {
    if (o === info || o.beam.sag) continue;
    const hit = intersectLines(a, u, o.beam.a, sub(o.beam.b, o.beam.a));
    if (hit && hit.u >= -0.05 && hit.u <= 1.05) entra(hit.t);
  }
  ts.sort((x, y) => x - y);
  return ts.filter((t, i) => i === 0 || t - ts[i - 1]! > 1e-3);
}

/** Trechos com laje de um lado só; trechos vizinhos do mesmo lado são reunidos. */
export function trechosDeBorda(
  vigas: readonly VigaInfo[],
  vertices: readonly Vec2[],
  poly: MultiPolygon,
  vizinhas?: MultiPolygon,
): TrechoBorda[] {
  const saida: TrechoBorda[] = [];
  for (const info of vigas) {
    if (info.beam.sag) {
      const c = classificarViga(info, poly, vizinhas);
      if (c.tipo === 'encostar') saida.push({ info, lado: c.lado });
      continue;
    }
    const ts = cortesDaViga(info, vigas, vertices);
    const partes = ts.slice(1).map((t1, i) => ({ t0: ts[i]!, t1, c: classificarViga(trecho(info, ts[i]!, t1), poly, vizinhas) }));
    // Um pedaço menor que a própria viga (o nó do encontro) acompanha o vizinho de borda.
    for (let i = 0; i < partes.length; i++) {
      const p = partes[i]!;
      if (p.c.tipo !== 'fora' || p.t1 - p.t0 > info.width) continue;
      const vizinho = [partes[i - 1], partes[i + 1]].find((q) => q && q.c.tipo === 'encostar' && q.t1 - q.t0 > info.width);
      if (vizinho) p.c = vizinho.c;
    }
    let aberto: { t0: number; t1: number; lado: 'esq' | 'dir' } | null = null;
    const fechar = (): void => {
      if (aberto) saida.push({ info: trecho(info, aberto.t0, aberto.t1), lado: aberto.lado });
      aberto = null;
    };
    for (const { t0, t1, c } of partes) {
      if (c.tipo !== 'encostar') fechar();
      else if (aberto && aberto.lado === c.lado) aberto.t1 = t1;
      else {
        fechar();
        aberto = { t0, t1, lado: c.lado };
      }
    }
    fechar();
  }
  return saida;
}

/** Fecha o dente no canto entre duas vigas de borda, limitado pelas faces de fora. */
export function cantos(bordas: readonly TrechoBorda[]): Vec2[][] {
  const preenchimentos: Vec2[][] = [];
  const retas = bordas.filter((v) => !v.info.beam.sag);
  for (let i = 0; i < retas.length; i++) {
    const a = retas[i]!.info;
    const dirA = { x: (a.beam.b.x - a.beam.a.x) / a.comp, y: (a.beam.b.y - a.beam.a.y) / a.comp };
    for (let j = i + 1; j < retas.length; j++) {
      const b = retas[j]!.info;
      const dirB = { x: (b.beam.b.x - b.beam.a.x) / b.comp, y: (b.beam.b.y - b.beam.a.y) / b.comp };
      if (Math.abs(dirA.x * dirB.y - dirA.y * dirB.x) < 0.15) continue;
      const alcance = Math.max(a.halfWidth, b.halfWidth) + 0.06;
      const pontas = [a.beam.a, a.beam.b].flatMap((p) => [b.beam.a, b.beam.b].map((q) => dist(p, q)));
      if (Math.min(...pontas) > alcance * 2) continue;
      const pts: Vec2[] = [];
      for (const sa of [a.o1, a.o2]) {
        for (const sb of [b.o1, b.o2]) {
          const hit = intersectLines(pontoViga(a, 0, sa), dirA, pontoViga(b, 0, sb), dirB);
          if (hit && !pts.some((q) => dist(q, hit.point) < 1e-8)) pts.push(hit.point);
        }
      }
      if (pts.length < 3) continue;
      const cx = pts.reduce((s, q) => s + q.x, 0) / pts.length;
      const cy = pts.reduce((s, q) => s + q.y, 0) / pts.length;
      pts.sort((p, q) => Math.atan2(p.y - cy, p.x - cx) - Math.atan2(q.y - cy, q.x - cx));
      preenchimentos.push(pts);
    }
  }
  return preenchimentos;
}

/**
 * Metade de fora de cada trecho de borda, alongada uma largura nas pontas: a sobra na quina de uma viga inclinada que não
 * encontra outra no canto continua cabendo na viga (e vai para o painel vizinho).
 */
export function abasDeFora(bordas: readonly TrechoBorda[]): Vec2[][] {
  return bordas
    .filter((v) => !v.info.beam.sag)
    .map(({ info, lado }) => {
      const beam = { ...info.beam, a: pontoViga(info, -info.width, 0), b: pontoViga(info, info.comp + info.width, 0) };
      const [s0, s1] = lado === 'esq' ? [info.sMid, info.o2] : [info.o1, info.sMid];
      return beamStripPolygon(beam, s0, s1);
    });
}

/** Contorno ajustado às vigas de borda. Os furos originais nunca são preenchidos. */
export function contornoNasBordas(
  original: MultiPolygon,
  furos: readonly (readonly Vec2[])[],
  bordas: readonly TrechoBorda[],
  vizinhas?: MultiPolygon,
): MultiPolygon {
  if (bordas.length === 0) return original;
  const tiras: MultiPolygon[] = cantos(bordas).map(anelParaMulti);
  const faixas: MultiPolygon[] = [];
  for (const { info, lado } of bordas) {
    tiras.push(anelParaMulti(beamStripPolygon(info.beam, info.o1, info.o2)));
    const [s0, s1] = lado === 'esq' ? [info.o2, info.o2 + info.halfWidth + 1e-7] : [info.o1 - info.halfWidth - 1e-7, info.o1];
    faixas.push(anelParaMulti(beamStripPolygon(info.beam, s0, s1)));
  }
  // Apara a sobra antes de somar as tiras: a ordem inversa cortaria a faixa da viga vizinha num canto em L.
  let saida = difference(original, ...faixas);
  saida = union(saida, ...tiras);
  if (furos.length > 0) saida = difference(saida, ...furos.map(anelParaMulti));
  if (vizinhas) saida = difference(saida, vizinhas);
  return saida;
}
