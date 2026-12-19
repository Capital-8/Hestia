import { useState, type ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { Icon } from '../Icon.tsx';
import type { EstadoArrastoPeca } from './usePecaArrasto.ts';

/*
 * Cota do arraste de peça sobre o 3D: ao vivo durante o arraste ("+37 mm, total 600 mm") e, depois, a última medida como
 * botão: clicar abre um campo para digitar a medida exata (Enter aplica; +50 ou -20 somam ou tiram; Esc fecha).
 */

export function Familia3DCota({ estado }: { estado: EstadoArrastoPeca }): ReactElement | null {
  const { t } = useT();
  const [editando, setEditando] = useState(false);
  const [valor, setValor] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const { texto, ultima, travado, aplicarUltima } = estado;
  if (texto !== null) {
    return (
      <div className={`fam3d-badge fam3d-badge-cota${travado ? ' fam3d-badge-travada' : ''}`} role="status" aria-live="polite">
        {travado && (
          <span className="fam3d-badge-trava" title={t('famf_trava_vizinho')} aria-label={t('famf_trava_vizinho')}>
            <Icon name="lock" size={12} />
          </span>
        )}
        <span className="fam3d-badge-medida">{texto}</span>
      </div>
    );
  }
  if (ultima === null) return null;
  const confirmar = (): void => {
    const motivo = aplicarUltima(valor);
    setErro(motivo);
    if (motivo === null) setEditando(false);
  };
  if (!editando) {
    return (
      <div className="fam3d-badge fam3d-badge-cota">
        <button type="button" className="fam3d-badge-voltar" onClick={() => { setValor(String(ultima.valorMm)); setErro(null); setEditando(true); }}>
          {ultima.texto}
        </button>
      </div>
    );
  }
  return (
    <div className="fam3d-badge fam3d-badge-cota">
      <input
        autoFocus
        aria-label={t('famf_cota_digitar')}
        title={t('famf_digite_dica')}
        value={valor}
        inputMode="decimal"
        onChange={(e) => setValor(e.target.value)}
        onBlur={() => setEditando(false)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') confirmar();
          else if (e.key === 'Escape') setEditando(false);
        }}
      />
      <span>mm</span>
      {erro !== null && <span role="alert">{erro}</span>}
    </div>
  );
}
