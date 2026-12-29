import type { ReactElement } from 'react';
import { useProject } from '../../editor/controller.ts';
import { useT } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { Check, Group, Row } from '../fields.tsx';
import { CampoNumero } from '../kit/index.ts';
import { ESPECIE_PADRAO, medidaNoProjeto } from './opcoesEspecie.ts';
import { MisturaEspecies, misturaDasOpcoes, type FerramentaVeg } from './SeletorEspecie.tsx';
import { VentoVegetacaoCampos } from './VentoVegetacaoCampos.tsx';
import './vegetacao.css';

/** Painel lateral das ferramentas de vegetação: medidas, regra do pincel, mistura, trepadeira e vento. A espécie fica na lista de tipos. */
export function VegetacaoColocarProps({ tool }: { tool: FerramentaVeg }): ReactElement {
  const p = useProject();
  const { t } = useT();
  const o = useUi((s) => s.options);
  const set = (patch: Partial<typeof o>): void => useUi.setState((s) => ({ options: { ...s.options, ...patch } }));
  const medida = medidaNoProjeto(p, o.plantaEspecieId ?? ESPECIE_PADRAO);
  const cerca = o.pincelModo === 'cerca';
  return (
    <div className="veg-quadro">
      {tool === 'planta' && (
        <Group title={t('veg_sizes')}>
          <Row label={t('veg_height')} htmlFor="place-veg-altura"><CampoNumero id="place-veg-altura" value={o.plantaAltura ?? medida.altura} min={0.05} onCommit={(v) => set({ plantaAltura: v })} quantity="length" /></Row>
          <Row label={t('veg_crown')} htmlFor="place-veg-copa"><CampoNumero id="place-veg-copa" value={o.plantaCopa ?? medida.copa} min={0.05} onCommit={(v) => set({ plantaCopa: v })} quantity="length" /></Row>
          <Row label={t('veg_vary')}><Check checked={o.plantaVariar !== false} onChange={(v) => set({ plantaVariar: v })} /></Row>
        </Group>
      )}
      {tool === 'trepadeira' && (
        <Group title={t('veg_sizes')}>
          {/* units-ok: fração (cobertura, variação, faixa, rajada) mostrada em percentual; não é medida do projeto */}
          <Row label={t('veg_coverage')} htmlFor="place-veg-cobertura"><CampoNumero id="place-veg-cobertura" value={o.trepadeiraCobertura ?? 0.8} onCommit={(v) => set({ trepadeiraCobertura: Math.min(1, Math.max(0.05, v)) })} unit="%" scale={100} decimals={0} /></Row>
          <Row label={t('veg_thickness')} htmlFor="place-veg-espessura"><CampoNumero id="place-veg-espessura" value={o.trepadeiraEspessura ?? 0.15} onCommit={(v) => set({ trepadeiraEspessura: v })} quantity="length" /></Row>
          <Row label={t('veg_climb')} htmlFor="place-veg-trep-altura"><CampoNumero id="place-veg-trep-altura" value={o.trepadeiraAltura ?? 3} onCommit={(v) => set({ trepadeiraAltura: v })} quantity="length" /></Row>
        </Group>
      )}
      {tool === 'pincel' && (
        <>
          <Group title={t('veg_prop_regra')}>
            <Row label={t('veg_radius')} htmlFor="place-veg-raio"><CampoNumero id="place-veg-raio" value={o.pincelRaio ?? 2} onCommit={(v) => set({ pincelRaio: Math.max(0.05, v) })} quantity="length" /></Row>
            <Row label={cerca ? t('veg_density_hedge') : t('veg_density')} htmlFor="place-veg-dens"><CampoNumero id="place-veg-dens" value={o.pincelDensidade ?? (cerca ? 1.5 : 0.5)} onCommit={(v) => set({ pincelDensidade: Math.max(0.01, v) })} decimals={2} /></Row>
            <Row label={t('veg_min_dist')} htmlFor="place-veg-dmin"><CampoNumero id="place-veg-dmin" value={o.pincelDistanciaMinima ?? 0.4} onCommit={(v) => set({ pincelDistanciaMinima: Math.max(0.02, v) })} quantity="length" /></Row>
            {/* units-ok: fração (cobertura, variação, faixa, rajada) mostrada em percentual; não é medida do projeto */}
            <Row label={t('veg_scale_var')} htmlFor="place-veg-esc"><CampoNumero id="place-veg-esc" value={o.pincelVariacaoEscala ?? 0.2} onCommit={(v) => set({ pincelVariacaoEscala: Math.min(0.6, Math.max(0, v)) })} unit="%" scale={100} decimals={0} /></Row>
            <Row label={t('veg_rot_var')}><Check checked={(o.pincelVariacaoGiro ?? 1) > 0} onChange={(v) => set({ pincelVariacaoGiro: v ? 1 : 0 })} /></Row>
            <Row label={t('veg_allow_build')}><Check checked={o.pincelPermitirConstrucao === true} onChange={(v) => set({ pincelPermitirConstrucao: v })} /></Row>
          </Group>
          <MisturaEspecies mistura={misturaDasOpcoes(p, o)} onChange={(m) => set({ pincelMistura: m })} />
        </>
      )}
      <Group title={t('veg_wind_section')} open={false}>
        <VentoVegetacaoCampos idPrefixo="place-veg-vento" variante="painel" />
      </Group>
    </div>
  );
}
