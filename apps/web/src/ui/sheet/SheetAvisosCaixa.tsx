import { useMemo, type ReactElement } from 'react';
import type { Project, Sheet } from '@hestia/model';
import { avisosDeCaixaDasVistas } from '../../editor/sheetInsert.ts';
import { fmtNum, useT } from '../../editor/i18n.ts';
import { Aviso } from '../kit/index.ts';

/** Aviso de vistas cujo conteúdo pede caixa maior que a gravada (não altera o projeto). */
export function SheetAvisosCaixa({ p, sheet }: { p: Project; sheet: Pick<Sheet, 'viewports'> }): ReactElement | null {
  const { t, lang } = useT();
  const avisos = useMemo(() => avisosDeCaixaDasVistas(p, sheet), [p, sheet]);
  if (avisos.length === 0) return null;
  return (
    <div className="sheet-avisos">
      <Aviso nivel="aviso">
        {t('cvs_content_needs_larger_box', {
          n: avisos.length,
          w: fmtNum(Math.max(...avisos.map((a) => a.necessaria.w)), 0, lang),
          h: fmtNum(Math.max(...avisos.map((a) => a.necessaria.h)), 0, lang),
        })}
      </Aviso>
    </div>
  );
}
