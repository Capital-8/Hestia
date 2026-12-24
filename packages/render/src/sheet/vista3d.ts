import * as THREE from 'three';
import { view3dOf, type Id, type Project, type SheetViewport } from '@hestia/model';
import { resolveLevel, type ResolvedLevel } from '@hestia/engine';
import { criarCenaVista3dWasm, destruirCenaVista3dWasm, linhasOcultasVista3dWasm, vista3dWasmCarregado } from '@hestia/geom';
import { buildTriBvh, raycastTriBvh, type TriBvh } from '../model3d/triBvh.ts';
import { ModelScene, type EixoDeRede, type VetoresDaCena } from '../model3d/scene3d.ts';
import { emptyParts, type ViewportParts } from './types.ts';
import { silhuetas, cameraDoQuadro, paraPapel, recortaSegmento, parametrosDaCameraVista3d } from './vista3dCamera.ts';
import { CATEGORIAS_DO_EDIFICIO, TINTA, acrescentarRedes, eixosDasRedes, ehDeRede, emPranchaDeInstalacoes, redesDaCenaVista3d, temInstalacoes } from './vista3dRedes.ts';
import { enquadrarPartsNaJanela, projetoDaVista3d } from './vista3dProjeto.ts';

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
/** Espessura das arestas do 3D no papel (mm). */
const TRACO_MM = 0.18;

