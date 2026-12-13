import { memo, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactElement } from 'react';
import {
  DEFAULT_MATERIALS,
  MATERIAL_TIPOS_RENDER,
  aplicarTipoMaterial,
  canaisVisiveisParaTipo,
  inferirTipoMaterial,
  restaurarMaterialPadrao,
  type AlvoMaterialElemento,
  type Material,
  type MaterialTipoRender,
} from '@hestia/model';
import { useT, type Dict } from '../../../editor/i18n.ts';
import { Icon } from '../../Icon.tsx';
import { Segmentado } from '../../kit/index.ts';
import { MaterialThumb } from '../../materiais/MaterialThumb.tsx';
import { MaterialAlbedoChannel } from './MaterialAlbedoChannel.tsx';
import { MaterialOpticsChannels } from './MaterialOpticsChannels.tsx';
import { MaterialRoughnessReliefChannels } from './MaterialRoughnessReliefChannels.tsx';

export type StudioPreset = 'neutral' | 'light' | 'dark' | 'exterior';

export interface MaterialLiveEditorProps {
  material: Material;
  originalMaterial?: Material;
  sphereUrl?: string | null;
  studio?: StudioPreset;
  usageCount: number;
  pickedTarget?: AlvoMaterialElemento | null;
  readOnly?: boolean;
  advanced?: boolean;
  onBack?: () => void;
  onChangeStudio?: (studio: StudioPreset) => void;
  onLiveChange: (material: Material) => void;
  onCommit: (material: Material) => void;
  onMakeUnique?: () => void;
  onUserImageFile?: (file: File) => void;
}

const TIPO_LABEL_KEYS: Record<MaterialTipoRender, keyof Dict> = {
  generico: 'render.materials.type.generic',
  vidro: 'render.materials.type.glass',
  agua: 'render.materials.type.water',
  tecido: 'render.materials.type.fabric',
  vegetacao: 'render.materials.type.foliage',
  emissivo: 'render.materials.type.emissive',
  metal: 'render.materials.type.metal',
};

/** Fundos da prévia grande: estúdio, exterior e noite. */
const STUDIO_MODES: ReadonlyArray<{ valor: StudioPreset; chave: keyof Dict }> = [
  { valor: 'neutral', chave: 'matpro_fundo_estudio' },
  { valor: 'exterior', chave: 'matpro_fundo_exterior' },
  { valor: 'dark', chave: 'matpro_fundo_noite' },
];

/** Passo do giro da prévia (graus): a miniatura do motor é guardada por ângulo, então o ângulo é quantizado. */
const PASSO_GIRO = 15;

/**
 * Editor ao vivo de materiais em estilo Enscape (`G-profissional`):
 * - Tipos de material que ajustam os canais mostrados e as predefinições PBR;
 * - Canais recolhíveis (Cor/Albedo, Rugosidade, Relevo, Metal, Transparência/Vidro, Emissão);
 * - Slots de mapa com biblioteca CC0 e arquivo local, mais escala/deslocamento/rotação em mm/graus;
 * - Prévia em esfera 256 px com estúdio alternável + cena ao vivo + 1 passo de desfazer por arraste.
 */
