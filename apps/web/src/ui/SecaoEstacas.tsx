import type { ReactElement } from 'react';
import {
  ESTACA_PENETRACAO_PADRAO_M,
  newId,
  type FootingPilePlacement,
  type FootingType,
  type Id,
  type PileArmaduraSecao,
  type PileType,
  type Project,
} from '@hestia/model';
import { useT } from '../editor/i18n.ts';
import {
  layoutEstacasPreset,
  pileTypeDeleteBlock,
} from '../editor/structuralTypeActions.ts';
import { NumField, TextField } from './fields.tsx';
import { Botao, Lista, Segmentado } from './kit/index.ts';
import { SecaoArmadura, comArmadura } from './SecaoArmadura.tsx';
import type { NivelPreviaArmadura } from './ArmaduraPrevia.tsx';
import {
  FamilyActions,
  FamilyHint,
  FamilyRow,
  FamilySection,
} from './dialogs/familia/index.ts';

export interface SecaoEstacasProps {
  p: Project;
  footing: FootingType;
  onFootingChange: (patch: Partial<FootingType>) => void;
  pileTypes: Record<Id, PileType>;
  selectedPileId: Id;
  onSelectPile: (id: Id) => void;
  /** Atualiza o mapa local de tipos de estaca; `touchedId` marca o tipo criado/editado para salvar ao aplicar. */
  onPileTypesChange: (map: Record<Id, PileType>, touchedId?: Id) => void;
  onRequestDeletePile: (id: Id) => void;
  niveis: readonly NivelPreviaArmadura[];
}

const pileLabel = (pt: PileType): string => (pt.code ? `${pt.code} — ${pt.name}` : pt.name);

/** Estacas do preset de disposição (1 a 6): todas recebem a mesma penetração padrão do bloco (a da primeira existente ou 10 cm). */
export function estacasDoPreset(
  n: number,
  footing: Pick<FootingType, 'width' | 'length' | 'thickness'>,
  pileTypeId: Id,
  pileRadiusM: number,
  existentes: readonly FootingPilePlacement[],
): FootingPilePlacement[] {
  const margin = Math.max(0.05, pileRadiusM) + 0.05;
  const posicoes = layoutEstacasPreset(n, footing.width, footing.length, margin);
  const penetracaoPadrao = existentes[0]?.penetracaoM ?? ESTACA_PENETRACAO_PADRAO_M;
  return posicoes.map((pt, i) => ({
    id: existentes[i]?.id ?? newId('fpl'),
    pileTypeId,
    x: pt.x,
    y: pt.y,
    penetracaoM: penetracaoPadrao,
    trechoAbaixoM: existentes[i]?.trechoAbaixoM ?? 4,
  }));
}

const PRESET_KEYS = [
  'str_pile_preset_1',
  'str_pile_preset_2',
  'str_pile_preset_3',
  'str_pile_preset_4',
  'str_pile_preset_5',
  'str_pile_preset_6',
] as const;

