import { useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import { defaultPenTable, graphicsOf, planGraphicsOf, type PenDash, type PenKey, type PenTable, type UserPenSet } from '@hestia/model';
import { editor, useProject } from '../../../editor/controller.ts';
import { useUi } from '../../../editor/state.ts';
import { fmtNum, useT, type Dict } from '../../../editor/i18n.ts';
import {
  applyNewPenTable,
  applyPenPreset,
  applyPenTable,
  restoreAllPens,
  restorePenRows,
  savePenTableSet,
  setPenMode,
  setPenStyle,
  setPenValues,
} from '../../../editor/penTableActions.ts';
import { deleteUserPenSet } from '../../../editor/penSetActions.ts';
import { categoryLabel } from '../../graphicsLabels.ts';
import { Abas, Aviso, Botao, CampoNumero, CampoTexto, Dica, Lista, Rodape, Segmentado } from '../../kit/index.ts';
import { Dialog } from '../Dialog.tsx';
import { conjuntosDoUsuario } from '../penSetsLogic.ts';
import { PenasAvancado } from './PenasAvancado.tsx';
import { PenasPreviaView } from './PenasPreviaView.tsx';
import {
  COR_ENTRADA_PADRAO,
  PEN_ROWS_COM_TRACO,
  PEN_ELEMENT_ROWS,
  PEN_SINGLE_ROWS,
  chavesDaLinha,
  conjuntoEmUso,
  escolherLinha,
  saiNaEscala,
  valoresAoDigitar,
  type PenCol,
  type PenRow,
} from './penasModel.ts';
import './penas.css';

const COLS_ELEMENTO: readonly PenCol[] = ['cut', 'inner', 'view'];
const COL_KEY: Record<PenCol, keyof Dict> = { cut: 'pen_col_cut', inner: 'pen_col_inner', view: 'pen_col_view', value: 'pen_col_value' };
const DASH_KEY: Record<PenDash, keyof Dict> = { solid: 'pen_dash_solid', dashed: 'pen_dash_dashed', 'dash-dot': 'pen_dash_dash_dot', 'dash-dot-dot': 'pen_dash_dash_dot_dot' };
const AUTO = 'auto';

/**
 * Janela de penas: uma tabela, uma linha por elemento, o valor em mm de papel digitado direto na célula. Substitui as
 * janelas de espessuras de linha, estilos de linha e conjuntos de penas (os três comandos da faixa abrem esta). A aba Penas
 * traz a tabela, o modo de escala, os conjuntos, a prévia e a folha de teste; a aba Avançado, o limite de detalhe, os estilos
 * de linha do usuário e a tabela de 16 pesos.
 */
export function PenasDialog({ abaInicial = 'penas' }: { abaInicial?: 'penas' | 'avancado' }): ReactElement {
  const { t } = useT();
  const [aba, setAba] = useState<'penas' | 'avancado'>(abaInicial);
  const close = (): void => useUi.setState({ dialog: null, dialogArg: null });
  const p = useProject();
  const tabela = graphicsOf(p).penTable;
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog
      id="penas"
      title={t('pen_title')}
      sub={t('pen_sub')}
      onClose={close}
      size="XG"
      footer={<Rodape esquerda={tabela ? <Botao onClick={() => setError(restoreAllPens(editor.store).error)}>{t('pen_restore_all')}</Botao> : undefined} onFechar={close} />}
    >
      <Abas
        ariaLabel={t('pen_title')}
        ativa={aba}
        onChange={(id) => setAba(id as 'penas' | 'avancado')}
        abas={[{ id: 'penas', rotulo: t('pen_tab_pens') }, { id: 'avancado', rotulo: t('pen_tab_advanced') }]}
      >
        {aba === 'penas' ? <AbaPenas tabela={tabela} onError={setError} /> : <PenasAvancado />}
      </Abas>
      {error ? <Aviso nivel="erro">{error}</Aviso> : null}
    </Dialog>
  );
}

