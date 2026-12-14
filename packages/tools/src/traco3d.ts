import type { Vec2 } from '@hestia/geom';
import {
  isBeam,
  isCeiling,
  isComponent,
  isFloor,
  isFurniture,
  isSlab,
  isWall,
  levelElevation,
  wallTopElevation,
  type Id,
  type Project,
  type ResolvedUnits,
} from '@hestia/model';
import { t as translate, type Lang } from './i18n.ts';
import { parseQuantityText } from './numeric.ts';
import { faceMalha3dEm, pontosMalha3dPerto } from './snapMalha3d.ts';
import { extremosDoTuboAbs } from './tuboGeometria.ts';
import type { Superficie3DInfo } from './types.ts';

/*
 * Inferência do traçado MEP no 3D (T-traço): eixos do mundo, face sob o cursor, referências (extremidade, meio,
 * interseção, alinhamento) e paralelos/perpendiculares a elementos. Funções puras: não alteram o projeto e não lançam.
 * Todos os pontos (início, cursor, referências, resultado) estão em z ABSOLUTO (ver `quadroZ.ts`).
 */

export type V3 = [number, number, number];
export type Eixo3D = 'x' | 'y' | 'z';
export type TipoFace3D = 'parede' | 'laje' | 'piso' | 'forro' | 'componente' | 'movei';

export interface Face3D {
  elementId: Id;
  tipo: TipoFace3D;
  ponto: V3;
  normal: V3;
}

/** O que a inferência escolheu: referência (extremidade, meio, interseção, ponto), eixo do mundo, paralelo/perpendicular, face ou nada (livre). */
export type TipoInferencia3D = 'extremidade' | 'meio' | 'interseccao' | 'ponto' | 'eixo' | 'paralelo' | 'perpendicular' | 'face' | 'centro' | 'aresta' | 'livre';

export interface ResultadoInferenciaTraco3D {
  ponto: V3;
  rotulo: string;
  eixo?: Eixo3D;
  face?: Face3D;
  /** Classe do resultado (para a cor da guia e para o serviço de snap). */
  tipo?: TipoInferencia3D;
  /** Há um elemento alinhado com a direção escolhida ("alinhado com tubo/parede"). */
  alinhado?: boolean;
}

export interface OpcoesInferenciaTraco3D {
  projeto: Project;
  inicio: readonly [number, number, number];
  cursor: readonly [number, number, number];
  /** Tolerância em metros (a mesma do snap 3D, derivada dos pixels do cursor). */
  toleranciaM: number;
  /** Eixo escolhido pelas setas ou travado com Shift. */
  forcar?: Eixo3D | null;
  /** Face ativa do traçado (a do primeiro clique); mantém o traço no plano dela. */
  face?: Face3D | null;
  /** Face sob o cursor agora (tem prioridade sobre a ativa). */
  faceSobCursor?: Face3D | null;
  lang?: Lang;
}

const EPS = 1e-9;

const sub = (a: readonly number[], b: readonly number[]): V3 => [a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!];
const add = (a: readonly number[], b: readonly number[]): V3 => [a[0]! + b[0]!, a[1]! + b[1]!, a[2]! + b[2]!];
const mul = (a: readonly number[], f: number): V3 => [a[0]! * f, a[1]! * f, a[2]! * f];
const dot = (a: readonly number[], b: readonly number[]): number => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
const len = (a: readonly number[]): number => Math.hypot(a[0]!, a[1]!, a[2]!);
const dist = (a: readonly number[], b: readonly number[]): number => len(sub(a, b));
const norm = (a: readonly number[]): V3 | null => {
  const n = len(a);
  return n > EPS ? [a[0]! / n, a[1]! / n, a[2]! / n] : null;
};

/** Rótulo da face no idioma da interface. */
function rotuloDaFace(face: Face3D, lang: Lang): string {
  const chave = face.tipo === 'parede'
    ? 'tl_3d_face_wall'
    : face.tipo === 'laje'
      ? 'tl_3d_face_slab'
      : face.tipo === 'forro'
        ? 'tl_3d_face_ceiling'
        : face.tipo === 'componente'
          ? 'tl_3d_face_component'
          : face.tipo === 'movei'
            ? 'tl_3d_face_furniture'
            : 'tl_3d_face_floor';
  return translate(lang, chave);
}

