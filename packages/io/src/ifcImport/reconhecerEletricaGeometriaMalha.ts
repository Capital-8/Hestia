import { applyMat, add3, composeMat, dot3, len3, mul3, pt3, sub3, type IfcFile, type Mat, type Pt3 } from './ifc.ts';
import type { StepEntity } from './step.ts';
import type { Body } from './geometry.ts';
import { axisPlacementMemo, directionMemo, placementDoProduto } from './reconhecerEletricaGeometriaLimites.ts';

/** Retângulo alinhado aos eixos (m). */
export interface Limites3D {
  min: Pt3;
  max: Pt3;
  centro: Pt3;
}

export interface SegmentoReta {
  a: Pt3;
  b: Pt3;
  diametro: number;
  comprimento: number;
}

const CHAVE_ARRASTA = (v: number): string => Math.round(v * 1e6).toString();

/** Caixa envolvente do corpo (m): triângulos e, se não houver, prismas. */
export function limitesDoCorpo(body: Body): Limites3D | null {
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  const incluir = (x: number, y: number, z: number): void => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  };
  const t = body.tris;
  for (let i = 0; i + 2 < t.length; i += 3) incluir(t[i]!, t[i + 1]!, t[i + 2]!);
  if (minX === Infinity) {
    for (const p of body.prisms) {
      for (const loop of p.loops) for (const q of loop) {
        incluir(q.x, q.y, p.z0);
        incluir(q.x, q.y, p.z1);
      }
    }
  }
  if (minX === Infinity) return null;
  return {
    min: pt3(minX, minY, minZ),
    max: pt3(maxX, maxY, maxZ),
    centro: pt3((minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2),
  };
}

/** Vértices únicos dos triângulos (célula de 1 µm) para os cálculos de eixo. */
function verticesUnicos(body: Body): Pt3[] {
  const vistos = new Set<string>();
  const out: Pt3[] = [];
  const t = body.tris;
  for (let i = 0; i + 2 < t.length; i += 3) {
    const x = t[i]!, y = t[i + 1]!, z = t[i + 2]!;
    const key = `${CHAVE_ARRASTA(x)},${CHAVE_ARRASTA(y)},${CHAVE_ARRASTA(z)}`;
    if (vistos.has(key)) continue;
    vistos.add(key);
    out.push(pt3(x, y, z));
  }
  return out;
}

/** Autovetor principal da nuvem (potência sobre a covariância 3×3). */
function eixoPrincipal(pontos: readonly Pt3[], centro: Pt3): Pt3 | null {
  let xx = 0, xy = 0, xz = 0, yy = 0, yz = 0, zz = 0;
  for (const p of pontos) {
    const dx = p.x - centro.x, dy = p.y - centro.y, dz = p.z - centro.z;
    xx += dx * dx; xy += dx * dy; xz += dx * dz;
    yy += dy * dy; yz += dy * dz; zz += dz * dz;
  }
  const aplica = (v: Pt3): Pt3 => pt3(xx * v.x + xy * v.y + xz * v.z, xy * v.x + yy * v.y + yz * v.z, xz * v.x + yz * v.y + zz * v.z);
  // Vetor inicial: direção de maior variância diagonal (evita estagnar em autovetor nulo).
  let u = Math.abs(xx) >= Math.abs(yy) && Math.abs(xx) >= Math.abs(zz) ? pt3(1, 0, 0) : Math.abs(yy) >= Math.abs(zz) ? pt3(0, 1, 0) : pt3(0, 0, 1);
  for (let i = 0; i < 32; i++) {
    const w = aplica(u);
    const l = len3(w);
    if (l < 1e-15) return null;
    u = mul3(w, 1 / l);
  }
  return u;
}

function basePerpendicular(u: Pt3): [Pt3, Pt3] {
  const ref = Math.abs(u.z) < 0.9 ? pt3(0, 0, 1) : pt3(1, 0, 0);
  const vHint = pt3(u.y * ref.z - u.z * ref.y, u.z * ref.x - u.x * ref.z, u.x * ref.y - u.y * ref.x);
  const v = mul3(vHint, 1 / (len3(vHint) || 1));
  const w = pt3(u.y * v.z - u.z * v.y, u.z * v.x - u.x * v.z, u.x * v.y - u.y * v.x);
  return [v, w];
}

