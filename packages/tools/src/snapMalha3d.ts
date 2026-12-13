import { malhaDoComponente } from '@hestia/engine';
import {
  assetParts,
  furnitureDefArrays,
  furniturePartWorldTransform,
  isComponent,
  isFurniture,
  type FurnitureAsset,
  type Id,
  type Project,
} from '@hestia/model';

/*
 * IMÃS 3D de componentes de família e de móveis importados (malha): cantos, meios de aresta e faces.
 *
 * O conjunto é grande (uma família densa tem milhares de vértices; um móvel importado, dezenas de milhares de
 * triângulos), então tudo entra num índice espacial de células de 1 m por projeto: cada movimento do cursor consulta
 * só as células em volta dele, como o índice 2D da planta (`snapIndexado.ts`). O projeto é imutável; o índice é
 * memorizado por identidade e refeito só quando o projeto muda.
 *
 * Tudo em z ABSOLUTO (mundo), como o resto do serviço de snaps 3D.
 */

export type V3m = [number, number, number];

export interface PontoMalha3D {
  p: V3m;
  hostId: Id;
  kind: 'endpoint' | 'midpoint';
  /** Origem do ponto: componente de família ou móvel importado. */
  alvo: 'componente' | 'movei';
}

export interface FaceMalha3D {
  a: V3m;
  b: V3m;
  c: V3m;
  normal: V3m;
  hostId: Id;
  alvo: 'componente' | 'movei';
}

const CEL = 1;
const chave = (ix: number, iy: number, iz: number): string => `${ix},${iy},${iz}`;
const celula = (v: number): number => Math.floor(v / CEL);

const sub = (a: readonly number[], b: readonly number[]): V3m => [a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!];
const dot = (a: readonly number[], b: readonly number[]): number => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
const cross = (a: readonly number[], b: readonly number[]): V3m => [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];
const len = (a: readonly number[]): number => Math.hypot(a[0]!, a[1]!, a[2]!);
const dist2 = (a: readonly number[], b: readonly number[]): number => {
  const d = sub(a, b);
  return dot(d, d);
};

/** Chave de deduplicação de um ponto (0,1 mm): cantos repetidos entre peças viram uma referência só. */
const chavePonto = (p: readonly number[]): string => `${Math.round(p[0]! * 10000)},${Math.round(p[1]! * 10000)},${Math.round(p[2]! * 10000)}`;

interface MalhaSimples {
  positions: ArrayLike<number>;
  indices: ArrayLike<number>;
}

/** Aplica a matriz 4x4 em colunas (local -> mundo) e devolve os vértices. */
function verticesNoMundo(malha: MalhaSimples, m: readonly number[]): V3m[] {
  const out: V3m[] = [];
  for (let i = 0; i + 2 < malha.positions.length; i += 3) {
    const x = malha.positions[i]!;
    const y = malha.positions[i + 1]!;
    const z = malha.positions[i + 2]!;
    out.push([
      m[0]! * x + m[4]! * y + m[8]! * z + m[12]!,
      m[1]! * x + m[5]! * y + m[9]! * z + m[13]!,
      m[2]! * x + m[6]! * y + m[10]! * z + m[14]!,
    ]);
  }
  return out;
}

/** Cantos e meios de aresta de uma malha já no mundo (triângulos com índices). */
function ponteirosDaMalha(malha: MalhaSimples, pontos: PontoMalha3D[], vistos: Set<string>, hostId: Id, alvo: PontoMalha3D['alvo']): void {
  const add = (p: V3m, kind: PontoMalha3D['kind']): void => {
    const k = `${alvo}|${kind}|${chavePonto(p)}`;
    if (vistos.has(k)) return;
    vistos.add(k);
    pontos.push({ p, hostId, kind, alvo });
  };
  const vertice = (i: number): V3m => [malha.positions[i * 3]!, malha.positions[i * 3 + 1]!, malha.positions[i * 3 + 2]!];
  for (let i = 0; i + 2 < malha.indices.length; i += 3) {
    const ids = [malha.indices[i]!, malha.indices[i + 1]!, malha.indices[i + 2]!];
    for (let k = 0; k < 3; k++) {
      const a = vertice(ids[k]!);
      const b = vertice(ids[(k + 1) % 3]!);
      add(a, 'endpoint');
      add([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], 'midpoint');
    }
  }
}

