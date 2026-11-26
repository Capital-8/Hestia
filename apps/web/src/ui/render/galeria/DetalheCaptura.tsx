/**
 * Detalhe da captura selecionada (W10c/W35b): metadados, resolução do IHDR, "Abrir", "Salvar
 * como…", "Refazer este render", exclusão e a preferência de salvar sem perguntar.
 *
 * Só apresentação: o estado e as ações de disco ficam em `GaleriaRender.tsx`/`host.ts`.
 */

import type { ReactElement } from 'react';
import { useT } from '../../../editor/i18n.ts';
import { extensaoDaCaptura, formatarData, formatarResolucao, formatarTamanho, type Captura } from './capturas.ts';
import type { GaleriaHost } from './host.ts';
import { useImagemCaptura } from './imagens.ts';

export interface DetalheCapturaProps {
  captura: Captura;
  host: GaleriaHost;
  erroExclusao: string | null;
  onAbrir: () => void;
  onExcluir: () => void;
  onSalvarComo?: () => void;
  onRefazer?: () => void;
  salvarSemPerguntar?: boolean;
  onSalvarSemPerguntar?: (valor: boolean) => void;
  aviso?: string | null;
  erroAcao?: string | null;
}

export function DetalheCaptura({
  captura,
  host,
  erroExclusao,
  onAbrir,
  onExcluir,
  onSalvarComo,
  onRefazer,
  salvarSemPerguntar,
  onSalvarSemPerguntar,
  aviso,
  erroAcao,
}: DetalheCapturaProps): ReactElement {
  const { t, lang } = useT();
  const exr = extensaoDaCaptura(captura.nome) === 'exr';
  const imagem = useImagemCaptura(host, captura.nome, !exr);
  const meta = captura.metadados ?? null;
  return (
    <section className="rv-gal-detalhe" aria-label={t('rv_gallery_detail_aria')}>
      <dl className="rv-gal-detalhe-lista">
        <div>
          <dt>{t('rv_gallery_meta_name')}</dt>
          <dd>{captura.nome}</dd>
        </div>
        <div>
          <dt>{t('rv_gallery_meta_date')}</dt>
          <dd>{formatarData(captura.modificadoEpochMs, lang)}</dd>
        </div>
        <div>
          <dt>{t('rv_gallery_meta_size')}</dt>
          <dd>{formatarTamanho(captura.tamanhoBytes, lang)}</dd>
        </div>
        <div>
          <dt>{t('rv_gallery_meta_resolution')}</dt>
          <dd>{formatarResolucao(imagem.medida)}</dd>
        </div>
        {meta ? (
          <div>
            <dt>{t('rv_gallery_meta_view')}</dt>
            <dd>{meta.vista ? t('rv_gallery_filter_saved', { n: meta.vista.slot }) : '—'}</dd>
          </div>
        ) : null}
        {meta ? (
          <div>
            <dt>{t('rv_gallery_meta_samples')}</dt>
            <dd>{meta.qualidade.samples}</dd>
          </div>
        ) : null}
      </dl>
      {exr ? <p className="rv-gal-nota">{t('rv_gallery_exr_note')}</p> : null}
      {erroExclusao ? (
        <p className="rv-gal-erro" role="alert">
          {erroExclusao}
        </p>
      ) : null}
      {erroAcao ? (
        <p className="rv-gal-erro" role="alert">
          {erroAcao}
        </p>
      ) : null}
      {aviso ? <p className="rv-gal-aviso" role="status">{aviso}</p> : null}
      <div className="rv-gal-acoes">
        <button type="button" className="rv-btn rv-btn-primary" disabled={exr} onClick={onAbrir}>
          {t('rv_gallery_view')}
        </button>
        {onSalvarComo ? (
          <button type="button" className="rv-btn" onClick={onSalvarComo}>
            {t('rv_gallery_save_as')}
          </button>
        ) : null}
        {onRefazer ? (
          <button
            type="button"
            className="rv-btn"
            disabled={!meta}
            title={meta ? t('rv_gallery_refazer') : t('rv_gallery_refazer_hint')}
            onClick={onRefazer}
          >
            {t('rv_gallery_refazer')}
          </button>
        ) : null}
        <button type="button" className="rv-btn secondary" onClick={onExcluir}>
          {t('rv_gallery_delete')}
        </button>
      </div>
      {onSalvarSemPerguntar ? (
        <label className="rv-gal-auto">
          <input type="checkbox" checked={salvarSemPerguntar === true} onChange={(e) => onSalvarSemPerguntar(e.currentTarget.checked)} />
          {t('rv_gallery_auto_save')}
        </label>
      ) : null}
    </section>
  );
}
