import * as THREE from 'three';
import { cameraDaVista3D, disciplineOfElement, isComponent, planOf, projectSheets, sheetView3DCameraIssue, view3dOf, type GraphicsCategory, type Id, type Project, type SheetViewport } from '@hestia/model';
import { resolveLevel } from '@hestia/engine';
import {
  criarCenaVista3dWasm,
  destruirCenaVista3dWasm,
  linhasOcultasVista3dWasm,
  vista3dWasmCarregado,
  type ParamsVista3dWasm,
} from '@hestia/geom';
import { aplicarCameraNaOrbita, OrbitCamera } from '../model3d/orbit.ts';
import { buildTriBvh, raycastTriBvh, type TriBvh } from '../model3d/triBvh.ts';
import { ModelScene, type VetoresDaCena } from '../model3d/scene3d.ts';
import { emptyParts, type ViewportParts } from './types.ts';

/**
 * Vista 3D vetorial na prancha (decisão 0040). Usa a MESMA montagem da aba 3D (`ModelScene`) e a MESMA câmera
 * (`OrbitCamera`); o que esta etapa acrescenta é só o que a GPU fazia sozinha e o papel não tem: projetar as arestas,
 * decidir quais estão visíveis (linhas ocultas) e recortar no quadro. Nenhuma geometria é recriada: os triângulos e as
 * arestas vêm de `ModelScene.exportarVetores()`, que lê o grupo do modelo que a GPU desenha.
 *
 * Quando o módulo Rust/Wasm (`vista3d_*`) está carregado, a deduplicação, o BVH e o teste de visibilidade (saída
 * antecipada `any_hit`) rodam inteiramente em Rust em uma única travessia. Sem Wasm, a implementação TypeScript abaixo
 * atende com a mesma semântica.
 */

/** Passo de amostragem das arestas no papel, em mm (a saída continua vetorial: isto só decide a visibilidade). */
const PASSO_MM = 0.35;
/** Tinta do desenho impresso, o mesmo tom da planta em papel. */
const TINTA = '#16181c';
/** Espessura das arestas do 3D no papel (mm). */
const TRACO_MM = 0.18;

export interface CenaVetorial {
  trianglePositions: Float32Array;
  triangleIndices: Uint32Array;
  edges: Float32Array;
  box: THREE.Box3;
  bvh: TriBvh | null;
  wasmHandle: number;
}

/**
 * Cena vetorial do projeto, montada uma vez por objeto de projeto. O `ModelScene` é descartado em seguida: ficam só os
 * triângulos, as arestas e o BVH (ou o handle Wasm). Guarda só a última cena: um projeto editado (snapshots no
 * histórico) não retém cenas antigas na memória.
 */
let ultimaCena: { projeto: WeakRef<Project>; isometrico: boolean; cena: CenaVetorial | null } | null = null;
const liberarHandleWasm = new FinalizationRegistry<number>((handle) => {
  destruirCenaVista3dWasm(handle);
});
const liberarCena = new FinalizationRegistry<WeakRef<Project>>((ref) => {
  if (ultimaCena?.projeto === ref) {
    if (ultimaCena.cena?.wasmHandle) destruirCenaVista3dWasm(ultimaCena.cena.wasmHandle);
    ultimaCena = null;
  }
});
const estatisticas = { construcoes: 0, arestasEntrada: 0, arestasSaida: 0, triangulos: 0, bytesTriangulos: 0, bytesIndices: 0, bytesArestas: 0 };

/** Diagnóstico da montagem da vista 3D (testes e medição): construções de cena, arestas antes/depois da deduplicação. */
export function estatisticasVista3d(): {
  construcoes: number;
  arestasEntrada: number;
  arestasSaida: number;
  triangulos: number;
  bytesTriangulos: number;
  bytesIndices: number;
  bytesArestas: number;
} {
  return { ...estatisticas };
}

export function zerarEstatisticasVista3d(): void {
  estatisticas.construcoes = 0;
  estatisticas.arestasEntrada = 0;
  estatisticas.arestasSaida = 0;
  estatisticas.triangulos = 0;
  estatisticas.bytesTriangulos = 0;
  estatisticas.bytesIndices = 0;
  estatisticas.bytesArestas = 0;
}