/** Triângulos (já no mundo) de uma malha; área mínima evita triângulo degenerado no índice de faces. */
function facesDaMalha(malha: MalhaSimples, hostId: Id, alvo: FaceMalha3D['alvo']): FaceMalha3D[] {
  const out: FaceMalha3D[] = [];
  const vertice = (i: number): V3m => [malha.positions[i * 3]!, malha.positions[i * 3 + 1]!, malha.positions[i * 3 + 2]!];
  for (let i = 0; i + 2 < malha.indices.length; i += 3) {
    const a = vertice(malha.indices[i]!);
    const b = vertice(malha.indices[i + 1]!);
    const c = vertice(malha.indices[i + 2]!);
    const n = cross(sub(b, a), sub(c, a));
    const area2 = len(n);
    if (area2 < 1e-8) continue;
    out.push({ a, b, c, normal: [n[0] / area2, n[1] / area2, n[2] / area2], hostId, alvo });
  }
  return out;
}

interface ParteDoMovei {
  malha: MalhaSimples;
  transform: readonly number[];
}

/** Cache da geometria local de cada asset de móvel (o asset é imutável): evita repetir a decodificação por instância. */
const LOCAL_POR_ASSET = new WeakMap<FurnitureAsset, ParteDoMovei[]>();

function partesDoMovei(asset: FurnitureAsset | undefined): ParteDoMovei[] {
  if (!asset) return [];
  let lista = LOCAL_POR_ASSET.get(asset);
  if (!lista) {
    lista = assetParts(asset).map((part) => {
      const def = asset.defs.find((d) => d.id === part.defId);
      return { malha: def ? furnitureDefArrays(def) : { positions: [], indices: [] }, transform: part.transform };
    });
    LOCAL_POR_ASSET.set(asset, lista);
  }
  return lista;
}

interface Construcao {
  pontos: PontoMalha3D[];
  faces: FaceMalha3D[];
}

function construir(p: Project): Construcao {
  const pontos: PontoMalha3D[] = [];
  const faces: FaceMalha3D[] = [];
  const vistos = new Set<string>();
  for (const e of Object.values(p.elements)) {
    if (isComponent(e)) {
      const malha = malhaDoComponente(p, e).solidas;
      ponteirosDaMalha(malha, pontos, vistos, e.id, 'componente');
      faces.push(...facesDaMalha(malha, e.id, 'componente'));
      continue;
    }
    if (isFurniture(e)) {
      const asset = p.furniture?.assets[e.assetId];
      const nivel = p.levels.find((l) => l.id === e.levelId)?.elevation ?? 0;
      for (const parte of partesDoMovei(asset)) {
        const m = furniturePartWorldTransform(e, { defId: '', transform: [...parte.transform] }, asset, nivel);
        const vertices = verticesNoMundo(parte.malha, m);
        const malhaMundo: MalhaSimples & { positions: number[] } = { positions: vertices.flat(), indices: parte.malha.indices };
        ponteirosDaMalha(malhaMundo, pontos, vistos, e.id, 'movei');
        faces.push(...facesDaMalha(malhaMundo, e.id, 'movei'));
      }
    }
  }
  return { pontos, faces };
}

export class IndiceMalha3D {
  readonly pontos: readonly PontoMalha3D[];
  readonly faces: readonly FaceMalha3D[];
  private readonly celulasPontos = new Map<string, number[]>();
  private readonly celulasFaces = new Map<string, number[]>();
  private readonly facesPorElemento = new Map<Id, number[]>();

