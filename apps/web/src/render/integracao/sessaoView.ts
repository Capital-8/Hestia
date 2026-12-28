/* eslint-disable max-lines -- ciclo de vida da sessão (abrir/fechar, assinaturas, captura e pré-aquecimento) num único dono; helpers puros já saíram para `sessaoViewTipos`/`capturaPasta`. */
/**
 * Integração da view Render com a `RenderSession` (F1.13/F1.14; `FLUXO §3.1`, `UI §5`).
 *
 * Liga o que faltava no palco: abre a sessão quando a aba entra (supervisor → `hello`/`welcome` →
 * snapshot/settings/câmera → primeiro frame), espelha o snapshot na casca (`editor/renderView.ts`) e
 * devolve as capacidades reais (`previa`, buffer, features, WebGPU) ao `RenderStage`. Fechar a aba
 * manda `bye`; abrir de novo reaproveita a câmera e o painel (A3, `sessionStorage`).
 *
 * Nada é redesenhado por frame: a câmera vai direto à sessão, e a casca só muda em transições de
 * estado (`assinar` da sessão), como manda o risco declarado da F1.12.
 */

import type { RenderCamera, SceneMaterial, SceneSnapshot, SceneTexture } from '@hestia/plugin-api';
import { ResolucaoCancelada } from '@hestia/engine/src/worker/protocolo.ts';
import { cleanRenderSettings, renderSettingsHash } from '@hestia/plugin-api';
import {
  DEFAULT_RENDER_VIDEO,
  RENDER_DESKTOP_LIMITS,
  RENDER_WEB_LIMITS,
  baseEntityIdDe,
  baseMaterialIdDe,
  classificarOrigemEntidade,
  renderOf,
  resolverSlotInstancia,
  type Material,
  type OrigemMaterialElemento,
  type Project,
  type ProjectRender,
  type RenderDeepPartial,
} from '@hestia/model';
import { paramsDeVento } from '@hestia/render';
import { t as traduzirI18n, useI18n } from '../../editor/i18n.ts';
import { editor } from '../../editor/controller.ts';
import { renderHabilitado } from '../../editor/recursos.ts';
import { useUi } from '../../editor/state.ts';
import { aoCarregarCatalogo } from '../../editor/texturasOnline.ts';
import { pastaDeRendersDoProjeto } from '../captura/pasta.ts';
import { vistasDoProjeto } from '../camera/vistas.ts';
import {
  duracaoTotalKeyframes,
  resolverKeyframesAtivos,
} from '../video/interpolacao.ts';
import {
  perfilDoHost,
  useRenderView,
  type RenderPerfil,
  type RenderViewActions,
} from '../../editor/renderView.ts';
import { lerCascaRender, guardarCascaRender, limparCascaRender } from '../../editor/renderViewSessao.ts';
import { cameraInicial } from '../camera/orbit.ts';
import { RenderSessionStore } from '../session/store.ts';
import type { RenderSessionSnapshot } from '../session/types.ts';
import {
  capturaDoSnapshot,
  chaveDaVisibilidadeTemporaria3D,
  janelaPadrao,
  assinarProjetoDoRender,
  mensagemDeFalhaDeCaptura,
  type JanelaEventos,
  type OpcoesIntegracao,
} from './sessaoViewTipos.ts';
import type { PastaSaidaPreparada } from '../session/storeBase.ts';
import type { RenderStagePrevia, RenderStageSessao } from '../../ui/render/RenderStage.tsx';
import { portaRenderDoDesktop } from '../portaTauri.ts';
import { IndicePickCena, pontoSobPonteiro } from '../camera/pick.ts';
import type { FilaEsferasMaterial } from '../materiais/filaEsferas.ts';
import { criarFilaDeEsferas } from './esferasDaView.ts';
import { expandirMateriaisParaScene, prepararTexturasDeMaterial } from '../materiais/paraSceneMaterial.ts';
import { supervisorDaView } from '../supervisor.ts';
import { relogioSessaoPadrao } from '../session/boot.ts';
import { esquecerSessaoPrimeiroFrame, esquecerUltimoQuadro } from '../present/controlador.ts';
import { AberturaQuente, projectIdDoProjeto, republicarComTexturas } from './aberturaQuente.ts';
import { gravarMetadadosDoResultado, resolverPastaCapturas } from './capturaSessao.ts';
import { concluirVideo } from './conclusaoVideo.ts';
import { mostrarFalhaDoRender } from './falhaDoRender.ts';
import { capturarComPasta } from './capturaPasta.ts';
import { backendDaCasca, capacidadesDaSessao, motivoSessaoIndisponivel, previaDaSessao } from './capacidadesView.ts';
import { cenaEnviavel } from './cenaEnviavel.ts';
import { criarAcoesDaSessao } from './acoesSessao.ts';
import { criarDiagDeSessao, diag } from './diagRender.ts';
import { LimitadorDeEnvio } from './limitadorEnvio.ts';
import {
  contarCenaEnviada,
  contarPreviaCoalescida,
  contarPreviaEnviada,
  contarSettingsEnviado,
  registrarFimCaptura,
  registrarPreparoRender,
} from './metricasRender.ts';
import { cancelarCenaEmVoo, cenaEmWorkerDisponivel, estadoDaVistaDeRender, formatosDaCaptura, montarCenaDoProjeto, montarCenaDoProjetoAsync, montarSettingsComPatch, montarSettingsDoProjeto, rascunhoDeCaptura } from './cenaHost.ts';
import { tentarAtualizarCenaIncremental } from './edicaoIncremental.ts';
import { announcedFormats } from '../../ui/render/panel/limits.ts';
import type { FasePreAquecimento } from './preAquecimento.ts';

const INTERVALO_CENA_MS = 400;

// As projeções casca/palco ficam em `capacidadesView.ts` (limite de linhas); seguem exportadas daqui para quem já importa.
export { backendDaCasca, capacidadesDaSessao, capacidadesDoStage, deveAbrirSessaoDaView, motivoSessaoIndisponivel } from './capacidadesView.ts';
export type { JanelaEventos, OpcoesIntegracao } from './sessaoViewTipos.ts';

export interface PickMaterialResultado {
  entityId: string;
  materialId: string | null;
  rawMaterialId?: string | null;
  origem: OrigemMaterialElemento;
  resolved: string | null;
}

