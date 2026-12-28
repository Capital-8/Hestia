import { idComMapeamento, mapeamentoDaPeca, materialComMapeamento, resolverMaterialVisualPeca, type FacePeca, type Material } from '@hestia/model';
import type { Malha, PecaResolvida } from '@hestia/engine';
import * as THREE from 'three';
import { aplicarTexturaTriplanar, type EixoVeio, type TexturasProvedor3D } from '../model3d/texturas3d.ts';
import { corDaFace, corDaPeca, distanciaDeEnquadramento, ORDEM_FACES, type NivelDetalhe3d } from './logica.ts';
import { fitasDaPeca, type FitaVisual } from './fitasVisual.ts';
import { marcadoresDaPeca, marcadoresVisiveis } from './usinagensMarcadores.ts';

/**
 * Aparência completa do editor de famílias (0.2.9): o mesmo `Material` do catálogo único que o 3D normal e o render usam.
 * O provedor de texturas é opcional; sem ele o material fica na cor, rugosidade e metal (nunca lança).
 */
export interface ContextoAparenciaPecas {
  materiaisVisuais?: Readonly<Record<string, Material>>;
  texturas?: TexturasProvedor3D | null;
  /** Ids de materiais do projeto (vencem o catálogo na resolução visual, como no 3D do projeto). */
  materiaisProjeto?: ReadonlySet<string>;
}

/** Id de material de uma face, na precedência face → peça. */
export function idMaterialDaFace(peca: PecaResolvida, face?: FacePeca): string | null {
  return (face === undefined ? undefined : peca.faces?.[face]?.material) ?? peca.material ?? null;
}

export interface AparenciaResolvidaPeca {
  /** Id visual resolvido (mesmo critério de `componentSolids`: material do projeto ou `resolverMaterialVisualPeca`). */
  id: string | null;
  /** Aparência do catálogo com a escala/rotação da peça aplicada (o bitmap continua compartilhado). */
  visual: Material | undefined;
  /** Id da variante de mapeamento (quando a peça gira/escala a textura). */
  idVariante: string | null;
}

/**
 * Resolve a aparência de uma face/peça pelo MESMO caminho do 3D do projeto (`resolverMaterialVisualPeca`), preservando
 * materiais próprios do projeto. A escala/rotação da peça entra como cópia leve do `Material` (mesmo bitmap).
 */
export function resolverAparenciaPeca(
  peca: PecaResolvida,
  face: FacePeca | undefined,
  contexto: ContextoAparenciaPecas | undefined,
): AparenciaResolvidaPeca {
  const bruto = idMaterialDaFace(peca, face);
  if (bruto === null) return { id: null, visual: undefined, idVariante: null };
  const doProjeto = contexto?.materiaisProjeto?.has(bruto) === true;
  const doCatalogoComponente = bruto.startsWith('comp_') && contexto?.materiaisVisuais?.[bruto] !== undefined;
  const baseId = doProjeto || doCatalogoComponente ? bruto : resolverMaterialVisualPeca({ values: {} }, peca.papel, bruto);
  const mapa = mapeamentoDaPeca(peca, face);
  const idVariante = mapa === undefined ? baseId : idComMapeamento(baseId, mapa);
  const base = contexto?.materiaisVisuais?.[baseId];
  const visual = base === undefined ? undefined : materialComMapeamento(base, mapa, idVariante);
  return { id: baseId, visual, idVariante };
}

const clamp01 = (v: number): number => (v <= 0 ? 0 : v >= 1 ? 1 : v);

/** Aplica a aparência do catálogo (cor, rugosidade, metal, opacidade e textura planar em metros) ao material do editor. */
export function aplicarAparenciaEditor(
  mat: THREE.MeshStandardMaterial,
  visual: Material | undefined,
  opacidade: number,
  contexto: ContextoAparenciaPecas | undefined,
  eixoVeio: EixoVeio = 0,
): THREE.MeshStandardMaterial {
  if (visual === undefined) return mat;
  mat.color.set(visual.color);
  mat.roughness = clamp01(visual.aparencia?.rugosidade ?? 1 - visual.gloss * 0.75);
  mat.metalness = clamp01(visual.aparencia?.metal ?? (visual.category === 'metal' ? 0.5 : 0.02));
  const op = Math.min(opacidade, visual.opacity);
  mat.opacity = op;
  mat.transparent = op < 1;
  mat.depthWrite = op >= 1;
  const textura = visual.aparencia?.textura;
  if (textura !== undefined && contexto?.texturas) {
    const mapas = contexto.texturas.obter(textura.imagemId);
    if (mapas?.cor) aplicarTexturaTriplanar(mat, mapas, textura, 'mundo', 1, visual.category === 'wood' ? eixoVeio : 0);
  }
  return mat;
}