  constructor(pontos: readonly PontoMalha3D[], faces: readonly FaceMalha3D[]) {
    this.pontos = pontos;
    this.faces = faces;
    pontos.forEach((q, i) => {
      const k = chave(celula(q.p[0]), celula(q.p[1]), celula(q.p[2]));
      const lista = this.celulasPontos.get(k);
      if (lista) lista.push(i);
      else this.celulasPontos.set(k, [i]);
    });
    faces.forEach((f, i) => {
      const porElem = this.facesPorElemento.get(f.hostId);
      if (porElem) porElem.push(i);
      else this.facesPorElemento.set(f.hostId, [i]);
      let ix0 = celula(Math.min(f.a[0], f.b[0], f.c[0]));
      let ix1 = celula(Math.max(f.a[0], f.b[0], f.c[0]));
      let iy0 = celula(Math.min(f.a[1], f.b[1], f.c[1]));
      let iy1 = celula(Math.max(f.a[1], f.b[1], f.c[1]));
      let iz0 = celula(Math.min(f.a[2], f.b[2], f.c[2]));
      let iz1 = celula(Math.max(f.a[2], f.b[2], f.c[2]));
      // Triângulo enorme (piso de malha): fica na célula do centroide para não inundar o índice.
      if ((ix1 - ix0 + 1) * (iy1 - iy0 + 1) * (iz1 - iz0 + 1) > 27) {
        ix0 = ix1 = celula((f.a[0] + f.b[0] + f.c[0]) / 3);
        iy0 = iy1 = celula((f.a[1] + f.b[1] + f.c[1]) / 3);
        iz0 = iz1 = celula((f.a[2] + f.b[2] + f.c[2]) / 3);
      }
      for (let ix = ix0; ix <= ix1; ix++) {
        for (let iy = iy0; iy <= iy1; iy++) {
          for (let iz = iz0; iz <= iz1; iz++) {
            const k = chave(ix, iy, iz);
            const lista = this.celulasFaces.get(k);
            if (lista) lista.push(i);
            else this.celulasFaces.set(k, [i]);
          }
        }
      }
    });
  }

  /** Pontos ao alcance do cursor (células em volta, com o filtro fino de distância). */
  pontosPerto(cursor: readonly number[], raio: number, f: (q: PontoMalha3D) => void): void {
    const r2 = raio * raio;
    const vistos = new Set<number>();
    for (let ix = celula(cursor[0]! - raio); ix <= celula(cursor[0]! + raio); ix++) {
      for (let iy = celula(cursor[1]! - raio); iy <= celula(cursor[1]! + raio); iy++) {
        for (let iz = celula(cursor[2]! - raio); iz <= celula(cursor[2]! + raio); iz++) {
          const lista = this.celulasPontos.get(chave(ix, iy, iz));
          if (!lista) continue;
          for (const i of lista) {
            if (vistos.has(i)) continue;
            vistos.add(i);
            const q = this.pontos[i]!;
            if (dist2(cursor, q.p) <= r2) f(q);
          }
        }
      }
    }
  }

  /**
   * Triângulo mais próximo de `ponto` (superfície da malha sob o cursor) e a normal dele. `null` sem triângulo perto:
   * a face de um componente/móvel só vale quando o raio realmente encosta na malha.
   */
  faceEm(elementoId: Id, ponto: readonly number[]): FaceMalha3D | null {
    const indices = this.facesPorElemento.get(elementoId);
    if (!indices || indices.length === 0) return null;
    // Só as células em volta do ponto: a consulta não varre a malha inteira de um móvel importado.
    const vistos = new Set<number>();
    let melhor: FaceMalha3D | null = null;
    let menor = Infinity;
    const ix0 = celula(ponto[0]!);
    const iy0 = celula(ponto[1]!);
    const iz0 = celula(ponto[2]!);
    for (let ix = ix0 - 1; ix <= ix0 + 1; ix++) {
      for (let iy = iy0 - 1; iy <= iy0 + 1; iy++) {
        for (let iz = iz0 - 1; iz <= iz0 + 1; iz++) {
          const lista = this.celulasFaces.get(chave(ix, iy, iz));
          if (!lista) continue;
          for (const i of lista) {
            if (vistos.has(i)) continue;
            vistos.add(i);
            const f = this.faces[i]!;
            if (f.hostId !== elementoId) continue;
            const d = distanciaPontoTriangulo(ponto, f);
            if (d < menor) {
              menor = d;
              melhor = f;
            }
          }
        }
      }
    }
    if (melhor && menor <= 0.05) return melhor;
    // Triângulo grande fora das células do ponto (piso de malha): varredura só quando a célula não achou nada.
    for (const i of indices) {
      const f = this.faces[i]!;
      const d = distanciaPontoTriangulo(ponto, f);
      if (d < menor) {
        menor = d;
        melhor = f;
      }
    }
    return melhor && menor <= 0.05 ? melhor : null;
  }

