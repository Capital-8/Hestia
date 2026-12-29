/* eslint-disable max-lines -- palco com apresentação, entrada de câmera, visibilidade e HUD no mesmo contrato. */
/**
 * Palco da view Render — canvas, HUD e apresentação (F1.14; `UI §2.4`/`§5`).
 *
 * Publica o contrato que a F1.13 importa: um `<section class="rv-stage">` com o `<canvas
 * class="rv-canvas">` no buffer real da prévia e o `RenderHud`. W33a: a área do palco × DPR
 * (limitada a 1920×1080) define o buffer de exibição; o apresentador adota a resolução do quadro
 * (1,0 ou 0,5 durante a interação) e o CSS escala. A composição continua sendo da F1.13; este
 * arquivo não edita `RenderView.tsx`, nem a folha `renderView.css`.
 *
 * Três ganchos são publicados por `ref` e por `criarGanchosStage` (testável sem DOM):
 * - `primeiroFrameApresentado` é chamado **uma vez por sessão**, quando um quadro foi realmente
 *   desenhado no canvas (TTF);
 * - `definirCamera` entrega a pose da navegação à sessão (F1.12 coalesce a 30 Hz);
 * - `montarEntradaCamera` delega ao dono do teclado/ponteiro (F1.12, `camera/input.ts`).
 * `apresentarQuadro` é o gancho do web/F1.17 (frame vindo do worker).
 *
 * O caminho de frame não toca no React: o controlador (`render/present`) desenha, mede fps e
 * chama `primeiroFrameApresentado`; o componente só recebe fps a ≤10 Hz e a resolução quando muda.
 *
 * r05: com a opção `renderNativo()` ligada, o canvas/apresentador dão lugar à `AreaRenderNativa` —
 * a web só reserva o retângulo da janela e o envia ao host por `enviarViewportRect`
 * (`render_viewport_rect`); nada de pixels pela web. Desligada (padrão), o caminho acima é intacto.
 *
 * r09: com a opção ligada, a ponte `render/nativo/eventosNativos` liga os eventos do host ao palco:
 * `render:state`/`render:stats` alimentam o HUD da área (modo, amostras/alvo, fps e o buffer real)
 * e `render:input` é repassado à MESMA `EntradaCamera` do canvas (montada no div da área), via
 * `repassarInputParaEntrada` — nenhuma lógica de órbita/pan/zoom é duplicada.
 *
 * r12: os valores do host vão ao store transitório `renderView.nativo` (FP-05) e a área os lê de lá
 * (FP-07); no nativo o HUD flutuante sai de cena e entra a `BarraPalcoNativa` — botões e indicadores
 * abaixo do retângulo reservado (FP-08). Sobreposições que ainda cobrem a área (chip, dicas, faixas,
 * overlays) levam `data-sobre-render` para o compositor recortar atrás delas (FP-09).
 */

import { useEffect, useImperativeHandle, useMemo, useRef, useState, useSyncExternalStore, type ReactElement, type Ref } from 'react';
import type { PreviewChannel, RenderCamera } from '@hestia/plugin-api';
import type { Caixa3 } from '../../render/camera/orbit.ts';
import type { CenaPick } from '../../render/camera/pick.ts';
import {
  emCampoEditavel,
  montarEntradaCamera as montarEntradaCameraPadrao,
  type AcoesEntradaCamera,
  type AlvoCamera,
  type EntradaCamera,
  type JanelaCamera,
} from '../../render/camera/input.ts';
import type { QuadroPrevia } from '../../render/preview/channel.ts';
import { tamanhoDaExibicao } from '../../render/preview/resolucao.ts';
import type { AcoesCeuPalco, FaseCeu, TipoCeu } from '../../render/camera/atalhosCeu.ts';
import type { RenderNavMode, RenderPrepareStep } from '../../render/session/types.ts';
import { supervisorDaView } from '../../render/supervisor.ts';
import { criarApresentacaoDesktop } from '../../render/present/desktop.ts';
import { criarApresentacaoWeb } from '../../render/present/web.ts';
import type { ControladorApresentacao } from '../../render/present/controlador.ts';
import type { ApresentadorPrevia, CanvasDesenho } from '../../render/present/frame.ts';
import { criarApresentadorPrevia } from '../../render/present/apresentador.ts';
import { useT } from '../../editor/i18n.ts';
import { assinarRenderNativo, renderNativo } from '../../editor/recursos.ts';
import { definirNativo, limparNativo, useRenderView } from '../../editor/renderView.ts';
import { enviarViewportRect } from '../../render/viewport/enviarViewportRect.ts';
import type { ViewportRect } from '../../render/viewport/useViewportRect.ts';
import {
  assinarEventosNativos,
  type AssinarEventosNativos,
  type InputRenderNativo,
  type ModoRenderNativo,
  type StatsRenderNativo,
} from '../../render/nativo/eventosNativos.ts';
import { criarRepassadorInput, normalizarPontoNaArea } from '../../render/nativo/entradaNativa.ts';
import {
  criarConsultaPonteiro,
  ligarSoltarMaterialNativo,
  type ConsultarPonteiro,
} from '../../render/nativo/ponteiroNaArea.ts';
import { AreaRenderNativa } from './AreaRenderNativa.tsx';
import { BarraPalcoNativa } from './BarraPalcoNativa.tsx';
import { RenderHud, type RenderHudBackend, type RenderHudProps } from './RenderHud.tsx';
import { RenderPrepareOverlay } from './RenderPrepareOverlay.tsx';
import { CaptureProgressBar, type CaptureProgressState } from './CaptureProgressBar.tsx';
import { CameraPathOverlay } from './CameraPathOverlay.tsx';
import type { KeyframeVideo, Vec3 } from '../../render/video/interpolacao.ts';
import { DicasRender } from './dicas/DicasRender.tsx';
import { MEDICAO_ATIVA } from '../../render/medicao/flag.ts';
import { sonda } from '../../render/medicao/sonda.ts';
import { PainelMedicao } from './medicao/PainelMedicao.tsx';

/**
 * O que o palco consome da sessão F1.12. É estrutural: `RenderSessionStore` já satisfaz sem
 * adaptador (inclusive `abaOculta`/`abaVisivel`), e um dublê de teste também.
 */