export interface PecaNaCena {
  peca: PecaResolvida;
  mesh: THREE.Mesh;
  /** Material principal da peça (primeira face); para operar em todas as faces, use `materiaisDaPeca`. */
  material: THREE.MeshStandardMaterial;
  /** Um material por face (ordem de `ORDEM_FACES`) quando a peça tem grupos; ausente = só `material`. */
  materiais?: THREE.MeshStandardMaterial[];
  geometria: THREE.BufferGeometry;
  arestas: THREE.LineSegments;
  materialArestas: THREE.LineBasicMaterial;
  marcadores: THREE.Mesh[];
  /** Faixas de fita de borda (filhas do mesh da peça, com material compartilhado por cor). */
  fitas?: THREE.Mesh[];
}

/** Materiais de uma peça sempre como lista (uma peça sem UV/faces tem um único material). */
export function materiaisDaPeca(visual: Pick<PecaNaCena, 'material' | 'materiais'>): readonly THREE.MeshStandardMaterial[] {
  return visual.materiais ?? [visual.material];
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

/** Monta as faixas de fita da peça com a caixa unitária; `materialDaCor` reaproveita o material por cor. */
export function montarFitasPeca(
  peca: PecaResolvida,
  fitas: Readonly<Record<string, FitaVisual>>,
  geoCaixa: THREE.BoxGeometry,
  materialDaCor: (cor: number) => THREE.Material,
): THREE.Mesh[] {
  return fitasDaPeca(peca, fitas).map((faixa) => {
    const mesh = new THREE.Mesh(geoCaixa, materialDaCor(faixa.cor));
    mesh.position.fromArray(faixa.centro);
    mesh.scale.fromArray(faixa.tamanho);
    return mesh;
  });
}

export function criarMaterialPeca(
  peca: PecaResolvida,
  materiais: Readonly<Record<string, string>>,
  opacidadePadrao: number,
  raioX = false,
  contexto?: ContextoAparenciaPecas,
): THREE.MeshStandardMaterial {
  const vazio = peca.vazio;
  const opacidade = vazio ? 0.35 : opacidadeDaPeca(peca, opacidadePadrao, raioX);
  const aparencia = resolverAparenciaPeca(peca, undefined, contexto);
  const visual = aparencia.visual;
  const corFallback = aparencia.id !== null && materiais[aparencia.id] !== undefined
    ? corDaPeca({ ...peca, material: aparencia.id }, materiais)
    : corDaPeca(peca, materiais);
  const mat = new THREE.MeshStandardMaterial({
    color: visual !== undefined ? visual.color : corFallback,
    flatShading: true,
    metalness: 0.02,
    roughness: 0.72,
    side: THREE.DoubleSide,
    transparent: vazio || opacidade < 1,
    opacity: opacidade,
    depthWrite: !vazio && opacidade >= 1,
  });
  return vazio ? mat : aplicarAparenciaEditor(mat, visual, opacidade, contexto);
}

/** Opacidade efetiva da peça: o raio-X deixa as frentes (portas e gavetas) translúcidas para ver o interior. */
export function opacidadeDaPeca(
  peca: Pick<PecaResolvida, 'papel' | 'vazio'>,
  opacidade: number,
  raioX: boolean,
): number {
  if (peca.vazio) return 0.35;
  if (raioX && (peca.papel === 'porta' || peca.papel === 'frente_gaveta')) return Math.min(opacidade, 0.22);
  return opacidade;
}

/**
 * Assinatura da GEOMETRIA de uma peça resolvida (tudo o que muda a malha ou os marcadores). Material, fita e cor ficam de
 * fora: quando só a aparência muda, o visualizador reaproveita a malha em vez de reconstruir todas as peças.
 */
export function assinaturaGeometriaPeca(peca: PecaResolvida): string {
  return [
    peca.id,
    peca.indice,
    peca.origem.join(','),
    peca.tamanho.join(','),
    peca.espessura,
    peca.contorno?.join(',') ?? '',
    peca.vazio ? '1' : '0',
    peca.detalhe3d?.join(',') ?? '',
    JSON.stringify(peca.usinagens),
    // Deformadores e cópia de matriz/espelho (0.2.9): mudam a malha mesmo com origem/tamanho iguais.
    peca.deformar === undefined ? '' : JSON.stringify(peca.deformar),
    peca.transformacao === undefined ? '' : `${peca.transformacao.matriz.join(',')}|${peca.transformacao.espelha ? '1' : '0'}`,
  ].join('|');
}

/** Assinatura da geometria da lista inteira, na ordem em que o visualizador desenha. */
export function assinaturaGeometriaPecas(pecas: readonly PecaResolvida[]): string {
  return pecas.map(assinaturaGeometriaPeca).join(';');
}

/**
 * Um material por face (0.2.9), na ordem de `ORDEM_FACES` para casar com os grupos da geometria. Cada face usa a
 * aparência dela (`Peca.faces`), senão a da peça. Peças vazias seguem azuis e translúcidas.
 */
export function criarMateriaisPeca(
  peca: PecaResolvida,
  materiais: Readonly<Record<string, string>>,
  opacidadePadrao: number,
  raioX = false,
  contexto?: ContextoAparenciaPecas,
  eixoVeio: EixoVeio = 0,
): THREE.MeshStandardMaterial[] {
  const vazio = peca.vazio;
  const opacidade = vazio ? 0.35 : opacidadeDaPeca(peca, opacidadePadrao, raioX);
  return ORDEM_FACES.map((face) => {
    const aparencia = resolverAparenciaPeca(peca, face, contexto);
    const visual = aparencia.visual;
    const corFallback = aparencia.id !== null && materiais[aparencia.id] !== undefined
      ? corDaFace({ ...peca, material: aparencia.id }, face, materiais)
      : corDaFace(peca, face, materiais);
    const mat = new THREE.MeshStandardMaterial({
      color: visual !== undefined ? visual.color : corFallback,
      flatShading: true,
      metalness: 0.02,
      roughness: 0.72,
      side: THREE.DoubleSide,
      transparent: vazio || opacidade < 1,
      opacity: opacidade,
      depthWrite: !vazio && opacidade >= 1,
    });
    // Giro escolhido na peça ou na face vale sobre o padrão antigo: o projeto salvo continua igual.
    const eixo = mapeamentoDaPeca(peca, face)?.rotacaoGraus === undefined ? eixoVeio : 0;
    return vazio ? mat : aplicarAparenciaEditor(mat, visual, opacidade, contexto, eixo);
  });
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

/** Visibilidade final da peça: esconde tudo o que não é a peça isolada (todas as instâncias do id). */
export function visivelComIsolamento(visivel: boolean, id: string, isolada: string | null): boolean {
  return visivel && (isolada === null || id === isolada);
}

/**
 * Visibilidade final com o Hide do editor de famílias: além do isolamento, some toda instância de um id oculto. As duas
 * coisas são só de visualização; a lista de peças e o plano de corte não mudam.
 */
export function visivelComOcultas(
  visivel: boolean,
  id: string,
  isolada: string | null,
  ocultas: ReadonlySet<string>,
): boolean {
  return visivelComIsolamento(visivel, id, isolada) && !ocultas.has(id);
}

/** Opacidade das peças sólidas (as vazias não mudam); com raio-X, as frentes ficam translúcidas. */
export function aplicarOpacidadeNasPecas(
  visuais: readonly Pick<PecaNaCena, 'peca' | 'material' | 'materiais'>[],
  opacidade: number,
  raioX = false,
): void {
  for (const visual of visuais) {
    if (visual.peca.vazio) continue;
    const efetiva = opacidadeDaPeca(visual.peca, opacidade, raioX);
    for (const material of materiaisDaPeca(visual)) {
      material.opacity = efetiva;
      material.transparent = efetiva < 1;
      material.depthWrite = efetiva >= 1;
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
  opcoes: { selecionada: number | null; selecionadas?: ReadonlySet<number>; grupo: ReadonlySet<number>; alerta: ReadonlySet<number>; detalhe: NivelDetalhe3d },
): void {
  visuais.forEach((visual, indice) => {
    const ativa = indice === opcoes.selecionada || opcoes.selecionadas?.has(indice) === true || (opcoes.grupo.has(indice) && visual.mesh.visible);
    const alerta = opcoes.alerta.has(indice) && visual.mesh.visible;
    visual.arestas.visible = (ativa || alerta) && visual.mesh.visible;
    for (const material of materiaisDaPeca(visual)) {
      material.emissive.setHex(alerta ? 0x8a1010 : ativa ? 0x0e2a4a : 0);
      material.emissiveIntensity = alerta ? 0.8 : ativa ? 0.5 : 0;
    }
    for (const marcador of visual.marcadores) marcador.visible = marcadoresVisiveis(opcoes.detalhe, ativa);
  });
}

/**
 * Câmera na direção pedida, na menor distância em que a caixa das peças cabe inteira (com 6 % de folga). Diferente do
 * enquadramento pela esfera, não desperdiça tela numa peça alta ou estreita.
 */
export function posicionarVistaAjustada(camera: THREE.PerspectiveCamera, caixa: THREE.Box3, nome: keyof typeof DIRECOES_DE_VISTA): THREE.Vector3 | null {
  if (caixa.isEmpty()) return null;
  const centro = caixa.getCenter(new THREE.Vector3());
  const direcao = DIRECOES_DE_VISTA[nome].clone().normalize();
  camera.up.set(0, nome === 'planta' ? 1 : 0, nome === 'planta' ? 0 : 1);
  camera.position.copy(centro).add(direcao);
  camera.lookAt(centro);
  camera.updateMatrixWorld();
  const direita = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
  const cima = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
  const tanV = Math.tan((camera.fov * Math.PI) / 360);
  const tanH = tanV * Math.max(camera.aspect, 1e-6);
  let distancia = 0;
  for (let i = 0; i < 8; i += 1) {
    const canto = new THREE.Vector3(i & 1 ? caixa.max.x : caixa.min.x, i & 2 ? caixa.max.y : caixa.min.y, i & 4 ? caixa.max.z : caixa.min.z).sub(centro);
    distancia = Math.max(distancia, canto.dot(direcao) + 1.06 * Math.max(Math.abs(canto.dot(direita)) / tanH, Math.abs(canto.dot(cima)) / tanV));
  }
  camera.position.copy(centro).addScaledVector(direcao, distancia);
  camera.lookAt(centro);
  camera.updateMatrixWorld();
  return centro;
}