/** Classifica a superfície sob o cursor em face de parede, laje, piso ou forro, com o plano dela. */
export function faceDaSuperficie(p: Project, hit: Superficie3DInfo | null | undefined): Face3D | null {
  if (!hit) return null;
  const e = p.elements[hit.elementId];
  if (!e) return null;
  const ponto: V3 = [hit.ponto[0], hit.ponto[1], hit.ponto[2]];
  if (isWall(e)) {
    // O topo da parede é uma face horizontal (o raio que o toca define o plano na cota do topo, que é o apoio das vigas).
    if (Math.abs(hit.ponto[2] - wallTopElevation(p, e)) <= 0.02) {
      return { elementId: e.id, tipo: 'parede', ponto, normal: [0, 0, 1] };
    }
    const d = norm([e.b.x - e.a.x, e.b.y - e.a.y, 0]);
    if (!d) return null;
    return { elementId: e.id, tipo: 'parede', ponto, normal: [-d[1], d[0], 0] };
  }
  if (isSlab(e)) return { elementId: e.id, tipo: 'laje', ponto, normal: [0, 0, 1] };
  if (isFloor(e)) return { elementId: e.id, tipo: 'piso', ponto, normal: [0, 0, 1] };
  if (isCeiling(e)) return { elementId: e.id, tipo: 'forro', ponto, normal: [0, 0, 1] };
  // Componente de família e móvel importado: a face vem do triângulo da malha sob o ponto (normal própria).
  if (isComponent(e) || isFurniture(e)) {
    const f = faceMalha3dEm(p, e.id, ponto);
    if (!f) return null;
    return { elementId: e.id, tipo: isComponent(e) ? 'componente' : 'movei', ponto, normal: f.normal };
  }
  return null;
}

/** Projeta `ponto` no plano da face. */
export function projetarNoPlano(face: Face3D, ponto: readonly [number, number, number]): V3 {
  const n = norm(face.normal) ?? [0, 0, 1];
  const s = dot(sub(ponto, face.ponto), n);
  return sub(ponto, mul(n, s)) as V3;
}

interface Referencia {
  ponto: V3;
  rotulo: string;
  tipo: 'tubo' | 'parede' | 'ponto' | 'componente' | 'movei';
  /** Natureza do ponto (para classificar o resultado). */
  natureza: 'extremidade' | 'meio' | 'interseccao' | 'ponto';
}

interface Candidato {
  dir: V3;
  rotulo: string;
  prioridade: number;
  eixo?: Eixo3D;
  /** 'paralelo'/'perpendicular' a um elemento (ausente nos eixos do mundo). */
  relacao?: 'paralelo' | 'perpendicular';
}

const EIXOS: Array<{ eixo: Eixo3D; dir: V3 }> = [
  { eixo: 'x', dir: [1, 0, 0] },
  { eixo: 'y', dir: [0, 1, 0] },
  { eixo: 'z', dir: [0, 0, 1] },
];

const DEDUPE = 1e-6;

function mesmoPonto(a: readonly number[], b: readonly number[]): boolean {
  return dist(a, b) <= DEDUPE;
}

function adicionarReferencia(lista: Referencia[], r: Referencia): void {
  if (lista.some((x) => mesmoPonto(x.ponto, r.ponto) && x.rotulo === r.rotulo)) return;
  lista.push(r);
}

/** Closest points between two 3D segments; returns the meeting point if they really cross. */
function cruzamento(a1: V3, b1: V3, a2: V3, b2: V3, tol: number): V3 | null {
  const d1 = sub(b1, a1);
  const d2 = sub(b2, a2);
  const w0 = sub(a1, a2);
  const a = dot(d1, d1);
  const b = dot(d1, d2);
  const c = dot(d2, d2);
  const d = dot(d1, w0);
  const e = dot(d2, w0);
  const den = a * c - b * b;
  if (a < EPS || c < EPS || Math.abs(den) < EPS) return null;
  const s = (b * e - c * d) / den;
  const t = (a * e - b * d) / den;
  if (s < 0 || s > 1 || t < 0 || t > 1) return null;
  const p1 = add(a1, mul(d1, s));
  const p2 = add(a2, mul(d2, t));
  return dist(p1, p2) <= tol ? mul(add(p1, p2), 0.5) as V3 : null;
}

