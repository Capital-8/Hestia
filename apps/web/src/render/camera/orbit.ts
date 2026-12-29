/**
 * Órbita da câmera do render (F1.12; `UI §6.1`, `CONTRATO-CENA §3.7`).
 *
 * Matemática pura sobre `SceneCamera` (Z para cima, metros, radianos). A câmera é **da sessão**:
 * nada aqui lê ou grava a câmera da vista 3D nem toca no projeto (`T-V1-037`).
 *
 * Convenções: ângulo de azimute em torno de +Z, elevação a partir do plano XY; o pivô é `target`.
 * O zoom nunca atravessa o near plane e a elevação não chega ao polo (evita `up` degenerado).
 */

import type { SceneCamera, SceneEntity, SceneSnapshot, Vec3 } from '@hestia/plugin-api';
import { passoDoZoom } from '@hestia/render';
import { deslocarComPiso, elevarAoPiso, type OpcoesPiso } from './piso.ts';
import { cantosDaPlanta } from './geometriaPick.ts';

export interface Caixa3 {
  min: Vec3;
  max: Vec3;
}

export interface OpcoesOrbita extends OpcoesPiso {
  /** rad/px do arrasto (`UI §6.1`); 0,006 ≈ 120 px por 45°. */
  sensibilidade?: number;
  /** Limite da distância ao pivô (m). */
  distanciaMin?: number;
  distanciaMax?: number;
  /** Distância (m) até a primeira superfície à frente para paridade de atravessar paredes (`passoDoZoom`). */
  distanciaObstaculo?: number | null;
}

export const SENSIBILIDADE_ORBITA = 0.006;
export const ELEVACAO_MAX = (89 * Math.PI) / 180;
export const DISTANCIA_MAX = 10_000_000;

export const vec3 = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });
export const somar = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const subtrair = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const escalar = (a: Vec3, fator: number): Vec3 => ({ x: a.x * fator, y: a.y * fator, z: a.z * fator });
export const produtoEscalar = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const produtoVetorial = (a: Vec3, b: Vec3): Vec3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
export const comprimento = (a: Vec3): number => Math.hypot(a.x, a.y, a.z);

export function normalizar(a: Vec3, alternativa: Vec3 = vec3(0, 0, 1)): Vec3 {
  const tamanho = comprimento(a);
  return tamanho < 1e-9 ? { ...alternativa } : escalar(a, 1 / tamanho);
}

export function caixaDePontos(pontos: readonly Vec3[]): Caixa3 | null {
  if (pontos.length === 0) return null;
  const min = { ...pontos[0]! };
  const max = { ...pontos[0]! };
  for (const ponto of pontos) {
    min.x = Math.min(min.x, ponto.x);
    min.y = Math.min(min.y, ponto.y);
    min.z = Math.min(min.z, ponto.z);
    max.x = Math.max(max.x, ponto.x);
    max.y = Math.max(max.y, ponto.y);
    max.z = Math.max(max.z, ponto.z);
  }
  return { min, max };
}

/** Centro da caixa (pivô da órbita). */
export function centroDaCaixa(caixa: Caixa3): Vec3 {
  return {
    x: (caixa.min.x + caixa.max.x) / 2,
    y: (caixa.min.y + caixa.max.y) / 2,
    z: (caixa.min.z + caixa.max.z) / 2,
  };
}

export function diagonalDaCaixa(caixa: Caixa3): number {
  return comprimento(subtrair(caixa.max, caixa.min));
}

/** Aplica a matriz 4×4 (colunas, como `scene.ts`) a um ponto local. */
function transformar(matriz: readonly number[], x: number, y: number, z: number): Vec3 {
  return {
    x: matriz[0]! * x + matriz[4]! * y + matriz[8]! * z + matriz[12]!,
    y: matriz[1]! * x + matriz[5]! * y + matriz[9]! * z + matriz[13]!,
    z: matriz[2]! * x + matriz[6]! * y + matriz[10]! * z + matriz[14]!,
  };
}