/** Hash de coordenadas inteiras quantizadas (uint32), para a tabela aberta de arestas sem criar strings. */
function hashPonto(x: number, y: number, z: number): number {
  let h = Math.imul(x | 0, 0x8da6b343) ^ Math.imul(y | 0, 0xd8163841) ^ Math.imul(z | 0, 0xcb1ab31f);
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Converte segmentos planos `[x0, y0, x1, y1, ...]` em `ViewportParts`. */
export function segmentosParaParts(segs: Float32Array): ViewportParts {
  const out = emptyParts();
  const n = Math.floor(segs.length / 4);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    out.paths.push({
      pts: [{ x: segs[o]!, y: segs[o + 1]! }, { x: segs[o + 2]!, y: segs[o + 3]! }],
      closed: false,
      widthMm: TRACO_MM,
      color: TINTA,
    });
  }
  return out;
}

/** Prepara a cena vetorial (Wasm quando carregado; senão TS). `forcarTs` ignora o Wasm (usado pelos testes de paridade). */
export function prepararCenaVetorial(vetores: VetoresDaCena, forcarTs = false): CenaVetorial | null {
  if (vetores.box.isEmpty() || vetores.triangleIndices.length === 0 || vetores.edges.length === 0) return null;

  if (!forcarTs && vista3dWasmCarregado()) {
    const criado = criarCenaVista3dWasm(vetores.trianglePositions, vetores.triangleIndices, vetores.edges);
    if (criado) {
      estatisticas.arestasEntrada = criado.stats.arestasEntrada;
      estatisticas.arestasSaida = criado.stats.arestasSaida;
      estatisticas.triangulos = criado.stats.triangulos;
      estatisticas.bytesTriangulos = vetores.trianglePositions.byteLength;
      estatisticas.bytesIndices = vetores.triangleIndices.byteLength;
      estatisticas.bytesArestas = criado.stats.arestasSaida * 24;
      const cena: CenaVetorial = {
        trianglePositions: new Float32Array(0),
        triangleIndices: new Uint32Array(0),
        edges: new Float32Array(0),
        box: vetores.box.clone(),
        bvh: null,
        wasmHandle: criado.handle,
      };
      liberarHandleWasm.register(cena, criado.handle, cena);
      return cena;
    }
  }

  const entrada = vetores.edges;
  const segmentos = Math.floor(entrada.length / 6);
  let capacidade = 8;
  while (capacidade < segmentos * 2) capacidade <<= 1;
  // Tabela aberta: uint32 guarda o índice do segmento representante + 1 (0 = livre); nenhuma string por aresta.
  const tabela = new Uint32Array(capacidade);
  const representantes = new Uint32Array(segmentos);
  let unicas = 0;
  for (let s = 0; s < segmentos; s++) {
    const i = s * 6;
    const ax = Math.round(entrada[i]! * 1e4), ay = Math.round(entrada[i + 1]! * 1e4), az = Math.round(entrada[i + 2]! * 1e4);
    const bx = Math.round(entrada[i + 3]! * 1e4), by = Math.round(entrada[i + 4]! * 1e4), bz = Math.round(entrada[i + 5]! * 1e4);
    let h = (hashPonto(ax, ay, az) ^ hashPonto(bx, by, bz)) >>> 0;
    h ^= h >>> 16;
    h = Math.imul(h, 0x7feb352d);
    h ^= h >>> 15;
    let slot = h & (capacidade - 1);
    for (;;) {
      const valor = tabela[slot]!;
      if (valor === 0) {
        tabela[slot] = s + 1;
        representantes[unicas++] = s;
        break;
      }
      const j = (valor - 1) * 6;
      const rax = Math.round(entrada[j]! * 1e4), ray = Math.round(entrada[j + 1]! * 1e4), raz = Math.round(entrada[j + 2]! * 1e4);
      const rbx = Math.round(entrada[j + 3]! * 1e4), rby = Math.round(entrada[j + 4]! * 1e4), rbz = Math.round(entrada[j + 5]! * 1e4);
      if (
        (ax === rax && ay === ray && az === raz && bx === rbx && by === rby && bz === rbz) ||
        (ax === rbx && ay === rby && az === rbz && bx === rax && by === ray && bz === raz)
      ) break;
      slot = (slot + 1) & (capacidade - 1);
    }
  }
  const arestas = new Float32Array(unicas * 6);
  for (let k = 0; k < unicas; k++) {
    const origem = representantes[k]! * 6;
    const destino = k * 6;
    for (let j = 0; j < 6; j++) arestas[destino + j] = entrada[origem + j]!;
  }
  vetores.edges = arestas;
  estatisticas.arestasEntrada = segmentos;
  estatisticas.arestasSaida = unicas;
  estatisticas.triangulos = Math.floor(vetores.triangleIndices.length / 3);
  estatisticas.bytesTriangulos = vetores.trianglePositions.byteLength;
  estatisticas.bytesIndices = vetores.triangleIndices.byteLength;
  estatisticas.bytesArestas = arestas.byteLength;
  const bvh = buildTriBvh(vetores.trianglePositions, vetores.triangleIndices);
  return { trianglePositions: vetores.trianglePositions, triangleIndices: vetores.triangleIndices, edges: arestas, box: vetores.box, bvh, wasmHandle: 0 };
}

