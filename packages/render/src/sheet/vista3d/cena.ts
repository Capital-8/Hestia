import * as THREE from 'three';
import { view3dOf, type Project } from '@hestia/model';
import { resolveLevel } from '@hestia/engine';
import { criarCenaVista3dWasm, destruirCenaVista3dWasm, vista3dWasmCarregado } from '@hestia/geom';
import { buildTriBvh, type TriBvh } from '../../model3d/triBvh.ts';
import { ModelScene, type VetoresDaCena } from '../../model3d/scene3d.ts';
import { emptyParts, type ViewportParts } from '../types.ts';

export const PASSO_MM = 0.35;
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
let ultimaCena: { projeto: WeakRef<Project>; cena: CenaVetorial | null } | null = null;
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

/** Monta uma cena própria (sem provedor) e devolve só a geometria vetorial. */
export function construirVetoresVista3d(p: Project): VetoresDaCena | null {
  const vista = view3dOf(p);
  const projetoDeLinhas: Project = { ...p, view3d: { ...vista, style: 'hiddenLine', edges: true } };
  const cena = new ModelScene({ semVegetacao: true });
  try {
    cena.update(projetoDeLinhas, p.levels.map((l) => resolveLevel(projetoDeLinhas, l.id)), { dark: false, edges: true, shadows: false });
    return cena.exportarVetores();
  } finally {
    cena.dispose();
  }
}

export function cenaDe(p: Project): CenaVetorial | null {
  if (ultimaCena?.projeto.deref() === p) return ultimaCena.cena;
  if (ultimaCena?.cena) liberarCenaVetorial(ultimaCena.cena);
  const out = prepararCenaVetorial(
    construirVetoresVista3d(p) ?? { trianglePositions: new Float32Array(), triangleIndices: new Uint32Array(), edges: new Float32Array(), box: new THREE.Box3() },
  );
  estatisticas.construcoes++;
  const ref = new WeakRef(p);
  liberarCena.register(p, ref);
  ultimaCena = { projeto: ref, cena: out };
  return out;
}

