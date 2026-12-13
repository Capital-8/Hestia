import type { FacePeca } from '@hestia/model';
import type { Malha, PecaResolvida } from '@hestia/engine';
import * as THREE from 'three';
import { corDaFace, corDaPeca, distanciaDeEnquadramento, ORDEM_FACES, type NivelDetalhe3d } from './logica.ts';
import { marcadoresDaPeca, marcadoresVisiveis } from './usinagensMarcadores.ts';

export interface PecaNaCena {
  peca: PecaResolvida;
  mesh: THREE.Mesh;
  /** Um material por face (ordem de `ORDEM_FACES`) quando a peça tem grupos; senão um só. */
  material: THREE.MeshStandardMaterial | THREE.MeshStandardMaterial[];
  geometria: THREE.BufferGeometry;
  arestas: THREE.LineSegments;
  materialArestas: THREE.LineBasicMaterial;
  marcadores: THREE.Mesh[];
}

/** Materiais de uma peça sempre como lista (uma peça sem UV/faces tem um único material). */
export function materiaisDaPeca(visual: Pick<PecaNaCena, 'material'>): readonly THREE.MeshStandardMaterial[] {
  return Array.isArray(visual.material) ? visual.material : [visual.material];
}

export const DIRECOES_DE_VISTA: Readonly<Record<'iso' | 'frente' | 'lateral' | 'planta', THREE.Vector3>> = {
  iso: new THREE.Vector3(0.8, -1.1, 0.7).normalize(),
  frente: new THREE.Vector3(0, -1, 0),
  lateral: new THREE.Vector3(1, 0, 0),
  planta: new THREE.Vector3(0, 0, 1),
};

const EIXO_Y = new THREE.Vector3(0, 1, 0);

export function malhaDaPeca(m: Malha, indice: number): Malha {
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const pecaDoTriangulo: number[] = [];
  const uvs: number[] = [];
  const faceDoTriangulo: FacePeca[] = [];
  const temUvs = m.uvs !== undefined;
  for (let t = 0; t < m.pecaDoTriangulo.length; t++) {
    if (m.pecaDoTriangulo[t] !== indice) continue;
    const base = positions.length / 3;
    for (let v = 0; v < 3; v++) {
      const vertice = m.indices[t * 3 + v]!;
      positions.push(m.positions[vertice * 3]!, m.positions[vertice * 3 + 1]!, m.positions[vertice * 3 + 2]!);
      normals.push(m.normals[vertice * 3]!, m.normals[vertice * 3 + 1]!, m.normals[vertice * 3 + 2]!);
      if (temUvs) uvs.push(m.uvs![vertice * 2] ?? 0, m.uvs![vertice * 2 + 1] ?? 0);
    }
    indices.push(base, base + 1, base + 2);
    pecaDoTriangulo.push(indice);
    if (m.faceDoTriangulo !== undefined) faceDoTriangulo.push(m.faceDoTriangulo[t]!);
  }
  return {
    positions,
    normals,
    indices,
    pecaDoTriangulo,
    ...(temUvs ? { uvs } : {}),
    ...(faceDoTriangulo.length > 0 ? { faceDoTriangulo } : {}),
  };
}

export function montarMarcadoresPeca(
  peca: PecaResolvida,
  geoDisco: THREE.CylinderGeometry,
  geoCaixa: THREE.BoxGeometry,
  matMarcador: THREE.MeshBasicMaterial,
): THREE.Mesh[] {
  const criados: THREE.Mesh[] = [];
  for (const m of marcadoresDaPeca(peca)) {
    const mesh = new THREE.Mesh(m.forma === 'disco' ? geoDisco : geoCaixa, matMarcador);
    mesh.position.fromArray(m.centro);
    if (m.forma === 'disco') {
      mesh.quaternion.setFromUnitVectors(EIXO_Y, new THREE.Vector3(m.normal[0], m.normal[1], m.normal[2]));
      mesh.scale.set(m.raio, m.altura, m.raio);
    } else {
      mesh.scale.set(m.dimensoes[0], m.dimensoes[1], m.dimensoes[2]);
    }
    criados.push(mesh);
  }
  return criados;
}

export function criarMaterialPeca(
  peca: PecaResolvida,
  materiais: Readonly<Record<string, string>>,
  opacidadePadrao: number,
): THREE.MeshStandardMaterial {
  const vazio = peca.vazio;
  const opacidade = vazio ? 0.35 : opacidadePadrao;
  return new THREE.MeshStandardMaterial({
    color: corDaPeca(peca, materiais),
    flatShading: true,
    metalness: 0.02,
    roughness: 0.72,
    side: THREE.DoubleSide,
    transparent: vazio || opacidade < 1,
    opacity: opacidade,
    depthWrite: !vazio,
  });
}

/**
 * Um material por face (0.2.9), na ordem de `ORDEM_FACES` para casar com os grupos da geometria. Cada face usa a
 * aparência dela (`Peca.faces`), senão a da peça. Peças vazias seguem azuis e translúcidas.
 */