/** Dono do ciclo abrir/fechar da view; uma instância por app (a câmera sobrevive ao fechar a aba). */
export class IntegracaoRenderView {
  private store: RenderSessionStore | null = null;
  private adaptador: RenderStageSessao | null = null;
  private assinatura: (() => void) | null = null;
  private assinaturaCasca: (() => void) | null = null;
  private assinaturaProjeto: (() => void) | null = null;
  private ultimoVentoEnviado: string | null = null;
  private assinaturaCatalogo: (() => void) | null = null;
  private assinaturaVista: (() => void) | null = null;
  private timerCena: ReturnType<typeof setTimeout> | null = null;
  private timerPersistencia: ReturnType<typeof setTimeout> | null = null;
  private ultimoDespachoCenaMs = -Infinity;
  private ultimoProjetoEnviado: Project | null = null;
  private ultimaCenaEnviada: SceneSnapshot | null = null;
  private revisao = 1;
  /**
   * Número da montagem de cena em curso. Sobe a cada montagem nova e ao fechar a view; a resposta do worker só vale se ainda
   * for o número dela. A `revisao` sozinha não basta: ela volta a 1 ao trocar de projeto e pode coincidir com a de um
   * pedido velho que ainda estava no worker.
   */
  private montagemId = 0;
  private abrirStorePendente: ((cena: SceneSnapshot) => void) | null = null;
  /** A4: geração do projeto da sessão aberta; mudou = o projeto anterior deixou de valer. */
  private geracaoDoProjeto = -1;
  private aberto = false;
  private jaAbriu = false;
  private capturaPendente = false;
  /** W71: um pedido de captura prepara a pasta no host; evita duplicar com duplo clique. */
  private capturaEmPreparo = false;
  /** Preparação de texturas em andamento: a captura espera por ela (sem isto sairia só com as cores dos materiais). */
  private texturasEmPreparo: Promise<void> | null = null;
  /** Cancelamento das texturas em preparo ao fechar/trocar cena. */
  private abortarTexturas: AbortController | null = null;
  /** W71: aba Render ativa? Usado para pausar a prévia que volta após cancelar um still. */
  private viewAtiva = true;
  private readonly prepararPastaSaida: (dir: string | null) => Promise<PastaSaidaPreparada | null>;
  /** W35b: último job cujo `.json` já foi gravado (evita reescrever a cada snapshot `done`). */
  private jobMetadadosGravado: string | null = null;
  private preparoInicioMs: number | null = null;
  private preparoEtapas: string[] = [];
  private cenaPreAquecidaNaAbertura = false;
  /** W10: sidecar/cena aquecidos no ocioso e cache da cena (abertura reaproveita em vez de pagar a `ModelScene`). */
  private readonly abertura: AberturaQuente;
  private readonly perfil: RenderPerfil;
  private readonly criarSessao: (perfil: RenderPerfil) => RenderSessionStore;
  /** W72: prévia do deslizador limitada a ~10 Hz na borda da sessão. */
  private readonly limitadorPrevia: LimitadorDeEnvio<RenderDeepPartial<ProjectRender>>;
  /** G-materiais-vivo: edição de material limitada a ~10 Hz sem remontar geometria. */
  private readonly limitadorMaterial: LimitadorDeEnvio<Material>;
  private readonly alvosMateriaisAoVivo = new Map<string, Set<string>>();
  private readonly indicePick = new IndicePickCena();
  private readonly esferas: FilaEsferasMaterial;
  private readonly intervaloCenaMs: number;
  private readonly intervaloPersistenciaMs: number;
  private readonly janela: JanelaEventos | null;
  private readonly sessaoInjetada: boolean;
  private readonly temWorkerWeb: boolean;
  private readonly aoPaginaSair = (): void => this.persistir();

  constructor(opcoes: OpcoesIntegracao = {}) {
    this.perfil = opcoes.perfil ?? perfilDoHost();
    // W71: a pasta de saída é criada pelo host antes de qualquer still (a do projeto, a escolhida
    // ou a padrão); sem a pasta, o sidecar recusava o job com `bad output` e o diálogo ficava preso.
    this.prepararPastaSaida = opcoes.prepararPastaSaida
      ?? ((dir) => portaRenderDoDesktop().prepararPastaSaida?.(dir) ?? Promise.resolve(null));
    this.criarSessao = opcoes.criarSessao ?? ((perfil) => new RenderSessionStore({
        ...opcoes.opcoesSessao,
        perfil,
        viewId: 'render',
        nomeShm: null,
        ...(perfil === 'desktop' ? {
          pastaSaidaPadrao: () => resolverPastaCapturas(),
          prepararPastaSaida: this.prepararPastaSaida,
        } : {}),
      }));
    this.intervaloCenaMs = opcoes.intervaloCenaMs ?? INTERVALO_CENA_MS;
    this.intervaloPersistenciaMs = opcoes.intervaloPersistenciaMs ?? 250;
    // W72: o limitador projeta o settings só quando o valor realmente vai sair (10 Hz no arraste);
    // o commit (`atualizarSettings`) descarta o pendente e manda o valor final na hora.
    this.limitadorPrevia = new LimitadorDeEnvio<RenderDeepPartial<ProjectRender>>(
      (patch) => this.aplicarPrevia(patch),
      opcoes.relogioPrevia,
    );
    this.limitadorMaterial = new LimitadorDeEnvio<Material>(
      (material) => this.enviarMateriaisRapido([material]),
      opcoes.relogioPrevia,
    );
    this.esferas = criarFilaDeEsferas(this.perfil, () => this.store);
    this.janela = opcoes.janela === undefined ? janelaPadrao() : opcoes.janela;
    this.sessaoInjetada = opcoes.criarSessao !== undefined;
    this.temWorkerWeb = opcoes.temWorkerWeb === true;
    this.abertura = new AberturaQuente({
      perfil: this.perfil,
      sessaoInjetada: this.sessaoInjetada,
      janela: this.janela,
      supervisor: () => supervisorDaView('render'),
      relogio: relogioSessaoPadrao,
      emDesktop: () => portaRenderDoDesktop().emDesktop(),
      viewAberta: () => this.aberto,
    });
  }

  /** Abre a sessão (idempotente). Chamado no efeito de montagem da view. */
  abrir(): void {
    this.ouFalhar(() => this.abrirSessao());
  }

  /** "Tentar de novo" depois de uma falha: fecha o que sobrou e abre do zero. */
  tentarDeNovo(): void {
    this.fechar();
    this.abrir();
    this.abaAtiva();
  }

  private ouFalhar(passo: () => void): void {
    try {
      passo();
    } catch (erro) {
      this.falhar(erro);
    }
  }

  /** Cena que não monta vira erro visível; a sessão fecha para a próxima abertura partir limpa. */
  private falhar(erro: unknown): void {
    this.fechar();
    this.abertura.esquecerCena();
    mostrarFalhaDoRender(erro);
  }

