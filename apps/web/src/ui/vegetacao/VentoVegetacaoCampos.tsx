import type { ReactElement, ReactNode } from 'react';
import { LIMITES_VEGETACAO, ventoDoProjeto, type VentoCena } from '@hestia/model';
import { editor, useProject } from '../../editor/controller.ts';
import { useT } from '../../editor/i18n.ts';
import { Check, Row } from '../fields.tsx';
import { Alternar, Botao, CampoNumero, LinhaCampo, Secao } from '../kit/index.ts';
import { vars } from '../kit/vars.ts';
import './vegetacao.css';

export type FaixaVento = 'calmo' | 'brisa' | 'moderado' | 'forte';

type ChaveFaixa = 'veg_wind_calm' | 'veg_wind_breeze' | 'veg_wind_moderate' | 'veg_wind_strong';

/** Faixas de rótulo da velocidade do vento (km/h): calmo até 5, brisa até 19, moderado até 38, forte acima. */
export const FAIXAS_VENTO: readonly { id: FaixaVento; ateKmh: number; chave: ChaveFaixa }[] = [
  { id: 'calmo', ateKmh: 5, chave: 'veg_wind_calm' },
  { id: 'brisa', ateKmh: 19, chave: 'veg_wind_breeze' },
  { id: 'moderado', ateKmh: 38, chave: 'veg_wind_moderate' },
  { id: 'forte', ateKmh: Number.POSITIVE_INFINITY, chave: 'veg_wind_strong' },
];

/** Faixa de rótulo para a velocidade em km/h. */
export function faixaDoVento(kmh: number): FaixaVento {
  if (!Number.isFinite(kmh) || kmh <= 5) return 'calmo';
  if (kmh <= 19) return 'brisa';
  if (kmh <= 38) return 'moderado';
  return 'forte';
}

/** Período usado ao ligar o vídeo em laço sem período anterior. */
export const PERIODO_LACO_PADRAO_S = 4;

/**
 * Grava uma alteração do vento no projeto (um passo de desfazer com o rótulo dado). Valores iguais ao projeto atual não
 * geram comando nem envio ao motor; é a fonte única para a barra de vegetação, o painel de render, o vídeo e a vista 3D.
 */
export function gravarVento(patch: Partial<VentoCena>, rotulo: string): boolean {
  const atual = ventoDoProjeto(editor.project) as unknown as Record<string, unknown>;
  const mudou = Object.entries(patch).some(([chave, valor]) => valor !== undefined && atual[chave] !== valor);
  if (!mudou) return false;
  editor.store.transaction(rotulo, () => editor.store.exec({ type: 'setVento', vento: patch }, rotulo));
  return true;
}

export interface VentoVegetacaoCamposProps {
  idPrefixo?: string;
  /** Mostra também rajadas, captura/vídeo, laço e desfoque de movimento. */
  completo?: boolean;
  variante?: 'painel' | 'secao';
  disabled?: boolean;
}

/**
 * Controles do vento da vegetação, lidos do projeto (`ventoDoProjeto`) e gravados por `setVento`. A mesma peça é usada
 * na barra de vegetação e na seção dos painéis de render e vídeo: velocidade e direção não têm segunda cópia.
 */
