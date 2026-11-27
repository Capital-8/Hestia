/**
 * Lista de cenas salvas do Render (vistas com câmera + céu). Fica sobre o palco, recolhível:
 * nome, data e hora de cada cena; clicar vai para a cena; renomear, regravar com a vista atual
 * e excluir. "Nova cena" grava no próximo slot livre (Ctrl+1…9 continua funcionando).
 */

import { useState, type ReactElement } from 'react';
import type { RenderSavedView } from '@hestia/model';
import { useT } from '../../editor/i18n.ts';

export interface CenasListaProps {
  cenas: readonly RenderSavedView[];
  irPara: (slot: number) => void;
  salvarNova: () => void;
  regravar: (slot: number) => void;
  renomear: (slot: number, nome: string) => void;
  excluir: (slot: number) => void;
}

/** "HH:MM" da hora decimal. */
export function horaDaCena(hora: number | undefined): string {
  if (hora === undefined || !Number.isFinite(hora)) return '—';
  const h = Math.floor(((hora % 24) + 24) % 24);
  const m = Math.round((hora - Math.floor(hora)) * 60) % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** Nome exibido (o salvo ou "Cena N"). */
export function nomeDaCena(cena: RenderSavedView, padrao: (slot: number) => string): string {
  return cena.name ?? padrao(cena.slot);
}

export function CenasLista(props: CenasListaProps): ReactElement {
  const { cenas, irPara, salvarNova, regravar, renomear, excluir } = props;
  const { t } = useT();
  const [aberta, setAberta] = useState(true);
  const padrao = (slot: number): string => t('rv_cena_padrao', { n: String(slot) });
  return (
    <aside className="rv-cenas" aria-label={t('rv_cenas_titulo')}>
      <header className="rv-cenas-cab">
        <button type="button" className="rv-btn" aria-expanded={aberta} onClick={() => setAberta(!aberta)}>
          {t('rv_cenas_titulo')} ({cenas.length})
        </button>
        <button type="button" className="rv-btn rv-btn-primary" onClick={salvarNova} disabled={cenas.length >= 9} title={t('rv_cenas_nova_dica')}>
          {t('rv_cenas_nova')}
        </button>
      </header>
      {aberta ? (
        <ol className="rv-cenas-lista">
          {cenas.length === 0 ? <li className="rv-cenas-vazia">{t('rv_cenas_vazia')}</li> : null}
          {cenas.map((cena) => (
            <li key={cena.slot} className="rv-cenas-item">
              <button type="button" className="rv-cenas-ir" onClick={() => irPara(cena.slot)} title={t('rv_cenas_ir')}>
                <span className="rv-cenas-slot">{cena.slot}</span>
                <span className="rv-cenas-nome">{nomeDaCena(cena, padrao)}</span>
                <span className="rv-cenas-quando">
                  {cena.atmosphere ? `${cena.atmosphere.date} ${horaDaCena(cena.atmosphere.timeOfDay)}` : t('rv_cenas_so_camera')}
                </span>
              </button>
              <button
                type="button"
                className="rv-btn"
                onClick={() => {
                  const nome = globalThis.prompt?.(t('rv_cenas_renomear'), nomeDaCena(cena, padrao));
                  if (nome !== null && nome !== undefined) renomear(cena.slot, nome);
                }}
              >
                {t('rv_cenas_renomear')}
              </button>
              <button type="button" className="rv-btn" onClick={() => regravar(cena.slot)} title={t('rv_cenas_regravar_dica')}>
                {t('rv_cenas_regravar')}
              </button>
              <button type="button" className="rv-btn secondary" onClick={() => excluir(cena.slot)}>
                {t('rv_cenas_excluir')}
              </button>
            </li>
          ))}
        </ol>
      ) : null}
    </aside>
  );
}
