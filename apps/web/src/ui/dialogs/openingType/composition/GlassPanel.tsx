import { useState, type ReactElement } from 'react';
import {
  FRAMELESS_CLEARANCE_DEFAULT,
  GLASS_REBATE_DEFAULTS,
  compositionIssue,
  openingCompositionOf,
  resolveProfile,
  type GlassSpec,
  type OpeningComposition,
  type OpeningGlassKind,
} from '@hestia/model';
import { useT } from '../../../../editor/i18n.ts';
import { Aviso, CampoNumero, Dica, LinhaCampo, Lista, Secao } from '../../../kit/index.ts';
import { GLASS_KINDS } from '../openingTypeControls.ts';
import type { PanelProps } from '../panels/panelKit.tsx';
import { aValidar, ajustarRebaixo, comBatente, comVidro, vidros } from './profileControls.ts';
import { Validar, useOpeningProfiles } from './ProfilePanel.tsx';

/**
 * Vidro das células de vidro da composição: tipo, espessura e montagem. O rebaixo é do perfil do batente (a validar);
 * sem perfil (frameless) a folga é a do modelo, sem campo no contrato.
 */
export function GlassPanel({ d, onChange }: PanelProps): ReactElement {
  const { t } = useT();
  const perfis = useOpeningProfiles();
  const c: OpeningComposition = openingCompositionOf(d);
  const grava = (next: OpeningComposition): void => onChange({ ...d, composition: next });
  const celulas = vidros(c);
  const [escolhida, setEscolhida] = useState<string | undefined>(undefined);
  const cel = celulas.find((x) => x.id === escolhida) ?? celulas[0];
  const vidro: GlassSpec | undefined = cel && cel.content.kind === 'glass' ? cel.content.glass : undefined;
  const erro = compositionIssue(c, perfis);
  if (!cel || !vidro) {
    return (
      <>
        <Dica>{t('dlo_glass_no_cell')}</Dica>
        {erro ? <Aviso nivel="erro">{erro}</Aviso> : null}
      </>
    );
  }
  const batente = c.frame.profile;
  const rebaixo = resolveProfile(batente, perfis).glassRebate ?? GLASS_REBATE_DEFAULTS;
  const semPerfil = vidro.mounting === 'frameless';
  const comRebaixo = (patch: Parameters<typeof ajustarRebaixo>[2]): void => grava(comBatente(c, ajustarRebaixo(batente, perfis, patch)));
  return (
    <>
      {celulas.length > 1 ? (
        <LinhaCampo rotulo={t('dlo_glass_cell')} id="op-gl-cell">
          <Lista id="op-gl-cell" value={cel.id} onChange={setEscolhida} opcoes={celulas.map((x, i) => ({ valor: x.id, rotulo: t('dlo_glass_cell_n', { i: i + 1 }) }))} />
        </LinhaCampo>
      ) : null}
      <LinhaCampo rotulo={t('dlo_f_glass_kind')} id="op-gl-kind">
        <Lista id="op-gl-kind" value={vidro.kind} onChange={(v) => grava(comVidro(c, cel.id, { kind: v as OpeningGlassKind }))} opcoes={GLASS_KINDS.map(([v, labelKey]) => ({ valor: v, rotulo: t(labelKey) }))} />
      </LinhaCampo>
      <LinhaCampo rotulo={t('dlo_f_glass_thickness')} id="op-gl-t">
        <CampoNumero id="op-gl-t" value={vidro.thickness} quantity="smallLength" min={0.001} onCommit={(v) => grava(comVidro(c, cel.id, { thickness: v }))} />
      </LinhaCampo>
      <LinhaCampo rotulo={t('dlo_glass_mounting')} id="op-gl-mount">
        <Lista id="op-gl-mount" value={vidro.mounting} onChange={(v) => grava(comVidro(c, cel.id, { mounting: v as GlassSpec['mounting'] }))} opcoes={[
          { valor: 'rebate', rotulo: t('dlo_o_glass_rebate') },
          { valor: 'frameless', rotulo: t('dlo_o_glass_frameless') },
        ]} />
      </LinhaCampo>
      <Secao titulo={t('dlo_glass_rebate_title')}>
        <LinhaCampo rotulo={t('dlo_glass_rebate_depth')} id="op-gl-rd">
          <CampoNumero id="op-gl-rd" value={rebaixo.depth} quantity="smallLength" min={0} disabled={semPerfil} title={t('dlo_glass_rebate_depth_tip')} onCommit={(v) => comRebaixo({ depth: v })} />
          <Validar on={aValidar(batente, perfis, 'glassRebate')} />
        </LinhaCampo>
        <LinhaCampo rotulo={t('dlo_glass_rebate_clearance')} id="op-gl-rc">
          <CampoNumero id="op-gl-rc" value={rebaixo.clearance} quantity="smallLength" min={0} disabled={semPerfil} title={t('dlo_glass_rebate_clearance_tip')} onCommit={(v) => comRebaixo({ clearance: v })} />
          <Validar on={aValidar(batente, perfis, 'glassRebate')} />
        </LinhaCampo>
        <LinhaCampo rotulo={t('dlo_glass_bead')} id="op-gl-bead">
          <CampoNumero id="op-gl-bead" value={rebaixo.bead} quantity="smallLength" min={0} disabled={semPerfil} title={t('dlo_glass_bead_tip')} onCommit={(v) => comRebaixo({ bead: v })} />
          <Validar on={aValidar(batente, perfis, 'glassRebate')} />
        </LinhaCampo>
      </Secao>
      <LinhaCampo rotulo={t('dlo_glass_frameless_clearance')} id="op-gl-free">
        <CampoNumero id="op-gl-free" value={FRAMELESS_CLEARANCE_DEFAULT} quantity="smallLength" disabled title={t('dlo_glass_frameless_clearance_tip')} onCommit={() => undefined} />
      </LinhaCampo>
      <Dica>{t('dlo_h_glass_to_validate')}</Dica>
      {erro ? <Aviso nivel="erro">{erro}</Aviso> : null}
    </>
  );
}