export const MaterialLiveEditor = memo(function MaterialLiveEditor({
  material,
  originalMaterial,
  sphereUrl: _sphereUrl,
  studio = 'neutral',
  usageCount,
  pickedTarget,
  readOnly = false,
  advanced = false,
  onBack,
  onChangeStudio,
  onLiveChange,
  onCommit,
  onMakeUnique,
  onUserImageFile,
}: MaterialLiveEditorProps): ReactElement {
  const { t } = useT();
  const [draft, setDraft] = useState<Material>(material);
  const [localStudio, setLocalStudio] = useState<StudioPreset>(studio);

  useEffect(() => {
    setDraft(material);
  }, [material]);

  useEffect(() => {
    setLocalStudio(studio);
  }, [studio]);

  const activeStudio = onChangeStudio ? studio : localStudio;
  const setStudioMode = (next: StudioPreset): void => {
    setLocalStudio(next);
    onChangeStudio?.(next);
  };

  // Prévia giratória: arrastar com o mouse gira a câmera do estúdio em torno do material (passos de 15°).
  const [giro, setGiro] = useState(0);
  const arrasto = useRef<{ x: number; giro: number } | null>(null);
  const aoPressionar = (e: ReactPointerEvent<HTMLDivElement>): void => {
    arrasto.current = { x: e.clientX, giro };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const aoMover = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const a = arrasto.current;
    if (!a) return;
    const graus = a.giro + (e.clientX - a.x) * 0.6;
    setGiro(Math.round(graus / PASSO_GIRO) * PASSO_GIRO);
  };
  const aoSoltar = (): void => {
    arrasto.current = null;
  };

  const tipo = inferirTipoMaterial(draft);
  const canais = canaisVisiveisParaTipo(tipo, advanced);
  const isForeignTarget = pickedTarget !== null && pickedTarget !== undefined && pickedTarget.origem !== 'projeto';
  const canMakeUnique = Boolean(onMakeUnique && pickedTarget && (usageCount > 1 || isForeignTarget));
  const referenciaCatalogo = originalMaterial ?? DEFAULT_MATERIALS.find((m) => m.id === draft.id);

  const preview = (next: Material): void => {
    setDraft(next);
    if (!readOnly) onLiveChange(next);
  };

  const commit = (next: Material): void => {
    setDraft(next);
    if (!readOnly) onCommit(next);
  };

  return (
    <div className="rp-mat-editor" data-testid="material-live-editor">
      <div className="rp-mat-editor-top">
        {onBack ? (
          <button
            type="button"
            className="rp-icon-btn rp-mat-back"
            title={t('render.materials.back')}
            aria-label={t('render.materials.back')}
            onClick={onBack}
          >
            ←
          </button>
        ) : null}
        <span className="rp-mat-usage">{t('render.materials.usedIn', { n: usageCount })}</span>
        <button
          type="button"
          id="rp-mat-reset"
          className="rp-icon-btn"
          disabled={readOnly}
          title={t('render.materials.reset')}
          aria-label={t('render.materials.reset')}
          onClick={() => commit(restaurarMaterialPadrao(draft, referenciaCatalogo))}
        >
          <Icon name="reset" size={14} />
        </button>
      </div>

      <div className="rp-mat-stage-card" data-studio={activeStudio}>
        <Segmentado
          value={activeStudio === 'light' ? 'neutral' : activeStudio}
          opcoes={STUDIO_MODES.map((m) => ({ valor: m.valor, rotulo: t(m.chave) }))}
          onChange={setStudioMode}
          ariaLabel={t('matpro_fundo')}
        />

        <div
          className="me-previa"
          data-testid="material-previa-giratoria"
          title={t('matpro_girar')}
          onPointerDown={aoPressionar}
          onPointerMove={aoMover}
          onPointerUp={aoSoltar}
          onPointerCancel={aoSoltar}
        >
          <MaterialThumb material={draft} size={256} studio={activeStudio} yawDeg={giro} />
          <span className="me-previa-dica">{t('matpro_girar')}</span>
        </div>

        <div className="rp-mat-title-row">
          <strong className="rp-mat-name">{draft.name}</strong>
          {canMakeUnique ? (
            <button
              type="button"
              className="rp-btn rp-btn-primary"
              disabled={readOnly}
              onClick={onMakeUnique}
            >
              {t('render.materials.makeUnique')}
            </button>
          ) : null}
        </div>
        {isForeignTarget ? <p className="rp-note">{t('render.materials.instanceScopeNote')}</p> : null}
      </div>

      <div className="rp-row">
        <label className="rp-label" htmlFor="rp-mat-type">
          {t('render.materials.type.label')}
        </label>
        <select
          id="rp-mat-type"
          className="rp-select"
          value={tipo}
          disabled={readOnly}
          onChange={(e) => commit(aplicarTipoMaterial(draft, e.target.value as MaterialTipoRender))}
        >
          {MATERIAL_TIPOS_RENDER.map((tp) => (
            <option key={tp} value={tp}>
              {t(TIPO_LABEL_KEYS[tp])}
            </option>
          ))}
        </select>
      </div>

      <MaterialAlbedoChannel
        draft={draft}
        canais={canais}
        readOnly={readOnly}
        advanced={advanced}
        preview={preview}
        commit={commit}
        onUserImageFile={onUserImageFile}
      />

      <MaterialRoughnessReliefChannels
        draft={draft}
        canais={canais}
        readOnly={readOnly}
        advanced={advanced}
        preview={preview}
        commit={commit}
      />

      <MaterialOpticsChannels
        draft={draft}
        tipo={tipo}
        canais={canais}
        readOnly={readOnly}
        advanced={advanced}
        preview={preview}
        commit={commit}
      />
    </div>
  );
});
