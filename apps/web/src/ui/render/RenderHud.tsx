/**
 * HUD do canvas Render (F1.14; `UI §5.1`).
 *
 * O HUD é **estado/navegação**, não edição: linha 1 com modo, resolução da prévia, fps (média
 * móvel de 1 s) e backend; linhas 2–3 com dicas contextuais e atalhos; botões de pausar, galeria e
 * capturar no canto inferior direito. Tudo é apresentação: nenhum callback fala com o backend — a
 * composição (`RenderView`) liga na sessão (F1.12).
 *
 * Os rótulos vêm por `textos` (i18n `rv_*`/`render.hud.*` da composição); sem eles, o HUD usa os
 * padrões do contrato de testes, resolvidos no idioma ativo pelo dicionário. Não há CSS inline
 * (`UI §1.6`): só classes `rv-*` da folha.
 */

import type { ReactElement } from 'react';
import { fmtNum, t, useI18n, useT, type Dict, type Lang } from '../../editor/i18n.ts';
import type { RenderNavMode } from '../../render/session/types.ts';

/** Backend visível na linha 1; o rótulo do produto não é nome de fio (`UI §3.5`). */
export type RenderHudBackend = 'nativo' | 'wasm' | 'indisponivel';

/** As duas linhas de dica que mudam com o modo (`UI §5.1`). */
export interface RenderHudDicas {
  /** Linha 2: dica contextual do modo. */
  contexto: string;
  /** Linha 3: atalhos gerais. */
  atalhos: string;
}

/** Rótulos localizados do HUD (a composição passa `t('rv_*')`; defaults abaixo). */
export interface RenderHudTextos {
  modos?: Partial<Record<RenderNavMode, string>>;
  backends?: Partial<Record<RenderHudBackend, string>>;
  pausar?: string;
  retomar?: string;
  galeria?: string;
  capturar?: string;
  hud?: string;
  acoes?: string;
  norte?: string;
  palco?: string;
  canvas?: string;
}

/** Chaves i18n das dicas padrão por modo (linha 2 contextual; linha 3 de atalhos é comum). */
const DICAS_KEYS: Record<RenderNavMode, { contexto: keyof Dict; atalhos: keyof Dict }> = {
  livre: { contexto: 'rv_hud_tip_livre', atalhos: 'rv_hud_shortcuts' },
  orbit: { contexto: 'rv_hud_tip_orbit', atalhos: 'rv_hud_shortcuts' },
  fly: { contexto: 'render.hud.tip.fly', atalhos: 'rv_hud_shortcuts' },
  caminhada: { contexto: 'rv_hud_tip_caminhada', atalhos: 'rv_hud_shortcuts' },
};

/** Chaves i18n dos rótulos de modo e backend da linha 1. */
const MODO_KEYS: Record<RenderNavMode, keyof Dict> = {
  livre: 'rv_nav_livre',
  orbit: 'rv_nav_orbit',
  fly: 'rv_nav_fly',
  caminhada: 'rv_nav_caminhada',
};
const BACKEND_KEYS: Record<RenderHudBackend, keyof Dict> = {
  nativo: 'render.hud.backend.native',
  wasm: 'rv_status_backend_wasm',
  indisponivel: 'render.hud.backend.absent',
};

/** Chaves i18n dos rótulos dos botões/aria do HUD. */
const TEXTOS_KEYS = {
  pausar: 'rv_session_pause',
  retomar: 'rv_session_resume',
  galeria: 'render.hud.galeria',
  capturar: 'rv_capture_still',
  hud: 'rv_aria_hud',
  acoes: 'rv_aria_hud_actions',
  norte: 'rv_aria_north',
  palco: 'rv_aria_stage',
  canvas: 'rv_aria_canvas',
} as const satisfies Required<Omit<Record<keyof RenderHudTextos, keyof Dict>, 'modos' | 'backends'>>;

const renderTexts = <K extends string>(lang: Lang, keys: Record<K, keyof Dict>): Record<K, string> =>
  Object.fromEntries(
    (Object.entries(keys) as Array<[K, keyof Dict]>).map(([name, key]) => [name, t(lang, key)]),
  ) as Record<K, string>;

/** Dicas padrão por modo no PT do contrato; a composição sobrescreve por i18n (`rv_*`/`render.hud.*`). */
export const DICAS_PADRAO: Record<RenderNavMode, RenderHudDicas> = {
  livre: { contexto: t('pt', DICAS_KEYS.livre.contexto), atalhos: t('pt', DICAS_KEYS.livre.atalhos) },
  orbit: { contexto: t('pt', DICAS_KEYS.orbit.contexto), atalhos: t('pt', DICAS_KEYS.orbit.atalhos) },
  fly: { contexto: t('pt', DICAS_KEYS.fly.contexto), atalhos: t('pt', DICAS_KEYS.fly.atalhos) },
  caminhada: { contexto: t('pt', DICAS_KEYS.caminhada.contexto), atalhos: t('pt', DICAS_KEYS.caminhada.atalhos) },
};

export const ROTULO_MODO: Record<RenderNavMode, string> = {
  livre: t('pt', MODO_KEYS.livre),
  orbit: t('pt', MODO_KEYS.orbit),
  fly: t('pt', MODO_KEYS.fly),
  caminhada: t('pt', MODO_KEYS.caminhada),
};

export const ROTULO_BACKEND: Record<RenderHudBackend, string> = {
  nativo: t('pt', BACKEND_KEYS.nativo),
  wasm: t('pt', BACKEND_KEYS.wasm),
  indisponivel: t('pt', BACKEND_KEYS.indisponivel),
};