export interface CenaVetorial {
  trianglePositions: Float32Array;
  triangleIndices: Uint32Array;
  edges: Float32Array;
  box: THREE.Box3;
  /** Caixa usada para enquadramento da câmera (edificação sem terreno vasto). */
  boxEnquadramento: THREE.Box3;
  bvh: TriBvh | null;
  wasmHandle: number;
  /** Eixos das tubulações (isométrico das instalações): não passam pela remoção de linhas ocultas. */
  eixos?: EixoDeRede[] | undefined;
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
export function estatisticasVista3d(): { construcoes: number; arestasEntrada: number; arestasSaida: number; triangulos: number; bytesTriangulos: number; bytesIndices: number; bytesArestas: number } {
  return { ...estatisticas };
}

export function zerarEstatisticasVista3d(): void {
  Object.assign(estatisticas, { construcoes: 0, arestasEntrada: 0, arestasSaida: 0, triangulos: 0, bytesTriangulos: 0, bytesIndices: 0, bytesArestas: 0 });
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

/** Terreno "vasto": em planta, o desenho todo passa deste múltiplo da maior medida da edificação. */
const TERRENO_VASTO = 3;

/**
 * Caixa que a câmera enquadra: o desenho inteiro (um lote comum cabe na moldura); só com terreno vasto, a edificação,
 * para ela não ficar minúscula no quadro.
 */
function caixaDeEnquadramento({ box, boxEdificacao }: VetoresDaCena): THREE.Box3 {
  if (!boxEdificacao || boxEdificacao.isEmpty()) return box.clone();
  const lado = (b: THREE.Box3): number => Math.max(b.max.x - b.min.x, b.max.y - b.min.y);
  return (lado(box) > TERRENO_VASTO * lado(boxEdificacao) ? boxEdificacao : box).clone();
}

/** Prepara a cena vetorial (Wasm quando carregado; senão TS). `forcarTs` ignora o Wasm (usado pelos testes de paridade). */
function prepararCenaSemEixos(vetores: VetoresDaCena, forcarTs = false): CenaVetorial | null {
  if (vetores.box.isEmpty() || vetores.triangleIndices.length === 0 || vetores.edges.length === 0) return null;
  const boxEnquadramento = caixaDeEnquadramento(vetores);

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
        boxEnquadramento,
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
  return { trianglePositions: vetores.trianglePositions, triangleIndices: vetores.triangleIndices, edges: arestas, box: vetores.box, boxEnquadramento, bvh, wasmHandle: 0 };
}

export function prepararCenaVetorial(vetores: VetoresDaCena, forcarTs = false): CenaVetorial | null {
  const cena = prepararCenaSemEixos(vetores, forcarTs || vetores.eixos !== undefined);
  if (!vetores.eixos) return cena;
  // Isométrico só com tubos (nenhuma malha): a cena sem faces ainda desenha os eixos.
  const base = cena ?? { trianglePositions: new Float32Array(0), triangleIndices: new Uint32Array(0), edges: new Float32Array(0), box: vetores.box, boxEnquadramento: vetores.box, bvh: null, wasmHandle: 0 };
  base.eixos = vetores.eixos;
  return base;
}

/** Libera imediatamente o handle Wasm associado a uma cena vetorial (quando descartada). */
export function liberarCenaVetorial(cena: CenaVetorial | null): void {
  if (!cena || cena.wasmHandle === 0) return;
  liberarHandleWasm.unregister(cena);
  destruirCenaVista3dWasm(cena.wasmHandle);
  cena.wasmHandle = 0;
}

/** Monta uma cena própria (sem provedor) e devolve só a geometria vetorial. */
export function construirVetoresVista3d(p: Project, isometrico = false, resolvidos?: ReadonlyMap<Id, ResolvedLevel>): VetoresDaCena | null {
  const vista = view3dOf(p);
  // Isométrico das instalações: numa prancha de instalações, com tubos/aparelhos no projeto, a vista mostra a rede em primeiro plano; o edifício
  // (paredes, pisos, lajes, esquadrias) sai da frente para não esconder a tubulação atrás das paredes.
  let overrides = vista.overrides;
  if (isometrico && temInstalacoes(p)) {
    overrides = { ...overrides };
    for (const cat of CATEGORIAS_DO_EDIFICIO) overrides[cat] = { ...overrides[cat], visible: false };
  }
  const unifilar = isometrico && temInstalacoes(p);
  const elementos = unifilar ? Object.fromEntries(Object.entries(p.elements).filter(([, e]) => !ehDeRede(p, e))) : p.elements;
  const projetoDeLinhas: Project = { ...p, elements: elementos, view3d: { ...vista, style: 'hiddenLine', edges: true, overrides } };
  const cena = new ModelScene({ semVegetacao: true });
  try {
    cena.update(projetoDeLinhas, p.levels.map((l) => resolvidos?.get(l.id) ?? resolveLevel(projetoDeLinhas, l.id)), { dark: false, edges: true, shadows: false });
    const vetores = cena.exportarVetores();
    if (vetores && unifilar) {
      vetores.eixos = eixosDasRedes(p);
      // Os tubos saíram da malha: o enquadramento precisa contar com eles.
      const q = new THREE.Vector3();
      for (const e of vetores.eixos) {
        vetores.box.expandByPoint(q.fromArray(e.a)).expandByPoint(q.fromArray(e.b));
        vetores.boxEdificacao?.expandByPoint(q.fromArray(e.a)).expandByPoint(q.fromArray(e.b));
      }
    }
    return vetores;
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

/** Calcula os segmentos visíveis planos `[x0, y0, x1, y1, ...]` a partir de uma cena preparada (Wasm ou TS). */
export function segmentosDeCenaVista3d(cena: CenaVetorial, p: Project, vp: SheetViewport): Float32Array {
  if (cena.wasmHandle !== 0) {
    const res = linhasOcultasVista3dWasm(cena.wasmHandle, parametrosDaCameraVista3d(p, vp, cena.box, cena.boxEnquadramento));
    if (res !== null) return res;
  }
  if (!cena.bvh) return new Float32Array(0);
  const bvh = cena.bvh;
  const orb = cameraDoQuadro(p, vp, cena);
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

  let edges = cena.edges;
  if (cena.eixos) {
    const contorno = silhuetas(cena.trianglePositions, camPos, perspectiva ? null : dirParaCamera);
    edges = new Float32Array(cena.edges.length + contorno.length);
    edges.set(cena.edges);
    edges.set(contorno, cena.edges.length);
  }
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
    return acrescentarRedes(segmentosParaParts(segmentosDeCenaVista3d(cena, p, vp)), redesDaCenaVista3d(cena, p, vp), vp);
  } finally {
    liberarCenaVetorial(cena);
  }
}

export { parametrosDaCameraVista3d } from './vista3dCamera.ts';
export { acrescentarRedes, emPranchaDeInstalacoes, redesDaCenaVista3d, type RedeNoPapel } from './vista3dRedes.ts';

/**
 * Partes da vista 3D para a prancha: caminhos vetoriais em mm de papel, já recortados ao quadro. Sem modelo, devolve
 * vazio (a moldura e a legenda continuam sendo do compositor da prancha).
 */
export function vista3dParts(p: Project, vp: SheetViewport): ViewportParts {
  if (vp.view.kind !== '3d') return emptyParts();
  const q = projetoDaVista3d(p, vp);
  const cena = cenaDe(q, emPranchaDeInstalacoes(p, vp.id));
  if (!cena) return emptyParts();
  const partes = acrescentarRedes(segmentosParaParts(segmentosDeCenaVista3d(cena, q, vp)), redesDaCenaVista3d(cena, q, vp), vp);
  // O isométrico das redes já enquadra os próprios pontos e leva textos presos a eles: não é reescalado.
  return cena.eixos ? partes : enquadrarPartsNaJanela(partes, vp);
}
