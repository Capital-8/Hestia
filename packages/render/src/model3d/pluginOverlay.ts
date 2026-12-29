/* eslint-disable max-lines -- construtores das cinco camadas de overlay (elements/faces/mesh/lines/points) no mesmo módulo. */
import * as THREE from 'three';
import type { Id, Project } from '@hestia/model';
import type { ElementRange } from './solids.ts';
import { faceHighlightMesh } from './faceHighlight.ts';
import type { FaceHit } from './facePick3d.ts';

/**
 * Camada 3D das sobreposições efêmeras de resultado de plugins (`view.overlay`, docs/plugins/11).
 *
 * Tudo fica num `THREE.Group` próprio, fora do grupo do modelo (`ModelScene.model`), marcado com
 * `userData.semPick = true` (picking por raio/BVH ignora) e sem `userData.ranges` (picking por faixas/ID buffer
 * ignora). Não altera materiais, malhas nem o projeto: só desenha por cima, com profundidade sem escrita e
 * `renderOrder` próprio (antes do realce de seleção/hover). As geometrias e materiais criados aqui são liberados
 * em `limpar`/`dispose` e a cada `atualizar`.
 *
 * Formatos estruturais equivalentes aos de `packages/plugin-api/src/overlay.ts` (o pacote render não depende de
 * plugin-api): `elements` por elemento, `faces` paramétricas (parede/piso/laje via `faceHighlightMesh`), `mesh`,
 * `lines` e `points` em coordenadas de mundo. `faces` de outros tipos/faces desconhecidas degradam em silêncio
 * (contadas em `facesIgnoradas`); a legenda não é desenhada no 3D (fica no contrato/store para a UI).
 */

export const ORDEM_SOBREPOSICAO_PLUGIN = 9;
export const COR_PADRAO_SOBREPOSICAO = '#f59e0b';
export const OPACIDADE_PADRAO_SOBREPOSICAO = 0.55;
export const OPACIDADE_PADRAO_FACE = 0.45;
export const TAMANHO_PADRAO_PONTO = 6;
/** Teto de triângulos extraídos de `elements` por atualização (proteção de memória/tempo em modelos enormes). */
export const MAX_TRIANGULOS_ELEMENTOS = 400_000;

export interface SobreposicaoElementoEstilo {
  color?: string;
  opacity?: number;
}

export type SobreposicaoElementoCor = string | SobreposicaoElementoEstilo;

export interface CamadaSobreposicaoElementos {
  kind: 'elements';
  colors: Record<string, SobreposicaoElementoCor>;
}

export interface FaceSobreposicao {
  elementId: string;
  face: string;
  color: string;
  opacity?: number;
}

export interface CamadaSobreposicaoFaces {
  kind: 'faces';
  faces: FaceSobreposicao[];
}

export interface CamadaSobreposicaoMalha {
  kind: 'mesh';
  positions: number[];
  indices?: number[];
  color?: string;
  opacity?: number;
}

export interface CamadaSobreposicaoLinhas {
  kind: 'lines';
  segments: Array<[[number, number, number], [number, number, number]]>;
  color?: string;
  width?: number;
  opacity?: number;
}

export interface CamadaSobreposicaoPontos {
  kind: 'points';
  points: Array<[number, number, number]>;
  color?: string;
  size?: number;
  opacity?: number;
}

export type CamadaSobreposicao =
  | CamadaSobreposicaoElementos
  | CamadaSobreposicaoFaces
  | CamadaSobreposicaoMalha
  | CamadaSobreposicaoLinhas
  | CamadaSobreposicaoPontos;

export interface LegendaSobreposicao {
  title?: string;
  items: Array<{ color: string; label: string; value?: string | number }>;
}

export interface SobreposicaoPlugin {
  layers: CamadaSobreposicao[];
  legend?: LegendaSobreposicao;
}

export interface EntradaSobreposicaoPlugin {
  pluginId: string;
  overlay: SobreposicaoPlugin;
  rev?: number;
}

/** Fontes aceitas por `ModelScene.setPluginOverlays`: entradas, mapa pluginId→overlay ou registro por chave. */
export type FonteSobreposicoesPlugin =
  | ReadonlyMap<string, SobreposicaoPlugin>
  | readonly EntradaSobreposicaoPlugin[]
  | Readonly<Record<string, SobreposicaoPlugin>>;

interface CorResolvida {
  color: string;
  opacity: number;
}

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

function corSegura(v: unknown, fallback = COR_PADRAO_SOBREPOSICAO): string {
  return typeof v === 'string' && HEX_RE.test(v) ? v : fallback;
}

