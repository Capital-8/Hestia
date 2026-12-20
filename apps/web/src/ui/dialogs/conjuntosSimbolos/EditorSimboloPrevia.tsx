import { caixaDosPrimitivos, type DesenhoSimbolo } from '@hestia/model';
import { useMemo, type ReactElement } from 'react';
import { useT } from '../../../editor/i18n.ts';
import { FormaSimbolo } from './EditorSimboloForma.tsx';
import { primitivasDaPrevia } from './editorSimboloPrevia.ts';

/*
 * Pré-visualização simultânea do símbolo em 1:50, 1:100 e 1:200, sobre uma planta de teste, em fundo claro e escuro.
 * A geometria de cada escala passa pelo resolvedor do motor (mesmo papel em todas as escalas).
 */

const ESCALAS = [50, 100, 200] as const;
const TEMAS = [
  { id: 'claro', rotulo: 'es_previa_claro' },
  { id: 'escuro', rotulo: 'es_previa_escuro' },
] as const;

export function EditorSimboloPrevia({ desenho }: { desenho: DesenhoSimbolo }): ReactElement {
  const { t } = useT();
  const previas = useMemo(() => ESCALAS.map((escala) => ({ escala, primitivas: primitivasDaPrevia(desenho, escala) })), [desenho]);
  const caixa = caixaDosPrimitivos(previas[1]?.primitivas ?? []);
  const minX = Number.isFinite(caixa.minX) ? caixa.minX : -10;
  const minY = Number.isFinite(caixa.minY) ? caixa.minY : -10;
  const maxX = Number.isFinite(caixa.maxX) ? caixa.maxX : 10;
  const maxY = Number.isFinite(caixa.maxY) ? caixa.maxY : 10;
  const largura = Math.max(24, maxX - minX + 12);
  const altura = Math.max(18, maxY - minY + 12);
  const vx = (minX + maxX) / 2 - largura / 2;
  const vy = -(minY + maxY) / 2 - altura / 2;
  const viewBox = `${vx} ${vy} ${largura} ${altura}`;

  return (
    <div className="ed-previa">
      <div className="ed-subtitulo">{t('es_previa')}</div>
      <p className="ed-dica">{t('es_previa_dica')}</p>
      <div className="ed-previa-grade">
        {previas.map(({ escala, primitivas }) => (
          <div key={escala} className="ed-previa-escala">
            <div className="ed-previa-titulo">{t('es_previa_escala', { n: escala })}</div>
            <div className="ed-previa-temas">
              {TEMAS.map((tema) => (
                <figure key={tema.id} className={`ed-previa-caso ed-previa-${tema.id}`} data-escala={escala} data-tema={tema.id}>
                  <svg viewBox={viewBox} role="img" aria-label={`${t('es_previa_escala', { n: escala })} · ${t(tema.rotulo)}`}>
                    <rect className="ed-previa-fundo" x={vx} y={vy} width={largura} height={altura} />
                    <g className="ed-planta-teste">
                      <line x1={vx} y1={vy + altura * 0.35} x2={vx + largura} y2={vy + altura * 0.35} />
                      <line x1={vx + largura * 0.28} y1={vy} x2={vx + largura * 0.28} y2={vy + altura} />
                      <rect x={vx + largura * 0.28} y={vy + altura * 0.35} width={largura * 0.44} height={altura * 0.4} />
                    </g>
                    {primitivas.map((p, i) => <FormaSimbolo key={i} primitivo={p} chave={`e${escala}-${i}`} />)}
                  </svg>
                  <figcaption>{t(tema.rotulo)}</figcaption>
                </figure>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
