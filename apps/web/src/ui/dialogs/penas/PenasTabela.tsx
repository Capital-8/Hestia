import { Fragment, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import type { PenDash, PenKey, PenTable } from '@hestia/model';
import { editor } from '../../../editor/controller.ts';
import { fmtNum, useT, type Dict } from '../../../editor/i18n.ts';
import { restorePenRows, setPenStyle, setPenValues } from '../../../editor/penTableActions.ts';
import { categoryLabel } from '../../graphicsLabels.ts';
import { Botao, CampoNumero, Dica, Lista } from '../../kit/index.ts';
import { COR_ENTRADA_PADRAO, PEN_ALL_ROWS, PEN_ROWS_COM_TRACO, chavesDaLinha, escolherLinha, saiNaEscala, valoresAoDigitar, type PenCol, type PenRow } from './penasModel.ts';

const COL_KEY: Record<PenCol, keyof Dict> = { cut: 'pen_col_cut', view: 'pen_col_view', elev: 'pen_col_elev', inner: 'pen_col_inner', value: 'pen_col_value' };
const DASH_KEY: Record<PenDash, keyof Dict> = { solid: 'pen_dash_solid', dashed: 'pen_dash_dashed', 'dash-dot': 'pen_dash_dash_dot', 'dash-dot-dot': 'pen_dash_dash_dot_dot' };
const AUTO = 'auto';

export interface GrupoDePenas { id: string; rotulo?: keyof Dict; linhas: readonly PenRow[] }

/** Tabela de penas digitada direto na célula (Contornos, Anotação e Detalhamento). `grupos` com rótulo ganham uma faixa de título. */
export function PenasTabela({ tabela, ativa, escala, titulo, cols, grupos, onError }: {
  tabela: PenTable; ativa: boolean; escala: number; titulo: string; cols: readonly PenCol[]; grupos: readonly GrupoDePenas[]; onError: (e: string | null) => void;
}): ReactElement {
  const { t, lang } = useT();
  const [escolhidas, setEscolhidas] = useState<ReadonlySet<string>>(new Set());
  const ancora = useRef<string | null>(null);
  const lista = grupos.flatMap((g) => g.linhas);
  const comTraco = lista.some((r) => PEN_ROWS_COM_TRACO.has(r.id));
  // Com a mesma pena em todas as escalas, a coluna "Sai em 1:N" só repetiria os valores.
  const comSaida = tabela.mode === 'byScale';
  const run = (r: { error: string | null }): void => onError(r.error);
  const nomeDa = (r: PenRow): string => (r.categoria ? categoryLabel(r.categoria, lang) : t(r.rotulo!));
  const alvosDe = (r: PenRow): PenKey[] => (escolhidas.has(r.id) && escolhidas.size > 1 ? PEN_ALL_ROWS.filter((x) => escolhidas.has(x.id)) : [r]).flatMap(chavesDaLinha);

  const aoClicarNome = (id: string, e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }): void => {
    const r = escolherLinha(escolhidas, ancora.current, id, { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey });
    ancora.current = r.ancora;
    setEscolhidas(r.escolhidas);
  };
  const aoTeclar = (e: KeyboardEvent<HTMLElement>, r: PenRow, col: PenCol): void => {
    if (e.key !== 'Enter') return;
    // Enter confirma o valor (o campo grava ao sair) e desce para a linha de baixo, na mesma coluna.
    const prox = lista.slice(lista.indexOf(r) + 1).find((x) => x.cells[col]);
    if (prox) setTimeout(() => document.getElementById(`pen-${prox.id}-${col}`)?.focus(), 0);
  };
  const linha = (r: PenRow): ReactElement => {
    const { color: cor, dash: traco } = tabela.rows[chavesDaLinha(r)[0]!];
    return (
      <tr key={r.id} className={escolhidas.has(r.id) ? 'pen-linha escolhida' : 'pen-linha'} data-pen-row={r.id}>
        <th scope="row" className="pen-nome" onClick={(e) => aoClicarNome(r.id, e)} title={r.id === 'site' ? t('pen_row_site_hint') : t('pen_sel_hint')}>{nomeDa(r)}</th>
        {cols.map((col) => {
          const k = r.cells[col];
          return k ? (
            <td key={col} onKeyDown={(e) => aoTeclar(e, r, col)}>
              <CampoNumero id={`pen-${r.id}-${col}`} value={tabela.rows[k].mm} decimals={2} min={0.01} max={10} width={64} disabled={!ativa} onCommit={(v) => run(setPenValues(editor.store, valoresAoDigitar(r.id, col, v, escolhidas)))} />
            </td>
          ) : <td key={col} className="pen-vazio" />;
        })}
        <td>
          <input
            type="color"
            className="input pen-cor"
            aria-label={`${t('pen_col_color')}: ${nomeDa(r)}`}
            value={cor ?? COR_ENTRADA_PADRAO}
            disabled={!ativa}
            onChange={(e) => run(setPenStyle(editor.store, alvosDe(r), { color: e.target.value, ...(traco ? { dash: traco } : {}) }))}
          />
          {cor ? <Botao title={t('pen_color_reset')} aria-label={t('pen_color_reset')} onClick={() => run(setPenStyle(editor.store, alvosDe(r), { ...(traco ? { dash: traco } : {}) }))}>x</Botao> : null}
        </td>
        {comTraco ? (
          <td>
            {PEN_ROWS_COM_TRACO.has(r.id) ? (
              <Lista
                ariaLabel={`${t('pen_col_dash')}: ${nomeDa(r)}`}
                value={traco ?? AUTO}
                disabled={!ativa}
                onChange={(v) => run(setPenStyle(editor.store, alvosDe(r), { ...(cor ? { color: cor } : {}), ...(v === AUTO ? {} : { dash: v as PenDash }) }))}
                opcoes={[{ valor: AUTO, rotulo: t('pen_dash_auto') }, ...(Object.keys(DASH_KEY) as PenDash[]).map((d) => ({ valor: d, rotulo: t(DASH_KEY[d]) }))]}
              />
            ) : null}
          </td>
        ) : null}
        {comSaida ? <td className="pen-saida km-soft">{saiNaEscala(tabela, r, escala).map((n) => fmtNum(n, 2, lang)).join(' / ')}</td> : null}
        <td>
          <Botao title={t('pen_restore_row')} aria-label={`${t('pen_restore_row')}: ${nomeDa(r)}`} disabled={!ativa} onClick={() => run(restorePenRows(editor.store, alvosDe(r)))}>{t('pen_restore_short')}</Botao>
        </td>
      </tr>
    );
  };
  const nCols = 3 + cols.length + (comTraco ? 1 : 0) + (comSaida ? 1 : 0);
  return (
    <div className="pen-tabelas">
      <table className="layers pen-tabela" aria-label={titulo}>
        <thead>
          <tr>
            <th>{t('pen_col_element')}</th>
            {cols.map((c) => <th key={c}>{t(COL_KEY[c])}</th>)}
            <th>{t('pen_col_color')}</th>
            {comTraco ? <th>{t('pen_col_dash')}</th> : null}
            {comSaida ? <th>{t('pen_col_out', { n: String(escala) })}</th> : null}
            <th />
          </tr>
        </thead>
        <tbody>
          {grupos.map((g) => (
            <Fragment key={g.id}>
              {g.rotulo ? <tr className="pen-grupo"><th colSpan={nCols} scope="colgroup">{t(g.rotulo)}</th></tr> : null}
              {g.linhas.map(linha)}
            </Fragment>
          ))}
        </tbody>
      </table>
      <Dica>{escolhidas.size > 1 ? t('pen_sel_count', { n: String(escolhidas.size) }) : t('pen_sel_hint')}</Dica>
    </div>
  );
}
