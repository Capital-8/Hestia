import * as THREE from 'three';
import { expandirMovimentoComCaixa, posarGrupoRigido, type Pose } from '@hestia/engine';
import { tm } from '../moveisTextos.ts';
import { componentesDoGrupo, isComponent, levelElevation, normalizarAngulo, unitsOf, type Component, type Id, type Project } from '@hestia/model';
import { Arrasto3D, type ResultadoMover3D } from '../../editor/arrasto3d.ts';
import { editor } from '../../editor/controller.ts';
import { useUi } from '../../editor/state.ts';
import { opcoesDeEncaixeAtuais } from '../../editor/encaixeComponente.ts';
import { contornoDoElemento, parseQuantityText } from '@hestia/tools';
import { distanciaDigitada, encerrarArrastoDaPeca, pontoComDistancia, useArrastoDaPeca } from './distanciaDoArrasto.ts';
import { ndcDoPonto, pontoNoPlanoHorizontal } from './planoHorizontal.ts';

export { ndcDoPonto } from './planoHorizontal.ts';

/** Arrasto de componente armado no `down` da vista 3D. */
export interface ArrastoComponente3D {
  ids: Id[];
  lider: Id;
  /** Altura (m, no mundo) do plano em que o ponteiro anda. */
  planoZ: number;
  /** Chave da sessão: todas as transações do gesto viram um só passo de desfazer. */
  sessao: object;
  arrasto: Arrasto3D;
  /** Já houve ao menos uma transação com alteração (necessário para o Esc desfazer). */
  aplicou: boolean;
  /** Ponto do cursor no começo do gesto (base da distância mostrada e digitada). */
  inicio: { x: number; y: number };
}

export interface ArmarArrasto3DArgs {
  projeto: Project;
  id: Id;
  camera: THREE.Camera;
  ndc: { x: number; y: number };
  selecao: readonly Id[];
  /** Altura (m, mundo) do ponto clicado no móvel; evita saltos em móveis altos ao olhar de frente. */
  alturaClique?: number;
}

/**
 * Ids que o arrasto move: o componente clicado ou todos os membros do conjunto dele, com o clicado primeiro. Um dispositivo
 * elétrico leva a caixa e os demais dispositivos dela; a caixa leva os dispositivos (ficha M51).
 */
export function idsDoArrasto(projeto: Project, id: Id): Id[] {
  const e = projeto.elements[id];
  if (!isComponent(e)) return [id];
  if (e.groupId === undefined) return expandirMovimentoComCaixa(projeto, [id]);
  const membros = componentesDoGrupo(projeto, e.groupId)
    .map((c) => c.id)
    .filter((membro) => membro !== id);
  return expandirMovimentoComCaixa(projeto, [id, ...membros]);
}

/** Seleção ao armar: se o componente já está selecionado, mantém; senão seleciona o grupo inteiro. */
export function selecaoAoArmar(atual: readonly Id[], id: Id, ids: readonly Id[]): Id[] {
  return atual.includes(id) ? [...atual] : [...ids];
}

/** Texto da barra de status para o resultado do passo. */
export function textoStatusArrasto(
  projeto: Project,
  resultado: Pick<ResultadoMover3D, 'parede' | 'vizinho' | 'naoCoube' | 'colisoes'>,
): string {
  if (resultado.naoCoube) return tm('mov_nao_cabe_parede');
  if (resultado.parede !== undefined) return tm('mov_encaixado_parede');
  if (resultado.vizinho !== undefined) return tm('mov_colado_vizinho', { marca: marcaOuId(projeto, resultado.vizinho) });
  const primeiro = resultado.colisoes[0];
  return primeiro !== undefined ? tm('mov_colide_com', { marca: marcaOuId(projeto, primeiro) }) : '';
}

function marcaOuId(projeto: Project, id: Id): string {
  const e = projeto.elements[id];
  return isComponent(e) && e.mark.trim() ? e.mark : id;
}

/**
 * Arma o arrasto quando o `down` caiu sobre um componente. Devolve `null` para qualquer outro elemento ou quando o
 * raio não cruza o plano do piso do líder (aí o gesto segue como órbita, como antes).
 */
