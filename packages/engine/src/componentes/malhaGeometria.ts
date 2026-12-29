import { triangulate, type Vec2 } from '@hestia/geom';
import { mapeamentoDaPeca, type FacePeca } from '@hestia/model';
import type { Malha } from './malha.ts';
import type { PecaResolvida } from './pecas.ts';

/*
 * Geometria da malha triangular das peças (ficha E3-malha): mapeamento do plano da chapa (u, v) e da espessura w para o
 * mundo, tampas e paredes. Só números e `triangulate`; o Rust espelha as mesmas contas.
 */

type Ponto3 = [number, number, number];

/** Vetores unitários (u, v, w) de cada eixo da espessura, no mundo. */
const EIXOS: Record<PecaResolvida['eixo'], { u: Ponto3; v: Ponto3; w: Ponto3 }> = {
  x: { u: [0, 1, 0], v: [0, 0, 1], w: [1, 0, 0] },
  y: { u: [1, 0, 0], v: [0, 0, 1], w: [0, 1, 0] },
  z: { u: [1, 0, 0], v: [0, 1, 0], w: [0, 0, 1] },
};

/** Contorno da peça no plano da chapa; sem contorno, o retângulo `tamanho`. */
export function pontosDoPlano(p: PecaResolvida): readonly number[] {
  if (p.contorno !== null) return p.contorno;
  const [a, b] = p.tamanho;
  return [0, 0, a, 0, a, b, 0, b];
}

/** Ponto (u, v) do plano da chapa, na espessura w, para o mundo. `inclinacao` (rad) gira em torno de `u` na borda v=0. */
export function paraMundo(eixo: PecaResolvida['eixo'], origem: readonly [number, number, number], u: number, v: number, w: number, inclinacao = 0): Ponto3 {
  const [rv, rw] = rotacionarPlano(v, w, inclinacao);
  const e = EIXOS[eixo];
  return [origem[0] + rw * e.w[0] + u * e.u[0] + rv * e.v[0], origem[1] + rw * e.w[1] + u * e.u[1] + rv * e.v[1], origem[2] + rw * e.w[2] + u * e.u[2] + rv * e.v[2]];
}

/** Direção (nu, nv, nw) no espaço do plano para direção no mundo (sem translação), com a inclinação da chapa. */
export function direcaoParaMundo(eixo: PecaResolvida['eixo'], nu: number, nv: number, nw: number, inclinacao = 0): Ponto3 {
  const [rv, rw] = rotacionarPlano(nv, nw, inclinacao);
  const e = EIXOS[eixo];
  return [rw * e.w[0] + nu * e.u[0] + rv * e.v[0], rw * e.w[1] + nu * e.u[1] + rv * e.v[1], rw * e.w[2] + nu * e.u[2] + rv * e.v[2]];
}

/** Rotação da chapa em torno do eixo `u` (na borda v = 0): v fica mais curto e ganha componente em w. */
function rotacionarPlano(v: number, w: number, inclinacao: number): [number, number] {
  if (inclinacao === 0) return [v, w];
  const c = Math.cos(inclinacao);
  const s = Math.sin(inclinacao);
  return [v * c - w * s, v * s + w * c];
}

function normalizar(v: Ponto3): Ponto3 {
  const comprimento = Math.hypot(v[0], v[1], v[2]);
  if (comprimento === 0) return [0, 0, 1];
  return [v[0] / comprimento, v[1] / comprimento, v[2] / comprimento];
}

/** Face da peça a partir da normal da face (eixos locais da família: −Y frente, +Y fundo, −X esq., +X dir., −Z base, +Z topo). */
export function faceDaNormal(normal: readonly [number, number, number] | readonly number[]): FacePeca {
  const x = normal[0] ?? 0;
  const y = normal[1] ?? 0;
  const z = normal[2] ?? 0;
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  const az = Math.abs(z);
  if (ax >= ay && ax >= az) return x >= 0 ? 'dir' : 'esq';
  if (ay >= az) return y >= 0 ? 'fundo' : 'frente';
  return z >= 0 ? 'topo' : 'base';
}

/**
 * UV de caixa (metros) do ponto na face: girada pelo veio da face + rotação da peça e dividida pela escala da peça
 * (metros reais por ladrilho) quando a peça define `mapeamento`. Sem mapeamento, a UV fica em metros, como antes.
 */