function opacidadeSegura(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1 ? v : fallback;
}

function resolverEstiloElemento(v: SobreposicaoElementoCor): CorResolvida {
  if (typeof v === 'string') return { color: corSegura(v), opacity: OPACIDADE_PADRAO_SOBREPOSICAO };
  return {
    color: corSegura(v?.color),
    opacity: opacidadeSegura(v?.opacity, OPACIDADE_PADRAO_SOBREPOSICAO),
  };
}

function normalizarFonte(fonte: FonteSobreposicoesPlugin | null | undefined): EntradaSobreposicaoPlugin[] {
  if (!fonte) return [];
  if (Array.isArray(fonte)) {
    return [...(fonte as readonly EntradaSobreposicaoPlugin[])].filter(
      (e): e is EntradaSobreposicaoPlugin => Boolean(e && typeof e.pluginId === 'string' && e.overlay && Array.isArray(e.overlay.layers)),
    );
  }
  if (fonte instanceof Map) {
    const out: EntradaSobreposicaoPlugin[] = [];
    for (const [pluginId, overlay] of fonte) {
      if (overlay && Array.isArray(overlay.layers)) out.push({ pluginId, overlay });
    }
    return out;
  }
  const out: EntradaSobreposicaoPlugin[] = [];
  for (const [pluginId, overlay] of Object.entries(fonte as Record<string, SobreposicaoPlugin>)) {
    if (overlay && Array.isArray(overlay.layers)) out.push({ pluginId, overlay });
  }
  return out;
}

function materialDeFace(color: string, opacity: number): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color: new THREE.Color(color),
    transparent: opacity < 1,
    opacity,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
}

interface OcorrenciaElemento {
  mesh: THREE.Mesh;
  range: ElementRange;
}

/**
 * Extrai os triângulos (mundo) dos elementos pedidos das malhas com `userData.ranges` da cena, agrupados por
 * material (cor+opacidade). Reusa o mesmo caminho das faixas do realce, sem copiar a malha do modelo.
 */
function construirElementos(
  raiz: THREE.Object3D | null,
  cores: ReadonlyMap<Id, CorResolvida>,
  estado: { triangulos: number; truncado: boolean },
): THREE.Mesh[] {
  const malhas: THREE.Mesh[] = [];
  if (!raiz || cores.size === 0) return malhas;
  raiz.updateMatrixWorld(true);
  const pedidos = new Set(cores.keys());
  const porId = new Map<Id, OcorrenciaElemento[]>();
  raiz.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const ranges = mesh.userData?.ranges as ElementRange[] | undefined;
    if (!ranges || ranges.length === 0) return;
    if (mesh.userData?.caixasPick === true || mesh.userData?.ghost === true || mesh.userData?.semRealce === true || mesh.userData?.pluginOverlay === true) return;
    for (const r of ranges) {
      if (!pedidos.has(r.id) || r.count <= 0) continue;
      const lista = porId.get(r.id);
      if (lista) lista.push({ mesh, range: r });
      else porId.set(r.id, [{ mesh, range: r }]);
    }
  });
  if (porId.size === 0) return malhas;

  const porEstilo = new Map<string, { cor: CorResolvida; posicoes: number[] }>();
  const v = new THREE.Vector3();
  const matriz = new THREE.Matrix4();
  const matrizInstancia = new THREE.Matrix4();
  const pushTri = (alvo: number[], a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3): void => {
    alvo.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    estado.triangulos += 1;
  };

  for (const [id, cor] of cores) {
    const ocorrencias = porId.get(id);
    if (!ocorrencias) continue;
    const chave = `${cor.color}|${cor.opacity}`;
    let balde = porEstilo.get(chave);
    if (!balde) {
      balde = { cor, posicoes: [] };
      porEstilo.set(chave, balde);
    }
    for (const { mesh, range } of ocorrencias) {
      if (estado.triangulos >= MAX_TRIANGULOS_ELEMENTOS) {
        estado.truncado = true;
        break;
      }
      const geo = mesh.geometry as THREE.BufferGeometry | undefined;
      const pos = geo?.getAttribute('position') as THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined;
      if (!geo || !pos || pos.count === 0) continue;
      const index = geo.index;
      const totalIndices = index ? index.count : pos.count;
      const dr = geo.drawRange;
      const limiteDraw = Number.isFinite(dr.count) ? Math.max(0, Math.min(totalIndices, dr.start + dr.count)) : totalIndices;
      const inicio = Math.max(0, Math.min(limiteDraw, range.start));
      const fim = Math.max(inicio, Math.min(limiteDraw, range.start + range.count));
      const indices: THREE.Matrix4[] = [];
      if ((mesh as THREE.InstancedMesh).isInstancedMesh) {
        const inst = mesh as THREE.InstancedMesh;
        for (let k = 0; k < inst.count; k++) {
          inst.getMatrixAt(k, matrizInstancia);
          matriz.multiplyMatrices(inst.matrixWorld, matrizInstancia);
          indices.push(matriz.clone());
        }
      } else {
        indices.push(mesh.matrixWorld);
      }
      for (const m of indices) {
        for (let i = inicio; i + 2 < fim; i += 3) {
          if (estado.triangulos >= MAX_TRIANGULOS_ELEMENTOS) {
            estado.truncado = true;
            break;
          }
          const ia = index ? index.getX(i) : i;
          const ib = index ? index.getX(i + 1) : i + 1;
          const ic = index ? index.getX(i + 2) : i + 2;
          if (ia >= pos.count || ib >= pos.count || ic >= pos.count) continue;
          const va = v.fromBufferAttribute(pos, ia).applyMatrix4(m).clone();
          const vb = v.fromBufferAttribute(pos, ib).applyMatrix4(m).clone();
          const vc = v.fromBufferAttribute(pos, ic).applyMatrix4(m).clone();
          pushTri(balde.posicoes, va, vb, vc);
        }
        if (estado.truncado) break;
      }
      if (estado.truncado) break;
    }
    if (estado.truncado) break;
  }

  for (const { cor, posicoes } of porEstilo.values()) {
    if (posicoes.length === 0) continue;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(posicoes, 3));
    const mesh = new THREE.Mesh(geo, materialDeFace(cor.color, cor.opacity));
    mesh.renderOrder = ORDEM_SOBREPOSICAO_PLUGIN;
    mesh.matrixAutoUpdate = false;
    mesh.frustumCulled = false;
    mesh.userData = { pluginOverlay: true, semPick: true, overlayKind: 'elements' };
    malhas.push(mesh);
  }
  return malhas;
}