export function armarArrasto3d(args: ArmarArrasto3DArgs): ArrastoComponente3D | null {
  const c = args.projeto.elements[args.id];
  if (!isComponent(c)) return null;
  const zBase = levelElevation(args.projeto, c.levelId) + c.z;
  const planoZ = args.alturaClique !== undefined && Number.isFinite(args.alturaClique) ? args.alturaClique : zBase;
  const ponteiro = pontoNoPlanoHorizontal(args.camera, args.ndc, planoZ);
  if (!ponteiro) return null;
  const ids = idsDoArrasto(args.projeto, args.id);
  if (!args.selecao.includes(args.id)) {
    useUi.setState({ selection: selecaoAoArmar(args.selecao, args.id, ids), selectedLevel: null });
  }
  return {
    ids,
    lider: args.id,
    planoZ,
    sessao: {},
    arrasto: new Arrasto3D({ projeto: args.projeto, ids, levelId: c.levelId, ponteiro }),
    aplicou: false,
    inicio: ponteiro,
  };
}

function aplicarResultadoArrasto(estado: ArrastoComponente3D, resultado: ResultadoMover3D): void {
  const versao = editor.store.version;
  editor.store.transaction(
    'mov_undo_mover',
    () => {
      for (const [id, pose] of resultado.poses) {
        editor.store.exec({ type: 'updateComponent', id, patch: { x: pose.x, y: pose.y, rotation: pose.rotation } });
      }
    },
    estado.sessao,
  );
  if (editor.store.version !== versao) estado.aplicou = true;
  useUi.setState({ status: textoStatusArrasto(editor.project, resultado) });
}

/** Um passo do arrasto: move no plano e aplica as poses na sessão única de desfazer. */
export function moverArrasto3d(
  estado: ArrastoComponente3D | null,
  camera: THREE.Camera,
  ndc: { x: number; y: number },
  semEncaixe: boolean,
  pontoNaParede?: { x: number; y: number },
): void {
  if (!estado) return;
  const bruto = pontoNoPlanoHorizontal(camera, ndc, estado.planoZ) ?? pontoNaParede;
  if (!bruto) return;
  if (useArrastoDaPeca.getState().originais === null) {
    useArrastoDaPeca.setState({ originais: estado.ids.flatMap((id) => contornoDoElemento(editor.project, id)), inicio: estado.inicio });
  }
  // Distância digitada: mesma direção do cursor, comprimento exato e sem encaixe.
  const fixa = distanciaDigitada((t) => parseQuantityText(t, unitsOf(editor.project), 'length'));
  const ponto = fixa === null ? bruto : pontoComDistancia(bruto, estado.inicio, fixa);
  useArrastoDaPeca.setState({
    delta: { x: ponto.x - estado.inicio.x, y: ponto.y - estado.inicio.y },
    reaplicar: () => moverArrasto3d(estado, camera, ndc, semEncaixe, pontoNaParede),
  });
  const cameraPos = { x: camera.position.x, y: camera.position.y };
  // O seletor de encaixe da interface decide o vizinho e o modo livre; `semEncaixe` aqui é só o Alt.
  const enc = opcoesDeEncaixeAtuais(semEncaixe);
  const resultado = estado.arrasto.mover(ponto, {
    semEncaixe: enc.semEncaixe || fixa !== null,
    encaixeVizinho: enc.encaixeVizinho && fixa === null,
    cameraPos,
    ...(pontoNaParede && fixa === null ? { pontoNaParede } : {}),
  });
  aplicarResultadoArrasto(estado, resultado);
}

/** Gira o componente (ou grupo) durante o arrasto 3D, na mesma sessão de desfazer. */
export function girarArrasto3d(estado: ArrastoComponente3D | null, deltaRad: number): boolean {
  if (!estado) return false;
  const resultado = estado.arrasto.girar(deltaRad);
  aplicarResultadoArrasto(estado, resultado);
  return true;
}

