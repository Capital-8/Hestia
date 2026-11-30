/**
 * Captura ampliada da galeria (W10c): visualização em tela cheia dentro da view, `Esc` fecha
 * (`UI §6.3`). A imagem é o Blob URL do `<img>` com `object-fit: contain`; a resolução vem do IHDR.
 */

import type { ReactElement } from 'react';
import { useT } from '../../../editor/i18n.ts';
import { formatarData, formatarResolucao, formatarTamanho, type Captura } from './capturas.ts';
import type { GaleriaHost } from './host.ts';
import { useImagemCaptura } from './imagens.ts';

export interface VisualizadorCapturaProps {
  captura: Captura;
  host: GaleriaHost;
  onFechar: () => void;
}

export function VisualizadorCaptura({ captura, host, onFechar }: VisualizadorCapturaProps): ReactElement {
  const { t, lang } = useT();
  const imagem = useImagemCaptura(host, captura.nome, true);
  const medida = imagem.medida ? ` · ${formatarResolucao(imagem.medida)}` : '';
  return (
    <div className="rv-gal-overlay" role="dialog" aria-modal="true" aria-label={t('rv_gallery_view_aria')}>
      <header className="rv-gal-overlay-cabeca">
        <span className="rv-gal-overlay-nome">{captura.nome}</span>
        <span className="rv-gal-overlay-meta">
          {formatarData(captura.modificadoEpochMs, lang)} · {formatarTamanho(captura.tamanhoBytes, lang)}
          {medida}
        </span>
        <button type="button" className="rv-btn" onClick={onFechar}>
          {t('rv_gallery_close')}
        </button>
      </header>
      <div className="rv-gal-overlay-corpo">
        {imagem.url ? (
          <img className="rv-gal-ampliada" src={imagem.url} alt={captura.nome} decoding="async" draggable={false} />
        ) : (
          <p className="rv-gal-overlay-estado" role="status">
            {imagem.falhou ? t('rv_gallery_missing') : t('rv_gallery_loading_image')}
          </p>
        )}
      </div>
    </div>
  );
}
