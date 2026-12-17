import { create } from 'zustand';
import type { PreviewChannel } from '@hestia/plugin-api';
import type { AlvoMaterialElemento } from '@hestia/model';
import type { RenderNavMode, RenderPrepareStep } from '../render/session/types.ts';
import type { MetadadosCaptura } from '../render/captura/metadados.ts';
import type { EstadoRenderNativo, StatsRenderNativo } from '../render/nativo/eventosNativos.ts';
import { t, useI18n } from './i18n.ts';
import type { OpenView } from './openViews.ts';
import type { ViewKind } from './state.ts';

/**
 * Estado de casca da view Render (F1.13). Fica fora de `UiState` e de `DialogKind`, como a sessão
 * (`FLUXO §3.1`): abrir/fechar aba não zera a preferência de painel, a galeria nem o modo de navegação.
 *
 * A câmera, a pausa real e o job pertencem à `RenderSession` (F1.12). Quem liga as duas é
 * `render/integracao/sessaoView.ts`: ele espelha o snapshot da sessão aqui (`state`, `backend`,
 * `paused`, `capacidades`) e registra as ações que a faixa/HUD chamam. Nada aqui grava no projeto.
 */

export type RenderViewSectionId =
  | 'atmosphere'
  | 'lighting'
  | 'sun'
  | 'shadows'
  | 'textures'
  | 'ground'
  | 'camera'
  | 'image'
  | 'quality'
  | 'output';

export type RenderViewStateId = 'idle' | 'preparing' | 'preview' | 'rendering-still' | 'paused' | 'done' | 'error';
export type RenderViewBackendId = 'ready' | 'preparing' | 'absent' | 'failed';
export type RenderPerfil = 'desktop' | 'web';

/** Ações que a faixa/HUD pedem e a composição executa com a sessão ligada. */
export interface RenderViewActions {
  enquadrar(): void;
  reporCamera(): void;
  capturar(): void;
  /** G-video: dispara geração offline do vídeo configurado nas cenas do projeto. */
  gerarVideo?(): void;
  /** Cancela a captura/vídeo em andamento (terminal `cancelled`). */
  cancelarCaptura?(): void;
  /** "Parar e salvar" (W35a): encerra a acumulação e grava com a qualidade atual. */
  pararSalvarCaptura?(): void;
  /** G-video: pausa/retoma geração offline de vídeo entre quadros. */
  pausarVideo?(): void;
  retomarVideo?(): void;
  pausar(): void;
  retomar(): void;
  /** Pausa a prévia pela sessão (motivo `gallery`), sem perder a pausa manual. */
  abrirGaleria?(): void;
  fecharGaleria?(): void;
  /** `true` quando fechar agora descartaria um still em andamento (`UI §3.4`/E6). */
  precisaConfirmacaoFechamento?(): boolean;
  /** Encerra a sessão de verdade (aba fechada, `×`), distinto de trocar de vista. */
  fecharSessao?(): void;
  /** W35b: restaura a vista/configurações de uma captura e pede um still novo. */
  refazerCaptura?(metadados: MetadadosCaptura): void;
}

export type RenderPanelTabId = 'quality' | 'sky' | 'lighting' | 'materials' | 'scenes' | 'output';
export const RENDER_PANEL_TABS: readonly RenderPanelTabId[] = ['quality', 'sky', 'lighting', 'materials', 'scenes', 'output'];

export interface RenderViewPanelState {
  advanced: boolean;
  /** Aba ativa na lateral com ícones (lembrada em `localStorage`, G-materiais-vivo). */
  activeTab?: RenderPanelTabId;
  openSections: RenderViewSectionId[];
  width: number;
}

/** Campos de sessão do painel (F1.15): preferências de prévia, não vão ao projeto. */
export interface RenderViewSessionState {
  preview: 'draft' | 'balanced' | 'high';
  temporalAA: boolean;
  maxFps: 0 | 30 | 60;
  /** Névoa na prévia (ausente = ligada); não afeta a captura. */
  previewFog?: boolean;
}

