import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { faixaVisivel } from '../../../editor/sheetInsertSources.ts';
import { dictOf, t as translate, useI18n } from '../../../editor/i18n.ts';
import { Icon } from '../../Icon.tsx';
import { somar, type Grupo } from './agrupar.ts';
import { vars } from '../../kit/index.ts';
import type { Id } from '@hestia/model';
import { linhaClicavel } from './linhaClicavel.ts';
import type { ColunaTela } from './colunas.ts';
import type { Ordem } from './useEstadoTabela.ts';

/** Altura fixa de cada linha da tabela virtualizada (a mesma do CSS `.wsched-vrow`) e janela antes da primeira medição. */
const LINHA_PX = 26;
const ALTURA_PADRAO = 360;
const FOLGA = 4;
/** Acima disto a tabela desenha só a faixa visível. */
const LIMITE_VIRTUAL = 200;

/** Só a faixa visível de uma lista longa de linhas de altura fixa. */
function useJanela(total: number, ativa: boolean): { ref: React.RefObject<HTMLDivElement | null>; primeira: number; ultima: number } {
  const ref = useRef<HTMLDivElement | null>(null);
  const [rolagem, setRolagem] = useState(0);
  const [altura, setAltura] = useState(ALTURA_PADRAO);
  useEffect(() => {
    const el = ref.current;
    if (!el || !ativa) return undefined;
    const medir = (): void => {
      if (el.clientHeight > 0) setAltura(el.clientHeight);
    };
    medir();
    const aoRolar = (): void => setRolagem(el.scrollTop);
    el.addEventListener('scroll', aoRolar, { passive: true });
    let observador: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observador = new ResizeObserver(medir);
      observador.observe(el);
    }
    return () => {
      el.removeEventListener('scroll', aoRolar);
      observador?.disconnect();
    };
  }, [ativa]);
  if (!ativa) return { ref, primeira: 0, ultima: total - 1 };
  const efetiva = Math.min(Math.max(0, rolagem), Math.max(0, total * LINHA_PX - altura));
  return { ref, ...faixaVisivel(total, LINHA_PX, efetiva, altura, FOLGA) };
}

export interface TabelaElementosProps<R> {
  colunas: readonly ColunaTela<R>[];
  linhas: readonly R[];
  chave: (r: R) => string;
  sort: Ordem | null;
  onSort: (key: string) => void;
  /** Força a virtualização mesmo em tabelas curtas. */
  virtual?: boolean;
  /** Linha de total no fim da tabela, com o rótulo dado (sem agrupamento). */
  total?: string;
  /** Grupos com subtotal; o total geral é a soma dos subtotais. */
  grupos?: readonly Grupo<R>[] | null;
  /** Elementos de uma linha: com isto, clicar na linha (ou Enter nela) os seleciona no desenho. */
  alvos?: (r: R) => readonly Id[];
}

/** Somas das colunas somáveis (null nas demais). */
const somasDe = <R,>(colunas: readonly ColunaTela<R>[], linhas: readonly R[]): (number | null)[] => colunas.map((c) => (c.soma ? somar(linhas, c.soma) : null));

/** Uma linha com o rótulo e as somas; o rótulo ocupa as colunas antes da primeira somável. */
function LinhaDeSoma<R>({ colunas, somas, rotulo, classe }: { colunas: readonly ColunaTela<R>[]; somas: readonly (number | null)[]; rotulo: string; classe?: string }): ReactElement {
  const primeira = colunas.findIndex((c) => c.soma);
  const vao = primeira < 0 ? colunas.length : primeira;
  return (
    <tr className={classe}>
      {vao > 0 && <th colSpan={vao}>{rotulo}</th>}
      {colunas.slice(vao).map((c, i) => {
        const v = somas[vao + i];
        const texto = v === null || v === undefined ? '' : (c.formatoSoma?.(v) ?? v);
        return (
          <td key={c.id} className={c.num ? 'num' : undefined}>
            {vao === 0 && i === 0 ? <>{rotulo}: {texto}</> : texto}
          </td>
        );
      })}
    </tr>
  );
}

/** Item da tabela na tela: cabeçalho de grupo, linha de dados ou subtotal. */
type Item<R> = { g: Grupo<R> } | { r: R } | { s: Grupo<R> };