/** Libera imediatamente o handle Wasm associado a uma cena vetorial (quando descartada). */
export function liberarCenaVetorial(cena: CenaVetorial | null): void {
  if (!cena || cena.wasmHandle === 0) return;
  liberarHandleWasm.unregister(cena);
  destruirCenaVista3dWasm(cena.wasmHandle);
  cena.wasmHandle = 0;
}

/** Categorias que ficam fora do isométrico de instalações (o edifício como contexto não esconde os tubos). */
const CATEGORIAS_DO_EDIFICIO: readonly GraphicsCategory[] = [
  'wall', 'door', 'window', 'floor', 'slab', 'roof', 'stair', 'railing', 'brise', 'vegetacao', 'mass', 'site', 'lot',
  'room', 'annotation', 'generic', 'column', 'beam', 'footing', 'ceiling', 'ramp', 'pool', 'component',
];
/** O projeto tem alguma instalação (tubulação, aparelho, dispositivo ou equipamento MEP)? */
function temInstalacoes(p: Project): boolean {
  return Object.values(p.elements).some((e) => {
    if (!isComponent(e)) return false;
    const d = disciplineOfElement(e, p);
    return d !== 'arquitetura' && d !== 'estrutura';
  });
}

/** A vista está numa prancha hidrossanitária (pela disciplina da prancha ou por uma planta dessa disciplina nela)? */
export function emPranchaHidrossanitaria(p: Project, viewportId: Id): boolean {
  const s = projectSheets(p).find((x) => x.viewports.some((v) => v.id === viewportId));
  if (!s) return false;
  if (/hidr|sanit|plumb|fontan/i.test(s.discipline ?? '')) return true;
  return s.viewports.some((v) => v.view.kind === 'plan' && planOf(p, v.view.levelId, v.view.planId).discipline === 'hidrossanitario');
}

/** Monta uma cena própria (sem provedor) e devolve só a geometria vetorial. */
export function construirVetoresVista3d(p: Project, isometrico = false): VetoresDaCena | null {
  const vista = view3dOf(p);
  // Isométrico das instalações: na prancha hidrossanitária, com tubos/aparelhos no projeto, a vista mostra a rede em primeiro plano; o edifício
  // (paredes, pisos, lajes, esquadrias) sai da frente para não esconder a tubulação atrás das paredes.
  let overrides = vista.overrides;
  if (isometrico && temInstalacoes(p)) {
    overrides = { ...overrides };
    for (const cat of CATEGORIAS_DO_EDIFICIO) overrides[cat] = { ...overrides[cat], visible: false };
  }
  const projetoDeLinhas: Project = { ...p, view3d: { ...vista, style: 'hiddenLine', edges: true, overrides } };
  const cena = new ModelScene({ semVegetacao: true });
  try {
    cena.update(projetoDeLinhas, p.levels.map((l) => resolveLevel(projetoDeLinhas, l.id)), { dark: false, edges: true, shadows: false });
    return cena.exportarVetores();
  } finally {
    cena.dispose();
  }
}