/** Capacidades efetivas anunciadas pelo `hello`/plano de prévia (`T-V1-050`). */
export interface RenderViewCapacidades {
  perfil: RenderPerfil;
  /** Canal efetivo; nunca `none` em silêncio (sem shm, o plano anuncia `ws`). */
  previa: Exclude<PreviewChannel, 'none'>;
  /** Segmento `HESTIA_PREVIEW_SHM` quando o app o criou; `null` = fallback `ws`. */
  nomeShm: string | null;
  /** Por que o canal caiu para `ws` (`DV-71`: `shm_sem_nome`, `canal_none`, `hello_pendente`…). */
  motivoPrevia: string | null;
  largura: number;
  altura: number;
  features: readonly string[];
  webgpu: boolean;
}

/** Faixa da captura em andamento (W35a + G-video): barra, amostras/quadros, tempos e botões. */
export interface RenderViewCaptureState {
  jobId: string;
  kind?: 'still' | 'video';
  phase: string;
  fraction: number;
  samplesDone: number | null;
  totalSamples: number | null;
  frame?: number | null;
  totalFrames?: number | null;
  paused?: boolean;
  etaMs: number | null;
  /** W75: etapa da preparação (`pipelines | clouds | gi`); `null` nas amostras. */
  stage: string | null;
  startedAt: number;
  stopRequested: boolean;
}

export type RenderScenesStripMode = 'scenes' | 'video';

/**
 * Espelho transitório dos eventos da prévia nativa (r12/FP-05): o palco escreve o último
 * `render:state`/`render:stats` validados aqui, e área/HUD/barra leem o estado real. Não persiste:
 * `renderViewSessao.ts` não conhece este campo — um F5 volta a `null` até o host falar de novo.
 */
export interface RenderViewNativoState {
  /** Último `render:state` validado; `null` antes do primeiro evento. */
  estado: EstadoRenderNativo | null;
  /** Último `render:stats` validado; `null` antes do primeiro evento. */
  stats: StatsRenderNativo | null;
}

export interface RenderViewCompletedCapture {
  jobId: string;
  fileName: string;
  path: string;
  width: number;
  height: number;
  elapsedMs: number | null;
  finishedAt: number;
}

export interface RenderViewShellState {
  /** Modo galeria (tela cheia dentro da view; W10c em `ui/render/galeria/`). Abrir pausa a prévia. */
  gallery: boolean;
  /** G-video: faixa inferior de cenas/vídeo aberta (recolhível pela ribbon e lembrada na sessão). */
  scenesStripOpen: boolean;
  /** G-video: alterna entre cartões de cenas (`scenes`) e montagem de vídeo (`video`). */
  scenesStripMode: RenderScenesStripMode;
  /** G-video: aviso pós-vídeo (ex.: falta ffmpeg -> só PNGs gravados, ou MP4 pronto). */
  videoNotice: string | null;
  /** G-materiais-vivo: conta-gotas ativo para clicar num objeto do palco. */
  eyedropperActive: boolean;
  /** G-materiais-vivo: material selecionado no painel de materiais ao vivo. */
  selectedMaterialId: string | null;
  /** G-materiais-vivo: último elemento/slot atingido pelo conta-gotas/drag. */
  pickedTarget: AlvoMaterialElemento | null;
  navMode: RenderNavMode;
  paused: boolean;
  state: RenderViewStateId;
  prepareStep: RenderPrepareStep | null;
  backend: RenderViewBackendId;
  /** Mensagem curta da barra de status; só erro/estado real, nunca um "pendente" que gruda. */
  message: string | null;
  /** W71: aviso traduzido da última captura (falha/fallback de pasta); fica após o diálogo fechar. */
  captureError: string | null;
  /** Captura em andamento (null fora de `rendering-still`). */
  capture: RenderViewCaptureState | null;
  /** Última captura finalizada exibida sobre a prévia (limpa ao mover a câmera). */
  completedCapture: RenderViewCompletedCapture | null;
  /** Contagem de elementos do snapshot (null enquanto não houver snapshot). */
  elements: number | null;
  /** Espelho transitório de `render:state`/`render:stats` (r12/FP-05; nunca vai à sessão salva). */
  nativo: RenderViewNativoState;
  capacidades: RenderViewCapacidades;
  panel: RenderViewPanelState;
  panelSession: RenderViewSessionState;
  actions: RenderViewActions | null;
  definir: (patch: Partial<Omit<RenderViewShellState, 'definir' | 'registrarAcoes'>>) => void;
  registrarAcoes: (actions: RenderViewActions | null) => void;
}