function caixaDaEntidade(entidade: SceneEntity): Caixa3 | null {
  const malha = entidade.mesh;
  // O ativo de vegetação fica na origem e não é desenhado; a planta só traz a caixa da espécie (8 cantos bastam).
  if (!malha || entidade.kind === 'vegetation_asset') return null;
  const locais = malha.positions.length >= 3 ? malha.positions : cantosDaPlanta(entidade);
  if (!locais) return null;
  const matriz = entidade.transform.length === 16 ? entidade.transform : [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const min = { x: Number.POSITIVE_INFINITY, y: Number.POSITIVE_INFINITY, z: Number.POSITIVE_INFINITY };
  const max = { x: Number.NEGATIVE_INFINITY, y: Number.NEGATIVE_INFINITY, z: Number.NEGATIVE_INFINITY };
  for (let i = 0; i + 2 < locais.length; i += 3) {
    const ponto = transformar(matriz, locais[i]!, locais[i + 1]!, locais[i + 2]!);
    min.x = Math.min(min.x, ponto.x);
    min.y = Math.min(min.y, ponto.y);
    min.z = Math.min(min.z, ponto.z);
    max.x = Math.max(max.x, ponto.x);
    max.y = Math.max(max.y, ponto.y);
    max.z = Math.max(max.z, ponto.z);
  }
  if (!Number.isFinite(min.x) || !Number.isFinite(max.x)) return null;
  return { min, max };
}

function chaveDaMalha(entidade: SceneEntity): string | null {
  const malha = entidade.mesh;
  if (!malha || malha.positions.length < 3) return null;
  return `${malha.hash}|${entidade.transform.join(',')}`;
}

/**
 * Cache LRU da caixa por `mesh.hash` + transform (M3). `scene.delta` recria a lista de entidades,
 * mas as malhas inalteradas reaproveitam o mesmo hash: só as novas/transformadas são varridas.
 * `acertos`/`faltas` existem para o teste provar que um delta não revarre a cena inteira.
 */
export class CacheCaixas {
  private readonly entradas = new Map<string, Caixa3 | null>();
  acertos = 0;
  faltas = 0;

  constructor(private readonly limite = 512) {}

  obter(entidade: SceneEntity): Caixa3 | null {
    // Planta e ativo saem sem cache: custam 8 pontos e milhares delas expulsariam as caixas caras do limite.
    if (entidade.kind === 'vegetation_asset' || cantosDaPlanta(entidade)) return caixaDaEntidade(entidade);
    const chave = chaveDaMalha(entidade);
    if (chave === null) return null;
    if (this.entradas.has(chave)) {
      this.acertos += 1;
      const caixa = this.entradas.get(chave)!;
      // Move para o fim (LRU).
      this.entradas.delete(chave);
      this.entradas.set(chave, caixa);
      return caixa;
    }
    this.faltas += 1;
    const caixa = caixaDaEntidade(entidade);
    if (this.entradas.size >= this.limite) {
      const maisAntiga = this.entradas.keys().next().value;
      if (maisAntiga !== undefined) this.entradas.delete(maisAntiga);
    }
    this.entradas.set(chave, caixa);
    return caixa;
  }

  limpar(): void {
    this.entradas.clear();
    this.acertos = 0;
    this.faltas = 0;
  }
}

const cacheCaixaCena = new WeakMap<readonly SceneEntity[], Caixa3 | null>();

/** Caixa do modelo construído (mesma cena do render, sem a vista 3D). `null` = sem geometria. */
export function caixaDaCena(cena: Pick<SceneSnapshot, 'entities'>, cache?: CacheCaixas): Caixa3 | null {
  if (cacheCaixaCena.has(cena.entities)) {
    const cached = cacheCaixaCena.get(cena.entities) ?? null;
    return cached ? { min: { ...cached.min }, max: { ...cached.max } } : null;
  }
  let caixa: Caixa3 | null = null;
  for (const entidade of cena.entities) {
    const atual = cache ? cache.obter(entidade) : caixaDaEntidade(entidade);
    if (!atual) continue;
    if (!caixa) {
      caixa = { min: { ...atual.min }, max: { ...atual.max } };
      continue;
    }
    caixa.min.x = Math.min(caixa.min.x, atual.min.x);
    caixa.min.y = Math.min(caixa.min.y, atual.min.y);
    caixa.min.z = Math.min(caixa.min.z, atual.min.z);
    caixa.max.x = Math.max(caixa.max.x, atual.max.x);
    caixa.max.y = Math.max(caixa.max.y, atual.max.y);
    caixa.max.z = Math.max(caixa.max.z, atual.max.z);
  }
  cacheCaixaCena.set(cena.entities, caixa ? { min: { ...caixa.min }, max: { ...caixa.max } } : null);
  return caixa;
}

export function cameraPadrao(caixa: Caixa3 | null = null): SceneCamera {
  const alvo = caixa ? centroDaCaixa(caixa) : vec3(0, 0, 0);
  const raio = caixa ? Math.max(diagonalDaCaixa(caixa) / 2, 1) : 10;
  const direcao = normalizar(vec3(-0.62, -0.78, 0.5));
  return {
    projection: 'perspective',
    target: alvo,
    position: somar(alvo, escalar(direcao, raio * 3)),
    up: vec3(0, 0, 1),
    fovY: (50 * Math.PI) / 180,
    orthoHeight: 0,
    near: 0.1,
    far: 1000,
  };
}

function direcaoDaCamera(camera: SceneCamera): Vec3 {
  const bruto = subtrair(camera.position, camera.target);
  return normalizar(bruto, vec3(-0.62, -0.78, 0.5));
}

/** Distância ao pivô, nunca abaixo de `max(near × 2, 0.05)`. */
export function distanciaOrbita(camera: SceneCamera): number {
  return Math.max(comprimento(subtrair(camera.position, camera.target)), camera.near * 2, 0.05);
}

/** Gira a câmera em torno do pivô por ângulos em radianos (sentido de `orbitar`). */
export function orbitarPorAngulo(camera: SceneCamera, dAzimute: number, dElevacao: number): SceneCamera {
  const direcao = direcaoDaCamera(camera);
  const distancia = distanciaOrbita(camera);
  const azimute = Math.atan2(direcao.y, direcao.x) + dAzimute;
  const elevacaoAtual = Math.asin(Math.max(-1, Math.min(1, direcao.z)));
  const elevacao = Math.max(-ELEVACAO_MAX, Math.min(ELEVACAO_MAX, elevacaoAtual + dElevacao));
  const cos = Math.cos(elevacao);
  const novaDirecao = vec3(Math.cos(azimute) * cos, Math.sin(azimute) * cos, Math.sin(elevacao));
  return { ...camera, position: somar(camera.target, escalar(novaDirecao, distancia)), up: vec3(0, 0, 1) };
}

/** Aplica um deslocamento de órbita respeitando o piso; o pivô (`target`) fica onde está. */
function comPisoOrbita(anterior: SceneCamera, nova: SceneCamera, opcoes: OpcoesOrbita): SceneCamera {
  const delta = subtrair(nova.position, anterior.position);
  const { camera } = deslocarComPiso(anterior, delta, { ...opcoes, moverAlvo: false });
  return { ...nova, position: camera.position };
}

/** Arrastar: yaw/pitch em torno do pivô; distância e alvo ficam. */
export function orbitar(camera: SceneCamera, dxPx: number, dyPx: number, opcoes: OpcoesOrbita = {}): SceneCamera {
  const sensibilidade = opcoes.sensibilidade ?? SENSIBILIDADE_ORBITA;
  const nova = orbitarPorAngulo(camera, -dxPx * sensibilidade, dyPx * sensibilidade);
  return comPisoOrbita(camera, nova, opcoes);
}

/** Pan: desloca alvo e posição no plano da tela (altura em px define a escala). */
export function panOrbita(camera: SceneCamera, dxPx: number, dyPx: number, alturaPx: number, opcoes: OpcoesOrbita = {}): SceneCamera {
  if (alturaPx <= 0) return camera;
  const distancia = Math.max(distanciaOrbita(camera), opcoes.distanciaMin ?? camera.near * 2);
  const metrosPorPx = (2 * distancia * Math.tan(camera.fovY / 2)) / alturaPx;
  const frente = normalizar(subtrair(camera.target, camera.position));
  const direita = normalizar(produtoVetorial(frente, camera.up), vec3(1, 0, 0));
  const cima = normalizar(produtoVetorial(direita, frente), vec3(0, 0, 1));
  const deslocamento = somar(escalar(direita, -dxPx * metrosPorPx), escalar(cima, dyPx * metrosPorPx));
  const { camera: movida } = deslocarComPiso(camera, deslocamento, opcoes);
  return movida;
}

/** Roda/pinça: `deltaY` negativo aproxima (mesma convenção de `passoDoZoom`). Com `distanciaObstaculo`, atravessa paredes. */
export function zoomOrbita(camera: SceneCamera, deltaY: number, opcoes: OpcoesOrbita = {}): SceneCamera {
  const minimo = Math.max(opcoes.distanciaMin ?? camera.near * 2, 0.05);
  const maximo = opcoes.distanciaMax ?? DISTANCIA_MAX;
  const obst = opcoes.distanciaObstaculo;
  if (typeof obst === 'number' && Number.isFinite(obst) && obst > 0 && deltaY !== 0) {
    const dirCam = direcaoDaCamera(camera);
    const frente = escalar(dirCam, -1);
    const distAtual = distanciaOrbita(camera);
    // Ao afastar (`deltaY > 0`), limita a distância de referência à distância da órbita para não dar um salto
    // desproporcional quando o raio atinge a parede oposta de um cômodo logo após atravessar a parede de entrada.
    const distRef = deltaY > 0 ? Math.min(obst, distAtual) : obst;
    const { passo, atravessou } = passoDoZoom(distRef, deltaY);
    const pos = somar(camera.position, escalar(frente, passo));
    if (atravessou) {
      const target = somar(pos, escalar(frente, 2));
      return comPisoOrbita(camera, { ...camera, position: pos, target }, opcoes);
    }
    const distPedida = distAtual - passo;
    if (distPedida < minimo) {
      const target = somar(pos, escalar(frente, minimo));
      return comPisoOrbita(camera, { ...camera, position: pos, target }, opcoes);
    }
    const dist = Math.min(maximo, distPedida);
    const nova = { ...camera, position: somar(camera.target, escalar(dirCam, dist)) };
    return comPisoOrbita(camera, nova, opcoes);
  }
  const distancia = Math.max(minimo, Math.min(maximo, distanciaOrbita(camera) * Math.exp(deltaY * 0.0015)));
  const nova = { ...camera, position: somar(camera.target, escalar(direcaoDaCamera(camera), distancia)) };
  return comPisoOrbita(camera, nova, opcoes);
}

/** `F`: enquadra a caixa mantendo a direção atual; `aspecto` = largura/altura do canvas. */
export function enquadrarCaixa(
  camera: SceneCamera,
  caixa: Caixa3,
  aspecto = 16 / 9,
  opcoes: OpcoesOrbita = {},
): SceneCamera {
  const alvo = centroDaCaixa(caixa);
  const raio = Math.max(diagonalDaCaixa(caixa) / 2, 0.01);
  const meia = Math.tan(camera.fovY / 2);
  const distancia = Math.max(raio / meia, raio / (meia * Math.max(aspecto, 0.1))) * 1.15;
  return elevarAoPiso(
    {
      ...camera,
      target: alvo,
      position: somar(alvo, escalar(direcaoDaCamera(camera), Math.max(distancia, camera.near * 2))),
      up: vec3(0, 0, 1),
    },
    { ...opcoes, moverAlvo: false },
  );
}

/** `Home`: repõe a câmera inicial da sessão (a mesma do primeiro enquadramento). */
export function cameraInicial(caixa: Caixa3 | null): SceneCamera {
  return cameraPadrao(caixa);
}
