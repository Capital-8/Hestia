/**
 * Seção Sol e localização do painel Render (W10a; `UI §7.4`).
 *
 * Grava em `Project.render.atmosphere` (`timeOfDay`, `date`, `timeZone`, `latitude`, `longitude`,
 * `trueNorthOffset` e `sun.intensity`) por um patch único; nada aqui fala com sessão ou rede. O local
 * fica no projeto, então reabrir o arquivo devolve o mesmo sol. A leitura “Elevação/azimute” e a janela
 * “Nascer/Pôr” vêm de `sunPosition.ts` (puro e determinístico). O estudo solar percorre o dia em ~10 s
 * e envia no máximo 10 atualizações por segundo pelo caminho normal (`onCommit`), parando ao fechar a
 * seção (desmonta) ou ao esconder a aba.
 */

import { memo, useEffect, useRef, useState, type ReactElement } from 'react';
import {
  DEFAULT_RENDER_ATMOSPHERE,
  DEFAULT_RENDER_SUN,
  LOCALIZACAO_PADRAO_FUSO_3,
  type ProjectRender,
  type RenderAtmosphere,
  type RenderDeepPartial,
} from '@hestia/model';
import { fmtNum, t, useI18n, useT } from '../../../editor/i18n.ts';
import { DecimalField } from './DecimalField.tsx';
import { TextField } from './fields.tsx';
import { dateProblem, SUN_LIMITS } from './limits.ts';
import { sunPatch } from './projectSettings.ts';
import {
  janelaDoSol,
  normalizarHora,
  passoDoEstudo,
  posicaoDoSol,
  SOLAR_STUDY_INTERVAL_MS,
  type JanelaSol,
  type PosicaoSol,
} from './sunPosition.ts';

/** Campos da atmosfera usados pela seção (o resto do bloco não é tocado). */
export type SunAtmosphere = Pick<
  RenderAtmosphere,
  'timeOfDay' | 'date' | 'timeZone' | 'latitude' | 'longitude' | 'trueNorthOffset' | 'sun'
>;

/** Hora decimal como `HH:MM` (24 vira `00:00`; o segundo não aparece no painel). */
export function formatHora(hora: number): string {
  if (!Number.isFinite(hora)) return '—';
  const normalizada = normalizarHora(hora);
  const horas = Math.floor(normalizada);
  const minutos = Math.round((normalizada - horas) * 60);
  if (minutos === 60) return `${String((horas + 1) % 24).padStart(2, '0')}:00`;
  return `${String(horas).padStart(2, '0')}:${String(minutos).padStart(2, '0')}`;
}

const posicaoDe = (atmosphere: SunAtmosphere): PosicaoSol =>
  posicaoDoSol(atmosphere.latitude, atmosphere.longitude, atmosphere.date, atmosphere.timeOfDay, atmosphere.timeZone);

const janelaDe = (atmosphere: SunAtmosphere): JanelaSol =>
  janelaDoSol(atmosphere.latitude, atmosphere.longitude, atmosphere.date, atmosphere.timeZone);

const posicaoValida = (posicao: PosicaoSol): boolean =>
  Number.isFinite(posicao.elevacaoGraus) && Number.isFinite(posicao.azimuteGraus);

/** “Elevação X°, azimute Y°” — a leitura que acompanha a hora (W10a §2). */
export function sunReadout(atmosphere: SunAtmosphere): string {
  const lang = useI18n.getState().lang;
  const posicao = posicaoDe(atmosphere);
  if (!posicaoValida(posicao)) return t(lang, 'render.sun.readout.unavailable');
  return t(lang, 'render.sun.readout', {
    elev: fmtNum(posicao.elevacaoGraus, 1, lang),
    az: fmtNum(posicao.azimuteGraus, 1, lang),
  });
}

/** Resumo de uma linha do cabeçalho da seção. */
export function sunSummary(atmosphere: SunAtmosphere): string {
  const lang = useI18n.getState().lang;
  const posicao = posicaoDe(atmosphere);
  const hora = formatHora(atmosphere.timeOfDay);
  if (!posicaoValida(posicao)) return hora;
  return t(lang, 'render.sun.summary', {
    hora,
    elev: fmtNum(posicao.elevacaoGraus, 1, lang),
    az: fmtNum(posicao.azimuteGraus, 1, lang),
  });
}