/** A partir dos triângulos: eixo reto (start/fim no centro das tampas), diâmetro e comprimento. Rejeita curvas e bicos. */
export function segmentoRetaDaMalha(body: Body): SegmentoReta | null {
  const pts = verticesUnicos(body);
  if (pts.length < 4) return null;
  let cx = 0, cy = 0, cz = 0;
  for (const p of pts) { cx += p.x; cy += p.y; cz += p.z; }
  const centro = pt3(cx / pts.length, cy / pts.length, cz / pts.length);
  const u = eixoPrincipal(pts, centro);
  if (!u) return null;
  const proj = pts.map((p) => dot3(sub3(p, centro), u));
  const minP = Math.min(...proj);
  const maxP = Math.max(...proj);
  const L = maxP - minP;
  if (!(L > 1e-4)) return null;
  const [v, w] = basePerpendicular(u);

  // Retidão: o centro médio da seção em cada fatia tem de ficar sobre o eixo principal.
  const bins = 8;
  const sx = new Float64Array(bins), sy = new Float64Array(bins), sw = new Float64Array(bins);
  for (let i = 0; i < pts.length; i++) {
    const b = Math.max(0, Math.min(bins - 1, Math.floor(((proj[i]! - minP) / L) * bins)));
    const d = sub3(pts[i]!, centro);
    sx[b] = (sx[b] ?? 0) + dot3(d, v);
    sy[b] = (sy[b] ?? 0) + dot3(d, w);
    sw[b] = (sw[b] ?? 0) + 1;
  }
  let desvio = 0;
  for (let b = 0; b < bins; b++) {
    const n = sw[b] ?? 0;
    if (n < 2) continue;
    const mx = (sx[b] ?? 0) / n, my = (sy[b] ?? 0) / n;
    const m = Math.hypot(mx, my);
    if (m > desvio) desvio = m;
  }
  // A média perpendicular de uma seção de tubo reto fica muito perto do eixo; numa curva o afastamento cresce no meio.
  if (desvio > Math.max(0.005, L * 0.02)) return null;

  // Larguras nos dois eixos perpendiculares: o menor dá o diâmetro/lado do conduto.
  let vMin = Infinity, vMax = -Infinity, wMin = Infinity, wMax = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    const d = sub3(pts[i]!, centro);
    const pv = dot3(d, v), pw = dot3(d, w);
    if (pv < vMin) vMin = pv;
    if (pv > vMax) vMax = pv;
    if (pw < wMin) wMin = pw;
    if (pw > wMax) wMax = pw;
  }
  const diametro = Math.min(vMax - vMin, wMax - wMin);
  if (!(diametro > 1e-4)) return null;
  if (L < diametro * 0.2) return null;

  const tol = Math.max(1e-4, L * 0.01);
  const menorCubic = pts.filter((_, i) => proj[i]! <= minP + tol);
  const maiorCubic = pts.filter((_, i) => proj[i]! >= maxP - tol);
  const media = (arr: Pt3[]): Pt3 => {
    let x = 0, y = 0, z = 0;
    for (const p of arr) { x += p.x; y += p.y; z += p.z; }
    const n = arr.length || 1;
    return pt3(x / n, y / n, z / n);
  };
  const a = media(menorCubic.length >= 3 ? menorCubic : pts.slice(0, Math.max(1, Math.min(pts.length, 8))));
  const b = media(maiorCubic.length >= 3 ? maiorCubic : pts.slice(-Math.max(1, Math.min(pts.length, 8))));
  // Usa o centro das tampas projetado nos planos extremos: mantém as pontas a menos de 1 cm das originais.
  const pa = add3(a, mul3(u, minP - dot3(sub3(a, centro), u)));
  const pb = add3(b, mul3(u, maxP - dot3(sub3(b, centro), u)));
  const comprimento = len3(sub3(pb, pa));
  if (!(comprimento > 1e-4)) return null;
  return { a: pa, b: pb, diametro, comprimento };
}

export interface ExtrusaoReta {
  a: Pt3;
  b: Pt3;
  diametro: number;
}

/** Percorre os itens da representação do corpo, desdobrando itens mapeados simples. */
export function extrusoesDoItem(f: IfcFile, item: StepEntity, mat: Mat, out: ExtrusaoReta[], depth = 0): boolean {
  if (depth > 6) return false;
  if (item.type === 'IFCEXTRUDEDAREASOLID') {
    const profile = f.ent(item, 0);
    if (!profile) return false;
    const L = f.units.length;
    let diametro = 0;
    if (profile.type === 'IFCCIRCLEPROFILEDEF') {
      const r = (f.num(profile, 3) ?? 0) * L;
      diametro = 2 * r;
    } else if (profile.type === 'IFCRECTANGLEPROFILEDEF') {
      const x = (f.num(profile, 3) ?? 0) * L;
      const y = (f.num(profile, 4) ?? 0) * L;
      diametro = Math.min(x, y);
    } else {
      return false;
    }
    const p2 = f.ent(profile, 2);
    const offset = p2 ? (f.point(p2.args[0]) ?? pt3(0, 0, 0)) : pt3(0, 0, 0);
    const local = composeMat(mat, axisPlacementMemo(f, item.args[1]));
    const dirLocal = directionMemo(f, item.args[2], pt3(0, 0, 1));
    const depthM = (f.num(item, 3) ?? 0) * L;
    if (!(depthM > 0) || !(diametro > 0)) return false;
    const linear: Mat = { o: pt3(0, 0, 0), x: local.x, y: local.y, z: local.z };
    const a = applyMat(local, pt3(offset.x, offset.y, 0));
    const dir = applyMat(linear, dirLocal);
    const b = add3(a, mul3(dir, depthM));
    out.push({ a, b, diametro });
    return true;
  }
  if (item.type === 'IFCMAPPEDITEM') {
    const source = f.ent(item, 0);
    if (!source) return false;
    const origin = f.axisPlacement(source.args[0]);
    const rep = f.ent(source, 1);
    const target = f.ent(item, 1);
    let targetMat: Mat = { o: pt3(0, 0, 0), x: pt3(1, 0, 0), y: pt3(0, 1, 0), z: pt3(0, 0, 1) };
    if (target && target.type === 'IFCCARTESIANTRANSFORMATIONOPERATOR3D') {
      // Operador simples: translação (Origem) e escala; rotação local é ignorada aqui (o fallback de malha cobre).
      const p = f.point(target.args[2]);
      if (p) targetMat = { ...targetMat, o: p };
    } else if (target && target.type === 'IFCCARTESIANTRANSFORMATIONOPERATOR3D2NDAXES') {
      const p = f.point(target.args[2]);
      if (p) targetMat = { ...targetMat, o: p };
    }
    const m = composeMat(composeMat(mat, origin), targetMat);
    if (!rep) return false;
    let ok = false;
    for (const sub of f.list(rep, 3)) {
      if (extrusoesDoItem(f, sub, m, out, depth + 1)) ok = true;
    }
    return ok;
  }
  // Esferas de junção e outras primitivas não são o eixo do trecho reto: ignoradas de propósito.
  return item.type === 'IFCSPHERE';
}