export interface RenderStageSessao {
  /** `true` no primeiro quadro desenhado no canvas (`FLUXO §3.2`, TTF). */
  primeiroFrameApresentado(): void;
  definirCamera(camera: RenderCamera): void;
  cameraAtual(): RenderCamera;
  cameraInicialDaSessao(): RenderCamera;
  caixaDaCenaAtual(): Caixa3 | null;
  /** W28-C1: snapshot da cena para o raycast da navegação livre; ausente = sem acerto. */
  cenaAtual?(): CenaPick | null;
  definirModo(modo: RenderNavMode): void;
  /** Pausa automática por aba oculta (`FLUXO §3.2`). */
  abaOculta?(): void;
  abaVisivel?(): void;
  /** Pausa/retoma imediata do despacho GPU no backend ao ocultar, minimizar ou perder foco. */
  pausarPreviaGpu?(): void;
  retomarPreviaGpu?(): void;
}

/** Capacidades efetivas do backend para o palco (o `hello` já projetado pela sessão). */
export interface RenderStageCapacidades {
  perfil: 'desktop' | 'web';
  /** Canal negociado (`PROTOCOLO §2.1`); o palco o abre e anuncia, sem trocar o `welcome`. */
  previa: PreviewChannel;
  /** Buffer real da prévia — a F1.13 só escala a exibição (`ARQUITETURA-RUST §3.8`). */
  largura: number;
  altura: number;
  /** `hello.render.features` anunciadas (`T-V1-050`). */
  features: readonly string[];
  /** Web sem WebGPU fica `unsupported` (`F1.17`); o palco não decide o fallback. */
  webgpu?: boolean;
  /** DV-71: motivo do fallback `ws` (`shm_sem_nome`, `canal_none`, `hello_pendente`…). */
  motivoPrevia?: string | null;
}

/** Fonte/canal de prévia injetada pela composição (F1.13/F1.17). */
export interface RenderStagePrevia {
  /** Nome do segmento `HESTIA_PREVIEW_SHM`; ausente = o canal anuncia `shm_indisponivel` e cai para ws. */
  nomeShm?: string | null;
  /** Leitura do slot pelo comando Tauri; default = supervisor da view. */
  quadroPrevia?: (nome: string) => Promise<Uint8Array | null>;
  /** Quadros binários do fallback WS; devolve o cancelamento da assinatura. */
  assinarBinario?: (ouvinte: (bytes: Uint8Array) => void) => () => void;
  /** Queda anunciada do canal (`preview_fallback`). */
  aoMudancaCanal?: (canal: PreviewChannel, motivo: string | null) => void;
}

/** Ações da view (pausa/galeria/captura/ajuda/vistas) usadas pelo teclado do canvas. */
export interface RenderStageAcoes {
  aoPausar?: () => void;
  aoGaleria?: () => void;
  aoCapturar?: () => void;
  aoAjuda?: () => void;
  aoEscapar?: () => void;
  /** Ctrl+1…9 no canvas: grava a pose atual na vista do projeto. */
  salvarVista?: (slot: number) => void;
  /** 1…9 no canvas: pose da vista salva (a composição lê o projeto). */
  lerVista?: (slot: number) => RenderCamera | null;
  /** W35a: faixa da captura em andamento. */
  aoCancelarCaptura?: () => void;
  aoPararSalvar?: () => void;
  /** G-video: pausa/retoma geração offline do vídeo. */
  aoPausarVideo?: () => void;
  aoRetomarVideo?: () => void;
}

/** Fábrica da entrada de câmera (F1.12); injetável em teste. */
export type MontarEntradaCamera = (
  alvo: AlvoCamera,
  janela: JanelaCamera,
  acoes: AcoesEntradaCamera,
  modoInicial?: RenderNavMode,
) => EntradaCamera;

/** Ganchos publicados para F1.13 (câmera/entrada) e F1.17 (frame do worker). */
export interface RenderStageGanchos {
  primeiroFrameApresentado(): void;
  definirCamera(camera: RenderCamera): void;
  montarEntradaCamera: MontarEntradaCamera;
  /** Apresenta um quadro vindo de fora do canal (web/F1.17). */
  apresentarQuadro(quadro: QuadroPrevia): void;
}

export interface DependenciasStage {
  /** Default: `montarEntradaCamera` de `render/camera/input.ts` (F1.12). */
  montarEntrada?: MontarEntradaCamera;
  /** Injetável em teste; default WebGL2 → WebGL1 → Canvas2D sobre o `<canvas>` (W33b). */
  criarApresentador?: (canvas: CanvasDesenho) => ApresentadorPrevia | null;
  /** Relógio do medidor de fps (teste). */
  agora?: () => number;
  /** Apresentação externa (gancho `apresentarQuadro`). */
  apresentarQuadro?: (quadro: QuadroPrevia) => void;
  /** r05: envio do retângulo reservado ao host; default `enviarViewportRect` (no-op fora do Tauri). */
  enviarRetangulo?: (rect: ViewportRect) => unknown;
  /** r09: assinatura dos eventos nativos; default `assinarEventosNativos` (no-op fora do Tauri). */
  assinarEventos?: AssinarEventosNativos;
  /** r14/FP-12: ponteiro sobre a imagem nativa (soltar material); default = comando do host. */
  consultarPonteiro?: ConsultarPonteiro;
}

/** Liga os ganchos à sessão sem tocar no DOM (unidade testável do contrato). */
export function criarGanchosStage(sessao: RenderStageSessao, deps: DependenciasStage = {}): RenderStageGanchos {  const montar = deps.montarEntrada ?? montarEntradaCameraPadrao;
  return {
    primeiroFrameApresentado: () => sessao.primeiroFrameApresentado(),
    definirCamera: (camera: RenderCamera) => sessao.definirCamera(camera),
    montarEntradaCamera: (alvo, janela, acoes, modoInicial) => montar(alvo, janela, acoes, modoInicial),
    apresentarQuadro: (quadro: QuadroPrevia) => deps.apresentarQuadro?.(quadro),
  };
}