function uvDoPonto(p: PecaResolvida, ponto: Ponto3, face: FacePeca): [number, number] {
  const dx = ponto[0] - p.origem[0];
  const dy = ponto[1] - p.origem[1];
  const dz = ponto[2] - p.origem[2];
  let u: number;
  let v: number;
  if (face === 'esq' || face === 'dir') {
    u = dy;
    v = dz;
  } else if (face === 'frente' || face === 'fundo') {
    u = dx;
    v = dz;
  } else {
    u = dx;
    v = dy;
  }
  const mapa = mapeamentoDaPeca(p, face);
  const rot = mapa?.rotacaoGraus;
  if (rot !== undefined && rot !== 0) {
    const rad = (rot * Math.PI) / 180;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    [u, v] = [u * c - v * s, u * s + v * c];
  }
  const escala = mapa?.escalaMetros;
  if (escala !== undefined && escala > 0) {
    u /= escala;
    v /= escala;
  }
  return [u, v];
}

/** Emite um triângulo com vértices próprios e normal unitária; corrige a ordem para a normal sair para fora. */
function empurrarTriangulo(m: Malha, p: PecaResolvida, a: Ponto3, b: Ponto3, c: Ponto3, normal: Ponto3, indicePeca: number): void {
  const u: Ponto3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const v: Ponto3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const cruz: Ponto3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const alinhado = cruz[0] * normal[0] + cruz[1] * normal[1] + cruz[2] * normal[2] >= 0;
  const segundo = alinhado ? b : c;
  const terceiro = alinhado ? c : b;
  const base = m.positions.length / 3;
  // A primeira peça com UV liga as arrays; malhas vazias continuam sem os campos (compatibilidade do contrato).
  if (m.uvs === undefined) m.uvs = [];
  if (m.faceDoTriangulo === undefined) m.faceDoTriangulo = [];
  const face = faceDaNormal(normal);
  for (const ponto of [a, segundo, terceiro]) {
    m.positions.push(ponto[0], ponto[1], ponto[2]);
    m.normals.push(normal[0], normal[1], normal[2]);
    const [uv0, uv1] = uvDoPonto(p, ponto, face);
    m.uvs.push(uv0, uv1);
  }
  m.indices.push(base, base + 1, base + 2);
  m.pecaDoTriangulo.push(indicePeca);
  m.faceDoTriangulo.push(face);
}

/** Tampas inferior (w = 0, normal −w) e superior (w = espessura, normal +w), trianguladas por `triangulate`. */
export function tampas(m: Malha, p: PecaResolvida, pontos: readonly number[], indicePeca: number): void {
  const anel: Vec2[] = [];
  for (let i = 0; i + 1 < pontos.length; i += 2) anel.push({ x: pontos[i]!, y: pontos[i + 1]! });
  if (anel.length < 3) return;
  const plana = triangulate([anel]);
  const normalInferior = normalizar(direcaoParaMundo(p.eixo, 0, 0, -1, p.inclinacao ?? 0));
  const normalSuperior = normalizar(direcaoParaMundo(p.eixo, 0, 0, 1, p.inclinacao ?? 0));
  const inferior: Ponto3[] = [];
  const superior: Ponto3[] = [];
  for (let i = 0; i + 1 < plana.positions.length; i += 2) {
    const u = plana.positions[i]!;
    const v = plana.positions[i + 1]!;
    inferior.push(paraMundo(p.eixo, p.origem, u, v, 0, p.inclinacao ?? 0));
    superior.push(paraMundo(p.eixo, p.origem, u, v, p.espessura, p.inclinacao ?? 0));
  }
  for (let t = 0; t + 2 < plana.indices.length; t += 3) {
    const a = plana.indices[t]!;
    const b = plana.indices[t + 1]!;
    const c = plana.indices[t + 2]!;
    empurrarTriangulo(m, p, inferior[a]!, inferior[b]!, inferior[c]!, normalInferior, indicePeca);
    empurrarTriangulo(m, p, superior[a]!, superior[b]!, superior[c]!, normalSuperior, indicePeca);
  }
}

/** Uma parede (2 triângulos) por aresta do contorno, com a normal para fora do polígono. */
export function paredes(m: Malha, p: PecaResolvida, pontos: readonly number[], indicePeca: number): void {
  const n = Math.floor(pontos.length / 2);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const pu = pontos[i * 2]!;
    const pv = pontos[i * 2 + 1]!;
    const qu = pontos[j * 2]!;
    const qv = pontos[j * 2 + 1]!;
    const du = qu - pu;
    const dv = qv - pv;
    const comprimento = Math.hypot(du, dv);
    if (comprimento < 1e-12) continue;
    const normal = normalizar(direcaoParaMundo(p.eixo, dv / comprimento, -du / comprimento, 0, p.inclinacao ?? 0));
    const a = paraMundo(p.eixo, p.origem, pu, pv, 0, p.inclinacao ?? 0);
    const b = paraMundo(p.eixo, p.origem, qu, qv, 0, p.inclinacao ?? 0);
    const c = paraMundo(p.eixo, p.origem, qu, qv, p.espessura, p.inclinacao ?? 0);
    const d = paraMundo(p.eixo, p.origem, pu, pv, p.espessura, p.inclinacao ?? 0);
    empurrarTriangulo(m, p, a, b, c, normal, indicePeca);
    empurrarTriangulo(m, p, a, c, d, normal, indicePeca);
  }
}

