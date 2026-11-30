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
 */

import { useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactElement, type Ref } from 'react';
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
import { RenderHud, type RenderHudBackend, type RenderHudProps } from './RenderHud.tsx';
import { RenderPrepareOverlay } from './RenderPrepareOverlay.tsx';
import { CaptureProgressBar, type CaptureProgressState } from './CaptureProgressBar.tsx';
import { CameraPathOverlay } from './CameraPathOverlay.tsx';
import type { KeyframeVideo, Vec3 } from '../../render/video/interpolacao.ts';
import { DicasRender } from './dicas/DicasRender.tsx';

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
  // W16c: aviso curto do ajuste de céu e cursor de arrasto horizontal enquanto o gesto está ativo.
  const [avisoCeu, setAvisoCeu] = useState<string | null>(null);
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
    const criar = (): ApresentadorPrevia | null =>
      depsAtuais?.criarApresentador?.(canvas as unknown as CanvasDesenho) ?? criarApresentadorPrevia(canvas);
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
    };
    document.addEventListener('visibilitychange', aoMudar);
    // Montagem já com a aba oculta não pode deixar o polling rodando.
    if (document.visibilityState === 'hidden') {
      ocultaRef.current = true;
      aplicarVisibilidade(true, hudRef.current.pausado === true, efeitos);
    }
    return () => document.removeEventListener('visibilitychange', aoMudar);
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
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof window === 'undefined') return;
    const requisitarQuadro = (window as Window).requestAnimationFrame?.bind(window);
    const cancelarQuadro = (window as Window).cancelAnimationFrame?.bind(window);

    const acoesEntrada: AcoesEntradaCamera = {
      camera: () => sessaoRef.current.cameraAtual(),
      modo: () => modoRef.current,
      cameraInicial: () => sessaoRef.current.cameraInicialDaSessao(),
      caixa: () => sessaoRef.current.caixaDaCenaAtual(),
      aoCamera: (camera) => ganchos.definirCamera(camera),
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

    const entrada = ganchos.montarEntradaCamera(canvas as unknown as AlvoCamera, window as unknown as JanelaCamera, acoesEntrada, modoRef.current);
    entradaRef.current = entrada;
    entrada.definirLarguraViewport(capacidadesRef.current.largura);
    entrada.definirAlturaViewport(capacidadesRef.current.altura);
    if (ativaRef.current && typeof document !== 'undefined' && document.activeElement !== canvas && !emCampoEditavel(document.activeElement)) {
      canvas.focus();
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
  }, [sessao, ganchos]);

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

  const larguraHud = resolucaoQuadro?.largura ?? capacidades.largura;
  const alturaHud = resolucaoQuadro?.altura ?? capacidades.altura;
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
      {/* Chip de orientação (M4): norte do projeto; o repouso de 6 s esconde só as dicas. */}
      <span className="rv-chip" aria-label={hud.textos?.norte ?? t('rv_aria_north')} title={hud.textos?.norte ?? t('rv_aria_north')}>
        N
      </span>
      {/* W17a: cartão de dicas do modo Render (botão "i" no canto superior esquerdo). */}
      <DicasRender />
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
    </section>
  );
}
