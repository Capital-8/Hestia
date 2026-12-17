import { add, closestOnSegment, dist, dot, mul, perp, sub, type Vec2 } from '@hestia/geom';

/** Comprimento mínimo de um trecho de linha de corte/elevação (m): abaixo disso os pontos coincidem. */
export const SECTION_MIN_LENGTH = 0.001;
/** Limite de vértices intermediários de uma linha de corte segmentada. */
export const SECTION_MAX_VERTICES = 64;
/** Folga (m) para reconhecer um salto removido ao arrastar a alça de volta para a linha. */
export const SECTION_JOG_REMOVE = 0.02;

/** Caminho completo da linha de corte: início, vértices intermediários e fim. */
export function sectionPathPoints(a: Vec2, b: Vec2, vertices?: readonly Vec2[]): Vec2[] {
  return [{ ...a }, ...(vertices ?? []).map((v) => ({ ...v })), { ...b }];
}

/** Comprimento total do caminho (soma dos trechos). */
export function sectionPathLengthPoints(points: readonly Vec2[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += dist(points[i - 1]!, points[i]!);
  return total;
}

export function sectionPathLength(a: Vec2, b: Vec2, vertices?: readonly Vec2[]): number {
  return sectionPathLengthPoints(sectionPathPoints(a, b, vertices));
}

/** Salto ortogonal (degrau em U) reconhecido no caminho: quatro vértices intermediários e o trecho deslocado. */
export interface SectionJogInfo {
  /** Índice do primeiro dos quatro vértices intermediários em `vertices`. */
  vertexStart: number;
  /** Índice do trecho deslocado no caminho completo (a, vértices..., b). */
  offsetSegment: number;
  /** Pontas do trecho de base (onde o salto saiu e voltou para a linha). */
  baseStart: Vec2;
  baseEnd: Vec2;
  /** Direção da linha de base e do salto perpendicular (positivo para a esquerda da linha). */
  u: Vec2;
  n: Vec2;
  offset: number;
  /** Meio do trecho deslocado. */
  center: Vec2;
}

const cross2 = (a: Vec2, b: Vec2): number => a.x * b.y - a.y * b.x;

function safeUnit(v: Vec2): Vec2 | null {
  const l = Math.hypot(v.x, v.y);
  return l > 1e-9 ? { x: v.x / l, y: v.y / l } : null;
}

/** Saltos ortogonais reconhecidos nos vértices intermediários. */
export function sectionJogsOf(a: Vec2, b: Vec2, vertices?: readonly Vec2[]): SectionJogInfo[] {
  const path = sectionPathPoints(a, b, vertices);
  const out: SectionJogInfo[] = [];
  for (let k = 0; k + 5 < path.length; k++) {
    const p0 = path[k]!, p1 = path[k + 1]!, p2 = path[k + 2]!, p3 = path[k + 3]!, p4 = path[k + 4]!, p5 = path[k + 5]!;
    const u = safeUnit(sub(p1, p0)) ?? safeUnit(sub(p5, p4));
    if (!u) continue;
    const n = perp(u);
    const d12 = sub(p2, p1), d23 = sub(p3, p2), d34 = sub(p4, p3), d45 = sub(p5, p4);
    const u12 = safeUnit(d12), u23 = safeUnit(d23), u34 = safeUnit(d34), u45 = safeUnit(d45);
    if (!u12 || !u23 || !u34 || !u45) continue;
    // Base reta ao longo de u, trecho do meio paralelo a u; conectores perpendiculares e opostos.
    if (Math.abs(dot(u, u23)) < 1 - 1e-6 || Math.abs(dot(u, u45)) < 1 - 1e-6) continue;
    if (Math.abs(dot(u, u12)) > 1e-4 || Math.abs(dot(u, u34)) > 1e-4) continue;
    if (dot(u12, u34) > -1 + 1e-4) continue;
    if (Math.abs(cross2(sub(p4, p0), u)) > 1e-4) continue;
    const offset = dot(sub(p2, p1), n);
    if (Math.abs(offset) < SECTION_MIN_LENGTH) continue;
    out.push({
      vertexStart: k,
      offsetSegment: k + 2,
      baseStart: { ...p1 },
      baseEnd: { ...p4 },
      u,
      n,
      offset,
      center: mul(add(p2, p3), 0.5),
    });
    k += 4;
  }
  return out;
}

/** Resultado de um degrau aplicado à linha: os dois vértices novos, as pontas e quais pontas se moveram. */
export interface SectionStepResult {
  a: Vec2;
  b: Vec2;
  vertices: Vec2[];
  movedA: boolean;
  movedB: boolean;
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/**
 * Insere um DEGRAU (dois vértices) no trecho `segmentIndex` do caminho. O trecho se divide no ponto agarrado e o lado
 * da alça (`fraction` em 1/4 = lado da ponta a, em 3/4 = lado da ponta b) se desloca paralelo acompanhando `at`.
 * `fraction` ausente infere o lado pela projeção de `at` no trecho. Se o lado inclui a ponta, ela se move junto.
 */
export function insertSectionStep(
  a: Vec2,
  b: Vec2,
  vertices: readonly Vec2[] | undefined,
  segmentIndex: number,
  at: Vec2,
  fraction?: number,
): SectionStepResult | null {
  const path = sectionPathPoints(a, b, vertices);
  if (segmentIndex < 0 || segmentIndex + 1 >= path.length) return null;
  const p = path[segmentIndex]!, q = path[segmentIndex + 1]!;
  const dseg = sub(q, p);
  const len = Math.hypot(dseg.x, dseg.y);
  if (len < 2 * SECTION_MIN_LENGTH) return null;
  const u = { x: dseg.x / len, y: dseg.y / len };
  const n = perp(u);
  const atAlong = dot(sub(at, p), u);
  const offset = dot(sub(at, p), n);
  const split = clamp(atAlong, SECTION_MIN_LENGTH, len - SECTION_MIN_LENGTH);
  const f = fraction !== undefined && Number.isFinite(fraction) ? clamp(fraction, 0.01, 0.99) : (split < len / 2 ? 0.25 : 0.75);
  const sideA = f < 0.5;
  // Só o deslocamento perpendicular: a ponta não escorrega ao longo da linha; o degrau fica onde o cursor está.
  const delta = mul(n, offset);
  const moved = path.map((v) => ({ ...v }));
  if (sideA) {
    for (let i = 0; i <= segmentIndex; i++) moved[i] = add(moved[i]!, delta);
  } else {
    for (let i = segmentIndex + 1; i < moved.length; i++) moved[i] = add(moved[i]!, delta);
  }
  const baseSplit = add(p, mul(u, split));
  const movedSplit = add(baseSplit, mul(n, offset));
  const v1 = sideA ? movedSplit : baseSplit;
  const v2 = sideA ? baseSplit : movedSplit;
  const nextPath = [...moved.slice(0, segmentIndex + 1), v1, v2, ...moved.slice(segmentIndex + 1)];
  if (nextPath.length - 2 > SECTION_MAX_VERTICES) return null;
  return {
    a: { ...nextPath[0]! },
    b: { ...nextPath[nextPath.length - 1]! },
    vertices: nextPath.slice(1, -1).map((v) => ({ ...v })),
    movedA: sideA,
    movedB: !sideA,
  };
}

/** Insere um degrau (dois vértices) e devolve só os vértices intermediários (compatibilidade). */
export function insertSectionJog(
  a: Vec2,
  b: Vec2,
  vertices: readonly Vec2[] | undefined,
  segmentIndex: number,
  at: Vec2,
  fraction?: number,
): Vec2[] | null {
  return insertSectionStep(a, b, vertices, segmentIndex, at, fraction)?.vertices ?? null;
}

/** Atualiza o salto reconhecido em `vertexStart`: move o trecho deslocado ou o remove ao voltar à base. */
export function updateSectionJog(
  a: Vec2,
  b: Vec2,
  vertices: readonly Vec2[],
  vertexStart: number,
  at: Vec2,
): Vec2[] | null {
  const jog = sectionJogsOf(a, b, vertices).find((j) => j.vertexStart === vertexStart);
  if (!jog) return null;
  const offset = dot(sub(at, jog.baseStart), jog.n);
  const out = vertices.map((v) => ({ ...v }));
  if (Math.abs(offset) <= SECTION_JOG_REMOVE) {
    out.splice(vertexStart, 4);
    return out;
  }
  out[vertexStart + 1] = add(jog.baseStart, mul(jog.n, offset));
  out[vertexStart + 2] = add(jog.baseEnd, mul(jog.n, offset));
  return out;
}

/** Remove os vértices repetidos (< SECTION_MIN_LENGTH do vizinho) e os colineares que não fazem curva. */
export function simplifySectionVertices(a: Vec2, b: Vec2, vertices?: readonly Vec2[]): Vec2[] {
  const raw = sectionPathPoints(a, b, vertices);
  if (raw.length <= 2) return [];
  const kept: Vec2[] = [{ ...raw[0]! }];
  for (let i = 1; i < raw.length - 1; i++) {
    const p = raw[i]!;
    if (dist(kept[kept.length - 1]!, p) < SECTION_MIN_LENGTH) continue;
    kept.push({ ...p });
  }
  const last = raw[raw.length - 1]!;
  while (kept.length > 1 && dist(kept[kept.length - 1]!, last) < SECTION_MIN_LENGTH) kept.pop();
  kept.push({ ...last });
  let changed = true;
  while (changed && kept.length > 2) {
    changed = false;
    for (let i = 1; i < kept.length - 1; i++) {
      const prev = kept[i - 1]!, cur = kept[i]!, next = kept[i + 1]!;
      const d1 = sub(cur, prev);
      const d2 = sub(next, cur);
      if (dot(d1, d2) <= 0) continue;
      const cross = Math.abs(cross2(d1, d2));
      const base = Math.hypot(next.x - prev.x, next.y - prev.y);
      if (base < 1e-12) continue;
      if (cross / base <= 1e-6) {
        kept.splice(i, 1);
        changed = true;
        break;
      }
    }
  }
  return kept.slice(1, -1).map((v) => ({ ...v }));
}

/** Remove o vértice `index` dos vértices intermediários (sem simplificar; quem chama aplica a limpeza). */
export function removeSectionVertex(vertices: readonly Vec2[], index: number): Vec2[] | null {
  if (!Number.isInteger(index) || index < 0 || index >= vertices.length) return null;
  const out = vertices.map((v) => ({ ...v }));
  out.splice(index, 1);
  return out;
}

/** Projeta `at` no trecho `segmentIndex` e insere um vértice na linha, sem mudar o desenho. */
export function insertSectionVertex(
  a: Vec2,
  b: Vec2,
  vertices: readonly Vec2[] | undefined,
  segmentIndex: number,
  at: Vec2,
): Vec2[] | null {
  const path = sectionPathPoints(a, b, vertices);
  if (segmentIndex < 0 || segmentIndex + 1 >= path.length) return null;
  const p = path[segmentIndex]!, q = path[segmentIndex + 1]!;
  if (dist(p, q) < 2 * SECTION_MIN_LENGTH) return null;
  const proj = closestOnSegment(at, p, q);
  if (dist(proj, p) < SECTION_MIN_LENGTH || dist(proj, q) < SECTION_MIN_LENGTH) return null;
  const out = (vertices ?? []).map((v) => ({ ...v }));
  out.splice(segmentIndex, 0, { ...proj });
  return out.length > SECTION_MAX_VERTICES ? null : out;
}

/** Remove o último salto ortogonal reconhecido (ou o último degrau/vértice, se não houver). */
export function removeLastSectionJog(vertices: readonly Vec2[] | undefined): Vec2[] {
  const list = (vertices ?? []).map((v) => ({ ...v }));
  if (list.length === 0) return list;
  // O padrão de salto antigo tem quatro vértices consecutivos; remove o último grupo que fecha um degrau.
  for (let i = list.length - 4; i >= 0; i--) {
    if (isJogGroup(list, i)) {
      list.splice(i, 4);
      return list;
    }
  }
  if (list.length >= 2) list.splice(list.length - 2, 2);
  else list.pop();
  return list;
}

function isJogGroup(list: readonly Vec2[], i: number): boolean {
  if (i + 3 >= list.length) return false;
  const p1 = list[i]!, p2 = list[i + 1]!, p3 = list[i + 2]!, p4 = list[i + 3]!;
  const u = safeUnit(sub(p4, p1));
  if (!u) return false;
  const n = perp(u);
  const d12 = sub(p2, p1), d23 = sub(p3, p2), d34 = sub(p4, p3);
  const u12 = safeUnit(d12), u23 = safeUnit(d23), u34 = safeUnit(d34);
  if (!u12 || !u23 || !u34) return false;
  return Math.abs(cross2(d12, n)) < 1e-4 && Math.abs(cross2(d34, n)) < 1e-4 && Math.abs(dot(u, u23)) > 1 - 1e-6 && dot(u12, u34) < -1 + 1e-4;
}

/**
 * Comprimento digitado de um trecho: a ponta da frente do trecho `segmentIndex` vai para `length` na direção atual dele,
 * e o resto da linha acompanha (translação rígida). A ponta `a` nunca muda; `movedB` diz se a ponta `b` se moveu.
 * Devolve null se o trecho não existe ou o comprimento não é positivo.
 */
export function setSectionSegmentLength(
  a: Vec2,
  b: Vec2,
  vertices: readonly Vec2[] | undefined,
  segmentIndex: number,
  length: number,
): { a: Vec2; b: Vec2; vertices: Vec2[]; movedB: boolean } | null {
  const path = sectionPathPoints(a, b, vertices);
  if (!Number.isInteger(segmentIndex) || segmentIndex < 0 || segmentIndex + 1 >= path.length) return null;
  if (!Number.isFinite(length) || length < SECTION_MIN_LENGTH) return null;
  const p = path[segmentIndex]!, q = path[segmentIndex + 1]!;
  const d = sub(q, p);
  const l = Math.hypot(d.x, d.y);
  const dir = l < 1e-9 ? { x: 1, y: 0 } : { x: d.x / l, y: d.y / l };
  const newQ = add(p, mul(dir, length));
  const delta = sub(newQ, q);
  const next = path.map((v, k) => (k > segmentIndex ? add(v, delta) : { ...v }));
  next[segmentIndex + 1] = newQ;
  const last = path[path.length - 1]!, nextLast = next[next.length - 1]!;
  return {
    a: { ...next[0]! },
    b: { ...nextLast },
    vertices: next.slice(1, -1).map((v) => ({ ...v })),
    movedB: dist(last, nextLast) > 1e-9,
  };
}