export function VentoVegetacaoCampos({
  idPrefixo = 'rp-veg-vento',
  completo = false,
  variante = 'secao',
  disabled = false,
}: VentoVegetacaoCamposProps): ReactElement {
  const { t } = useT();
  const p = useProject();
  const vento = ventoDoProjeto(p);
  const set = (patch: Partial<VentoCena>): void => {
    gravarVento(patch, t('veg_undo_wind'));
  };
  const faixa = faixaDoVento(vento.velocidadeKmh);
  const loopAtivo = vento.periodoLacoSegundos > 0;
  const campo = (chave: string, rotulo: string, controle: ReactNode): ReactElement =>
    <LinhaCampo key={chave} rotulo={rotulo}>{controle}</LinhaCampo>;

  if (variante === 'painel') {
    // Painel de propriedades da ferramenta: uma linha por campo, como nos outros elementos.
    return (
      <>
        <Row label={t('veg_wind_on')}><Check checked={vento.ativo} disabled={disabled} onChange={(v) => set({ ativo: v })} /></Row>
        <Row label={t('veg_wind_speed')} htmlFor={idPrefixo}><CampoNumero id={idPrefixo} value={vento.velocidadeKmh} min={0} max={LIMITES_VEGETACAO.ventoMaxKmh} decimals={0} disabled={disabled} onCommit={(v) => set({ velocidadeKmh: Math.min(LIMITES_VEGETACAO.ventoMaxKmh, Math.max(0, v)) })} /></Row>
        {/* units-ok: angulo de direcao do vento em graus */}
        <Row label={t('veg_wind_dir')} htmlFor={`${idPrefixo}-dir`}><CampoNumero id={`${idPrefixo}-dir`} value={vento.direcaoGraus} decimals={0} disabled={disabled || vento.seguirSol} onCommit={(v) => set({ direcaoGraus: v })} /></Row>
        <Row label={t('veg_wind_sun')}><Check checked={vento.seguirSol} disabled={disabled} onChange={(v) => set({ seguirSol: v })} /></Row>
      </>
    );
  }

  const velocidade = (
    <>
      <CampoNumero
        id={idPrefixo}
        value={vento.velocidadeKmh}
        min={0}
        max={LIMITES_VEGETACAO.ventoMaxKmh}
        decimals={0}
        disabled={disabled}
        onCommit={(v) => set({ velocidadeKmh: Math.min(LIMITES_VEGETACAO.ventoMaxKmh, Math.max(0, v)) })}
      />
      <span className="veg-vento-faixa" role="list" aria-label={t('veg_wind_scale')}>
        {FAIXAS_VENTO.map((f) => (
          <span
            key={f.id}
            role="listitem"
            className={`veg-vento-nivel${faixa === f.id ? ' ativa' : ''}`}
            aria-current={faixa === f.id ? 'true' : undefined}
          >
            {t(f.chave)}
          </span>
        ))}
      </span>
    </>
  );

  const direcao = (
    <>
      {/* units-ok: angulo de direcao do vento em graus */}
      <span
        className="veg-vento-seta"
        style={vars({ '--veg-vento-ang': `${vento.direcaoGraus}deg` })}
        role="img"
        aria-label={t('veg_wind_dir_arrow')}
      >
        <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M8 1 L12.5 14 L8 11 L3.5 14 Z" fill="currentColor" />
        </svg>
      </span>
      <CampoNumero
        id={`${idPrefixo}-dir`}
        value={vento.direcaoGraus}
        decimals={0}
        disabled={disabled}
        onCommit={(v) => set({ direcaoGraus: v })}
      />
      <Botao
        variante="small"
        ligado={vento.seguirSol}
        icone="sun"
        disabled={disabled}
        onClick={() => set({ seguirSol: !vento.seguirSol })}
      >
        {t('veg_wind_sun')}
      </Botao>
    </>
  );

  return (
    <div className="veg-vento-secao">
      <Alternar checked={vento.ativo} disabled={disabled} onChange={(v) => set({ ativo: v })}>
        {t('veg_wind_on')}
      </Alternar>
      {campo('velocidade', t('veg_wind_speed'), velocidade)}
      {campo('direcao', t('veg_wind_dir'), direcao)}
      {completo ? (
        <>
          {campo(
            'rajadas',
            t('veg_wind_gust'),
            <CampoNumero
              id={`${idPrefixo}-rajadas`}
              value={vento.rajadas}
              min={0}
              max={1}
              unit="%" // units-ok: fração (cobertura, variação, faixa, rajada) mostrada em percentual; não é medida do projeto
              scale={100} // units-ok: fração (cobertura, variação, faixa, rajada) mostrada em percentual; não é medida do projeto
              decimals={0}
              disabled={disabled}
              onCommit={(v) => set({ rajadas: Math.min(1, Math.max(0, v)) })}
            />,
          )}
          <Alternar
            checked={vento.animarNaCaptura}
            disabled={disabled}
            onChange={(v) => set({ animarNaCaptura: v })}
          >
            {t('veg_wind_animate_capture')}
          </Alternar>
          <Alternar
            checked={loopAtivo}
            disabled={disabled}
            onChange={(v) =>
              set({ periodoLacoSegundos: v ? (vento.periodoLacoSegundos > 0 ? vento.periodoLacoSegundos : PERIODO_LACO_PADRAO_S) : 0 })
            }
          >
            {t('veg_wind_loop')}
          </Alternar>
          {campo(
            'laco',
            t('veg_wind_loop_seconds'),
            <CampoNumero
              id={`${idPrefixo}-laco`}
              value={vento.periodoLacoSegundos}
              min={0}
              unit="s"
              decimals={1}
              disabled={disabled}
              onCommit={(v) => set({ periodoLacoSegundos: Math.max(0, v) })}
            />,
          )}
          <Alternar
            checked={vento.desfoqueDeMovimento}
            disabled={disabled}
            onChange={(v) => set({ desfoqueDeMovimento: v })}
          >
            {t('veg_wind_motion_blur')}
          </Alternar>
        </>
      ) : null}
    </div>
  );
}

/** Seção "Vento da vegetação" com o título do kit; usada no painel de vídeo. */
export function SecaoVentoVegetacao({
  idPrefixo = 'video-veg-vento',
  disabled = false,
}: {
  idPrefixo?: string;
  disabled?: boolean;
}): ReactElement {
  const { t } = useT();
  return (
    <Secao titulo={t('veg_wind_section')} estadoId="vegetacao.vento">
      <div className="veg-vento-secao">
        <VentoVegetacaoCampos idPrefixo={idPrefixo} variante="secao" completo disabled={disabled} />
      </div>
    </Secao>
  );
}
