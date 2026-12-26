import type { ReactElement } from 'react';
import { useProject } from '../../editor/controller.ts';
import { useT } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { Alternar, CampoNumero, Segmentado } from '../kit/index.ts';
import { ESPECIE_PADRAO, medidaNoProjeto } from './opcoesEspecie.ts';
import type { FerramentaVeg } from './SeletorEspecie.tsx';
import './vegetacao.css';

/** Faixa das ferramentas de vegetação, em uma linha: só o que muda a cada clique. Espécie, regra, mistura e vento ficam no painel lateral. */
export function VegetacaoOptionsBar({ tool }: { tool: FerramentaVeg }): ReactElement {
  const p = useProject();
  const { t } = useT();
  const o = useUi((s) => s.options);
  const set = (patch: Partial<typeof o>): void => useUi.setState((s) => ({ options: { ...s.options, ...patch } }));
  const medida = medidaNoProjeto(p, o.plantaEspecieId ?? ESPECIE_PADRAO);
  const modo = o.pincelModo ?? 'pintar';

  return (
    <div className="veg-faixa">
      {tool === 'planta' && (
        <>
          <label className="veg-campo"><span>{t('veg_height')}</span><CampoNumero id="opt-veg-altura" value={o.plantaAltura ?? medida.altura} min={0.05} onCommit={(v) => set({ plantaAltura: v })} quantity="length" /></label>
          <label className="veg-campo"><span>{t('veg_crown')}</span><CampoNumero id="opt-veg-copa" value={o.plantaCopa ?? medida.copa} min={0.05} onCommit={(v) => set({ plantaCopa: v })} quantity="length" /></label>
          <Alternar checked={o.plantaVariar !== false} onChange={(v) => set({ plantaVariar: v })}>{t('veg_vary')}</Alternar>
        </>
      )}
      {tool === 'trepadeira' && (
        <>
          {/* units-ok: fração (cobertura, variação, faixa, rajada) mostrada em percentual; não é medida do projeto */}
          <label className="veg-campo"><span>{t('veg_coverage')}</span><CampoNumero id="opt-veg-cobertura" value={o.trepadeiraCobertura ?? 0.8} onCommit={(v) => set({ trepadeiraCobertura: Math.min(1, Math.max(0.05, v)) })} unit="%" scale={100} decimals={0} /></label>
          <label className="veg-campo"><span>{t('veg_thickness')}</span><CampoNumero id="opt-veg-espessura" value={o.trepadeiraEspessura ?? 0.15} onCommit={(v) => set({ trepadeiraEspessura: v })} quantity="length" /></label>
          <label className="veg-campo"><span>{t('veg_climb')}</span><CampoNumero id="opt-veg-trep-altura" value={o.trepadeiraAltura ?? 3} onCommit={(v) => set({ trepadeiraAltura: v })} quantity="length" /></label>
        </>
      )}
      {tool === 'pincel' && (
        <>
          <Segmentado
            ariaLabel={t('veg_brush_mode')}
            value={modo}
            opcoes={[
              { valor: 'pintar', rotulo: t('veg_mode_pintar') },
              { valor: 'borracha', rotulo: t('veg_mode_borracha') },
              { valor: 'regiao', rotulo: t('veg_mode_regiao') },
              { valor: 'cerca', rotulo: t('veg_mode_cerca') },
            ]}
            onChange={(v) => set({ pincelModo: v })}
          />
          <label className="veg-campo"><span>{t('veg_radius')}</span><CampoNumero id="opt-veg-raio" value={o.pincelRaio ?? 2} onCommit={(v) => set({ pincelRaio: Math.max(0.05, v) })} quantity="length" /></label>
          {modo !== 'borracha' && (
            <label className="veg-campo"><span>{modo === 'cerca' ? t('veg_density_hedge') : t('veg_density')}</span><CampoNumero id="opt-veg-dens" value={o.pincelDensidade ?? (modo === 'cerca' ? 1.5 : 0.5)} onCommit={(v) => set({ pincelDensidade: Math.max(0.01, v) })} decimals={2} /></label>
          )}
        </>
      )}
    </div>
  );
}
