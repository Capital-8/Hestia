import { useRef, type ReactElement } from 'react';
import { STAMP_ALIGNS, type StampElement, type StampFieldRef } from '@hestia/model';
import { readImageFile } from '../../editor/sheetImages.ts';
import { useT } from '../../editor/i18n.ts';
import { Alternar, Botao, CampoNumero, CampoTexto, LinhaCampo, Lista, Secao, type OpcaoSeletor } from '../kit/index.ts';

interface Props {
  el: StampElement;
  fieldOptions: readonly OpcaoSeletor[];
  onPatch: (patch: Partial<StampElement>) => void;
  onImageError: () => void;
}

/** Propriedades de um elemento solto (linha, retângulo, texto, campo, logotipo) e a caixa do quadro. */
export function StampElementProps({ el: one, fieldOptions, onPatch, onImageError }: Props): ReactElement {
  const { t } = useT();
  const fileRef = useRef<HTMLInputElement>(null);
  const patch = (v: object): void => onPatch(v as Partial<StampElement>);
  const num = (id: string, label: string, value: number, onCommit: (v: number) => void, min = 0): ReactElement => (
    <LinhaCampo rotulo={label} id={id}>
      <CampoNumero id={id} value={value} decimals={2} unit="mm" min={min} onCommit={onCommit} /> {/* units-ok: medida do carimbo em mm de papel */}
    </LinhaCampo>
  );
  const pickLogo = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    try {
      patch({ src: await readImageFile(file) });
    } catch {
      onImageError();
    }
  };
  return (
    <Secao titulo={t('prn29_props_element')}>
      {one.kind === 'line' ? (
        <>
          {num('pe-x1', 'X1', one.x1, (v) => patch({ x1: v }), -9999)}
          {num('pe-y1', 'Y1', one.y1, (v) => patch({ y1: v }), -9999)}
          {num('pe-x2', 'X2', one.x2, (v) => patch({ x2: v }), -9999)}
          {num('pe-y2', 'Y2', one.y2, (v) => patch({ y2: v }), -9999)}
          {num('pe-wd', t('prn29_line_width'), one.widthMm, (v) => patch({ widthMm: v }))}
        </>
      ) : (
        <>
          {num('pe-x', 'X', one.x, (v) => patch({ x: v }), -9999)}
          {num('pe-y', 'Y', one.y, (v) => patch({ y: v }), -9999)}
          {one.kind === 'grid' ? null : num('pe-w', t('prn29_width'), one.w, (v) => patch({ w: Math.max(1, v) }), 1)}
          {one.kind === 'grid' ? null : num('pe-h', t('prn29_height'), one.h, (v) => patch({ h: Math.max(1, v) }), 1)}
        </>
      )}
      {one.kind === 'rect' ? num('pe-rwd', t('prn29_line_width'), one.widthMm, (v) => patch({ widthMm: v })) : null}
      {one.kind === 'text' ? (
        <LinhaCampo rotulo={t('prn29_text')} id="pe-text">
          <CampoTexto id="pe-text" value={one.text} onCommit={(v) => patch({ text: v, textKey: undefined })} />
        </LinhaCampo>
      ) : null}
      {one.kind === 'field' ? (
        <>
          <LinhaCampo rotulo={t('prn29_field')} id="pe-field">
            <Lista id="pe-field" value={one.field} opcoes={fieldOptions} onChange={(v) => patch({ field: v as StampFieldRef })} />
          </LinhaCampo>
          <LinhaCampo rotulo={t('prn29_field_label')} id="pe-label" dica={t('prn29_field_label_hint')}>
            <CampoTexto id="pe-label" value={one.label ?? ''} placeholder={t('prn29_field_label_default')} onCommit={(v) => patch({ label: v === '' ? undefined : v })} />
          </LinhaCampo>
          <div className="km-row">
            <Alternar id="pe-nolabel" checked={one.label === ''} onChange={(v) => patch({ label: v ? '' : undefined })}>{t('prn29_value_only')}</Alternar>
          </div>
        </>
      ) : null}
      {one.kind === 'text' || one.kind === 'field' ? (
        <>
          {num('pe-size', t('prn29_text_size'), one.sizeMm, (v) => patch({ sizeMm: Math.max(0.5, v) }), 0.5)}
          <LinhaCampo rotulo={t('prn29_align')} id="pe-align">
            <Lista id="pe-align" value={one.align ?? 'left'} opcoes={STAMP_ALIGNS.map((a) => ({ valor: a, rotulo: t(`prn29_align_${a}` as const) }))} onChange={(v) => patch({ align: v })} />
          </LinhaCampo>
          <div className="km-row">
            <Alternar id="pe-fit" checked={one.fit === true} onChange={(v) => patch({ fit: v })}>{t('prn29_fit')}</Alternar>
          </div>
        </>
      ) : null}
      {one.kind === 'logo' ? (
        <div className="km-row">
          <input ref={fileRef} type="file" accept="image/png,image/jpeg" hidden aria-label={t('prn29_choose_image')} onChange={(e) => { void pickLogo(e.target.files?.[0]); e.target.value = ''; }} />
          <Botao onClick={() => fileRef.current?.click()}>{t('prn29_choose_image')}</Botao>
          {one.src ? <Botao onClick={() => patch({ src: undefined })}>{t('prn29_remove_image')}</Botao> : null}
          <span className="km-faint">{one.src ? t('prn29_image_own') : t('prn29_image_sheet')}</span>
        </div>
      ) : null}
    </Secao>
  );
}