  private abrirSessao(): void {
    if (this.aberto) return;
    if (!this.sessaoInjetada) {
      const motivo = motivoSessaoIndisponivel(this.perfil, this.temWorkerWeb);
      if (motivo) {
        // M6/DV-73: sem worker F1.17 no web, `preparing` iria a timeout de 60 s com canvas escuro.
        useRenderView.setState({ state: 'error', backend: 'absent', message: `render no navegador exige o worker WebGPU (F1.17): ${motivo}` });
        return;
      }
    }
    // W10: o timer de ociosidade do pré-aquecimento não pode encerrar o sidecar com a aba aberta.
    this.abertura.aoAbrirView();
    // A4/b5: a aba pode ter ficado fechada enquanto o projeto era trocado; câmera e cena do
    // documento anterior não valem para este (a casca guardada é global).
    if (this.jaAbriu && editor.geracaoDoProjeto !== this.geracaoDoProjeto) {
      this.jaAbriu = false;
      this.revisao = 1;
      limparCascaRender();
    }
    this.geracaoDoProjeto = editor.geracaoDoProjeto;
    this.aberto = true;
    diag('view.abrir: begin');
    this.restaurarCasca();
    const casca = lerCascaRender();
    const store = this.store ?? this.criarSessao(this.perfil);
    this.store = store;
    // M9: a casca é dona da preferência de navegação; semeia a sessão antes do primeiro snapshot
    // para o `orbit` padrão não sobrescrever um `fly` restaurado do F5.
    store.definirModo(useRenderView.getState().navMode);
    const diagSessao = criarDiagDeSessao(this.janela);
    this.assinatura = store.assinar((snap) => (diagSessao(snap), this.espelhar(snap)));
    // B1: o painel/navegação não notificam a sessão; assina a casca e grava coalescida.
    this.assinaturaCasca = useRenderView.subscribe((s, antes) => {
      if (!this.aberto) return;
      if (
        s.navMode !== antes.navMode ||
        s.panel !== antes.panel ||
        s.panelSession !== antes.panelSession ||
        s.scenesStripOpen !== antes.scenesStripOpen
      ) {
        this.agendarPersistencia();
      }
    });
    this.janela?.addEventListener('pagehide', this.aoPaginaSair);
    this.janela?.addEventListener('beforeunload', this.aoPaginaSair);

    const camera = this.jaAbriu ? store.cameraAtual() : casca?.camera ?? undefined;
    let settings;
    try {
      settings = montarSettingsDoProjeto(editor.project, useRenderView.getState().panelSession);
    } catch (erro) {
      useRenderView.setState({ state: 'error', message: erro instanceof Error ? erro.message : String(erro) });
      return;
    }
    const preAquecida = this.abertura.cenaPreAquecida(editor.project);
    this.cenaPreAquecidaNaAbertura = preAquecida;
    this.preparoInicioMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.preparoEtapas = [];
    const opcoesCena = {
      camera: camera ?? cameraInicial(null),
      revision: this.revisao,
      projectId: projectIdDoProjeto(editor.project),
    };
    const projetoAbertura = editor.project;
    const chaveAbertura = this.abertura.chaveAtual();
    const temCache = this.abertura.cenaPreAquecida(projetoAbertura);
    this.ultimoVentoEnviado = JSON.stringify(paramsDeVento(projetoAbertura));
    this.assinaturaProjeto = assinarProjetoDoRender(
      editor.store,
      () => editor.project,
      () => this.agendarCena(),
      () => this.atualizarSettings(),
      (mats) => this.enviarMateriaisRapido(mats),
      (params) => this.enviarVento(params),
    );
    // W8: o catálogo pode chegar depois da abertura; quando chega, a cena é republicada com texturas.
    this.assinaturaCatalogo = aoCarregarCatalogo(() => this.agendarCena());
    // A5: ocultar/isolate/Reveal da vista 3D não mudam o projeto; sem esta assinatura o render só veria a mudança de
    // visibilidade na próxima edição. A cena nova sai como delta de entidades (`diffScene`), sem campo novo no contrato.
    let visTemp = chaveDaVisibilidadeTemporaria3D(useUi.getState());
    this.assinaturaVista = useUi.subscribe((s) => {
      const agora = chaveDaVisibilidadeTemporaria3D(s);
      if (agora === visTemp) return;
      visTemp = agora;
      this.agendarCena();
    });
    this.jaAbriu = true;
    const projetoPasta = editor.pastaDoProjetoParaRender();
    const dirProjeto = pastaDeRendersDoProjeto(projetoPasta);
    if (dirProjeto && !this.sessaoInjetada && this.perfil === 'desktop') {
      void portaRenderDoDesktop().pastaCapturas?.(projetoPasta).catch(() => undefined);
    }
    const rascunho = rascunhoDeCaptura(projetoAbertura);
    const iniciarComCena = (cena: SceneSnapshot): void => {
      if (this.abrirStorePendente) this.abrirStorePendente = null;
      this.ultimoProjetoEnviado = projetoAbertura;
      this.ultimaCenaEnviada = cena;
      useRenderView.setState({ elements: cena.entities.length });
      contarCenaEnviada();
      store.abrir({
        cena: cenaEnviavel(cena),
        settings,
        ...(camera ? { camera } : {}),
        captureDraft: { ...rascunho, ...(dirProjeto ? { dir: dirProjeto } : {}) },
      }).catch((erro: unknown) => this.falhar(erro));
      this.iniciarTexturas(cena);
    };

    if (temCache || !cenaEmWorkerDisponivel()) {
      this.abrirStorePendente = null;
      const cena = this.abertura.cenaDaAbertura(projetoAbertura, opcoesCena);
      iniciarComCena(cena);
      return;
    }
    // Com worker de cena disponível, a abertura fria não bloqueia a thread principal montando ModelScene.
    // Se `agendarCena` (ex.: chegada do catálogo) cancelar esta montagem antes de `store.abrir`, `publicarCenaMontada` dispara `abrirStorePendente`.
    this.abrirStorePendente = iniciarComCena;
    const montagem = ++this.montagemId;
    useRenderView.setState({ state: 'preparing', prepareStep: 'cena', message: 'Preparando: cena' });
    void montarCenaDoProjetoAsync(projetoAbertura, opcoesCena).then(
      (cena) => {
        if (!this.aberto || this.store !== store || montagem !== this.montagemId) return;
        if (editor.project === projetoAbertura) this.abertura.guardar(projetoAbertura, chaveAbertura, cena);
        // Cede um tick antes de calcular a caixa da cena e empacotar o snapshot binário (evita somar com montarCena).
        setTimeout(() => {
          if (!this.aberto || this.store !== store || montagem !== this.montagemId) return;
          iniciarComCena(cena);
        }, 0);
      },
      (erro: unknown) => {
        if (!this.aberto || this.store !== store || montagem !== this.montagemId) return;
        if (erro instanceof ResolucaoCancelada) {
          // Cancelada por outro pedido ao worker (p.ex. o pré-aquecimento) e ainda é a vigente: refaz, senão o render não abre.
          this.agendarCena();
          return;
        }
        this.falhar(erro);
      },
    );
  }

  /** Fecha a view: mantém o sidecar vivo por alguns minutos (W10) e persiste a casca/câmera para a próxima abertura. */
  fechar(): void {
    if (!this.aberto) return;
    this.aberto = false;
    this.abrirStorePendente = null;
    this.capturaPendente = false;
    // W72: nenhum envio de prévia pode sair depois do `bye`.
    this.limitadorPrevia.descartar();
    this.limitadorMaterial.descartar();
    this.esferas.limpar();
    // W10: antes do `fechar` da sessão, o pré-aquecimento conta a própria referência; assim o supervisor não manda
    // `bye` na hora e reabrir a aba não paga spawn/handshake de novo.
    this.abertura.aoFecharView();
    this.persistir();
    this.cancelarPersistencia();
    if (this.timerCena !== null) {
      clearTimeout(this.timerCena);
      this.timerCena = null;
    }
    this.ultimoProjetoEnviado = null;
    this.ultimaCenaEnviada = null;
    this.ultimoDespachoCenaMs = -Infinity;
    this.montagemId += 1;
    cancelarCenaEmVoo();
    this.abortarTexturas?.abort();
    this.abortarTexturas = null;
    this.assinaturaProjeto?.();
    this.assinaturaProjeto = null;
    this.assinaturaCatalogo?.();
    this.assinaturaCatalogo = null;
    this.assinaturaVista?.();
    this.assinaturaVista = null;
    this.assinaturaCasca?.();
    this.assinaturaCasca = null;
    this.janela?.removeEventListener('pagehide', this.aoPaginaSair);
    this.janela?.removeEventListener('beforeunload', this.aoPaginaSair);
    // Fechar a aba não pode ser adiado: um still vivo é cancelado (`render.cancel`) e a sessão manda `bye`.
    // A confirmação (A3/E6) acontece antes, em `fecharAbaRender`.
    // M5/A4: o `fechar` ainda espelha o snapshot final (`idle`/`absent`) na casca; só depois o ouvinte sai.
    this.store?.fechar({ confirmar: true });
    this.assinatura?.();
    this.assinatura = null;
    // A casca não pode continuar anunciando cena/contagem do projeto fechado.
    useRenderView.setState({ elements: null, completedCapture: null });
    esquecerUltimoQuadro();
    if (this.adaptador) {
      esquecerSessaoPrimeiroFrame(this.adaptador);
      this.adaptador = null;
    }
  }