/**
 * Peça curva (laminada/MDF flexível) dobrada em arco: tira de largura `curva.largura`, espessura `p.espessura` e
 * desenvolvimento `curva.arco`, no plano (u, w) com a largura em `v`. A malha é fechada e facetada em segmentos
 * determinísticos (5° por segmento, entre 4 e 128), gerada uma vez e congelada na `Malha`.
 */
function adicionarPecaCurva(m: Malha, p: PecaResolvida, indicePeca: number): void {
  const c = p.curva!;
  const h = p.espessura / 2;
  const L = c.largura;
  const e = EIXOS[p.eixo];
  const [ox, oy, oz] = p.origem;
  const ponto = (theta: number, v: number, t: number): Ponto3 => {
    const s = Math.sin(theta);
    const co = Math.cos(theta);
    const cu = (c.raio + t) * s;
    const cw = c.raio - (c.raio + t) * co;
    return [
      ox + cu * e.u[0] + v * e.v[0] + cw * e.w[0],
      oy + cu * e.u[1] + v * e.v[1] + cw * e.w[1],
      oz + cu * e.u[2] + v * e.v[2] + cw * e.w[2],
    ];
  };
  const direcao = (nu: number, nv: number, nw: number): Ponto3 => normalizar(direcaoParaMundo(p.eixo, nu, nv, nw, 0));
  const quad = (a: Ponto3, b: Ponto3, c2: Ponto3, d: Ponto3, normal: Ponto3): void => {
    empurrarTriangulo(m, p, a, b, c2, normal, indicePeca);
    empurrarTriangulo(m, p, a, c2, d, normal, indicePeca);
  };
  const graus = (c.angulo * 180) / Math.PI;
  const segmentos = Math.max(4, Math.min(128, Math.ceil(graus / 5)));
  const angulo = c.angulo;
  for (let i = 0; i < segmentos; i++) {
    const t0 = (angulo * i) / segmentos;
    const t1 = (angulo * (i + 1)) / segmentos;
    const tm = (t0 + t1) / 2;
    const s = Math.sin(tm);
    const co = Math.cos(tm);
    const radial = direcao(s, 0, -co);
    const oposto: Ponto3 = [-radial[0], -radial[1], -radial[2]];
    // Faces largas (externa e interna).
    quad(ponto(t0, 0, h), ponto(t0, L, h), ponto(t1, L, h), ponto(t1, 0, h), radial);
    quad(ponto(t0, 0, -h), ponto(t0, L, -h), ponto(t1, L, -h), ponto(t1, 0, -h), oposto);
    // Laterais de largura (v = 0 e v = L).
    quad(ponto(t0, 0, -h), ponto(t0, 0, h), ponto(t1, 0, h), ponto(t1, 0, -h), direcao(0, -1, 0));
    quad(ponto(t0, L, -h), ponto(t0, L, h), ponto(t1, L, h), ponto(t1, L, -h), direcao(0, 1, 0));
  }
  // Extremidades do arco (topo θ = 0 e θ = A).
  quad(ponto(0, 0, -h), ponto(0, L, -h), ponto(0, L, h), ponto(0, 0, h), direcao(-1, 0, 0));
  quad(
    ponto(angulo, 0, -h),
    ponto(angulo, L, -h),
    ponto(angulo, L, h),
    ponto(angulo, 0, h),
    direcao(Math.cos(angulo), 0, Math.sin(angulo)),
  );
}

/** Acrescenta à malha o prisma de uma peça (ou a peça curva dobrada em arco), com o índice dela na lista de entrada. */
export function adicionarPeca(m: Malha, p: PecaResolvida, indicePeca: number): void {
  if (p.curva !== undefined) {
    adicionarPecaCurva(m, p, indicePeca);
    return;
  }
  const pontos = pontosDoPlano(p);
  tampas(m, p, pontos, indicePeca);
  paredes(m, p, pontos, indicePeca);
}