function cenaDe(p: Project, isometrico: boolean): CenaVetorial | null {
  if (ultimaCena?.projeto.deref() === p && ultimaCena.isometrico === isometrico) return ultimaCena.cena;
  if (ultimaCena?.cena) liberarCenaVetorial(ultimaCena.cena);
  const out = prepararCenaVetorial(
    construirVetoresVista3d(p, isometrico) ?? { trianglePositions: new Float32Array(), triangleIndices: new Uint32Array(), edges: new Float32Array(), box: new THREE.Box3() },
  );
  estatisticas.construcoes++;
  const ref = new WeakRef(p);
  liberarCena.register(p, ref);
  ultimaCena = { projeto: ref, isometrico, cena: out };
  return out;
}

/** Câmera da vista: o retrato salvo (ponto de vista ou cópia embutida) ou o enquadramento padrão do modelo. */
function cameraDe(p: Project, vp: SheetViewport, box: THREE.Box3): OrbitCamera {
  const orb = new OrbitCamera();
  orb.sceneRadius = box.isEmpty() ? 0 : box.getSize(new THREE.Vector3()).length() / 2;
  const salva = vp.view.kind === '3d' ? cameraDaVista3D(p, vp.view) : null;
  if (salva && sheetView3DCameraIssue(salva) === null) aplicarCameraNaOrbita(orb, salva);
  else {
    orb.fit(box);
    orb.setOrtho(false);
  }
  // A proporção do quadro recorta a vista: é o "crop region" da prancha. A orientação, o alvo e a distância não mudam.
  orb.setAspect(vp.size.w, vp.size.h);
  orb.apply();
  return orb;
}

/**
 * Ajusta o enquadramento 3D à caixa da vista sem mudar direção, alvo nem projeção: se a caixa do modelo não cabe no
 * quadro, afasta a câmera até as oito esquinas ficarem dentro com folga. Assim a prancha mostra o desenho inteiro em
 * vez de recortá-lo na borda (o quadro da vista continua sendo a região de recorte).
 */
function enquadrarNoQuadro(orb: OrbitCamera, box: THREE.Box3, folga = 0.92): void {
  if (box.isEmpty()) return;
  const { min, max } = box;
  const cantos = [
    [min.x, min.y, min.z], [max.x, min.y, min.z], [min.x, max.y, min.z], [max.x, max.y, min.z],
    [min.x, min.y, max.z], [max.x, min.y, max.z], [min.x, max.y, max.z], [max.x, max.y, max.z],
  ] as const;
  const q = new THREE.Vector3();
  const ndc = new THREE.Vector3();
  for (let iter = 0; iter < 8; iter++) {
    orb.apply();
    const cam = orb.camera;
    cam.updateMatrixWorld(true);
    cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
    let maior = 0;
    let atras = false;
    for (const c of cantos) {
      q.set(c[0], c[1], c[2]).applyMatrix4(cam.matrixWorldInverse);
      if (q.z >= -1e-6) {
        atras = true;
        break;
      }
      ndc.set(c[0], c[1], c[2]).project(cam);
      maior = Math.max(maior, Math.abs(ndc.x), Math.abs(ndc.y));
    }
    if (!atras && maior <= folga + 1e-6) return;
    const fator = atras ? 1.5 : Math.max(1.02, maior / folga);
    orb.distance = Math.min(600, orb.distance * fator);
    if (orb.distance >= 600) {
      orb.apply();
      return;
    }
  }
}

/** Calcula os parâmetros planos da câmera/viewport para o kernel Rust. */
export function parametrosDaCameraVista3d(p: Project, vp: SheetViewport, box: THREE.Box3): ParamsVista3dWasm {
  const orb = cameraDe(p, vp, box);
  // Mesmo enquadramento do caminho TS: sem isto o kernel recortaria a vista que o TS mostra inteira.
  enquadrarNoQuadro(orb, box);
  const camera = orb.camera;
  camera.updateMatrixWorld(true);
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
  const viewProj = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const perspectiva = camera instanceof THREE.PerspectiveCamera;
  const diag = box.getSize(new THREE.Vector3()).length();
  const dirCamera = new THREE.Vector3();
  camera.getWorldDirection(dirCamera);
  const dirParaCamera = dirCamera.clone().negate();
  return {
    viewProj: viewProj.elements,
    view: camera.matrixWorldInverse.elements,
    camPos: [camera.position.x, camera.position.y, camera.position.z],
    dirParaCam: [dirParaCamera.x, dirParaCamera.y, dirParaCamera.z],
    perspectiva,
    epsPerto: camera.near * 1.02,
    bias: Math.max(0.002, diag * 1e-5),
    raioMax: diag * 3 + 10,
    vpX: vp.at.x,
    vpY: vp.at.y,
    vpW: vp.size.w,
    vpH: vp.size.h,
  };
}