  /**
   * A4: `editor.load` substitui o projeto e zera `openViews` sem passar por `closeTab`. Sem isto a
   * sessão seguiria aberta com câmera/settings do documento anterior, sem `bye`, e a cena nova iria
   * por baixo. A câmera guardada na casca também é do projeto antigo (b5): cai fora.
   */
  private trocarProjeto(): void {
    this.fechar();
    this.geracaoDoProjeto = editor.geracaoDoProjeto;
    this.jaAbriu = false;
    this.revisao = 1;
    limparCascaRender();
  }

  /**
   * Trocar de vista não encerra nada (`UI §3.4`): o backend continua pronto e a prévia pausa com
   * motivo `inactive`. `abaAtiva()` retoma quando a aba volta a ser a ativa.
   */
  abaInativa(): void {
    if (!this.aberto) return;
    this.viewAtiva = false;
    // W71: sair da view durante a captura não deixa o job (nem a UI) preso: cancela já e o
    // timeout de segurança do controlador garante o fim mesmo se o backend não responder.
    if (this.store?.estado() === 'rendering-still') this.store.cancelarStill();
    this.persistir();
    this.store?.abaInativa();
  }

  abaAtiva(): void {
    if (!this.aberto) return;
    this.viewAtiva = true;
    this.store?.abaAtiva();
  }

  /** Encerramento definitivo (logout/teste): solta também os ouvintes da sessão e o sidecar pré-aquecido. */
  destruir(): void {
    this.fechar();
    this.abertura.descartar();
    this.store?.destruir();
    this.store = null;
    this.adaptador = null;
    this.jaAbriu = false;
  }

  // ── pré-aquecimento (W10) ────────────────────────────────────────────────

  /**
   * Agenda o pré-aquecimento do sidecar e da cena (o App chama quando o projeto abre no editor). Idempotente e só no
   * desktop: no web — ou com sessão injetada em teste — não faz nada. Falha nunca chega à interface.
   */
  agendarPreAquecimento(): void {
    this.abertura.agendar();
  }

  /** Estado do pré-aquecimento (diagnóstico/e2e; `parado` quando nunca foi agendado). */
  estadoPreAquecimento(): FasePreAquecimento {
    return this.abertura.estado();
  }

  /** Encerra o sidecar pré-aquecido agora (fechar o app/teste). */
  encerrarPreAquecimento(): void {
    this.abertura.encerrar();
  }

  /** Vento da vegetação mudou: manda só os parâmetros novos ao motor (`overrides.set`), sem remontar a cena. */
  private enviarVento(params: Record<string, unknown>): void {
    const json = JSON.stringify(params);
    if (json === this.ultimoVentoEnviado) return;
    this.ultimoVentoEnviado = json;
    this.store?.definirVento(params as Record<string, string | number | boolean>);
  }

  /** Settings do painel mudaram: projeta de novo e envia pela sessão (sem gravar no projeto). */
  atualizarSettings(): void {
    const store = this.store;
    if (!store) return;
    // W72: o commit é a fonte da verdade — um pendente do arraste não pode chegar depois dele.
    this.limitadorPrevia.descartar();
    try {
      const settings = montarSettingsDoProjeto(editor.project, useRenderView.getState().panelSession);
      // Dedupe: o commit e a assinatura do projeto chamam este método no mesmo gesto; o settings
      // igual (ex.: commit com o mesmo valor da última prévia) não vira outra revisão no fio.
      if (renderSettingsHash(cleanRenderSettings(settings)) === store.hashDosSettings()) return;
      store.definirSettings(settings);
      contarSettingsEnviado();
    } catch {
      // Bloco de versão mais nova: o painel já está em somente leitura; nada a enviar.
    }
  }

  /**
   * Prévia ao vivo do deslizador (W34): projeta o patch sobre uma cópia e envia à sessão, **sem**
   * gravar em `Project.render` nem criar passo de desfazer. O commit do gesto vem depois por
   * `onProject`/`atualizarSettings`, que é quem registra o undo.
   *
   * W72: o envio é limitado a ~10 Hz (último valor vence); soltar o controle/zera o gesto manda o
   * valor final pelo commit. A projeção só acontece quando o envio realmente sai.
   */
  previaSettings(patch: RenderDeepPartial<ProjectRender>): void {
    if (!this.store) return;
    const antes = this.limitadorPrevia.contadores().enviados;
    this.limitadorPrevia.empurrar(patch);
    if (this.limitadorPrevia.contadores().enviados === antes) contarPreviaCoalescida();
  }

  /** Soltou o deslizador: envia agora o último valor da prévia (o commit manda o mesmo valor). */
  finalizarPrevia(): void {
    if (!this.store) return;
    this.limitadorPrevia.finalizar();
  }

  /**
   * G-materiais-vivo: envia alteração de material em-linha (~10 Hz no arraste; imediato ao soltar)
   * sem mexer em geometria/BVH nem gerar passo extra de undo enquanto arrasta.
   */
  atualizarMaterialAoVivo(material: Material, imediato = false, alvosSceneIds?: readonly string[]): void {
    if (!this.store) return;
    if (alvosSceneIds && alvosSceneIds.length > 0) {
      let set = this.alvosMateriaisAoVivo.get(material.id);
      if (!set) {
        set = new Set<string>();
        this.alvosMateriaisAoVivo.set(material.id, set);
      }
      for (const id of alvosSceneIds) {
        if (id) set.add(id);
      }
    }
    if (imediato) {
      this.limitadorMaterial.descartar();
      this.enviarMateriaisRapido([material]);
      return;
    }
    this.limitadorMaterial.empurrar(material);
  }

  finalizarPreviaMaterial(): void {
    if (!this.store) return;
    this.limitadorMaterial.finalizar();
  }

  /**
   * Destaque de material no palco (overlay do motor, instantâneo): liga o verde pulsando + contorno em
   * todas as faces dos materiais de cena que descendem de `materialIdBase`. `null` desliga.
   * Devolve `false` quando o motor não oferece o recurso (a UI mostra só o aviso com a contagem).
   */
  destacarMaterial(materialIdBase: string | null, modo: 'pulse' | 'outline' = 'pulse', extras: readonly string[] = []): boolean {
    const store = this.store;
    if (!store) return false;
    if (!materialIdBase) return store.destacarMateriais([]);
    const base = baseMaterialIdDe(materialIdBase);
    const ids = new Set<string>([base, ...extras.filter(Boolean)]);
    for (const m of store.cenaAtual()?.materials ?? []) {
      if (baseMaterialIdDe(m.id) === base) ids.add(m.id);
    }
    return store.destacarMateriais([...ids], modo);
  }