function construirFaces(
  project: Project | null,
  faces: FaceSobreposicao[],
  estado: { ignoradas: number },
): THREE.Mesh[] {
  const malhas: THREE.Mesh[] = [];
  if (!project || faces.length === 0) {
    estado.ignoradas += faces.length;
    return malhas;
  }
  const porEstilo = new Map<string, { color: string; opacity: number; posicoes: number[]; indices: number[] }>();
  for (const f of faces) {
    if (!f || typeof f.elementId !== 'string' || typeof f.face !== 'string') {
      estado.ignoradas += 1;
      continue;
    }
    const color = corSegura(f.color);
    const opacity = opacidadeSegura(f.opacity, OPACIDADE_PADRAO_FACE);
    const hit = {
      elementId: f.elementId,
      kind: 'wall',
      face: f.face,
      layerIndex: 0,
      point: { x: 0, y: 0, z: 0 },
      normal: { x: 0, y: 0, z: 1 },
      uv: { x: 0, y: 0 },
    } as unknown as FaceHit;
    let temp: THREE.Mesh | null = null;
    try {
      temp = faceHighlightMesh(project, hit, 'all', new THREE.Color(color).getHex());
      if (!temp) {
        estado.ignoradas += 1;
        continue;
      }
      const geo = temp.geometry as THREE.BufferGeometry;
      const pos = geo.getAttribute('position');
      const idx = geo.getIndex();
      if (!pos || pos.count === 0) {
        estado.ignoradas += 1;
        continue;
      }
      const chave = `${color}|${opacity}`;
      let balde = porEstilo.get(chave);
      if (!balde) {
        balde = { color, opacity, posicoes: [], indices: [] };
        porEstilo.set(chave, balde);
      }
      const base = balde.posicoes.length / 3;
      const arr = pos.array as ArrayLike<number>;
      for (let i = 0; i < arr.length; i++) balde.posicoes.push(arr[i]!);
      if (idx) {
        for (let i = 0; i < idx.count; i++) balde.indices.push(base + idx.getX(i));
      } else {
        for (let i = 0; i < pos.count; i++) balde.indices.push(base + i);
      }
    } catch {
      estado.ignoradas += 1;
    } finally {
      if (temp) {
        (temp.geometry as THREE.BufferGeometry).dispose();
        for (const m of Array.isArray(temp.material) ? temp.material : [temp.material]) m?.dispose();
      }
    }
  }
  for (const { color, opacity, posicoes, indices } of porEstilo.values()) {
    if (indices.length === 0) continue;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(posicoes, 3));
    geo.setIndex(indices);
    const mesh = new THREE.Mesh(geo, materialDeFace(color, opacity));
    mesh.renderOrder = ORDEM_SOBREPOSICAO_PLUGIN;
    mesh.matrixAutoUpdate = false;
    mesh.frustumCulled = false;
    mesh.userData = { pluginOverlay: true, semPick: true, overlayKind: 'faces' };
    malhas.push(mesh);
  }
  return malhas;
}