export function analisarSegmentoRetaDoProduto(f: IfcFile, e: StepEntity): { segmento: SegmentoReta | null; temExtrusoes: boolean } {
  const shape = f.ent(e, 6);
  if (!shape) return { segmento: null, temExtrusoes: false };
  const mat = placementDoProduto(f, e);
  const pieces: ExtrusaoReta[] = [];
  let viuItem = false;
  let falhouItem = false;
  for (const rep of f.list(shape, 2)) {
    if (f.text(rep, 1).toUpperCase() !== 'BODY') continue;
    for (const item of f.list(rep, 3)) {
      viuItem = true;
      const ok = extrusoesDoItem(f, item, mat, pieces, 0);
      if (!ok && item.type !== 'IFCSPHERE') falhouItem = true;
      if (pieces.length > 12) return { segmento: null, temExtrusoes: true };
    }
  }
  if (!viuItem || pieces.length === 0 || falhouItem) return { segmento: null, temExtrusoes: pieces.length > 0 };
  const primeiro = pieces[0]!;
  const d0 = sub3(primeiro.b, primeiro.a);
  const L0 = len3(d0);
  if (!(L0 > 1e-6)) return { segmento: null, temExtrusoes: true };
  const u = mul3(d0, 1 / L0);
  let minT = Infinity, maxT = -Infinity;
  let base: Pt3 | null = null;
  let diametro = 0;
  for (const p of pieces) {
    const d = sub3(p.b, p.a);
    const L = len3(d);
    if (!(L > 1e-6)) return { segmento: null, temExtrusoes: true };
    const up = mul3(d, 1 / L);
    if (Math.abs(dot3(up, u)) < 0.999) return { segmento: null, temExtrusoes: true };
    const ta = dot3(sub3(p.a, primeiro.a), u);
    const tb = dot3(sub3(p.b, primeiro.a), u);
    minT = Math.min(minT, ta, tb);
    maxT = Math.max(maxT, ta, tb);
    if (!base) base = p.a;
    else {
      const off = sub3(p.a, add3(base, mul3(u, dot3(sub3(p.a, base), u))));
      if (len3(off) > 0.01) return { segmento: null, temExtrusoes: true };
    }
    diametro = Math.max(diametro, p.diametro);
  }
  if (!base) return { segmento: null, temExtrusoes: true };
  const origem = add3(base, mul3(u, minT));
  const fim = add3(base, mul3(u, maxT));
  const comprimento = maxT - minT;
  if (!(comprimento > 1e-4)) return { segmento: null, temExtrusoes: true };
  return { segmento: { a: origem, b: fim, diametro, comprimento }, temExtrusoes: true };
}

/** Eixo reto de um conduto representado por uma ou mais extrusões colineares (m): endpoints, diâmetro e comprimento. */
export function segmentoRetaDoProduto(f: IfcFile, e: StepEntity): SegmentoReta | null {
  return analisarSegmentoRetaDoProduto(f, e).segmento;
}

/** Eixo reto a partir do produto IFC, com o corpo triangulado como reserva quando não há extrusão analisável. */
export function segmentoRetaDoIfc(f: IfcFile, e: StepEntity, body: Body | null): SegmentoReta | null {
  const analise = analisarSegmentoRetaDoProduto(f, e);
  if (analise.temExtrusoes) return analise.segmento;
  if (!body || !body.tris.length) return null;
  if (body.unsupported.some((u) => u === 'SweptDiskSolid')) return null;
  return segmentoRetaDaMalha(body);
}