/**
 * Gira componentes selecionados no 3D em uma única transação de desfazer: individualmente em torno do próprio ponto
 * quando há apenas 1 componente, ou em grupo rígido em torno do centro médio quando há mais de 1.
 */
export function girarComponentesSelecionados(projeto: Project, ids: readonly Id[], deltaRad: number): boolean {
  const vistos = new Set<Id>();
  const componentes: Component[] = [];
  for (const id of ids) {
    if (vistos.has(id)) continue;
    const e = projeto.elements[id];
    if (!isComponent(e)) continue;
    vistos.add(id);
    componentes.push(e);
  }
  if (componentes.length === 0) return false;

  if (componentes.length === 1) {
    const c = componentes[0]!;
    editor.store.transaction('Girar componente', () => {
      editor.store.exec({ type: 'updateComponent', id: c.id, patch: { rotation: normalizarAngulo(c.rotation + deltaRad) } });
    });
    return true;
  }

  const cx = componentes.reduce((s, c) => s + c.x, 0) / componentes.length;
  const cy = componentes.reduce((s, c) => s + c.y, 0) / componentes.length;
  const iniciais = new Map<Id, Pose>();
  for (const c of componentes) {
    iniciais.set(c.id, { x: c.x, y: c.y, rotation: c.rotation, mirrored: c.mirrored, z: c.z });
  }
  const lider = componentes[0]!;
  const cos = Math.cos(deltaRad);
  const sin = Math.sin(deltaRad);
  const lx = lider.x - cx;
  const ly = lider.y - cy;
  const poseFinalDoLider: Pose = {
    x: cx + lx * cos - ly * sin,
    y: cy + lx * sin + ly * cos,
    rotation: lider.rotation + deltaRad,
    mirrored: lider.mirrored,
    z: lider.z,
  };
  const poses = posarGrupoRigido({ lider: lider.id, iniciais, poseFinalDoLider });
  editor.store.transaction('Girar componente', () => {
    for (const [id, pose] of poses) {
      editor.store.exec({
        type: 'updateComponent',
        id,
        patch: { x: pose.x, y: pose.y, rotation: normalizarAngulo(pose.rotation) },
      });
    }
  });
  return true;
}

/** Arma o arrasto a partir do ponto local do canvas (px), sem o chamador montar o NDC. */
export function armarArrastoNoPonto(
  projeto: Project,
  id: Id,
  camera: THREE.Camera,
  ponto: { x: number; y: number },
  tamanho: { width: number; height: number },
  selecao: readonly Id[],
  alturaClique?: number,
): ArrastoComponente3D | null {
  return armarArrasto3d({ projeto, id, camera, ndc: ndcDoPonto(ponto, tamanho), selecao, alturaClique });
}

/** Um passo do arrasto a partir do ponto local do canvas (px). */
export function moverArrastoNoPonto(
  estado: ArrastoComponente3D | null,
  camera: THREE.Camera,
  ponto: { x: number; y: number },
  tamanho: { width: number; height: number },
  semEncaixe: boolean,
  pontoNaParede?: { x: number; y: number },
): void {
  moverArrasto3d(estado, camera, ndcDoPonto(ponto, tamanho), semEncaixe, pontoNaParede);
}

/** Cancela o gesto: desfaz a sessão inteira, sem deixar passo novo no histórico. */
export function cancelarArrasto3d(estado: ArrastoComponente3D | null): void {
  encerrarArrastoDaPeca();
  if (!estado?.aplicou) return;
  editor.store.undo();
  estado.aplicou = false;
}

/**
 * Trata o Esc durante o arrasto: desfaz a sessão, chama `aoEncerrar` para zerar o gesto da vista e consome a tecla.
 * Devolve `false` quando não havia arrasto armado (o Esc segue o caminho de sempre).
 */
export function cancelarArrastoComEsc(
  e: KeyboardEvent,
  estado: ArrastoComponente3D | null,
  aoEncerrar: () => void,
): boolean {
  if (e.key !== 'Escape' || !estado) return false;
  cancelarArrasto3d(estado);
  aoEncerrar();
  e.preventDefault();
  e.stopImmediatePropagation();
  return true;
}
