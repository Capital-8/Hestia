import { faceDaNormal, type PecaResolvida } from '@hestia/engine';
import type { FacePeca } from '@hestia/model';
import * as THREE from 'three';
import { pontoNoPlanoDaFachada } from './fachadaOverlay.ts';
import type { AlvoSelecao3D, CliqueFace3D, CliqueVao3D, HoverVao3D, ModoInteracao3DFamilia, SondaClique3D } from './tiposVisualizador.ts';
import type { PecaNaCena } from './visualizadorPecas.ts';
import type { VaosOverlay } from './vaosOverlay.ts';
import { modoFachada } from './vaosOverlayApoio.ts';

/** Configura o raycaster com coordenadas de ponteiro CSS; devolve falso se o canvas tem área zero. */
export function prepararRaycasterCanvas(
  raycaster: THREE.Raycaster,
  camera: THREE.Camera,
  canvas: HTMLCanvasElement,
  clientX: number,
  clientY: number,
): boolean {
  const ret = canvas.getBoundingClientRect();
  if (ret.width <= 0 || ret.height <= 0) return false;
  const ndc = new THREE.Vector2(
    ((clientX - ret.left) / ret.width) * 2 - 1,
    -((clientY - ret.top) / ret.height) * 2 + 1,
  );
  raycaster.setFromCamera(ndc, camera);
  return true;
}

/** Todas as peças visíveis sob o pixel CSS, da mais próxima para a mais distante, sem repetir índices. */
export function pecasSobRaycaster(
  raycaster: THREE.Raycaster,
  camera: THREE.Camera,
  canvas: HTMLCanvasElement,
  visuais: readonly PecaNaCena[],
  indiceDoObjeto: WeakMap<THREE.Object3D, number>,
  clientX: number,
  clientY: number,
): Array<{ indice: number; distancia: number }> {
  if (!prepararRaycasterCanvas(raycaster, camera, canvas, clientX, clientY)) return [];
  const alvos = visuais.filter((v) => v.mesh.visible).map((v) => v.mesh);
  const achados: Array<{ indice: number; distancia: number }> = [];
  const vistos = new Set<number>();
  for (const hit of raycaster.intersectObjects(alvos, false)) {
    const indice = indiceDoObjeto.get(hit.object);
    if (indice === undefined || vistos.has(indice)) continue;
    vistos.add(indice);
    achados.push({ indice, distancia: hit.distance });
  }
  return achados;
}

/** Índice da peça visível sob o pixel CSS, a distância até ela e a face, ou null. */
export function pecaSobRaycaster(
  raycaster: THREE.Raycaster,
  camera: THREE.Camera,
  canvas: HTMLCanvasElement,
  visuais: readonly PecaNaCena[],
  indiceDoObjeto: WeakMap<THREE.Object3D, number>,
  clientX: number,
  clientY: number,
): { indice: number; distancia: number; face: FacePeca | null } | null {
  if (!prepararRaycasterCanvas(raycaster, camera, canvas, clientX, clientY)) return null;
  const alvos = visuais.filter((v) => v.mesh.visible).map((v) => v.mesh);
  const primeiro = raycaster.intersectObjects(alvos, false)[0];
  if (!primeiro) return null;
  const indice = indiceDoObjeto.get(primeiro.object);
  if (indice === undefined) return null;
  const normal = primeiro.face?.normal;
  return { indice, distancia: primeiro.distance, face: normal === undefined ? null : faceDaNormal([normal.x, normal.y, normal.z]) };
}

/** Verifica se a peça bloqueia o hover de espaço no modo Selecionar conforme o alvo ativo. */
export function pecaBloqueiaHoverEspaco(
  alvo: AlvoSelecao3D,
  achada: { indice: number } | null,
  pecas: readonly PecaResolvida[],
): boolean {
  if (alvo === 'espaco') return false;
  if (alvo === 'fachada') return true;
  if (achada === null) return false;
  return pecas[achada.indice]?.papel !== 'fundo';
}

/** Monta o snapshot de sonda (`SondaClique3D`) para o clique no canvas. */
export function montarSondaClique(
  evento: PointerEvent,
  raycaster: THREE.Raycaster,
  camera: THREE.Camera,
  canvas: HTMLCanvasElement,
  visuais: readonly PecaNaCena[],
  indiceDoObjeto: WeakMap<THREE.Object3D, number>,
  vaosOverlay: VaosOverlay,
  corpoSob?: (clientX: number, clientY: number) => { indice: number; distancia: number } | null,
): SondaClique3D {
  const achadas = pecasSobRaycaster(raycaster, camera, canvas, visuais, indiceDoObjeto, evento.clientX, evento.clientY);
  const peca = pecaSobRaycaster(raycaster, camera, canvas, visuais, indiceDoObjeto, evento.clientX, evento.clientY);
  const corpo = corpoSob?.(evento.clientX, evento.clientY) ?? null;
  const preparado = prepararRaycasterCanvas(raycaster, camera, canvas, evento.clientX, evento.clientY);
  return {
    indiceCorpo: corpo?.indice ?? null,
    distanciaCorpo: corpo?.distancia ?? null,
    indicePeca: peca?.indice ?? null,
    distanciaPeca: peca?.distancia ?? null,
    indicesPeca: achadas.map((a) => a.indice),
    facePeca: peca?.face ?? null,
    espaco: preparado ? vaosOverlay.sondarVao(raycaster, evento.clientX, evento.clientY) : null,
    fachada: preparado ? pontoNoPlanoDaFachada(raycaster.ray, 0) : null,
    somar: evento.shiftKey || evento.ctrlKey || evento.metaKey,
    alt: evento.altKey,
    clientX: evento.clientX,
    clientY: evento.clientY,
  };
}