export interface RenderStageProps {
  sessao: RenderStageSessao;
  capacidades: RenderStageCapacidades;
  /** Estado do HUD; fps/resolução/backend são substituídos pelos valores medidos. */
  hud: RenderHudProps;
  /** Aba ativa? Trocar de vista mantém a sessão, mas a prévia pausa (`UI §3.4`). */
  ativa?: boolean;
  /** Fonte da prévia; default = supervisor `shm` da view. */
  previa?: RenderStagePrevia;
  /** Ações da view usadas pelo teclado (as mesmas da faixa/HUD). */
  acoes?: RenderStageAcoes;
  /** W16c: ajuste ao vivo de hora/data/norte no arrasto com Shift + botão direito. */
  ceu?: AcoesCeuPalco;
  /** View dona do supervisor/segmento; default `render` (singleton). */
  viewId?: string;
  deps?: DependenciasStage;
  /** W35a: captura em andamento (faixa sobre o canvas); `null` = prévia normal. */
  captura?: CaptureProgressState | null;
  /** G-materiais-vivo: modo conta-gotas ativo para selecionar material direto no palco. */
  eyedropperActive?: boolean;
  /** G-materiais-vivo: clique no palco com conta-gotas ativo (coordenadas normalizadas 0..1). */
  onPickPixel?: (nx: number, ny: number) => void;
  /** G-materiais-vivo: material arrastado da biblioteca e solto sobre o palco (0..1). */
  onDropMaterial?: (materialId: string, nx: number, ny: number) => void;
  /** G-profissional: caminho da câmera 3D desenhado sobre o palco no modo Vídeo. */
  cameraPath?: {
    keyframes: readonly KeyframeVideo[];
    selectedKeyframeId?: string | null;
    onSelectKeyframe?: (id: string) => void;
    onJumpToKeyframe?: (kf: KeyframeVideo) => void;
    onMoveKeyframePosition?: (id: string, position: Vec3, commit: boolean) => void;
  } | null;
  /** Pilar 3: bloqueia câmera enquanto o primeiro quadro estável não chega. */
  preparando?: boolean;
  /** Etapa atual exibida na sobreposição de preparo. */
  etapaPreparo?: RenderPrepareStep | null;
  /** Ganchos para F1.13/F1.17; React 19 aceita `ref` como prop comum. */
  ref?: Ref<RenderStageGanchos>;
}

interface ResolucaoQuadro {
  largura: number;
  altura: number;
}

/** Efeitos do ciclo de visibilidade da aba (injetáveis no teste). */
export interface EfeitosVisibilidade {
  pausar(): void;
  retomar(): void;
  abaOculta?(): void;
  abaVisivel?(): void;
}

/**
 * M1/R1: no web sem WebGPU não se cria Canvas2D — o contexto 2D inviabilizaria o `OffscreenCanvas`
 * da F1.17 e o estado correto é `unsupported`. A fábrica nem é chamada.
 */
export function apresentadorParaStage(
  capacidades: Pick<RenderStageCapacidades, 'perfil' | 'webgpu'>,
  criar: () => ApresentadorPrevia | null,
): ApresentadorPrevia | null {
  if (capacidades.perfil === 'web' && capacidades.webgpu === false) return null;
  return criar();
}

/**
 * Reação a `visibilitychange` (M1): ocultar pausa; voltar só retoma a prévia se ela não foi pausada
 * pelo usuário. A sessão recebe o evento sempre, para que ela decida o próprio estado.
 */
export function aplicarVisibilidade(
  oculto: boolean,
  pausadoPeloUsuario: boolean,
  efeitos: EfeitosVisibilidade,
): void {
  if (oculto) {
    efeitos.pausar();
    efeitos.abaOculta?.();
    return;
  }
  if (!pausadoPeloUsuario) efeitos.retomar();
  efeitos.abaVisivel?.();
}

/**
 * r05 — callback da área reservada: cada retângulo emitido por `useViewportRect` (no máximo um por
 * quadro, só quando mudou) vai ao host. Fire-and-forget: falha de envio (síncrona ou rejeição)
 * nunca vira erro não tratado na interface — é reserva de área, não dado de cena.
 */
export function criarEnvioRetanguloPalco(
  enviar: (rect: ViewportRect) => unknown = enviarViewportRect,
): (rect: ViewportRect) => void {
  return (rect) => {
    try {
      void Promise.resolve(enviar(rect)).catch(() => {});
    } catch {
      /* host sem o comando: o próximo retângulo tenta de novo */
    }
  };
}

/** O que a ponte r09 lê do palco e escreve no estado/na entrada de câmera. */
export interface AlvoPonteNativa {
  /** A entrada de câmera montada (o palco é dono); `null` antes da montagem. */
  entrada(): EntradaCamera | null;
  /** O último retângulo da área reservada (origem do `render:input`). */
  retangulo(): ViewportRect | null;
  /** HUD da área: modo, amostras acumuladas e alvo (`render:state`). */
  aoEstado(estado: ModoRenderNativo, amostras: number, alvo: number): void;
  /** Medidas do tique (`render:stats`): fps, buffer real da prévia nativa. */
  aoStats(stats: StatsRenderNativo): void;
  /**
   * O host apresentou um quadro na janela (`render:state` ou `render:stats`). No nativo não há canvas nem pixels no
   * fio, então este é o único "primeiro frame" que existe: o palco o repassa à sessão (`primeiroFrameApresentado`).
   */
  aoQuadro?(): void;
  /**
   * r14/FP-12: antes de a entrada de câmera ver o evento, o palco pode consumi-lo (conta-gotas,
   * overlay de preparo) — o equivalente do `onPointerDownCapture` do canvas. `true` = consumido.
   */
  interceptar?(input: InputRenderNativo, area: ViewportRect): boolean;
}

/**
 * Sem canvas não há "quadro desenhado" no front: o primeiro `render:state`/`render:stats` do host é o primeiro
 * frame da sessão (sem isto a preparação ficava em `Preparando…` até o timeout de 60 s). `primeiroFrameApresentado`
 * ignora o que chega fora de `preparing`/`preview`, então repetir a cada evento é inofensivo.
 */
export function alvoQuadroNativo(sessao: () => Pick<RenderStageSessao, 'primeiroFrameApresentado'>): Pick<AlvoPonteNativa, 'aoQuadro'> {
  return { aoQuadro: () => sessao().primeiroFrameApresentado() };
}

/**
 * r09: liga os eventos da prévia nativa ao palco — state/stats no HUD, input no controlador de
 * câmera pelos handlers existentes (`aoPonteiroDown/Move/Up`, `aoRoda`), com as coordenadas da área
 * transladadas pelo retângulo atual. Assinatura injetável (teste); devolve o cancelamento.
 * Fora do Tauri a assinatura padrão é no-op e nenhum dado chega aqui.
 */
export function criarPonteEventosNativos(
  alvo: AlvoPonteNativa,
  assinar: AssinarEventosNativos = assinarEventosNativos,
): () => void {
  // r14/FP-10: o repassador guarda o gesto em andamento (duplo clique, botão solto fora).
  const repassador = criarRepassadorInput();
  const cancelar = assinar({
    onState: (estado) => {
      alvo.aoEstado(estado.mode, estado.samples, estado.targetSamples);
      alvo.aoQuadro?.();
    },
    onStats: (stats) => {
      alvo.aoStats(stats);
      alvo.aoQuadro?.();
    },
    onInput: (input) => {
      const entrada = alvo.entrada();
      const rect = alvo.retangulo();
      if (!entrada || !rect) return;
      if (alvo.interceptar?.(input, rect)) return;
      repassador.repassar(entrada, input, { x: rect.x, y: rect.y, width: rect.width, height: rect.height });
    },
  });
  return () => {
    cancelar();
    repassador.reiniciar();
  };
}