  /** Conta-gotas não bloqueante (G-Buffer / `render.pick`, com fallback BVH CPU). */
  async escolherMaterialNoPalco(nx: number, ny: number): Promise<PickMaterialResultado | null> {
    const store = this.store;
    if (!store) return null;
    const clampedX = Math.min(1, Math.max(0, nx));
    const clampedY = Math.min(1, Math.max(0, ny));
    const res = await store.escolherNoPalco(clampedX, clampedY);
    let entityId = res?.entityId ?? null;
    let rawMaterialId = res?.rawMaterialId ?? res?.materialId ?? null;
    let materialId = res?.materialId ?? null;
    if (!entityId) {
      const cena = store.cenaAtual();
      const hit = pontoSobPonteiro(
        store.cameraAtual(),
        cena,
        this.indicePick,
        clampedX * 1000,
        clampedY * 1000,
        1000,
        1000,
      );
      if (hit) {
        entityId = hit.entidadeId;
        const ent = cena?.entities.find((e) => e.id === entityId);
        rawMaterialId = ent?.mesh?.groups?.[0]?.materialId ?? ent?.materialIds?.[0] ?? null;
        materialId = rawMaterialId;
      }
    }
    if (!entityId) return null;
    const baseEntity = baseEntityIdDe(entityId);
    const projeto = editor.project;
    const origem = res?.origem ?? classificarOrigemEntidade(projeto, baseEntity);
    const resolved = res?.slotId ?? (materialId ? (resolverSlotInstancia(projeto, baseEntity, materialId) ?? null) : null);
    return {
      entityId: baseEntity,
      materialId,
      rawMaterialId,
      origem,
      resolved,
    };
  }

  /** Fila em segundo plano das esferas PBR 96/256 px (pausa ao mover a câmera). */
  filaEsferas(): FilaEsferasMaterial {
    return this.esferas;
  }

  private enviarMateriaisRapido(materiais: Material[]): void {
    const store = this.store;
    if (!store || materiais.length === 0) return;
    const projeto = editor.project;
    const cenaAtual = store.cenaAtual();
    const cenaMats = new Map<string, SceneMaterial>();
    const texMap = new Map<string, SceneTexture>();
    const desktop = this.perfil === 'desktop';
    for (const mat of materiais) {
      const idsAlvo = this.alvosMateriaisAoVivo.get(mat.id);
      const batch = expandirMateriaisParaScene(projeto, mat, cenaAtual, { desktop, idsAlvo });
      if (!batch) continue;
      for (const sm of batch.materials) cenaMats.set(sm.id, sm);
      for (const tex of batch.textures) texMap.set(tex.id, tex);
    }
    const matList = [...cenaMats.values()];
    if (matList.length === 0) return;
    const texList = [...texMap.values()];
    store.atualizarMateriaisRapido(
      matList as unknown as Array<Record<string, unknown>>,
      texList as unknown as Array<Record<string, unknown>>,
    );
    if (texList.length === 0 && this.ultimoProjetoEnviado && this.ultimaCenaEnviada) {
      // Mantém referência de materiais alinhada para que a próxima edição incremental de posição/remoção
      // não caia em reconstrução completa de cena apenas por `materials` ter mudado de referência.
      this.ultimoProjetoEnviado = { ...this.ultimoProjetoEnviado, materials: projeto.materials };
      this.ultimaCenaEnviada = {
        ...this.ultimaCenaEnviada,
        materials: this.ultimaCenaEnviada.materials.map((m) => (cenaMats.get(m.id) as SceneMaterial | undefined) ?? m),
      };
    }
    if (desktop && texList.length > 0) {
      void prepararTexturasDeMaterial(projeto, matList, texList, (mReady, tReady) => {
        if (!this.aberto || this.store !== store) return;
        store.atualizarMateriaisRapido(
          mReady as unknown as Array<Record<string, unknown>>,
          tReady as unknown as Array<Record<string, unknown>>,
        );
      });
    }
  }

  private aplicarPrevia(patch: RenderDeepPartial<ProjectRender>): void {
    const store = this.store;
    if (!store) return;
    try {
      const settings = montarSettingsComPatch(editor.project, useRenderView.getState().panelSession, patch);
      if (renderSettingsHash(cleanRenderSettings(settings)) === store.hashDosSettings()) return;
      store.definirSettings(settings);
      contarPreviaEnviada();
    } catch {
      // Valor recusado pela normalização (ou bloco mais novo): a prévia é simplesmente ignorada.
    }
  }

  /** Contrato do palco (F1.14): sessão real, sem dublê. Identidade estável (o palco não recria o canal). */
  sessao(): RenderStageSessao {
    const store = this.store;
    if (!store) throw new Error('a integração da view Render não foi aberta');
    this.adaptador ??= {
      primeiroFrameApresentado: () => store.primeiroFrameApresentado(),
      definirCamera: (camera: RenderCamera) => this.definirCamera(camera),
      cameraAtual: () => store.cameraAtual(),
      cameraInicialDaSessao: () => store.cameraInicialDaSessao(),
      caixaDaCenaAtual: () => store.caixaDaCenaAtual(),
      cenaAtual: () => store.cenaAtual(),
      definirModo: (modo) => store.definirModo(modo),
      abaOculta: () => store.abaOculta(),
      abaVisivel: () => store.abaVisivel(),
      pausarPreviaGpu: () => store.pausarPreviaGpu(),
      retomarPreviaGpu: () => store.retomarPreviaGpu(),
    };
    return this.adaptador;
  }

  /** `true` quando a sessão já foi criada (primeiro render acontece antes do efeito de abertura). */
  sessaoOuNula(): RenderStageSessao | null {
    return this.store ? this.sessao() : null;
  }

  /** Fonte da prévia: sem criador de segmento no app (`DV-71`), o plano é `ws` com motivo. */
  previa(): RenderStagePrevia {
    return previaDaSessao();
  }

  /** Ações da faixa/HUD ligadas à sessão (nenhuma delas grava no projeto). */
  acoes(): RenderViewActions {
    return criarAcoesDaSessao({
      perfil: this.perfil,
      store: () => this.store,
      definirCamera: (camera) => this.definirCamera(camera),
      fechar: () => this.fechar(),
      atualizarSettings: () => this.atualizarSettings(),
      marcarCapturaPendente: () => {
        this.capturaPendente = true;
      },
      // W71: a captura passa pela pasta de saída preparada (cria/valida/fallback) antes do pedido.
      capturar: () => {
        void this.capturarComPasta();
      },
      gerarVideo: () => {
        void this.gerarVideoComPasta();
      },
    });
  }

