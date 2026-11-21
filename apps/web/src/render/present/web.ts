/**
 * Apresentação web (F1.14/F1.17): o worker WASM entrega o quadro já pronto; aqui só se desenha.
 *
 * No web não existe `shm`: o `OffscreenCanvas`/frame do worker chega por `apresentar()` (o
 * `RenderStage` expõe `apresentarQuadro` nos ganchos). Sem WebGPU o estado é `unsupported` e não
 * há queda para WebGL2 (`F1.17`); este módulo não decide capacidade, só apresenta o que recebe.
 */

import { criarApresentadorCanvas2d, type ApresentadorPrevia, type CanvasDesenho } from './frame.ts';
import type { OpcoesControladorApresentacao } from './controlador.ts';
import { ControladorApresentacao } from './controlador.ts';

export interface OpcoesApresentacaoWeb extends Omit<OpcoesControladorApresentacao, 'canal' | 'nomeShm' | 'quadroPrevia' | 'assinarBinario' | 'apresentador'> {
  /** Apresentador alternativo (ex.: WebGPU do F1.17); default Canvas2D. */
  apresentador?: ApresentadorPrevia;
  /** `false` no web sem WebGPU: estado `unsupported` (F1.17), sem Canvas2D silencioso. */
  webgpu?: boolean;
  canvas: CanvasDesenho;
}

/**
 * Cria o controlador web com `canal: 'none'` — os frames entram por `apresentar()` (ganchos).
 * Devolve `null` quando o canvas não tem contexto 2D e nenhum apresentador foi injetado, ou quando
 * o web declara `webgpu: false` sem apresentador explícito (B7).
 */
export function criarApresentacaoWeb(opcoes: OpcoesApresentacaoWeb): ControladorApresentacao | null {
  const { canvas, apresentador, webgpu, ...resto } = opcoes;
  if (webgpu === false && !apresentador) return null;
  const efetivo = apresentador ?? criarApresentadorCanvas2d(canvas);
  if (!efetivo) return null;
  return new ControladorApresentacao({ ...resto, canal: 'none', apresentador: efetivo });
}