/** Texto da janela do dia; sem nascer/pôr, explica o dia ou a noite polar. */
export function sunWindowText(atmosphere: SunAtmosphere): string {
  const lang = useI18n.getState().lang;
  const janela = janelaDe(atmosphere);
  if (janela.nascer === null || janela.por === null) return t(lang, 'render.sun.window.none');
  return t(lang, 'render.sun.window', { rise: formatHora(janela.nascer), set: formatHora(janela.por) });
}

export interface SunSectionProps {
  atmosphere: SunAtmosphere;
  disabled?: boolean;
  disabledReason?: string;
  /** Sem localização gravada no projeto: a dica oferece fixar as coordenadas em uso (W45). */
  localizacaoNaoDefinida?: boolean;
  onCommit: (patch: RenderDeepPartial<ProjectRender>, label: string) => void;
  /** Prévia contínua do deslizador (nunca grava no projeto). */
  onPreview?: (patch: RenderDeepPartial<ProjectRender>) => void;
}

/** A localização efetiva é exatamente São Paulo (o padrão da semeadura no fuso −3). */
export function localizacaoEhSaoPaulo(atmosphere: SunAtmosphere): boolean {
  return (
    atmosphere.latitude === LOCALIZACAO_PADRAO_FUSO_3.latitude &&
    atmosphere.longitude === LOCALIZACAO_PADRAO_FUSO_3.longitude
  );
}

