/**
 * Grade de capturas da galeria (W10c). Cada cartão é um botão que seleciona a captura (até duas,
 * para comparar); o detalhe com "Abrir"/"Excluir" fica no painel abaixo da grade (`UI §8.3`).
 *
 * `role="list"`/`listitem` e `aria-pressed` na seleção; nada só por cor. A miniatura usa `<img>`
 * com Blob URL (`Miniatura.tsx`).
 */

import type { ReactElement } from 'react';
import { useT } from '../../../editor/i18n.ts';
import { extensaoDaCaptura, formatarData, formatarTamanho, type Captura } from './capturas.ts';
import type { GaleriaHost } from './host.ts';
import { Miniatura } from './Miniatura.tsx';

export interface GaleriaGradeProps {
  capturas: readonly Captura[];
  selecionadas: readonly string[];
  host: GaleriaHost;
  onSelecionar: (nome: string) => void;
  onAbrir: (nome: string) => void;
}

export function GaleriaGrade({ capturas, selecionadas, host, onSelecionar, onAbrir }: GaleriaGradeProps): ReactElement {
  const { t, lang } = useT();
  return (
    <ul className="rv-gal-grade" role="list" aria-label={t('rv_gallery_aria_grid')}>
      {capturas.map((captura) => {
        const exr = extensaoDaCaptura(captura.nome) === 'exr';
        const selecionada = selecionadas.includes(captura.nome);
        const data = formatarData(captura.modificadoEpochMs, lang);
        const tamanho = formatarTamanho(captura.tamanhoBytes, lang);
        return (
          <li key={captura.nome} className="rv-gal-cartao" role="listitem">
            <div className="rv-gal-cartao-corpo">
              <button
                type="button"
                className="rv-gal-cartao-btn"
                aria-pressed={selecionada}
                aria-label={`${captura.nome} — ${data} — ${tamanho}`}
                onClick={() => onSelecionar(captura.nome)}
                onDoubleClick={() => {
                  if (!exr) onAbrir(captura.nome);
                }}
              >
                <Miniatura captura={captura} host={host} />
                <span className="rv-gal-cartao-nome">{captura.nome}</span>
                <span className="rv-gal-cartao-meta">
                  {data} · {tamanho}
                </span>
              </button>
              <span className="rv-gal-cartao-formato" aria-hidden="true">
                {(extensaoDaCaptura(captura.nome) ?? '?').toUpperCase()}
              </span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