function AbaPenas({ tabela, onError }: { tabela: PenTable | undefined; onError: (e: string | null) => void }): ReactElement {
  const { t, lang } = useT();
  const p = useProject();
  const levelId = useUi((s) => s.levelId);
  const planViewId = useUi((s) => s.planViewId);
  const escalaDaVista = planGraphicsOf(p, levelId, planViewId ?? undefined).scale;
  const efetiva = tabela ?? PADRAO_VISUAL;
  const ativa = tabela !== undefined;
  const [escolhidas, setEscolhidas] = useState<ReadonlySet<string>>(new Set());
  const ancora = useRef<string | null>(null);
  const [nomeNovo, setNomeNovo] = useState('');
  const doUsuario = conjuntosDoUsuario(p);
  const emUso = ativa ? conjuntoEmUso(efetiva, doUsuario) : null;
  const run = (r: { error: string | null }): void => onError(r.error);

  const aoClicarNome = (id: string, e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }): void => {
    const r = escolherLinha(escolhidas, ancora.current, id, { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey });
    ancora.current = r.ancora;
    setEscolhidas(r.escolhidas);
  };
  const digitar = (linha: PenRow, col: PenCol, mm: number): void => run(setPenValues(editor.store, valoresAoDigitar(linha.id, col, mm, escolhidas)));
  const aoTeclar = (e: KeyboardEvent<HTMLElement>, linha: PenRow, col: PenCol, lista: readonly PenRow[]): void => {
    if (e.key !== 'Enter') return;
    // Enter confirma o valor (o campo grava ao sair) e desce para a linha de baixo, na mesma coluna.
    const i = lista.findIndex((r) => r.id === linha.id);
    const prox = lista.slice(i + 1).find((r) => r.cells[col]);
    if (prox) setTimeout(() => document.getElementById(`pen-${prox.id}-${col}`)?.focus(), 0);
  };
  const nomeDa = (r: PenRow): string => (r.categoria ? categoryLabel(r.categoria, lang) : t(r.rotulo!));
  const corDe = (r: PenRow): string | undefined => efetiva.rows[chavesDaLinha(r)[0] as PenKey].color;
  const tracoDe = (r: PenRow): PenDash | undefined => efetiva.rows[chavesDaLinha(r)[0] as PenKey].dash;
  const alvosDe = (r: PenRow): PenKey[] => {
    const lote = escolhidas.has(r.id) && escolhidas.size > 1 ? [...PEN_ELEMENT_ROWS, ...PEN_SINGLE_ROWS].filter((x) => escolhidas.has(x.id)) : [r];
    return lote.flatMap(chavesDaLinha);
  };
  const celula = (r: PenRow, col: PenCol, lista: readonly PenRow[]): ReactElement => {
    const k = r.cells[col];
    if (!k) return <td key={col} className="pen-vazio" />;
    return (
      <td key={col} onKeyDown={(e) => aoTeclar(e, r, col, lista)}>
        <CampoNumero id={`pen-${r.id}-${col}`} value={efetiva.rows[k].mm} decimals={2} min={0.01} max={10} width={56} disabled={!ativa} onCommit={(v) => digitar(r, col, v)} />
      </td>
    );
  };
  const estilo = (r: PenRow): ReactElement => {
    const cor = corDe(r);
    const traco = tracoDe(r);
    return (
      <>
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
        <td>
          {PEN_ROWS_COM_TRACO.has(r.id) ? <Lista
            ariaLabel={`${t('pen_col_dash')}: ${nomeDa(r)}`}
            value={traco ?? AUTO}
            disabled={!ativa}
            onChange={(v) => run(setPenStyle(editor.store, alvosDe(r), { ...(cor ? { color: cor } : {}), ...(v === AUTO ? {} : { dash: v as PenDash }) }))}
            opcoes={[{ valor: AUTO, rotulo: t('pen_dash_auto') }, ...(Object.keys(DASH_KEY) as PenDash[]).map((d) => ({ valor: d, rotulo: t(DASH_KEY[d]) }))]}
          /> : null}
        </td>
      </>
    );
  };
  const saida = (r: PenRow): string => saiNaEscala(efetiva, r, escalaDaVista).map((n) => fmtNum(n, 2, lang)).join(' / ');
  const cabecalho = (primeira: string, cols: readonly PenCol[]): ReactElement => (
    <tr>
      <th>{primeira}</th>
      {cols.map((c) => <th key={c}>{t(COL_KEY[c])} <span className="km-faint">({t('pen_col_value')})</span></th>)}
      <th>{t('pen_col_color')}</th>
      <th>{t('pen_col_dash')}</th>
      <th>{t('pen_col_out', { n: String(escalaDaVista) })}</th>
      <th />
    </tr>
  );
  const linha = (r: PenRow, cols: readonly PenCol[], lista: readonly PenRow[]): ReactElement => (
    <tr key={r.id} className={escolhidas.has(r.id) ? 'pen-linha escolhida' : 'pen-linha'} data-pen-row={r.id}>
      <th scope="row" className="pen-nome" onClick={(e) => aoClicarNome(r.id, e)} title={r.id === 'site' ? t('pen_row_site_hint') : t('pen_sel_hint')}>{nomeDa(r)}</th>
      {cols.map((c) => celula(r, c, lista))}
      {estilo(r)}
      <td className="pen-saida km-soft">{saida(r)}</td>
      <td>
        <Botao title={t('pen_restore_row')} aria-label={`${t('pen_restore_row')}: ${nomeDa(r)}`} disabled={!ativa} onClick={() => run(restorePenRows(editor.store, alvosDe(r)))}>{t('pen_restore_short')}</Botao>
      </td>
    </tr>
  );
  const opcoesConjunto = [
    { valor: 'standard', rotulo: t('pen_set_standard') },
    { valor: 'light', rotulo: t('pen_set_light') },
    { valor: 'heavy', rotulo: t('pen_set_heavy') },
    ...doUsuario.map((s) => ({ valor: s.id, rotulo: s.name })),
    ...(emUso === null && ativa ? [{ valor: 'custom', rotulo: t('pen_set_custom') }] : []),
  ];
  const aplicarConjunto = (id: string): void => {
    if (id === 'standard' || id === 'light' || id === 'heavy') return run(applyPenPreset(editor.store, id));
    const s: UserPenSet | undefined = doUsuario.find((x) => x.id === id);
    if (s?.penTable) run(applyPenTable(editor.store, s.penTable));
  };
  const usuarioAtual = doUsuario.find((s) => s.id === emUso);
  return (
    <div className="pen-aba">
      {!ativa ? (
        <Aviso nivel="aviso">
          <strong>{t('pen_legacy_title')}</strong> {t('pen_legacy_body')}{' '}
          <Botao variante="primary" onClick={() => run(applyNewPenTable(editor.store))}>{t('pen_legacy_apply')}</Botao>
        </Aviso>
      ) : null}
      <div className="km-row">
        <Segmentado
          ariaLabel={t('pen_mode_label')}
          value={efetiva.mode}
          disabled={!ativa}
          onChange={(v) => run(setPenMode(editor.store, v))}
          opcoes={[{ valor: 'byScale', rotulo: t('pen_mode_scale') }, { valor: 'fixed', rotulo: t('pen_mode_fixed') }]}
        />
        <label htmlFor="pen-conjunto">{t('pen_set_label')}</label>
        <Lista id="pen-conjunto" ariaLabel={t('pen_set_label')} disabled={!ativa} value={emUso ?? 'custom'} onChange={aplicarConjunto} opcoes={opcoesConjunto} />
        {usuarioAtual ? <Botao variante="danger" onClick={() => run(deleteUserPenSet(editor.store, usuarioAtual.id))}>{t('pen_set_delete')}</Botao> : null}
        <div className="pen-nome-conjunto"><CampoTexto id="pen-conjunto-nome" value={nomeNovo} placeholder={t('pen_set_name')} onCommit={setNomeNovo} /></div>
        <Botao disabled={!ativa || nomeNovo.trim() === ''} onClick={() => { const r = savePenTableSet(editor.store, nomeNovo); run(r); if (r.ok) setNomeNovo(''); }}>{t('pen_set_save')}</Botao>
      </div>
      <Dica>{t('pen_mode_hint')}</Dica>
      <div className="pen-corpo">
        <div className="pen-tabelas">
          <table className="layers pen-tabela" aria-label={t('pen_title')}>
            <thead>{cabecalho(t('pen_col_element'), COLS_ELEMENTO)}</thead>
            <tbody>{PEN_ELEMENT_ROWS.map((r) => linha(r, COLS_ELEMENTO, PEN_ELEMENT_ROWS))}</tbody>
          </table>
          <table className="layers pen-tabela" aria-label={t('pen_sec_lines')}>
            <thead>{cabecalho(t('pen_sec_lines'), ['value'])}</thead>
            <tbody>{PEN_SINGLE_ROWS.map((r) => linha(r, ['value'], PEN_SINGLE_ROWS))}</tbody>
          </table>
          <Dica>{escolhidas.size > 1 ? t('pen_sel_count', { n: String(escolhidas.size) }) : t('pen_sel_hint')}</Dica>
        </div>
        <PenasPreviaView table={efetiva} escalaInicial={escalaDaVista} />
      </div>
    </div>
  );
}

/** Valores mostrados (desligados) enquanto o projeto antigo ainda não aplicou a tabela nova. */
const PADRAO_VISUAL: PenTable = defaultPenTable('byScale');