export function criarMateriaisPeca(
  peca: PecaResolvida,
  materiais: Readonly<Record<string, string>>,
  opacidadePadrao: number,
): THREE.MeshStandardMaterial[] {
  const vazio = peca.vazio;
  const opacidade = vazio ? 0.35 : opacidadePadrao;
  return ORDEM_FACES.map((face) => new THREE.MeshStandardMaterial({
    color: corDaFace(peca, face, materiais),
    flatShading: true,
    metalness: 0.02,
    roughness: 0.72,
    side: THREE.DoubleSide,
    transparent: vazio || opacidade < 1,
    opacity: opacidade,
    depthWrite: !vazio,
  }));
}

/**
 * Prévia do arrasto de uma face: escala o mesh da peça no `eixo` para a faixa [`minM`, `maxM`] (m), mantendo a face oposta.
 * A malha tem as posições absolutas da família, então a escala é em torno da origem do mundo: x' = s·x + t, com t levando a
 * face mínima de `min0` para `minM`. `base` é o deslocamento de explosão do mesh.
 */
export function previewFaceDaPeca(
  mesh: THREE.Object3D,
  peca: Pick<PecaResolvida, 'origem' | 'extensao'>,
  eixo: 0 | 1 | 2,
  minM: number,
  maxM: number,
  base: readonly number[],
): void {
  const min0 = peca.origem[eixo]!;
  const ext0 = peca.extensao[eixo]!;
  if (ext0 <= 1e-9) return;
  const escala = Math.max(1e-6, (maxM - minM) / ext0);
  mesh.scale.setComponent(eixo, escala);
  mesh.position.fromArray(base as number[]);
  mesh.position.setComponent(eixo, base[eixo]! + (minM - escala * min0));
}

/** Opacidade das peças sólidas (as vazias não mudam). */
export function aplicarOpacidadeNasPecas(visuais: readonly Pick<PecaNaCena, 'peca' | 'material'>[], opacidade: number): void {
  for (const visual of visuais) {
    if (visual.peca.vazio) continue;
    for (const material of materiaisDaPeca(visual)) {
      material.opacity = opacidade;
      material.transparent = opacidade < 1;
      material.depthWrite = opacidade >= 1;
      material.needsUpdate = true;
    }
  }
}

/** Plano de corte do editor (fica visível o lado de MENOR coordenada); sem corte ativo, nenhum plano. */
export function planosDeCorte(corte: { ativo: boolean; eixo: 'x' | 'y' | 'z'; posicao: number }): THREE.Plane[] {
  if (!corte.ativo) return [];
  const normal = new THREE.Vector3(corte.eixo === 'x' ? -1 : 0, corte.eixo === 'y' ? -1 : 0, corte.eixo === 'z' ? -1 : 0);
  return [new THREE.Plane(normal, corte.posicao)];
}

/** Posiciona a câmera numa vista rápida enquadrando a esfera das peças; devolve o centro (alvo da órbita). */
export function posicionarVista(
  camera: THREE.PerspectiveCamera,
  esfera: { centro: readonly [number, number, number]; raio: number },
  nome: keyof typeof DIRECOES_DE_VISTA,
): THREE.Vector3 {
  const centro = new THREE.Vector3(esfera.centro[0], esfera.centro[1], esfera.centro[2]);
  const distancia = distanciaDeEnquadramento(esfera.raio, camera.fov, camera.aspect);
  camera.up.set(0, nome === 'planta' ? 1 : 0, nome === 'planta' ? 0 : 1);
  camera.position.copy(centro).addScaledVector(DIRECOES_DE_VISTA[nome], distancia);
  camera.lookAt(centro);
  camera.updateMatrixWorld();
  return centro;
}

/**
 * Brilho da seleção no 3D: azul para a peça selecionada e as do grupo, vermelho para as peças com alerta de geometria
 * (fora do móvel ou atravessando outra). Arestas aparecem em qualquer das duas.
 */
export function aplicarSelecaoNasVisuais(
  visuais: readonly PecaNaCena[],
  opcoes: { selecionada: number | null; grupo: ReadonlySet<number>; alerta: ReadonlySet<number>; detalhe: NivelDetalhe3d },
): void {
  visuais.forEach((visual, indice) => {
    const ativa = indice === opcoes.selecionada || (opcoes.grupo.has(indice) && visual.mesh.visible);
    const alerta = opcoes.alerta.has(indice) && visual.mesh.visible;
    visual.arestas.visible = (ativa || alerta) && visual.mesh.visible;
    for (const material of materiaisDaPeca(visual)) {
      material.emissive.setHex(alerta ? 0x8a1010 : ativa ? 0x0e2a4a : 0);
      material.emissiveIntensity = alerta ? 0.8 : ativa ? 0.5 : 0;
    }
    for (const marcador of visual.marcadores) marcador.visible = marcadoresVisiveis(opcoes.detalhe, ativa);
  });
}