/** Seção do diálogo de tipo de sapata para o modelo Bloco sob estaca: tipos de estaca reutilizáveis, sua armadura e o posicionamento das estacas no bloco. */
export function SecaoEstacas({
  p,
  footing,
  onFootingChange,
  pileTypes,
  selectedPileId,
  onSelectPile,
  onPileTypesChange,
  onRequestDeletePile,
  niveis,
}: SecaoEstacasProps): ReactElement {
  const { t } = useT();
  const ids = Object.keys(pileTypes);
  const selectedId = pileTypes[selectedPileId] ? selectedPileId : (ids[0] ?? '');
  const pile = pileTypes[selectedId];
  const piles = footing.piles ?? [];
  const deleteBlock = pile ? pileTypeDeleteBlock(p, selectedId, footing) : null;

  const pileOptions = Object.values(pileTypes).map((pt) => ({ valor: pt.id, rotulo: pileLabel(pt) }));
  const materialOptions = Object.values(p.materials).map((m) => ({ valor: m.id, rotulo: m.name }));

  const applyPile = (next: PileType): void => {
    onPileTypesChange({ ...pileTypes, [next.id]: next }, next.id);
  };
  const patchPile = (patch: Partial<PileType>): void => {
    if (!pile) return;
    applyPile({ ...pile, ...patch });
  };

  const newPile = (): void => {
    const id = newId('pt');
    const code = `ES-${String(Object.keys(pileTypes).length + 1).padStart(2, '0')}`;
    const materialId = p.materials['mat_concreto'] ? 'mat_concreto' : (Object.keys(p.materials)[0] ?? 'mat_concreto');
    const nova: PileType = {
      id,
      name: t('str_pile_new'),
      code,
      description: '',
      radiusM: 0.15,
      materialId,
      cost: 0,
      secaoArmadura: 'circular',
      armadura: [],
    };
    onPileTypesChange({ ...pileTypes, [id]: nova }, id);
    onSelectPile(id);
  };

  const duplicatePile = (): void => {
    if (!pile) return;
    const copy: PileType = {
      ...structuredClone(pile),
      id: newId('pt'),
      name: t('eds_def_copy_suffix', { name: pile.name }),
    };
    onPileTypesChange({ ...pileTypes, [copy.id]: copy }, copy.id);
    onSelectPile(copy.id);
  };

  const updatePile = (indice: number, patch: Partial<FootingPilePlacement>): void => {
    onFootingChange({ piles: piles.map((pl, k) => (k === indice ? { ...pl, ...patch } : pl)) });
  };
  const removePile = (indice: number): void => {
    onFootingChange({ piles: piles.filter((_, k) => k !== indice) });
  };

  const applyPreset = (n: number): void => {
    if (!pile) return;
    onFootingChange({ piles: estacasDoPreset(n, footing, selectedId, pile.radiusM, piles) });
  };

  const addPile = (): void => {
    if (!pile) return;
    const penetracao = piles[0]?.penetracaoM ?? ESTACA_PENETRACAO_PADRAO_M;
    onFootingChange({
      piles: [
        ...piles,
        {
          id: newId('fpl'),
          pileTypeId: selectedId,
          x: 0,
          y: 0,
          penetracaoM: penetracao,
          trechoAbaixoM: 4,
        },
      ],
    });
  };

  const opcoesComFallback = (valor: string, opcoes: Array<{ valor: string; rotulo: string }>): Array<{ valor: string; rotulo: string }> =>
    opcoes.some((o) => o.valor === valor) ? opcoes : [...opcoes, { valor, rotulo: valor }];

  const geometriaEstaca = pile
    ? {
      shape: 'round',
      widthM: pile.radiusM * 2,
      depthM: pile.radiusM * 2,
      secaoArmadura: pile.secaoArmadura,
    }
    : undefined;

  return (
    <>
      <FamilySection title={t('str_pile_type')} defaultOpen>
        {pile && (
          <>
            <FamilyRow label={t('str_pile_type')} htmlFor="ft-pile-type">
              <Lista
                id="ft-pile-type"
                value={selectedId}
                opcoes={opcoesComFallback(selectedId, pileOptions)}
                onChange={(v) => onSelectPile(v)}
              />
            </FamilyRow>
            <FamilyActions>
              <Botao variante="small" onClick={newPile}>
                {t('str_pile_new')}
              </Botao>
              <Botao variante="small" onClick={duplicatePile}>
                {t('str_pile_duplicate')}
              </Botao>
              <Botao
                variante="small"
                disabled={deleteBlock !== null}
                title={deleteBlock ?? undefined}
                onClick={() => onRequestDeletePile(selectedId)}
              >
                {t('str_pile_delete')}
              </Botao>
            </FamilyActions>
            <FamilyRow label={t('str_pile_name')} htmlFor="ft-pile-name">
              <TextField id="ft-pile-name" value={pile.name} onCommit={(v) => patchPile({ name: v })} />
            </FamilyRow>
            <FamilyRow label={t('str_pile_code')} htmlFor="ft-pile-code">
              <TextField id="ft-pile-code" value={pile.code} onCommit={(v) => patchPile({ code: v })} />
            </FamilyRow>
            <FamilyRow label={t('str_pile_radius')} htmlFor="ft-pile-radius">
              <NumField
                id="ft-pile-radius"
                value={pile.radiusM}
                quantity="smallLength"
                min={0.05}
                onCommit={(v) => patchPile({ radiusM: v })}
              />
            </FamilyRow>
            <FamilyRow label={t('stt_f_materialId')} htmlFor="ft-pile-material">
              <Lista
                id="ft-pile-material"
                value={pile.materialId}
                opcoes={opcoesComFallback(pile.materialId, materialOptions)}
                onChange={(v) => patchPile({ materialId: v })}
              />
            </FamilyRow>
            <FamilyRow label={t('str_pile_section')}>
              <Segmentado<PileArmaduraSecao>
                value={pile.secaoArmadura === 'quadrada' ? 'quadrada' : 'circular'}
                ariaLabel={t('str_pile_section')}
                opcoes={[
                  { valor: 'circular', rotulo: t('str_pile_section_circular') },
                  { valor: 'quadrada', rotulo: t('str_pile_section_quadrada') },
                ]}
                onChange={(v) => patchPile({ secaoArmadura: v })}
              />
            </FamilyRow>
            <SecaoArmadura
              tipo="column"
              regras={pile.armadura ?? []}
              onChange={(regras) => {
                if (!pile) return;
                applyPile(comArmadura(pile, regras));
              }}
              idPrefix={`pt-arm-${pile.id}`}
              geometria={geometriaEstaca}
              niveis={niveis}
              contextoEstaca
              alturaBlocoM={footing.thickness}
            />
          </>
        )}
      </FamilySection>

      <FamilySection title={t('str_sec_piles')} defaultOpen>
        <FamilyRow label={t('str_pile_presets')}>
          <div className="arm-bitola-opcoes" role="group" aria-label={t('str_pile_presets')}>
            {PRESET_KEYS.map((key, i) => (
              <Botao key={key} variante="small" onClick={() => applyPreset(i + 1)}>
                {t(key)}
              </Botao>
            ))}
          </div>
        </FamilyRow>
        {piles.length === 0 ? (
          <FamilyHint>{t('str_pile_none')}</FamilyHint>
        ) : (
          <ul className="arm-lista">
            {piles.map((pl, i) => (
              <li key={pl.id ?? i} className="arm-card">
                <div className="arm-card-cab">
                  <span className="arm-card-resumo">{`#${i + 1}`}</span>
                  <Botao variante="small" onClick={() => removePile(i)}>
                    {t('arm_remover')}
                  </Botao>
                </div>
                <div className="arm-campos">
                  <div className="arm-campo arm-largo">
                    <label htmlFor={`ft-pile-${i}-tipo`}>{t('str_pile_type')}</label>
                    <Lista
                      id={`ft-pile-${i}-tipo`}
                      value={pl.pileTypeId}
                      opcoes={opcoesComFallback(pl.pileTypeId, pileOptions)}
                      onChange={(v) => updatePile(i, { pileTypeId: v })}
                    />
                  </div>
                  <div className="arm-campo">
                    <label htmlFor={`ft-pile-${i}-x`}>{t('str_pile_x')}</label>
                    <NumField
                      id={`ft-pile-${i}-x`}
                      value={pl.x}
                      quantity="length"
                      onCommit={(v) => updatePile(i, { x: v })}
                    />
                  </div>
                  <div className="arm-campo">
                    <label htmlFor={`ft-pile-${i}-y`}>{t('str_pile_y')}</label>
                    <NumField
                      id={`ft-pile-${i}-y`}
                      value={pl.y}
                      quantity="length"
                      onCommit={(v) => updatePile(i, { y: v })}
                    />
                  </div>
                  <div className="arm-campo">
                    <label htmlFor={`ft-pile-${i}-pen`}>{t('str_pile_penetration')}</label>
                    <NumField
                      id={`ft-pile-${i}-pen`}
                      value={pl.penetracaoM}
                      quantity="smallLength"
                      min={0}
                      max={footing.thickness}
                      onCommit={(v) => updatePile(i, { penetracaoM: v })}
                    />
                  </div>
                  <div className="arm-campo">
                    <label htmlFor={`ft-pile-${i}-abaixo`}>{t('str_pile_below')}</label>
                    <NumField
                      id={`ft-pile-${i}-abaixo`}
                      value={pl.trechoAbaixoM}
                      quantity="length"
                      min={0.1}
                      onCommit={(v) => updatePile(i, { trechoAbaixoM: v })}
                    />
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
        <FamilyActions>
          <Botao variante="small" onClick={addPile}>
            {t('str_pile_add')}
          </Botao>
        </FamilyActions>
      </FamilySection>
    </>
  );
}