function referenciasProximas(p: Project, cursor: readonly [number, number, number], tol: number, lang: Lang): Referencia[] {
  const out: Referencia[] = [];
  const tubosPerto: Array<{ a: V3; b: V3 }> = [];
  const raio = Math.max(2, tol * 20);
  for (const el of Object.values(p.elements)) {
    if (isComponent(el)) {
      const ext = extremosDoTuboAbs(p, el);
      if (ext) {
        const a: V3 = [ext.a[0], ext.a[1], ext.a[2]];
        const b: V3 = [ext.b[0], ext.b[1], ext.b[2]];
        adicionarReferencia(out, { ponto: a, rotulo: translate(lang, 'tl_3d_ref_endpoint'), tipo: 'tubo', natureza: 'extremidade' });
        adicionarReferencia(out, { ponto: b, rotulo: translate(lang, 'tl_3d_ref_endpoint'), tipo: 'tubo', natureza: 'extremidade' });
        adicionarReferencia(out, { ponto: mul(add(a, b), 0.5) as V3, rotulo: translate(lang, 'tl_3d_ref_midpoint'), tipo: 'tubo', natureza: 'meio' });
        if (dist(mul(add(a, b), 0.5), cursor) <= raio) tubosPerto.push({ a, b });
      } else {
        const q: V3 = [el.x, el.y, el.z + levelElevation(p, el.levelId)];
        if (dist(q, cursor) <= raio) adicionarReferencia(out, { ponto: q, rotulo: translate(lang, 'tl_3d_ref_point'), tipo: 'ponto', natureza: 'ponto' });
      }
      continue;
    }
    if (isWall(el)) {
      const a: V3 = [el.a.x, el.a.y, cursor[2]];
      const b: V3 = [el.b.x, el.b.y, cursor[2]];
      adicionarReferencia(out, { ponto: a, rotulo: translate(lang, 'tl_3d_ref_endpoint'), tipo: 'parede', natureza: 'extremidade' });
      adicionarReferencia(out, { ponto: b, rotulo: translate(lang, 'tl_3d_ref_endpoint'), tipo: 'parede', natureza: 'extremidade' });
      adicionarReferencia(out, { ponto: mul(add(a, b), 0.5) as V3, rotulo: translate(lang, 'tl_3d_ref_midpoint'), tipo: 'parede', natureza: 'meio' });
    } else if (isBeam(el)) {
      const a: V3 = [el.a.x, el.a.y, cursor[2]];
      const b: V3 = [el.b.x, el.b.y, cursor[2]];
      adicionarReferencia(out, { ponto: mul(add(a, b), 0.5) as V3, rotulo: translate(lang, 'tl_3d_ref_midpoint'), tipo: 'ponto', natureza: 'meio' });
    }
  }
  // Interseção entre eixos de tubos próximos: um ponto de referência que não é ponta nem meio.
  for (let i = 0; i < tubosPerto.length; i++) {
    for (let j = i + 1; j < tubosPerto.length; j++) {
      const t1 = tubosPerto[i]!;
      const t2 = tubosPerto[j]!;
      const q = cruzamento(t1.a, t1.b, t2.a, t2.b, Math.max(0.03, tol * 0.5));
      if (q && dist(q, cursor) <= raio) adicionarReferencia(out, { ponto: q, rotulo: translate(lang, 'tl_3d_ref_intersection'), tipo: 'tubo', natureza: 'interseccao' });
    }
  }
  // Imãs de malha (componentes de família e móveis importados): só os vértices e meios de aresta perto do cursor, pelo
  // índice espacial do projeto. A face desses elementos é tratada em `faceDaSuperficie`.
  pontosMalha3dPerto(p, cursor, Math.max(tol, 0.05) * 1.5, (q) => {
    const rotulo = translate(lang, q.kind === 'endpoint' ? 'tl_3d_ref_endpoint' : 'tl_3d_ref_midpoint');
    adicionarReferencia(out, { ponto: q.p, rotulo, tipo: q.alvo, natureza: q.kind === 'endpoint' ? 'extremidade' : 'meio' });
  });
  return out;
}

/** Referência sob o cursor (a mais próxima dentro da tolerância), com o rótulo do que ela é. */
function referenciaSobCursor(refs: readonly Referencia[], cursor: V3, tol: number): Referencia | null {
  let melhor: Referencia | null = null;
  let dMin = Infinity;
  for (const r of refs) {
    const d = dist(r.ponto, cursor);
    if (d <= tol && d < dMin) {
      dMin = d;
      melhor = r;
    }
  }
  return melhor;
}