export interface ContextoPointerUp {
  evento: PointerEvent;
  modoInteracao: ModoInteracao3DFamilia;
  raycaster: THREE.Raycaster;
  camera: THREE.Camera;
  canvas: HTMLCanvasElement;
  visuais: readonly PecaNaCena[];
  pecas: readonly PecaResolvida[];
  indiceDoObjeto: WeakMap<THREE.Object3D, number>;
  vaosOverlay: VaosOverlay;
  temOuvintesSonda: boolean;
  emitirSonda: (s: SondaClique3D) => void;
  corpoSob?: (clientX: number, clientY: number) => { indice: number; distancia: number } | null;
  selecionar: (i: number | null) => void;
  emitirSelecionar: (i: number | null, somar: boolean) => void;
  selecionarVao: (id: string | null) => void;
  notificarClicarVao: (c: CliqueVao3D) => void;
  notificarClicarFace: (c: CliqueFace3D) => void;
}

export function tratarPointerUpVisualizador(ctx: ContextoPointerUp): void {
  const { evento, modoInteracao, raycaster, camera, canvas, visuais, pecas, indiceDoObjeto, vaosOverlay } = ctx;
  const prep = (): boolean => prepararRaycasterCanvas(raycaster, camera, canvas, evento.clientX, evento.clientY);
  const pecaIdx = (): number | null =>
    pecaSobRaycaster(raycaster, camera, canvas, visuais, indiceDoObjeto, evento.clientX, evento.clientY)?.indice ?? null;

  if (modoInteracao === 'tampo' || modoInteracao === 'tamponamento' || modoInteracao === 'recorte') {
    if (!prep()) return;
    let face = vaosOverlay.clicarFaceExterna(raycaster);
    if (face === null) {
      const idx = pecaIdx();
      const peca = idx === null ? undefined : pecas[idx];
      if (peca !== undefined && (peca.papel === 'tampo' || peca.papel === 'topo')) face = 'topo';
    }
    if (face !== null) ctx.notificarClicarFace({ face, clientX: evento.clientX, clientY: evento.clientY });
    return;
  }

  if (modoFachada(modoInteracao)) return;

  if (modoInteracao === 'selecionar' || modoInteracao === 'material_conta_gotas' || modoInteracao === 'fita_borda') {
    if (ctx.temOuvintesSonda) {
      ctx.emitirSonda(montarSondaClique(evento, raycaster, camera, canvas, visuais, indiceDoObjeto, vaosOverlay, ctx.corpoSob));
      return;
    }
    if (modoInteracao !== 'selecionar') return;
    const indice = pecaIdx();
    ctx.selecionar(indice);
    ctx.emitirSelecionar(indice, evento.shiftKey || evento.ctrlKey || evento.metaKey);
    if (indice === null && prep()) {
      const clique = vaosOverlay.clicarVao(raycaster, evento.clientX, evento.clientY);
      ctx.selecionarVao(clique?.vaoId ?? null);
      if (clique !== null) ctx.notificarClicarVao(clique);
    } else {
      ctx.selecionarVao(null);
    }
    return;
  }

  if (!prep()) return;
  const clique = vaosOverlay.clicarVao(raycaster, evento.clientX, evento.clientY);
  if (clique !== null) {
    ctx.selecionarVao(modoInteracao === 'frente' ? null : clique.vaoId);
    ctx.notificarClicarVao({ ...clique, alt: evento.altKey });
  }
}

export function tratarPointerMoveVisualizador(ctx: {
  evento: PointerEvent;
  modoInteracao: ModoInteracao3DFamilia;
  alvoSelecao: AlvoSelecao3D;
  raycaster: THREE.Raycaster;
  camera: THREE.Camera;
  canvas: HTMLCanvasElement;
  visuais: readonly PecaNaCena[];
  pecas: readonly PecaResolvida[];
  indiceDoObjeto: WeakMap<THREE.Object3D, number>;
  vaosOverlay: VaosOverlay;
  notificarPassarVao: (h: HoverVao3D | null) => void;
  agendarDesenho: () => void;
}): void {
  const { evento, modoInteracao, alvoSelecao, raycaster, camera, canvas, visuais, pecas, indiceDoObjeto, vaosOverlay } = ctx;
  if (evento.buttons !== 0 || !prepararRaycasterCanvas(raycaster, camera, canvas, evento.clientX, evento.clientY)) return;
  const achada = pecaSobRaycaster(raycaster, camera, canvas, visuais, indiceDoObjeto, evento.clientX, evento.clientY);
  const bloqueado = modoInteracao === 'selecionar' && pecaBloqueiaHoverEspaco(alvoSelecao, achada, pecas);
  const resultado = vaosOverlay.atualizarHover(raycaster, evento.clientX, evento.clientY, bloqueado);
  if (resultado.mudouHoverVao) ctx.notificarPassarVao(resultado.hoverVao);
  if (resultado.mudouVisual) ctx.agendarDesenho();
}
