/**
 * Quadro final da captura exibido sobre a prévia ao vivo ao terminar o still: mostra o PNG
 * gerado sem uso de canvas/getImageData e oferece "Salvar", "Abrir na galeria" e "Voltar à prévia".
 * Fecha automaticamente ao mover a câmera ou pressionar Escape.
 */

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactElement } from 'react';
import {
  abrirGaleriaRender,
  limparCapturaConcluidaRender,
  type RenderViewCompletedCapture,
} from '../../editor/renderView.ts';
import { useT } from '../../editor/i18n.ts';
import { Botao, Dica } from '../kit/index.ts';
import { hostDaGaleria } from './galeria/host.ts';

export interface ResultadoCapturaProps {
  capture: RenderViewCompletedCapture;
}

export function ResultadoCaptura({ capture }: ResultadoCapturaProps): ReactElement {
  const { t } = useT();
  const host = hostDaGaleria();
  const barRef = useRef<HTMLDivElement | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedPath, setSavedPath] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let revokedUrl: string | null = null;
    setSavedPath(null);
    if (!host.disponivel()) {
      setImageUrl(null);
      return;
    }
    void host
      .ler(capture.fileName)
      .then((bytes) => {
        if (!active || typeof URL === 'undefined' || typeof Blob === 'undefined') return;
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        const blob = new Blob([copy.buffer], { type: 'image/png' });
        const url = URL.createObjectURL(blob);
        revokedUrl = url;
        setImageUrl(url);
      })
      .catch(() => {
        if (active) setImageUrl(null);
      });
    return () => {
      active = false;
      if (revokedUrl && typeof URL !== 'undefined') URL.revokeObjectURL(revokedUrl);
    };
  }, [host, capture.fileName, capture.jobId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') limparCapturaConcluidaRender();
    };
    globalThis.addEventListener?.('keydown', onKeyDown);
    return () => globalThis.removeEventListener?.('keydown', onKeyDown);
  }, []);

  const handleSave = (): void => {
    if (saving || !host.salvarComo) return;
    setSaving(true);
    void host
      .salvarComo(capture.fileName)
      .then((destino) => {
        if (destino) setSavedPath(destino);
      })
      .catch(() => undefined)
      .finally(() => setSaving(false));
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (barRef.current && e.target instanceof Node && barRef.current.contains(e.target)) return;
    limparCapturaConcluidaRender();
  };

  const metaLine = `${capture.width}×${capture.height}${
    capture.elapsedMs !== null ? ` · ${(capture.elapsedMs / 1000).toFixed(1)} s` : '' // units-ok: tempo de captura em segundos, diagnóstico
  }`;

  return (
    <div
      className="rv-capture-result"
      data-sobre-render=""
      data-capture-result=""
      onWheel={() => limparCapturaConcluidaRender()}
      onPointerDown={handlePointerDown}
    >
      <div className="rv-capture-result-frame">
        {imageUrl ? (
          <img className="rv-capture-result-img" src={imageUrl} alt={t('rv_capture_result_title')} />
        ) : (
          <Dica>{metaLine}</Dica>
        )}
      </div>
      <div className="rv-capture-result-bar" ref={barRef}>
        <div className="rv-capture-result-meta">
          <strong className="rv-capture-result-title">{t('rv_capture_result_title')}</strong>
          <span className="rv-capture-result-sub">
            {savedPath ? t('rv_capture_result_saved', { path: savedPath }) : metaLine}
          </span>
        </div>
        <div className="rv-capture-result-actions">
          <Botao
            variante="primary"
            icone="save"
            disabled={saving || !host.salvarComo}
            onClick={handleSave}
          >
            {t('rv_capture_result_save')}
          </Botao>
          <Botao icone="image" onClick={() => abrirGaleriaRender()}>
            {t('rv_capture_result_gallery')}
          </Botao>
          <Botao icone="eye" onClick={() => limparCapturaConcluidaRender()}>
            {t('rv_capture_result_back')}
          </Botao>
        </div>
      </div>
    </div>
  );
}