  private async gerarVideoComPasta(): Promise<void> {
    const store = this.store;
    if (!store || store.estado() === 'preparing' || store.estado() === 'idle') return;
    const render = renderOf(editor.project);
    const views = vistasDoProjeto(render.views);
    const videoCfg = render.video ?? DEFAULT_RENDER_VIDEO;
    const keyframes = resolverKeyframesAtivos(views, videoCfg);
    if (keyframes.length === 0) return;
    // Garante pelo menos 2 pontos-chave no fio (`job-request.schema.json` minItems=2).
    const kfWire = keyframes.map((k) => ({
      timestampSeconds: k.timestampS,
      position: { ...k.camera.position },
      lookAt: { ...k.camera.target },
      up: { ...k.camera.up },
      fovY: k.camera.fovY,
      ...(k.hour !== undefined ? { hour: k.hour } : {}),
      ...(k.date !== undefined ? { date: k.date } : {}),
      easing: (k.easing ?? 'ease-in-out') as 'ease-in-out' | 'ease-in' | 'ease-out' | 'linear',
      smoothStartStop: true,
      transition: k.transition,
      animateHour: k.animateHour,
      ...(k.focusDistanceM !== undefined ? { focusDistanceM: k.focusDistanceM } : {}),
      ...(k.apertureFStop !== undefined ? { apertureFStop: k.apertureFStop } : {}),
    }));
    const duracao = Math.max(0.25, duracaoTotalKeyframes(keyframes));
    if (kfWire.length === 1) {
      const k0 = kfWire[0]!;
      kfWire.push({ ...k0, timestampSeconds: duracao });
    }
    const rascunho = rascunhoDeCaptura(editor.project);
    let dir = rascunho.dir ?? store.pastaDeCaptura() ?? undefined;
    if (this.perfil === 'desktop') {
      try {
        const preparada = await this.prepararPastaSaida(dir ?? null);
        if (preparada) {
          if (store.pastaDeCapturaPermitida(preparada.dir)) {
            dir = preparada.dir;
          } else {
            dir = store.pastaDeCaptura() ?? undefined;
          }
        }
      } catch {
        dir = store.pastaDeCaptura() ?? undefined;
      }
    }
    if (!this.aberto || this.store !== store) return;
    const limpo = (videoCfg.name || 'video').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'video';
    const samplesPerFrame = videoCfg.quality === 'fast' ? 2 : Math.max(1, videoCfg.samplesPerFrame ?? 16);
    const outFormat = videoCfg.outputFormat ?? 'mp4';
    useRenderView.setState({ videoNotice: null });
    store.iniciarVideo({
      path: {
        fps: videoCfg.fps,
        durationSeconds: duracao,
        bitrate: 'maximum',
        format: outFormat,
        codec: 'auto',
        keyframes: kfWire,
        qualityMode: videoCfg.quality,
        samplesPerFrame,
      },
      output: {
        ...(dir ? { dir } : {}),
        basename: limpo,
        width: videoCfg.width,
        height: videoCfg.height,
        format: outFormat,
        alpha: false,
      },
    });
  }

  /**
   * W71: prepara a pasta de saída **antes** do still. O host cria/canonicaliza a pasta pedida; se
   * ela não for utilizável (ou estiver fora das raízes negociadas no `welcome`), a captura usa a
   * pasta atual da sessão e avisa. Só então o pedido vai para a sessão.
   */
  private async capturarComPasta(): Promise<void> {
    const store = this.store;
    // M4: o CTA da galeria chama isto antes de o palco existir; guarda para o primeiro `preview`.
    if (!store || store.estado() === 'preparing' || store.estado() === 'idle') {
      this.capturaPendente = true;
      return;
    }
    if (this.capturaEmPreparo) return;
    this.capturaEmPreparo = true;
    useRenderView.setState({ completedCapture: null });
    try {
      // F1.20/D3: o painel grava `output` no projeto; a captura usa o valor de agora, não o da abertura.
      const rascunho = rascunhoDeCaptura(editor.project);
      const limites = this.perfil === 'desktop' ? RENDER_DESKTOP_LIMITS : RENDER_WEB_LIMITS;
      await capturarComPasta({
        perfil: this.perfil,
        prepararPastaSaida: this.prepararPastaSaida,
        store,
        aberto: () => this.aberto && this.store === store,
        avisar: (captureError) => useRenderView.setState({ captureError }),
        rascunho,
        formats: formatosDaCaptura(rascunho.formats ?? [], announcedFormats({ limits: limites })),
        texturasPendentes: () => this.texturasEmPreparo,
        avisoDeTexturas: traduzirI18n(useI18n.getState().lang, 'rv_capture_waiting_textures'),
      });
    } finally {
      this.capturaEmPreparo = false;
    }
  }

  /** `true` quando a sessão existe e a captura é permitida (backend pronto, cena/settings pinados). */
  podeCapturar(): boolean {
    const s = this.store?.snapshot();
    return !!s && s.backend.estado === 'pronta' && (s.state === 'preview' || s.state === 'paused' || s.state === 'done');
  }

  private definirCamera(camera: RenderCamera): void {
    if (useRenderView.getState().completedCapture !== null) {
      useRenderView.setState({ completedCapture: null });
    }
    this.esferas.notificarMovimentoCamera();
    this.store?.definirCamera(camera);
    this.agendarPersistencia();
  }

  private agendarPersistencia(): void {
    if (!this.aberto || this.timerPersistencia !== null) return;
    this.timerPersistencia = setTimeout(() => {
      this.timerPersistencia = null;
      if (this.aberto) this.persistir();
    }, this.intervaloPersistenciaMs);
  }

  private cancelarPersistencia(): void {
    if (this.timerPersistencia === null) return;
    clearTimeout(this.timerPersistencia);
    this.timerPersistencia = null;
  }

  private restaurarCasca(): void {
    const casca = lerCascaRender();
    if (!casca) return;
    useRenderView.setState({
      navMode: casca.navMode,
      panel: { ...casca.panel, openSections: [...casca.panel.openSections] },
      panelSession: { ...casca.panelSession },
      ...(casca.scenesStripOpen !== undefined ? { scenesStripOpen: casca.scenesStripOpen } : {}),
    });
  }

  private persistir(): void {
    const s = useRenderView.getState();
    const camera = this.store?.cameraAtual();
    guardarCascaRender({
      navMode: s.navMode,
      panel: { ...s.panel, openSections: [...s.panel.openSections] },
      panelSession: { ...s.panelSession },
      scenesStripOpen: s.scenesStripOpen,
      ...(camera ? { camera } : {}),
    });
  }

