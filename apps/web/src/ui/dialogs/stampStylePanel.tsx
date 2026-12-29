import { useMemo, type ReactElement } from 'react';
import { STAMP_BLOCKS, STAMP_STYLES, aplicarEstiloDoSelo, type Project, type Sheet, type StampBlockId, type StampStyleId, type StampTemplate } from '@hestia/model';
import { useT, type Dict } from '../../editor/i18n.ts';
import { Dica, Secao } from '../kit/index.ts';
import { StampThumb } from './stampThumb.tsx';

export const BLOCK_MIME = 'application/x-hestia-selo-bloco';

interface Props {
  p: Project;
  tpl: StampTemplate;
  sheet: Sheet;
  onStyle: (id: StampStyleId) => void;
  onBlock: (id: StampBlockId) => void;
}

/** Estilo do selo em um clique (cada botão já mostra o resultado) e blocos prontos para clicar ou arrastar. */
export function StampStylePanel({ p, tpl, sheet, onStyle, onBlock }: Props): ReactElement {
  const { t, lang } = useT();
  const styled = useMemo(() => STAMP_STYLES.map((s) => ({ ...s, tpl: aplicarEstiloDoSelo(tpl, s.id) })), [tpl]);
  return (
    <>
      <Secao titulo={t('se31_styles')}>
        <div className="pr29-styles">
          {styled.map((s) => (
            <button key={s.id} type="button" className="pr29-card" data-estilo={s.id} onClick={() => onStyle(s.id)}>
              <StampThumb p={p} tpl={s.tpl} sheet={sheet} lang={lang} />
              <span>{t(s.textKey as keyof Dict)}</span>
            </button>
          ))}
        </div>
      </Secao>
      <Secao titulo={t('se31_blocks')}>
        <Dica>{t('se31_blocks_hint')}</Dica>
        <div className="pr29-chips">
          {STAMP_BLOCKS.map((b) => (
            <button
              key={b.id}
              type="button"
              className="pr29-chip"
              data-block={b.id}
              draggable
              onDragStart={(e) => { e.dataTransfer.setData(BLOCK_MIME, b.id); e.dataTransfer.effectAllowed = 'copy'; }}
              onClick={() => onBlock(b.id)}
            >
              {t(b.textKey as keyof Dict)}
            </button>
          ))}
        </div>
      </Secao>
    </>
  );
}