export const SunSection = memo(function SunSection({ atmosphere, disabled, disabledReason, localizacaoNaoDefinida, onCommit, onPreview }: SunSectionProps): ReactElement {
  const { t: tr } = useT();
  const [playing, setPlaying] = useState(false);
  const [loop, setLoop] = useState(false);
  const [arrastando, setArrastando] = useState(false);
  const [horaDoDeslizador, setHoraDoDeslizador] = useState(atmosphere.timeOfDay);
  const ultimoCommit = useRef<number | null>(null);
  const progressoDoEstudo = useRef<number | null>(null);

  const commitRef = useRef(onCommit);
  commitRef.current = onCommit;
  const atmosRef = useRef(atmosphere);
  atmosRef.current = atmosphere;
  const loopRef = useRef(loop);
  loopRef.current = loop;

  useEffect(() => {
    if (!arrastando) setHoraDoDeslizador(atmosphere.timeOfDay);
  }, [atmosphere.timeOfDay, arrastando]);

  // Estudo solar: um passo por 100 ms (10/s), sempre pelo mesmo patch de settings do painel.
  useEffect(() => {
    if (!playing) return;
    const janelaInicial = janelaDe(atmosRef.current);
    if (janelaInicial.nascer === null || janelaInicial.por === null) {
      setPlaying(false);
      return;
    }
    if (progressoDoEstudo.current === null) {
      const inicio = normalizarHora(janelaInicial.nascer);
      const fim = inicio + (janelaInicial.por - janelaInicial.nascer);
      const atual = atmosRef.current.timeOfDay;
      progressoDoEstudo.current = atual >= inicio && atual < fim ? atual : inicio;
    }
    const id = setInterval(() => {
      const janela = janelaDe(atmosRef.current);
      if (janela.nascer === null || janela.por === null) {
        progressoDoEstudo.current = null;
        setPlaying(false);
        return;
      }
      const inicio = normalizarHora(janela.nascer);
      const fim = inicio + (janela.por - janela.nascer);
      const progresso = progressoDoEstudo.current ?? inicio;
      const passo = passoDoEstudo(progresso, inicio, fim);
      commitRef.current(sunPatch({ timeOfDay: normalizarHora(passo.hora) }), 'render.undo.sunStudy');
      if (!passo.terminou) {
        progressoDoEstudo.current = passo.hora;
      } else if (loopRef.current) {
        progressoDoEstudo.current = inicio;
      } else {
        progressoDoEstudo.current = null;
        setPlaying(false);
      }
    }, SOLAR_STUDY_INTERVAL_MS);
    return () => clearInterval(id);
  }, [playing]);

  const pararEstudo = (): void => {
    progressoDoEstudo.current = null;
    setPlaying(false);
  };

  // Fechar/esconder a aba para o estudo (a seção fechada desmonta e já limpa o intervalo).
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const aoTrocarVisibilidade = (): void => {
      if (document.visibilityState === 'hidden') {
        progressoDoEstudo.current = null;
        setPlaying(false);
      }
    };
    document.addEventListener('visibilitychange', aoTrocarVisibilidade);
    return () => document.removeEventListener('visibilitychange', aoTrocarVisibilidade);
  }, []);

  const janela = janelaDe(atmosphere);
  const temJanela = janela.nascer !== null && janela.por !== null;

  const encerrarArrasto = (valor: number): void => {
    setArrastando(false);
    if (disabled || valor === atmosphere.timeOfDay || valor === ultimoCommit.current) return;
    ultimoCommit.current = valor;
    onCommit(sunPatch({ timeOfDay: valor }), 'render.undo.sunTime');
  };

  return (
    <div className="rp-fields">
      <DecimalField
        id="rp-sun-hour"
        label={tr('render.sun.hour')}
        scope="project"
        value={atmosphere.timeOfDay}
        min={SUN_LIMITS.timeOfDayMin}
        max={SUN_LIMITS.timeOfDayMax}
        step={SUN_LIMITS.timeOfDayStep}
        unit="h"
        hint={tr('render.sun.hour.hint')}
        slider={false}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(timeOfDay) => onCommit(sunPatch({ timeOfDay }), 'render.undo.sunTime')}
        onPreview={(timeOfDay) => onPreview?.(sunPatch({ timeOfDay }))}
        onReset={() =>
          onCommit(sunPatch({ timeOfDay: DEFAULT_RENDER_ATMOSPHERE.timeOfDay }), 'render.undo.resetSunTime')
        }
      />
      <div className="rp-field" data-field="rp-sun-hour-slider">
        <input
          id="rp-sun-hour-slider"
          type="range"
          className="rp-range"
          min={SUN_LIMITS.timeOfDayMin}
          max={SUN_LIMITS.timeOfDayMax}
          step={SUN_LIMITS.timeOfDayStep}
          value={horaDoDeslizador}
          disabled={disabled}
          aria-label={tr('render.sun.hour')}
          aria-describedby="rp-sun-hour-slider-detalhe"
          onChange={(event) => {
            const value = Number(event.target.value);
            pararEstudo();
            ultimoCommit.current = null;
            setArrastando(true);
            setHoraDoDeslizador(value);
            onPreview?.(sunPatch({ timeOfDay: value }));
          }}
          onPointerDown={() => {
            pararEstudo();
            setArrastando(true);
          }}
          onPointerUp={() => encerrarArrasto(horaDoDeslizador)}
          onKeyUp={() => encerrarArrasto(horaDoDeslizador)}
          onBlur={() => encerrarArrasto(horaDoDeslizador)}
        />
        <p className="rp-hint" id="rp-sun-hour-slider-detalhe">
          {tr('render.sun.hour.slider')}
        </p>
      </div>
      <TextField
        id="rp-sun-date"
        label={tr('render.sun.date')}
        scope="project"
        value={atmosphere.date}
        placeholder={DEFAULT_RENDER_ATMOSPHERE.date}
        hint={tr('render.sun.date.hint')}
        validate={dateProblem}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(date) => onCommit(sunPatch({ date }), 'render.undo.sunDate')}
        onReset={() => onCommit(sunPatch({ date: DEFAULT_RENDER_ATMOSPHERE.date }), 'render.undo.resetSunDate')}
      />
      <DecimalField
        id="rp-sun-time-zone"
        label={tr('render.sun.timeZone')}
        scope="project"
        value={atmosphere.timeZone}
        min={SUN_LIMITS.timeZoneMin}
        max={SUN_LIMITS.timeZoneMax}
        step={SUN_LIMITS.timeZoneStep}
        unit="h"
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(timeZone) => onCommit(sunPatch({ timeZone }), 'render.undo.sunTimeZone')}
        onPreview={(timeZone) => onPreview?.(sunPatch({ timeZone }))}
        onReset={() =>
          onCommit(sunPatch({ timeZone: DEFAULT_RENDER_ATMOSPHERE.timeZone }), 'render.undo.resetSunTimeZone')
        }
      />
      {/* units-ok: latitude geográfica em graus, valor cru do projeto */}
      <DecimalField id="rp-sun-latitude" unit="°"
        label={tr('render.sun.latitude')}
        scope="project"
        value={atmosphere.latitude}
        min={SUN_LIMITS.latitudeMin}
        max={SUN_LIMITS.latitudeMax}
        step={SUN_LIMITS.coordinateStep}
        slider={false}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(latitude) => onCommit(sunPatch({ latitude }), 'render.undo.sunLatitude')}
        onPreview={(latitude) => onPreview?.(sunPatch({ latitude }))}
        onReset={() =>
          onCommit(sunPatch({ latitude: DEFAULT_RENDER_ATMOSPHERE.latitude }), 'render.undo.resetSunLatitude')
        }
      />
      {/* units-ok: longitude geográfica em graus, valor cru do projeto */}
      <DecimalField id="rp-sun-longitude" unit="°"
        label={tr('render.sun.longitude')}
        scope="project"
        value={atmosphere.longitude}
        min={SUN_LIMITS.longitudeMin}
        max={SUN_LIMITS.longitudeMax}
        step={SUN_LIMITS.coordinateStep}
        slider={false}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(longitude) => onCommit(sunPatch({ longitude }), 'render.undo.sunLongitude')}
        onPreview={(longitude) => onPreview?.(sunPatch({ longitude }))}
        onReset={() =>
          onCommit(sunPatch({ longitude: DEFAULT_RENDER_ATMOSPHERE.longitude }), 'render.undo.resetSunLongitude')
        }
      />
      {localizacaoNaoDefinida ? (
        <div className="rp-field" data-field="rp-sun-location-default">
          <p className="rp-hint" role="note">
            {tr(localizacaoEhSaoPaulo(atmosphere) ? 'render.sun.location.defaultSaoPaulo' : 'render.sun.location.defaultZoned')}
          </p>
          <button
            type="button"
            className="rp-btn"
            disabled={disabled}
            title={disabled ? disabledReason : undefined}
            onClick={() =>
              onCommit(
                sunPatch({ latitude: atmosphere.latitude, longitude: atmosphere.longitude }),
                'render.undo.sunLocation',
              )
            }
          >
            {tr('render.sun.location.define')}
          </button>
        </div>
      ) : null}
      {/* units-ok: norte verdadeiro em graus, valor cru do projeto */}
      <DecimalField id="rp-sun-north" unit="°"
        label={tr('render.sun.north')}
        scope="project"
        value={atmosphere.trueNorthOffset}
        min={SUN_LIMITS.northMin}
        max={SUN_LIMITS.northMax}
        step={SUN_LIMITS.northStep}
        hint={tr('render.sun.north.hint')}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(trueNorthOffset) => onCommit(sunPatch({ trueNorthOffset }), 'render.undo.sunNorth')}
        onPreview={(trueNorthOffset) => onPreview?.(sunPatch({ trueNorthOffset }))}
        onReset={() =>
          onCommit(sunPatch({ trueNorthOffset: DEFAULT_RENDER_ATMOSPHERE.trueNorthOffset }), 'render.undo.resetSunNorth')
        }
      />
      <DecimalField
        id="rp-sun-intensity"
        label={tr('render.sun.intensity')}
        scope="project"
        value={atmosphere.sun.intensity}
        min={SUN_LIMITS.intensityMin}
        max={SUN_LIMITS.intensityMax}
        step={SUN_LIMITS.intensityStep}
        hint={tr('render.sun.intensity.hint')}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(intensity) => onCommit(sunPatch({ sun: { intensity } }), 'render.undo.sunIntensity')}
        onPreview={(intensity) => onPreview?.(sunPatch({ sun: { intensity } }))}
        onReset={() =>
          onCommit(sunPatch({ sun: { intensity: DEFAULT_RENDER_SUN.intensity } }), 'render.undo.resetSunIntensity')
        }
      />

      <p className="rp-readout" role="status" aria-live="off">
        {sunReadout(atmosphere)}
      </p>
      <p className="rp-hint">{sunWindowText(atmosphere)}</p>

      <div className="rp-field" data-field="rp-sun-study">
        <div className="rp-field-head">
          <span className="rp-label">{tr('render.sun.study')}</span>
        </div>
        <div className="rp-study">
          <button
            type="button"
            className="rp-btn"
            aria-pressed={playing}
            aria-label={tr(playing ? 'render.sun.pause' : 'render.sun.play')}
            disabled={disabled || !temJanela}
            title={disabled ? disabledReason : temJanela ? undefined : tr('render.sun.window.none')}
            onClick={() => {
              if (playing) progressoDoEstudo.current = null;
              setPlaying(!playing);
            }}
          >
            {playing ? `⏸ ${tr('render.sun.pause')}` : `▶ ${tr('render.sun.play')}`}
          </button>
          <label className="rp-check">
            <input type="checkbox" checked={loop} disabled={disabled || !temJanela} onChange={(event) => setLoop(event.target.checked)} />
            <span>{tr('render.sun.loop')}</span>
          </label>
        </div>
        <p className="rp-hint">{tr('render.sun.study.hint')}</p>
      </div>
    </div>
  );
});