  private agendarCena(): void {
    if (!this.aberto) return;
    // A4: `editor.load` já incrementou a geração e emitiu no store; o projeto anterior deixou de valer.
    if (editor.geracaoDoProjeto !== this.geracaoDoProjeto) {
      this.trocarProjeto();
      return;
    }
    if (this.timerCena !== null) return;
    const agora = typeof performance !== 'undefined' ? performance.now() : Date.now();
    // Borda de subida (Bloco 3): a 1ª edição após período calmo sai imediatamente (0 ms),
    // eliminando o atraso fixo de 400 ms; rajadas rápidas são coalescidas em até 80 ms.
    const atrasoMs =
      this.intervaloCenaMs <= 0
        ? 0
        : agora - this.ultimoDespachoCenaMs >= this.intervaloCenaMs
          ? 0
          : Math.min(this.intervaloCenaMs, 80);
    this.timerCena = setTimeout(() => {
      this.timerCena = null;
      if (!this.aberto || !this.store) return;
      const perfilAtivo = (globalThis as { __HESTIA_PERFIL_EDICAO__?: boolean }).__HESTIA_PERFIL_EDICAO__ === true;
      const tDespacho0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const esperaFixaMs = Math.max(0, tDespacho0 - agora);
      this.ultimoDespachoCenaMs = tDespacho0;
      this.revisao += 1;
      const montagem = ++this.montagemId;
      const projeto = editor.project;
      const chave = this.abertura.chaveAtual();
      const camera = this.store.cameraAtual();
      const opcoes = {
        camera,
        revision: this.revisao,
        projectId: projectIdDoProjeto(projeto),
      };
      // Atalho incremental (ex.: mover/girar componente): patcha só o transform sem worker nem remontagem.
      // Sessão ainda não aberta: remendo não tem sobre o que se aplicar, só a cena inteira abre o render.
      const incremental = this.abrirStorePendente ? null : tentarAtualizarCenaIncremental(
        this.ultimoProjetoEnviado,
        this.ultimaCenaEnviada,
        projeto,
        this.revisao,
        camera,
        estadoDaVistaDeRender(projeto),
      );
      if (incremental) {
        this.ultimoProjetoEnviado = projeto;
        this.ultimaCenaEnviada = incremental;
        this.abertura.guardar(projeto, chave, incremental);
        this.publicarCena(cenaEnviavel(incremental));
        if (perfilAtivo) {
          const preparoEnvioMs = Math.max(0, (typeof performance !== 'undefined' ? performance.now() : Date.now()) - tDespacho0);
          // units-ok: linha de diagnóstico em JSON, lida por script; não é texto de interface
          diag(`perfil-edicao: {"tipo":"hestia.perfil_edicao.app/1","revisao":${this.revisao},"modo":"incremental","espera_fixa_ms":${esperaFixaMs.toFixed(3)},"preparo_envio_ms":${preparoEnvioMs.toFixed(3)}}`);
        }
        return;
      }
      // Com worker de cena a geometria é extraída fora da thread principal; sem ele (testes, navegador sem suporte) a
      // montagem é a de sempre, síncrona e no mesmo instante.
      if (!cenaEmWorkerDisponivel()) {
        this.ouFalhar(() => {
          this.publicarCenaMontada(projeto, chave, montarCenaDoProjeto(projeto, opcoes));
          if (perfilAtivo) {
            const preparoEnvioMs = Math.max(0, (typeof performance !== 'undefined' ? performance.now() : Date.now()) - tDespacho0);
            // units-ok: linha de diagnóstico em JSON, lida por script; não é texto de interface
            diag(`perfil-edicao: {"tipo":"hestia.perfil_edicao.app/1","revisao":${this.revisao},"modo":"sincrono","espera_fixa_ms":${esperaFixaMs.toFixed(3)},"preparo_envio_ms":${preparoEnvioMs.toFixed(3)}}`);
          }
        });
        return;
      }
      void montarCenaDoProjetoAsync(projeto, opcoes).then(
        (cena) => {
          // Edição mais nova chegou enquanto montava: a cena dela já está a caminho; esta não vale mais.
          if (!this.aberto || !this.store || this.montagemId !== montagem) return;
          this.ouFalhar(() => {
            this.publicarCenaMontada(projeto, chave, cena);
            if (perfilAtivo) {
              const preparoEnvioMs = Math.max(0, (typeof performance !== 'undefined' ? performance.now() : Date.now()) - tDespacho0);
              // units-ok: linha de diagnóstico em JSON, lida por script; não é texto de interface
              diag(`perfil-edicao: {"tipo":"hestia.perfil_edicao.app/1","revisao":${this.revisao},"modo":"worker","espera_fixa_ms":${esperaFixaMs.toFixed(3)},"preparo_envio_ms":${preparoEnvioMs.toFixed(3)}}`);
            }
          });
        },
        (erro) => {
          if (erro instanceof ResolucaoCancelada) {
            // Cancelada por outro pedido ao worker (p.ex. o pré-aquecimento) e esta ainda é a montagem vigente: refaz.
            if (this.aberto && this.montagemId === montagem) this.agendarCena();
            return;
          }
          if (this.aberto && this.montagemId === montagem) this.falhar(erro);
        },
      );
    }, atrasoMs);
  }

  private publicarCenaMontada(projeto: Project, chave: string, cena: SceneSnapshot): void {
    if (this.abrirStorePendente) {
      const iniciar = this.abrirStorePendente;
      this.abrirStorePendente = null;
      this.abertura.guardar(projeto, chave, cena);
      iniciar(cena);
      // A cena é do projeto de agora, não do que estava aberto no clique: a próxima edição se compara com este.
      this.ultimoProjetoEnviado = projeto;
      return;
    }
    // W10: a próxima abertura reaproveita esta cena; a câmera/revisão são reaplicadas por cima.
    this.ultimoProjetoEnviado = projeto;
    this.ultimaCenaEnviada = cena;
    this.abertura.guardar(projeto, chave, cena);
    this.publicarCena(cenaEnviavel(cena));
    this.iniciarTexturas(cena);
  }

  private iniciarTexturas(cena: SceneSnapshot): void {
    this.abortarTexturas?.abort();
    const ac = new AbortController();
    this.abortarTexturas = ac;
    const preparo = this.prepararTexturas(cena, ac.signal)
      .catch((erro: unknown) => {
        if (ac.signal.aborted || (erro instanceof Error && erro.name === 'AbortError')) return;
        diag(`texturas: preparo falhou (${String(erro)})`);
      })
      .finally(() => {
        if (this.abortarTexturas === ac) this.abortarTexturas = null;
        if (this.texturasEmPreparo === preparo) this.texturasEmPreparo = null;
      });
    this.texturasEmPreparo = preparo;
  }

  /**
   * W8: o 1º envio vai imediatamente com as texturas já em cache (e `uri` provisória nas pendentes);
   * quando cada pequeno lote fica pronto (no worker), publica deltas incrementais com `revision + 1`.
   * Fechar/trocar projeto aborta `signal` e não publica mais nada.
   */
  private async prepararTexturas(cena: SceneSnapshot, signal: AbortSignal): Promise<void> {
    if (this.perfil !== 'desktop') return;
    const projeto = editor.project;
    const chave = this.abertura.chaveAtual();
    const pronta = await republicarComTexturas(
      cena,
      projeto,
      () => (this.aberto && this.store && !signal.aborted ? this.revisao : null),
      (c) => {
        if (this.ultimoProjetoEnviado === projeto) this.ultimaCenaEnviada = c;
        this.publicarCena(cenaEnviavel({ ...c, revision: ++this.revisao }));
      },
      { signal, tamanhoLote: 6 },
    );
    // W10: o cache também passa a ter a cena com as texturas definitivas (a próxima abertura envia direto).
    if (pronta && !signal.aborted && editor.project === projeto) this.abertura.guardar(projeto, chave, pronta);
  }

  /** Publica a cena na sessão contando o envio (W72: mede reenvios por mudança de só `render`). */
  private publicarCena(cena: SceneSnapshot): void {
    contarCenaEnviada();
    this.store?.definirCena(cena);
  }