  /** Células de faces do elemento (para o teste conferir a indexação espacial). */
  celulasDaFace(elementoId: Id): number {
    const indices = this.facesPorElemento.get(elementoId);
    if (!indices) return 0;
    const chaves = new Set<string>();
    for (const i of indices) {
      const f = this.faces[i]!;
      for (let ix = celula(Math.min(f.a[0], f.b[0], f.c[0])); ix <= celula(Math.max(f.a[0], f.b[0], f.c[0])); ix++) {
        for (let iy = celula(Math.min(f.a[1], f.b[1], f.c[1])); iy <= celula(Math.max(f.a[1], f.b[1], f.c[1])); iy++) {
          for (let iz = celula(Math.min(f.a[2], f.b[2], f.c[2])); iz <= celula(Math.max(f.a[2], f.b[2], f.c[2])); iz++) {
            chaves.add(chave(ix, iy, iz));
          }
        }
      }
    }
    return chaves.size;
  }
}

/** Distância de um ponto ao triângulo (projeção no plano com baricêntricas; fora dele, a aresta mais próxima). */
function distanciaPontoTriangulo(p: readonly number[], f: FaceMalha3D): number {
  const ab = sub(f.b, f.a);
  const ac = sub(f.c, f.a);
  const ap = sub(p, f.a);
  const n = cross(ab, ac);
  const nn = dot(n, n);
  if (nn < 1e-16) return Math.sqrt(dist2(p, f.a));
  const s = dot(cross(ap, ac), n) / nn;
  const t = dot(cross(ab, ap), n) / nn;
  const w = 1 - s - t;
  if (s >= 0 && t >= 0 && w >= 0) return Math.abs(dot(ap, n) / Math.sqrt(nn));
  return Math.min(distanciaAresta(p, f.a, f.b), distanciaAresta(p, f.b, f.c), distanciaAresta(p, f.c, f.a));
}

function distanciaAresta(p: readonly number[], a: readonly number[], b: readonly number[]): number {
  const ab = sub(b, a);
  const t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / Math.max(1e-16, dot(ab, ab))));
  return Math.sqrt(dist2(p, [a[0]! + ab[0] * t, a[1]! + ab[1] * t, a[2]! + ab[2] * t]));
}

const CACHE = new WeakMap<Project, IndiceMalha3D>();

/** Índice dos imãs de malha do projeto (componentes de família e móveis importados), memoizado por identidade. */
export function indiceMalha3d(p: Project): IndiceMalha3D {
  let ix = CACHE.get(p);
  if (!ix) {
    const { pontos, faces } = construir(p);
    ix = new IndiceMalha3D(pontos, faces);
    CACHE.set(p, ix);
  }
  return ix;
}

/** Face de um componente/móvel sob o ponto (plano + normal), para o serviço de snaps projetar o cursor nela. */
export function faceMalha3dEm(p: Project, elementoId: Id, ponto: readonly number[]): FaceMalha3D | null {
  return indiceMalha3d(p).faceEm(elementoId, ponto);
}

/** Ponto de referência do tipo: canto (endpoint) ou meio de aresta (midpoint) da malha do componente/móvel. */
export function pontosMalha3dPerto(p: Project, cursor: readonly number[], raio: number, f: (q: PontoMalha3D) => void): void {
  indiceMalha3d(p).pontosPerto(cursor, raio, f);
}