/** Resolução do buffer de prévia, não o tamanho CSS (`UI §5.1`). */
export function formatarResolucao(largura: number, altura: number): string {
  const l = Number.isFinite(largura) && largura > 0 ? Math.round(largura) : 0;
  const a = Number.isFinite(altura) && altura > 0 ? Math.round(altura) : 0;
  return `${l}×${a}`;
}

/** Fps arredondado para inteiro, como no HUD; valor inválido não vira `NaN`. */
export function formatarFps(fps: number): string {
  const valor = Number.isFinite(fps) && fps > 0 ? Math.round(fps) : 0;
  return `${valor} fps`;
}

/** Velocidade do voo em m/s com uma casa, no idioma ativo (`units-ok`: `fmtNum`). */
export function formatarVelocidade(mps: number): string {
  const valor = Number.isFinite(mps) ? mps : 0;
  return `${fmtNum(valor, 1, useI18n.getState().lang)} m/s`;
}

export interface RenderHudProps {
  modo: RenderNavMode;
  /** Média móvel de 1 s, medida fora do caminho de render (`F1.14`). */
  fps: number;
  /** Resolução da prévia (buffer real). */
  largura: number;
  altura: number;
  backend: RenderHudBackend;
  /** Sobrescreve uma ou ambas as linhas; sem isto, usa `DICAS_PADRAO[modo]`. */
  dicas?: Partial<RenderHudDicas>;
  /** Em repouso (6 s) as linhas 2–3 somem (`UI §5.1`); o palco controla o temporizador. */
  dicasVisiveis?: boolean;
  /** Modo Voo: velocidade atual (m/s) aparece na linha 1 (`UI §5.1`). */
  velocidade?: number | null;
  pausado?: boolean;
  /** Rótulos i18n; ausentes caem nos padrões PT do contrato. */
  textos?: RenderHudTextos;
  onPausar?: () => void;
  onGaleria?: () => void;
  onCapturar?: () => void;
  /** Motivo curto exibido no `title` do botão de captura quando ele está bloqueado. */
  capturaBloqueada?: string | null;
}

export function RenderHud(props: RenderHudProps): ReactElement {
  const {
    modo,
    fps,
    largura,
    altura,
    backend,
    dicas,
    dicasVisiveis = true,
    velocidade,
    pausado = false,
    textos,
    onPausar,
    onGaleria,
    onCapturar,
    capturaBloqueada,
  } = props;

  const { lang } = useT();
  const dicasAtivas = renderTexts(lang, DICAS_KEYS[modo]);
  const txtAtivos = renderTexts(lang, TEXTOS_KEYS);
  const efetivas: RenderHudDicas = { ...dicasAtivas, ...dicas };
  const txt = { ...txtAtivos, ...textos };
  const rotuloModo = textos?.modos?.[modo] ?? t(lang, MODO_KEYS[modo]);
  const rotuloBackend = textos?.backends?.[backend] ?? t(lang, BACKEND_KEYS[backend]);
  const rotuloPausa = pausado ? txt.retomar : txt.pausar;
  const mostrarVelocidade = modo !== 'orbit' && typeof velocidade === 'number' && Number.isFinite(velocidade);
  // W28-C2: indicador discreto do estado que a barra de espaço alterna (fora da órbita pura).
  const mostrarNavegacao = modo !== 'orbit';
  const rotuloNavegacao = modo === 'caminhada' ? t(lang, 'rv_nav_caminhada') : t(lang, 'rv_nav_fly');

  return (
    <>
      <div className="rv-hud" role="group" aria-label={txt.hud} data-modo={modo} data-pausado={pausado}>
        <div className="rv-hud-estado">
          <span className="rv-hud-dot" aria-hidden="true" />
          <span className="rv-hud-modo">{rotuloModo}</span>
          {mostrarNavegacao ? (
            <span
              className="rv-hud-navegacao"
              data-navegacao={modo === 'caminhada' ? 'caminhada' : 'voo'}
              title={t(lang, 'rv_hud_alternar_navegacao')}
            >
              {rotuloNavegacao}
            </span>
          ) : null}
          <span className="rv-hud-resolucao">{formatarResolucao(largura, altura)}</span>
          <span className="rv-hud-fps">{formatarFps(fps)}</span>
          {mostrarVelocidade ? <span className="rv-hud-velocidade">{formatarVelocidade(velocidade)}</span> : null}
          <span className="rv-hud-backend">{rotuloBackend}</span>
        </div>

        {dicasVisiveis ? (
          <>
            <p className="rv-hud-dica">{efetivas.contexto}</p>
            <p className="rv-hud-atalhos">{efetivas.atalhos}</p>
          </>
        ) : null}
      </div>

      {/* Ações no canto inferior direito (`UI §5.1`), fora da caixa de estado: alvo de 32 px (44 no toque). */}
      <div className="rv-hud-acoes" role="group" aria-label={txt.acoes}>
        <button
          type="button"
          className="rv-hud-btn"
          aria-label={rotuloPausa}
          aria-pressed={pausado}
          title={rotuloPausa}
          disabled={!onPausar}
          onClick={onPausar}
        >
          <span aria-hidden="true">{pausado ? '▶' : '❚❚'}</span>
        </button>
        <button
          type="button"
          className="rv-hud-btn"
          aria-label={txt.galeria}
          title={txt.galeria}
          disabled={!onGaleria}
          onClick={onGaleria}
        >
          <span aria-hidden="true">▦</span>
        </button>
        <button
          type="button"
          className="rv-hud-btn"
          aria-label={txt.capturar}
          title={capturaBloqueada ?? txt.capturar}
          disabled={!onCapturar || !!capturaBloqueada}
          onClick={onCapturar}
        >
          <span aria-hidden="true">◉</span>
        </button>
      </div>
    </>
  );
}
