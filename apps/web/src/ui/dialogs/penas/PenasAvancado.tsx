import { Fragment, useState, type ReactElement } from 'react';
import { graphicsOf, type GraphicsCategory, type ProjectGraphics } from '@hestia/model';
import { editor, useProject } from '../../../editor/controller.ts';
import { editProjectGraphics, type ProjectGraphicsPatch } from '../../../editor/graphicsActions.ts';
import { useT } from '../../../editor/i18n.ts';
import { CATEGORY_GROUPS, categoryGroupLabel, categoryLabel, WEIGHTS } from '../../graphicsLabels.ts';
import { Aviso, CampoNumero, Dica, LinhaCampo, Lista, Secao } from '../../kit/index.ts';
import { EstilosDeLinhaEditor } from './EstilosDeLinhaEditor.tsx';

const SCALE_COLUMNS = ['1:50', '1:100', '1:200'] as const;

/**
 * Aba Avançado da janela de penas: o limite de detalhe por escala, a tabela de 16 pesos com os pesos por categoria (é ela que
 * manda nos projetos que ainda não usam a tabela nova e nas exceções por vista) e os estilos de linha do usuário.
 * Cada edição é um comando (um passo de desfazer).
 */
export function PenasAvancado(): ReactElement {
  const { t, lang } = useT();
  const p = useProject();
  const g = graphicsOf(p);
  const [error, setError] = useState<string | null>(null);
  const run = (patch: ProjectGraphicsPatch): void => setError(editProjectGraphics(editor.store, patch).error);
  const setCell = (row: number, col: number, mm: number): void => {
    const table = g.lineWeights.map((r) => [...r] as [number, number, number]);
    table[row]![col] = mm;
    run({ lineWeights: table });
  };
  const setCategory = (c: GraphicsCategory, key: 'cutWeight' | 'projectionWeight', weight: number): void =>
    run({ categories: { [c]: { [key]: weight } } as ProjectGraphicsPatch['categories'] });
  const setDetail = (key: keyof ProjectGraphics['detailByScale'], scale: number): void => run({ detailByScale: { [key]: scale } });
  return (
    <div className="km-col">
      <Dica>{t('pen_adv_sub')}</Dica>
      <Secao titulo={t('pen_adv_detail')}>
        <LinhaCampo rotulo={t('dlt_lw_fine')} id="lw-fine">
          {(id) => <CampoNumero id={id} value={g.detailByScale.fineMax} decimals={0} min={1} width={72} onCommit={(v) => setDetail('fineMax', v)} />}
        </LinhaCampo>
        <LinhaCampo rotulo={t('dlt_lw_medium')} id="lw-medium">
          {(id) => <CampoNumero id={id} value={g.detailByScale.mediumMax} decimals={0} min={1} width={72} onCommit={(v) => setDetail('mediumMax', v)} />}
        </LinhaCampo>
        <Dica>{t('dlt_lw_help')}</Dica>
      </Secao>
      <EstilosDeLinhaEditor />
      <Secao titulo={t('pen_adv_legacy')} recolhivel aberta={false} estadoId="penas.legado">
        <table className="layers" aria-label={t('dlt_a11y_lw_table')}>
          <thead>
            <tr>
              <th>{t('dlt_col_weight')}</th>
              {SCALE_COLUMNS.map((s) => <th key={s}>{s}</th>)}
            </tr>
          </thead>
          <tbody>
            {g.lineWeights.map((row, i) => (
              <tr key={i}>
                <td>{i + 1}</td>
                {row.map((mm, col) => (
                  <td key={col}>
                    <CampoNumero id={`lw-${i + 1}-${col}`} value={mm} decimals={2} min={0.01} width={72} onCommit={(v) => setCell(i, col, v)} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <table className="layers" aria-label={t('dlt_a11y_lw_categories')}>
          <thead>
            <tr>
              <th>{t('dlt_col_category')}</th>
              <th>{t('dlt_col_cut')}</th>
              <th>{t('dlt_col_projection')}</th>
            </tr>
          </thead>
          <tbody>
            {CATEGORY_GROUPS.map((group) => (
              <Fragment key={group.id}>
                <tr className="cat-group" data-category-group={group.id}>
                  <th colSpan={3} scope="colgroup" className="dlg-th-group">{categoryGroupLabel(group, lang)}</th>
                </tr>
                {group.categories.map((c) => (
                  <tr key={c} data-category={c}>
                    <td>{categoryLabel(c, lang)}</td>
                    {(['cutWeight', 'projectionWeight'] as const).map((key) => (
                      <td key={key}>
                        <Lista
                          id={`lwc-${c}-${key}`}
                          ariaLabel={key === 'cutWeight' ? t('dlt_a11y_cut_weight_of', { category: categoryLabel(c, lang) }) : t('dlt_a11y_projection_weight_of', { category: categoryLabel(c, lang) })}
                          value={String(g.categories[c][key])}
                          onChange={(v) => setCategory(c, key, Number(v))}
                          opcoes={WEIGHTS.map((w) => ({ valor: String(w), rotulo: String(w) }))}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </Secao>
      {error && <Aviso nivel="erro">{error}</Aviso>}
    </div>
  );
}