function construirMalha(layer: CamadaSobreposicaoMalha): THREE.Mesh | null {
  if (!Array.isArray(layer.positions) || layer.positions.length < 3 || layer.positions.length % 3 !== 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(layer.positions, 3));
  if (Array.isArray(layer.indices) && layer.indices.length > 0) geo.setIndex(layer.indices);
  const color = corSegura(layer.color);
  const opacity = opacidadeSegura(layer.opacity, OPACIDADE_PADRAO_SOBREPOSICAO);
  const mesh = new THREE.Mesh(geo, materialDeFace(color, opacity));
  mesh.renderOrder = ORDEM_SOBREPOSICAO_PLUGIN;
  mesh.matrixAutoUpdate = false;
  mesh.frustumCulled = false;
  mesh.userData = { pluginOverlay: true, semPick: true, overlayKind: 'mesh' };
  return mesh;
}

function construirLinhas(layer: CamadaSobreposicaoLinhas): THREE.LineSegments | null {
  if (!Array.isArray(layer.segments) || layer.segments.length === 0) return null;
  const pos: number[] = [];
  for (const seg of layer.segments) {
    if (!Array.isArray(seg) || seg.length !== 2) continue;
    for (const p of seg) {
      if (!Array.isArray(p) || p.length !== 3) continue;
      if (!Number.isFinite(p[0]) || !Number.isFinite(p[1]) || !Number.isFinite(p[2])) continue;
      pos.push(p[0], p[1], p[2]);
    }
  }
  if (pos.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const color = corSegura(layer.color);
  const opacity = opacidadeSegura(layer.opacity, 1);
  const width = typeof layer.width === 'number' && Number.isFinite(layer.width) && layer.width > 0 ? Math.min(layer.width, 32) : 1;
  const mat = new THREE.LineBasicMaterial({
    color: new THREE.Color(color),
    transparent: opacity < 1,
    opacity,
    depthWrite: false,
    depthTest: true,
    linewidth: width,
  });
  const linhas = new THREE.LineSegments(geo, mat);
  linhas.renderOrder = ORDEM_SOBREPOSICAO_PLUGIN;
  linhas.matrixAutoUpdate = false;
  linhas.frustumCulled = false;
  linhas.userData = { pluginOverlay: true, semPick: true, overlayKind: 'lines' };
  return linhas;
}

function construirPontos(layer: CamadaSobreposicaoPontos): THREE.Points | null {
  if (!Array.isArray(layer.points) || layer.points.length === 0) return null;
  const pos: number[] = [];
  for (const p of layer.points) {
    if (!Array.isArray(p) || p.length !== 3) continue;
    if (!Number.isFinite(p[0]) || !Number.isFinite(p[1]) || !Number.isFinite(p[2])) continue;
    pos.push(p[0], p[1], p[2]);
  }
  if (pos.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const color = corSegura(layer.color);
  const opacity = opacidadeSegura(layer.opacity, 1);
  const size = typeof layer.size === 'number' && Number.isFinite(layer.size) && layer.size > 0 ? Math.min(layer.size, 64) : TAMANHO_PADRAO_PONTO;
  const mat = new THREE.PointsMaterial({
    color: new THREE.Color(color),
    size,
    sizeAttenuation: false,
    transparent: opacity < 1,
    opacity,
    depthWrite: false,
    depthTest: true,
  });
  const pontos = new THREE.Points(geo, mat);
  pontos.renderOrder = ORDEM_SOBREPOSICAO_PLUGIN;
  pontos.matrixAutoUpdate = false;
  pontos.frustumCulled = false;
  pontos.userData = { pluginOverlay: true, semPick: true, overlayKind: 'points' };
  return pontos;
}

function disposeObjeto(o: THREE.Object3D): void {
  o.traverse((x) => {
    const mesh = x as THREE.Mesh;
    const geo = mesh.geometry as THREE.BufferGeometry | undefined;
    geo?.dispose();
    const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) for (const m of mat) m?.dispose();
    else mat?.dispose();
  });
}

/** Camada que o `ModelScene` mantém na cena (fora do modelo e do picking). */
export class CamadaSobreposicoesPlugin {
  /** Grupo a acrescentar à cena (`scene.add(camada.grupo)`), irmão do grupo do modelo. */
  readonly grupo = new THREE.Group();
  private ultimaFonte: FonteSobreposicoesPlugin | null = null;
  private ultimoProjeto: Project | null = null;
  private ultimaRaiz: THREE.Object3D | null = null;
  /** Diagnóstico: objetos de overlay no ar, triângulos de elementos extraídos e faces ignoradas. */
  quantidadeObjetos = 0;
  triangulosElementos = 0;
  facesIgnoradas = 0;
  truncado = false;

  constructor() {
    this.grupo.name = 'sobreposicoes-plugin';
    this.grupo.userData = { pluginOverlay: true, semPick: true };
  }

  /**
   * Refaz a camada a partir das sobreposições dos plugins. `project` é necessário só para `faces` (sem ele as faces
   * são ignoradas e contadas em `facesIgnoradas`); `raiz` é de onde saem as malhas dos `elements` (normalmente a cena).
   */
  atualizar(
    fonte: FonteSobreposicoesPlugin | null | undefined,
    project: Project | null = null,
    raiz: THREE.Object3D | null = null,
    opcoes: { forcar?: boolean } = {},
  ): void {
    if (!opcoes.forcar && fonte === this.ultimaFonte && project === this.ultimoProjeto && raiz === this.ultimaRaiz) return;
    this.limpar();
    this.ultimaFonte = fonte ?? null;
    this.ultimoProjeto = project;
    this.ultimaRaiz = raiz;
    const entradas = normalizarFonte(fonte);
    if (entradas.length === 0) return;

    const coresElementos = new Map<Id, CorResolvida>();
    const faces: FaceSobreposicao[] = [];
    const malhasAvulsas: CamadaSobreposicaoMalha[] = [];
    const linhasAvulsas: CamadaSobreposicaoLinhas[] = [];
    const pontosAvulsos: CamadaSobreposicaoPontos[] = [];
    for (const ent of entradas) {
      for (const layer of ent.overlay.layers) {
        if (!layer || typeof layer !== 'object') continue;
        switch (layer.kind) {
          case 'elements': {
            if (!layer.colors || typeof layer.colors !== 'object') break;
            for (const [id, valor] of Object.entries(layer.colors)) coresElementos.set(id, resolverEstiloElemento(valor));
            break;
          }
          case 'faces':
            if (Array.isArray(layer.faces)) faces.push(...layer.faces);
            break;
          case 'mesh':
            malhasAvulsas.push(layer);
            break;
          case 'lines':
            linhasAvulsas.push(layer);
            break;
          case 'points':
            pontosAvulsos.push(layer);
            break;
        }
      }
    }

    const estadoElem = { triangulos: 0, truncado: false };
    const estadoFaces = { ignoradas: 0 };
    const objetos: THREE.Object3D[] = [
      ...construirElementos(raiz, coresElementos, estadoElem),
      ...construirFaces(project, faces, estadoFaces),
    ];
    for (const layer of malhasAvulsas) {
      const m = construirMalha(layer);
      if (m) objetos.push(m);
    }
    for (const layer of linhasAvulsas) {
      const l = construirLinhas(layer);
      if (l) objetos.push(l);
    }
    for (const layer of pontosAvulsos) {
      const p = construirPontos(layer);
      if (p) objetos.push(p);
    }
    for (const o of objetos) this.grupo.add(o);
    this.quantidadeObjetos = objetos.length;
    this.triangulosElementos = estadoElem.triangulos;
    this.truncado = estadoElem.truncado;
    this.facesIgnoradas = estadoFaces.ignoradas;
  }

  /** Tira e libera todos os objetos/geometrias/materiais da camada (mantém o grupo vazio na cena). */
  limpar(): void {
    for (const filho of [...this.grupo.children]) {
      this.grupo.remove(filho);
      disposeObjeto(filho);
    }
    this.quantidadeObjetos = 0;
    this.triangulosElementos = 0;
    this.facesIgnoradas = 0;
    this.truncado = false;
  }

  /** Libera tudo e tira o grupo da cena (fim do `ModelScene`). */
  dispose(): void {
    this.limpar();
    this.ultimaFonte = null;
    this.ultimoProjeto = null;
    this.ultimaRaiz = null;
    this.grupo.removeFromParent();
  }
}