const LARGURA_PADRAO = 320;
/** Faixa do painel redimensionável (`UI §2.3`: 280–420 px). */
export const LARGURA_PAINEL_MIN = 280;
export const LARGURA_PAINEL_MAX = 420;

/** Largura do painel presa à faixa da spec; valor inválido cai no padrão. */
export function larguraPainel(valor: number): number {
  if (!Number.isFinite(valor)) return LARGURA_PADRAO;
  return Math.min(LARGURA_PAINEL_MAX, Math.max(LARGURA_PAINEL_MIN, Math.round(valor)));
}

/** Perfil do host: o sidecar nativo só existe na casca Tauri; no navegador o render é worker WASM. */
export function perfilDoHost(): RenderPerfil {
  const janela = globalThis as { __TAURI__?: unknown; __TAURI_INTERNALS__?: unknown };
  return janela.__TAURI__ !== undefined || janela.__TAURI_INTERNALS__ !== undefined ? 'desktop' : 'web';
}

/** WebGPU disponível na webview? No desktop o backend é nativo (Vulkan/Metal), não a `navigator.gpu`. */
export function webgpuDisponivel(): boolean {
  const nav = globalThis.navigator as { gpu?: unknown } | undefined;
  return nav?.gpu !== undefined;
}

export function capacidadesPadrao(perfil: RenderPerfil = perfilDoHost()): RenderViewCapacidades {
  return {
    perfil,
    previa: 'ws',
    nomeShm: null,
    motivoPrevia: null,
    largura: 1920,
    altura: 1080,
    features: [],
    webgpu: perfil === 'desktop' ? true : webgpuDisponivel(),
  };
}

const SCENES_STRIP_STORAGE_KEY = 'hestia.render.scenesStripOpen';
const ACTIVE_TAB_STORAGE_KEY = 'hestia.render.activeTab';

function readActivePanelTab(): RenderPanelTabId {
  try {
    const raw = globalThis.localStorage?.getItem(ACTIVE_TAB_STORAGE_KEY);
    if (raw && (RENDER_PANEL_TABS as readonly string[]).includes(raw)) {
      return raw as RenderPanelTabId;
    }
  } catch {
    // SSR ou sandbox sem localStorage.
  }
  return 'quality';
}

function writeActivePanelTab(tab: RenderPanelTabId): void {
  try {
    globalThis.localStorage?.setItem(ACTIVE_TAB_STORAGE_KEY, tab);
  } catch {
    // Ignora falha de quota/sandbox.
  }
}

function readScenesStripOpen(): boolean {
  try {
    const raw = globalThis.localStorage?.getItem(SCENES_STRIP_STORAGE_KEY);
    if (raw === '0' || raw === 'false') return false;
    if (raw === '1' || raw === 'true') return true;
  } catch {
    // SSR ou sandbox sem localStorage.
  }
  return true;
}

function writeScenesStripOpen(open: boolean): void {
  try {
    globalThis.localStorage?.setItem(SCENES_STRIP_STORAGE_KEY, open ? '1' : '0');
  } catch {
    // Ignora falha de quota/sandbox.
  }
}

export const useRenderView = create<RenderViewShellState>((set) => ({
  gallery: false,
  scenesStripOpen: readScenesStripOpen(),
  scenesStripMode: 'scenes',
  videoNotice: null,
  eyedropperActive: false,
  selectedMaterialId: null,
  pickedTarget: null,
  navMode: 'livre',
  paused: false,
  state: 'idle',
  prepareStep: null,
  backend: 'absent',
  message: null,
  captureError: null,
  capture: null,
  completedCapture: null,
  elements: null,
  nativo: { estado: null, stats: null },
  capacidades: capacidadesPadrao(),
  panel: { advanced: false, activeTab: readActivePanelTab(), openSections: ['quality', 'output'], width: LARGURA_PADRAO },
  panelSession: { preview: 'balanced', temporalAA: true, maxFps: 60 },
  actions: null,
  definir: (patch) => set(patch),
  registrarAcoes: (actions) => set({ actions }),
}));