  private espelhar(snap: RenderSessionSnapshot): void {
    const tMirror0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const s = useRenderView.getState();
    const agora = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (snap.state === 'preparing') {
      // Preparação refeita com a vista aberta (retomada depois de uma queda): o palco avisa o primeiro quadro uma vez por
      // sessão e, sem liberar o aviso, a tela ficava em "Preparando…" com os quadros chegando. Vale a cada etapa: um
      // quadro atrasado da conexão antiga pode gastar o aviso antes de a preparação nova esperar por ele.
      if (this.adaptador) esquecerSessaoPrimeiroFrame(this.adaptador);
      this.preparoInicioMs ??= agora;
      const etapaAtual = snap.etapa ?? 'backend';
      if (this.preparoEtapas[this.preparoEtapas.length - 1] !== etapaAtual) {
        this.preparoEtapas.push(etapaAtual);
      }
    } else if (snap.state === 'preview' && this.preparoInicioMs !== null) {
      registrarPreparoRender({
        totalMs: Math.max(0, agora - this.preparoInicioMs),
        etapas: [...this.preparoEtapas],
        cenaPreAquecida: this.cenaPreAquecidaNaAbertura,
      });
      this.preparoInicioMs = null;
    } else if (snap.state === 'idle' || snap.state === 'error') {
      this.preparoInicioMs = null;
    }
    const etapa = snap.state === 'preparing' ? `Preparando: ${snap.etapa ?? '...'}` : null;
    // W71: falha de captura (`scope === 'job'`) é traduzida; falha de sessão mantém o texto do backend.
    const falhaDeJob = snap.error?.scope === 'job';
    const falha = snap.error && falhaDeJob ? mensagemDeFalhaDeCaptura(snap.error) : null;
    useRenderView.setState({
      state: snap.state,
      prepareStep: snap.state === 'preparing' ? snap.etapa : null,
      backend: backendDaCasca(snap.backend.estado),
      paused: snap.state === 'paused',
      // M9: o teclado muda o modo direto na sessão; o snapshot é o único caminho de volta à casca
      // (ribbon/F5), sem notificação por frame — `definirModo` só notifica quando muda.
      navMode: snap.navMode,
      message: falha ?? snap.error?.message ?? etapa,
      // W71: nova abertura/limpeza não herda o aviso da captura anterior; a falha atual vence.
      ...(snap.state === 'idle' || snap.state === 'preparing' || snap.state === 'done' || snap.error?.scope === 'session'
        ? { captureError: null }
        : {}),
      ...(snap.state === 'rendering-still' ? { completedCapture: null } : {}),
      ...(falhaDeJob && falha ? { captureError: falha } : {}),
      capacidades: capacidadesDaSessao(snap, this.perfil),
      capture: capturaDoSnapshot(snap),
    });
    // W71: falha de job não é falha de sessão. A prévia retoma e o aviso fica no painel; sem isto
    // o estado `error` deixava a faixa "Capturando…" e a UI presas.
    if (snap.state === 'error' && falhaDeJob) {
      this.store?.dispensarErro();
    } else if (!this.viewAtiva && snap.state === 'preview' && snap.pauseReason === null) {
      // Cancelou a captura ao sair da view: a prévia que volta também fica pausada (`inactive`).
      this.store?.abaInativa();
    }
    // W35b: metadados ao lado do arquivo no terminal `done` (uma vez por job).
    if (snap.state === 'done' && snap.result && snap.result.jobId !== this.jobMetadadosGravado) {
      this.jobMetadadosGravado = snap.result.jobId;
      const ehVideo =
        snap.job?.kind === 'video' ||
        snap.result.outputs.some((o) => o.kind === 'video' || o.format === 'png-sequence') ||
        snap.result.jobId.startsWith('video-');
      if (ehVideo) {
        concluirVideo(snap.result.outputs[0], this.perfil);
      } else {
        const jobDoneAt = snap.result.finishedAt;
        const stats = snap.result.stats;
        // O OIDN não rodou apesar de pedido: avisa em vez de entregar a imagem crua em silêncio.
        if (stats.denoiseWarning) {
          const lang = useI18n.getState().lang;
          useRenderView.setState({ captureError: traduzirI18n(lang, 'rv_denoise_unavailable') });
        }
        const saidaPrincipal =
          snap.result.outputs.find((o) => o.kind !== 'thumbnail' && typeof o.path === 'string' && /\.png$/i.test(o.path)) ??
          snap.result.outputs.find((o) => o.kind !== 'thumbnail') ??
          snap.result.outputs[0];
        if (typeof saidaPrincipal?.path === 'string' && saidaPrincipal.path.length > 0) {
          const corte = Math.max(saidaPrincipal.path.lastIndexOf('/'), saidaPrincipal.path.lastIndexOf('\\'));
          const fileName = saidaPrincipal.path.slice(corte + 1);
          if (fileName) {
            useRenderView.setState({
              completedCapture: {
                jobId: snap.result.jobId,
                fileName,
                path: saidaPrincipal.path,
                width: saidaPrincipal.width,
                height: saidaPrincipal.height,
                elapsedMs: typeof stats.wallMs === 'number' ? stats.wallMs : typeof stats.ms === 'number' ? stats.ms : null,
                finishedAt: jobDoneAt,
              },
            });
          }
        }
        const transferenciaMs = Math.max(0, Date.now() - jobDoneAt);
        const uiSyncMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - tMirror0;
        const finalizarPosCaptura = (): void => {
          const tGal0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
          void gravarMetadadosDoResultado(snap).finally(() => {
            const galeriaMs = Math.max(0, (typeof performance !== 'undefined' ? performance.now() : Date.now()) - tGal0);
            registrarFimCaptura({
              jobId: snap.job?.jobId ?? snap.result?.jobId ?? '',
              oidnMs: stats.oidnMs ?? null,
              encodeMs: stats.encodeMs ?? null,
              writeMs: stats.writeMs ?? null,
              thumbnailMs: stats.thumbnailMs ?? null,
              webviewTransferMs: transferenciaMs,
              galleryUpdateMs: galeriaMs,
              maxUiFrameMs: uiSyncMs,
            });
          });
        };
        // G-estabilidade: adia escrita de metadados/galeria para fora do quadro síncrono de UI.
        setTimeout(finalizarPosCaptura, 0);
      }
    }
    // A galeria pode ter sido aberta antes de a sessão chegar em `preview` (faixa/atalho): aplica a
    // pausa de galeria só agora, sem tocar numa pausa manual (`FLUXO §3.2`).
    if (s.gallery && snap.state === 'preview' && snap.pauseReason === null) this.store?.abrirGaleria();
    // M4: captura pedida na galeria (sem palco ainda) dispara quando o backend fica pronto.
    if (this.capturaPendente && snap.state === 'preview' && snap.backend.estado === 'pronta') {
      this.capturaPendente = false;
      void this.capturarComPasta();
    }
  }
}

let instancia: IntegracaoRenderView | null = null;

/** Integração singleton da view; o App só tem uma aba Render (`viewTabActions`). */
export function integracaoRenderView(): IntegracaoRenderView {
  instancia ??= new IntegracaoRenderView();
  return instancia;
}

/**
 * W10: agenda o pré-aquecimento do sidecar e da cena no ocioso. O App chama quando o projeto abre no editor; é
 * idempotente e não faz nada fora do desktop (nem com sessão injetada em teste).
 */
export function agendarPreAquecimentoRender(): void {
  // Render desligado na versão: nem cria a integração nem sobe o sidecar (nada de CPU/RAM/GPU em segundo plano).
  if (!renderHabilitado()) return;
  integracaoRenderView().agendarPreAquecimento();
}

/** Encerra a view se a integração já existe; nunca a cria (o App chama ao sair do editor, mesmo com o Render desligado). */
export function fecharIntegracaoRenderViewSeExistir(): void {
  instancia?.fechar();
}

/** Só teste/teardown: esquece a instância para não vazar sessão entre arquivos. */
export function esquecerIntegracaoRenderView(): void {
  instancia?.destruir();
  instancia = null;
}