export function RenderStage({
  sessao,
  capacidades,
  hud,
  ativa = true,
  previa,
  acoes,
  ceu,
  captura = null,
  eyedropperActive = false,
  onPickPixel,
  onDropMaterial,
  cameraPath = null,
  preparando = false,
  etapaPreparo = null,
  viewId = 'render',
  deps,
  ref,
}: RenderStageProps): ReactElement {
  const { t } = useT();
  // r05: opção da ficha — com ela ligada, o palco reserva a área nativa em vez de apresentar pixels.
  // O host pode responder que subiu o sidecar (sem janela nativa): então `renderNativo()` vira `false` e o canvas volta.
  const nativo = useSyncExternalStore(assinarRenderNativo, renderNativo, renderNativo);
  const [matDropHover, setMatDropHover] = useState(false);
  const palcoRef = useRef<HTMLElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const controladorRef = useRef<ControladorApresentacao | null>(null);
  const apresentadorRef = useRef<ApresentadorPrevia | null>(null);
  const entradaRef = useRef<EntradaCamera | null>(null);
  const loopRef = useRef<{ iniciar(): void; parar(): void } | null>(null);
  const resolucaoRef = useRef<ResolucaoQuadro | null>(null);
  const modoRef = useRef<RenderNavMode>(hud.modo);
  const ocultaRef = useRef(false);
  const sessaoRef = useRef(sessao);
  const hudRef = useRef(hud);
  const acoesRef = useRef(acoes);
  const previaRef = useRef(previa);
  const depsRef = useRef(deps);
  const capacidadesRef = useRef(capacidades);
  const ativaRef = useRef(ativa);
  const ceuRef = useRef(ceu);
  sessaoRef.current = sessao;
  hudRef.current = hud;
  acoesRef.current = acoes;
  previaRef.current = previa;
  depsRef.current = deps;
  capacidadesRef.current = capacidades;
  ativaRef.current = ativa;
  ceuRef.current = ceu;
  // r14/FP-12: o que o conta-gotas e o "soltar material" do modo nativo leem na hora do evento.
  const gestosPalcoRef = useRef({ eyedropperActive, onPickPixel, onDropMaterial, preparando });
  gestosPalcoRef.current = { eyedropperActive, onPickPixel, onDropMaterial, preparando };

  // 0.2.8: com a captura da imagem final em andamento só a faixa de progresso conta o avanço (sem o contador de amostras da prévia).
  const capturaFinalAtiva = captura !== null && captura.kind !== 'video';
  const [fps, setFps] = useState(0);
  // W33a: buffer de exibição = área real do palco × DPR, limitado a 1920×1080. O palco adota a
  // resolução do quadro (base ou meia) no apresentador; este tamanho é o alvo de apresentação.
  const [exibicao, setExibicao] = useState<ResolucaoQuadro>({ largura: capacidades.largura, altura: capacidades.altura });
  const [velocidade, setVelocidade] = useState<number | null>(null);
  const [modo, setModo] = useState<RenderNavMode>(hud.modo);
  const [resolucaoQuadro, setResolucaoQuadro] = useState<ResolucaoQuadro | null>(null);
  const [canalEfetivo, setCanalEfetivo] = useState<PreviewChannel>(capacidades.previa);
  const [dicasVisiveis, setDicasVisiveis] = useState(hud.dicasVisiveis ?? true);
  const [apresentadorAusente, setApresentadorAusente] = useState(false);
  // r12/FP-05/FP-07: o estado real da prévia nativa mora no store (`nativo`, espelho transitório de
  // `render:state`/`render:stats`). O hook é a assinatura (re-render quando o host fala); o valor é
  // lido por `getState()` no render — no `renderToStaticMarkup` de teste o snapshot de servidor do
  // zustand é o estado inicial, que escondia o que o host disse.
  useRenderView((s) => s.nativo);
  const nativoDados = useRenderView.getState().nativo;
  const nivelPrevia = useRenderView((s) => s.panelSession.preview);
  // W16c: aviso curto do ajuste de céu e cursor de arrasto horizontal enquanto o gesto está ativo.
  const [avisoCeu, setAvisoCeu] = useState<string | null>(null);
  // Ficha render-estabilidade: aviso traduzido da perda/restauro/fallback do contexto WebGL.
  const [avisoPrevia, setAvisoPrevia] = useState<
    'rv_preview_gpu_lost' | 'rv_preview_gpu_restored' | 'rv_preview_gpu_fallback' | null
  >(null);
  const [ceuAtivo, setCeuAtivo] = useState<TipoCeu | null>(null);
  // M4 (UI §5.1): em repouso (6 s sem atividade) as linhas 2–3 somem; qualquer gesto as traz de volta.
  const [repouso, setRepouso] = useState(false);

  const ganchos = useMemo(
    () =>
      criarGanchosStage(sessao, {
        ...(deps?.montarEntrada ? { montarEntrada: deps.montarEntrada } : {}),
        apresentarQuadro: (quadro) => controladorRef.current?.apresentar(quadro),
      }),
    [sessao, deps?.montarEntrada],
  );
  useImperativeHandle(ref, () => ganchos, [ganchos]);

  // r05: o retângulo da área reservada vai ao host (render nativo) — injetável em teste.
  // r09: o mesmo retângulo é a origem da conversão do `render:input` (o payload chega relativo à área).
  const rectNativoRef = useRef<ViewportRect | null>(null);
  const areaRef = useRef<HTMLDivElement | null>(null);
  const aoMudarRetanguloNativo = useMemo(() => {
    const enviar = criarEnvioRetanguloPalco(deps?.enviarRetangulo ?? enviarViewportRect);
    return (rect: ViewportRect) => {
      rectNativoRef.current = rect;
      enviar(rect);
    };
  }, [deps?.enviarRetangulo]);

  // W33a: a área real do palco (× DPR, limitada a 1920×1080) define o buffer de exibição **antes**
  // do primeiro quadro. Depois dele o apresentador adota a resolução do quadro (1,0 ou 0,5) e o CSS
  // escala; redimensionar o canvas aqui o limparia até a próxima mudança de cena (a prévia só
  // publica quando algo muda), então a medida só é aplicada enquanto nada foi desenhado.
  useEffect(() => {
    if (typeof window === 'undefined' || typeof ResizeObserver !== 'function') return;
    const elemento = palcoRef.current;
    if (!elemento) return;
    const medir = (): void => {
      if (resolucaoRef.current) return;
      const rect = elemento.getBoundingClientRect();
      const tamanho = tamanhoDaExibicao(rect.width, rect.height, window.devicePixelRatio || 1);
      if (!tamanho) return;
      setExibicao((anterior) =>
        anterior.largura === tamanho.largura && anterior.altura === tamanho.altura ? anterior : tamanho,
      );
    };
    medir();
    const observador = new ResizeObserver(medir);
    observador.observe(elemento);
    window.addEventListener('resize', medir);
    return () => {
      observador.disconnect();
      window.removeEventListener('resize', medir);
    };
  }, []);

  // Apresentação: abre o canal uma vez por sessão; redimensionar o canvas não recria o canal.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const depsAtuais = depsRef.current;
    const dimensoes = capacidadesRef.current;
    const criar = (): ApresentadorPrevia | null => {
      if (depsAtuais?.criarApresentador) return depsAtuais.criarApresentador(canvas as unknown as CanvasDesenho);
      return criarApresentadorPrevia(canvas, {
        aoPerdaContexto: (estado) => {
          if (estado === 'perdido') setAvisoPrevia('rv_preview_gpu_lost');
          else if (estado === 'restaurado') setAvisoPrevia('rv_preview_gpu_restored');
          else setAvisoPrevia('rv_preview_gpu_fallback');
        },
      });
    };
    const apresentador = apresentadorParaStage(dimensoes, criar);
    if (!apresentador) {
      setApresentadorAusente(true);
      return;
    }
    apresentadorRef.current = apresentador;
    setApresentadorAusente(false);

    const fonte = previaRef.current;
    const comum = {
      apresentador,
      sessao: sessaoRef.current,
      aoFps: (valor: number) => {
        setFps((anterior) => (Math.abs(anterior - valor) < 0.5 ? anterior : valor));
        const base = entradaRef.current?.velocidadeBase();
        const emMovimento = entradaRef.current?.modo() !== 'orbit';
        setVelocidade((anterior) => {
          if (!emMovimento) return anterior === null ? anterior : null;
          return typeof base === 'number' && Number.isFinite(base) && base !== anterior ? base : anterior;
        });
      },
      aoCanal: (canal: PreviewChannel, motivo: string | null) => {
        setCanalEfetivo(canal);
        fonte?.aoMudancaCanal?.(canal, motivo);
      },
      aoQuadroDesenhado: (quadro: QuadroPrevia) => {
        const atual = resolucaoRef.current;
        if (atual && atual.largura === quadro.width && atual.altura === quadro.height) return;
        const proxima = { largura: quadro.width, altura: quadro.height };
        resolucaoRef.current = proxima;
        setResolucaoQuadro(proxima);
      },
      ...(depsAtuais?.agora ? { agora: depsAtuais.agora } : {}),
    };

    const controlador =
      dimensoes.perfil === 'web'
        ? criarApresentacaoWeb({ canvas: canvas as unknown as CanvasDesenho, webgpu: dimensoes.webgpu, ...comum })
        : criarApresentacaoDesktop({
            canal: dimensoes.previa,
            nomeShm: fonte?.nomeShm ?? null,
            largura: dimensoes.largura,
            altura: dimensoes.altura,
            viewId,
            ...(fonte?.quadroPrevia ? { quadroPrevia: fonte.quadroPrevia } : {}),
            ...(fonte?.assinarBinario ? { assinarBinario: fonte.assinarBinario } : {}),
            ...comum,
          });

    if (!controlador) {
      setApresentadorAusente(true);
      apresentador.destruir();
      return;
    }
    controladorRef.current = controlador;
    controlador.iniciar();
    return () => {
      controlador.parar();
      controladorRef.current = null;
      apresentadorRef.current = null;
      apresentador.destruir();
    };
  }, [
    sessao,
    capacidades.perfil,
    capacidades.previa,
    capacidades.webgpu,
    capacidades.largura,
    capacidades.altura,
    viewId,
    // M2: sem o nome do segmento o canal cai em `ws` e não volta quando o nome aparece.
    previa?.nomeShm,
    // O host caiu no sidecar depois do palco montar: o canvas aparece agora e precisa do apresentador.
    nativo,
  ]);

  // Buffer de exibição: enquanto nada foi apresentado, a área real do palco manda; depois o
  // apresentador adota a resolução do quadro (W33a) e o CSS escala. Nunca recriar o canal aqui.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (resolucaoRef.current) return;
    if (canvas.width !== exibicao.largura) canvas.width = exibicao.largura;
    if (canvas.height !== exibicao.altura) canvas.height = exibicao.altura;
    apresentadorRef.current?.redimensionar(exibicao.largura, exibicao.altura);
  }, [exibicao.largura, exibicao.altura]);

  // Pausa automática por aba oculta: para o polling e retoma sem recriar o canal.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const efeitos: EfeitosVisibilidade = {
      pausar: () => controladorRef.current?.pausar(),
      retomar: () => controladorRef.current?.retomar(),
      abaOculta: () => sessaoRef.current.abaOculta?.(),
      abaVisivel: () => sessaoRef.current.abaVisivel?.(),
    };
    const aoMudar = (): void => {
      const oculta = document.visibilityState === 'hidden';
      ocultaRef.current = oculta;
      aplicarVisibilidade(oculta, hudRef.current.pausado === true, efeitos);
      if (oculta) sessaoRef.current.pausarPreviaGpu?.();
      else if (typeof document.hasFocus !== 'function' || document.hasFocus()) sessaoRef.current.retomarPreviaGpu?.();
    };
    const aoDesfocar = (): void => {
      controladorRef.current?.pausar();
      sessaoRef.current.pausarPreviaGpu?.();
    };
    const aoFocar = (): void => {
      sessaoRef.current.retomarPreviaGpu?.();
      if (!ocultaRef.current && ativaRef.current && !hudRef.current.pausado) {
        controladorRef.current?.retomar();
      }
    };
    document.addEventListener('visibilitychange', aoMudar);
    const w = typeof window !== 'undefined' ? window : null;
    w?.addEventListener('blur', aoDesfocar);
    w?.addEventListener('focus', aoFocar);
    // Montagem já com a aba oculta ou janela sem foco não pode deixar a GPU trabalhando.
    if (document.visibilityState === 'hidden') {
      ocultaRef.current = true;
      aplicarVisibilidade(true, hudRef.current.pausado === true, efeitos);
      sessaoRef.current.pausarPreviaGpu?.();
    } else if (typeof document.hasFocus === 'function' && !document.hasFocus()) {
      aoDesfocar();
    }
    return () => {
      document.removeEventListener('visibilitychange', aoMudar);
      w?.removeEventListener('blur', aoDesfocar);
      w?.removeEventListener('focus', aoFocar);
    };
  }, []);

  // Repouso do HUD: 6 s sem gesto escondem as dicas; a linha de estado continua (`UI §5.1`).
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let ultimoAcordar = 0;
    const acordar = (): void => {
      // R5: `pointermove` chega a 60–120 Hz; rearmar o timer a cada evento é churn desnecessário.
      const agora = Date.now();
      if (agora - ultimoAcordar < 250) return;
      ultimoAcordar = agora;
      setRepouso(false);
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => setRepouso(true), 6_000);
    };
    acordar();
    const eventos: Array<keyof WindowEventMap> = ['pointermove', 'pointerdown', 'keydown', 'wheel'];
    for (const evento of eventos) window.addEventListener(evento, acordar, { passive: true });
    return () => {
      if (timer !== null) clearTimeout(timer);
      for (const evento of eventos) window.removeEventListener(evento, acordar);
    };
  }, []);

  // A2 (F1.14): o sidecar reiniciou/reconectou → a fonte abre uma geração nova e aceita `frameId` menor.
  useEffect(() => {
    if (capacidades.perfil !== 'desktop') return;
    const supervisor = supervisorDaView(viewId);
    let jaPronta = supervisor.estado().fase === 'pronta';
    return supervisor.aoMudar((estado) => {
      if (estado.fase === 'pronta') {
        if (jaPronta) controladorRef.current?.reiniciarFonte();
        jaPronta = true;
      } else if (estado.fase === 'falha' || estado.fase === 'parada') {
        jaPronta = false;
      }
    });
  }, [capacidades.perfil, viewId]);

  // Botão/HUD de pausa e aba ativa: espelha o estado da sessão no polling.
  useEffect(() => {
    const controlador = controladorRef.current;
    if (!controlador) return;
    if (!ativa || hud.pausado) controlador.pausar();
    else if (!ocultaRef.current) controlador.retomar();
  }, [hud.pausado, sessao, ativa]);

  useEffect(() => {
    setModo(hud.modo);
  }, [hud.modo]);

  useEffect(() => {
    setDicasVisiveis(hud.dicasVisiveis ?? true);
  }, [hud.dicasVisiveis]);

  // Câmera: entrada de órbita/voo no canvas; o canvas só captura teclas quando focado.
  // r09: no modo nativo não há canvas — a entrada monta no div da área reservada e o ponteiro
  // chega por `render:input` (ponte abaixo), pelos mesmos handlers.
  useEffect(() => {
    const alvoEntrada: HTMLElement | null = nativo ? areaRef.current : canvasRef.current;
    if (!alvoEntrada || typeof window === 'undefined') return;
    const requisitarQuadro = (window as Window).requestAnimationFrame?.bind(window);
    const cancelarQuadro = (window as Window).cancelAnimationFrame?.bind(window);

    const acoesEntrada: AcoesEntradaCamera = {
      camera: () => sessaoRef.current.cameraAtual(),
      modo: () => modoRef.current,
      cameraInicial: () => sessaoRef.current.cameraInicialDaSessao(),
      caixa: () => sessaoRef.current.caixaDaCenaAtual(),
      aoCamera: (camera) => {
        if (MEDICAO_ATIVA) sonda.atual?.mudouCamera();
        ganchos.definirCamera(camera);
      },
      aoModo: (novo) => {
        modoRef.current = novo;
        setModo(novo);
        sessaoRef.current.definirModo(novo);
        if (novo !== 'orbit') loopRef.current?.iniciar();
        else loopRef.current?.parar();
      },
      aoPausar: () => {
        if (acoesRef.current?.aoPausar) acoesRef.current.aoPausar();
        else hudRef.current.onPausar?.();
      },
      aoGaleria: () => {
        if (acoesRef.current?.aoGaleria) acoesRef.current.aoGaleria();
        else hudRef.current.onGaleria?.();
      },
      aoCapturar: () => {
        if (acoesRef.current?.aoCapturar) acoesRef.current.aoCapturar();
        else hudRef.current.onCapturar?.();
      },
      aoAjuda: () => {
        if (acoesRef.current?.aoAjuda) acoesRef.current.aoAjuda();
        else setDicasVisiveis((visivel) => !visivel);
      },
      aoEscapar: () => acoesRef.current?.aoEscapar?.(),
      cena: () => sessaoRef.current.cenaAtual?.() ?? null,
      aoSalvarVista: (slot) => acoesRef.current?.salvarVista?.(slot),
      vistaSalva: (slot) => acoesRef.current?.lerVista?.(slot) ?? null,
      aoAtividade: () => loopRef.current?.iniciar(),
      ...(ceuRef.current
        ? {
            aoCeu: (fase: FaseCeu, tipo: TipoCeu, px: number) => {
              const acoesCeu = ceuRef.current;
              if (!acoesCeu) return;
              if (fase === 'inicio') {
                setCeuAtivo(tipo);
                setAvisoCeu(acoesCeu.iniciar(tipo));
                return;
              }
              if (fase === 'arrasto') {
                setAvisoCeu(acoesCeu.ajustar(tipo, px));
                return;
              }
              acoesCeu.encerrar(tipo, px);
              setAvisoCeu(null);
              setCeuAtivo(null);
            },
          }
        : {}),
    };

    const entrada = ganchos.montarEntradaCamera(alvoEntrada as unknown as AlvoCamera, window as unknown as JanelaCamera, acoesEntrada, modoRef.current);
    entradaRef.current = entrada;
    entrada.definirLarguraViewport(capacidadesRef.current.largura);
    entrada.definirAlturaViewport(capacidadesRef.current.altura);
    if (ativaRef.current && typeof document !== 'undefined' && document.activeElement !== alvoEntrada && !emCampoEditavel(document.activeElement)) {
      alvoEntrada.focus();
    }

    let quadro = 0;
    let rodando = false;
    const relogio = (): number =>
      typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
    let anterior = relogio();
    const passo = (agora: number): void => {
      const dt = Math.max(0, Math.min(50, agora - anterior));
      anterior = agora;
      const entradaAtual = entradaRef.current;
      const continua = entradaAtual?.aoQuadro(dt) ?? false;
      // O livre mantém o rAF só enquanto há tecla/inércia; a órbita legada retorna cedo e para (B2).
      if (!requisitarQuadro || !continua) {
        rodando = false;
        quadro = 0;
        return;
      }
      quadro = requisitarQuadro(passo);
    };
    const iniciar = (): void => {
      if (rodando || !requisitarQuadro) return;
      rodando = true;
      anterior = relogio();
      quadro = requisitarQuadro(passo);
    };
    const parar = (): void => {
      rodando = false;
      if (quadro !== 0 && cancelarQuadro) cancelarQuadro(quadro);
      quadro = 0;
    };
    loopRef.current = { iniciar, parar };
    if (modoRef.current !== 'orbit') iniciar();

    return () => {
      parar();
      loopRef.current = null;
      entrada.desmontar();
      entradaRef.current = null;
      entrada.soltarTudo();
    };
  }, [sessao, ganchos, nativo]);

  // r09: ponte dos eventos da prévia nativa — state/stats vão ao store (`nativo`, r12/FP-05), que a
  // área e a barra leem; `render:input` cai na entrada de câmera (retângulo atual como origem).
  // Fora do modo nativo, nada.
  useEffect(() => {
    if (!nativo || typeof window === 'undefined') return undefined;
    const cancelar = criarPonteEventosNativos(
      {
        entrada: () => entradaRef.current,
        retangulo: () => rectNativoRef.current,
        ...alvoQuadroNativo(() => sessaoRef.current),
        // r14/FP-12: o que o `onPointerDownCapture` do canvas faz — preparando engole o clique e o
        // conta-gotas troca o clique esquerdo pelo ponto normalizado na área.
        interceptar: (input, area) => {
          if (input.kind !== 'down') return false;
          const g = gestosPalcoRef.current;
          if (g.preparando) return true;
          if (!g.eyedropperActive || !g.onPickPixel || input.button !== 0) return false;
          const ponto = normalizarPontoNaArea(input, area);
          if (ponto) g.onPickPixel(ponto.nx, ponto.ny);
          return ponto !== null;
        },
        aoEstado: (estado, amostras, alvo) => {
          const anterior = useRenderView.getState().nativo.estado;
          if (anterior && anterior.mode === estado && anterior.samples === amostras && anterior.targetSamples === alvo) return;
          definirNativo({ estado: { mode: estado, samples: amostras, targetSamples: alvo } });
        },
        aoStats: (stats) => {
          // Só re-renderiza o que muda a vista: o host tique a tique manda fps/ms com ruído de
          // décimo; ±0,5 nos dois e igualdade exata nos demais campos seguram o churn.
          const anterior = useRenderView.getState().nativo.stats;
          const mudou =
            !anterior ||
            Math.abs(anterior.fps - stats.fps) >= 0.5 ||
            Math.abs(anterior.frameMs - stats.frameMs) >= 0.5 ||
            anterior.gpuMs !== stats.gpuMs ||
            anterior.renderScale !== stats.renderScale ||
            anterior.width !== stats.width ||
            anterior.height !== stats.height;
          if (mudou) definirNativo({ stats });
          // O buffer real da prévia nativa é o que o raycast converte (substitui o do sidecar).
          entradaRef.current?.definirLarguraViewport(stats.width);
          entradaRef.current?.definirAlturaViewport(stats.height);
        },
      },
      deps?.assinarEventos ?? assinarEventosNativos,
    );
    return () => {
      cancelar();
      // r12/FP-05: desmontada a ponte, o espelho transitório volta a `null` (nada persiste).
      limparNativo();
    };
  }, [nativo, deps?.assinarEventos]);

  // r14/FP-12: o arrastar HTML5 do painel não chega à janela nativa; o `dragend` pergunta ao host se o
  // ponteiro está sobre a imagem e então solta o material ali (mesmo `onDropMaterial` do canvas).
  useEffect(() => {
    if (!nativo || typeof document === 'undefined') return undefined;
    return ligarSoltarMaterialNativo({
      documento: document as unknown as Parameters<typeof ligarSoltarMaterialNativo>[0]['documento'],
      consultar: deps?.consultarPonteiro ?? criarConsultaPonteiro(),
      area: () => rectNativoRef.current,
      aoSoltar: (id, ponto) => gestosPalcoRef.current.onDropMaterial?.(id, ponto.nx, ponto.ny),
    });
  }, [nativo, deps?.consultarPonteiro]);

  useEffect(() => {
    modoRef.current = hud.modo;
    entradaRef.current?.definirModo(hud.modo);
    // M9: a faixa também muda o modo direto na casca; leva à sessão para o snapshot (e o F5) não
    // voltarem ao valor antigo na próxima notificação.
    sessaoRef.current.definirModo(hud.modo);
    if (hud.modo !== 'orbit') loopRef.current?.iniciar();
    else loopRef.current?.parar();
  }, [hud.modo]);

  // W28-C1: raycast em pixels do buffer (o canvas é só escalado pelo CSS).
  useEffect(() => {
    entradaRef.current?.definirLarguraViewport(capacidades.largura);
    entradaRef.current?.definirAlturaViewport(capacidades.altura);
  }, [capacidades.largura, capacidades.altura]);

  // r12/FP-07: no nativo, resolução e fps da linha de estado vêm de `render:stats` (o buffer real
  // da prévia); fora dele, o quadro apresentado (W28-C1) e as capacidades (as mesmas da r09).
  const resolucaoNativa = nativo && nativoDados.stats ? { largura: nativoDados.stats.width, altura: nativoDados.stats.height } : null;
  const larguraHud = resolucaoNativa?.largura ?? resolucaoQuadro?.largura ?? capacidades.largura;
  const alturaHud = resolucaoNativa?.altura ?? resolucaoQuadro?.altura ?? capacidades.altura;
  const backendHud: RenderHudBackend = apresentadorAusente ? 'indisponivel' : hud.backend;
  const onPausar = hud.onPausar ?? acoes?.aoPausar;
  const onGaleria = hud.onGaleria ?? acoes?.aoGaleria;
  const onCapturar = hud.onCapturar ?? acoes?.aoCapturar;

  const normCoords = (clientX: number, clientY: number): { nx: number; ny: number } | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (!(rect.width > 0) || !(rect.height > 0)) return null;
    return {
      nx: Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)),
      ny: Math.min(1, Math.max(0, (clientY - rect.top) / rect.height)),
    };
  };

  return (
    <section
      ref={palcoRef}
      className="rv-stage"
      aria-label={hud.textos?.palco ?? t('rv_aria_stage')}
      data-perfil={capacidades.perfil}
      data-previa={capacidades.previa}
      data-canal={canalEfetivo}
      data-webgpu={capacidades.webgpu === undefined ? undefined : String(capacidades.webgpu)}
      data-motivo-previa={capacidades.motivoPrevia ?? undefined}
      data-ceu={ceuAtivo ?? undefined}
      data-eyedropper={eyedropperActive ? 'true' : undefined}
      data-mat-drop={matDropHover ? 'true' : undefined}
      data-preparing={preparando ? 'true' : undefined}
      data-render-nativo={nativo ? 'true' : undefined}
      onDragOver={(e) => {
        if (!onDropMaterial) return;
        const types = e.dataTransfer?.types;
        if (types && (types.includes('application/x-hestia-material') || types.includes('text/plain'))) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
          if (!matDropHover) setMatDropHover(true);
        }
      }}
      onDragLeave={() => {
        if (matDropHover) setMatDropHover(false);
      }}
      onDrop={(e) => {
        if (!onDropMaterial) return;
        const id =
          e.dataTransfer?.getData('application/x-hestia-material') ||
          e.dataTransfer?.getData('text/plain');
        setMatDropHover(false);
        if (!id) return;
        const coords = normCoords(e.clientX, e.clientY);
        if (!coords) return;
        e.preventDefault();
        onDropMaterial(id, coords.nx, coords.ny);
      }}
    >
      {nativo ? (
        // r05/r12: a web reserva a área; o wgpu desenha por baixo, na superfície da janela. O estado
        // do acumulado e as medidas chegam de `render:state`/`render:stats` ao store (FP-05) e a área
        // os lê aqui; o ponteiro da imagem é a ponte acima, montada neste div.
        <AreaRenderNativa
          estado={nativoDados.estado?.mode ?? 'interactive'}
          amostras={nativoDados.estado?.samples ?? 0}
          amostrasAlvo={nativoDados.estado?.targetSamples ?? 0}
          ocultarAmostras={capturaFinalAtiva}
          fps={nativoDados.stats?.fps ?? 0}
          aoMudarRetangulo={aoMudarRetanguloNativo}
          refDaArea={(elemento) => {
            areaRef.current = elemento;
          }}
        />
      ) : (
        <canvas
          ref={canvasRef}
          className="rv-canvas"
          width={exibicao.largura}
          height={exibicao.altura}
          tabIndex={0}
          aria-label={hud.textos?.canvas ?? t('rv_aria_canvas')}
          onPointerDownCapture={(e) => {
            if (preparando) {
              e.preventDefault();
              e.stopPropagation();
              return;
            }
            if (!eyedropperActive || !onPickPixel || e.button !== 0) return;
            const coords = normCoords(e.clientX, e.clientY);
            if (!coords) return;
            e.preventDefault();
            e.stopPropagation();
            onPickPixel(coords.nx, coords.ny);
          }}
        />
      )}
      {preparando ? <RenderPrepareOverlay step={etapaPreparo} /> : null}
      {cameraPath && cameraPath.keyframes.length > 0 ? (
        <CameraPathOverlay
          keyframes={cameraPath.keyframes}
          selectedKeyframeId={cameraPath.selectedKeyframeId}
          cameraAtual={() => sessaoRef.current.cameraAtual()}
          width={larguraHud}
          height={alturaHud}
          onSelectKeyframe={cameraPath.onSelectKeyframe}
          onJumpToKeyframe={cameraPath.onJumpToKeyframe}
          onMoveKeyframePosition={cameraPath.onMoveKeyframePosition}
        />
      ) : null}
      {captura ? (
        <CaptureProgressBar
          captura={captura}
          onCancel={acoes?.aoCancelarCaptura ?? (() => undefined)}
          onStopAndSave={acoes?.aoPararSalvar ?? (() => undefined)}
          onPauseVideo={acoes?.aoPausarVideo}
          onResumeVideo={acoes?.aoRetomarVideo}
        />
      ) : null}
      {avisoCeu ? (
        <span className="rv-ceu-hint" role="status" aria-live="polite">
          {avisoCeu}
        </span>
      ) : null}
      {avisoPrevia ? (
        <span className="rv-ceu-hint" role="status" aria-live="polite">
          {t(avisoPrevia)}
        </span>
      ) : null}
      {/* Chip de orientação (M4): norte do projeto; o repouso de 6 s esconde só as dicas.
          r12/FP-09: marcador de oclusor — sobre a área, o compositor recorta atrás dele. */}
      <span className="rv-chip" data-sobre-render="" aria-label={hud.textos?.norte ?? t('rv_aria_north')} title={hud.textos?.norte ?? t('rv_aria_north')}>
        N
      </span>
      {/* W17a: cartão de dicas do modo Render (botão "i" no canto superior esquerdo). */}
      <DicasRender />
      {MEDICAO_ATIVA ? <PainelMedicao canvas={canvasRef} sessao={sessaoRef} /> : null}
      {nativo ? (
        // r12/FP-08: no nativo não há `.rv-hud` sobre a área — botões e indicadores (estado,
        // amostras, fps, ms, escala, nível) vivem na barra, abaixo do retângulo reservado.
        <BarraPalcoNativa
          estado={nativoDados.estado ? nativoDados.estado.mode : null}
          amostras={nativoDados.estado?.samples ?? 0}
          amostrasAlvo={nativoDados.estado?.targetSamples ?? 0}
          ocultarAmostras={capturaFinalAtiva}
          desempenho={{
            fps: nativoDados.stats?.fps ?? 0,
            frameMs: nativoDados.stats?.frameMs ?? null,
            gpuMs: nativoDados.stats?.gpuMs ?? null,
            renderScale: nativoDados.stats?.renderScale ?? null,
          }}
          nivel={nivelPrevia}
          pausado={hud.pausado === true}
          {...(onPausar ? { onPausar } : {})}
          {...(onGaleria ? { onGaleria } : {})}
          {...(onCapturar ? { onCapturar } : {})}
          {...(hud.capturaBloqueada ? { capturaBloqueada: hud.capturaBloqueada } : {})}
        />
      ) : (
        <RenderHud
          {...hud}
          modo={modo}
          fps={fps}
          largura={larguraHud}
          altura={alturaHud}
          backend={backendHud}
          dicasVisiveis={dicasVisiveis && !repouso}
          velocidade={modo !== 'orbit' ? velocidade ?? hud.velocidade ?? null : null}
          {...(onPausar ? { onPausar } : {})}
          {...(onGaleria ? { onGaleria } : {})}
          {...(onCapturar ? { onCapturar } : {})}
        />
      )}
    </section>
  );
}