/**
 * r12/FP-05: espelha um pedaço do estado da prévia nativa (`render:state`/`render:stats`). Transitório
 * por contrato: `renderViewSessao.ts` não grava `nativo`, e `limparNativo` zera na troca de modo.
 */
export function definirNativo(patch: Partial<RenderViewNativoState>): void {
  useRenderView.setState((cur) => ({ nativo: { ...cur.nativo, ...patch } }));
}

/** r12/FP-05: esquece o espelho nativo (opção desligada, desmonte da ponte, sessão encerrada). */
export function limparNativo(): void {
  useRenderView.setState({ nativo: { estado: null, stats: null } });
}

/** G-video: recolhe/expande a faixa inferior de cenas/vídeo (estado lembrado na sessão). */
export function alternarFaixaCenasRender(forceOpen?: boolean): void {
  const cur = useRenderView.getState();
  const nextOpen = forceOpen ?? !cur.scenesStripOpen;
  writeScenesStripOpen(nextOpen);
  useRenderView.setState({ scenesStripOpen: nextOpen });
}

/** G-video: alterna entre `scenes` e `video`, expandindo a faixa ao entrar em modo vídeo. */
export function definirModoFaixaCenasRender(mode: RenderScenesStripMode): void {
  writeScenesStripOpen(true);
  useRenderView.setState({ scenesStripOpen: true, scenesStripMode: mode });
}

/** G-video: pede a geração offline do vídeo. */
export function gerarVideoRender(): void {
  useRenderView.getState().actions?.gerarVideo?.();
}

export function limparAvisoVideoRender(): void {
  useRenderView.setState({ videoNotice: null });
}

export function limparCapturaConcluidaRender(): void {
  useRenderView.setState({ completedCapture: null });
}

/** G-materiais-vivo: seleciona uma aba da lateral do Render e lembra em `localStorage`. */
export function definirAbaPainelRender(tab: RenderPanelTabId): void {
  writeActivePanelTab(tab);
  useRenderView.setState((cur) => ({ panel: { ...cur.panel, activeTab: tab } }));
}

/** G-materiais-vivo: liga/desliga o conta-gotas de materiais no palco do Render. */
export function alternarContaGotasRender(force?: boolean): void {
  const cur = useRenderView.getState();
  useRenderView.setState({ eyedropperActive: force ?? !cur.eyedropperActive });
}

/** G-materiais-vivo: seleciona o material (e elemento alvo opcional) no editor ao vivo. */
export function selecionarMaterialRender(materialId: string | null, pickedTarget: AlvoMaterialElemento | null = null): void {
  useRenderView.setState({ selectedMaterialId: materialId, pickedTarget });
}

/** A view Render é a ativa? Exige a aba aberta: fechar a última aba não pode continuar escondendo o editor. */
export function renderViewAtiva(s: { view: ViewKind; openViews: readonly OpenView[] }): boolean {
  return s.view === 'render' && s.openViews.some((v) => v.kind === 'render');
}

/** Com a view Render ativa, docks, opções, gizmos e controles de edição saem do DOM (`UI §4`). */
export function chromeDoEditorVisivel(view: ViewKind): boolean {
  return view !== 'render';
}

/**
 * Teclas que continuam sendo do app com a view Render ativa (`UI §6.4`): salvar/desfazer/refazer e
 * ajuda. As de ferramenta/navegação continuam com o palco.
 */
export function atalhoGlobalNaViewRender(e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey'>): boolean {
  if (e.altKey) return false;
  const mod = e.ctrlKey || e.metaKey;
  const k = e.key;
  if (mod && (k === 's' || k === 'S' || k === 'z' || k === 'Z' || k === 'y' || k === 'Y')) return true;
  return k === 'F1' || k === '?';
}

