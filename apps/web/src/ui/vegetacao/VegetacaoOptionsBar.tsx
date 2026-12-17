import { useMemo, useState, type ReactElement } from 'react';
import { ventoDoProjeto, type ItemMisturaVegetacao } from '@hestia/model';
import { CATALOGO_VEGETACAO, especiesDoGrupo, type GrupoVegetacao } from '@hestia/render';
import { editor, useProject } from '../../editor/controller.ts';
import { useT } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { Alternar, CampoNumero, Segmentado } from '../kit/index.ts';
import { MiniaturaEspecie } from './MiniaturaEspecie.tsx';
import { nomeDaEspecie } from './nomes.ts';
import './vegetacao.css';

const GRUPOS: readonly GrupoVegetacao[] = ['arvores', 'palmeiras', 'arbustos', 'forracoes', 'vasos'];

type FerramentaVeg = 'planta' | 'pincel' | 'trepadeira';

/** Faixa das ferramentas de vegetação: espécie (com miniaturas), medidas, regra do pincel e vento. Só kit de UI. */
export function VegetacaoOptionsBar({ tool }: { tool: FerramentaVeg }): ReactElement {
  const { t } = useT();
  const p = useProject();
  const o = useUi((s) => s.options);
  const set = (patch: Partial<typeof o>): void => useUi.setState({ options: { ...useUi.getState().options, ...patch } });
  const ativa = o.plantaEspecieId ?? 'clusia';
  const grupoDaAtiva = CATALOGO_VEGETACAO.find((e) => e.id === ativa)?.grupo ?? 'arbustos';
  const [grupo, setGrupo] = useState<GrupoVegetacao>(grupoDaAtiva);
  const especies = useMemo(() => especiesDoGrupo(grupo), [grupo]);
  const mistura = o.pincelMistura ?? [];
  const noPincel = tool === 'pincel';
  const modo = o.pincelModo ?? 'pintar';
  const vento = ventoDoProjeto(p);

  const escolher = (id: string): void => {
    const sp = CATALOGO_VEGETACAO.find((e) => e.id === id);
    if (!sp) return;
    if (!noPincel) {
      set({ plantaEspecieId: id, plantaAltura: sp.alturaPadraoM, plantaCopa: sp.diametroCopaM });
      return;
    }
    // No pincel a mesma lista monta a mistura: clique soma a espécie (peso 1); clique de novo tira.
    const existe = mistura.some((m) => m.especieId === id);
    const nova: ItemMisturaVegetacao[] = existe ? mistura.filter((m) => m.especieId !== id) : [...mistura, { especieId: id, peso: 1, altura: sp.alturaPadraoM, copa: sp.diametroCopaM }];
    set({ pincelMistura: nova.length > 0 ? nova : mistura, plantaEspecieId: id, plantaAltura: sp.alturaPadraoM, plantaCopa: sp.diametroCopaM });
  };
  const peso = (id: string, v: number): void => set({ pincelMistura: mistura.map((m) => (m.especieId === id ? { ...m, peso: Math.max(0.1, v) } : m)) });
  const setVento = (patch: Partial<typeof vento>): void => editor.store.transaction(t('veg_undo_wind'), () => editor.store.exec({ type: 'setVento', vento: patch }, t('veg_undo_wind')));

  return (
    <div className="veg-faixa">
      <div className="veg-grupo">
        <Segmentado
          ariaLabel={t('veg_species')}
          value={grupo}
          opcoes={GRUPOS.map((g) => ({ valor: g, rotulo: t(`veg_g_${g}` as 'veg_g_arvores') }))}
          onChange={setGrupo}
        />
      </div>
      <div className="veg-especies" role="listbox" aria-label={t('veg_species')}>
        {especies.map((sp) => {
          const naMistura = mistura.find((m) => m.especieId === sp.id);
          const marcada = noPincel ? !!naMistura : sp.id === ativa;
          return (
            <button key={sp.id} type="button" role="option" aria-selected={marcada} className={`veg-esp${marcada ? ' ativa' : ''}`} title={`${nomeDaEspecie(sp.id)} (${sp.nomeCientifico})`} onClick={() => escolher(sp.id)}>
              <MiniaturaEspecie especieId={sp.id} />
              <span>{nomeDaEspecie(sp.id)}</span>
              {noPincel && naMistura ? <span className="peso">×{naMistura.peso}</span> : null}
            </button>
          );
        })}
      </div>

      {tool === 'planta' && (
        <>
          <label className="veg-campo"><span>{t('veg_height')}</span><CampoNumero id="opt-veg-altura" value={o.plantaAltura ?? 2} onCommit={(v) => set({ plantaAltura: v })} quantity="length" /></label>
          <label className="veg-campo"><span>{t('veg_crown')}</span><CampoNumero id="opt-veg-copa" value={o.plantaCopa ?? 1.5} onCommit={(v) => set({ plantaCopa: v })} quantity="length" /></label>
          <Alternar checked={o.plantaVariar !== false} onChange={(v) => set({ plantaVariar: v })}>{t('veg_vary')}</Alternar>
        </>
      )}

      {tool === 'trepadeira' && (
        <>
          <label className="veg-campo"><span>{t('veg_coverage')}</span><CampoNumero id="opt-veg-cobertura" value={o.trepadeiraCobertura ?? 0.8} onCommit={(v) => set({ trepadeiraCobertura: Math.min(1, Math.max(0.05, v)) })} unit="%" scale={100} decimals={0} /></label>
          <label className="veg-campo"><span>{t('veg_thickness')}</span><CampoNumero id="opt-veg-espessura" value={o.trepadeiraEspessura ?? 0.15} onCommit={(v) => set({ trepadeiraEspessura: v })} quantity="length" /></label>
          <label className="veg-campo"><span>{t('veg_climb')}</span><CampoNumero id="opt-veg-trep-altura" value={o.trepadeiraAltura ?? 3} onCommit={(v) => set({ trepadeiraAltura: v })} quantity="length" /></label>
        </>
      )}

      {noPincel && (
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
            <>
              <label className="veg-campo"><span>{modo === 'cerca' ? t('veg_density_hedge') : t('veg_density')}</span><CampoNumero id="opt-veg-dens" value={o.pincelDensidade ?? (modo === 'cerca' ? 1.5 : 0.5)} onCommit={(v) => set({ pincelDensidade: Math.max(0.01, v) })} decimals={2} /></label>
              <label className="veg-campo"><span>{t('veg_min_dist')}</span><CampoNumero id="opt-veg-dmin" value={o.pincelDistanciaMinima ?? 0.4} onCommit={(v) => set({ pincelDistanciaMinima: Math.max(0.02, v) })} quantity="length" /></label>
              <label className="veg-campo"><span>{t('veg_scale_var')}</span><CampoNumero id="opt-veg-esc" value={o.pincelVariacaoEscala ?? 0.2} onCommit={(v) => set({ pincelVariacaoEscala: Math.min(0.6, Math.max(0, v)) })} unit="%" scale={100} decimals={0} /></label>
              <Alternar checked={(o.pincelVariacaoGiro ?? 1) > 0} onChange={(v) => set({ pincelVariacaoGiro: v ? 1 : 0 })}>{t('veg_rot_var')}</Alternar>
              <Alternar checked={o.pincelPermitirConstrucao === true} onChange={(v) => set({ pincelPermitirConstrucao: v })}>{t('veg_allow_build')}</Alternar>
            </>
          )}
          {mistura.length > 1 &&
            mistura.map((m) => (
              <label key={m.especieId} className="veg-campo"><span>{nomeDaEspecie(m.especieId)} · {t('veg_weight')}</span><CampoNumero id={`opt-veg-peso-${m.especieId}`} value={m.peso} onCommit={(v) => peso(m.especieId, v)} decimals={1} /></label>
            ))}
        </>
      )}

      <div className="veg-grupo" aria-label={t('veg_wind')}>
        <Alternar checked={vento.ativo} onChange={(v) => setVento({ ativo: v })}>{t('veg_wind_on')}</Alternar>
        <label className="veg-campo"><span>{t('veg_wind_speed')}</span><CampoNumero id="opt-veg-vento" value={vento.velocidadeKmh} onCommit={(v) => setVento({ velocidadeKmh: Math.min(120, Math.max(0, v)) })} decimals={0} /></label>
        <label className="veg-campo"><span>{t('veg_wind_dir')}</span><CampoNumero id="opt-veg-vento-dir" value={vento.direcaoGraus} onCommit={(v) => setVento({ direcaoGraus: v })} decimals={0} /></label>
        <Alternar checked={vento.seguirSol} onChange={(v) => setVento({ seguirSol: v })}>{t('veg_wind_sun')}</Alternar>
      </div>
    </div>
  );
}
