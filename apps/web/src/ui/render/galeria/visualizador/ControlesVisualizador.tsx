/**
 * Cabeçalho e rodapé do visualizador (W35c): ações da sessão (informações, comparação, pasta,
 * excluir, fechar), navegação, zoom, atalhos e erro. Sem estado próprio: a tela passa os valores e
 * os callbacks, então o teste SSR confere rótulos e botões sem efeitos.
 */

import type { ReactElement } from 'react';
import { useT } from '../../../../editor/i18n.ts';
import { formatarResolucao, type MedidaCaptura } from '../capturas.ts';
import type { ItemVisualizador } from './nucleo.ts';

export interface CabecaVisualizadorProps {
  item: ItemVisualizador;
  posicao: string;
  informacoes: boolean;
  comparando: boolean;
  comparacaoPossivel: boolean;
  podePasta: boolean;
  podeExcluir: boolean;
  onInformacoes: () => void;
  onComparar: () => void;
  onPasta: () => void;
  onExcluir: () => void;
  onFechar: () => void;
}

export function CabecaVisualizador({
  item,
  posicao,
  informacoes,
  comparando,
  comparacaoPossivel,
  podePasta,
  podeExcluir,
  onInformacoes,
  onComparar,
  onPasta,
  onExcluir,
  onFechar,
}: CabecaVisualizadorProps): ReactElement {
  const { t } = useT();
  return (
    <header className="rvv-cabeca">
      <div className="rvv-titulo">
        <span className="rvv-nome">{item.nome}</span>
        <span className="rvv-contador">{posicao}</span>
      </div>
      <div className="rvv-acoes">
        <button
          type="button"
          className="rvv-btn"
          aria-pressed={informacoes}
          aria-label={t('rv_viewer_info')}
          title={t('rv_viewer_info')}
          onClick={onInformacoes}
        >
          i
        </button>
        <button
          type="button"
          className="rvv-btn"
          aria-pressed={comparando}
          disabled={!comparacaoPossivel}
          aria-label={t('rv_viewer_compare')}
          title={t('rv_viewer_compare')}
          onClick={onComparar}
        >
          ⇆
        </button>
        <button
          type="button"
          className="rvv-btn"
          disabled={!podePasta}
          aria-label={t('rv_viewer_folder')}
          title={t('rv_viewer_folder')}
          onClick={onPasta}
        >
          ▤
        </button>
        <button
          type="button"
          className="rvv-btn rvv-btn-perigo"
          disabled={!podeExcluir}
          aria-label={t('rv_viewer_delete')}
          title={t('rv_viewer_delete')}
          onClick={onExcluir}
        >
          ⌫
        </button>
        <button type="button" className="rvv-btn" aria-label={t('rv_viewer_close')} title={t('rv_viewer_close')} onClick={onFechar}>
          ✕
        </button>
      </div>
    </header>
  );
}

export interface RodapeVisualizadorProps {
  medida: MedidaCaptura | null;
  percentual: number;
  ajustado: boolean;
  real: boolean;
  erro: string | null;
  contador: string;
  onAnterior: () => void;
  onProximo: () => void;
  onZoomMais: () => void;
  onZoomMenos: () => void;
  onAjustar: () => void;
  onReal: () => void;
}

export function RodapeVisualizador({
  medida,
  percentual,
  ajustado,
  real,
  erro,
  contador,
  onAnterior,
  onProximo,
  onZoomMais,
  onZoomMenos,
  onAjustar,
  onReal,
}: RodapeVisualizadorProps): ReactElement {
  const { t } = useT();
  return (
    <footer className="rvv-rodape">
      <div className="rvv-navegacao">
        <button type="button" className="rvv-btn" aria-label={t('rv_viewer_previous')} title={t('rv_viewer_previous')} onClick={onAnterior}>
          ‹
        </button>
        <span className="rvv-posicao" aria-live="polite">
          {formatarResolucao(medida)}
        </span>
        <button type="button" className="rvv-btn" aria-label={t('rv_viewer_next')} title={t('rv_viewer_next')} onClick={onProximo}>
          ›
        </button>
      </div>
      <div className="rvv-zoom">
        <button type="button" className="rvv-btn" aria-label={t('rv_viewer_zoom_out')} title={t('rv_viewer_zoom_out')} onClick={onZoomMenos}>
          −
        </button>
        <span className="rvv-zoom-valor" aria-live="off">
          {t('rv_viewer_zoom_percent', { n: percentual })}
        </span>
        <button type="button" className="rvv-btn" aria-label={t('rv_viewer_zoom_in')} title={t('rv_viewer_zoom_in')} onClick={onZoomMais}>
          +
        </button>
        <button type="button" className="rvv-btn" aria-pressed={ajustado} onClick={onAjustar}>
          {t('rv_viewer_fit')}
        </button>
        <button type="button" className="rvv-btn" aria-pressed={real} onClick={onReal}>
          {t('rv_viewer_actual')}
        </button>
      </div>
      <p className="rvv-atalhos" id="rvv-atalhos">
        {t('rv_viewer_hint')}
      </p>
      {erro ? (
        <p className="rvv-erro" role="alert">
          {erro}
        </p>
      ) : null}
      <span className="rvv-visually-hidden" aria-live="polite">
        {contador}
      </span>
    </footer>
  );
}