function candidatoEixo(eixo: Eixo3D, lang: Lang): Candidato {
  return {
    dir: EIXOS.find((e) => e.eixo === eixo)!.dir,
    rotulo: eixo === 'x' ? translate(lang, 'tl_3d_axis_x') : eixo === 'y' ? translate(lang, 'tl_3d_axis_y') : translate(lang, 'tl_3d_axis_z'),
    prioridade: 0,
    eixo,
  };
}

function direcaoDeParede(el: { a: Vec2; b: Vec2 }): V3 | null {
  return norm([el.b.x - el.a.x, el.b.y - el.a.y, 0]);
}

function candidatosDeElemento(p: Project, inicio: V3, cursor: V3, lang: Lang): Candidato[] {
  const out: Candidato[] = EIXOS.map((e) => candidatoEixo(e.eixo, lang));
  const centro = mul(add(inicio, cursor), 0.5) as V3;
  const raio = Math.max(3, dist(inicio, cursor) * 2);
  const nomeTubo = translate(lang, 'tl_3d_ref_pipe');
  const nomeParede = translate(lang, 'tl_3d_ref_wall');
  for (const el of Object.values(p.elements)) {
    if (isComponent(el)) {
      const ext = extremosDoTuboAbs(p, el);
      if (!ext) continue;
      const mid = mul(add(ext.a, ext.b), 0.5);
      if (dist(mid, centro) > raio) continue;
      const d = norm(sub(ext.b, ext.a));
      if (!d) continue;
      out.push({
        dir: d,
        rotulo: translate(lang, 'tl_3d_ref_parallel', { nome: nomeTubo }),
        prioridade: 1,
        relacao: 'paralelo',
      });
      // Perpendicular no plano horizontal do tubo (o vertical tem os eixos do mundo).
      const h = norm([-d[1], d[0], 0]);
      if (h) out.push({ dir: h, rotulo: translate(lang, 'tl_3d_ref_perpendicular', { nome: nomeTubo }), prioridade: 2, relacao: 'perpendicular' });
      continue;
    }
    if (isWall(el) || isBeam(el)) {
      const d = direcaoDeParede(el);
      if (!d) continue;
      const mid: V3 = [(el.a.x + el.b.x) / 2, (el.a.y + el.b.y) / 2, cursor[2]];
      if (dist(mid, centro) > raio) continue;
      out.push({ dir: d, rotulo: translate(lang, 'tl_3d_ref_parallel', { nome: nomeParede }), prioridade: 1, relacao: 'paralelo' });
      const h = norm([-d[1], d[0], 0]);
      if (h) out.push({ dir: h, rotulo: translate(lang, 'tl_3d_ref_perpendicular', { nome: nomeParede }), prioridade: 2, relacao: 'perpendicular' });
    }
  }
  return out;
}

interface DirecaoEscolhida {
  dir: V3;
  rotulo: string;
  eixo?: Eixo3D;
  relacao?: 'paralelo' | 'perpendicular';
}

/** Direção candidata mais próxima do cursor (perpendicular dentro da tolerância); empate fica com o eixo do mundo. */
function escolherDirecao(candidatos: readonly Candidato[], inicio: V3, cursor: V3, tol: number): DirecaoEscolhida | null {
  const delta = sub(cursor, inicio);
  const n = len(delta);
  if (n < 0.02) return null;
  let melhor: { dir: V3; rotulo: string; eixo?: Eixo3D; relacao?: 'paralelo' | 'perpendicular'; score: number } | null = null;
  for (const c of candidatos) {
    const proj = dot(delta, c.dir);
    if (Math.abs(proj) < 0.02) continue;
    const perp = Math.sqrt(Math.max(0, n * n - proj * proj));
    if (perp > tol) continue;
    const dir = mul(c.dir, Math.sign(proj)) as V3;
    const score = perp + c.prioridade * 0.002;
    if (!melhor || score < melhor.score) melhor = { dir, rotulo: c.rotulo, eixo: c.eixo, relacao: c.relacao, score };
  }
  return melhor ? { dir: melhor.dir, rotulo: melhor.rotulo, eixo: melhor.eixo, relacao: melhor.relacao } : null;
}

function alinhadoCom(refs: readonly Referencia[], inicio: V3, dir: V3, tol: number): Referencia | null {
  let melhor: Referencia | null = null;
  let menor = Infinity;
  for (const r of refs) {
    const v = sub(r.ponto, inicio);
    const proj = dot(v, dir);
    if (proj < 0.05) continue;
    const perp = Math.sqrt(Math.max(0, dot(v, v) - proj * proj));
    if (perp <= Math.max(0.02, tol * 0.75) && perp < menor) {
      menor = perp;
      melhor = r;
    }
  }
  if (!melhor) return null;
  // A referência já está na direção: o rótulo diz com o que estamos alinhados (tubo/parede/ponto).
  return melhor;
}

