import type { ReactElement } from 'react';
import type { ItemConferenciaQuadro } from '@hestia/model';
import { useT, type Dict } from '../../editor/i18n.ts';
import type { Etapa } from './ColunaEsquerda.tsx';
import { decimais } from './numero.ts';

/*
 * Lista de pendências da montagem. Cada item leva ao ponto do quadro onde está o problema. O que só falta porque o
 * passo ainda não foi feito aparece como "falta fazer" (o do passo atual em destaque); no passo de conferir, tudo é
 * cobrança.
 */

interface Props {
  itens: readonly ItemConferenciaQuadro[];
  /** Nome de cada peça e circuito pelo identificador, para as mensagens não mostrarem código interno. */
  nomes: ReadonlyMap<string, string>;
  onMostrar: (item: ItemConferenciaQuadro) => void;
  etapa: Etapa;
}

type Traduzir = ReturnType<typeof useT>['t'];

const TITULO_DO_GRUPO: Readonly<Record<string, keyof Dict>> = { sem_dr: 'qmj_grupo_sem_dr', molhado_sem_dr: 'qmj_grupo_molhado_sem_dr' };
const NOMES_NUMA_LINHA = 3;

/** Passo que resolve cada falta. */
export const PASSO_DO_QUE_FALTA: Readonly<Record<string, Etapa>> = {
  sem_geral: 'protecoes', circuito_sem_disjuntor: 'circuitos', falta_fio: 'ligacoes', sem_alimentacao: 'ligacoes',
  barra_sem_alimentacao: 'ligacoes', falta_terra_caixa: 'ligacoes',
};

/** Pendências que falam de um borne, não da peça inteira. */
const NOMEIAM_O_BORNE: ReadonlySet<string> = new Set(['borne_com_fios_demais', 'soma_no_borne', 'pontes', 'neutro_misturado']);

export function textoDaPendencia(t: Traduzir, item: ItemConferenciaQuadro, nomes: ReadonlyMap<string, string>): string {
  if (item.mensagem) {
    return item.mensagem
      // Identificadores de borne, barra e condutor entre parênteses não dizem nada a quem lê.
      .replace(/ \((?:(?:borne|bus|circuito)_[^)]*|f_?\w*\d(?:, f_?\w*\d)*)\)/g, '')
      .replace(/"([^"]+)"/g, (tudo, id: string) => (nomes.has(id) ? `"${nomes.get(id)!}"` : tudo));
  }
  const dados = { ...(item.dados ?? {}) };
  // Qual barra, e não só o que ela conduz.
  if (item.codigo === 'barra_sem_alimentacao' && item.pontoId) {
    const barra = nomes.get(item.pontoId.replace(/^bus_(.*)_(entrada|t\d+)$/, '$1'));
    if (barra) return t('qmj_conf_barra_sem_alimentacao', { papeis: barra });
  }
  if (NOMEIAM_O_BORNE.has(item.codigo) && item.pontoId) dados.nome = nomes.get(item.pontoId) ?? '';
  if (dados.nome === '' && typeof dados.tipo === 'string' && dados.tipo !== '') dados.nome = t(`qx_tipo_${dados.tipo}` as keyof Dict);
  if (typeof dados.papeis === 'string') {
    dados.papeis = dados.papeis.split(',').map((p) => t(`qmj_papel_${p}` as keyof Dict)).join(', ');
  }
  for (const [chave, v] of Object.entries(dados)) if (typeof v === 'number') dados[chave] = decimais(v, t);
  return t(`qmj_conf_${item.codigo}` as keyof Dict, dados);
}

