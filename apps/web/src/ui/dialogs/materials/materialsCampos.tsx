import type { ReactElement } from 'react';
import type { HatchKind } from '@hestia/model';
import { useT } from '../../../editor/i18n.ts';
import { LinhaCampo, Lista } from '../../kit/index.ts';
import { HatchSwatch } from './HatchSwatch.tsx';
import { COR_PADRAO_PERSONALIZADA, PADROES } from './materialsLogic.ts';

/** Cor opcional: "automática" grava `undefined` (o render escolhe o padrão); "personalizada" mostra o seletor de cor. */
export function CorOpcional({ id, label, value, reserva, onChange }: { id: string; label: string; value: string | undefined; reserva: string; onChange: (v: string | undefined) => void }): ReactElement {
  const { t } = useT();
  const personalizada = value !== undefined;
  return (
    <LinhaCampo rotulo={label} id={`${id}-modo`}>
      <span className="mat-cor-modo">
        <Lista
          id={`${id}-modo`}
          ariaLabel={`${label}: ${t('dlt_mat_color_mode')}`}
          value={personalizada ? 'custom' : 'auto'}
          onChange={(v) => onChange(v === 'custom' ? reserva || COR_PADRAO_PERSONALIZADA : undefined)}
          opcoes={[
            { valor: 'auto', rotulo: t('dlt_mat_color_auto') },
            { valor: 'custom', rotulo: t('dlt_mat_color_custom') },
          ]}
        />
        {personalizada ? (
          <input id={id} type="color" className="mat-cor" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />
        ) : null}
      </span>
    </LinhaCampo>
  );
}

/** Seletor de padrão de hachura entre os 24 padrões do editor. */
export function PadraoSelect({ id, label, value, onChange }: { id: string; label: string; value: HatchKind; onChange: (v: HatchKind) => void }): ReactElement {
  const { t } = useT();
  const rotulo: Record<string, string> = {
    none: t('dlt_hatch_none'),
    diagonal: t('dlt_hatch_diagonal'),
    cross: t('dlt_hatch_cross'),
    dots: t('dlt_hatch_dots'),
    solid: t('dlt_hatch_solid'),
    brick: t('dlt_hatch_brick'),
    concrete: t('dlt_hatch_concrete'),
    timber: t('dlt_hatch_timber'),
    insulation: t('dlt_hatch_insulation'),
    earth: t('dlt_hatch_earth'),
    cmu: t('dlt_hatch_cmu'),
    exposedBrick: t('dlt_hatch_exposedBrick'),
    rcConcrete: t('dlt_hatch_rcConcrete'),
    stone: t('dlt_hatch_stone'),
    gravel: t('dlt_hatch_gravel'),
    sand: t('dlt_hatch_sand'),
    eps: t('dlt_hatch_eps'),
    woolZigzag: t('dlt_hatch_woolZigzag'),
    gypsum: t('dlt_hatch_gypsum'),
    timberEnd: t('dlt_hatch_timberEnd'),
    steel: t('dlt_hatch_steel'),
    aluminum: t('dlt_hatch_aluminum'),
    water: t('dlt_hatch_water'),
    glass: t('frd_h_glass'),
    tileGrid: t('dlt_hatch_tileGrid'),
    planks: t('dlt_hatch_planks'),
  };
  return (
    <LinhaCampo rotulo={label}>
      <div id={id} role="radiogroup" aria-label={label} className="mat-padrao-grade">
        {PADROES.map((k) => {
          const selecionado = k === value;
          const texto = rotulo[k] ?? k;
          return (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={selecionado}
              title={texto}
              className={selecionado ? 'mat-padrao-op on' : 'mat-padrao-op'}
              onClick={() => onChange(k)}
            >
              <HatchSwatch kind={k} label={texto} />
              <span className="mat-padrao-legenda">{texto}</span>
            </button>
          );
        })}
      </div>
    </LinhaCampo>
  );
}
