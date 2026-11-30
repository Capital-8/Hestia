/**
 * Miniatura de uma captura (W10c): `<img>` com Blob URL e `object-fit`, carregada só quando o
 * cartão entra na tela (IntersectionObserver) — uma grade de 500 capturas não lê 500 PNGs de uma vez.
 *
 * EXR é HDR linear e não abre em `<img>`: o cartão mostra o selo `EXR` e a galeria avisa.
 */

import { useEffect, useRef, useState, type ReactElement } from 'react';
import { useT } from '../../../editor/i18n.ts';
import { formatarResolucao, medidaDaCaptura, previsualizavel, type Captura } from './capturas.ts';
import type { GaleriaHost } from './host.ts';
import { useMiniaturaCaptura } from './imagens.ts';

/** Margem do observador: carrega um pouco antes de o cartão aparecer na rolagem. */
const MARGEM_OBSERVADOR = '300px';

export interface MiniaturaProps {
  captura: Captura;
  host: GaleriaHost;
}

export function Miniatura({ captura, host }: MiniaturaProps): ReactElement {
  const { t } = useT();
  const alvo = useRef<HTMLSpanElement | null>(null);
  const [visivel, setVisivel] = useState(() => typeof IntersectionObserver === 'undefined');

  useEffect(() => {
    if (visivel) return;
    const elemento = alvo.current;
    if (!elemento || typeof IntersectionObserver === 'undefined') return;
    const observador = new IntersectionObserver(
      (entradas) => {
        if (entradas.some((entrada) => entrada.isIntersecting)) setVisivel(true);
      },
      { rootMargin: MARGEM_OBSERVADOR },
    );
    observador.observe(elemento);
    return () => observador.disconnect();
  }, [visivel]);

  const exr = !previsualizavel(captura.nome);
  const imagem = useMiniaturaCaptura(host, captura, visivel && !exr);
  const medida = imagem.medida ?? medidaDaCaptura(captura);

  return (
    <span className="rv-gal-thumb" ref={alvo}>
      {imagem.url ? (
        <img className="rv-gal-thumb-img" src={imagem.url} alt="" loading="lazy" decoding="async" draggable={false} />
      ) : (
        <span className={exr ? 'rv-gal-thumb-vazia rv-gal-thumb-exr' : 'rv-gal-thumb-vazia'} aria-hidden="true" />
      )}
      {medida ? <span className="rv-gal-selo">{formatarResolucao(medida)}</span> : null}
      {imagem.falhou ? <span className="rv-gal-selo rv-gal-selo-falha">{t('rv_gallery_missing')}</span> : null}
    </span>
  );
}