function nomeDoTipo(r: Referencia, lang: Lang): string {
  const chave = r.tipo === 'tubo'
    ? 'tl_3d_ref_pipe'
    : r.tipo === 'parede'
      ? 'tl_3d_ref_wall'
      : r.tipo === 'componente'
        ? 'tl_3d_ref_component'
        : r.tipo === 'movei'
          ? 'tl_3d_ref_furniture'
          : 'tl_3d_ref_point';
  return translate(lang, chave);
}

/**
 * Infere o ponto do traçado 3D a partir do ponto atual:
 * eixo forçado (setas/Shift) > ponto de referência > eixo do mundo ou paralelo/perpendicular a elemento > face.
 */
export function inferirTraco3d(o: OpcoesInferenciaTraco3D): ResultadoInferenciaTraco3D {
  const lang = o.lang ?? 'pt';
  const inicio: V3 = [o.inicio[0], o.inicio[1], o.inicio[2]];
  const cursor: V3 = [o.cursor[0], o.cursor[1], o.cursor[2]];
  const tol = Math.max(0.01, o.toleranciaM);
  const face = o.faceSobCursor ?? o.face ?? null;

  if (o.forcar) {
    const eixo = EIXOS.find((e) => e.eixo === o.forcar)!;
    const proj = dot(sub(cursor, inicio), eixo.dir);
    let ponto = add(inicio, mul(eixo.dir, proj)) as V3;
    if (dist(ponto, inicio) < 0.02) ponto = add(inicio, mul(eixo.dir, Math.max(tol, 0.2))) as V3;
    if (face) ponto = projetarNoPlano(face, ponto);
    return { ponto, rotulo: candidatoEixo(o.forcar, lang).rotulo, eixo: o.forcar, tipo: 'eixo', ...(face ? { face } : {}) };
  }

  const refs = referenciasProximas(o.projeto, cursor, tol, lang);
  const direta = referenciaSobCursor(refs, cursor, tol);
  if (direta) {
    const ponto = face ? projetarNoPlano(face, direta.ponto) : direta.ponto;
    return { ponto, rotulo: direta.rotulo, tipo: direta.natureza, ...(face ? { face } : {}) };
  }

  const escolhida = escolherDirecao(candidatosDeElemento(o.projeto, inicio, cursor, lang), inicio, cursor, tol);
  if (escolhida) {
    const proj = Math.abs(dot(sub(cursor, inicio), escolhida.dir));
    let ponto = add(inicio, mul(escolhida.dir, proj)) as V3;
    const alinhado = alinhadoCom(refs, inicio, escolhida.dir, tol);
    const rotulo = alinhado
      ? `${escolhida.eixo ? escolhida.rotulo + ' · ' : ''}${translate(lang, 'tl_3d_ref_aligned', { nome: nomeDoTipo(alinhado, lang) })}`
      : escolhida.rotulo;
    if (face) ponto = projetarNoPlano(face, ponto);
    return { ponto, rotulo, tipo: escolhida.eixo ? 'eixo' : (escolhida.relacao ?? 'eixo'), ...(alinhado ? { alinhado: true } : {}), ...(escolhida.eixo ? { eixo: escolhida.eixo } : {}), ...(face ? { face } : {}) };
  }

  if (face) return { ponto: projetarNoPlano(face, cursor), rotulo: rotuloDaFace(face, lang), tipo: 'face', face };
  return { ponto: cursor, rotulo: '', tipo: 'livre', ...(face ? { face } : {}) };
}

/** Lê a coordenada relativa `x;y;z` (também aceita `x;y`, com z = 0), nas unidades do projeto. */
export function lerCoordenadaRelativa(text: string, units: ResolvedUnits): V3 | null {
  if (!text.includes(';')) return null;
  const partes = text.split(';').map((s) => s.trim());
  if (partes.length < 2 || partes.length > 3 || partes.some((s) => s === '')) return null;
  const valores = partes.map((s) => parseQuantityText(s, units, 'length'));
  if (valores.some((v) => v === null)) return null;
  const [x, y, z] = valores as number[];
  const ponto: V3 = [x!, y!, z ?? 0];
  return len(ponto) < EPS ? null : ponto;
}
