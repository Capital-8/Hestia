/**
 * API pública do visualizador (W35c): a galeria (W35b) chama `abrirVisualizador(itens, indice)` e a
 * casca do app monta `<VisualizadorTelaCheiaHost />` uma vez.
 */

export { VisualizadorTelaCheia, VisualizadorTelaCheiaHost, type VisualizadorTelaCheiaProps } from './VisualizadorTelaCheia.tsx';
export {
  abrirVisualizador,
  atualizarSessaoVisualizador,
  fecharVisualizador,
  obterSessaoVisualizador,
  removerItemVisualizador,
  useSessaoVisualizador,
} from './loja.ts';
export type { SessaoVisualizador } from './nucleo.ts';
export {
  DIVISOR_PADRAO,
  QUADROS_POR_SEGUNDO,
  ZOOM_MAXIMO,
  ZOOM_MINIMO,
  ZOOM_PADRAO,
  ZOOM_PASSO,
  itemDeCaptura,
  type InfoVisualizador,
  type ItemVisualizador,
  type OpcoesVisualizador,
  type TipoMidia,
} from './nucleo.ts';
