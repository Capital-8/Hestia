import type { LabelOp, Viewport } from '@hestia/render';

/** Campos do rótulo que o zoom recalcula (papel × zoom → px): a camada DOM os aplica por quadro, sem re-renderizar o React. */
const CAMPOS_DO_ZOOM: ReadonlySet<string> = new Set(['fontPx', 'widthPx', 'dx', 'dy']);

/**
 * Mesmo conjunto de rótulos, ignorando o que só o zoom muda (corpo da fonte, largura e deslocamento em px). Pan e zoom
 * trocam esses números a cada quadro; a árvore do React só precisa ser refeita quando o conteúdo ou a estrutura muda.
 * Comparação rasa por campo (objetos por referência): na dúvida devolve `false`, nunca esconde uma mudança real.
 */
export function mesmaEstruturaDeRotulos(a: readonly LabelOp[], b: readonly LabelOp[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]! as unknown as Record<string, unknown>;
    const y = b[i]! as unknown as Record<string, unknown>;
    if (x === y) continue;
    for (const k in x) if (!CAMPOS_DO_ZOOM.has(k) && x[k] !== y[k]) return false;
    for (const k in y) if (!CAMPOS_DO_ZOOM.has(k) && !(k in x)) return false;
    // `fontPx` presente/ausente muda o ramo de desenho (anotação x etiqueta): é estrutura.
    if ((x.fontPx === undefined) !== (y.fontPx === undefined) || (x.widthPx === undefined) !== (y.widthPx === undefined)) return false;
  }
  return true;
}

/** A vista que o React precisa ver: só muda com o tamanho (camada de máscaras) ou ao entrar/sair da planta; pan e zoom ficam de fora. */
export function mesmoQuadroDaVista(a: Viewport | null, b: Viewport | null): boolean {
  if (a === null || b === null) return a === b;
  return a.width === b.width && a.height === b.height;
}
