/**
 * Fábrica do apresentador da prévia (W33b): WebGL2 → WebGL1 → Canvas2D.
 *
 * Mantém a interface `ApresentadorPrevia` do Canvas2D atual, então o `RenderStage` troca de
 * caminho sem mudar o controle de câmera nem o consumidor do canal. Sem WebGL (ou com o contexto
 * indisponível) sobra o Canvas2D de sempre; um `criarFallback` pode ser injetado para o caso de
 * perda irreversível do contexto WebGL.
 */

import { criarApresentadorCanvas2d, type ApresentadorPrevia, type CanvasDesenho } from './frame.ts';
import { ApresentadorWebgl, ATRIBUTOS_GL, type CanvasGl, type ContextoGl, type EstadoContextoGl, type OpcoesApresentadorGl } from './webgl.ts';

export interface OpcoesCriarApresentador {
  /** Canvas2D substituto para perda irreversível do contexto WebGL (ver `webgl.ts`). */
  criarFallback?: () => ApresentadorPrevia | null;
  /** Quadros perdidos antes do fallback; repassado ao apresentador WebGL. */
  tentativasRestauro?: number;
  /** Avisa a interface quando o contexto cai, volta ou cai para o modo simples. */
  aoPerdaContexto?: (estado: EstadoContextoGl) => void;
}

function contexto(
  canvas: CanvasGl,
  tipo: 'webgl2' | 'webgl',
): ContextoGl | null {
  try {
    return canvas.getContext(tipo, { ...ATRIBUTOS_GL });
  } catch {
    return null;
  }
}

/** Cria o melhor apresentador disponível para o canvas; `null` = nenhum backend de desenho. */
export function criarApresentadorPrevia(
  canvas: CanvasDesenho,
  opcoes: OpcoesCriarApresentador = {},
): ApresentadorPrevia | null {
  const alvo = canvas as unknown as CanvasGl;
  const tentativas: Array<{ tipo: 'webgl2' | 'webgl'; gl2: boolean }> = [
    { tipo: 'webgl2', gl2: true },
    { tipo: 'webgl', gl2: false },
  ];
  for (const { tipo, gl2 } of tentativas) {
    const gl = contexto(alvo, tipo);
    if (!gl) continue;
    const opcoesGl: OpcoesApresentadorGl = { gl2 };
    if (opcoes.criarFallback) opcoesGl.criarFallback = opcoes.criarFallback;
    if (opcoes.tentativasRestauro !== undefined) opcoesGl.tentativasRestauro = opcoes.tentativasRestauro;
    if (opcoes.aoPerdaContexto) opcoesGl.aoPerdaContexto = opcoes.aoPerdaContexto;
    const apresentador = ApresentadorWebgl.criar(alvo, gl, opcoesGl);
    // O canvas já recebeu um contexto WebGL: não há como voltar ao 2D no mesmo elemento.
    return apresentador;
  }
  // W33a: o quadro da prévia muda de tamanho (meia resolução durante a interação); o Canvas2D adota
  // a resolução do quadro e o CSS escala a exibição. O WebGL faz isso pela textura por resolução.
  return criarApresentadorCanvas2d(canvas, { adotarResolucaoDoQuadro: true });
}
