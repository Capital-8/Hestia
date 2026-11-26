/**
 * Cabeçalho da galeria (W10c/W35b): ordenação, filtro por vista salva, pasta de capturas do
 * projeto, comparação e volta à cena. Só apresentação: o estado e os efeitos ficam em
 * `GaleriaRender.tsx`.
 */

import type { ReactElement } from 'react';
import { useT } from '../../../editor/i18n.ts';
import type { OrdemCapturas } from './capturas.ts';

export type FiltroVista = 'todas' | 'sem' | number;

export interface GaleriaCabecalhoProps {
  ordem: OrdemCapturas;
  onOrdem: (ordem: OrdemCapturas) => void;
  filtro: FiltroVista;
  onFiltro: (filtro: FiltroVista) => void;
  vistas: readonly number[];
  pasta: string | null;
  onAbrirPasta: (() => void) | null;
  podeComparar: boolean;
  selecionadas: number;
  onComparar: () => void;
  onVoltar: () => void;
}

export function GaleriaCabecalho({
  ordem,
  onOrdem,
  filtro,
  onFiltro,
  vistas,
  pasta,
  onAbrirPasta,
  podeComparar,
  selecionadas,
  onComparar,
  onVoltar,
}: GaleriaCabecalhoProps): ReactElement {
  const { t } = useT();
  return (
    <header className="rv-gallery-head">
      <div className="rv-gal-cabeca-titulo">
        <h2 className="rv-gallery-title">{t('rv_gallery_title')}</h2>
        {pasta ? (
          <p className="rv-gal-pasta" title={pasta}>
            {t('rv_gallery_path_label')}: <span>{pasta}</span>
          </p>
        ) : null}
      </div>
      <div className="rv-gal-cabeca-acoes">
        <label className="rv-gal-ordenar">
          {t('rv_gallery_sort_label')}
          <select value={ordem} onChange={(e) => onOrdem(e.currentTarget.value as OrdemCapturas)}>
            <option value="recentes">{t('rv_gallery_sort_recent')}</option>
            <option value="antigas">{t('rv_gallery_sort_oldest')}</option>
            <option value="nome">{t('rv_gallery_sort_name')}</option>
          </select>
        </label>
        <label className="rv-gal-ordenar">
          {t('rv_gallery_filter_label')}
          <select
            value={String(filtro)}
            onChange={(e) => onFiltro(e.currentTarget.value === 'todas' || e.currentTarget.value === 'sem' ? e.currentTarget.value : Number(e.currentTarget.value))}
          >
            <option value="todas">{t('rv_gallery_filter_all')}</option>
            {vistas.map((slot) => (
              <option key={slot} value={slot}>
                {t('rv_gallery_filter_saved', { n: slot })}
              </option>
            ))}
            <option value="sem">{t('rv_gallery_filter_none')}</option>
          </select>
        </label>
        {onAbrirPasta ? (
          <button type="button" className="rv-btn" onClick={onAbrirPasta}>
            {t('rv_gallery_open_folder')}
          </button>
        ) : null}
        <button
          type="button"
          className="rv-btn"
          disabled={!podeComparar}
          title={podeComparar ? t('rv_gallery_compare_aria') : selecionadas < 2 ? t('rv_gallery_compare_hint') : t('rv_gallery_exr_note')}
          onClick={onComparar}
        >
          {t('rv_gallery_compare')}
        </button>
        <button type="button" className="rv-btn secondary" onClick={onVoltar}>
          {t('rv_gallery_back')}
        </button>
      </div>
    </header>
  );
}
