import { dist, type Vec2 } from '@hestia/geom';
import { isEspalhamento, isPlanta, isTrepadeira, isWall, wallThicknessOf, type Id, type Project } from '@hestia/model';
import { plantasDoEspalhamento } from '@hestia/engine';

/** Chamada de geração do espalhamento (o próprio engine memoiza; aqui só se pede a lista pronta). */

function distSeg(q: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / l2));
  return dist(q, { x: a.x + dx * t, y: a.y + dy * t });
}

interface EntradaPlanta {
  donoId: Id;
  ordem: number;
  seq: number;
  x: number;
  y: number;
  r: number;
}

interface Bucket {
  celula: number;
  celulas: Map<string, EntradaPlanta[]>;
  entradas: EntradaPlanta[];
  total: number;
}

interface CercaIndice {
  donoId: Id;
  ordem: number;
  seq: number;
  tracado: Vec2[];
  raio: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

interface TrepadeiraIndice {
  donoId: Id;
  ordem: number;
  seq: number;
  a: Vec2;
  b: Vec2;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

interface IndiceVegetacao {
  buckets: Bucket[];
  cercas: CercaIndice[];
  trepadeiras: TrepadeiraIndice[];
}

/** Índice espacial por projeto/nível (consulta de captura e de janela em O(perto), não O(plantas)). */
const INDICES = new WeakMap<Project, Map<Id, IndiceVegetacao>>();

const RAIO_BASE = 0.025;
const chaveCelula = (ix: number, iy: number): string => `${ix},${iy}`;

function bucketDe(buckets: Map<number, Bucket>, raio: number): Bucket {
  const idx = Math.max(0, Math.ceil(Math.log2(Math.max(RAIO_BASE, raio) / RAIO_BASE)));
  let b = buckets.get(idx);
  if (!b) {
    b = { celula: RAIO_BASE * 2 ** idx, celulas: new Map(), entradas: [], total: 0 };
    buckets.set(idx, b);
  }
  return b;
}

function inserirCentro(bucket: Bucket, e: EntradaPlanta): void {
  const ix = Math.floor(e.x / bucket.celula);
  const iy = Math.floor(e.y / bucket.celula);
  const k = chaveCelula(ix, iy);
  const l = bucket.celulas.get(k);
  if (l) l.push(e);
  else bucket.celulas.set(k, [e]);
  bucket.entradas.push(e);
  bucket.total += 1;
}

function indiceDe(p: Project, levelId: Id): IndiceVegetacao {
  let porNivel = INDICES.get(p);
  if (!porNivel) {
    porNivel = new Map();
    INDICES.set(p, porNivel);
  }
  const hit = porNivel.get(levelId);
  if (hit) return hit;
  const buckets = new Map<number, Bucket>();
  const cercas: CercaIndice[] = [];
  const trepadeiras: TrepadeiraIndice[] = [];
  let seq = 0;
  for (const e of Object.values(p.elements)) {
    const atualSeq = seq++;
    if (!('levelId' in e) || e.levelId !== levelId) continue;
    if (isPlanta(e)) {
      inserirCentro(bucketDe(buckets, e.copa / 2), { donoId: e.id, ordem: e.order, seq: atualSeq, x: e.at.x, y: e.at.y, r: e.copa / 2 });
    } else if (isEspalhamento(e)) {
      const lista = plantasDoEspalhamento(p, e);
      for (const g of lista) {
        const r = g.copa / 2;
        inserirCentro(bucketDe(buckets, r), { donoId: e.id, ordem: e.order, seq: atualSeq, x: g.at.x, y: g.at.y, r });
      }
      if (e.forma === 'cerca' && e.tracado.length > 1) {
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const q of e.tracado) {
          minX = Math.min(minX, q.x);
          minY = Math.min(minY, q.y);
          maxX = Math.max(maxX, q.x);
          maxY = Math.max(maxY, q.y);
        }
        cercas.push({ donoId: e.id, ordem: e.order, seq: atualSeq, tracado: e.tracado, raio: e.raio, minX, minY, maxX, maxY });
      }
    } else if (isTrepadeira(e)) {
      const w = p.elements[e.hostId];
      if (!isWall(w)) continue;
      trepadeiras.push({
        donoId: e.id, ordem: e.order, seq: atualSeq, a: w.a, b: w.b,
        minX: Math.min(w.a.x, w.b.x), minY: Math.min(w.a.y, w.b.y), maxX: Math.max(w.a.x, w.b.x), maxY: Math.max(w.a.y, w.b.y),
      });
    }
  }
  const indice: IndiceVegetacao = { buckets: [...buckets.values()], cercas, trepadeiras };
  porNivel.set(levelId, indice);
  return indice;
}

/** Planta, espalhamento ou trepadeira sob o cursor, em planta e no nível ativo; oculto não é alvo. A mais recente ganha. */
export function pickVegetacaoAt(p: Project, levelId: Id, at: Vec2, mpp: number, hidden?: ReadonlySet<Id>): Id | null {
  const tol = 4 * mpp;
  const indice = indiceDe(p, levelId);
  let melhorDono: Id | null = null;
  let melhorOrdem = -Infinity;
  const considerar = (e: EntradaPlanta): void => {
    if (e.ordem <= melhorOrdem) return;
    if (hidden?.has(e.donoId)) return;
    const r = Math.max(e.r, tol);
    const dx = e.x - at.x;
    const dy = e.y - at.y;
    if (dx * dx + dy * dy <= r * r) {
      melhorOrdem = e.ordem;
      melhorDono = e.donoId;
    }
  };
  for (const bucket of indice.buckets) {
    const c = bucket.celula;
    const range = 1 + Math.floor((c + tol) / c);
    const largura = 2 * range + 1;
    if (largura * largura > bucket.total) {
      // Zoom muito afastado (tolerância grande): varrer as entradas do grupo é mais barato que centenas de células.
      for (const e of bucket.entradas) considerar(e);
      continue;
    }
    const ix = Math.floor(at.x / c);
    const iy = Math.floor(at.y / c);
    for (let gx = ix - range; gx <= ix + range; gx++) {
      for (let gy = iy - range; gy <= iy + range; gy++) {
        const lista = bucket.celulas.get(chaveCelula(gx, gy));
        if (!lista) continue;
        for (const e of lista) considerar(e);
      }
    }
  }
  for (const c of indice.cercas) {
    if (c.ordem <= melhorOrdem || hidden?.has(c.donoId)) continue;
    if (at.x < c.minX - c.raio - tol || at.x > c.maxX + c.raio + tol || at.y < c.minY - c.raio - tol || at.y > c.maxY + c.raio + tol) continue;
    const r = Math.max(c.raio, tol);
    for (let i = 1; i < c.tracado.length; i++) {
      if (distSeg(at, c.tracado[i - 1]!, c.tracado[i]!) <= r) {
        melhorOrdem = c.ordem;
        melhorDono = c.donoId;
        break;
      }
    }
  }
  for (const t of indice.trepadeiras) {
    if (t.ordem <= melhorOrdem || hidden?.has(t.donoId)) continue;
    if (at.x < t.minX - tol * 2 || at.x > t.maxX + tol * 2 || at.y < t.minY - tol * 2 || at.y > t.maxY + tol * 2) continue;
    if (distSeg(at, t.a, t.b) <= tol * 2) {
      melhorOrdem = t.ordem;
      melhorDono = t.donoId;
    }
  }
  return melhorDono;
}

/**
 * Trepadeira pela faixa desenhada na face da parede (fora do corpo dela, no trecho coberto). Vem antes da parede no
 * clique: sem isto a parede hospedeira, que pega o clique com folga, deixava a trepadeira inalcançável na planta.
 */
export function pickTrepadeiraNaFace(p: Project, levelId: Id, at: Vec2, mpp: number, hidden?: ReadonlySet<Id>): Id | null {
  let melhor: Id | null = null;
  let melhorOrdem = -Infinity;
  for (const t of Object.values(p.elements)) {
    if (!isTrepadeira(t) || t.levelId !== levelId || hidden?.has(t.id) || t.order <= melhorOrdem) continue;
    const w = p.elements[t.hostId];
    if (!isWall(w)) continue;
    const dx = w.b.x - w.a.x;
    const dy = w.b.y - w.a.y;
    const l = Math.hypot(dx, dy) || 1;
    const s = ((at.x - w.a.x) * dx + (at.y - w.a.y) * dy) / (l * l);
    if (s < t.de || s > t.ate) continue;
    const fora = (((at.y - w.a.y) * dx - (at.x - w.a.x) * dy) / l) * (t.face === 'a' ? 1 : -1);
    const tipo = p.wallTypes[w.typeId];
    const meia = tipo ? wallThicknessOf(tipo) / 2 : 0.1;
    if (fora <= meia || fora > meia + t.espessura + 4 * mpp) continue;
    melhor = t.id;
    melhorOrdem = t.order;
  }
  return melhor;
}

/** Vegetação dentro da janela de seleção: plantas pelo centro; espalhamento se alguma planta dele cai na janela. */
export function vegetacaoIdsInBox(p: Project, levelId: Id, a: Vec2, b: Vec2, hidden?: ReadonlySet<Id>): Id[] {
  const x0 = Math.min(a.x, b.x);
  const x1 = Math.max(a.x, b.x);
  const y0 = Math.min(a.y, b.y);
  const y1 = Math.max(a.y, b.y);
  const dentro = (q: Vec2): boolean => q.x >= x0 && q.x <= x1 && q.y >= y0 && q.y <= y1;
  const indice = indiceDe(p, levelId);
  const porDono = new Map<Id, number>();
  for (const bucket of indice.buckets) {
    const c = bucket.celula;
    const ix0 = Math.floor(x0 / c);
    const ix1 = Math.floor(x1 / c);
    const iy0 = Math.floor(y0 / c);
    const iy1 = Math.floor(y1 / c);
    const celulas = (ix1 - ix0 + 1) * (iy1 - iy0 + 1);
    const visitar = (lista: EntradaPlanta[] | undefined): void => {
      if (!lista) return;
      for (const e of lista) {
        if (hidden?.has(e.donoId)) continue;
        if (e.x < x0 || e.x > x1 || e.y < y0 || e.y > y1) continue;
        if (!porDono.has(e.donoId)) porDono.set(e.donoId, e.seq);
      }
    };
    if (celulas > bucket.celulas.size) {
      for (const lista of bucket.celulas.values()) visitar(lista);
    } else {
      for (let gx = ix0; gx <= ix1; gx++) for (let gy = iy0; gy <= iy1; gy++) visitar(bucket.celulas.get(chaveCelula(gx, gy)));
    }
  }
  for (const t of indice.trepadeiras) {
    if (hidden?.has(t.donoId)) continue;
    if (dentro(t.a) && dentro(t.b) && !porDono.has(t.donoId)) porDono.set(t.donoId, t.seq);
  }
  // Cercas (e o próprio espalhamento sem plantas geradas na janela): a planta gerada já está nos buckets; a cerca só
  // entrava na janela se alguma planta dela estivesse dentro, e as plantas já foram indexadas acima.
  void indice.cercas;
  return [...porDono.entries()].sort((u, v) => u[1] - v[1]).map(([id]) => id);
}
