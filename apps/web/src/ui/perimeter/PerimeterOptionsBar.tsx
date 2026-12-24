import type { ReactElement } from 'react';
import type { SketchTarget } from '@hestia/geom';
import type { PerimeterModifyKind } from '@hestia/tools';
import { filledRegionTypesOf, type DetailRegionPosition, type Id } from '@hestia/model';
import { useProject } from '../../editor/controller.ts';
import { type Dict, useT } from '../../editor/i18n.ts';
import { ListaSuspensa } from '../kit/index.ts';
import { Check, NumField } from '../fields.tsx';
import { Alternar, Aviso } from '../kit/index.ts';
import { temVigasNoNivel } from '@hestia/tools';
import { useUi } from '../../editor/state.ts';
import { perimeterTool } from './PerimeterStatus.ts';

/** Opções do modo de perímetro. Cada alvo usa só as que se aplicam. */
export interface PerimeterOptions {
  /** Balanço padrão do beiral (m). Só telhado. */
  overhang: number;
  /** Inclinação padrão das arestas (%). Só telhado. */
  slopePct: number;
  /** Estender a linha até o núcleo da parede. Todos os alvos. */
  extendToCore: boolean;
  /** Deslocamento do nível (m). Piso, laje e forro. */
  heightOffset: number;
  /** Vincular às paredes (piso e laje). Só com o esboço de "Por perímetro". Ausente = desmarcada. */
  linkToWalls?: boolean;
  /** Acompanhar o ambiente (forro). Só com o contorno de "Por ambiente". Ausente = desmarcada. */
  followRoom?: boolean;
  /** Tipo (família) da região preenchida. Ausente = Sólida. */
  regionTypeId?: Id;
  /** Região preenchida: na frente (padrão) ou atrás do modelo. */
  regionPosition?: DetailRegionPosition;
  /** Só laje: dividir o contorno pelas vigas do nível (ausente = ligado quando há vigas no nível). */
  dividirPelasVigas?: boolean;
  /** Só laje: modo "Clicar no vão" (ausente = desligado). */
  clicarNoVao?: boolean;
}

export interface PerimeterOptionsBarProps {
  target: SketchTarget;
  options: PerimeterOptions;
  /** Comando de Modificar ativo sobre o esboço: o nome aparece ao lado do título. */
  modify?: PerimeterModifyKind | null;
  /** Laje: existem vigas no nível (padrão da opção "Dividir pelas vigas"). */
  slabHasBeams?: boolean;
  /** Laje: avisos das vigas ignoradas na prévia. */
  warnings?: readonly string[];
  onChange: (patch: Partial<PerimeterOptions>) => void;
}

/** Rótulo traduzido de cada comando de Modificar do perímetro. */
const MODIFY_KEY: Record<PerimeterModifyKind, keyof Dict> = {
  trim: 'pro_pm_modify_trim',
  split: 'pro_pm_modify_split',
  offset: 'pro_pm_modify_offset',
  move: 'pro_pm_modify_move',
  copy: 'pro_pm_modify_copy',
  rotate: 'pro_pm_modify_rotate',
  mirror: 'pro_pm_modify_mirror',
  array: 'pro_pm_modify_array',
  align: 'pro_pm_modify_align',
  delete: 'pro_pm_modify_delete',
};

/** Barra de opções (`.optbar`) do modo de perímetro, com as mesmas classes das outras barras. */
export function PerimeterOptionsBar({ target, options: o, modify, slabHasBeams, warnings, onChange }: PerimeterOptionsBarProps): ReactElement {
  const { t, lang } = useT();
  const roof = target === 'roof';
  const tool = perimeterTool(target, lang);
  const p = useProject();
  const levelId = useUi((s) => s.levelId);
  const hasBeams = slabHasBeams ?? (target === 'slab' ? temVigasNoNivel(p, levelId) : false);
  const dividir = target === 'slab' && hasBeams && o.dividirPelasVigas !== false;
  const clicarNoVao = dividir && o.clicarNoVao === true;
  if (target === 'filledRegion') {
    const tipos = filledRegionTypesOf(p, lang).map((x) => ({ valor: x.id, rotulo: x.name }));
    return (
      <div className="optbar" role="group" aria-label={t('pro_tool_options')}>
        <span className="tool-name">{modify ? `${tool} · ${t(MODIFY_KEY[modify])}` : tool}</span>
        <label>
          {t('pro_region_type')}
          <ListaSuspensa id="opt-pm-region-type" value={o.regionTypeId ?? tipos[0]?.valor ?? ''} opcoes={tipos} ariaLabel={t('pro_region_type')} onChange={(v) => onChange({ regionTypeId: v })} />
        </label>
        <label>
          {t('pro_region_position')}
          <ListaSuspensa
            id="opt-pm-region-position"
            value={o.regionPosition ?? 'front'}
            opcoes={[{ valor: 'front', rotulo: t('pro_region_front') }, { valor: 'back', rotulo: t('pro_region_back') }]}
            ariaLabel={t('pro_region_position')}
            onChange={(v) => onChange({ regionPosition: v as DetailRegionPosition })}
          />
        </label>
      </div>
    );
  }
  return (
    <div className="optbar" role="group" aria-label={t('pro_tool_options')}>
      <span className="tool-name">{modify ? `${tool} · ${t(MODIFY_KEY[modify])}` : tool}</span>
      {roof && (
        <label>
          {t('pro_overhang')}
          <NumField id="opt-pm-overhang" value={o.overhang} onCommit={(v) => onChange({ overhang: v })} quantity="length" min={0} />
        </label>
      )}
      {!roof && (
        <label>
          {t('pro_pm_level_offset')}
          <NumField id="opt-pm-offset" value={o.heightOffset} onCommit={(v) => onChange({ heightOffset: v })} quantity="length" />
        </label>
      )}
      {(target === 'floor' || target === 'slab') && (
        <Check
          id="opt-pm-link"
          checked={!!o.linkToWalls}
          disabled={!o.linkToWalls && o.extendToCore}
          onChange={(v) => onChange({ linkToWalls: v })}
        >
          {t('pro_pm_link_walls')}
        </Check>
      )}
      {target === 'ceiling' && (
        <Check id="opt-pm-room" checked={!!o.followRoom} onChange={(v) => onChange({ followRoom: v })}>
          {t('pro_pm_follow_room')}
        </Check>
      )}
      <Check id="opt-pm-extend" checked={o.extendToCore} disabled={!!o.linkToWalls} onChange={(v) => onChange({ extendToCore: v })}>
        {t('pro_pm_extend_core')}
      </Check>
      {roof && (
        <label>
          {t('pro_pm_default_edge_slope')}
          <NumField id="opt-pm-slope" value={o.slopePct / 100} onCommit={(v) => onChange({ slopePct: v * 100 })} quantity="slope" min={0.001} max={2} />
        </label>
      )}
      {target === 'slab' && (
        <>
          <Alternar
            id="opt-pm-split-beams"
            checked={dividir}
            disabled={!hasBeams}
            onChange={(v) => onChange({ dividirPelasVigas: v, ...(v ? {} : { clicarNoVao: false }) })}
          >
            {t('pro_slab_split_beams')}
          </Alternar>
          <Alternar
            id="opt-pm-click-span"
            checked={clicarNoVao}
            disabled={!dividir}
            onChange={(v) => onChange({ clicarNoVao: v })}
          >
            {t('pro_slab_click_span')}
          </Alternar>
          {warnings && warnings.length > 0 ? (
            <Aviso nivel="aviso">{warnings.join(' · ')}</Aviso>
          ) : null}
        </>
      )}
    </div>
  );
}
