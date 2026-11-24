/**
 * Comparação lado a lado de duas capturas (W10c): as duas imagens ocupam a mesma área e um divisor
 * deslizante (`<input type="range">`) revela a segunda sobre a primeira.
 *
 * O recorte usa `clip-path` com a variável CSS `--rv-gal-divisor` (sem estilo inline de pixel), e o
 * `range` é o controle acessível — teclado funciona sem arrastar.
 */

import { useState, type CSSProperties, type ReactElement } from 'react';
import { useT } from '../../../editor/i18n.ts';
import { formatarData, formatarTamanho, type Captura } from './capturas.ts';
import type { GaleriaHost } from './host.ts';
import { useImagemCaptura } from './imagens.ts';

/** Divisor começa no meio; 0–100 em passos de 1%. */
const DIVISOR_PADRAO = 50;

export interface ComparadorLadoALadoProps {
  a: Captura;
  b: Captura;
  host: GaleriaHost;
  onFechar: () => void;
}

export function ComparadorLadoALado({ a, b, host, onFechar }: ComparadorLadoALadoProps): ReactElement {
  const { t, lang } = useT();
  const [posicao, setPosicao] = useState(DIVISOR_PADRAO);
  const imagemA = useImagemCaptura(host, a.nome, true);
  const imagemB = useImagemCaptura(host, b.nome, true);
  const estilo = { '--rv-gal-divisor': `${posicao}%` } as CSSProperties;

  return (
    <div className="rv-gal-overlay" role="dialog" aria-modal="true" aria-label={t('rv_gallery_compare_aria')}>
      <header className="rv-gal-overlay-cabeca">
        <span className="rv-gal-overlay-nome">{t('rv_gallery_compare_aria')}</span>
        <span className="rv-gal-overlay-meta">
          {a.nome} · {formatarData(a.modificadoEpochMs, lang)} · {formatarTamanho(a.tamanhoBytes, lang)}
        </span>
        <button type="button" className="rv-btn" onClick={onFechar}>
          {t('rv_gallery_close')}
        </button>
      </header>
      <div className="rv-gal-comparador" style={estilo}>
        <div className="rv-gal-comparador-base">
          {imagemA.url ? (
            <img className="rv-gal-comparador-img" src={imagemA.url} alt={a.nome} draggable={false} />
          ) : (
            <p className="rv-gal-overlay-estado" role="status">
              {imagemA.falhou ? t('rv_gallery_missing') : t('rv_gallery_loading_image')}
            </p>
          )}
        </div>
        <div className="rv-gal-comparador-topo">
          {imagemB.url ? (
            <img className="rv-gal-comparador-img" src={imagemB.url} alt={b.nome} draggable={false} />
          ) : null}
        </div>
        <span className="rv-gal-comparador-rotulo">{a.nome}</span>
        <span className="rv-gal-comparador-rotulo rv-gal-comparador-rotulo-b">{b.nome}</span>
        <span className="rv-gal-comparador-divisor" aria-hidden="true" />
        <input
          type="range"
          className="rv-gal-comparador-slider"
          min={0}
          max={100}
          step={1}
          value={posicao}
          aria-label={t('rv_gallery_compare_slider')}
          onChange={(e) => setPosicao(Number(e.currentTarget.value))}
        />
      </div>
    </div>
  );
}
