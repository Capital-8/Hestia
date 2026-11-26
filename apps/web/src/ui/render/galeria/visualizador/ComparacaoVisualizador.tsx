/**
 * Comparação lado a lado do visualizador (W35c): duas imagens em painéis com divisória arrastável.
 *
 * O divisor é um `<input type="range">` de 0–100% (teclado acessível) e a largura dos painéis vem da
 * variável CSS `--rvv-divisor`; nenhum pixel é escrito inline. O par é sempre o item atual e a
 * próxima imagem da lista (`indiceDeComparacao`), então a comparação nunca cai num vídeo.
 */

import type { CSSProperties, ReactElement } from 'react';
import { useT } from '../../../../editor/i18n.ts';
import type { MidiaCarregada } from './midia.tsx';
import type { ItemVisualizador } from './nucleo.ts';

export interface ComparacaoVisualizadorProps {
  a: ItemVisualizador;
  b: ItemVisualizador;
  carregadaA: MidiaCarregada;
  carregadaB: MidiaCarregada;
  divisor: number;
  onDivisor: (valor: number) => void;
}

function Painel({ item, carregada, prefixo }: { item: ItemVisualizador; carregada: MidiaCarregada; prefixo: string }): ReactElement {
  const { t } = useT();
  return (
    <div className="rvv-compare-painel">
      {carregada.url ? (
        <img className="rvv-compare-img" src={carregada.url} alt={item.nome} draggable={false} />
      ) : (
        <p className="rvv-estado" role="status">
          {carregada.falhou ? t('rv_viewer_missing') : t('rv_viewer_loading')}
        </p>
      )}
      <span className="rvv-compare-rotulo">
        <span className="rvv-compare-letra">{prefixo}</span> {item.nome}
      </span>
    </div>
  );
}

export function ComparacaoVisualizador({ a, b, carregadaA, carregadaB, divisor, onDivisor }: ComparacaoVisualizadorProps): ReactElement {
  const { t } = useT();
  const estilo = { '--rvv-divisor': `${divisor}%` } as CSSProperties;
  return (
    <div className="rvv-compare" style={estilo} role="group" aria-label={t('rv_viewer_compare_aria')}>
      <div className="rvv-compare-a">
        <Painel item={a} carregada={carregadaA} prefixo="A" />
      </div>
      <div className="rvv-compare-b">
        <Painel item={b} carregada={carregadaB} prefixo="B" />
      </div>
      <span className="rvv-compare-divisor" aria-hidden="true" />
      <input
        type="range"
        className="rvv-compare-slider"
        min={0}
        max={100}
        step={1}
        value={divisor}
        aria-label={t('rv_viewer_compare_slider')}
        onChange={(e) => onDivisor(Number(e.currentTarget.value))}
      />
    </div>
  );
}