/** Ponto do mundo em mm de papel (y para cima no papel). */
function paraPapel(
  p: THREE.Vector3,
  viewProj: THREE.Matrix4,
  vp: SheetViewport,
  clip: THREE.Vector4,
  out: { x: number; y: number },
): void {
  clip.set(p.x, p.y, p.z, 1).applyMatrix4(viewProj);
  const inv = 1 / clip.w;
  out.x = vp.at.x + (clip.x * inv * 0.5 + 0.5) * vp.size.w;
  out.y = vp.at.y + (clip.y * inv * 0.5 + 0.5) * vp.size.h;
}

/** Recorte 2D de um segmento contra o quadro da vista (Liang–Barsky), em mm de papel. */
function recortaSegmento(
  a: { x: number; y: number },
  b: { x: number; y: number },
  vp: SheetViewport,
): { a: { x: number; y: number }; b: { x: number; y: number } } | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let t0 = 0;
  let t1 = 1;
  const p = [-dx, dx, -dy, dy];
  const q = [a.x - vp.at.x, vp.at.x + vp.size.w - a.x, a.y - vp.at.y, vp.at.y + vp.size.h - a.y];
  for (let i = 0; i < 4; i++) {
    if (Math.abs(p[i]!) < 1e-12) {
      if (q[i]! < 0) return null;
      continue;
    }
    const r = q[i]! / p[i]!;
    if (p[i]! < 0) t0 = Math.max(t0, r);
    else t1 = Math.min(t1, r);
    if (t0 > t1) return null;
  }
  return {
    a: { x: a.x + dx * t0, y: a.y + dy * t0 },
    b: { x: a.x + dx * t1, y: a.y + dy * t1 },
  };
}

