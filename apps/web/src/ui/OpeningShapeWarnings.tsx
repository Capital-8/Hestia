import type { ReactElement } from 'react';
import type { Id, Project } from '@hestia/model';
import { useT } from '../editor/i18n.ts';
import { avisosDaForma } from './openingShapeWarnings.ts';

/**
 * Avisos da forma do vão da abertura selecionada, logo abaixo do tipo nas Propriedades. Cada aviso é uma linha
 * `hint`; sem avisos, nada é desenhado (nem uma linha vazia).
 */
export function OpeningShapeWarnings({ p, openingId }: { p: Project; openingId: Id }): ReactElement | null {
  const { lang } = useT();
  const avisos = avisosDaForma(p, openingId, lang);
  if (avisos.length === 0) return null;
  return (
    <>
      {avisos.map((a, i) => <div className="hint" key={`${a.code}-${i}`}>{a.message}</div>)}
    </>
  );
}