/** Cabeçalho ordenável e linhas de uma tabela de elementos. */
export function TabelaElementos<R>({ colunas, linhas, chave, sort, onSort, virtual, total, grupos, alvos }: TabelaElementosProps<R>): ReactElement {
  const lang = useI18n((s) => s.lang);
  const t = dictOf(lang);
  const itens = useMemo((): Item<R>[] => (grupos ? grupos.flatMap((g): Item<R>[] => [{ g }, ...g.linhas.map((r) => ({ r })), { s: g }]) : linhas.map((r) => ({ r }))), [grupos, linhas]);
  // As somas só mudam com os grupos ou com o conjunto de colunas; rolar a tabela não soma de novo.
  const idsDasColunas = colunas.map((c) => c.id).join('|');
  const somas = useMemo(() => {
    const porGrupo = new Map((grupos ?? []).map((g) => [g.id, somasDe(colunas, g.linhas)] as const));
    const geral = grupos
      ? colunas.map((c, i) => (c.soma ? somar([...porGrupo.values()], (v) => v[i] ?? null) : null))
      : total !== undefined ? somasDe(colunas, linhas) : null;
    return { porGrupo, geral };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [grupos, linhas, total, idsDasColunas]);
  const virtualizada = virtual === true || itens.length > LIMITE_VIRTUAL;
  const { ref, primeira, ultima } = useJanela(itens.length, virtualizada);
  const linhaFixa = virtualizada ? ' wsched-vrow' : '';
  // Na tabela virtualizada a largura só cresce enquanto as colunas não mudam: rolar não faz a janela tremer.
  const tabela = useRef<HTMLTableElement | null>(null);
  useLayoutEffect(() => {
    tabela.current?.style.removeProperty('--larg');
  }, [idsDasColunas]);
  useLayoutEffect(() => {
    const el = tabela.current;
    if (el && virtualizada && el.offsetWidth > 0) el.style.setProperty('--larg', `${el.offsetWidth}px`);
  });
  const desenhar = (item: Item<R>): ReactElement => {
    if ('g' in item) {
      return (
        <tr key={`g:${item.g.id}`} className={`wsched-grupo${linhaFixa}`}>
          <th colSpan={colunas.length}>{item.g.titulo} ({item.g.linhas.length})</th>
        </tr>
      );
    }
    if ('s' in item) {
      return <LinhaDeSoma key={`s:${item.s.id}`} colunas={colunas} somas={somas.porGrupo.get(item.s.id)!} rotulo={translate(lang, 'tab31_subtotal', { nome: item.s.titulo })} classe={`wsched-subtotal${linhaFixa}`} />;
    }
    const r = item.r;
    return (
      <tr key={chave(r)} {...linhaClicavel(lang, virtualizada ? 'wsched-vrow' : '', alvos && (() => alvos(r)))}>
        {colunas.map((c) => (
          <td key={c.id} className={c.num ? 'num' : c.classe} title={c.dica?.(r)}>
            {c.celula(r)}
          </td>
        ))}
      </tr>
    );
  };
  const espaco = (n: number): ReactElement => (
    <tr className="wsched-vspacer" aria-hidden="true">
      <td colSpan={colunas.length} style={vars({ '--h': Math.max(0, n * LINHA_PX) })} />
    </tr>
  );
  return (
    <div ref={ref} className={virtualizada ? 'wsched-scroll wsched-virtual' : 'wsched-scroll'}>
      <table ref={tabela} className="layers wsched">
        <thead>
          <tr>
            {colunas.map((c) => (
              <th key={c.id} data-col={c.id} className={c.num ? 'num wsched-th-sticky' : 'wsched-th-sticky'} aria-sort={sort?.key === c.id ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>
                {c.ordenavel === false ? (
                  c.titulo
                ) : (
                  <button type="button" className="sortbtn" onClick={() => onSort(c.id)} title={t.sched_sort_col}>
                    {c.titulo}
                    {sort?.key === c.id ? <Icon name={sort.dir === 1 ? 'up' : 'down'} size={11} /> : null}
                  </button>
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {primeira > 0 && espaco(primeira)}
          {itens.slice(primeira, ultima + 1).map(desenhar)}
          {ultima < itens.length - 1 && espaco(itens.length - 1 - ultima)}
        </tbody>
        {somas.geral && (
          <tfoot>
            <LinhaDeSoma colunas={colunas} somas={somas.geral} rotulo={grupos ? t.tab31_grand_total : total!} classe="wsched-total-geral" />
          </tfoot>
        )}
      </table>
    </div>
  );
}