/** Calcula os segmentos visíveis planos `[x0, y0, x1, y1, ...]` a partir de uma cena preparada (Wasm ou TS). */
export function segmentosDeCenaVista3d(cena: CenaVetorial, p: Project, vp: SheetViewport): Float32Array {
  if (cena.wasmHandle !== 0) {
    const res = linhasOcultasVista3dWasm(cena.wasmHandle, parametrosDaCameraVista3d(p, vp, cena.box));
    if (res !== null) return res;
  }
  if (!cena.bvh) return new Float32Array(0);
  const bvh = cena.bvh;
  const orb = cameraDe(p, vp, cena.box);
  enquadrarNoQuadro(orb, cena.box);
  const camera = orb.camera;
  camera.updateMatrixWorld(true);
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
  const viewProj = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);

  const perspectiva = camera instanceof THREE.PerspectiveCamera;
  const epsPerto = camera.near * 1.02;
  const view = camera.matrixWorldInverse;
  const diag = cena.box.getSize(new THREE.Vector3()).length();
  const bias = Math.max(0.002, diag * 1e-5);
  const raioMax = diag * 3 + 10;

  const dirCamera = new THREE.Vector3();
  camera.getWorldDirection(dirCamera);
  const dirParaCamera = dirCamera.clone().negate();
  const camPos = camera.position.clone();
  const raio = new THREE.Ray();
  const dir = new THREE.Vector3();

  const visivel3D = (pt: THREE.Vector3): boolean => {
    if (perspectiva) {
      dir.copy(camPos).sub(pt);
      const dist = dir.length();
      if (dist <= bias * 2) return false;
      dir.multiplyScalar(1 / dist);
      raio.origin.copy(pt).addScaledVector(dir, bias);
      raio.direction.copy(dir);
      return raycastTriBvh(bvh, raio, Math.max(0, dist - 2 * bias), THREE.DoubleSide) === null;
    }
    raio.origin.copy(pt).addScaledVector(dirParaCamera, bias);
    raio.direction.copy(dirParaCamera);
    return raycastTriBvh(bvh, raio, raioMax, THREE.DoubleSide) === null;
  };

  const out: number[] = [];
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const q = new THREE.Vector3();
  const clip4 = new THREE.Vector4();
  const pa = { x: 0, y: 0 };
  const pb = { x: 0, y: 0 };
  const p0 = { x: 0, y: 0 };
  const p1 = { x: 0, y: 0 };
  const vv = new THREE.Vector3();

  const edges = cena.edges;
  for (let i = 0; i + 5 < edges.length; i += 6) {
    a.set(edges[i]!, edges[i + 1]!, edges[i + 2]!);
    b.set(edges[i + 3]!, edges[i + 4]!, edges[i + 5]!);
    vv.copy(a).applyMatrix4(view);
    const da = -vv.z;
    vv.copy(b).applyMatrix4(view);
    const db = -vv.z;
    if (da < epsPerto && db < epsPerto) continue;
    if (da < epsPerto) a.lerp(b, (epsPerto - da) / (db - da));
    else if (db < epsPerto) b.lerp(a, 1 - (epsPerto - da) / (db - da));
    paraPapel(a, viewProj, vp, clip4, pa);
    paraPapel(b, viewProj, vp, clip4, pb);
    if (!Number.isFinite(pa.x) || !Number.isFinite(pb.x)) continue;
    const clip = recortaSegmento(pa, pb, vp);
    if (!clip) continue;

    const comprimentoMm = Math.hypot(clip.b.x - clip.a.x, clip.b.y - clip.a.y);
    if (comprimentoMm < 0.05) continue;
    const visivelEm = (t: number): boolean => {
      q.lerpVectors(a, b, t);
      return visivel3D(q);
    };
    const emitir = (r0: { x: number; y: number }, r1: { x: number; y: number }): void => {
      if (Math.hypot(r1.x - r0.x, r1.y - r0.y) > 0.01) out.push(r0.x, r0.y, r1.x, r1.y);
    };

    const passos = comprimentoMm > 15 ? 4 : 2;
    let todas = true;
    let nenhuma = true;
    for (let k = 0; k <= passos; k++) {
      const v = visivelEm(k / passos);
      if (v) nenhuma = false;
      else todas = false;
    }
    if (nenhuma) continue;
    if (todas) {
      emitir(clip.a, clip.b);
      continue;
    }

    const n = Math.max(1, Math.min(2048, Math.ceil(comprimentoMm / PASSO_MM)));
    const vis: boolean[] = [];
    for (let k = 0; k <= n; k++) vis.push(visivelEm(k / n));
    let k = 0;
    while (k <= n) {
      if (!vis[k]) {
        k++;
        continue;
      }
      let fim = k;
      while (fim + 1 <= n) {
        if (vis[fim + 1]) fim++;
        else if (fim + 2 <= n && vis[fim + 2]) fim += 2;
        else break;
      }
      q.lerpVectors(a, b, k / n);
      paraPapel(q, viewProj, vp, clip4, p0);
      q.lerpVectors(a, b, fim / n);
      paraPapel(q, viewProj, vp, clip4, p1);
      const rc = recortaSegmento(p0, p1, vp);
      if (rc) emitir(rc.a, rc.b);
      k = fim + 1;
    }
  }
  return Float32Array.from(out);
}

/** Calcula os segmentos a partir de vetores brutos (útil no worker e nos testes de paridade). */
export function vista3dPartsDeVetores(vetores: VetoresDaCena, p: Project, vp: SheetViewport, forcarTs = false): ViewportParts {
  const cena = prepararCenaVetorial(vetores, forcarTs);
  if (!cena) return emptyParts();
  try {
    return segmentosParaParts(segmentosDeCenaVista3d(cena, p, vp));
  } finally {
    liberarCenaVetorial(cena);
  }
}

/**
 * Partes da vista 3D para a prancha: caminhos vetoriais em mm de papel, já recortados ao quadro. Sem modelo, devolve
 * vazio (a moldura e a legenda continuam sendo do compositor da prancha).
 */
export function vista3dParts(p: Project, vp: SheetViewport): ViewportParts {
  if (vp.view.kind !== '3d') return emptyParts();
  const cena = cenaDe(p, emPranchaHidrossanitaria(p, vp.id));
  if (!cena) return emptyParts();
  return segmentosParaParts(segmentosDeCenaVista3d(cena, p, vp));
}