/** Abre a galeria; a sessão pausa com motivo `gallery` (não sobrescreve pausa manual). */
export function abrirGaleriaRender(): void {
  const s = useRenderView.getState();
  if (s.gallery) return;
  useRenderView.setState({ gallery: true, completedCapture: null, ...(s.actions ? {} : { paused: true }) });
  s.actions?.abrirGaleria?.();
}

/** Volta da galeria para a cena; a sessão só retoma se a pausa era da própria galeria. */
export function fecharGaleriaRender(): void {
  const s = useRenderView.getState();
  if (!s.gallery) return;
  useRenderView.setState({ gallery: false, ...(s.actions ? {} : { paused: false }) });
  s.actions?.fecharGaleria?.();
}

/** Alterna a galeria; abrir pausa a prévia e fechar devolve ao estado que existia antes. */
export function alternarGaleriaRender(): void {
  if (useRenderView.getState().gallery) fecharGaleriaRender();
  else abrirGaleriaRender();
}

/** Alterna a pausa da prévia (a sessão aplica; a casca reflete via snapshot). */
export function alternarPausaRender(): void {
  const s = useRenderView.getState();
  if (s.actions) {
    if (s.paused) s.actions.retomar();
    else s.actions.pausar();
    return;
  }
  useRenderView.setState({ paused: !s.paused });
}

/** Define o modo de navegação (órbita/voo) na casca; a sessão aplica pela entrada de câmera. */
export function definirModoRender(modo: RenderNavMode): void {
  useRenderView.setState({ navMode: modo });
}

/** Enquadra a cena (`F`). */
export function enquadrarRender(): void {
  useRenderView.getState().actions?.enquadrar();
}

/** Repõe a câmera inicial (`Home`). */
export function reporCameraRender(): void {
  useRenderView.getState().actions?.reporCamera();
}

/** Pede uma captura (`Ctrl+Enter`); a sessão decide se o backend está pronto. */
export function capturarRender(): void {
  useRenderView.getState().actions?.capturar();
}

/**
 * W35b: "Refazer este render". Sai da galeria (a sessão volta da pausa `gallery`) e a integração
 * restaura a pose, atmosfera/nuvens, qualidade e resolução antes de pedir o still de novo.
 */
export function refazerRender(metadados: MetadadosCaptura | null | undefined): void {
  if (!metadados) return;
  const s = useRenderView.getState();
  if (s.gallery) fecharGaleriaRender();
  useRenderView.getState().actions?.refazerCaptura?.(metadados);
}

/** O que fazer com a tecla quando a view Render é dona do teclado. */
export type AcaoTeclaRender = 'prevent' | 'editor' | 'ignorar';

/**
 * `Ctrl/Cmd+S` continua sendo do app mesmo com o foco num campo do painel (`UI §6.4`; M7).
 * Desfazer/refazer e ajuda não são roubados do campo de texto.
 */
export function teclaDaViewRender(
  e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey'>,
  emCampo: boolean,
): AcaoTeclaRender {
  if (!atalhoGlobalNaViewRender(e)) return 'ignorar';
  const salvar = (e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S');
  if (emCampo && !salvar) return 'ignorar';
  return salvar ? 'prevent' : 'editor';
}

/** Diálogo nativo de confirmação; sem `confirm` (SSR/teste) fecha direto. */
function confirmarNativo(mensagem: string): boolean {
  return typeof globalThis.confirm === 'function' ? globalThis.confirm(mensagem) : true;
}

/**
 * Fecha a aba Render (`×`/faixa): pergunta se há still vivo (`UI §3.4`/E6), encerra a sessão de
 * verdade e só então devolve `true` para a lista de abas sumir. Trocar de vista **não** passa aqui.
 */
export function fecharAbaRender(confirmar: (mensagem: string) => boolean = confirmarNativo): boolean {
  const s = useRenderView.getState();
  if (s.actions?.precisaConfirmacaoFechamento?.() && !confirmar(t(useI18n.getState().lang, 'rv_close_confirm'))) return false;
  s.actions?.fecharSessao?.();
  useRenderView.setState({ gallery: false, completedCapture: null });
  return true;
}