export function Conferencia({ itens, nomes, onMostrar, etapa }: Props): ReactElement {
  const { t } = useT();
  const passoDe = (i: ItemConferenciaQuadro): Etapa | undefined => (etapa === 'conferir' || i.severidade !== 'erro' ? undefined : PASSO_DO_QUE_FALTA[i.codigo]);
  const falta = itens.filter((i) => passoDe(i) !== undefined);
  const erros = itens.filter((i) => i.severidade === 'erro' && passoDe(i) === undefined);
  const avisos = itens.filter((i) => i.severidade !== 'erro');

  const linha = (item: ItemConferenciaQuadro, i: number): ReactElement => {
    const passo = passoDe(item);
    const classe = passo === undefined ? item.severidade : passo === etapa ? 'fazer atual' : 'fazer';
    return (
      <li key={`${item.codigo}-${item.moduloId ?? item.pontoId ?? item.circuitoId ?? ''}-${i}`}>
        <button type="button" className={`qmj-pendencia ${classe}`} data-codigo={item.codigo} title={t('qmj_mostrar_onde')} onClick={() => onMostrar(item)}>
          {textoDaPendencia(t, item, nomes)}
        </button>
      </li>
    );
  };
  /** Avisos que citam muitos circuitos: o título conta, e os nomes abrem embaixo. */
  const comNomes = (item: ItemConferenciaQuadro, i: number): ReactElement => {
    const titulo = TITULO_DO_GRUPO[item.codigo];
    const lista = typeof item.dados?.nomes === 'string' ? item.dados.nomes.split(', ') : [];
    if (!titulo || lista.length <= NOMES_NUMA_LINHA) return linha(item, i);
    return (
      <li key={item.codigo}>
        <details className="qmj-grupo">
          <summary className={`qmj-pendencia ${item.severidade}`} data-codigo={item.codigo}>{t(titulo, { n: lista.length })}</summary>
          <ul>{lista.map((nome) => <li key={nome}><button type="button" className={`qmj-pendencia ${item.severidade}`} title={t('qmj_mostrar_onde')} onClick={() => onMostrar(item)}>{nome}</button></li>)}</ul>
        </details>
      </li>
    );
  };
  /** Os circuitos sem disjuntor ocupam uma linha só, que abre a lista. */
  const linhas = (lista: readonly ItemConferenciaQuadro[]): ReactElement[] => {
    const semDisjuntor = lista.filter((i) => i.codigo === 'circuito_sem_disjuntor');
    if (semDisjuntor.length < 2) return lista.map(linha);
    const passo = passoDe(semDisjuntor[0]!);
    const classe = passo === undefined ? 'erro' : passo === etapa ? 'fazer atual' : 'fazer';
    const grupo = (
      <li key="circuitos-sem-disjuntor">
        <details className="qmj-grupo">
          <summary className={`qmj-pendencia ${classe}`} data-codigo="circuitos_sem_disjuntor">{t('qmj_circuitos_sem_disjuntor', { n: semDisjuntor.length })}</summary>
          <ul>{semDisjuntor.map(linha)}</ul>
        </details>
      </li>
    );
    return lista.flatMap((item, i) => (item === semDisjuntor[0] ? [grupo] : item.codigo === 'circuito_sem_disjuntor' ? [] : [linha(item, i)]));
  };

  const doPasso = falta.filter((i) => passoDe(i) === etapa);
  const depois = falta.filter((i) => passoDe(i) !== etapa);
  return (
    <section className="qmj-bloco qmj-conferencia" data-conferencia={itens.length}>
      <h3>{t('qmj_conferencia')}</h3>
      {itens.length === 0 ? (
        <p className="qmj-tudo-certo">{t('qmj_sem_pendencias')}</p>
      ) : (
        <>
          <p className="qmj-contagem">
            {falta.length > 0 ? `${t('qmj_falta_fazer', { n: falta.length })} · ` : ''}{t('qmj_pendencias', { erros: erros.length, avisos: avisos.length })}
          </p>
          <ul>
            {linhas(doPasso)}
            {linhas(erros)}
            {linhas(depois)}
            {avisos.map(comNomes)}
          </ul>
        </>
      )}
    </section>
  );
}
