import type { DragEvent, ReactElement } from 'react';
import { numeracaoDosCircuitos, totalDoCircuito, type Component, type DimensionamentoDoQuadro, type Project } from '@hestia/model';
import { useT, type Dict } from '../../editor/i18n.ts';
import { Vazio } from '../kit/index.ts';
import { TIPO_ARRASTO_CIRCUITO, TIPO_ARRASTO_PECA } from './EsquemaVista.tsx';
import { decimais } from './numero.ts';
import { chaveDaChegada } from './UsoDoQuadro.tsx';

/* Coluna esquerda da janela: o passo a passo (guia, sem bloquear), os circuitos do projeto e as peças. */

export const ETAPAS = ['caixa', 'chegada', 'protecoes', 'circuitos', 'ligacoes', 'conferir'] as const;
export type Etapa = (typeof ETAPAS)[number];

export interface SituacaoEtapa { feita: boolean; contador?: string }

/** Peças do dia a dia, em botões; as demais ficam na lista "mais peças". */
const PECAS_PRINCIPAIS = ['disjuntor-1p', 'disjuntor-2p', 'disjuntor-3p', 'dr-2p', 'dps-1p', 'geral', 'cego'] as const;
export const PECAS_A_PARTE = [
  'disjuntor-4p', 'disjuntor-1p-n', 'disjuntor-din-alto', 'caixa-moldada', 'seccionador', 'contator', 'rele-impulso',
  'temporizador', 'rele-falta-fase', 'guarda-motor', 'fusivel-10x38', 'fusivel-14x51', 'medidor-energia', 'voltimetro',
  'amperimetro', 'sinaleiro', 'tomada-din', 'borne-passagem',
] as const;

interface Props {
  projeto: Project;
  componente: Component;
  etapa: Etapa;
  situacao: Readonly<Record<Etapa, SituacaoEtapa>>;
  dimensionamento: DimensionamentoDoQuadro;
  onEtapa: (e: Etapa) => void;
  onCircuito: (circuitoId: string) => void;
  onPeca: (catalogoId: string) => void;
  onAlimentar: () => void;
}

function arrastar(tipo: string, valor: string) {
  return (e: DragEvent<HTMLElement>): void => {
    e.dataTransfer.setData(tipo, valor);
    e.dataTransfer.effectAllowed = 'copy';
  };
}

export function ColunaEsquerda({ projeto, componente, etapa, situacao, dimensionamento, onEtapa, onCircuito, onPeca, onAlimentar }: Props): ReactElement {
  const { t } = useT();
  const numeros = numeracaoDosCircuitos(projeto, componente);
  // Quem já tem número no trilho vem na ordem dele; o resto, pelo nome.
  const circuitos = Object.values(projeto.circuitosEletricos ?? {})
    .filter((c) => c.quadroId === componente.id)
    .sort((a, b) => (numeros.get(a.id) ?? Infinity) - (numeros.get(b.id) ?? Infinity) || a.nome.localeCompare(b.nome, undefined, { numeric: true }));
  const noTrilho = new Set((componente.modulos ?? []).filter((m) => m.tipo !== 'DR2P' && m.tipo !== 'DR4P').map((m) => m.circuitoId));
  const nomePeca = (id: string): string => t(`qmj_peca_${id.replace(/-/g, '_')}` as keyof Dict);

  return (
    <aside className="qmj-coluna qmj-esquerda">
      <h3>{t('qmj_passo_a_passo')}</h3>
      <ol className="qmj-passos">
        {ETAPAS.map((e, i) => (
          <li key={e}>
            <button type="button" className={`qmj-passo${etapa === e ? ' on' : ''}${situacao[e].feita ? ' feita' : ''}`} data-etapa={e} aria-current={etapa === e ? 'step' : undefined} onClick={() => onEtapa(e)}>
              <span className="qmj-passo-n">{situacao[e].feita ? '✓' : i + 1}</span>
              <span className="qmj-passo-nome">{t(e === 'chegada' ? chaveDaChegada(projeto, componente.id) : (`qmj_etapa_${e}` as keyof Dict))}</span>
              {situacao[e].contador && <span className="qmj-passo-conta">{situacao[e].contador}</span>}
            </button>
          </li>
        ))}
      </ol>
      <h3>{t('qmj_circuitos_arraste')}</h3>
      {circuitos.length === 0 ? <Vazio>{t('qmj_sem_circuitos')}</Vazio> : (
        <ul className="qmj-cartoes">
          {circuitos.map((c) => {
            const d = dimensionamento[c.id];
            const colocado = noTrilho.has(c.id);
            return (
              <li key={c.id}>
                <button
                  type="button"
                  className={`qmj-cartao${colocado ? ' colocado' : ''}`}
                  data-circuito-id={c.id}
                  draggable={!colocado}
                  onDragStart={arrastar(TIPO_ARRASTO_CIRCUITO, c.id)}
                  onClick={() => onCircuito(c.id)}
                >
                  <span className="qmj-cartao-nome">{numeros.has(c.id) && <b>{numeros.get(c.id)} · </b>}{c.nome}</span>
                  {/* units-ok: seção em mm² é unidade fixa de bitola; o separador vem de decimais() */}
                  <span className="qmj-cartao-meta">{Math.round(totalDoCircuito(c))} VA · {c.tensao} V → {d?.disjuntorA ?? '?'} A · {decimais(d?.secaoMm2 ?? '?', t)} mm²</span>
                  {colocado && <span className="qmj-cartao-selo">{t('qmj_no_trilho')}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <h3>{t('qmj_protecoes_pecas')}</h3>
      <div className="qmj-pecas">
        {PECAS_PRINCIPAIS.map((id) => (
          <button key={id} type="button" className="btn small" data-peca={id} draggable onDragStart={arrastar(TIPO_ARRASTO_PECA, id)} onClick={() => onPeca(id)}>{nomePeca(id)}</button>
        ))}
        <button type="button" className="btn small" data-peca="pente" title={t('qmj_pente_dica')} onClick={onAlimentar}>{t('qmj_pente')}</button>
      </div>
      <details className="qmj-mais">
        <summary>{t('qmj_mais_pecas')}</summary>
        <div className="qmj-pecas">
          {PECAS_A_PARTE.map((id) => (
            <button key={id} type="button" className="btn small" data-peca={id} draggable onDragStart={arrastar(TIPO_ARRASTO_PECA, id)} onClick={() => onPeca(id)}>{nomePeca(id)}</button>
          ))}
        </div>
      </details>
    </aside>
  );
}
