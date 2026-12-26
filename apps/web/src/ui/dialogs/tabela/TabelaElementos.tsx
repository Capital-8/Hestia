import { useEffect, useRef, useState, type ReactElement } from 'react';
import { faixaVisivel } from '../../../editor/sheetInsertSources.ts';
import { dictOf, useI18n } from '../../../editor/i18n.ts';
import { Icon } from '../../Icon.tsx';
import { vars } from '../../kit/index.ts';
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
  /** Linha de total no fim da tabela, com o rótulo dado. */
  total?: string;
}

/** Uma linha com o rótulo e a soma das colunas somáveis; o rótulo ocupa as colunas antes da primeira somável. */
function LinhaDeSoma<R>({ colunas, linhas, rotulo, classe }: { colunas: readonly ColunaTela<R>[]; linhas: readonly R[]; rotulo: string; classe?: string }): ReactElement {
  const primeira = colunas.findIndex((c) => c.soma);
  const vao = primeira < 0 ? colunas.length : primeira;
  return (
    <tr className={classe}>
      {vao > 0 && <th colSpan={vao}>{rotulo}</th>}
      {colunas.slice(vao).map((c) => {
        const soma = c.soma;
        const v = soma ? linhas.reduce((a, r) => a + soma(r), 0) : null;
        return (
          <td key={c.id} className={c.num ? 'num' : undefined}>
            {v === null ? '' : (c.formatoSoma?.(v) ?? v)}
          </td>
        );
      })}
    </tr>
  );
}

/** Cabeçalho ordenável e linhas de uma tabela de elementos. */
export function TabelaElementos<R>({ colunas, linhas, chave, sort, onSort, virtual, total }: TabelaElementosProps<R>): ReactElement {
  const t = dictOf(useI18n((s) => s.lang));
  const virtualizada = virtual === true || linhas.length > LIMITE_VIRTUAL;
  const { ref, primeira, ultima } = useJanela(linhas.length, virtualizada);
  const espaco = (n: number): ReactElement => (
    <tr className="wsched-vspacer" aria-hidden="true">
      <td colSpan={colunas.length} style={vars({ '--h': Math.max(0, n * LINHA_PX) })} />
    </tr>
  );
  return (
    <div ref={ref} className={virtualizada ? 'wsched-scroll wsched-virtual' : 'wsched-scroll'}>
      <table className="layers wsched">
        <thead>
          <tr>
            {colunas.map((c) => (
              <th key={c.id} className={[c.num ? 'num' : '', virtualizada ? 'wsched-th-sticky' : ''].join(' ').trim() || undefined} aria-sort={sort?.key === c.id ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>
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
          {linhas.slice(primeira, ultima + 1).map((r) => (
            <tr key={chave(r)} className={virtualizada ? 'wsched-vrow' : undefined}>
              {colunas.map((c) => (
                <td key={c.id} className={c.num ? 'num' : c.classe} title={c.dica?.(r)}>
                  {c.celula(r)}
                </td>
              ))}
            </tr>
          ))}
          {ultima < linhas.length - 1 && espaco(linhas.length - 1 - ultima)}
        </tbody>
        {total !== undefined && (
          <tfoot>
            <LinhaDeSoma colunas={colunas} linhas={linhas} rotulo={total} />
          </tfoot>
        )}
      </table>
    </div>
  );
}
